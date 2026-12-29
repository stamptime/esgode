import type { NextRequest } from "next/server";
import { VENTAS } from "@/lib/roles";
import { MAX_SOPORTES } from "@/lib/ventas";
import { Invalido, usuarioCon } from "@/server/conSesion";
import { sql } from "@/server/db";
import { MAX_BYTES, TIPOS_FOTO, borrarFotos, subirFoto } from "@/server/fotos";
import { leerVenta } from "@/server/registroVentas";

// Sube la foto o el PDF con que el cliente pagó. Lo puede hacer quien ve la venta.

const error = (status: number, mensaje: string) => Response.json({ ok: false, error: mensaje }, { status });

export async function POST(req: NextRequest, ctx: RouteContext<"/api/ventas/[id]/soportes">) {
  const usuario = await usuarioCon(VENTAS);
  if (!usuario) return error(401, "Tu sesión terminó. Vuelve a ingresar.");
  const { id } = await ctx.params;
  const archivo = await req.formData().then(
    (f) => f.get("archivo"),
    () => null,
  );
  if (!(archivo instanceof Blob) || !archivo.size) return error(400, "No llegó la foto. Vuelve a intentar.");
  if (archivo.size > MAX_BYTES) return error(413, "El archivo pesa demasiado; el máximo es 4 MB.");
  if (!TIPOS_FOTO[archivo.type]) return error(415, "Sube una foto (JPG o PNG) o un PDF.");
  try {
    const venta = await leerVenta(id, usuario);
    if (venta.anulada) return error(409, "Esta venta está anulada.");
    const lleno = `Una venta lleva hasta ${MAX_SOPORTES} comprobantes de pago.`;
    if (venta.soportes.length >= MAX_SOPORTES) return error(409, lleno);
    const nombre = await subirFoto(venta.id, "pago", archivo, "ventas");
    const soporte = { archivo: nombre, en: new Date().toISOString(), por: usuario.nombre };
    const filas =
      await sql`update ventas set soportes = soportes || ${JSON.stringify([soporte])}::jsonb, cambios = cambios + 1
      where id = ${venta.id} and not anulada and jsonb_array_length(soportes) < ${MAX_SOPORTES}::int returning id`;
    if (!filas.length) {
      await borrarFotos(venta.id, [nombre], "ventas");
      return error(409, lleno);
    }
    return Response.json({ ok: true, venta: await leerVenta(venta.id, usuario) });
  } catch (e) {
    if (e instanceof Invalido) return error(404, e.message);
    console.error(e);
    return error(500, "No se pudo subir la foto. Vuelve a intentar.");
  }
}
