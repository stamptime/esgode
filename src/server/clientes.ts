"use server";

import { randomUUID } from "node:crypto";
import type { Cliente, ClienteNuevo } from "@/lib/types";
import { claveDocumento, erroresCliente, limpiarCliente } from "@/lib/ventas";
import { ADMIN, SUPERVISION, VENTAS } from "@/lib/roles";
import { Invalido, conSesion } from "./conSesion";
import { sql } from "./db";

// Base de clientes. Se llena con las ventas (crearVenta). Quien vende solo puede
// consultar un cliente con su documento completo; la lista la ven
// administración y coordinación, y solo administración la corrige.

const CAMPOS = sql.unsafe(`c.tipo_doc as "tipoDoc", c.documento, c.nombre, c.correo, c.cel, c.dir,
  coalesce(c.nacimiento::text, '') as nacimiento`);

export async function buscarCliente(
  tipoDoc: string,
  documento: string,
): Promise<{ ok: true; cliente: ClienteNuevo | null } | { ok: false; error: string; sinSesion?: boolean }> {
  return conSesion(VENTAS, async () => {
    const clave = claveDocumento(String(documento ?? ""));
    const filas =
      await sql`select ${CAMPOS} from clientes c where c.tipo_doc = ${String(tipoDoc)} and c.clave = ${clave}`;
    return { cliente: (filas[0] as ClienteNuevo | undefined) ?? null };
  });
}

export async function listarClientes(): Promise<
  { ok: true; clientes: Cliente[] } | { ok: false; error: string; sinSesion?: boolean }
> {
  return conSesion(SUPERVISION, async () => {
    const filas = await sql`
      select c.id, ${CAMPOS}, coalesce(v.compras, 0)::int as compras, coalesce(v.comprado, 0)::float8 as comprado
      from clientes c
      left join (
        select cliente->>'tipoDoc' as tipo, regexp_replace(upper(cliente->>'documento'), '[^A-Z0-9]', '', 'g') as clave,
          count(*) as compras, sum(total) as comprado
        from ventas where not anulada group by 1, 2
      ) v on v.tipo = c.tipo_doc and v.clave = c.clave
      order by lower(c.nombre)`;
    return { clientes: filas as Cliente[] };
  });
}

/** Crea el cliente o, con `id`, lo corrige. Las ventas ya registradas no cambian. */
export async function guardarCliente(
  id: string | null,
  datos: ClienteNuevo,
): Promise<{ ok: true; id: string } | { ok: false; error: string; sinSesion?: boolean }> {
  return conSesion(ADMIN, async () => {
    const c = limpiarCliente(datos);
    const clave = claveDocumento(c.documento);
    const [error] = Object.values(erroresCliente(c));
    if (error) throw new Invalido(error);
    if (!clave) throw new Invalido("Escribe el número de documento.");
    const nacimiento = c.nacimiento || null;
    try {
      if (!id) {
        const nuevo = randomUUID();
        await sql`insert into clientes (id, tipo_doc, documento, clave, nombre, correo, cel, dir, nacimiento)
          values (${nuevo}, ${c.tipoDoc}, ${c.documento}, ${clave}, ${c.nombre}, ${c.correo}, ${c.cel}, ${c.dir}, ${nacimiento}::date)`;
        return { id: nuevo };
      }
      const filas = await sql`update clientes set tipo_doc = ${c.tipoDoc}, documento = ${c.documento}, clave = ${clave},
          nombre = ${c.nombre}, correo = ${c.correo}, cel = ${c.cel}, dir = ${c.dir}, nacimiento = ${nacimiento}::date,
          actualizado_en = now()
        where id = ${String(id)} returning id`;
      if (!filas.length) throw new Invalido("Ese cliente ya no existe. Recarga la página.");
      return { id: String(id) };
    } catch (e) {
      if ((e as { code?: string }).code === "23505") throw new Invalido("Ya hay un cliente con ese documento.");
      throw e;
    }
  });
}

export async function eliminarCliente(
  id: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string; sinSesion?: boolean }> {
  return conSesion(ADMIN, async () => {
    await sql`delete from clientes where id = ${String(id)}`;
    return { id: String(id) };
  });
}
