"use client";

import { useSyncExternalStore } from "react";
import { SUPERVISION } from "./roles";
import { useStore } from "./store";

// Qué tienda se está viendo. Administración y coordinación la eligen, y se recuerda en este equipo;
// los demás siempre ven la suya.

const CLAVE = "esgode.tienda";
const oyentes = new Set<() => void>();
let elegida: string | null = null;
function leer() {
  if (elegida === null)
    try {
      elegida = localStorage.getItem(CLAVE) ?? "";
    } catch {
      elegida = ""; // sin almacenamiento, solo se pierde el recuerdo
    }
  return elegida;
}
function elegir(id: string) {
  elegida = id;
  try {
    localStorage.setItem(CLAVE, id);
  } catch {}
  oyentes.forEach((avisar) => avisar());
}
function suscribir(avisar: () => void) {
  oyentes.add(avisar);
  return () => void oyentes.delete(avisar);
}

export function useTiendas() {
  const { tiendas, usuario } = useStore();
  const guardada = useSyncExternalStore(suscribir, leer, () => "");
  const activas = tiendas.filter((t) => t.activa);
  const supervisa = !!usuario && SUPERVISION.includes(usuario.rol);
  const propia = usuario?.tiendaId ?? "";
  const vista = !supervisa ? propia : activas.some((t) => t.id === guardada) ? guardada : "";
  return {
    activas,
    /** Con una sola tienda la app no habla de tiendas. */
    varias: activas.length > 1,
    supervisa,
    propia,
    /** La que se ve; "" son todas. */
    vista,
    /** Donde se hace algo que ocurre en una sola tienda: la que se ve o, viendo todas, la propia. */
    actual: vista || propia,
    elegir,
    nombre: (id: string) => tiendas.find((t) => t.id === id)?.nombre ?? "Otra tienda",
  };
}
