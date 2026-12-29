"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Chips } from "@/components/inventario/piezas";
import { disponibles, enTienda } from "@/lib/inventario";
import { pedir } from "@/lib/useContrato";
import { useTiendas } from "@/lib/useTiendas";
import { trasladosPorAtender } from "@/server/traslados";
import type { Variante } from "@/lib/types";

/** Elige la tienda que se ve o donde se trabaja. Con una sola tienda no aparece; quien no supervisa solo ve cuál es la suya. */
export function SelectorTienda({ todas, label = "Tienda" }: { todas?: boolean; label?: string }) {
  const t = useTiendas();
  if (!t.varias) return null;
  if (!t.supervisa)
    return (
      <div className="callout text-ink-secondary">
        {label}: {t.nombre(t.propia)}
      </div>
    );
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="callout text-ink-secondary">{label}</span>
      <Chips
        label={label}
        opciones={[
          ...(todas ? [{ value: "", label: "Todas" }] : []),
          ...t.activas.map((x) => ({ value: x.id, label: x.nombre })),
        ]}
        valor={todas ? t.vista : t.actual}
        onElegir={t.elegir}
      />
    </div>
  );
}

/** "Principal 3 · Norte 2": dónde hay. Con `menos`, solo las otras tiendas. */
export function DondeHay({ v, mapa, menos }: { v: Variante; mapa: Map<string, Variante>; menos?: string }) {
  const t = useTiendas();
  if (!t.varias || v.tipo === "servicio") return null;
  const hay = t.activas
    .filter((x) => x.id !== menos)
    .map((x) => ({ ...x, n: cuantosEn(v, mapa, x.id) }))
    .filter((x) => x.n);
  if (!hay.length) return null;
  return (
    <span className="footnote block text-ink-secondary">
      {menos ? "En otras tiendas: " : ""}
      {hay.map((x) => `${x.nombre} ${x.n}`).join(" · ")}
    </span>
  );
}

/** Cuántos hay en una tienda; un combo, para cuántos alcanza con lo de esa tienda. */
export function cuantosEn(v: Variante, mapa: Map<string, Variante>, tiendaId: string): number {
  // `mapa` puede venir ya filtrado por tienda: lo de cada una está siempre en `stock`.
  const partes = new Map(
    v.componentes.flatMap((c) => {
      const x = mapa.get(c.varianteId);
      return x ? [[x.id, enTienda(x, tiendaId)] as const] : [];
    }),
  );
  return disponibles(enTienda(v, tiendaId), partes) ?? 0;
}

/** Aviso de los traslados que esperan a esta persona. Pregunta al abrir, al volver a la pestaña y cada minuto. */
export function AvisoTraslados() {
  const { varias } = useTiendas();
  const [cuantos, setCuantos] = useState(0);
  useEffect(() => {
    if (!varias) return;
    let vigente = true;
    const preguntar = () => {
      if (document.hidden) return;
      // Es solo un aviso: si falla, la pantalla sigue igual.
      pedir(trasladosPorAtender()).then(
        (r) => vigente && setCuantos(r.cuantos),
        () => {},
      );
    };
    preguntar();
    const reloj = setInterval(preguntar, 60_000);
    document.addEventListener("visibilitychange", preguntar);
    return () => {
      vigente = false;
      clearInterval(reloj);
      document.removeEventListener("visibilitychange", preguntar);
    };
  }, [varias]);
  if (!varias || !cuantos) return null;
  return (
    <Link
      href="/traslados"
      className="es-card callout flex items-center justify-between gap-3 px-4 py-3 text-ink no-underline"
    >
      <span>
        <b>{cuantos === 1 ? "1 traslado por atender" : `${cuantos} traslados por atender`}</b>
      </span>
      <span className="text-accent-text">Ver</span>
    </Link>
  );
}
