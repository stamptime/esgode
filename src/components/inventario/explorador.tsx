"use client";

import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from "react";
import { Button, Icon, cx, type IconName } from "@/components/ui";
import { ancestros, enArbol } from "@/lib/categorias";
import type { Categoria } from "@/lib/types";

// Piezas del explorador del inventario, que funciona como el Finder en vista de columnas.

/** Nombre que se escribe en su sitio: Enter o tocar afuera guarda, Escape cancela. */
export function NombreEnLinea(props: {
  label: string;
  icono: IconName;
  /** Id de un <datalist> con sugerencias. */
  list?: string;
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
        <Icon name={props.icono} size="lg" className="flex-none text-accent" />
        <input
          autoFocus
          list={props.list}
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

/** Clic derecho, o la tecla de menú, que no trae posición: ahí se abre junto al elemento. */
export const abrirMenu = (onMenu: (x: number, y: number) => void) => (e: MouseEvent<HTMLElement>) => {
  e.preventDefault();
  e.stopPropagation();
  const r = e.currentTarget.getBoundingClientRect();
  if (e.clientX || e.clientY) onMenu(e.clientX, e.clientY);
  else onMenu(r.left + 24, r.top + 24);
};

export type OpcionMenu = { texto: string; icono?: IconName; peligro?: boolean; onClick: () => void } | "-";

/** Menú contextual. Se cierra al elegir, al tocar afuera o con Escape. */
export function Menu(props: { x: number; y: number; opciones: OpcionMenu[]; onCerrar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // Nunca se sale de la pantalla.
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    m.style.left = `${Math.max(8, Math.min(props.x, window.innerWidth - m.offsetWidth - 8))}px`;
    m.style.top = `${Math.max(8, Math.min(props.y, window.innerHeight - m.offsetHeight - 8))}px`;
    m.querySelector("button")?.focus();
  }, [props.x, props.y]);
  return (
    <div
      className="fixed inset-0 z-30"
      onClick={props.onCerrar}
      onContextMenu={(e) => {
        e.preventDefault();
        props.onCerrar();
      }}
    >
      <div
        ref={ref}
        role="menu"
        aria-label="Acciones"
        className="fixed min-w-56 rounded-lg border border-hairline bg-surface-raised p-1.5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape" || e.key === "Tab") return props.onCerrar();
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          const lista = [...e.currentTarget.querySelectorAll("button")];
          const i = lista.indexOf(document.activeElement as HTMLButtonElement);
          lista[(i + (e.key === "ArrowDown" ? 1 : -1) + lista.length) % lista.length]?.focus();
        }}
      >
        {props.opciones.map((o, i) =>
          o === "-" ? (
            <div key={i} role="separator" className="mx-2 my-1.5 border-t border-hairline" />
          ) : (
            <button
              key={i}
              type="button"
              role="menuitem"
              className={cx(
                "flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-left hover:bg-surface-hover focus:bg-surface-hover focus:outline-none lg:min-h-8",
                o.peligro ? "text-danger-text" : "text-ink",
              )}
              onClick={() => {
                props.onCerrar();
                o.onClick();
              }}
            >
              {o.icono ? <Icon name={o.icono} className="flex-none" /> : null}
              {o.texto}
            </button>
          ),
        )}
      </div>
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
  detalle?: ReactNode;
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
  onMenu: (x: number, y: number) => void;
  /** Solo administración reorganiza. */
  arrastrable: boolean;
}) {
  const { encima, eventos } = useSoltar(props.acepta, props.onSoltar);
  const activa = props.estado === "activa";
  return (
    <button
      type="button"
      data-fila
      draggable={props.arrastrable}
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
      onContextMenu={abrirMenu(props.onMenu)}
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
        className={cx("flex-none", !activa && (props.icono === "box" ? "text-ink-tertiary" : "text-accent"))}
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
        {props.conPrincipal ? opcion(null, "Inventario (dejarla como principal)", 0) : null}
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

/** Una carpeta abierta: su contenido y, abajo, cómo agregarle algo. */
export function Columna(props: {
  nombre: string;
  className: string;
  acepta: boolean;
  nueva: ReactNode;
  /** Mensaje cuando no hay nada adentro. */
  vacia: string;
  agregar: string;
  children: ReactNode;
  onSoltar: (copiar: boolean) => void;
  onFondo: () => void;
  onMenu: (x: number, y: number) => void;
  onAgregar: (x: number, y: number) => void;
}) {
  const { encima, eventos } = useSoltar(props.acepta, props.onSoltar);
  return (
    <div
      data-columna
      role="group"
      aria-label={props.nombre}
      className={cx(
        "w-full flex-none flex-col border-hairline lg:w-[260px] lg:border-r",
        encima && "bg-surface-selected",
        props.className,
      )}
      onContextMenu={abrirMenu(props.onMenu)}
      {...eventos}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5" onClick={props.onFondo}>
        {props.children}
        {props.nueva ? <div onClick={(e) => e.stopPropagation()}>{props.nueva}</div> : null}
        {props.vacia && !props.nueva ? (
          <div className="callout px-3 py-8 text-center text-ink-secondary">{props.vacia}</div>
        ) : null}
      </div>
      {props.agregar ? (
        <button
          type="button"
          className="flex min-h-11 cursor-pointer items-center gap-2 border-t border-hairline px-3.5 text-left text-accent-text hover:bg-surface-hover lg:min-h-9"
          aria-label={`${props.agregar} en ${props.nombre}`}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            props.onAgregar(r.left + 8, r.top - 150);
          }}
        >
          <Icon name="plus" />
          <span className="callout">{props.agregar}</span>
        </button>
      ) : null}
    </div>
  );
}
