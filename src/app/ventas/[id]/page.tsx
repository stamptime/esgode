"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Aviso } from "@/components/contratos/Marco";
import { Badge, Button, Icon } from "@/components/ui";
import { Comprobante } from "@/components/ventas/Comprobante";
import { PagoVenta } from "@/components/ventas/PagoVenta";
import { EstadoPagoBadge } from "@/components/ventas/EstadoPagoBadge";
import { SUPERVISION, VENTAS } from "@/lib/roles";
import { useRequerirRol } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { ESTADOS_VENTA, estadoVenta, numeroVenta, porCobrar, resumenVenta } from "@/lib/ventas";
import { marcarPago, obtenerVenta } from "@/server/ventas";
import type { Venta } from "@/lib/types";

// Comprobante de una venta. El PDF sale de la impresión del navegador
// («Guardar como PDF»), igual que en los contratos.

export default function VentaPage() {
  const usuario = useRequerirRol(VENTAS);
  const { id } = useParams<{ id: string }>();
  const sinFoto = useSearchParams().get("foto") === "no";
  const [venta, setVenta] = useState<Venta | null>(null);
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [escala, setEscala] = useState(1);

  useEffect(() => {
    let vigente = true;
    pedir(obtenerVenta(id))
      .then((r) => vigente && setVenta(r.venta))
      .catch((e: Error) => vigente && setError(e.message));
    return () => {
      vigente = false;
    };
  }, [id]);
  // En celular la hoja se reduce al ancho de la pantalla; al imprimir, tamaño real.
  useEffect(() => {
    const ajustar = () => setEscala(Math.min(1, (window.innerWidth - 32) / 816));
    ajustar();
    window.addEventListener("resize", ajustar);
    return () => window.removeEventListener("resize", ajustar);
  }, []);

  if (!usuario) return null;
  const volver = SUPERVISION.includes(usuario.rol) ? "/admin/ventas" : "/ventas";
  if (!venta)
    return error ? (
      <Aviso
        titulo="No se pudo abrir la venta"
        texto={error}
        accion={
          <Link className="es-btn es-btn--secondary es-btn--md" href={volver}>
            Volver
          </Link>
        }
      />
    ) : null;

  const estado = ESTADOS_VENTA[estadoVenta(venta)];
  const cel = venta.cliente.cel.replace(/\D/g, "");
  const destino = cel.length === 10 ? `57${cel}` : "";

  async function pagada() {
    setOcupado(true);
    setError("");
    try {
      setVenta((await pedir(marcarPago(venta!.id, true))).venta);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  function imprimir() {
    const titulo = document.title;
    document.title = `Comprobante ${numeroVenta(venta!)}`;
    window.print();
    document.title = titulo;
  }

  return (
    <div className="doc-impresion min-h-dvh bg-surface-sunken">
      <header className="no-imprimir sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-hairline bg-surface px-4 py-3">
        <Link
          href={volver}
          aria-label="Volver a ventas"
          className="inline-flex size-9 flex-none items-center justify-center rounded-md text-accent-text"
        >
          <Icon name="chevron" size="lg" className="rotate-180" />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
          <h1 className="headline m-0">Venta {numeroVenta(venta)}</h1>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={estado.tono}>{estado.nombre}</Badge>
            <EstadoPagoBadge venta={venta} />
          </div>
          {error ? (
            <div className="callout text-danger-text" role="alert">
              {error}
            </div>
          ) : null}
        </div>
        {porCobrar(venta) ? (
          <Button variant="secondary" icon="check" className="max-sm:w-full" disabled={ocupado} onClick={pagada}>
            Marcar como pagada
          </Button>
        ) : null}
        <div className="flex gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
          {venta.anulada ? null : (
            <a
              className="es-btn es-btn--secondary es-btn--md"
              href={`https://wa.me/${destino}?text=${encodeURIComponent(resumenVenta(venta))}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="whatsapp" />
              WhatsApp
            </a>
          )}
          <Button onClick={imprimir}>Imprimir o guardar PDF</Button>
        </div>
      </header>
      <div className="no-imprimir mx-auto w-full max-w-[816px] px-4 pt-4">
        <div className="es-card p-4">
          {sinFoto && !venta.soportes.length ? (
            <div className="callout mb-3 text-danger-text" role="alert">
              La venta quedó registrada, pero la foto del pago no se subió. Agrégala aquí.
            </div>
          ) : null}
          <PagoVenta venta={venta} onCambio={setVenta} />
        </div>
      </div>
      <div className="doc doc-paginas flex flex-col items-center px-4 py-6" style={{ zoom: escala }}>
        <Comprobante venta={venta} />
      </div>
    </div>
  );
}
