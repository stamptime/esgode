"use client";

import { Chips } from "@/components/inventario/piezas";
import { Button } from "@/components/ui";
import type { valoresDe } from "@/lib/inventario";

/** Lo elegido por atributo: { Color: ["negro", "azul"] }. */
export type Atributos = Record<string, string[]>;

/** Filtra por color, memoria, estado… con los valores que hay en el inventario. */
export function FiltroVariantes(props: {
  opciones: ReturnType<typeof valoresDe>;
  valor: Atributos;
  onChange: (a: Atributos) => void;
  conUnidades: boolean;
  onConUnidades: (si: boolean) => void;
}) {
  const { valor } = props;
  const alguno = props.conUnidades || Object.values(valor).some((x) => x.length);
  return (
    <div className="es-card flex flex-col gap-3 px-4 py-3" role="region" aria-label="Filtrar variantes">
      {props.opciones.length ? null : (
        <div className="callout text-ink-secondary">Aún no hay productos con variantes para filtrar.</div>
      )}
      {props.opciones.map((a) => (
        <div key={a.nombre} className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <span className="callout w-32 flex-none text-ink-secondary">{a.nombre}</span>
          <Chips
            label={a.nombre}
            opciones={a.valores.map((v) => ({ value: v.clave, label: v.nombre }))}
            valor={valor[a.nombre] ?? []}
            onElegir={(v) => {
              const antes = valor[a.nombre] ?? [];
              props.onChange({
                ...valor,
                [a.nombre]: antes.includes(v) ? antes.filter((x) => x !== v) : [...antes, v],
              });
            }}
          />
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Chips
          label="Existencias"
          opciones={[{ value: "si", label: "Solo con unidades" }]}
          valor={props.conUnidades ? ["si"] : []}
          onElegir={() => props.onConUnidades(!props.conUnidades)}
        />
        {alguno ? (
          <Button
            variant="plain"
            size="sm"
            onClick={() => {
              props.onChange({});
              props.onConUnidades(false);
            }}
          >
            Quitar filtros
          </Button>
        ) : null}
      </div>
    </div>
  );
}
