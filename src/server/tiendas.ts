import "server-only";
import { SUPERVISION } from "@/lib/roles";
import type { Usuario } from "@/lib/types";
import { Invalido } from "./conSesion";
import { sql } from "./db";

// En qué tienda trabaja cada quien. Administración y coordinación eligen; los demás, siempre la suya.

export const supervisa = (u: Usuario) => SUPERVISION.includes(u.rol);

/** La tienda donde se hace algo. Lo que pida quien no supervisa se ignora: es la de su cuenta. */
export async function tiendaPara(u: Usuario, pedida?: string | null): Promise<string> {
  const id = supervisa(u) && pedida ? String(pedida) : u.tiendaId;
  const [t] = await sql`select id from tiendas where id = ${id} and activa`;
  if (!t) throw new Invalido("Esa tienda ya no está activa. Recarga la página y elige otra.");
  return t.id;
}

/** Revisa las tiendas de un reparto. Aquí no se ignora la que no es suya: pondría las unidades donde no están. */
export async function exigirTiendas(u: Usuario, ids: string[]) {
  const pedidas = [...new Set(ids)];
  if (!pedidas.length) return;
  if (!supervisa(u) && pedidas.some((id) => id !== u.tiendaId))
    throw new Invalido("Solo puedes registrar unidades en tu tienda.");
  const hay = await sql`select id from tiendas where id = any(${pedidas}::text[]) and activa`;
  if (hay.length < pedidas.length)
    throw new Invalido("Una de las tiendas ya no está activa. Recarga la página y revisa las cantidades.");
}
