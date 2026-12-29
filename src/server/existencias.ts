import "server-only";
import { randomUUID } from "node:crypto";
import { partesSerial } from "@/lib/inventario";
import type { LineaTraslado, Usuario, Variante } from "@/lib/types";
import { sql } from "./db";

// Consultas del inventario que comparten sus acciones y las de ventas.

/** Todas las variantes con su producto. El costo solo sale con `conCosto`. */
export async function leerVariantes(conCosto: boolean): Promise<Variante[]> {
  const filas = await sql`
    select v.id, p.id as "productoId", p.tipo, p.identifica, m.nombre as marca, p.nombre, v.nombre as variante,
      'ESG-' || lpad(v.numero::text, 5, '0') as sku, v.codigo, p.categoria_id || array(select x.categoria_id from producto_categorias x
        where x.producto_id = p.id and x.categoria_id <> p.categoria_id) as "categoriaIds",
      coalesce(v.precio, p.precio)::float8 as precio, p.garantia, v.minimo, v.existencias, v.costo::float8 as costo,
      p.activo and v.activa and (not p.descontinuado or (p.tipo = 'producto' and v.existencias > 0)) as activa,
      v.activa as habilitada, p.descontinuado, v.atributos,
      coalesce((select json_agg(u.serial order by u.creado_en, u.serial) from unidades u
        where u.variante_id = v.id and u.estado = 'disponible'), '[]') as seriales,
      coalesce((select json_agg(json_build_object('tiendaId', e.tienda_id, 'cantidad', e.cantidad, 'seriales',
          coalesce((select json_agg(u.serial order by u.creado_en, u.serial) from unidades u
            where u.variante_id = v.id and u.tienda_id = e.tienda_id and u.estado = 'disponible'), '[]')))
        from existencias e where e.variante_id = v.id), '[]') as stock,
      coalesce((select json_agg(json_build_object('varianteId', c.variante_id, 'cantidad', c.cantidad)) from combo_items c
        where c.producto_id = p.id), '[]') as componentes
    from variantes v join productos p on p.id = v.producto_id join marcas m on m.id = p.marca_id
    order by lower(m.nombre), lower(p.nombre), v.numero`;
  return filas.map(({ marca, nombre, costo, ...f }) => ({
    ...f,
    producto: marca === "Genérica" ? nombre : `${marca} ${nombre}`,
    ...(conCosto ? { costo } : {}),
  })) as Variante[];
}

/** Suma existencias con su movimiento. El costo queda como promedio ponderado; sin costo, el promedio no cambia. */
export function entradaSql(
  l: { varianteId: string; cantidad: number; seriales: string[]; costo: number | null },
  motivo: string,
  operacion: string,
  tiendaId: string,
  u: Usuario,
) {
  return [
    sql`with v as (
        update variantes set
          costo = case
            when ${l.costo}::numeric is null then costo
            when costo is null or existencias <= 0 then ${l.costo}::numeric
            else round((existencias * costo + ${l.cantidad}::int * ${l.costo}::numeric) / (existencias + ${l.cantidad}::int), 2) end,
          existencias = existencias + ${l.cantidad}::int
        where id = ${l.varianteId} returning id)
      insert into movimientos (id, variante_id, tienda_id, tipo, cantidad, costo, motivo, operacion, creado_por, creado_por_id)
      select ${randomUUID()}, id, ${tiendaId}, 'entrada', ${l.cantidad}::int, ${l.costo}::numeric, ${motivo}, ${operacion}, ${u.nombre}, ${u.id} from v`,
    ...l.seriales.map(
      (s) =>
        sql`insert into unidades (id, variante_id, tienda_id, serial, costo) values (${randomUUID()}, ${l.varianteId}, ${tiendaId}, ${s}, ${l.costo})`,
    ),
  ];
}

/** Descuenta una venta. Nunca la frena: sin existencias queda en negativo. Un reintento no descuenta dos veces. */
export function salidaSql(
  ventaId: string,
  salidas: { varianteId: string; tiendaId: string; cantidad: number }[],
  seriales: string[],
  u: Usuario,
) {
  // Basta un IMEI para saber qué equipo sale, aunque traiga varios.
  const partes = seriales.flatMap(partesSerial);
  return [
    ...salidas.map(
      (s) => sql`with m as (
          insert into movimientos (id, variante_id, tienda_id, tipo, cantidad, costo, venta_id, creado_por, creado_por_id)
          select ${randomUUID()}, v.id, ${s.tiendaId}, 'venta', -${s.cantidad}::int,
            coalesce((select avg(coalesce(x.costo, v.costo)) from unidades x
              where x.variante_id = v.id and x.estado = 'disponible' and string_to_array(x.serial, '/') && ${partes}::text[]), v.costo),
            ${ventaId}, ${u.nombre}, ${u.id}
          from variantes v where v.id = ${s.varianteId}
          on conflict do nothing returning variante_id, cantidad)
        update variantes v set existencias = v.existencias + m.cantidad from m where v.id = m.variante_id`,
    ),
    ...(partes.length
      ? [
          sql`update unidades set estado = 'vendida', venta_id = ${ventaId} where estado = 'disponible'
            and string_to_array(serial, '/') && ${partes}::text[] and variante_id = any(${salidas.map((s) => s.varianteId)}::text[])`,
        ]
      : []),
  ];
}

/**
 * Devuelve al inventario lo que sacó una venta, si quedó anulada. Vuelve a la tienda de donde salió; si vino de
 * otra y ya la habían recibido, se queda en la que vendió, que es donde está.
 */
export function devolucionSql(ventaId: string, u: Usuario) {
  const vuelveA = sql`case when exists (select 1 from traslados t where t.venta_id = v.id and t.origen_id = x.tienda_id
    and t.estado = 'recibido') then v.tienda_id else x.tienda_id end`;
  return [
    sql`with m as (
        insert into movimientos (id, variante_id, tienda_id, tipo, cantidad, costo, venta_id, creado_por, creado_por_id)
        select gen_random_uuid()::text, s.variante_id, s.tienda, 'anulacion', -sum(s.cantidad),
          sum(s.cantidad * s.costo) / sum(s.cantidad), ${ventaId}, ${u.nombre}, ${u.id}
        from (select x.variante_id, x.cantidad, x.costo, ${vuelveA} as tienda
          from movimientos x join ventas v on v.id = x.venta_id and v.anulada
          where x.venta_id = ${ventaId} and x.tipo = 'venta') s
        group by s.variante_id, s.tienda
        on conflict do nothing returning variante_id, cantidad),
      total as (select variante_id, sum(cantidad)::int as cantidad from m group by variante_id)
      update variantes v set existencias = v.existencias + total.cantidad from total where v.id = total.variante_id`,
    sql`update unidades x set estado = 'disponible', venta_id = null, tienda_id = ${vuelveA}
      from ventas v where v.id = ${ventaId} and v.anulada and x.venta_id = v.id and x.estado = 'vendida'
        and not exists (select 1 from unidades y where string_to_array(y.serial, '/') && string_to_array(x.serial, '/')
          and y.estado in ('disponible', 'traslado'))`,
    sql`update traslados set estado = 'cancelado', cancelado_por = ${u.nombre}, cancelado_en = now()
      where venta_id = ${ventaId} and estado in ('pendiente', 'enviado')`,
  ];
}

type Lineas = Pick<LineaTraslado, "varianteId" | "cantidad" | "imeis">[];

/** Saca de una tienda la mercancía que va para otra. */
export const salidaTrasladoSql = (id: string, origenId: string, motivo: string, lineas: Lineas, u: Usuario) =>
  lineas.flatMap((l) => [
    sql`with v as (update variantes set existencias = existencias - ${l.cantidad}::int where id = ${l.varianteId} returning id, costo)
      insert into movimientos (id, variante_id, tienda_id, tipo, cantidad, costo, motivo, operacion, creado_por, creado_por_id)
      select ${randomUUID()}, id, ${origenId}, 'traslado', -${l.cantidad}::int, costo, ${motivo}, ${`traslado:${id}:salida`},
        ${u.nombre}, ${u.id} from v`,
    sql`update unidades set estado = 'traslado' where variante_id = ${l.varianteId} and tienda_id = ${origenId}
      and estado = 'disponible' and serial = any(${l.imeis}::text[])`,
  ]);

/**
 * La mercancía entra donde la reciben, o vuelve a donde salió si se cancela. Va después de cambiar el estado, en
 * la misma transacción: si otra persona se adelantó con lo contrario, no hace nada; si hizo lo mismo, choca.
 */
export const llegadaSql = (
  t: { id: string; origenId: string; destinoId: string; lineas: Lineas },
  estado: "recibido" | "cancelado",
  u: Usuario,
) => {
  const tiendaId = estado === "recibido" ? t.destinoId : t.origenId;
  return t.lineas.flatMap((l) => [
    sql`with v as (update variantes set existencias = existencias + ${l.cantidad}::int where id = ${l.varianteId}
        and exists (select 1 from traslados where id = ${t.id} and estado = ${estado}) returning id, costo)
      insert into movimientos (id, variante_id, tienda_id, tipo, cantidad, costo, motivo, operacion, creado_por, creado_por_id)
      select ${randomUUID()}, id, ${tiendaId}, 'traslado', ${l.cantidad}::int, costo,
        ${estado === "recibido" ? "Traslado recibido" : "Traslado cancelado"}, ${`traslado:${t.id}:llegada`}, ${u.nombre}, ${u.id} from v`,
    sql`update unidades set estado = 'disponible', tienda_id = ${tiendaId} where variante_id = ${l.varianteId}
      and estado = 'traslado' and serial = any(${l.imeis}::text[])
      and exists (select 1 from traslados where id = ${t.id} and estado = ${estado})`,
  ]);
};
