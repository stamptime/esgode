"use client";

import { useState } from "react";
import Link from "next/link";
import { EstadoPagoBadge } from "@/components/ventas/EstadoPagoBadge";
import { Button, SegmentedControl, StatCard } from "@/components/ui";
import { cop, fechaHora } from "@/lib/formato";
import { pedir } from "@/lib/useContrato";
import { useTiendas } from "@/lib/useTiendas";
import { AvisoTraslados, SelectorTienda } from "@/components/Tiendas";
import { useVentasEnVivo } from "@/lib/useVentasEnVivo";
import { nombreMedio, numeroVenta, porCobrar, resumenPagos, sumaVentas } from "@/lib/ventas";
import { marcarPago } from "@/server/ventas";
import type { Venta } from "@/lib/types";

// Dashboard de ventas: lo vendido, pagado y pendiente, al día sin recargar.

type Periodo = "hoy" | "semana" | "mes";
const PERIODOS: { value: Periodo; label: string }[] = [
  { value: "hoy", label: "Hoy" },
  { value: "semana", label: "Últimos 7 días" },
  { value: "mes", label: "Este mes" },
];
function desde(p: Periodo): Date {
  const h = new Date();
  if (p === "mes") return new Date(h.getFullYear(), h.getMonth(), 1);
  return new Date(h.getFullYear(), h.getMonth(), h.getDate() - (p === "semana" ? 6 : 0));
}
const ventasTxt = (n: number) => `${n} ${n === 1 ? "venta" : "ventas"}`;
const RECIENTES = 15;

export default function DashboardPage() {
  const { ventas: todas, error, cambiar } = useVentasEnVivo();
  const tienda = useTiendas();
  const ventas = todas && todas.filter((v) => !tienda.vista || v.tiendaId === tienda.vista);
  const [periodo, setPeriodo] = useState<Periodo>("hoy");

  if (!ventas) {
    return error ? (
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <div className="title-3">No se pudieron cargar las ventas</div>
        <div className="callout text-ink-secondary">{error}</div>
      </main>
    ) : null;
  }

  const inicio = desde(periodo);
  const delPeriodo = ventas.filter((v) => new Date(v.creadoEn) >= inicio);
  const r = resumenPagos(delPeriodo);
  const porTienda = tienda.activas
    .map((t) => ({ nombre: t.nombre, ...resumenPagos(delPeriodo.filter((v) => v.tiendaId === t.id)) }))
    .sort((a, b) => b.total - a.total);
  // Lo que se debe no depende del periodo: primero lo más antiguo.
  const deuda = ventas.filter(porCobrar).reverse();

  return (
    <main className="flex min-w-0 flex-1 flex-col gap-4 p-4 lg:gap-6 lg:p-6">
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="title-1 m-0">Dashboard de ventas</h1>
          <div className={error ? "callout text-danger-text" : "callout text-ink-secondary"} role="status">
            {error ? `Sin actualizar: ${error}` : "En vivo: las ventas aparecen solas."}
          </div>
        </div>
        <SegmentedControl
          label="Periodo"
          options={PERIODOS}
          value={periodo}
          onChange={(v) => setPeriodo(v as Periodo)}
        />
      </header>

      <AvisoTraslados />
      <SelectorTienda todas />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:gap-4">
        <StatCard label="Vendido" value={cop(r.total)} hint={ventasTxt(r.ventas)} />
        <StatCard label="Pagado" value={cop(r.pagado)} hint={ventasTxt(r.ventas - r.pendientes)} />
        <StatCard label="Pendiente de pago" value={cop(r.pendiente)} hint={ventasTxt(r.pendientes)} />
      </div>

      <div className="grid items-start gap-4 lg:gap-6 xl:grid-cols-2">
        <Lista
          titulo="Por cobrar"
          nota={`De todas las fechas: ${ventasTxt(deuda.length)}, ${cop(sumaVentas(deuda))}.`}
          ventas={deuda}
          vacio="No hay ventas pendientes de pago."
          onCambio={cambiar}
        />
        <div className="flex min-w-0 flex-col gap-4 lg:gap-6">
          <Lista
            titulo="Últimas ventas"
            nota={
              delPeriodo.length > RECIENTES
                ? `Las ${RECIENTES} más recientes de ${delPeriodo.length}; el resto está en Ventas.`
                : "Las del periodo elegido."
            }
            ventas={delPeriodo.slice(0, RECIENTES)}
            vacio="Aún no hay ventas en este periodo."
          />
          {tienda.varias && !tienda.vista ? <Cifras titulo="Por tienda" filas={porTienda} /> : null}
          <Cifras titulo="Por asesor" filas={r.asesores} />
        </div>
      </div>
    </main>
  );
}

/** Lo vendido y lo pendiente de cada tienda o asesor. */
function Cifras(props: {
  titulo: string;
  filas: { nombre: string; ventas: number; total: number; pendiente: number }[];
}) {
  return (
    <section className="es-card flex flex-col px-4 py-3" aria-label={props.titulo}>
      <h2 className="headline m-0">{props.titulo}</h2>
      {props.filas.map((a) => (
        <div key={a.nombre} className="fila">
          <span className="min-w-0">
            {a.nombre}
            <span className="footnote block text-ink-secondary">
              {ventasTxt(a.ventas)}
              {a.pendiente ? ` · ${cop(a.pendiente)} pendiente` : ""}
            </span>
          </span>
          <span className="data whitespace-nowrap">{cop(a.total)}</span>
        </div>
      ))}
      {props.filas.length ? null : (
        <div className="callout py-3 text-ink-secondary">Aún no hay ventas en este periodo.</div>
      )}
    </section>
  );
}

/** Ventas con su estado de pago; con `onCambio`, cada una se puede marcar como pagada. */
function Lista(props: { titulo: string; nota: string; ventas: Venta[]; vacio: string; onCambio?: (v: Venta) => void }) {
  const [ocupada, setOcupada] = useState("");
  const [fallo, setFallo] = useState("");

  async function pagada(v: Venta) {
    setOcupada(v.id);
    setFallo("");
    try {
      props.onCambio!((await pedir(marcarPago(v.id, true))).venta);
    } catch (e) {
      setFallo((e as Error).message);
    } finally {
      setOcupada("");
    }
  }

  return (
    <section className="es-card flex min-w-0 flex-col px-4 py-3" aria-label={props.titulo}>
      <h2 className="headline m-0">{props.titulo}</h2>
      <div className="footnote text-ink-secondary">{props.nota}</div>
      {fallo ? (
        <div className="callout text-danger-text" role="alert">
          {fallo}
        </div>
      ) : null}
      {props.ventas.map((v) => (
        <div key={v.id} className="fila items-center">
          <Link href={`/ventas/${v.id}`} className="min-w-0 text-ink no-underline">
            <span className="block truncate">{v.cliente.nombre}</span>
            <span className="footnote block text-ink-secondary">
              {numeroVenta(v)} · {fechaHora(v.creadoEn)} · {v.creadoPor} · {nombreMedio(v.medio)}
            </span>
          </Link>
          <span className="flex flex-none flex-col items-end gap-1.5">
            <span className={v.anulada ? "data line-through" : "data"}>{cop(v.total)}</span>
            {props.onCambio ? (
              <Button variant="secondary" size="sm" disabled={!!ocupada} onClick={() => pagada(v)}>
                Marcar como pagada
              </Button>
            ) : v.anulada ? (
              <span className="footnote text-danger-text">Anulada</span>
            ) : (
              <EstadoPagoBadge venta={v} />
            )}
          </span>
        </div>
      ))}
      {props.ventas.length ? null : <div className="callout py-3 text-ink-secondary">{props.vacio}</div>}
    </section>
  );
}
