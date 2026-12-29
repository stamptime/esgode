"use client";

import { useEffect, useState } from "react";
import { cop } from "@/lib/formato";
import { pedir } from "@/lib/useContrato";
import { resumenCostos, type ResumenCostos } from "@/server/inventario";

/** Solo administración: cuánto cuesta lo que hay y cuánto se ha ganado este mes, en una tienda o en todas. */
export function Costos({ tiendaId }: { tiendaId: string }) {
  const [r, setR] = useState<ResumenCostos | null>(null);
  useEffect(() => {
    // Sin este resumen el inventario se puede usar igual.
    pedir(resumenCostos(tiendaId)).then(
      (x) => setR(x.resumen),
      () => {},
    );
  }, [tiendaId]);
  if (!r) return null;
  const cifras = [
    {
      nombre: "Costo de lo que hay",
      valor: r.valor,
      nota: r.sinCosto ? `Sin costo registrado: ${r.sinCosto} und.` : "",
    },
    {
      nombre: "Ganancia del mes, sin IVA",
      valor: r.ganancia,
      nota: r.ventasSinCosto ? `Sin contar ventas sin costo: ${r.ventasSinCosto}` : "",
    },
  ];
  return (
    <div className="es-card flex flex-col gap-x-10 gap-y-2 px-4 py-3 sm:flex-row">
      {cifras.map((c) => (
        <div key={c.nombre} className="flex items-baseline justify-between gap-3">
          <span className="flex flex-col">
            <span className="callout text-ink-secondary">{c.nombre}</span>
            {c.nota ? <span className="footnote text-ink-secondary">{c.nota}</span> : null}
          </span>
          <span className="headline whitespace-nowrap">{cop(c.valor)}</span>
        </div>
      ))}
    </div>
  );
}
