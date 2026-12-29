import { CORREO, nacimientoValido } from "./ventas";
import type { FichaUsuario, Rol } from "./types";

// Datos personales de las cuentas: todos opcionales.

export const ROL: Record<Rol, string> = { admin: "Administrador", staff: "Staff", asesor: "Asesor de ventas" };
export const DIAS_INVITACION = 3;

const texto = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

export const limpiarFicha = (v: { [K in keyof FichaUsuario]?: unknown }): FichaUsuario => ({
  cedula: texto(v.cedula, 30).replace(/[.\s-]/g, ""),
  correo: texto(v.correo, 120),
  direccion: texto(v.direccion, 160),
  nacimiento: texto(v.nacimiento, 10),
});

export function erroresFicha(f: FichaUsuario): Record<string, string> {
  const e: Record<string, string> = {};
  if (f.cedula && !/^\d{5,12}$/.test(f.cedula))
    e.cedula = "Escribe la cédula solo con números, por ejemplo 1118222333.";
  if (f.correo && !CORREO.test(f.correo)) e.correo = "Escribe un correo válido, por ejemplo nombre@correo.com.";
  if (f.nacimiento && !nacimientoValido(f.nacimiento)) e.nacimiento = "Revisa la fecha de cumpleaños.";
  return e;
}

/** Con su link, la persona llena todos sus datos. */
export function erroresRegistro(v: {
  nombre: string;
  usuario: string;
  clave: string;
  repetida: string;
  ficha: FichaUsuario;
}): Record<string, string> {
  const e = erroresFicha(v.ficha);
  if (v.nombre.trim().length < 3) e.nombre = "Escribe tu nombre y apellido.";
  if (!v.ficha.cedula) e.cedula = "Escribe tu cédula.";
  if (!v.ficha.correo) e.correo = "Escribe tu correo.";
  if (!v.ficha.direccion) e.direccion = "Escribe tu dirección.";
  if (!v.ficha.nacimiento) e.nacimiento = "Escribe tu fecha de cumpleaños, con el año.";
  if (!/^[a-z0-9._-]{3,40}$/.test(v.usuario.trim().toLowerCase()))
    e.usuario = "Usa de 3 a 40 letras, números o puntos, sin espacios ni tildes; por ejemplo laura.perez.";
  if (v.clave.length < 8) e.clave = "Escribe al menos 8 caracteres.";
  else if (v.clave !== v.repetida) e.repetida = "Las contraseñas no coinciden.";
  return e;
}
