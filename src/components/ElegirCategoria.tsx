import { Chips } from "@/components/inventario/piezas";
import { Button } from "@/components/ui";
import { ancestros, hijasDe } from "@/lib/categorias";
import type { Categoria } from "@/lib/types";

/** Primero la categoría principal; si tiene otras adentro, aparecen debajo. */
export function ElegirCategoria(props: {
  label: string;
  categorias: Categoria[];
  valor: string;
  onElegir: (id: string) => void;
  /** Opciones que no son categorías, como «Todas» u «Otra». */
  antes?: { value: string; label: string };
  despues?: { value: string; label: string };
}) {
  const { categorias } = props;
  const ruta = ancestros(categorias, props.valor);
  const opciones = (padre: string | null) => hijasDe(categorias, padre).map((c) => ({ value: c.id, label: c.nombre }));
  return (
    <div className="flex flex-col gap-3">
      <Chips
        label={props.label}
        opciones={[...(props.antes ? [props.antes] : []), ...opciones(null), ...(props.despues ? [props.despues] : [])]}
        valor={ruta[0]?.id ?? props.valor}
        onElegir={props.onElegir}
      />
      {ruta.map((c, i) => {
        const adentro = opciones(c.id);
        if (!adentro.length) return null;
        const elegida = ruta[i + 1]?.id ?? "";
        return (
          <div key={c.id} className="flex flex-col gap-2 border-l-2 border-hairline pl-3">
            <div className="callout text-ink-secondary">Dentro de {c.nombre}</div>
            <Chips
              label={`Dentro de ${c.nombre}`}
              opciones={adentro}
              valor={elegida}
              // Tocar la elegida la quita y vuelve a la de arriba.
              onElegir={(id) => props.onElegir(id === elegida ? c.id : id)}
            />
          </div>
        );
      })}
    </div>
  );
}

/** Otras categorías del mismo producto, además de la principal. */
export function OtrasCategorias(props: {
  categorias: Categoria[];
  valor: string[];
  onChange: (ids: string[]) => void;
}) {
  const { valor } = props;
  return (
    <>
      {valor.map((id, i) => (
        <div key={i} className="flex flex-col gap-2 border-t border-hairline pt-3">
          <div className="flex items-center justify-between">
            <div className="callout">También en</div>
            <Button variant="plain" size="sm" onClick={() => props.onChange(valor.filter((_, j) => j !== i))}>
              Quitar
            </Button>
          </div>
          <ElegirCategoria
            label={`También en ${i + 1}`}
            categorias={props.categorias}
            valor={id}
            onElegir={(nueva) => props.onChange(valor.map((x, j) => (j === i ? nueva : x)))}
          />
        </div>
      ))}
      {valor.includes("") ? null : (
        <Button variant="plain" size="sm" className="self-start" onClick={() => props.onChange([...valor, ""])}>
          + Poner también en otra categoría
        </Button>
      )}
    </>
  );
}
