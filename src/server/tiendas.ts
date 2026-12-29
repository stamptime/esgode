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
