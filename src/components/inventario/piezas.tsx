"use client";

import { useState, type ReactNode } from "react";
import { Badge, Button, TextField, cx } from "@/components/ui";
import { cop } from "@/lib/formato";
import {
  ESTADOS_STOCK,
  MAX_CANTIDAD,
  buscarVariantes,
  disponibles,
  errorSeriales,
  estadoStock,
  leerCodigo,
  nombreCompleto,
  separarSeriales,
} from "@/lib/inventario";
import type { Variante } from "@/lib/types";

export const soloNumero = (s: string, digitos = 9) => Number(s.replace(/\D/g, "").slice(0, digitos));
export const unidades = (n: number) => `${n} ${n === 1 ? "unidad" : "unidades"}`;

export function Chips<T extends string>(props: {
  label: string;
  opciones: { value: T; label: string }[];
  /** Una sola opción, o varias si es un arreglo. */
  valor: T | T[];
  onElegir: (v: T) => void;
}) {
  const varias = Array.isArray(props.valor);
  const on = (v: T) => (varias ? (props.valor as T[]).includes(v) : props.valor === v);
  return (
    <div className="flex flex-wrap gap-2" role={varias ? "group" : "radiogroup"} aria-label={props.label}>
      {props.opciones.map((o) => (
        <button
          key={o.value}
          type="button"
          role={varias ? "checkbox" : "radio"}
          aria-checked={on(o.value)}
          className={cx("chip", on(o.value) && "chip--on")}
          onClick={() => props.onElegir(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Cantidad con botones de restar y sumar. */
export function Cantidad(props: {
  label: string;
  valor: number | null;
  onChange: (n: number) => void;
  error?: string;
}) {
  const n = props.valor ?? 0;
  return (
    <div className="flex items-end gap-2">
      <button
        type="button"
        className="es-btn es-btn--secondary es-btn--lg"
        aria-label={`Restar uno: ${props.label}`}
        disabled={n <= 0}
        onClick={() => props.onChange(n - 1)}
      >
        −
      </button>
      <TextField
        className="max-w-none min-w-0 flex-1"
        label={props.label}
        inputMode="numeric"
        placeholder="0"
        value={props.valor == null ? "" : String(props.valor)}
        onChange={(e) => props.onChange(Math.min(soloNumero(e.target.value, 4), MAX_CANTIDAD))}
        error={props.error}
      />
      <button
        type="button"
        className="es-btn es-btn--secondary es-btn--lg"
        aria-label={`Sumar uno: ${props.label}`}
        onClick={() => props.onChange(Math.min(n + 1, MAX_CANTIDAD))}
      >
        +
      </button>
    </div>
  );
}

/** Lista de IMEI o seriales: se escriben, se pegan varios o se leen con un lector de códigos. */
export function Seriales(props: { valor: string[]; onChange: (l: string[]) => void; error?: string }) {
  const [texto, setTexto] = useState("");
  const [malo, setMalo] = useState("");
  function agregar(t: string) {
    const nuevos = separarSeriales(t).filter((s) => !props.valor.includes(s));
    const error = errorSeriales(nuevos);
    setMalo(error);
    setTexto(error ? t : "");
    if (!error && nuevos.length) props.onChange([...props.valor, ...nuevos]);
  }
  return (
    <div className="flex flex-col gap-2">
      <form
        className="flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          agregar(texto);
        }}
        // Lo escrito sin tocar «Agregar» también cuenta.
        onBlur={() => texto.trim() && agregar(texto)}
        onPaste={(e) => {
          const pegado = e.clipboardData.getData("text");
          if (separarSeriales(pegado).length < 2) return;
          e.preventDefault();
          agregar(pegado);
        }}
      >
        <TextField
          className="max-w-none min-w-0 flex-1"
          label="IMEI o serial"
          placeholder="Escribe, pega o usa el lector"
          autoComplete="off"
          value={texto}
          onChange={(e) => {
            const t = e.target.value;
            // Un IMEI completo entra solo.
            if (/^\s*\d{15}\s*$/.test(t)) return agregar(t);
            setTexto(t);
            setMalo("");
          }}
          error={malo || props.error}
          hint="Uno por cada equipo. Puedes pegar varios a la vez."
        />
        <Button type="submit" variant="tinted" className="mt-6">
          Agregar
        </Button>
      </form>
      {props.valor.length ? (
        <>
          <div className="callout text-ink-secondary" role="status">
            {props.valor.length === 1 ? "1 equipo" : `${props.valor.length} equipos`}
          </div>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {props.valor.map((s) => (
              <li key={s} className="data flex items-center gap-1 rounded-md bg-surface-sunken py-1 pl-2.5">
                {s}
                <button
                  type="button"
                  className="size-8 cursor-pointer text-ink-secondary"
                  aria-label={`Quitar ${s}`}
                  onClick={() => props.onChange(props.valor.filter((x) => x !== s))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** "Quedan 3", "Sin existencias"… Un servicio no se cuenta. */
export function textoStock(v: Variante, mapa: Map<string, Variante>): string {
  const n = disponibles(v, mapa);
  if (n == null) return "Servicio";
  if (n <= 0) return "Sin existencias";
  return v.tipo === "combo" ? `Alcanza para ${n}` : n === 1 ? "Queda 1" : `Quedan ${n}`;
}

export function Stock({ v }: { v: Variante }) {
  if (v.tipo !== "producto") return <Badge>{v.tipo === "combo" ? "Combo" : "Servicio"}</Badge>;
  const e = ESTADOS_STOCK[estadoStock(v)];
  return <Badge tone={e.tono}>{e.nombre}</Badge>;
}

/** Busca y elige una variante por nombre, código o IMEI. Con un lector, Enter la elige de una vez. */
export function BuscarVariante(props: {
  label: string;
  variantes: Variante[];
  mapa: Map<string, Variante>;
  onElegir: (v: Variante, serial?: string) => void;
  error?: string;
  /** Opción final con lo que se escribió, p. ej. crear el producto. */
  otra?: (texto: string, limpiar: () => void) => ReactNode;
}) {
  const [busca, setBusca] = useState("");
  const q = busca.trim();
  const lista = q ? buscarVariantes(props.variantes, q).slice(0, 8) : [];
  function elegir(v: Variante, serial?: string) {
    props.onElegir(v, serial);
    setBusca("");
  }
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const leido = leerCodigo(props.variantes, q);
        if (leido) elegir(leido.variante, leido.serial);
        else if (lista.length === 1) elegir(lista[0]);
      }}
    >
      <TextField
        className="max-w-none"
        label={props.label}
        placeholder="Nombre, código o IMEI"
        leading="search"
        autoComplete="off"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
        error={props.error}
      />
      {q ? (
        <div className="es-card flex flex-col overflow-hidden p-0">
          {lista.map((v) => (
            <button
              key={v.id}
              type="button"
              className="flex min-h-11 cursor-pointer items-center justify-between gap-3 border-b border-hairline px-4 py-2.5 text-left last:border-b-0 active:bg-surface-hover"
              onClick={() => elegir(v, leerCodigo([v], q)?.serial)}
            >
              <span className="flex min-w-0 flex-col">
                <span className="callout">{nombreCompleto(v)}</span>
                <span className="footnote text-ink-secondary">{textoStock(v, props.mapa)}</span>
              </span>
              <span className="data whitespace-nowrap">{cop(v.precio)}</span>
            </button>
          ))}
          {props.otra?.(q, () => setBusca("")) ??
            (lista.length ? null : (
              <div className="callout px-4 py-3 text-ink-secondary">No está en el inventario.</div>
            ))}
        </div>
      ) : null}
    </form>
  );
}

export function Fallo({ texto }: { texto: string }) {
  return texto ? (
    <div className="callout text-danger-text" role="alert">
      {texto}
    </div>
  ) : null;
}
