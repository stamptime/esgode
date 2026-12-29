"use client";

import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";
import { Button, Icon, cx, type IconName } from "@/components/ui";
import { ancestros, enArbol } from "@/lib/categorias";
import type { Categoria } from "@/lib/types";

// Piezas del explorador de categorías, que funciona como el Finder en vista de columnas.

/** Nombre que se escribe en su sitio: Enter o tocar afuera guarda, Escape cancela. */
export function NombreEnLinea(props: {
  label: string;
  inicial: string;
  ayuda?: string;
  onGuardar: (nombre: string) => void;
  onCancelar: () => void;
}) {
  const cerrado = useRef(false);
  const cerrar = (nombre: string) => {
    if (cerrado.current) return;
    cerrado.current = true;
    if (nombre && nombre !== props.inicial) props.onGuardar(nombre);
    else props.onCancelar();
  };
  return (
    <div className="flex flex-col gap-1 px-2 py-1">
      <div className="flex items-center gap-2">
        <Icon name="folder" size="lg" className="flex-none text-accent" />
        <input
          autoFocus
          aria-label={props.label}
          placeholder="Nombre"
          autoComplete="off"
          defaultValue={props.inicial}
          maxLength={400}
          className="h-9 w-full min-w-0 rounded-sm border border-accent bg-surface-raised px-2 text-[16px] text-ink outline-2 outline-accent lg:h-7 lg:text-[15px]"
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") cerrar(e.currentTarget.value.trim());
            if (e.key === "Escape") cerrar("");
          }}
          onBlur={(e) => cerrar(e.target.value.trim())}
        />
      </div>
      {props.ayuda ? <div className="footnote text-ink-secondary">{props.ayuda}</div> : null}
    </div>
  );
}

/** Recibe lo que se arrastra. `acepta` dice si aquí se puede soltar. */
export function useSoltar(acepta: boolean, onSoltar: (copiar: boolean) => void) {
  const [encima, setEncima] = useState(false);
  return {
    encima: encima && acepta,
    eventos: {
      onDragOver: (e: DragEvent) => {
        if (!acepta) return;
        e.preventDefault();
        e.stopPropagation();
        setEncima(true);
      },
      onDragLeave: () => setEncima(false),
      onDrop: (e: DragEvent) => {
        setEncima(false);
        if (!acepta) return;
        e.preventDefault();
        e.stopPropagation();
        onSoltar(e.altKey || e.ctrlKey);
      },
    },
  };
}

export function FilaExplorador(props: {
  icono: IconName;
  nombre: string;
  detalle?: string;
  /** "activa": lo último elegido; "ruta": está abierta y contiene lo elegido. */
  estado: "activa" | "ruta" | "";
  abre?: boolean;
  tenue?: boolean;
  acepta: boolean;
  onSoltar: (copiar: boolean) => void;
  onArrastrar: () => void;
  onFin: () => void;
  onElegir: () => void;
  onRenombrar?: () => void;
}) {
  const { encima, eventos } = useSoltar(props.acepta, props.onSoltar);
  const activa = props.estado === "activa";
  return (
    <button
      type="button"
      data-fila
      draggable
      aria-current={props.estado ? "true" : undefined}
      className={cx(
        "flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left focus-visible:outline-2 focus-visible:outline-accent lg:min-h-8",
        activa ? "bg-accent text-on-accent" : props.estado ? "bg-surface-selected text-ink" : "text-ink",
        encima && "bg-surface-selected text-ink outline-2 -outline-offset-2 outline-accent",
        props.tenue && "opacity-50",
      )}
      onClick={(e) => {
        e.stopPropagation();
        props.onElegir();
      }}
      onDoubleClick={props.onRenombrar}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", props.nombre);
        e.dataTransfer.effectAllowed = "copyMove";
        props.onArrastrar();
      }}
      onDragEnd={props.onFin}
      {...eventos}
    >
      <Icon
        name={props.icono}
        size="lg"
        className={cx("flex-none", !activa && (props.icono === "folder" ? "text-accent" : "text-ink-tertiary"))}
      />
      <span className="min-w-0 flex-1 truncate">{props.nombre}</span>
      {props.detalle ? (
        <span className={cx("footnote flex-none", !activa && "text-ink-secondary")}>{props.detalle}</span>
      ) : null}
      {props.abre ? <Icon name="chevron" className={cx("flex-none", !activa && "text-ink-tertiary")} /> : null}
    </button>
  );
}

/** Tramo de la ruta de arriba; también recibe lo que se arrastra. */
export function Tramo(props: {
  children: ReactNode;
  actual: boolean;
  acepta: boolean;
  onSoltar: (copiar: boolean) => void;
  onClick: () => void;
}) {
  const { encima, eventos } = useSoltar(props.acepta, props.onSoltar);
  return (
    <button
      type="button"
      aria-current={props.actual ? "location" : undefined}
      className={cx(
        "callout max-w-48 flex-none cursor-pointer truncate rounded-sm px-1.5 py-1",
        props.actual ? "font-semibold text-ink" : "text-ink-secondary hover:text-ink",
        encima && "bg-surface-selected outline-2 outline-accent",
      )}
      onClick={props.onClick}
      {...eventos}
    >
      {props.children}
    </button>
  );
}

/** «Mover a…»: el árbol completo, para quien no arrastra o está en el celular. */
export function ElegirDestino(props: {
  titulo: string;
  categorias: Categoria[];
  /** Permite dejarla como principal. */
  conPrincipal: boolean;
  permitido: (id: string | null) => boolean;
  onElegir: (id: string | null) => void;
  onCerrar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  const opcion = (id: string | null, nombre: string, nivel: number) => (
    <li key={id ?? "principal"}>
      <button
        type="button"
        disabled={!props.permitido(id)}
        style={{ paddingLeft: 8 + nivel * 20 }}
        className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md pr-2 text-left text-ink hover:bg-surface-hover disabled:cursor-default disabled:opacity-40"
        onClick={() => props.onElegir(id)}
      >
        <Icon name={id ? "folder" : "home"} size="lg" className="flex-none text-accent" />
        <span className="min-w-0 truncate">{nombre}</span>
      </button>
    </li>
  );
  return (
    <dialog ref={ref} className="es-sheet" onClose={props.onCerrar}>
      <h2 className="title-3 m-0">{props.titulo}</h2>
      <ul className="m-0 mt-4 max-h-[50dvh] list-none overflow-y-auto p-0">
        {props.conPrincipal ? opcion(null, "Categorías (dejarla como principal)", 0) : null}
        {enArbol(props.categorias).map((c) =>
          opcion(c.id, c.nombre, ancestros(props.categorias, c.id).length - (props.conPrincipal ? 0 : 1)),
        )}
      </ul>
      <Button variant="secondary" className="mt-4 w-full" onClick={props.onCerrar}>
        Cancelar
      </Button>
    </dialog>
  );
}
