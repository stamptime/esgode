import { obtenerEstado } from "@/server/acciones";

// La sesión y los datos del store. Es una ruta y no una acción porque las acciones van en fila
// y no se pueden cancelar: con la conexión trabada, una lectura frenaba todo lo demás.

export async function GET() {
  return Response.json(await obtenerEstado(), { headers: { "cache-control": "private, no-store" } });
}
