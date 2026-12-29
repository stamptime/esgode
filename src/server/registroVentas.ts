import "server-only";
import { SOLO_SUYAS, SUPERVISION } from "@/lib/roles";
import type { Usuario, Venta } from "@/lib/types";
import { Invalido } from "./conSesion";
import { sql } from "./db";

// Lectura de ventas que comparten sus acciones y la ruta de los comprobantes de pago.

// Lista fija de columnas (sin datos del usuario).
export const COLUMNAS = sql.unsafe(`
  id, tienda_id as "tiendaId", emisor, anio, numero, cliente, lineas, medio, notas, iva::float8 as iva, descuento::float8 as descuento, sin_iva as "sinIva",
  total::float8 as total, electronica, soportes,
  factura_numero as "facturaNumero", anulada, motivo_anulacion as "motivoAnulacion",
  pago, pagado_en as "pagadoEn", pagado_por as "pagadoPor", creado_en as "creadoEn", creado_por as "creadoPor"`);

export const aVenta = (f: Record<string, unknown>) =>
  ({
    ...f,
    creadoEn: new Date(f.creadoEn as string | Date).toISOString(),
    pagadoEn: f.pagadoEn ? new Date(f.pagadoEn as string | Date).toISOString() : null,
  }) as Venta;

/** La venta, si el usuario puede verla: asesores y ejecutivos, las que registraron; el staff, además las de su tienda. */
export async function leerVenta(id: string, u: Usuario): Promise<Venta> {
  const filas = await sql`select ${COLUMNAS} from ventas
    where id = ${String(id)} and (${SUPERVISION.includes(u.rol)}::boolean or creado_por_id = ${u.id}
      or (${!SOLO_SUYAS.includes(u.rol)}::boolean and tienda_id = ${u.tiendaId}))`;
  if (!filas[0]) throw new Invalido("Esa venta no existe. Vuelve al registro.");
  return aVenta(filas[0]);
}
