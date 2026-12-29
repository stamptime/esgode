import "server-only";
import type { UsuarioEditable } from "@/lib/types";
import { ROLES } from "@/lib/roles";
import { erroresFicha, limpiarFicha } from "@/lib/usuarios";
import { Invalido } from "./conSesion";

// Validación de una cuenta, la cree administración o la persona con su link de registro.

export function nombreValido(nombre: unknown): string {
  const limpio = String(nombre ?? "").trim();
  if (!limpio || limpio.length > 80) throw new Invalido("Escribe un nombre de hasta 80 caracteres.");
  return limpio;
}

export function usuarioValido(u: UsuarioEditable, claveObligatoria: boolean) {
  const usuario = String(u.usuario ?? "")
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(usuario))
    throw new Invalido("Escribe el usuario en minúsculas, sin espacios ni tildes, por ejemplo nombre.apellido.");
  if (!ROLES.includes(u.rol)) throw new Invalido("Elige el rol del usuario.");
  const clave = String(u.clave ?? "");
  if ((claveObligatoria || clave) && (clave.length < 8 || clave.length > 100))
    throw new Invalido("Escribe una contraseña de al menos 8 caracteres.");
  const ficha = limpiarFicha(u);
  const [error] = Object.values(erroresFicha(ficha));
  if (error) throw new Invalido(error);
  return {
    usuario,
    nombre: nombreValido(u.nombre),
    rol: u.rol,
    activo: u.activo === true,
    tiendaId: String(u.tiendaId),
    clave,
    ...ficha,
  };
}
