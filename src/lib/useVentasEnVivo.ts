"use client";

import { useCallback, useEffect, useState } from "react";
import { sincronizarVentas } from "@/server/ventas";
import { pedir } from "./useContrato";
import type { Venta } from "./types";

const CADA = 5000; // ms

/**
 * El registro de ventas al día para administración: pregunta cada 5 segundos si
 * algo cambió, solo con la pestaña visible, y al volver a ella pregunta de una vez.
 */
export function useVentasEnVivo() {
  const [ventas, setVentas] = useState<Venta[] | null>(null);
  const [error, setError] = useState(""); // si ya hay ventas, siguen a la vista mientras se reintenta

  useEffect(() => {
    let vigente = true;
    let ocupado = false;
    let version: number | null = null;
    async function consultar() {
      if (ocupado || document.hidden) return;
      ocupado = true;
      try {
        const r = await pedir(sincronizarVentas(version));
        if (!vigente) return;
        version = r.version;
        if (r.ventas) setVentas(r.ventas);
        setError("");
      } catch (e) {
        if (vigente) setError((e as Error).message);
      } finally {
        ocupado = false;
      }
    }
    consultar();
    const reloj = setInterval(consultar, CADA);
    document.addEventListener("visibilitychange", consultar);
    return () => {
      vigente = false;
      clearInterval(reloj);
      document.removeEventListener("visibilitychange", consultar);
    };
  }, []);

  /** Pone en la lista una venta recién modificada, sin esperar la siguiente consulta. */
  const cambiar = useCallback(
    (v: Venta) => setVentas((lista) => lista && lista.map((x) => (x.id === v.id ? v : x))),
    [],
  );
  return { ventas, error, cambiar };
}
