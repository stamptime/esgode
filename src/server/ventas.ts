"use server";

import { categoriasSql, cubrirMarcasSql, marcasSql, nuevosSql, productosSql } from "./catalogo";
import { randomUUID } from "node:crypto";
import type { MedioPago, Variante, Venta, VentaNueva } from "@/lib/types";
import {
  EMISOR,
  IVA,
  MEDIOS,
  claveDocumento,
  descuentoEnPesos,
  erroresVenta,
  limpiarVenta,
  resolverCatalogo,
  totalesVenta,
  type Catalogo,
} from "@/lib/ventas";
import { mismoEquipo, salidasDeVenta, verSerial } from "@/lib/inventario";
import { ADMIN, SOLO_SUYAS, SUPERVISION, VENTAS } from "@/lib/roles";
import { Invalido, conSesion } from "./conSesion";
import { sql } from "./db";
import { borrarFotos } from "./fotos";
import { COLUMNAS, aVenta, leerVenta } from "./registroVentas";
import { devolucionSql, leerVariantes, salidaSql } from "./existencias";
import { tiendaPara } from "./tiendas";

// Acciones de ventas. El staff y los asesores venden y descargan el comprobante; marcar la
// factura electrónica como emitida y anular son de administración.

export type RespuestaVenta = { ok: true; venta: Venta } | { ok: false; error: string; sinSesion?: boolean };
export type RespuestaVentas = { ok: true; ventas: Venta[] } | { ok: false; error: string; sinSesion?: boolean };

export async function obtenerVenta(id: string): Promise<RespuestaVenta> {
  return conSesion(VENTAS, async (u) => ({ venta: await leerVenta(id, u) }));
}

/** Administración y coordinación ven todo el registro; asesores y ejecutivos, todas las suyas; el staff, las de su tienda de las últimas dos semanas. */
export async function listarVentas(): Promise<RespuestaVentas> {
  return conSesion(VENTAS, async (u) => {
    const filas = SUPERVISION.includes(u.rol)
      ? await sql`select ${COLUMNAS} from ventas order by creado_en desc`
      : SOLO_SUYAS.includes(u.rol)
        ? await sql`select ${COLUMNAS} from ventas where creado_por_id = ${u.id} order by creado_en desc`
        : await sql`select ${COLUMNAS} from ventas
            where creado_en > now() - interval '14 days' and tienda_id = ${u.tiendaId} order by creado_en desc`;
    return { ventas: filas.map(aVenta) };
  });
}

/**
 * Para seguir el registro en vivo: devuelve las ventas solo si algo cambió desde `version`.
 * La versión se lee antes que la lista: si entra una venta en medio, la siguiente consulta la trae.
 */
export async function sincronizarVentas(
  version: number | null,
): Promise<{ ok: true; version: number; ventas: Venta[] | null } | { ok: false; error: string; sinSesion?: boolean }> {
  return conSesion(SUPERVISION, async () => {
    const [f] = await sql`select (count(*) + coalesce(sum(cambios), 0))::int as version from ventas`;
    if (f.version === version) return { version: f.version as number, ventas: null };
    const filas = await sql`select ${COLUMNAS} from ventas order by creado_en desc`;
    return { version: f.version as number, ventas: filas.map(aVenta) };
  });
}

/** Quien vende puede marcar como pagada una venta que ve; devolverla a pendiente es de administración y coordinación. */
export async function marcarPago(id: string, pagada: boolean): Promise<RespuestaVenta> {
  return conSesion(VENTAS, async (u) => {
    const venta = await leerVenta(id, u);
    if (venta.anulada) throw new Invalido("Esta venta está anulada; su pago no se puede cambiar.");
    if (pagada !== true && !SUPERVISION.includes(u.rol))
      throw new Invalido("Solo administración o coordinación puede devolverla a pendiente.");
    if (pagada === true)
      await sql`update ventas set pago = 'pagada', pagado_en = now(), pagado_por = ${u.nombre}, cambios = cambios + 1
        where id = ${venta.id} and pago = 'pendiente' and not anulada`;
    else
      await sql`update ventas set pago = 'pendiente', pagado_en = null, pagado_por = null, cambios = cambios + 1
        where id = ${venta.id} and pago = 'pagada' and not anulada`;
    return { venta: await leerVenta(id, u) };
  });
}

/** Con qué pagó el cliente. Mientras está pendiente lo cambia quien la ve; ya pagada, administración o coordinación. */
export async function cambiarMedio(id: string, medio: MedioPago): Promise<RespuestaVenta> {
  return conSesion(VENTAS, async (u) => {
    if (!MEDIOS.some((m) => m.value === medio)) throw new Invalido("Elige el método de pago.");
    const venta = await leerVenta(id, u);
    if (venta.anulada) throw new Invalido("Esta venta está anulada; su pago no se puede cambiar.");
    const supervisa = SUPERVISION.includes(u.rol);
    const filas = await sql`update ventas set medio = ${medio}, cambios = cambios + 1
      where id = ${venta.id} and not anulada and (${supervisa}::boolean or pago = 'pendiente') returning id`;
    if (!filas.length)
      throw new Invalido("Esta venta ya está pagada: el método lo corrige administración o coordinación.");
    return { venta: await leerVenta(id, u) };
  });
}

/** Quita un comprobante de pago que se subió por error. */
export async function quitarSoporte(id: string, archivo: string): Promise<RespuestaVenta> {
  return conSesion(SUPERVISION, async (u) => {
    const venta = await leerVenta(id, u);
    if (venta.anulada) throw new Invalido("Esta venta está anulada; su pago no se puede cambiar.");
    if (venta.soportes.some((s) => s.archivo === archivo)) {
      await sql`update ventas set cambios = cambios + 1, soportes = coalesce((select jsonb_agg(s order by n)
          from jsonb_array_elements(soportes) with ordinality as x(s, n) where s->>'archivo' <> ${archivo}), '[]')
        where id = ${venta.id}`;
      await borrarFotos(venta.id, [archivo], "ventas");
    }
    return { venta: await leerVenta(id, u) };
  });
}

/** Registra la venta en una tienda; lo que sale de otra queda como traslado por entregar. Le asigna número y agrega al catálogo los productos que no estaban. `id` lo genera el formulario: si la respuesta se pierde y se reintenta, no se duplica. */
export async function crearVenta(id: string, datos: VentaNueva, tiendaId: string): Promise<RespuestaVenta> {
  return conSesion(VENTAS, async (u) => {
    if (!/^[0-9a-f-]{36}$/.test(String(id))) throw new Invalido("Recarga la página y vuelve a intentar.");
    const v = limpiarVenta(datos);
    const [error] = Object.values(erroresVenta(v));
    if (error) throw new Invalido(error);
    // Reintento de una venta que sí quedó registrada: se devuelve esa, sin tocar el catálogo.
    if ((await sql`select 1 from ventas where id = ${id}`).length) return { venta: await leerVenta(id, u) };
    const tienda = await tiendaPara(u, tiendaId);
    const { total, descuento } = totalesVenta(v.lineas, descuentoEnPesos(v));
    const { nacimiento, ...cliente } = v.cliente; // la fecha queda solo en la base de clientes
    const clave = claveDocumento(cliente.documento);
    const [categorias, marcas, productos] = await sql.transaction([categoriasSql(), marcasSql(), productosSql()], {
      readOnly: true,
    });
    const { lineas, nuevos } = resolverCatalogo(v.lineas, { categorias, marcas, productos } as Catalogo, randomUUID);
    // Un producto recién creado estrena su variante; con IMEI, queda como equipo que se controla uno por uno.
    const variantes = new Map((await leerVariantes(false)).map((x) => [x.id, x]));
    const creadas = nuevos.productos.map((p) => ({
      id: randomUUID(),
      productoId: p.id,
      identifica:
        lineas.find((l) => l.productoId === p.id && l.identifica)?.identifica ??
        (lineas.some((l) => l.productoId === p.id && l.imeis?.length) ? "ambos" : ""),
    }));
    for (const l of lineas) {
      const opciones = [...variantes.values()].filter((x) => x.productoId === l.productoId);
      const creada = creadas.find((x) => x.productoId === l.productoId);
      l.varianteId =
        creada?.id ??
        opciones.find((x) => x.id === l.varianteId)?.id ??
        (opciones.length === 1 ? opciones[0].id : null);
      if (!l.varianteId && opciones.length)
        throw new Invalido(`«${l.descripcion}» tiene variantes: quítalo y elige en la lista la que vendes.`);
    }
    const conocidas = new Map<string, Pick<Variante, "id" | "tipo" | "componentes">>([
      ...variantes,
      ...creadas.map(
        (x) => [x.id, { ...x, tipo: "producto" as const, componentes: [] as Variante["componentes"] }] as const,
      ),
    ]);
    const tiendas = await sql`select id, nombre from tiendas where activa`;
    const nombreTienda = (x: string) => tiendas.find((t) => t.id === x)?.nombre ?? "otra tienda";
    for (const l of lineas) {
      // Un servicio o un producto que apenas se crea no salen de otra tienda.
      const v = variantes.get(l.varianteId ?? "");
      if (!v || v.tipo === "servicio" || l.tiendaId === tienda) l.tiendaId = null;
      if (l.tiendaId && !tiendas.some((t) => t.id === l.tiendaId))
        throw new Invalido(`La tienda de donde sale «${l.descripcion}» ya no está activa. Elige otra.`);
      const de = l.tiendaId ?? tienda;
      for (const imei of l.imeis ?? [])
        for (const s of [...variantes.values()].flatMap((x) => x.stock))
          if (s.tiendaId !== de && s.seriales.some((x) => mismoEquipo(x, imei)))
            throw new Invalido(
              `${verSerial(imei)} está en la tienda ${nombreTienda(s.tiendaId)}: en «${l.descripcion}» elige que sale de ahí.`,
            );
    }
    const [enCamino] = await sql`select serial from unidades where estado = 'traslado'
      and string_to_array(serial, '/') && ${lineas.flatMap((l) => (l.imeis ?? []).flatMap((x) => x.split("/")))}::text[] limit 1`;
    if (enCamino)
      throw new Invalido(
        `${verSerial(enCamino.serial)} va en un traslado: primero márcalo como recibido en Traslados.`,
      );
    const deOtras = [...new Set(lineas.flatMap((l) => l.tiendaId ?? []))].map((origen) => ({
      origen,
      lineas: lineas
        .filter((l) => l.tiendaId === origen)
        .map((l) => ({
          varianteId: l.varianteId,
          descripcion: l.descripcion,
          cantidad: l.cantidad,
          imeis: l.imeis ?? [],
        })),
    }));
    const salidas = salidasDeVenta(lineas, conocidas, tienda);
    const seriales = lineas.flatMap((l) => l.imeis ?? []);
    for (let intento = 0; ; intento++) {
      try {
        // El año es el de Colombia: el servidor corre en UTC.
        // Los productos nuevos y la venta se guardan juntos, o ninguno.
        await sql.transaction([
          ...nuevosSql(nuevos),
          ...nuevos.productos.map(
            (p) => sql`insert into productos (id, categoria_id, marca_id, nombre, precio, garantia, identifica)
              values (${p.id}, ${p.categoriaIds[0]}, ${p.marcaId}, ${p.nombre}, ${p.precio}, ${p.garantia},
                ${creadas.find((x) => x.productoId === p.id)?.identifica ?? ""})`,
          ),
          ...(nuevos.productos.length ? [cubrirMarcasSql()] : []),
          ...creadas.map((x) => sql`insert into variantes (id, producto_id) values (${x.id}, ${x.productoId})`),
          sql`
          insert into ventas (id, tienda_id, emisor, anio, numero, cliente, lineas, medio, notas, iva, sin_iva, descuento, total, electronica, creado_por, creado_por_id,
            pago, pagado_en, pagado_por)
          select ${id}, ${tienda}, ${EMISOR}, a.anio,
            (select coalesce(max(numero), 0) + 1 from ventas where emisor = ${EMISOR} and anio = a.anio),
            ${JSON.stringify(cliente)}::jsonb, ${JSON.stringify(lineas)}::jsonb, ${v.medio}, ${v.notas}, ${IVA}, ${v.sinIva}, ${descuento}, ${total},
            ${v.electronica ? "pendiente" : "no"}, ${u.nombre}, ${u.id},
            ${v.pago}, ${v.pago === "pagada" ? new Date().toISOString() : null}::timestamptz, ${v.pago === "pagada" ? u.nombre : null}
          from (select extract(year from now() at time zone 'America/Bogota')::int as anio) a
          on conflict (id) do nothing`,
          ...salidaSql(id, salidas, seriales, u),
          ...deOtras.map(
            (
              t,
            ) => sql`insert into traslados (id, origen_id, destino_id, estado, venta_id, lineas, creado_por, creado_por_id)
              values (${randomUUID()}, ${t.origen}, ${tienda}, 'pendiente', ${id}, ${JSON.stringify(t.lineas)}::jsonb, ${u.nombre}, ${u.id})
              on conflict (venta_id, origen_id) do nothing`,
          ),
          // El cliente queda para la próxima venta; un dato en blanco no borra el que ya estaba.
          ...(clave
            ? [
                sql`
          insert into clientes (id, tipo_doc, documento, clave, nombre, correo, cel, dir, nacimiento)
          values (${randomUUID()}, ${cliente.tipoDoc}, ${cliente.documento}, ${clave}, ${cliente.nombre}, ${cliente.correo},
            ${cliente.cel}, ${cliente.dir}, ${nacimiento || null}::date)
          on conflict (tipo_doc, clave) do update set
            documento = excluded.documento, nombre = excluded.nombre,
            correo = coalesce(nullif(excluded.correo, ''), clientes.correo),
            cel = coalesce(nullif(excluded.cel, ''), clientes.cel),
            dir = coalesce(nullif(excluded.dir, ''), clientes.dir),
            nacimiento = coalesce(excluded.nacimiento, clientes.nacimiento), actualizado_en = now()`,
              ]
            : []),
        ]);
        break;
      } catch (e) {
        // Dos ventas a la vez tomaron el mismo número: se intenta con el siguiente.
        if ((e as { code?: string }).code !== "23505" || intento >= 4) throw e;
      }
    }
    return { venta: await leerVenta(id, u) };
  });
}

/** La factura se emite en el proveedor; aquí queda su número. */
export async function marcarFacturada(id: string, numero: string): Promise<RespuestaVenta> {
  return conSesion(ADMIN, async (u) => {
    const n = String(numero ?? "")
      .trim()
      .slice(0, 40);
    if (!n) throw new Invalido("Escribe el número de la factura electrónica.");
    const filas = await sql`update ventas set electronica = 'emitida', factura_numero = ${n}, cambios = cambios + 1
      where id = ${String(id)} and electronica = 'pendiente' and not anulada returning id`;
    if (!filas.length) throw new Invalido("Esta venta no tiene una factura electrónica pendiente.");
    return { venta: await leerVenta(id, u) };
  });
}

/** Una venta no se borra: se anula con un motivo y conserva su número. */
export async function anularVenta(id: string, motivo: string): Promise<RespuestaVenta> {
  return conSesion(ADMIN, async (u) => {
    const m = String(motivo ?? "")
      .trim()
      .slice(0, 300);
    if (m.length < 5) throw new Invalido("Escribe el motivo de la anulación.");
    // Lo vendido vuelve al inventario en la misma operación.
    const [filas] = await sql.transaction([
      sql`update ventas set anulada = true, motivo_anulacion = ${`${m} (${u.nombre})`}, cambios = cambios + 1
        where id = ${String(id)} and not anulada returning id`,
      ...devolucionSql(String(id), u),
    ]);
    if (!filas.length) throw new Invalido("Esta venta ya está anulada.");
    return { venta: await leerVenta(id, u) };
  });
}
