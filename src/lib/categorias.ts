import type { Categoria } from "./types";

// Las categorías forman un árbol: cada una puede estar dentro de otra (`padreId`).
// Las marcas suelen vivir en la principal y sirven para todas las que tiene adentro.

export const SEPARADOR = "›";
const padreDe = (c: Categoria) => c.padreId ?? null;

/** De la principal hasta la categoría, incluida. */
export function ancestros(lista: Categoria[], id: string): Categoria[] {
  const ruta: Categoria[] = [];
  for (let c = lista.find((x) => x.id === id); c && !ruta.includes(c);) {
    ruta.unshift(c);
    const padre = padreDe(c);
    c = lista.find((x) => x.id === padre);
  }
  return ruta;
}

/** "Tecnología › Celulares" */
export const rutaDe = (lista: Categoria[], id: string) =>
  ancestros(lista, id)
    .map((c) => c.nombre)
    .join(` ${SEPARADOR} `);

/** La categoría y todas las que tiene adentro. */
export const conHijas = (lista: Categoria[], id: string) =>
  new Set(lista.filter((c) => c.id === id || ancestros(lista, c.id).some((a) => a.id === id)).map((c) => c.id));

export const hijasDe = (lista: Categoria[], id: string | null) => lista.filter((c) => padreDe(c) === id);

/** Cada principal seguida de lo que tiene adentro. */
export const enArbol = (lista: Categoria[], id: string | null = null): Categoria[] =>
  hijasDe(lista, id).flatMap((c) => [c, ...enArbol(lista, c.id)]);

/**
 * Categorías con tasas donde se cotiza un producto: por cada una de las suyas, la más cercana hacia arriba.
 * Así una tablet con tasas propias no aparece también en la categoría que la contiene.
 */
export const cotizaEn = (lista: Categoria[], categoriaIds: string[], conTasas: Set<string>) =>
  new Set(categoriaIds.flatMap((id) => ancestros(lista, id).findLast((c) => conTasas.has(c.id))?.id ?? []));
