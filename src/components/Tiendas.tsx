"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Cantidad, Chips, Seriales, unidades } from "@/components/inventario/piezas";
import { disponibles, enTienda } from "@/lib/inventario";
import { pedir } from "@/lib/useContrato";
import { useTiendas } from "@/lib/useTiendas";
import { trasladosPorAtender } from "@/server/traslados";
import type { Identifica, Reparto, Variante } from "@/lib/types";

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

/**
 * Cuántas unidades en cada tienda, o sus IMEI. Administración y coordinación llenan todas a la vez;
 * con una sola tienda, o para quien trabaja en la suya, es un solo campo.
 */
export function UnidadesPorTienda(props: {
  label: string;
  lleva: Identifica;
  valor: Reparto[];
  onChange: (v: Reparto[]) => void;
  error?: string;
}) {
  const t = useTiendas();
  const { label, lleva, valor } = props;
  const de = (id: string) => valor.find((r) => r.tiendaId === id) ?? { tiendaId: id, cantidad: 0, seriales: [] };
  // Si el producto pasa a llevar IMEI, lo que se hubiera escrito por cantidad ya no cuenta.
  const cuantos = (id: string) => (lleva ? de(id).seriales.length : de(id).cantidad);
  const poner = (r: Reparto) => props.onChange([...valor.filter((x) => x.tiendaId !== r.tiendaId), r]);
  const campo = (id: string, texto: string, error?: string) =>
    lleva ? (
      <Seriales
        lleva={lleva}
        valor={de(id).seriales}
        onChange={(seriales) => poner({ tiendaId: id, cantidad: seriales.length, seriales })}
        error={error}
      />
    ) : (
      <Cantidad
        label={texto}
        valor={de(id).cantidad}
        onChange={(cantidad) => poner({ tiendaId: id, cantidad, seriales: [] })}
        error={error}
      />
    );
  if (!t.varias || !t.supervisa) return campo(t.actual, label, props.error);
  const total = t.activas.reduce((n, x) => n + cuantos(x.id), 0);
  return (
    <div role="group" aria-label={`${label} por tienda`} className="flex flex-col gap-3">
      <div className="callout flex justify-between gap-3 text-ink-secondary">
        <span>{lleva ? "Unidades" : label} por tienda</span>
        <span role="status">Total: {unidades(total)}</span>
      </div>
      {t.activas.map((x) =>
        lleva ? (
          <div
            key={x.id}
            role="group"
            aria-label={x.nombre}
            className="flex flex-col gap-2 border-t border-hairline pt-3"
          >
            <span className="headline">
              {x.nombre}
              <span className="callout text-ink-secondary"> · {unidades(cuantos(x.id))}</span>
            </span>
            {campo(x.id, x.nombre)}
          </div>
        ) : (
          <div key={x.id}>{campo(x.id, x.nombre)}</div>
        ),
      )}
      {props.error ? (
        <div className="callout text-danger-text" role="alert">
          {props.error}
        </div>
      ) : null}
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
