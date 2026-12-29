import "server-only";
import { randomUUID } from "node:crypto";
import { del, get, list, put } from "@vercel/blob";

// Fotos de los contratos (cédula, equipo, entregas, original firmado) y de los
// pagos de las ventas, en un almacenamiento privado de Vercel Blob. Nunca se
// exponen con su URL: se sirven por /api después de revisar la sesión.

type De = "contratos" | "ventas";
const carpeta = (id: string, de: De) => `${de}/${id}/`;

export const MAX_BYTES = 4 * 1024 * 1024;

export const TIPOS_FOTO: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** Sube el archivo y devuelve su nombre dentro de la carpeta del contrato o la venta. */
export async function subirFoto(id: string, hueco: string, archivo: Blob, de: De = "contratos"): Promise<string> {
  const nombre = `${hueco}-${randomUUID().slice(0, 8)}.${TIPOS_FOTO[archivo.type] ?? "jpg"}`;
  await put(carpeta(id, de) + nombre, archivo, {
    access: "private",
    contentType: archivo.type || "image/jpeg",
    addRandomSuffix: false,
  });
  return nombre;
}

export async function leerFoto(id: string, archivo: string, de: De = "contratos") {
  return get(carpeta(id, de) + archivo, { access: "private" });
}

/** Borra los archivos dados o, sin lista, toda la carpeta. Si falla, quedan huérfanos pero no rompe la acción. */
export async function borrarFotos(id: string, archivos?: string[], de: De = "contratos") {
  try {
    if (archivos) {
      if (archivos.length) await del(archivos.map((a) => carpeta(id, de) + a));
      return;
    }
    let cursor: string | undefined;
    do {
      const pagina = await list({ prefix: carpeta(id, de), cursor });
      if (pagina.blobs.length) await del(pagina.blobs.map((b) => b.pathname));
      cursor = pagina.hasMore ? pagina.cursor : undefined;
    } while (cursor);
  } catch (e) {
    console.error("No se pudieron borrar fotos", de, id, e);
  }
}
