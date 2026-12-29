"use server";

import { enTienda, limpiarSeriales, nombreCompleto } from "@/lib/inventario";
import { INVENTARIO, VENTAS } from "@/lib/roles";
import type { LineaTraslado, Traslado, Usuario } from "@/lib/types";
import { Invalido, conSesion } from "./conSesion";
import { sql } from "./db";
import { leerVariantes, llegadaSql, salidaTrasladoSql } from "./existencias";
import { supervisa, tiendaPara } from "./tiendas";

// Traslados entre tiendas. Hay dos clases:
// - De una venta: el producto ya salió del inventario al venderlo; aquí solo se sigue la entrega.
// - De mercancía: sale de una tienda al enviarlo y entra a la otra cuando allá lo reciben.

type Hecho = Promise<{ ok: true; id: string } | { ok: false; error: string; sinSesion?: boolean }>;

const COLUMNAS =
  sql.unsafe(`t.id, t.numero, t.origen_id as "origenId", t.destino_id as "destinoId", t.estado, t.lineas, t.nota,
  t.venta_id as "ventaId", t.creado_por as "creadoPor", t.creado_en as "creadoEn", t.enviado_por as "enviadoPor",
  t.enviado_en as "enviadoEn", t.recibido_por as "recibidoPor", t.recibido_en as "recibidoEn"`);
const iso = (f: unknown) => (f ? new Date(f as string | Date).toISOString() : null);
const aTraslado = (f: Record<string, unknown>) =>
  ({ ...f, creadoEn: iso(f.creadoEn), enviadoEn: iso(f.enviadoEn), recibidoEn: iso(f.recibidoEn) }) as Traslado;

/** Los de todas las tiendas para quien supervisa; para los demás, los que salen de la suya o llegan a ella. */
export async function listarTraslados(): Promise<
  { ok: true; traslados: Traslado[] } | { ok: false; error: string; sinSesion?: boolean }
> {
  return conSesion(VENTAS, async (u) => {
    const filas = await sql`select ${COLUMNAS} from traslados t
      where ${supervisa(u)}::boolean or ${u.tiendaId} in (t.origen_id, t.destino_id)
      order by t.estado in ('pendiente', 'enviado') desc, t.creado_en desc limit 200`;
    return { traslados: filas.map(aTraslado) };
  });
}

/** Cuántos esperan algo: que los entreguen o que los reciban. */
export async function trasladosPorAtender(): Promise<
  { ok: true; cuantos: number } | { ok: false; error: string; sinSesion?: boolean }
> {
  return conSesion(VENTAS, async (u) => {
    const [f] = await sql`select count(*)::int as n from traslados where estado in ('pendiente', 'enviado') and (
      ${supervisa(u)}::boolean or (estado = 'pendiente' and origen_id = ${u.tiendaId})
      or (estado = 'enviado' and destino_id = ${u.tiendaId}))`;
    return { cuantos: f.n as number };
  });
}

/** Manda mercancía a otra tienda. `id` lo genera la pantalla: un reintento no la saca dos veces. */
export async function crearTraslado(
  id: string,
  datos: {
    origenId: string;
    destinoId: string;
    lineas: { varianteId: string; cantidad: number; seriales: string[] }[];
    nota: string;
  },
): Hecho {
  return conSesion(INVENTARIO, async (u) => {
    if (!/^[0-9a-f-]{36}$/.test(String(id))) throw new Invalido("Recarga la página y vuelve a intentar.");
    if ((await sql`select 1 from traslados where id = ${id}`).length) return { id };
    const origen = await tiendaPara(u, datos?.origenId);
    const [destino] = await sql`select id, nombre from tiendas where id = ${String(datos?.destinoId)} and activa`;
    if (!destino) throw new Invalido("Elige a qué tienda va.");
    if (destino.id === origen) throw new Invalido("Elige una tienda distinta de la que envía.");
    const pedidas = (Array.isArray(datos?.lineas) ? datos.lineas : []).slice(0, 100);
    if (!pedidas.length) throw new Invalido("Agrega al menos un producto.");
    if (new Set(pedidas.map((l) => String(l?.varianteId))).size < pedidas.length)
      throw new Invalido("Hay un producto repetido en el traslado.");
    const todas = await leerVariantes(false);
    const lineas = pedidas.map((l): LineaTraslado => {
      const hallada = todas.find((v) => v.id === l.varianteId && v.tipo === "producto");
      if (!hallada) throw new Invalido("Uno de los productos ya no existe. Recarga la página.");
      const v = enTienda(hallada, origen);
      const nombre = nombreCompleto(v);
      const imeis = v.identifica ? [...new Set(limpiarSeriales(l.seriales))] : [];
      if (imeis.some((s) => !v.seriales.includes(s)))
        throw new Invalido(`Uno de los equipos de ${nombre} ya no está en la tienda. Recarga la página.`);
      const cantidad = v.identifica ? imeis.length : Math.round(Number(l.cantidad)) || 0;
      if (cantidad < 1)
        throw new Invalido(
          v.identifica ? `Elige qué equipos de ${nombre} salen.` : `Escribe cuántos de ${nombre} salen.`,
        );
      if (cantidad > v.existencias)
        throw new Invalido(`De ${nombre} solo hay ${Math.max(v.existencias, 0)} en la tienda.`);
      return { varianteId: v.id, descripcion: nombre, cantidad, imeis };
    });
    lineas.sort((a, b) => (String(a.varianteId) < String(b.varianteId) ? -1 : 1));
    const nota = String(datos?.nota ?? "")
      .trim()
      .slice(0, 200);
    await sql.transaction([
      // Dos envíos con el mismo id chocan aquí, antes de mover nada.
      sql`insert into traslados (id, origen_id, destino_id, estado, lineas, nota, creado_por, creado_por_id, enviado_por, enviado_en)
        values (${id}, ${origen}, ${destino.id}, 'enviado', ${JSON.stringify(lineas)}::jsonb, ${nota}, ${u.nombre}, ${u.id}, ${u.nombre}, now())`,
      ...salidaTrasladoSql(id, origen, `Traslado a ${destino.nombre}`, lineas, u),
    ]);
    return { id };
  });
}

/** El traslado, si el usuario trabaja en esa punta o supervisa. */
async function deSuTienda(id: string, u: Usuario, punta: "origenId" | "destinoId"): Promise<Traslado> {
  const [f] = await sql`select ${COLUMNAS} from traslados t where t.id = ${String(id)}`;
  const t = f && aTraslado(f);
  if (!t || !(supervisa(u) || t[punta] === u.tiendaId))
    throw new Invalido(
      punta === "origenId" ? "Lo confirma la tienda que lo entrega." : "Lo confirma la tienda que lo recibe.",
    );
  return t;
}
const YA = "Este traslado ya cambió. Recarga la página.";

/** La tienda que tiene el producto vendido confirma que ya lo mandó. */
export async function enviarTraslado(id: string): Hecho {
  return conSesion(VENTAS, async (u) => {
    const t = await deSuTienda(id, u, "origenId");
    const filas = await sql`update traslados set estado = 'enviado', enviado_por = ${u.nombre}, enviado_en = now()
      where id = ${t.id} and estado = 'pendiente' returning id`;
    if (!filas.length) throw new Invalido(YA);
    return { id: t.id };
  });
}

/** Llegó. Si era mercancía, entra al inventario de la tienda que recibe; lo de una venta ya es del cliente. */
export async function recibirTraslado(id: string): Hecho {
  return conSesion(VENTAS, async (u) => {
    const t = await deSuTienda(id, u, "destinoId");
    if (t.estado !== "enviado" && !(t.estado === "pendiente" && t.ventaId)) throw new Invalido(YA);
    const [filas] = await sql.transaction([
      sql`update traslados set estado = 'recibido', recibido_por = ${u.nombre}, recibido_en = now()
        where id = ${t.id} and (estado = 'enviado' or (estado = 'pendiente' and venta_id is not null)) returning id`,
      ...(t.ventaId ? [] : llegadaSql(t, "recibido", u)),
    ]);
    if (!filas.length) throw new Invalido(YA);
    return { id: t.id };
  });
}

/** Mercancía que no salió o se devolvió: vuelve a la tienda que la envió. Lo de una venta se cancela anulándola. */
export async function cancelarTraslado(id: string): Hecho {
  return conSesion(INVENTARIO, async (u) => {
    const t = await deSuTienda(id, u, "origenId");
    if (t.ventaId) throw new Invalido("Es de una venta: se cancela al anular la venta.");
    if (t.estado !== "enviado") throw new Invalido(YA);
    const [filas] = await sql.transaction([
      sql`update traslados set estado = 'cancelado', cancelado_por = ${u.nombre}, cancelado_en = now()
        where id = ${t.id} and estado = 'enviado' returning id`,
      ...llegadaSql(t, "cancelado", u),
    ]);
    if (!filas.length) throw new Invalido(YA);
    return { id: t.id };
  });
}
