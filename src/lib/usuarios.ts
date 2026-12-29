import { CORREO, nacimientoValido } from "./ventas";
import type { FichaUsuario } from "./types";

// Datos personales de las cuentas: todos opcionales.

export const MINUTOS_INVITACION = 30;

/** El usuario es la cédula; al ingresar también vale escrita con puntos o espacios. */
export function limpiarUsuario(v: unknown): string {
  const s = String(v ?? "")
    .trim()
    .toLowerCase();
  return /^[\d.\s]+$/.test(s) ? s.replace(/\D/g, "") : s;
}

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
  if (v.clave.length < 8) e.clave = "Escribe al menos 8 caracteres.";
  else if (v.clave !== v.repetida) e.repetida = "Las contraseñas no coinciden.";
  return e;
}
