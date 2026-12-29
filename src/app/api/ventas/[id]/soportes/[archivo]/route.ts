import type { NextRequest } from "next/server";
import { VENTAS } from "@/lib/roles";
import { usuarioCon } from "@/server/conSesion";
import { leerFoto } from "@/server/fotos";
import { leerVenta } from "@/server/registroVentas";

// Muestra un comprobante de pago a quien puede ver la venta, y solo los que tiene registrados.

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/ventas/[id]/soportes/[archivo]">) {
  const usuario = await usuarioCon(VENTAS);
  if (!usuario) return new Response("Sin sesión", { status: 401 });
  const { id, archivo } = await ctx.params;
  const venta = await leerVenta(id, usuario).catch(() => null);
  if (!venta?.soportes.some((s) => s.archivo === archivo)) return new Response("No existe", { status: 404 });
  const r = await leerFoto(venta.id, archivo, "ventas");
  if (!r || r.statusCode !== 200) return new Response("No existe", { status: 404 });
  return new Response(r.stream, {
    headers: {
      "content-type": r.blob.contentType ?? "image/jpeg",
      "cache-control": "private, max-age=86400, immutable",
      "x-content-type-options": "nosniff",
    },
  });
}
