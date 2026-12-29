import "server-only";
import type { Usuario } from "@/lib/types";
import { usuarioActual } from "./sesion";

const SIN_SESION = { ok: false, error: "Tu sesión terminó. Vuelve a ingresar.", sinSesion: true } as const;

/** Error cuyo mensaje se le muestra al usuario tal cual. */
export class Invalido extends Error {}

/** Corre la acción con sesión (y rol, si se pide) y traduce los errores a mensajes. */
export async function conSesion<T extends object>(
  soloAdmin: boolean,
  tarea: (u: Usuario) => Promise<T>,
): Promise<({ ok: true } & T) | { ok: false; error: string; sinSesion?: boolean }> {
  const usuario = await usuarioActual();
  if (!usuario) return SIN_SESION;
  if (soloAdmin && usuario.rol !== "admin") return { ok: false, error: "Solo administración puede hacer esto." };
  try {
    return { ok: true, ...(await tarea(usuario)) };
  } catch (e) {
    if (e instanceof Invalido) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: "No se pudo guardar. Revisa tu conexión y vuelve a intentar." };
  }
}
