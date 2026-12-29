"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Marco, Visto } from "@/components/contratos/Marco";
import { Button, SegmentedControl, TextField } from "@/components/ui";
import { cop, nombreDe } from "@/lib/formato";
import { useRequerirRol, useStore } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import {
  DOCUMENTOS,
  EMISORES,
  IVA,
  MAX_LINEAS,
  MEDIOS,
  erroresVenta,
  limpiarVenta,
  totalesVenta,
  valorLinea,
} from "@/lib/ventas";
import { crearVenta } from "@/server/ventas";
import type { Acreedor, Datos, LineaVenta, MedioPago, Producto, TipoDocumento, Usuario, VentaNueva } from "@/lib/types";

// Nueva venta en una sola pantalla: productos, cliente, pago y si el cliente
// pide factura electrónica. Al registrarla queda numerada y ya no se edita.

const VACIA: VentaNueva = {
  emisor: null,
  cliente: { nombre: "", tipoDoc: "cc", documento: "", correo: "", cel: "", dir: "" },
  lineas: [],
  medio: "efectivo",
  notas: "",
  electronica: false,
};
const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const soloNumero = (s: string) => Number(s.replace(/\D/g, "").slice(0, 9));

export default function NuevaVentaPage() {
  const usuario = useRequerirRol(["staff", "admin"]);
  const datos = useStore();
  if (!usuario) return null;
  return <Formulario usuario={usuario} datos={datos} />;
}

function Formulario({ usuario, datos }: { usuario: Usuario; datos: Datos }) {
  const router = useRouter();
  // El mismo id en cada reintento: si la respuesta se pierde, la venta no se duplica.
  const [id] = useState(() => crypto.randomUUID());
  const [d, setD] = useState<VentaNueva>(VACIA);
  const [busca, setBusca] = useState("");
  const [intentado, setIntentado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");

  const cambiar = (parche: Partial<VentaNueva>) => setD((p) => ({ ...p, ...parche }));
  const cliente = (parche: Partial<VentaNueva["cliente"]>) =>
    setD((p) => ({ ...p, cliente: { ...p.cliente, ...parche } }));
  const linea = (i: number, parche: Partial<LineaVenta>) =>
    setD((p) => ({ ...p, lineas: p.lineas.map((l, j) => (j === i ? { ...l, ...parche } : l)) }));

  function agregar(p?: Producto) {
    const nueva: LineaVenta = {
      productoId: p?.id ?? null,
      descripcion: p ? `${nombreDe(datos.marcas, p.marcaId)} ${p.nombre}` : busca.trim(),
      detalle: "",
      cantidad: 1,
      precio: p?.precio ?? 0,
    };
    setD((x) => ({ ...x, lineas: [...x.lineas, nueva] }));
    setBusca("");
  }

  const errores = erroresVenta(limpiarVenta(d));
  const error = (k: string) => (intentado ? errores[k] : undefined);
  const totales = totalesVenta(d.lineas);
  const q = sinTildes(busca.trim());
  const sugeridos = q
    ? datos.productos
        .filter((p) => p.activo && sinTildes(`${nombreDe(datos.marcas, p.marcaId)} ${p.nombre}`).includes(q))
        .slice(0, 5)
    : [];
  const lleno = d.lineas.length >= MAX_LINEAS;

  async function registrar() {
    setIntentado(true);
    if (Object.keys(errores).length) return setFallo("Revisa los campos marcados.");
    setOcupado(true);
    setFallo("");
    try {
      await pedir(crearVenta(id, d));
      router.replace(`/ventas/${id}`);
    } catch (e) {
      setFallo((e as Error).message);
      setOcupado(false);
    }
  }

  return (
    <Marco
      volver={usuario.rol === "admin" ? "/admin/ventas" : "/ventas"}
      volverLabel="Volver a ventas"
      titulo="Nueva venta"
      pie={
        <>
          {fallo ? (
            <div className="callout text-danger-text" role="alert">
              {fallo}
            </div>
          ) : null}
          <div className="flex items-baseline justify-between">
            <span className="callout text-ink-secondary">Total, IVA incluido</span>
            <span className="title-3">{cop(totales.total)}</span>
          </div>
          <Button size="lg" pill disabled={ocupado} onClick={registrar}>
            {ocupado ? "Registrando…" : "Registrar venta"}
          </Button>
        </>
      }
    >
      <section className="flex flex-col gap-2">
        <div className="es-caption-label">Quién vende</div>
        <SegmentedControl
          className="self-start"
          label="Quién vende"
          options={(["elex", "esmer"] as const).map((k) => ({ value: k, label: EMISORES[k].nombre }))}
          value={d.emisor ?? ""}
          onChange={(v) => cambiar({ emisor: v as Acreedor })}
        />
        {error("emisor") ? <div className="footnote text-danger-text">{error("emisor")}</div> : null}
      </section>

      <section className="flex flex-col gap-3">
        <div className="es-caption-label">Productos</div>
        {d.lineas.map((l, i) => (
          <div key={i} role="group" aria-label={`Producto ${i + 1}`} className="es-card flex flex-col gap-3 p-4">
            <TextField
              className="max-w-none"
              label="Producto"
              value={l.descripcion}
              onChange={(e) => linea(i, { descripcion: e.target.value })}
              error={error(`descripcion${i}`)}
            />
            <TextField
              className="max-w-none"
              label="Serial, IMEI o detalle"
              placeholder="Opcional"
              value={l.detalle}
              onChange={(e) => linea(i, { detalle: e.target.value })}
            />
            <div className="grid grid-cols-[88px_1fr] gap-3">
              <TextField
                className="max-w-none"
                label="Cantidad"
                inputMode="numeric"
                value={l.cantidad ? String(l.cantidad) : ""}
                onChange={(e) => linea(i, { cantidad: Math.min(soloNumero(e.target.value), 999) })}
                error={error(`cantidad${i}`)}
              />
              <TextField
                className="max-w-none"
                label="Precio por unidad"
                placeholder="$ 0"
                inputMode="numeric"
                value={l.precio ? cop(l.precio) : ""}
                onChange={(e) => linea(i, { precio: soloNumero(e.target.value) })}
                error={error(`precio${i}`)}
              />
            </div>
            <div className="flex items-center justify-between">
              <Button
                variant="plain"
                size="sm"
                className="text-danger-text"
                onClick={() => setD((p) => ({ ...p, lineas: p.lineas.filter((_, j) => j !== i) }))}
              >
                Quitar
              </Button>
              <span className="data">{cop(valorLinea(l))}</span>
            </div>
          </div>
        ))}
        {lleno ? (
          <div className="footnote text-ink-secondary">Una venta lleva hasta {MAX_LINEAS} productos.</div>
        ) : (
          <>
            <TextField
              className="max-w-none"
              label="Agregar producto"
              placeholder="Busca en el catálogo o escribe el nombre"
              leading="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              error={error("lineas")}
            />
            {q ? (
              <div className="es-card flex flex-col overflow-hidden p-0">
                {sugeridos.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="flex min-h-11 cursor-pointer items-center justify-between gap-3 border-b border-hairline px-4 py-2.5 text-left active:bg-surface-hover"
                    onClick={() => agregar(p)}
                  >
                    <span className="callout">
                      {nombreDe(datos.marcas, p.marcaId)} {p.nombre}
                    </span>
                    <span className="data whitespace-nowrap">{cop(p.precio)}</span>
                  </button>
                ))}
                <button
                  type="button"
                  className="callout min-h-11 cursor-pointer px-4 py-2.5 text-left font-semibold text-accent-text active:bg-surface-hover"
                  onClick={() => agregar()}
                >
                  Agregar «{busca.trim()}» sin catálogo
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="es-caption-label">Cliente</div>
        <TextField
          className="max-w-none"
          label="Nombre o razón social"
          autoComplete="off"
          value={d.cliente.nombre}
          onChange={(e) => cliente({ nombre: e.target.value })}
          error={error("nombre")}
        />
        <button
          type="button"
          role="checkbox"
          aria-checked={d.electronica}
          className={d.electronica ? "casilla casilla--on" : "casilla"}
          onClick={() => cambiar({ electronica: !d.electronica })}
        >
          <Visto />
          <span className="flex flex-col gap-0.5">
            <span className="headline">El cliente requiere factura electrónica</span>
            <span className="callout text-ink-secondary">
              La venta queda pendiente para que administración la emita en el proveedor.
            </span>
          </span>
        </button>
        <SegmentedControl
          className="self-start"
          label="Tipo de documento"
          options={DOCUMENTOS}
          value={d.cliente.tipoDoc}
          onChange={(v) => cliente({ tipoDoc: v as TipoDocumento })}
        />
        <TextField
          className="max-w-none"
          label="Número de documento"
          placeholder={d.electronica ? undefined : "Opcional"}
          hint={d.cliente.tipoDoc === "nit" ? "Con el dígito de verificación, por ejemplo 900123456-7." : undefined}
          value={d.cliente.documento}
          onChange={(e) => cliente({ documento: e.target.value })}
          error={error("documento")}
        />
        <TextField
          className="max-w-none"
          label="Correo"
          type="email"
          inputMode="email"
          placeholder={d.electronica ? undefined : "Opcional"}
          value={d.cliente.correo}
          onChange={(e) => cliente({ correo: e.target.value })}
          error={error("correo")}
        />
        <TextField
          className="max-w-none"
          label="Celular"
          inputMode="tel"
          placeholder="Opcional"
          value={d.cliente.cel}
          onChange={(e) => cliente({ cel: e.target.value })}
        />
        <TextField
          className="max-w-none"
          label="Dirección"
          placeholder="Opcional"
          value={d.cliente.dir}
          onChange={(e) => cliente({ dir: e.target.value })}
        />
      </section>

      <section className="flex flex-col gap-3">
        <div className="es-caption-label">Pago</div>
        <SegmentedControl
          className="max-w-full self-start overflow-x-auto"
          label="Forma de pago"
          options={MEDIOS}
          value={d.medio}
          onChange={(v) => cambiar({ medio: v as MedioPago })}
        />
        <TextField
          className="max-w-none"
          label="Observaciones"
          placeholder="Opcional"
          value={d.notas}
          onChange={(e) => cambiar({ notas: e.target.value })}
        />
        <div className="es-card flex flex-col px-4 py-1">
          <div className="fila">
            <span className="text-ink-secondary">Base sin IVA</span>
            <span>{cop(totales.base)}</span>
          </div>
          <div className="fila">
            <span className="text-ink-secondary">IVA {IVA} % incluido</span>
            <span>{cop(totales.iva)}</span>
          </div>
        </div>
      </section>
    </Marco>
  );
}
