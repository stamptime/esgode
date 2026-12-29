"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { catalogoVenta, listarInventario } from "@/server/inventario";
import { enTienda } from "./inventario";
import type { Variante } from "./types";
import { pedir } from "./useContrato";

/** Las variantes con lo que hay en una tienda, o en todas. Se vuelven a leer cada vez que se abre la pantalla. */
export function useVariantes(para: "inventario" | "venta", tiendaId = "") {
  const [todas, setVariantes] = useState<Variante[] | null>(null);
  const [error, setError] = useState("");
  const leer = para === "venta" ? catalogoVenta : listarInventario;

  const recargar = useCallback(async () => setVariantes((await pedir(leer())).variantes), [leer]);
  useEffect(() => {
    let vigente = true;
    pedir(leer())
      .then((r) => {
        if (!vigente) return;
        setVariantes(r.variantes);
        setError("");
      })
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [leer]);

  const variantes = useMemo(() => todas && todas.map((v) => enTienda(v, tiendaId)), [todas, tiendaId]);
  const mapa = useMemo(() => new Map((variantes ?? []).map((v) => [v.id, v])), [variantes]);
  return { variantes, mapa, error, recargar };
}

/**
 * Next conserva el estado de una pantalla al salir. Después de `terminar`, al salir de ella la
 * `vuelta` cambia; usada como `key`, el próximo formulario empieza vacío.
 */
export function useVuelta() {
  const [vuelta, setVuelta] = useState(0);
  const lista = useRef(false);
  useEffect(
    () => () => {
      if (!lista.current) return;
      lista.current = false;
      setVuelta((n) => n + 1);
    },
    [],
  );
  return { vuelta, terminar: () => void (lista.current = true) };
}
