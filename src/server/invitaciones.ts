"use server";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Invitacion, Rol, UsuarioEditable } from "@/lib/types";
import { DIAS_INVITACION, erroresRegistro, limpiarFicha } from "@/lib/usuarios";
import { hashClave } from "./clave";
import { ADMIN, Invalido, VENTAS, conSesion } from "./conSesion";
import { sql } from "./db";
import { abrirSesion } from "./sesion";
import { usuarioValido } from "./usuarioValido";

// Links de registro de un solo uso. Administración define el rol al generarlo;
// el link se gasta al crear la cuenta, no al abrirlo (WhatsApp los abre para la vista previa).

const hashToken = (token: unknown) => createHash("sha256").update(String(token)).digest("hex");
const NO_SIRVE = "Este link ya se usó o venció. Pídele uno nuevo a administración.";

/** El token solo se devuelve aquí: después no hay forma de volver a verlo. */
export async function crearInvitacion(
  rol: Rol,
): Promise<{ ok: true; token: string } | { ok: false; error: string; sinSesion?: boolean }> {
  return conSesion(ADMIN, async (u) => {
    if (!VENTAS.includes(rol)) throw new Invalido("Elige el rol del usuario.");
    const token = randomBytes(32).toString("base64url");
    await sql`insert into invitaciones (id, token_hash, rol, creado_por, vence_en)
      values (${randomUUID()}, ${hashToken(token)}, ${rol}, ${u.nombre}, now() + make_interval(days => ${DIAS_INVITACION}::int))`;
    return { token };
  });
}

export async function listarInvitaciones(): Promise<
  { ok: true; invitaciones: Invitacion[] } | { ok: false; error: string; sinSesion?: boolean }
> {
  return conSesion(ADMIN, async () => {
    const filas = await sql`select id, rol, creado_por as "creadoPor", vence_en as "venceEn" from invitaciones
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

async function rolDe(token: string): Promise<Rol | null> {
  const filas = await sql`select rol from invitaciones
    where token_hash = ${hashToken(token)} and usada_en is null and vence_en > now()`;
  return (filas[0]?.rol as Rol | undefined) ?? null;
}

export async function verInvitacion(token: string): Promise<{ ok: true; rol: Rol } | { ok: false; error: string }> {
  const rol = await rolDe(token);
  return rol ? { ok: true, rol } : { ok: false, error: NO_SIRVE };
}

/** Crea la cuenta con el rol del link, lo gasta y deja la sesión abierta. */
export async function registrarse(
  token: string,
  datos: Omit<UsuarioEditable, "rol" | "activo">,
): Promise<{ ok: true; rol: Rol } | { ok: false; error: string }> {
  try {
    const rol = await rolDe(token);
    if (!rol) throw new Invalido(NO_SIRVE);
    const clave = String(datos?.clave ?? "");
    const [error] = Object.values(
      erroresRegistro({
        nombre: String(datos?.nombre ?? ""),
        usuario: String(datos?.usuario ?? ""),
        clave,
        repetida: clave,
        ficha: limpiarFicha(datos ?? {}),
      }),
    );
    if (error) throw new Invalido(error);
    const u = usuarioValido({ ...datos, rol, activo: true }, true);
    const id = randomUUID();
    // Una sola sentencia: si dos personas envían el mismo link, solo una lo gasta; y si el
    // usuario ya existe, falla todo y el link sigue sirviendo.
    const filas = await sql`
      with i as (
        update invitaciones set usada_en = now(), usuario_id = ${id}
        where token_hash = ${hashToken(token)} and usada_en is null and vence_en > now()
        returning rol
      )
      insert into usuarios (id, usuario, nombre, rol, activo, clave_hash, cedula, correo, direccion, nacimiento)
      select ${id}, ${u.usuario}, ${u.nombre}, i.rol, true, ${hashClave(u.clave)}, ${u.cedula}, ${u.correo},
        ${u.direccion}, ${u.nacimiento}::date
      from i returning rol`;
    if (!filas.length) throw new Invalido(NO_SIRVE);
    await abrirSesion(id, false);
    return { ok: true, rol };
  } catch (e) {
    if (e instanceof Invalido) return { ok: false, error: e.message };
    if ((e as { code?: string }).code === "23505")
      return { ok: false, error: "Ese usuario ya existe; escribe otro, por ejemplo con un número al final." };
    console.error(e);
    return { ok: false, error: "No se pudo crear la cuenta. Revisa tu conexión y vuelve a intentar." };
  }
}
