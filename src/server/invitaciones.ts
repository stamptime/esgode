"use server";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Invitacion, Rol, UsuarioEditable } from "@/lib/types";
import { MINUTOS_INVITACION, erroresRegistro, limpiarFicha } from "@/lib/usuarios";
import { hashClave } from "./clave";
import { ADMIN, ROLES } from "@/lib/roles";
import { Invalido, conSesion } from "./conSesion";
import { sql } from "./db";
import { abrirSesion } from "./sesion";
import { tiendaPara } from "./tiendas";
import { usuarioValido } from "./usuarioValido";

// Links de registro de un solo uso. Administración define el rol al generarlo;
// el link se gasta al crear la cuenta, no al abrirlo (WhatsApp los abre para la vista previa).

const hashToken = (token: unknown) => createHash("sha256").update(String(token)).digest("hex");
const NO_SIRVE = "Este link ya se usó o venció. Pídele uno nuevo a administración.";

/** El token solo se devuelve aquí: después no hay forma de volver a verlo. */
export async function crearInvitacion(
  rol: Rol,
  tiendaId: string,
): Promise<{ ok: true; token: string } | { ok: false; error: string; sinSesion?: boolean }> {
  return conSesion(ADMIN, async (u) => {
    if (!ROLES.includes(rol)) throw new Invalido("Elige el rol del usuario.");
    const token = randomBytes(32).toString("base64url");
    await sql`insert into invitaciones (id, tienda_id, token_hash, rol, creado_por, vence_en)
      values (${randomUUID()}, ${await tiendaPara(u, tiendaId)}, ${hashToken(token)}, ${rol}, ${u.nombre}, now() + make_interval(mins => ${MINUTOS_INVITACION}::int))`;
    return { token };
  });
}

export async function listarInvitaciones(): Promise<
  { ok: true; invitaciones: Invitacion[] } | { ok: false; error: string; sinSesion?: boolean }
> {
  return conSesion(ADMIN, async () => {
    const filas =
      await sql`select id, rol, tienda_id as "tiendaId", creado_por as "creadoPor", vence_en as "venceEn" from invitaciones
      where usada_en is null and vence_en > now() order by creado_en desc`;
    return {
      invitaciones: filas.map((f) => ({ ...f, venceEn: new Date(f.venceEn).toISOString() })) as Invitacion[],
    };
  });
}

export async function anularInvitacion(
  id: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string; sinSesion?: boolean }> {
  return conSesion(ADMIN, async () => {
    await sql`delete from invitaciones where id = ${String(id)} and usada_en is null`;
    return { id: String(id) };
  });
}

/* ---------- Públicas: las usa quien tiene el link, sin sesión ---------- */

async function vigente(token: string): Promise<{ rol: Rol; venceEn: string } | null> {
  const [f] = await sql`select rol, vence_en from invitaciones
    where token_hash = ${hashToken(token)} and usada_en is null and vence_en > now()`;
  return f ? { rol: f.rol as Rol, venceEn: new Date(f.vence_en).toISOString() } : null;
}

export async function verInvitacion(
  token: string,
): Promise<{ ok: true; rol: Rol; venceEn: string } | { ok: false; error: string }> {
  const i = await vigente(token);
  return i ? { ok: true, ...i } : { ok: false, error: NO_SIRVE };
}

/** Crea la cuenta con el rol del link, lo gasta y deja la sesión abierta. */
export async function registrarse(
  token: string,
  datos: Omit<UsuarioEditable, "usuario" | "rol" | "activo" | "tiendaId">,
): Promise<{ ok: true; rol: Rol } | { ok: false; error: string }> {
  try {
    const invitacion = await vigente(token);
    if (!invitacion) throw new Invalido(NO_SIRVE);
    const clave = String(datos?.clave ?? "");
    const ficha = limpiarFicha(datos ?? {});
    const [error] = Object.values(
      erroresRegistro({
        nombre: String(datos?.nombre ?? ""),
        clave,
        repetida: clave,
        ficha,
      }),
    );
    if (error) throw new Invalido(error);
    const { rol } = invitacion;
    const u = usuarioValido({ ...datos, usuario: ficha.cedula, rol, activo: true, tiendaId: "" }, true);
    const id = randomUUID();
    // Una sola sentencia: si dos personas envían el mismo link, solo una lo gasta; y si la
    // cédula ya tiene cuenta, falla todo y el link sigue sirviendo.
    const filas = await sql`
      with i as (
        update invitaciones set usada_en = now(), usuario_id = ${id}
        where token_hash = ${hashToken(token)} and usada_en is null and vence_en > now()
        returning rol, tienda_id
      )
      insert into usuarios (id, tienda_id, usuario, nombre, rol, activo, clave_hash, cedula, correo, direccion, nacimiento)
      select ${id}, i.tienda_id, ${u.usuario}, ${u.nombre}, i.rol, true, ${hashClave(u.clave)}, ${u.cedula}, ${u.correo},
        ${u.direccion}, ${u.nacimiento}::date
      from i returning rol`;
    if (!filas.length) throw new Invalido(NO_SIRVE);
    await abrirSesion(id, false);
    return { ok: true, rol };
  } catch (e) {
    if (e instanceof Invalido) return { ok: false, error: e.message };
    if ((e as { code?: string }).code === "23505")
      return {
        ok: false,
        error: "Ya hay una cuenta con esa cédula. Revisa el número o pídele ayuda a administración.",
      };
    console.error(e);
    return { ok: false, error: "No se pudo crear la cuenta. Revisa tu conexión y vuelve a intentar." };
  }
}
