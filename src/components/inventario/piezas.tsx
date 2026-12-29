"use client";

import { useRef, useState, type ReactNode } from "react";
import { Badge, Button, TextField, Toggle, cx } from "@/components/ui";
import { verPrecio } from "@/lib/formato";
import {
  ESTADOS_STOCK,
  MAX_CANTIDAD,
  MAX_IMEI_EQUIPO,
  buscarVariantes,
  disponibles,
  errorSerial,
  errorSeriales,
  esImei,
  estadoStock,
  leerCodigo,
  mismoEquipo,
  nombreCompleto,
  partesSerial,
  separarSeriales,
  verSerial,
} from "@/lib/inventario";
import type { Identifica, Variante } from "@/lib/types";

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

/** Los dos interruptores de un producto: si cada unidad tiene IMEI, serial, ambos o ninguno. */
export function LlevaIdentifica(props: { valor: Identifica; onChange: (v: Identifica) => void }) {
  const imei = props.valor === "imei" || props.valor === "ambos";
  const serial = props.valor === "serial" || props.valor === "ambos";
  const cambiar = (i: boolean, s: boolean) => props.onChange(i ? (s ? "ambos" : "imei") : s ? "serial" : "");
  return (
    <div className="flex flex-col items-start gap-3">
      <Toggle checked={imei} label="Este producto tiene IMEI" onChange={(on) => cambiar(on, serial)} />
      <Toggle checked={serial} label="Este producto tiene serial" onChange={(on) => cambiar(imei, on)} />
    </div>
  );
}

type Pide = "imei" | "serial";
const tieneSerial = (equipo: string) => partesSerial(equipo).some((x) => !esImei(x));

/**
 * Equipos por IMEI o serial: se escriben, se pegan varios o se leen con un lector de códigos. A cada
 * equipo se le suman sus otros números (segundo IMEI, serial) sin que cuente como otra unidad.
 */
export function Seriales(props: {
  lleva: Identifica;
  valor: string[];
  onChange: (l: string[]) => void;
  error?: string;
}) {
  const { valor, lleva } = props;
  const formulario = useRef<HTMLFormElement>(null);
  const [texto, setTexto] = useState("");
  const [malo, setMalo] = useState("");
  const [doble, setDoble] = useState(false);
  // Equipo al que le falta un número: el próximo que entre es suyo.
  const [espera, setEspera] = useState<{ equipo: string; pide: Pide } | null>(null);
  const falta = espera && valor.includes(espera.equipo) ? espera : null;
  const pide: Pide = falta?.pide ?? (lleva === "serial" ? "serial" : "imei");
  const nombre = pide === "imei" ? "IMEI" : "Serial";

  /** Lo que sigue para un equipo: su segundo IMEI y después su serial. */
  function siguiente(equipo: string, sinOtroImei = false): typeof espera {
    if (lleva !== "serial" && doble && !sinOtroImei && partesSerial(equipo).filter(esImei).length === 1)
      return { equipo, pide: "imei" };
    return lleva === "ambos" && !tieneSerial(equipo) ? { equipo, pide: "serial" } : null;
  }
  function agregar(t: string) {
    const nuevos = separarSeriales(t);
    const unido = falta && nuevos.length === 1 ? `${falta.equipo}/${nuevos[0]}` : null;
    const otros = unido ? [unido] : nuevos.filter((s) => !valor.some((x) => mismoEquipo(x, s)));
    const lista = unido ? valor.map((s) => (s === falta!.equipo ? unido : s)) : [...valor, ...otros];
    // Uno solo se revisa contra lo que se está pidiendo; una lista pegada, contra lo que lleva el producto.
    const error =
      (nuevos.length === 1 && errorSerial(nuevos[0], nuevos[0].includes("/") ? lleva : pide)) || errorSeriales(lista);
    setMalo(error);
    setTexto(error ? t : "");
    if (error || !otros.length) return;
    props.onChange(lista);
    setEspera(otros.length === 1 ? siguiente(otros[0]) : null);
  }
  function pedirOtro(equipo: string, que: Pide) {
    setEspera({ equipo, pide: que });
    formulario.current?.querySelector("input")?.focus();
  }
  return (
    <div className="flex flex-col gap-2">
      {lleva === "serial" ? null : (
        <Toggle
          checked={doble}
          label="Cada uno trae 2 IMEI (doble SIM)"
          onChange={(on) => {
            setDoble(on);
            setEspera(null);
          }}
        />
      )}
      <form
        ref={formulario}
        className="flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          agregar(texto);
        }}
        // Lo escrito sin tocar «Agregar» también cuenta.
        onBlur={() => texto.trim() && agregar(texto)}
        onPaste={(e) => {
          const pegado = e.clipboardData.getData("text");
          if (separarSeriales(pegado).length < 2 && !pegado.includes("/")) return;
          e.preventDefault();
          agregar(pegado);
        }}
      >
        <TextField
          className="max-w-none min-w-0 flex-1"
          label={
            falta ? `${pide === "imei" ? "Otro IMEI" : "Serial"} del equipo ${partesSerial(falta.equipo)[0]}` : nombre
          }
          placeholder={pide === "imei" ? "15 dígitos" : "Escribe o usa el lector"}
          autoComplete="off"
          value={texto}
          onChange={(e) => {
            const t = e.target.value;
            // Un IMEI completo entra solo.
            if (pide === "imei" && /^\s*\d{15}\s*$/.test(t)) return agregar(t);
            setTexto(t);
            setMalo("");
          }}
          error={malo || props.error}
          hint={falta ? "Queda en el mismo equipo." : "Puedes pegar varios equipos, uno por línea."}
        />
        <Button type="submit" variant="tinted" className="mt-6">
          Agregar
        </Button>
      </form>
      {falta ? (
        <Button
          variant="plain"
          size="sm"
          className="self-start"
          onClick={() => setEspera(falta.pide === "imei" ? siguiente(falta.equipo, true) : null)}
        >
          {falta.pide === "imei" ? "No tiene otro IMEI" : "Seguir sin serial"}
        </Button>
      ) : null}
      {valor.length ? (
        <>
          <div className="callout text-ink-secondary" role="status">
            {valor.length === 1 ? "1 equipo" : `${valor.length} equipos`}
          </div>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {valor.map((s) => {
              const cabe = partesSerial(s).length < MAX_IMEI_EQUIPO && s !== falta?.equipo;
              return (
                <li key={s} className="flex items-center gap-1 rounded-md bg-surface-sunken py-1 pl-2.5">
                  <span className="data flex min-w-0 flex-1 flex-col break-all">
                    {partesSerial(s).map((x) => (
                      <span key={x}>{x}</span>
                    ))}
                  </span>
                  <span className="flex flex-none flex-col items-end">
                    {cabe && lleva !== "serial" ? (
                      <Button variant="plain" size="sm" onClick={() => pedirOtro(s, "imei")}>
                        + Otro IMEI
                      </Button>
                    ) : null}
                    {cabe && lleva === "ambos" && !tieneSerial(s) ? (
                      <Button variant="plain" size="sm" onClick={() => pedirOtro(s, "serial")}>
                        + Serial
                      </Button>
                    ) : null}
                  </span>
                  <button
                    type="button"
                    className="size-9 flex-none cursor-pointer text-ink-secondary"
                    aria-label={`Quitar ${verSerial(s)}`}
                    onClick={() => props.onChange(valor.filter((x) => x !== s))}
                  >
                    ×
                  </button>
                </li>
              );
            })}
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
  /** Algo más de cada una, p. ej. en qué otras tiendas hay. */
  nota?: (v: Variante) => ReactNode;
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
                {props.nota?.(v)}
              </span>
              <span className="data whitespace-nowrap">{verPrecio(v.precio)}</span>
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
