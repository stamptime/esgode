"use client";

import type { Contrato, Foto, HuecoFoto, Venta } from "./types";

// Fotos tomadas con la cámara del celular: se reducen a 1600 px en JPEG antes
// de subirlas (una foto de iPhone pasa de ~4 MB a ~300 KB) y se suben al
// contrato o a la venta por /api.

const LADO_MAX = 1600;

export const urlFoto = (contratoId: string, f: Foto) =>
  `/api/contratos/${contratoId}/fotos/${encodeURIComponent(f.archivo)}`;

async function comprimir(archivo: File): Promise<Blob> {
  if (archivo.type === "application/pdf") return archivo;
  try {
    const img = await createImageBitmap(archivo);
    const k = Math.min(1, LADO_MAX / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * k);
    canvas.height = Math.round(img.height * k);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close();
    const jpg = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.82));
    return jpg ?? archivo;
  } catch {
    // El navegador no pudo leerla (formato raro): se sube tal cual y el servidor decide.
    return archivo;
  }
}

async function enviar<T>(url: string, archivo: File, campos: Record<string, string> = {}): Promise<T> {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) form.set(k, v);
  form.set("archivo", await comprimir(archivo));
  let r: Response;
  try {
    r = await fetch(url, { method: "POST", body: form });
  } catch {
    throw new Error("No se pudo subir la foto. Revisa tu conexión y vuelve a intentar.");
  }
  const cuerpo = (await r.json().catch(() => null)) as ({ ok: boolean; error?: string } & T) | null;
  if (!r.ok || !cuerpo?.ok) throw new Error(cuerpo?.error ?? "No se pudo subir la foto. Vuelve a intentar.");
  return cuerpo;
}

/** Sube la foto y devuelve el contrato actualizado; si falla, el error trae el mensaje para mostrar. */
export const subirFoto = async (contratoId: string, hueco: HuecoFoto | "entrega", archivo: File) =>
  (await enviar<{ contrato: Contrato }>(`/api/contratos/${contratoId}/fotos`, archivo, { hueco })).contrato;

export const urlSoporte = (ventaId: string, f: Foto) =>
  `/api/ventas/${ventaId}/soportes/${encodeURIComponent(f.archivo)}`;

/** Sube el comprobante de pago (foto o PDF) y devuelve la venta actualizada. */
export const subirSoporte = async (ventaId: string, archivo: File) =>
  (await enviar<{ venta: Venta }>(`/api/ventas/${ventaId}/soportes`, archivo)).venta;
