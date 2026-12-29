import "server-only";
import type { Rol, Usuario } from "@/lib/types";
import { usuarioActual } from "./sesion";

const SIN_SESION = { ok: false, error: "Tu sesión terminó. Vuelve a ingresar.", sinSesion: true } as const;

// Quién puede correr cada acción. El asesor de ventas no entra a contratos: tienen cédulas y fotos de clientes.
export const ADMIN: Rol[] = ["admin"];
export const CONTRATOS: Rol[] = ["admin", "staff"];
export const VENTAS: Rol[] = ["admin", "staff", "asesor"];

/** El usuario de la sesión, si su rol está permitido. */
export async function usuarioCon(roles: Rol[]): Promise<Usuario | null> {
  const usuario = await usuarioActual();
  return usuario && roles.includes(usuario.rol) ? usuario : null;
}

/** Error cuyo mensaje se le muestra al usuario tal cual. */
export class Invalido extends Error {}

/** Corre la acción si la sesión tiene uno de los roles y traduce los errores a mensajes. */
export async function conSesion<T extends object>(
  roles: Rol[],
  tarea: (u: Usuario) => Promise<T>,
): Promise<({ ok: true } & T) | { ok: false; error: string; sinSesion?: boolean }> {
  const usuario = await usuarioActual();
  if (!usuario) return SIN_SESION;
  if (!roles.includes(usuario.rol))
    return {
      ok: false,
      error: roles === ADMIN ? "Solo administración puede hacer esto." : "Tu rol no tiene acceso a esta sección.",
    };
  try {
    return { ok: true, ...(await tarea(usuario)) };
  } catch (e) {
    if (e instanceof Invalido) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: "No se pudo guardar. Revisa tu conexión y vuelve a intentar." };
  }
}
