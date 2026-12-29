"use client";

import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import { Button } from "./ui";

/** Dice qué pasa cuando los datos tardan, en vez de dejar la pantalla en blanco. */
export function AvisoConexion() {
  const { listo, sinConexion } = useStore();
  const [tarda, setTarda] = useState(false);
  useEffect(() => {
    if (listo) return;
    const t = setTimeout(() => setTarda(true), 1500);
    return () => clearTimeout(t);
  }, [listo]);
  if (!sinConexion && (listo || !tarda)) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center p-4" role="status">
      <div className="pointer-events-auto flex items-center gap-3 rounded-lg border border-hairline bg-surface-raised px-4 py-2.5 shadow-xl">
        <span className="callout">{sinConexion ? "La conexión no responde. Seguimos intentando…" : "Cargando…"}</span>
        {sinConexion ? (
          <Button size="sm" variant="tinted" onClick={() => window.location.reload()}>
            Recargar
          </Button>
        ) : null}
      </div>
    </div>
  );
}
