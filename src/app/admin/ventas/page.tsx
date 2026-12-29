"use client";

import { useState } from "react";
import Link from "next/link";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { ListaMovil, VolverALista, claseInspector } from "@/components/admin/movil";
import {
  Badge,
  Button,
  DataTable,
  Icon,
  SegmentedControl,
  StatCard,
  TextField,
  cx,
  type DataColumn,
} from "@/components/ui";
import { cop, esHoy, fechaHora } from "@/lib/formato";
import { PagoVenta } from "@/components/ventas/PagoVenta";
import { EstadoPagoBadge } from "@/components/ventas/EstadoPagoBadge";
import { textoSeriales } from "@/lib/inventario";
import { useSesion } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useTiendas } from "@/lib/useTiendas";
import { SelectorTienda } from "@/components/Tiendas";
import { useVentasEnVivo } from "@/lib/useVentasEnVivo";
import {
  ESTADOS_VENTA,
  documentoCliente,
  estadoVenta,
  nombreDescuento,
  numeroVenta,
  porCobrar,
  sumaVentas,
  textoGarantia,
  totalesVenta,
  valorLinea,
  type EstadoVenta,
} from "@/lib/ventas";
import { anularVenta, marcarFacturada, marcarPago, type RespuestaVenta } from "@/server/ventas";
import type { Venta } from "@/lib/types";

// Registro de ventas: buscar, ver las facturas electrónicas pendientes,
// marcarlas como emitidas y anular con motivo.

type Filtro = "todas" | "porcobrar" | EstadoVenta;
const FILTROS: { value: Filtro; label: string }[] = [
  { value: "todas", label: "Todas" },
  { value: "porcobrar", label: "Por cobrar" },
  { value: "porfacturar", label: "Por facturar" },
  { value: "facturada", label: "Facturadas" },
  { value: "anulada", label: "Anuladas" },
];
const pasa = (v: Venta, f: Filtro) => f === "todas" || (f === "porcobrar" ? porCobrar(v) : estadoVenta(v) === f);
const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const ventasTxt = (n: number) => `${n} ${n === 1 ? "venta" : "ventas"}`;

const Estado = ({ venta }: { venta: Venta }) => {
  const e = ESTADOS_VENTA[estadoVenta(venta)];
  return <Badge tone={e.tono}>{e.nombre}</Badge>;
};

const COLUMNAS: DataColumn<Venta>[] = [
  { key: "numero", label: "No.", mono: true, render: numeroVenta },
  { key: "cliente", label: "Cliente", render: (v) => v.cliente.nombre },
  {
    key: "fecha",
    label: "Fecha",
    render: (v) => <span className="es-table__secondary">{fechaHora(v.creadoEn)}</span>,
  },
  { key: "total", label: "Total", align: "right", mono: true, render: (v) => cop(v.total) },
  { key: "pago", label: "Pago", render: (v) => <EstadoPagoBadge venta={v} /> },
  { key: "estado", label: "Estado", render: (v) => <Estado venta={v} /> },
];

export default function RegistroVentasPage() {
  const { ventas: todas, error, cambiar } = useVentasEnVivo();
  const tienda = useTiendas();
  const ventas = todas && todas.filter((v) => !tienda.vista || v.tiendaId === tienda.vista);
  const admin = useSesion().usuario?.rol === "admin";
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [busqueda, setBusqueda] = useState("");
  const [selId, setSelId] = useState<string | null>(null);

  if (!ventas) {
    return error ? (
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <div className="title-3">No se pudieron cargar las ventas</div>
        <div className="callout text-ink-secondary">{error}</div>
      </main>
    ) : null;
  }

  const q = sinTildes(busqueda.trim());
  const filtradas = ventas.filter(
    (v) =>
      pasa(v, filtro) &&
      (!q ||
        sinTildes(
          `${numeroVenta(v)} ${v.cliente.nombre} ${v.cliente.documento} ${v.lineas.flatMap((l) => l.imeis ?? []).join(" ")}`,
        ).includes(q)),
  );
  const sel = filtradas.find((v) => v.id === selId) ?? filtradas[0] ?? null;

  const hoy = new Date();
  const validas = ventas.filter((v) => !v.anulada);
  const deHoy = validas.filter((v) => esHoy(v.creadoEn));
  const delMes = validas.filter((v) => {
    const f = new Date(v.creadoEn);
    return f.getMonth() === hoy.getMonth() && f.getFullYear() === hoy.getFullYear();
  });
  const pendientes = ventas.filter((v) => estadoVenta(v) === "porfacturar");
  const vacio = ventas.length
    ? "No hay ventas con este filtro."
    : "Aún no hay ventas. Registra la primera con «Nueva venta».";

  return (
    <>
      <main className="flex min-w-0 flex-[999_1_600px] flex-col gap-4 p-4 lg:gap-6 lg:p-6">
        <header className="flex min-h-14 flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h1 className="title-1 m-0">Ventas</h1>
            <div className="callout text-ink-secondary">Comprobantes de venta y facturas electrónicas por emitir.</div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-3 sm:w-auto">
            <TextField
              className="w-full sm:w-65"
              placeholder="Buscar por número, cliente, documento o IMEI"
              leading="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
            <Link href="/ventas/nueva" className="es-btn es-btn--primary es-btn--md">
              <Icon name="plus" />
              Nueva venta
            </Link>
          </div>
        </header>

        <SelectorTienda todas />
        <div className="hidden grid-cols-3 gap-4 lg:grid">
          <StatCard label="Ventas de hoy" value={cop(sumaVentas(deHoy))} hint={ventasTxt(deHoy.length)} />
          <StatCard label="Ventas del mes" value={cop(sumaVentas(delMes))} hint={ventasTxt(delMes.length)} />
          <StatCard label="Facturas electrónicas pendientes" value={String(pendientes.length)} />
        </div>

        <SegmentedControl
          className="self-start overflow-x-auto max-lg:max-w-full"
          label="Filtrar ventas"
          options={FILTROS.map((f) => ({ ...f, count: ventas.filter((v) => pasa(v, f.value)).length }))}
          value={filtro}
          onChange={(v) => {
            setFiltro(v as Filtro);
            setSelId(null);
          }}
        />

        <div>
          <DataTable
            className="hidden overflow-x-auto lg:block"
            columns={
              tienda.varias && !tienda.vista
                ? COLUMNAS.toSpliced(2, 0, {
                    key: "tienda",
                    label: "Tienda",
                    render: (v) => tienda.nombre(v.tiendaId),
                  })
                : COLUMNAS
            }
            rows={filtradas}
            rowKey="id"
            selectedKey={sel?.id}
            onRowClick={(v) => setSelId(v.id)}
            emptyText={vacio}
          />
          <ListaMovil
            filas={filtradas}
            tarjeta={(v) => ({
              titulo: v.cliente.nombre,
              detalle: `${numeroVenta(v)} · ${fechaHora(v.creadoEn)}${tienda.varias ? ` · ${tienda.nombre(v.tiendaId)}` : ""}`,
              lado: (
                <>
                  <span className="data">{cop(v.total)}</span>
                  <EstadoPagoBadge venta={v} />
                  {v.anulada ? <Badge tone="danger">Anulada</Badge> : null}
                  {estadoVenta(v) === "porfacturar" ? <Badge tone="warning">Por facturar</Badge> : null}
                </>
              ),
            })}
            onElegir={(v) => setSelId(v.id)}
            vacio={vacio}
          />
        </div>
      </main>

      {sel ? (
        <Detalle
          key={sel.id}
          venta={sel}
          admin={admin}
          abierto={sel.id === selId}
          onCerrar={() => setSelId(null)}
          onCambio={cambiar}
        />
      ) : null}
    </>
  );
}

function Detalle(props: {
  venta: Venta;
  /** Solo administración factura y anula. */ admin: boolean;
  abierto: boolean;
  onCerrar: () => void;
  onCambio: (v: Venta) => void;
}) {
  const v = props.venta;
  const c = v.cliente;
  const { varias, nombre } = useTiendas();
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");
  const [factura, setFactura] = useState("");
  const [anulando, setAnulando] = useState(false);
  const [motivo, setMotivo] = useState("");

  async function enviar(accion: Promise<RespuestaVenta>) {
    setOcupado(true);
    setFallo("");
    try {
      props.onCambio((await pedir(accion)).venta);
    } catch (e) {
      setFallo((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <aside className={cx(claseInspector(props.abierto), "cambio")} aria-label="Detalle de la venta">
      <VolverALista onClick={props.onCerrar} />
      <div className="flex flex-col items-start gap-2">
        <div className="callout text-ink-secondary">{numeroVenta(v)}</div>
        <h2 className="title-2 m-0">{c.nombre}</h2>
        <div className="flex flex-wrap gap-1.5">
          <Estado venta={v} />
          <EstadoPagoBadge venta={v} />
        </div>
      </div>

      <section className="flex flex-col">
        {v.lineas.map((l, i) => (
          <div key={i} className="fila">
            <span className="min-w-0">
              {l.cantidad} × {l.descripcion}
              {l.detalle ? <span className="footnote block text-ink-secondary">{l.detalle}</span> : null}
              {l.imeis?.length ? (
                <span className="footnote block text-ink-secondary">{textoSeriales(l.imeis)}</span>
              ) : null}
              {l.tiendaId ? (
                <span className="footnote block text-ink-secondary">Sale de {nombre(l.tiendaId)}</span>
              ) : null}
              {l.garantia ? (
                <span className="footnote block text-ink-secondary">{textoGarantia(l, v.creadoEn)}</span>
              ) : null}
            </span>
            <span className="data whitespace-nowrap">{cop(valorLinea(l))}</span>
          </div>
        ))}
        {v.descuento ? (
          <div className="fila">
            <span>{nombreDescuento(totalesVenta(v.lineas, v.descuento))}</span>
            <span className="data whitespace-nowrap">-{cop(v.descuento)}</span>
          </div>
        ) : null}
        <div className="fila">
          <b>Total</b>
          <b className="data">{cop(v.total)}</b>
        </div>
      </section>

      <section className="callout flex flex-col gap-1 text-ink-secondary">
        {v.pagadoEn ? (
          <div>
            Marcada como pagada {fechaHora(v.pagadoEn)} por {v.pagadoPor}
          </div>
        ) : null}
        <div>
          Registrada {fechaHora(v.creadoEn)} por {v.creadoPor}
          {varias ? ` en ${nombre(v.tiendaId)}` : ""}
        </div>
        {[documentoCliente(c), c.correo, c.cel, c.dir].filter(Boolean).map((t) => (
          <div key={t}>{t}</div>
        ))}
        {v.notas ? <div>Observaciones: {v.notas}</div> : null}
        {v.facturaNumero ? <div>Factura electrónica: {v.facturaNumero}</div> : null}
        {v.anulada ? <div>Motivo de la anulación: {v.motivoAnulacion}</div> : null}
      </section>

      <PagoVenta venta={v} onCambio={props.onCambio} />

      {props.admin && estadoVenta(v) === "porfacturar" ? (
        <section className="flex flex-col gap-3 rounded-md bg-surface-sunken p-3">
          <div className="callout">
            <b>El cliente pidió factura electrónica.</b> Emítela en el proveedor y escribe aquí su número.
          </div>
          <TextField
            className="max-w-none"
            outlined
            label="Número de la factura electrónica"
            value={factura}
            onChange={(e) => setFactura(e.target.value)}
          />
          <Button disabled={ocupado || !factura.trim()} onClick={() => enviar(marcarFacturada(v.id, factura))}>
            Marcar como emitida
          </Button>
        </section>
      ) : null}

      <div className="mt-auto flex flex-col gap-3 pt-4">
        {fallo ? (
          <div className="callout text-danger-text" role="alert">
            {fallo}
          </div>
        ) : null}
        <Link href={`/ventas/${v.id}`} className="es-btn es-btn--primary es-btn--md">
          Ver comprobante
        </Link>
        {v.anulada ? null : (
          <Button variant="secondary" disabled={ocupado} onClick={() => enviar(marcarPago(v.id, porCobrar(v)))}>
            {porCobrar(v) ? "Marcar como pagada" : "Devolver a pendiente de pago"}
          </Button>
        )}
        {v.anulada || !props.admin ? null : (
          <Button variant="danger" size="sm" disabled={ocupado} onClick={() => setAnulando(true)}>
            Anular venta
          </Button>
        )}
      </div>

      <ConfirmSheet
        open={anulando}
        title={`¿Anular la venta ${numeroVenta(v)}?`}
        description={
          v.electronica === "emitida"
            ? "Queda en el registro como anulada y no se puede deshacer. La factura electrónica no se anula aquí: haz la nota crédito en el proveedor."
            : "Queda en el registro como anulada, con el motivo, y conserva su número. No se puede deshacer."
        }
        cancelLabel="Conservar venta"
        confirmLabel="Anular venta"
        onCancel={() => setAnulando(false)}
        onConfirm={() => {
          if (motivo.trim().length < 5) return setFallo("Escribe el motivo de la anulación.");
          setAnulando(false);
          enviar(anularVenta(v.id, motivo));
        }}
      >
        <TextField
          className="mt-4 max-w-none"
          outlined
          label="Motivo"
          placeholder="Ej: el cliente devolvió el producto"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          error={anulando && fallo ? fallo : undefined}
        />
      </ConfirmSheet>
    </aside>
  );
}
