"use server";

import { categoriasSql, cubrirMarcasSql, marcasSql, nuevosSql, otrasCategoriasSql, productosSql } from "./catalogo";
import { randomUUID } from "node:crypto";
import {
  IDENTIFICAS,
  MAX_CANTIDAD,
  MAX_VARIANTES,
  diferenciaConteo,
  enTienda,
  errorSerial,
  errorSeriales,
  erroresProducto,
  erroresVariantes,
  limpiarCodigo,
  limpiarCosto,
  limpiarProducto,
  limpiarSerial,
  limpiarSeriales,
  limpiarVariante,
  mismoEquipo,
  mismosAtributos,
  nombreVariante,
  partesSerial,
  verSerial,
} from "@/lib/inventario";
import { ADMIN, INVENTARIO, VENTAS } from "@/lib/roles";
import type {
  Conteo,
  Identifica,
  LineaConteo,
  LineaEntrada,
  Movimiento,
  ProductoNuevo,
  Usuario,
  Variante,
  VarianteNueva,
} from "@/lib/types";
import { resolverCatalogo, type Catalogo } from "@/lib/ventas";
import { Invalido, conSesion } from "./conSesion";
import { sql } from "./db";
import { entradaSql, leerVariantes } from "./existencias";
import { exigirTiendas, supervisa, tiendaPara } from "./tiendas";

// Acciones del inventario. Las existencias solo cambian con un movimiento, en la
// misma transacción. Los costos se pueden registrar, pero solo los lee administración.

type Hecho = Promise<{ ok: true; id: string } | { ok: false; error: string; sinSesion?: boolean }>;

const esId = (v: unknown) => /^[0-9a-f-]{36}$/.test(String(v));

/** Traduce los choques de la base a algo que se pueda corregir. */
async function guardando<T>(tarea: () => Promise<T>): Promise<T> {
  try {
    return await tarea();
  } catch (e) {
    const { code, constraint } = e as { code?: string; constraint?: string };
    if (code === "23505") {
      if (constraint === "unidades_serial") throw new Invalido("Uno de esos IMEI o seriales ya está en el inventario.");
      if (constraint === "variantes_codigo") throw new Invalido("Ese código de barras ya es de otro producto.");
      if (constraint === "movimientos_operacion") throw new Invalido("Esto ya se había guardado. Recarga la página.");
      if (constraint === "conteos_abierto") throw new Invalido("Ya hay un conteo abierto. Recarga la página.");
      throw new Invalido("Ya existe uno igual. Recarga la página y revisa.");
    }
    throw e;
  }
}

/** Los seriales que ya están disponibles en el inventario no pueden volver a entrar. */
async function exigirNuevos(seriales: string[]) {
  if (!seriales.length) return;
  const filas =
    await sql`select serial, estado from unidades where estado in ('disponible', 'traslado') and string_to_array(serial, '/') && ${seriales.flatMap(partesSerial)}::text[] limit 1`;
  if (filas[0])
    throw new Invalido(
      filas[0].estado === "traslado"
        ? `${verSerial(filas[0].serial)} va en un traslado: márcalo como recibido en Traslados.`
        : `${verSerial(filas[0].serial)} ya está en el inventario.`,
    );
}

/* ---------- Consulta ---------- */

/** Lo que se puede vender, con existencias y seriales disponibles. */
export async function catalogoVenta(): Promise<
  { ok: true; variantes: Variante[] } | { ok: false; error: string; sinSesion?: boolean }
> {
  return conSesion(VENTAS, async () => ({ variantes: (await leerVariantes(false)).filter((v) => v.activa) }));
}

export async function listarInventario(): Promise<
  { ok: true; variantes: Variante[] } | { ok: false; error: string; sinSesion?: boolean }
> {
  return conSesion(INVENTARIO, async (u) => ({ variantes: await leerVariantes(u.rol === "admin") }));
}

/** Los movimientos de un producto en una tienda. */
export async function movimientosDe(
  productoId: string,
  tiendaId: string,
): Promise<{ ok: true; movimientos: Movimiento[] } | { ok: false; error: string; sinSesion?: boolean }> {
  return conSesion(INVENTARIO, async (u) => {
    const tienda = await tiendaPara(u, tiendaId);
    const filas = await sql`
      select m.id, m.variante_id as "varianteId", m.tipo, m.cantidad, m.motivo, m.venta_id as "ventaId",
        m.creado_por as "creadoPor", m.creado_en as "creadoEn", m.costo::float8 as costo,
        sum(m.cantidad) over (partition by m.variante_id order by m.orden)::int as saldo
      from movimientos m join variantes v on v.id = m.variante_id
      where v.producto_id = ${String(productoId)} and m.tienda_id = ${tienda} order by m.orden desc limit 100`;
    return {
      movimientos: filas.map(({ costo, ...f }) => ({
        ...f,
        creadoEn: new Date(f.creadoEn).toISOString(),
        ...(u.rol === "admin" ? { costo } : {}),
      })) as Movimiento[],
    };
  });
}

export interface ResumenCostos {
  valor: number; // lo que costó lo que hay
  sinCosto: number; // unidades sin costo registrado
  ganancia: number; // del mes, sin IVA
  ventasSinCosto: number; // ventas del mes que no se pudieron calcular
}
/** Valor del inventario y ganancia del mes. Precios y costos incluyen IVA; la ganancia lo descuenta de ambos. */
export async function resumenCostos(
  tiendaId: string,
): Promise<{ ok: true; resumen: ResumenCostos } | { ok: false; error: string; sinSesion?: boolean }> {
  return conSesion(ADMIN, async () => {
    const tienda = tiendaId || null; // sin tienda, todas
    const [inventario, mes] = await sql.transaction(
      [
        // Lo que va en camino entre tiendas cuenta solo en el total.
        sql`select (coalesce(sum(case when p.identifica <> '' then coalesce((select sum(coalesce(u.costo, v.costo, 0)) from unidades u
                where u.variante_id = v.id and u.tienda_id = e.tienda_id and u.estado = 'disponible'), 0)
              else e.cantidad * coalesce(v.costo, 0) end), 0)
            + coalesce((select sum(-m.cantidad * m.costo) from movimientos m
                join traslados t on m.operacion = 'traslado:' || t.id || ':salida'
                where t.estado = 'enviado' and ${tienda}::text is null), 0))::float8 as valor,
            coalesce(sum(case when v.costo is null then e.cantidad end), 0)::int as "sinCosto"
          from existencias e join variantes v on v.id = e.variante_id join productos p on p.id = v.producto_id
          where p.tipo = 'producto' and e.cantidad > 0 and (${tienda}::text is null or e.tienda_id = ${tienda})`,
        sql`with s as (
            select v.total, v.iva, coalesce(sum(-m.cantidad * m.costo), 0) as costo,
              coalesce(bool_or(m.id is not null and m.costo is null), false) as falta
            from ventas v left join movimientos m on m.venta_id = v.id and m.tipo = 'venta'
            where not v.anulada and (${tienda}::text is null or v.tienda_id = ${tienda}) and date_trunc('month', v.creado_en at time zone 'America/Bogota')
              = date_trunc('month', now() at time zone 'America/Bogota')
            group by v.id)
          select coalesce(sum((total - costo) / (1 + iva / 100)) filter (where not falta), 0)::float8 as ganancia,
            (count(*) filter (where falta))::int as "ventasSinCosto" from s`,
      ],
      { readOnly: true },
    );
    return { resumen: { ...inventario[0], ...mes[0] } as ResumenCostos };
  });
}

/* ---------- Productos ---------- */

const tiendasDe = (l: VarianteNueva[]) => l.flatMap((v) => (v.reparto ?? []).map((r) => r.tiendaId));

function varianteSql(productoId: string, v: VarianteNueva, operacion: string, tienda: string, u: Usuario) {
  const id = randomUUID();
  return [
    sql`insert into variantes (id, producto_id, nombre, atributos, codigo, precio, minimo, costo)
      values (${id}, ${productoId}, ${nombreVariante(v.atributos)}, ${JSON.stringify(v.atributos)}::jsonb, ${v.codigo},
        ${v.precio || null}, ${v.minimo}, ${v.costo})`,
    ...(v.reparto ?? [{ tiendaId: tienda, cantidad: v.cantidad, seriales: v.seriales }])
      .filter((r) => r.cantidad)
      .flatMap(({ tiendaId, cantidad, seriales }) =>
        entradaSql(
          { varianteId: id, cantidad, seriales, costo: v.costo },
          "Inventario inicial",
          operacion,
          tiendaId,
          u,
        ),
      ),
  ];
}

/** Crea el producto con sus variantes y existencias iniciales; la categoría y la marca se crean si no están. */
export async function crearProductoInventario(datos: ProductoNuevo, tiendaId: string): Hecho {
  return conSesion(INVENTARIO, (u) =>
    guardando(async () => {
      const p = limpiarProducto(datos);
      const [error] = Object.values(erroresProducto(p));
      if (error) throw new Invalido(error);
      const tienda = await tiendaPara(u, tiendaId);
      await exigirTiendas(u, tiendasDe(p.variantes));
      await exigirNuevos(p.variantes.flatMap((v) => v.seriales));
      const [categorias, marcas, productos] = await sql.transaction([categoriasSql(), marcasSql(), productosSql()], {
        readOnly: true,
      });
      const { nuevos } = resolverCatalogo(
        [
          {
            productoId: null,
            descripcion: p.nombre,
            detalle: "",
            imeis: [],
            cantidad: 1,
            precio: p.precio,
            garantia: p.garantia,
            categoria: p.categoria,
            marca: p.marca,
          },
        ],
        { categorias, marcas, productos } as Catalogo,
        randomUUID,
      );
      const [nuevo] = nuevos.productos;
      if (!nuevo)
        throw new Invalido("Ese producto ya existe. Búscalo en el inventario para agregarle variantes o existencias.");
      if (p.componentes.length) {
        const ids = p.componentes.map((c) => c.varianteId);
        const filas = await sql`select v.id from variantes v join productos x on x.id = v.producto_id
          where x.tipo = 'producto' and v.id = any(${ids}::text[])`;
        if (filas.length < ids.length) throw new Invalido("Un combo solo puede llevar productos del inventario.");
      }
      const operacion = `producto:${nuevo.id}`;
      await sql.transaction([
        ...nuevosSql(nuevos),
        sql`insert into productos (id, categoria_id, marca_id, nombre, precio, garantia, tipo, identifica)
          values (${nuevo.id}, ${nuevo.categoriaIds[0]}, ${nuevo.marcaId}, ${nuevo.nombre}, ${p.precio}, ${p.garantia}, ${p.tipo}, ${p.identifica})`,
        otrasCategoriasSql(nuevo.id, p.tambienEn ?? []),
        cubrirMarcasSql(),
        ...p.variantes.flatMap((v) => varianteSql(nuevo.id, v, operacion, tienda, u)),
        ...p.componentes.map(
          (c) =>
            sql`insert into combo_items (producto_id, variante_id, cantidad) values (${nuevo.id}, ${c.varianteId}, ${c.cantidad})`,
        ),
      ]);
      return { id: nuevo.id };
    }),
  );
}

export async function agregarVariantes(productoId: string, datos: VarianteNueva[], tiendaId: string): Hecho {
  return conSesion(INVENTARIO, (u) =>
    guardando(async () => {
      const [p] =
        await sql`select id, identifica, descontinuado from productos where id = ${String(productoId)} and tipo = 'producto'`;
      if (!p) throw new Invalido("Ese producto ya no existe. Recarga la página.");
      if (p.descontinuado) throw new Invalido("Este producto está descontinuado: no se le agregan variantes.");
      if (!Array.isArray(datos) || !datos.length) throw new Invalido("Elige al menos una variante nueva.");
      if (datos.length > MAX_VARIANTES) throw new Invalido(`Agrega hasta ${MAX_VARIANTES} variantes a la vez.`);
      const nuevas = datos.map((v) => limpiarVariante(v, !!p.identifica));
      if (nuevas.some((v) => !nombreVariante(v.atributos)))
        throw new Invalido("Elige qué cambia en la variante, por ejemplo el color.");
      const [malo] = Object.values(erroresVariantes(nuevas, p.identifica));
      if (malo) throw new Invalido(malo);
      const hay = await sql`select atributos from variantes where producto_id = ${p.id}`;
      const repetida = nuevas.find((v) => hay.some((x) => mismosAtributos(x.atributos, v.atributos)));
      if (repetida) throw new Invalido(`«${nombreVariante(repetida.atributos)}» ya existe en este producto.`);
      await exigirNuevos(nuevas.flatMap((v) => v.seriales));
      const operacion = `variante:${randomUUID()}`;
      const tienda = await tiendaPara(u, tiendaId);
      await exigirTiendas(u, tiendasDe(nuevas));
      await sql.transaction(nuevas.flatMap((v) => varianteSql(p.id, v, operacion, tienda, u)));
      return { id: String(p.id) };
    }),
  );
}

/**
 * Cambia los datos de una variante; lo que no llega queda igual. Precio y costo solo los cambia administración
 * (precio en 0: el del producto). Corregir las unidades deja su movimiento, como un conteo.
 */
export async function editarVariante(
  id: string,
  datos: {
    atributos?: Record<string, string>;
    codigo: string;
    minimo: number;
    precio: number;
    activa: boolean;
    costo?: number;
    unidades?: { antes: number; ahora: number; tiendaId: string }[]; // una por tienda que cambia
  },
): Hecho {
  return conSesion(INVENTARIO, (u) =>
    guardando(async () => {
      const admin = u.rol === "admin";
      const [v] = await sql`select v.id, v.nombre, v.atributos, v.existencias, v.producto_id, p.tipo, p.identifica
        from variantes v join productos p on p.id = v.producto_id where v.id = ${String(id)}`;
      if (!v) throw new Invalido("Esa variante ya no existe. Recarga la página.");
      const precio = Math.round(Number(datos?.precio)) || 0;
      if (!(precio >= 0 && precio <= 999_999_999)) throw new Invalido("Escribe el precio de venta en pesos.");
      const minimo = Math.min(Math.max(Math.round(Number(datos?.minimo)) || 0, 0), MAX_CANTIDAD);

      let { nombre, atributos } = v;
      if (datos?.atributos && v.tipo === "producto") {
        const nuevos = limpiarVariante({ atributos: datos.atributos } as VarianteNueva, false).atributos;
        if (!mismosAtributos(nuevos, atributos)) {
          [nombre, atributos] = [nombreVariante(nuevos), nuevos];
          const otras =
            await sql`select atributos from variantes where producto_id = ${v.producto_id} and id <> ${v.id}`;
          if (otras.length && !nombre)
            throw new Invalido("Elige qué la diferencia de las otras, por ejemplo el color.");
          if (otras.some((x) => mismosAtributos(x.atributos, nuevos)))
            throw new Invalido(`«${nombre}» ya existe en este producto.`);
        }
      }
      const costo = admin && datos?.costo != null ? limpiarCosto(datos.costo) : undefined;
      const corrige = v.tipo === "producto" && !v.identifica ? [datos?.unidades ?? []].flat().slice(0, 100) : [];
      const tiendas = corrige.map((c) => String(c?.tiendaId));
      if (new Set(tiendas).size < tiendas.length) throw new Invalido("Hay una tienda repetida. Recarga la página.");
      await exigirTiendas(u, tiendas);
      const enTiendas = corrige.length
        ? await sql`select tienda_id, cantidad from existencias where variante_id = ${v.id}`
        : [];
      const cambios = corrige
        .map((c, i) => {
          const ahora = Math.round(Number(c.ahora));
          const hay: number = enTiendas.find((x) => x.tienda_id === tiendas[i])?.cantidad ?? 0;
          if (!(ahora >= 0 && ahora <= MAX_CANTIDAD)) throw new Invalido("Escribe cuántas unidades hay.");
          if (c.antes !== hay)
            throw new Invalido(`Las unidades cambiaron mientras editabas: ahora hay ${hay}. Recarga la página.`);
          return { tienda: tiendas[i], cambio: ahora - hay };
        })
        .filter((c) => c.cambio);
      const total = cambios.reduce((n, c) => n + c.cambio, 0);
      const hechos = await sql.transaction([
        ...(costo === undefined
          ? []
          : [
              sql`update variantes set costo = ${costo} where id = ${v.id}`,
              sql`update unidades set costo = ${costo} where variante_id = ${v.id} and estado = 'disponible'`,
            ]),
        sql`update variantes v set nombre = ${nombre}, atributos = ${JSON.stringify(atributos)}::jsonb,
            codigo = ${limpiarCodigo(datos?.codigo)}, minimo = ${minimo}, activa = ${datos?.activa === true},
            precio = case when ${admin}::boolean then nullif(nullif(${precio}::bigint, 0), p.precio) else v.precio end
          from productos p where p.id = v.producto_id and v.id = ${v.id}`,
        // Solo si nadie las movió entre tanto: así un reintento tampoco corrige dos veces.
        ...(cambios.length
          ? [
              sql`with v as (update variantes set existencias = existencias + ${total}::int
                  where id = ${v.id} and existencias = ${v.existencias}::int returning id, costo)
                insert into movimientos (id, variante_id, tienda_id, tipo, cantidad, costo, motivo, operacion, creado_por, creado_por_id)
                select gen_random_uuid()::text, v.id, c.tienda, 'conteo', c.cambio, v.costo, 'Corrección al editar',
                  ${`correccion:${randomUUID()}`}, ${u.nombre}, ${u.id}
                from v, jsonb_to_recordset(${JSON.stringify(cambios)}::jsonb) as c(tienda text, cambio int) returning id`,
            ]
          : []),
      ]);
      if (cambios.length && !hechos.at(-1)!.length)
        throw new Invalido(
          "Los datos se guardaron, pero las unidades cambiaron entre tanto. Recarga la página y revisa.",
        );
      return { id: String(id) };
    }),
  );
}

/**
 * Qué lleva cada unidad. Empezar o dejar de llevarlo, o quitar uno de los dos, solo sin existencias: así
 * la cantidad y los equipos siempre cuadran. Sumar el que falta se puede en cualquier momento.
 */
export async function cambiarIdentifica(productoId: string, identifica: Identifica): Hecho {
  return conSesion(INVENTARIO, async () => {
    if (!IDENTIFICAS.includes(identifica)) throw new Invalido("Recarga la página y vuelve a intentar.");
    const filas = await sql`update productos p set identifica = ${identifica}
      where id = ${String(productoId)} and tipo = 'producto' and (
        (p.identifica <> '' and ${identifica} = 'ambos') or (
          not exists (select 1 from variantes v where v.producto_id = p.id and v.existencias <> 0)
          and not exists (select 1 from unidades u join variantes v on v.id = u.variante_id
            where v.producto_id = p.id and u.estado in ('disponible', 'traslado'))))
      returning id`;
    if (!filas.length)
      throw new Invalido(
        "Primero deja el producto en cero existencias: da de baja lo que hay con el motivo «Corrección».",
      );
    return { id: String(productoId) };
  });
}

/* ---------- Entradas y bajas ---------- */

/** Mercancía que llega. `operacion` la genera la pantalla: un reintento no la suma dos veces. */
export async function registrarEntrada(
  operacion: string,
  datos: LineaEntrada[],
  nota: string,
  tiendaId: string,
): Hecho {
  return conSesion(INVENTARIO, (u) =>
    guardando(async () => {
      if (!esId(operacion)) throw new Invalido("Recarga la página y vuelve a intentar.");
      const clave = `entrada:${operacion}`;
      if ((await sql`select 1 from movimientos where operacion = ${clave} limit 1`).length) return { id: operacion };
      const tienda = await tiendaPara(u, tiendaId);
      const ids = (Array.isArray(datos) ? datos : []).map((l) => String(l?.varianteId));
      if (!ids.length) throw new Invalido("Agrega al menos un producto.");
      const donde = datos.map((l) => (l?.tiendaId ? String(l.tiendaId) : tienda));
      if (new Set(ids.map((id, i) => `${id}|${donde[i]}`)).size < ids.length)
        throw new Invalido("Hay un producto repetido en la entrada.");
      await exigirTiendas(u, donde);
      const filas =
        await sql`select v.id, p.identifica, p.nombre, p.descontinuado from variantes v join productos p on p.id = v.producto_id
        where p.tipo = 'producto' and v.id = any(${ids}::text[])`;
      const vistos = new Set<string>();
      const lineas = datos.slice(0, 100).map((l, i) => {
        const v = filas.find((f) => f.id === l.varianteId);
        if (!v) throw new Invalido("Uno de los productos ya no existe. Recarga la página.");
        if (v.descontinuado) throw new Invalido(`${v.nombre} está descontinuado: no se le suma mercancía.`);
        const seriales = v.identifica ? limpiarSeriales(l.seriales) : [];
        const malo = errorSeriales(seriales, v.identifica, vistos);
        if (malo) throw new Invalido(malo);
        const cantidad = v.identifica ? seriales.length : Math.min(Math.round(Number(l.cantidad)) || 0, MAX_CANTIDAD);
        if (cantidad < 1)
          throw new Invalido(
            v.identifica ? `Agrega los IMEI o seriales de ${v.nombre}.` : `Escribe cuántos llegaron de ${v.nombre}.`,
          );
        return { varianteId: String(v.id), tiendaId: donde[i], cantidad, seriales, costo: limpiarCosto(l.costo) };
      });
      await exigirNuevos([...vistos]);
      const motivo = String(nota ?? "")
        .trim()
        .slice(0, 200);
      lineas.sort((a, b) => (a.varianteId < b.varianteId ? -1 : 1));
      await sql.transaction(lineas.flatMap((l) => entradaSql(l, motivo, clave, l.tiendaId, u)));
      return { id: operacion };
    }),
  );
}

/** Saca unidades que no se vendieron: dañadas, perdidas, de uso de la tienda… Siempre con motivo. */
export async function darDeBaja(
  operacion: string,
  varianteId: string,
  datos: { cantidad: number; seriales: string[]; motivo: string; tiendaId: string },
): Hecho {
  return conSesion(INVENTARIO, (u) =>
    guardando(async () => {
      if (!esId(operacion)) throw new Invalido("Recarga la página y vuelve a intentar.");
      const clave = `baja:${operacion}`;
      if ((await sql`select 1 from movimientos where operacion = ${clave} limit 1`).length) return { id: operacion };
      const motivo = String(datos?.motivo ?? "")
        .trim()
        .slice(0, 200);
      if (motivo.length < 4) throw new Invalido("Elige o escribe el motivo.");
      const tienda = await tiendaPara(u, datos?.tiendaId);
      const hallada = (await leerVariantes(false)).find((x) => x.id === varianteId && x.tipo === "producto");
      if (!hallada) throw new Invalido("Ese producto ya no existe. Recarga la página.");
      const v = enTienda(hallada, tienda);
      const seriales = v.identifica ? limpiarSeriales(datos?.seriales) : [];
      if (seriales.some((s) => !v.seriales.includes(s)))
        throw new Invalido("Uno de esos IMEI ya no está disponible. Recarga la página.");
      const cantidad = seriales.length || Math.round(Number(datos?.cantidad)) || 0;
      if (cantidad < 1) throw new Invalido("Escribe cuántas unidades salen.");
      if (cantidad > Math.max(v.existencias, seriales.length))
        throw new Invalido(`Solo hay ${Math.max(v.existencias, 0)} en el inventario.`);
      await sql.transaction([
        sql`with v as (update variantes set existencias = existencias - ${cantidad}::int where id = ${v.id} returning id, costo)
          insert into movimientos (id, variante_id, tienda_id, tipo, cantidad, costo, motivo, operacion, creado_por, creado_por_id)
          select ${randomUUID()}, id, ${tienda}, 'baja', -${cantidad}::int, costo, ${motivo}, ${clave}, ${u.nombre}, ${u.id} from v`,
        sql`update unidades set estado = 'baja' where variante_id = ${v.id} and tienda_id = ${tienda} and estado = 'disponible' and serial = any(${seriales}::text[])`,
      ]);
      return { id: operacion };
    }),
  );
}

/** Corrige los IMEI o seriales de un equipo disponible, por ejemplo uno mal escrito. */
export async function corregirSerial(varianteId: string, serial: string, nuevo: string): Hecho {
  return conSesion(INVENTARIO, (u) =>
    guardando(async () => {
      const limpio = limpiarSerial(nuevo);
      const [p] = await sql`select p.identifica from productos p join variantes v on v.producto_id = p.id
        where v.id = ${String(varianteId)}`;
      const malo = errorSerial(limpio, p?.identifica);
      if (malo) throw new Invalido(malo);
      const antes = partesSerial(String(serial));
      await exigirNuevos(partesSerial(limpio).filter((x) => !antes.includes(x)));
      const filas = await sql`update unidades set serial = ${limpio}
        where variante_id = ${String(varianteId)} and serial = ${String(serial)} and estado = 'disponible'
          and (${supervisa(u)}::boolean or tienda_id = ${u.tiendaId}) returning id`;
      if (!filas.length) throw new Invalido("Ese equipo ya no está disponible. Recarga la página.");
      return { id: String(varianteId) };
    }),
  );
}
/** Agrega otro IMEI a un equipo que ya está en el inventario; sigue siendo una sola unidad. */
export async function agregarImei(varianteId: string, serial: string, otro: string): Hecho {
  return conSesion(INVENTARIO, (u) =>
    guardando(async () => {
      const nuevo = limpiarSerial(otro);
      const completo = limpiarSerial(`${serial}/${nuevo}`);
      const [p] = await sql`select p.identifica from productos p join variantes v on v.producto_id = p.id
        where v.id = ${String(varianteId)}`;
      const malo = errorSerial(nuevo, p?.identifica) || errorSerial(completo, p?.identifica);
      if (malo) throw new Invalido(malo);
      await exigirNuevos([nuevo]);
      const filas = await sql`update unidades set serial = ${completo}
        where variante_id = ${String(varianteId)} and serial = ${String(serial)} and estado = 'disponible'
          and (${supervisa(u)}::boolean or tienda_id = ${u.tiendaId}) returning id`;
      if (!filas.length) throw new Invalido("Ese equipo ya no está disponible. Recarga la página.");
      return { id: String(varianteId) };
    }),
  );
}

/* ---------- Conteo físico ---------- */

/** Cada tienda lleva su propio conteo. */
async function conteoAbierto(tienda: string): Promise<Conteo | null> {
  const [c] = await sql`select id, categoria_id as "categoriaId", creado_por as "creadoPor", creado_en as "creadoEn"
    from conteos where estado = 'abierto' and tienda_id = ${tienda}`;
  if (!c) return null;
  const lineas =
    await sql`select variante_id as "varianteId", contado, seriales, esperado, esperados, contado_por as "contadoPor"
    from conteo_lineas where conteo_id = ${c.id}`;
  return {
    ...(c as Omit<Conteo, "lineas">),
    creadoEn: new Date(c.creadoEn).toISOString(),
    lineas: lineas as LineaConteo[],
  };
}

/** El conteo en curso, si hay: lo pueden seguir varias personas a la vez. */
export async function verConteo(
  tiendaId: string,
): Promise<{ ok: true; conteo: Conteo | null } | { ok: false; error: string; sinSesion?: boolean }> {
  return conSesion(INVENTARIO, async (u) => ({ conteo: await conteoAbierto(await tiendaPara(u, tiendaId)) }));
}

export async function iniciarConteo(categoriaId: string | null, tiendaId: string): Hecho {
  return conSesion(INVENTARIO, (u) =>
    guardando(async () => {
      const id = randomUUID();
      await sql`insert into conteos (id, categoria_id, tienda_id, creado_por)
        values (${id}, ${categoriaId || null}, ${await tiendaPara(u, tiendaId)}, ${u.nombre})`;
      return { id };
    }),
  );
}

/** Guarda lo contado de una variante junto con lo que decía el sistema en ese momento. */
export async function contar(conteoId: string, varianteId: string, contado: number, seriales: string[]): Hecho {
  return conSesion(INVENTARIO, async (u) => {
    const leidos = limpiarSeriales(seriales);
    const [p] = await sql`select p.identifica from productos p join variantes v on v.producto_id = p.id
      where v.id = ${String(varianteId)}`;
    const malo = leidos.map((s) => errorSerial(s, p?.identifica || undefined)).find(Boolean);
    if (malo) throw new Invalido(malo);
    const [c] = await sql`select tienda_id from conteos where id = ${String(conteoId)} and estado = 'abierto'
      and (${supervisa(u)}::boolean or tienda_id = ${u.tiendaId})`;
    if (!c) throw new Invalido("Este conteo ya se cerró. Recarga la página.");
    const [ajeno] = await sql`select u.serial, u.estado, t.nombre from unidades u join tiendas t on t.id = u.tienda_id
      where string_to_array(u.serial, '/') && ${leidos.flatMap(partesSerial)}::text[]
        and (u.estado = 'traslado' or (u.estado = 'disponible' and u.tienda_id <> ${c.tienda_id})) limit 1`;
    if (ajeno)
      throw new Invalido(
        ajeno.estado === "traslado"
          ? `${verSerial(ajeno.serial)} va en un traslado: primero márcalo como recibido en Traslados.`
          : `${verSerial(ajeno.serial)} figura en la tienda ${ajeno.nombre}: primero haz el traslado.`,
      );
    // Contar un equipo por uno solo de sus IMEI, o por los dos aparte, es contarlo una vez.
    const equipos = (
      await sql`select serial from unidades where variante_id = ${String(varianteId)} and tienda_id = ${c.tienda_id} and estado = 'disponible'`
    ).map((f) => String(f.serial));
    const lista = [...new Set(leidos.map((s) => equipos.find((e) => mismoEquipo(e, s)) ?? s))];
    const repetido = errorSeriales(lista, p?.identifica || undefined);
    if (repetido) throw new Invalido(repetido);
    const n = Math.round(Number(contado));
    if (!(n >= 0 && n <= MAX_CANTIDAD)) throw new Invalido("Escribe cuántos hay; si no hay, escribe 0.");
    const filas = await sql`
      insert into conteo_lineas (conteo_id, variante_id, contado, seriales, esperado, esperados, contado_por)
      select c.id, v.id, case when p.identifica <> '' then ${lista.length}::int else ${n}::int end,
        case when p.identifica <> '' then ${JSON.stringify(lista)}::jsonb else '[]'::jsonb end,
        coalesce((select e.cantidad from existencias e where e.variante_id = v.id and e.tienda_id = c.tienda_id), 0),
        coalesce((select jsonb_agg(x.serial) from unidades x where x.variante_id = v.id and x.tienda_id = c.tienda_id and x.estado = 'disponible'), '[]'::jsonb), ${u.nombre}
      from conteos c, variantes v join productos p on p.id = v.producto_id
      where c.id = ${String(conteoId)} and c.estado = 'abierto' and v.id = ${String(varianteId)} and p.tipo = 'producto'
      on conflict (conteo_id, variante_id) do update set contado = excluded.contado, seriales = excluded.seriales,
        esperado = excluded.esperado, esperados = excluded.esperados, contado_por = excluded.contado_por, contado_en = now()
      returning variante_id`;
    if (!filas.length) throw new Invalido("Este conteo ya se cerró. Recarga la página.");
    return { id: String(varianteId) };
  });
}

/** Aplica las diferencias de lo que se contó; lo que no se contó queda igual. */
export async function aplicarConteo(conteoId: string, tiendaId: string): Hecho {
  return conSesion(INVENTARIO, (u) =>
    guardando(async () => {
      const tienda = await tiendaPara(u, tiendaId);
      const c = await conteoAbierto(tienda);
      if (!c || c.id !== conteoId) throw new Invalido("Este conteo ya se cerró. Recarga la página.");
      if (!c.lineas.length) throw new Invalido("Aún no has contado nada.");
      const difs = c.lineas
        .map((l) => ({ l, ...diferenciaConteo(l) }))
        .sort((a, b) => (a.l.varianteId < b.l.varianteId ? -1 : 1));
      await sql.transaction([
        // Primero el cierre: si dos personas lo aplican a la vez, la segunda choca con los movimientos de la primera.
        sql`update conteos set estado = 'aplicado', cerrado_por = ${u.nombre}, cerrado_en = now() where id = ${c.id}`,
        ...difs.flatMap(({ l, cantidad, faltan, sobran }) => [
          ...(cantidad
            ? [
                sql`with v as (update variantes set existencias = existencias + ${cantidad}::int where id = ${l.varianteId} returning id, costo)
                  insert into movimientos (id, variante_id, tienda_id, tipo, cantidad, costo, motivo, operacion, creado_por, creado_por_id)
                  select ${randomUUID()}, id, ${tienda}, 'conteo', ${cantidad}::int, costo,
                    ${`Contados ${l.contado}, el sistema decía ${l.esperado}`}, ${`conteo:${c.id}`}, ${u.nombre}, ${u.id} from v`,
              ]
            : []),
          ...(faltan.length
            ? [
                sql`update unidades set estado = 'baja' where variante_id = ${l.varianteId} and tienda_id = ${tienda} and estado = 'disponible' and string_to_array(serial, '/') && ${faltan.flatMap(partesSerial)}::text[]`,
              ]
            : []),
          ...sobran.map(
            (s) =>
              sql`insert into unidades (id, variante_id, tienda_id, serial) select ${randomUUID()}, ${l.varianteId}, ${tienda}, ${s}
                where not exists (select 1 from unidades where estado in ('disponible', 'traslado')
                  and string_to_array(serial, '/') && ${partesSerial(s)}::text[])
                on conflict do nothing`,
          ),
        ]),
      ]);
      return { id: c.id };
    }),
  );
}

/** Descarta el conteo sin tocar las existencias. */
export async function cancelarConteo(conteoId: string): Hecho {
  return conSesion(INVENTARIO, async (u) => {
    await sql`update conteos set estado = 'cancelado', cerrado_por = ${u.nombre}, cerrado_en = now()
      where id = ${String(conteoId)} and estado = 'abierto' and (${supervisa(u)}::boolean or tienda_id = ${u.tiendaId})`;
    return { id: String(conteoId) };
  });
}
