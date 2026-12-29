"use server";

import type { Venta, VentaNueva } from "@/lib/types";
import { EMISOR, IVA, erroresVenta, limpiarVenta, totalesVenta } from "@/lib/ventas";
import { Invalido, conSesion } from "./conSesion";
import { sql } from "./db";

// Acciones de ventas. El staff vende y descarga el comprobante; marcar la
// factura electrónica como emitida y anular son de administración.

export type RespuestaVenta = { ok: true; venta: Venta } | { ok: false; error: string; sinSesion?: boolean };
export type RespuestaVentas = { ok: true; ventas: Venta[] } | { ok: false; error: string; sinSesion?: boolean };

// Lista fija de columnas (sin datos del usuario).
const COLUMNAS = sql.unsafe(`
  id, emisor, anio, numero, cliente, lineas, medio, notas, iva::float8 as iva, total::float8 as total, electronica,
  factura_numero as "facturaNumero", anulada, motivo_anulacion as "motivoAnulacion",
  creado_en as "creadoEn", creado_por as "creadoPor"`);

const aVenta = (f: Record<string, unknown>) =>
  ({ ...f, creadoEn: new Date(f.creadoEn as string | Date).toISOString() }) as Venta;

async function leer(id: string): Promise<Venta> {
  const filas = await sql`select ${COLUMNAS} from ventas where id = ${String(id)}`;
  if (!filas[0]) throw new Invalido("Esa venta no existe. Vuelve al registro.");
  return aVenta(filas[0]);
}

export async function obtenerVenta(id: string): Promise<RespuestaVenta> {
  return conSesion(false, async () => ({ venta: await leer(id) }));
}

/** Administración ve todo el registro; el staff, las ventas de las últimas dos semanas. */
export async function listarVentas(): Promise<RespuestaVentas> {
  return conSesion(false, async (u) => {
    const filas =
      u.rol === "admin"
        ? await sql`select ${COLUMNAS} from ventas order by creado_en desc`
        : await sql`select ${COLUMNAS} from ventas where creado_en > now() - interval '14 days' order by creado_en desc`;
    return { ventas: filas.map(aVenta) };
  });
}

/** Registra la venta y le asigna número. `id` lo genera el formulario: si la respuesta se pierde y se reintenta, no se duplica. */
export async function crearVenta(id: string, datos: VentaNueva): Promise<RespuestaVenta> {
  return conSesion(false, async (u) => {
    if (!/^[0-9a-f-]{36}$/.test(String(id))) throw new Invalido("Recarga la página y vuelve a intentar.");
    const v = limpiarVenta(datos);
    const [error] = Object.values(erroresVenta(v));
    if (error) throw new Invalido(error);
    const { total } = totalesVenta(v.lineas);
    for (let intento = 0; ; intento++) {
      try {
        // El año es el de Colombia: el servidor corre en UTC.
        await sql`
          insert into ventas (id, emisor, anio, numero, cliente, lineas, medio, notas, iva, total, electronica, creado_por, creado_por_id)
          select ${id}, ${EMISOR}, a.anio,
            (select coalesce(max(numero), 0) + 1 from ventas where emisor = ${EMISOR} and anio = a.anio),
            ${JSON.stringify(v.cliente)}::jsonb, ${JSON.stringify(v.lineas)}::jsonb, ${v.medio}, ${v.notas}, ${IVA}, ${total},
            ${v.electronica ? "pendiente" : "no"}, ${u.nombre}, ${u.id}
          from (select extract(year from now() at time zone 'America/Bogota')::int as anio) a
          on conflict (id) do nothing`;
        break;
      } catch (e) {
        // Dos ventas a la vez tomaron el mismo número: se intenta con el siguiente.
        if ((e as { code?: string }).code !== "23505" || intento >= 4) throw e;
      }
    }
    return { venta: await leer(id) };
  });
}

/** La factura se emite en el proveedor; aquí queda su número. */
export async function marcarFacturada(id: string, numero: string): Promise<RespuestaVenta> {
  return conSesion(true, async () => {
    const n = String(numero ?? "")
      .trim()
      .slice(0, 40);
    if (!n) throw new Invalido("Escribe el número de la factura electrónica.");
    const filas = await sql`update ventas set electronica = 'emitida', factura_numero = ${n}
      where id = ${String(id)} and electronica = 'pendiente' and not anulada returning id`;
    if (!filas.length) throw new Invalido("Esta venta no tiene una factura electrónica pendiente.");
    return { venta: await leer(id) };
  });
}

/** Una venta no se borra: se anula con un motivo y conserva su número. */
export async function anularVenta(id: string, motivo: string): Promise<RespuestaVenta> {
  return conSesion(true, async (u) => {
    const m = String(motivo ?? "")
      .trim()
      .slice(0, 300);
    if (m.length < 5) throw new Invalido("Escribe el motivo de la anulación.");
    const filas = await sql`update ventas set anulada = true, motivo_anulacion = ${`${m} (${u.nombre})`}
      where id = ${String(id)} and not anulada returning id`;
    if (!filas.length) throw new Invalido("Esta venta ya está anulada.");
    return { venta: await leer(id) };
  });
}
