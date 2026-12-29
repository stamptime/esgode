"use client";

import { useState } from "react";
import { Opcion } from "@/components/contratos/Marco";
import { Cantidad, Chips, Seriales, soloNumero } from "@/components/inventario/piezas";
import { Button, TextField } from "@/components/ui";
import { cop } from "@/lib/formato";
import {
  MAX_ATRIBUTOS,
  MAX_VARIANTES,
  atributosConocidos,
  combinaciones,
  limpiarAtributo,
  nombreVariante,
  yaEsta,
} from "@/lib/inventario";
import type { Identifica, Variante, VarianteNueva } from "@/lib/types";

// Elegir color, memoria, estado… y llenar cada combinación: igual al crear un producto y al sumarle variantes.

type Fila = Pick<VarianteNueva, "cantidad" | "seriales" | "precio" | "costo" | "codigo">;
const FILA: Fila = { cantidad: 0, seriales: [], precio: 0, costo: null, codigo: "" };
export type Armado = ReturnType<typeof useArmado>;

/** `primero`: los tipos que ya usa el producto, en su orden; salen arriba y abiertos. */
export function useArmado(
  variantes: Variante[],
  primero: string[] = [],
  minimoInicial = 1,
  actuales: Record<string, string> = {},
) {
  const [elegidos, setElegidos] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(primero.map((n) => [n, actuales[n] ? [actuales[n]] : []])),
  );
  const [propios, setPropios] = useState<string[]>([]); // tipos escritos aquí
  const [filas, setFilas] = useState<Record<string, Fila>>({});
  // Inventariar es también registrar lo que se maneja aunque hoy no haya.
  const [hay, setHay] = useState(false);
  const [costo, setCosto] = useState(0);
  const [minimo, setMinimo] = useState(minimoInicial);

  const conocidos = atributosConocidos(variantes);
  const nombres = conocidos.map((a) => a.nombre);
  const tipos = [
    ...conocidos.filter((a) => primero.includes(a.nombre)),
    ...conocidos.filter((a) => !primero.includes(a.nombre)),
    ...propios.filter((n) => !yaEsta(nombres, n)).map((nombre) => ({ nombre, valores: [] as string[] })),
  ];
  const lista = combinaciones(Object.entries(elegidos).map(([nombre, valores]) => ({ nombre, valores })));
  const fila = (n: string) => filas[n] ?? FILA;
  return {
    tipos,
    abiertos: [...primero, ...propios],
    elegidos,
    setElegidos,
    setPropios,
    lista,
    fila,
    cambiar: (n: string, parche: Partial<Fila>) => setFilas((p) => ({ ...p, [n]: { ...(p[n] ?? FILA), ...parche } })),
    hay,
    setHay,
    costo,
    setCosto,
    minimo,
    setMinimo,
    exceso:
      Object.values(elegidos).filter((l) => l.length).length > MAX_ATRIBUTOS
        ? `Usa hasta ${MAX_ATRIBUTOS} tipos de variante en un producto.`
        : lista.length > MAX_VARIANTES
          ? `Son demasiadas combinaciones; el máximo es ${MAX_VARIANTES}.`
          : "",
    datos: (de: Record<string, string>[]): VarianteNueva[] =>
      de.map((atributos) => {
        const f = fila(nombreVariante(atributos));
        const unidades = hay ? {} : { cantidad: 0, seriales: [] }; // lo escrito antes de cambiar de idea no cuenta
        return { ...f, ...unidades, atributos, minimo, costo: f.costo ?? (costo || null) };
      }),
  };
}

/** `uno`: un solo valor de cada tipo, para cambiar una variante que ya existe. */
export function ElegirAtributos({ armado, uno }: { armado: Armado; uno?: boolean }) {
  const { tipos, abiertos, elegidos, setElegidos, setPropios } = armado;
  return (
    <>
      {tipos.map((a) => (
        <Atributo
          key={a.nombre}
          abierto={abiertos.includes(a.nombre)}
          uno={uno}
          nombre={a.nombre}
          sugeridos={a.valores}
          valor={elegidos[a.nombre] ?? []}
          onChange={(v) => setElegidos((p) => ({ ...p, [a.nombre]: v }))}
        />
      ))}
      <Agregar
        label="Otro tipo de variante"
        placeholder="Material, talla, región…"
        hint="Al guardar, el tipo y sus valores quedan para los demás productos."
        onAgregar={(x) => {
          const nombre =
            yaEsta(
              tipos.map((a) => a.nombre),
              x,
            ) ?? x;
          setPropios((p) => (p.includes(nombre) ? p : [...p, nombre]));
        }}
      />
    </>
  );
}

export function HayUnidades({ armado: { hay, setHay } }: { armado: Armado }) {
  return (
    <div className="flex flex-col gap-2" role="radiogroup" aria-label="Unidades">
      <Opcion
        on={!hay}
        titulo="Solo registrarlo"
        texto="Queda en el inventario con sus variantes en cero. Las unidades se suman cuando lleguen."
        onClick={() => setHay(false)}
      />
      <Opcion
        on={hay}
        titulo="Ya hay unidades"
        texto="Escribe ahora cuántas hay de cada variante, o sus IMEI."
        onClick={() => setHay(true)}
      />
    </div>
  );
}

/** Costo y aviso para todas, y lo propio de cada variante de `lista`. */
export function FilasVariantes(props: {
  armado: Armado;
  lista: Record<string, string>[];
  identifica: Identifica;
  precio: number; // el del producto
  error: (campo: string) => string | undefined;
}) {
  const { lista, identifica, precio, error } = props;
  const { fila, cambiar, hay, costo, setCosto, minimo, setMinimo } = props.armado;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <TextField
          className="max-w-none"
          label="Costo por unidad"
          placeholder="Opcional"
          inputMode="numeric"
          hint="Solo lo ve administración."
          value={costo ? cop(costo) : ""}
          onChange={(e) => setCosto(soloNumero(e.target.value))}
        />
        <TextField
          className="max-w-none"
          label="Avisar cuando queden"
          placeholder="No avisar"
          inputMode="numeric"
          value={minimo ? String(minimo) : ""}
          onChange={(e) => setMinimo(soloNumero(e.target.value, 4))}
        />
      </div>
      {lista.length > 1 ? (
        <div className="callout text-ink-secondary" role="status">
          Se crean {lista.length} variantes{hay ? "." : " sin unidades."}
        </div>
      ) : null}
      {lista.slice(0, MAX_VARIANTES).map((atributos, i) => {
        const n = nombreVariante(atributos);
        const f = fila(n);
        return (
          <div key={n} role="group" aria-label={n || "Existencias"} className="es-card flex flex-col gap-3 p-4">
            {n ? <div className="headline">{n}</div> : null}
            {!hay ? null : identifica ? (
              <Seriales
                lleva={identifica}
                valor={f.seriales}
                onChange={(seriales) => cambiar(n, { seriales })}
                error={error(`seriales${i}`)}
              />
            ) : (
              <Cantidad label="Cantidad" valor={f.cantidad} onChange={(cantidad) => cambiar(n, { cantidad })} />
            )}
            <details open={!!error(`codigo${i}`) || undefined}>
              <summary className="callout cursor-pointer text-accent-text">
                {n ? "Código, precio y costo propios" : "Código de barras"}
              </summary>
              <div className="mt-3 flex flex-col gap-3">
                <TextField
                  className="max-w-none"
                  label="Código de barras"
                  placeholder="Opcional"
                  autoComplete="off"
                  value={f.codigo}
                  onChange={(e) => cambiar(n, { codigo: e.target.value })}
                  error={error(`codigo${i}`)}
                />
                {n ? (
                  <div className="grid grid-cols-2 gap-3">
                    <TextField
                      className="max-w-none"
                      label="Precio propio"
                      placeholder={precio ? cop(precio) : "El mismo"}
                      inputMode="numeric"
                      value={f.precio ? cop(f.precio) : ""}
                      onChange={(e) => cambiar(n, { precio: soloNumero(e.target.value) })}
                    />
                    <TextField
                      className="max-w-none"
                      label="Costo propio"
                      placeholder={costo ? cop(costo) : "El mismo"}
                      inputMode="numeric"
                      value={f.costo ? cop(f.costo) : ""}
                      onChange={(e) => cambiar(n, { costo: soloNumero(e.target.value) || null })}
                    />
                  </div>
                ) : null}
              </div>
            </details>
          </div>
        );
      })}
    </>
  );
}

function Atributo(props: {
  nombre: string;
  sugeridos: string[];
  /** Recién creado: se abre para escribir sus valores. */
  abierto: boolean;
  uno?: boolean;
  valor: string[];
  onChange: (v: string[]) => void;
}) {
  const opciones = [...new Set([...props.sugeridos, ...props.valor])];
  const sumar = (v: string) => props.onChange(props.uno ? [v] : [...props.valor, v]);
  return (
    <details className="es-card p-4" open={props.valor.length || props.abierto ? true : undefined}>
      <summary className="headline cursor-pointer">
        {props.nombre}
        {props.valor.length ? <span className="callout text-ink-secondary"> · {props.valor.join(", ")}</span> : null}
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        {opciones.length ? (
          <Chips
            label={props.nombre}
            opciones={opciones.map((o) => ({ value: o, label: o }))}
            valor={props.uno ? (props.valor[0] ?? "") : props.valor}
            onElegir={(v) => (props.valor.includes(v) ? props.onChange(props.valor.filter((x) => x !== v)) : sumar(v))}
          />
        ) : null}
        <Agregar
          label={`Otro valor de ${props.nombre.toLowerCase()}`}
          onAgregar={(x) => {
            // «negro» es el «Negro» que ya está: así se reusa y se filtra junto.
            const v = yaEsta(opciones, x) ?? x;
            if (!props.valor.includes(v)) sumar(v);
          }}
        />
      </div>
    </details>
  );
}

/** Campo con su botón; también agrega al salir de él, para no perder lo escrito. */
function Agregar(props: { label: string; placeholder?: string; hint?: string; onAgregar: (texto: string) => void }) {
  const [texto, setTexto] = useState("");
  function agregar() {
    const v = limpiarAtributo(texto);
    if (v) props.onAgregar(v);
    setTexto("");
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        agregar();
      }}
      onBlur={agregar}
    >
      <div className="flex items-end gap-2">
        <TextField
          className="max-w-none min-w-0 flex-1"
          label={props.label}
          placeholder={props.placeholder}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <Button type="submit" variant="tinted">
          Agregar
        </Button>
      </div>
      {props.hint ? <div className="footnote text-ink-secondary">{props.hint}</div> : null}
    </form>
  );
}
