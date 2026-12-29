/* eslint-disable @next/next/no-img-element */
"use client";

import { useState } from "react";
import { Button, Icon, SegmentedControl, cx } from "@/components/ui";
import { fechaHora } from "@/lib/formato";
import { subirSoporte, urlSoporte } from "@/lib/fotos";
import { SUPERVISION } from "@/lib/roles";
import { useSesion } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { MAX_SOPORTES, MEDIOS, nombreMedio } from "@/lib/ventas";
import { cambiarMedio, quitarSoporte } from "@/server/ventas";
import type { MedioPago, Venta } from "@/lib/types";

const esPdf = (archivo: string) => archivo.endsWith(".pdf");

/** Botón para tomar o elegir la foto del pago; casi siempre es una captura, por eso no abre directo la cámara. */
export function ElegirSoporte(props: { texto: string; ocupado?: boolean; onElegir: (f: File) => void }) {
  return (
    <label
      className={cx(
        "es-btn es-btn--secondary es-btn--md relative cursor-pointer self-start focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent",
        props.ocupado && "pointer-events-none opacity-60",
      )}
    >
      <Icon name="plus" />
      {props.texto}
      <input
        type="file"
        className="sr-only"
        accept="image/*,application/pdf"
        disabled={props.ocupado}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) props.onElegir(f);
        }}
      />
    </label>
  );
}

/** Con qué se pagó y sus comprobantes. Es interno: no sale en el comprobante de venta que recibe el cliente. */
export function PagoVenta({ venta: v, onCambio }: { venta: Venta; onCambio: (v: Venta) => void }) {
  const { usuario } = useSesion();
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");
  const supervisa = !!usuario && SUPERVISION.includes(usuario.rol);
  // Ya pagada, el método solo lo corrige administración o coordinación.
  const cambia = !v.anulada && (supervisa || v.pago === "pendiente");

  async function hacer(tarea: () => Promise<Venta>) {
    setOcupado(true);
    setFallo("");
    try {
      onCambio(await tarea());
    } catch (e) {
      setFallo((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section className="flex flex-col gap-3" aria-label="Pago de la venta">
      <div className="es-caption-label">Método de pago</div>
      {cambia ? (
        <SegmentedControl
          className="max-w-full self-start overflow-x-auto"
          label="Método de pago"
          options={MEDIOS}
          value={v.medio}
          onChange={(m) => {
            if (m !== v.medio && !ocupado)
              void hacer(async () => (await pedir(cambiarMedio(v.id, m as MedioPago))).venta);
          }}
        />
      ) : (
        <div className="callout">{nombreMedio(v.medio)}</div>
      )}
      <div className="es-caption-label">Comprobante de pago</div>
      {v.soportes.length ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Comprobantes de pago">
          {v.soportes.map((s, i) => (
            <li key={s.archivo} className="flex items-center gap-3">
              <a
                href={urlSoporte(v.id, s)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex size-16 flex-none items-center justify-center overflow-hidden rounded-md border border-hairline bg-surface-sunken"
                aria-label={`Ver comprobante de pago ${i + 1}`}
              >
                {esPdf(s.archivo) ? (
                  <span className="callout font-semibold">PDF</span>
                ) : (
                  <img src={urlSoporte(v.id, s)} alt="" className="size-full object-cover" />
                )}
              </a>
              <span className="footnote min-w-0 flex-1 text-ink-secondary">
                {fechaHora(s.en)}
                <br />
                {s.por}
              </span>
              {supervisa && !v.anulada ? (
                <Button
                  variant="plain"
                  size="sm"
                  className="text-danger-text"
                  disabled={ocupado}
                  onClick={() => hacer(async () => (await pedir(quitarSoporte(v.id, s.archivo))).venta)}
                >
                  Quitar
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : v.anulada ? (
        <div className="callout text-ink-secondary">Sin comprobante.</div>
      ) : null}
      {v.anulada || v.soportes.length >= MAX_SOPORTES ? null : (
        <ElegirSoporte
          texto={ocupado ? "Guardando…" : v.soportes.length ? "Agregar otro" : "Agregar foto del pago"}
          ocupado={ocupado}
          onElegir={(f) => hacer(() => subirSoporte(v.id, f))}
        />
      )}
      {fallo ? (
        <div className="callout text-danger-text" role="alert">
          {fallo}
        </div>
      ) : null}
    </section>
  );
}
