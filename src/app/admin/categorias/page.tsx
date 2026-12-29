"use client";

import { Catalogo, arrastre, cuenta, igual } from "@/components/admin/Catalogo";
import { actualizarCategoria, crearCategorias, eliminarCategoria, useStore } from "@/lib/store";
import { SEPARADOR, ancestros, conHijas, enArbol, hijasDe, rutaDe } from "@/lib/categorias";
import type { Categoria } from "@/lib/types";

export default function CategoriasPage() {
  const { listo, categorias, marcas, tasas, productos } = useStore();
  if (!listo) return null;
  const marcasDe = (c: Categoria) => marcas.filter((m) => m.categoriaIds.includes(c.id));
  const tasasDe = (c: Categoria) => tasas.filter((t) => t.categoriaId === c.id).length;
  // Una categoría suma los productos de las que tiene adentro.
  const productosEn = (c: Categoria) => {
    const ids = conHijas(categorias, c.id);
    return productos.filter((p) => p.categoriaIds.some((id) => ids.has(id))).length;
  };
  const nivel = (c: Categoria) => ancestros(categorias, c.id).length - 1;
  const nombres = (v: unknown) => [
    ...new Set(
      String(v)
        .split(/[,\n]/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];

  return (
    <Catalogo<Categoria>
      titulo="Categorías"
      subtitulo="Organiza tus productos; una categoría puede tener otras adentro."
      textos={{
        nuevo: "Nueva categoría",
        crear: "Crear categoría",
        guardar: "Guardar categoría",
        eliminar: "Eliminar categoría",
        conservar: "Conservar categoría",
        buscar: "Buscar categoría",
        vacio: "Aún no hay categorías. Crea la primera con «Nueva categoría».",
      }}
      columnas={[
        {
          key: "nombre",
          label: "Categoría",
          render: (c) => <span style={{ paddingLeft: nivel(c) * 20 }}>{(nivel(c) ? "└ " : "") + c.nombre}</span>,
        },
        { key: "marcas", label: "Marcas", align: "right", mono: true, render: (c) => marcasDe(c).length },
        { key: "productos", label: "Productos", align: "right", mono: true, render: productosEn },
        { key: "tasas", label: "Tasas", align: "right", mono: true, render: (c) => tasasDe(c) },
      ]}
      tarjeta={(c) => ({
        titulo: rutaDe(categorias, c.id),
        detalle: `${cuenta(productosEn(c), "producto", "productos")} · ${cuenta(marcasDe(c).length, "marca", "marcas")}`,
      })}
      filas={enArbol(categorias)}
      textoDe={(c) => rutaDe(categorias, c.id)}
      nombreDe={(c) => c.nombre}
      campos={[
        {
          clave: "nombre",
          etiqueta: "Nombre",
          tipo: "texto",
          placeholder: "Celulares",
          ayudaAlCrear: "Para crear varias, sepáralas con comas: Celulares, Relojes, Consolas.",
        },
        {
          clave: "padreId",
          etiqueta: "Dentro de",
          tipo: "opcion",
          opciones: (_, actual) => {
            const propias = actual ? conHijas(categorias, actual.id) : new Set<string>();
            return [
              { valor: "", etiqueta: "Ninguna, es principal" },
              ...enArbol(categorias)
                .filter((c) => !propias.has(c.id))
                .map((c) => ({ valor: c.id, etiqueta: rutaDe(categorias, c.id) })),
            ];
          },
        },
      ]}
      valoresDe={(c) => ({ nombre: c?.nombre ?? "", padreId: c?.padreId ?? "" })}
      validar={(v, actual) => {
        const lista = actual ? [String(v.nombre).trim()].filter(Boolean) : nombres(v.nombre);
        if (!lista.length) return { nombre: "Escribe el nombre de la categoría, por ejemplo Celulares." };
        if (lista.some((n) => n.includes(SEPARADOR))) return { nombre: `El nombre no puede llevar «${SEPARADOR}».` };
        const vecinas = hijasDe(categorias, String(v.padreId) || null).filter((c) => c.id !== actual?.id);
        const repetida = lista.find((n, i) =>
          [...vecinas.map((c) => c.nombre), ...lista.slice(0, i)].some((x) => igual(x, n)),
        );
        if (repetida) return { nombre: `Ya hay una categoría «${repetida}» en ese lugar; escribe otro nombre.` };
        return {};
      }}
      guardar={(v, actual) => {
        const padreId = String(v.padreId) || null;
        if (!actual) return crearCategorias(nombres(v.nombre), padreId);
        return actualizarCategoria(actual.id, String(v.nombre).trim(), padreId);
      }}
      eliminar={(c) => eliminarCategoria(c.id)}
      avisoEliminar={(c) => {
        if (hijasDe(categorias, c.id).length)
          return "Tiene categorías adentro: primero muévelas a otro lugar o elimínalas.";
        const adentro = productos.filter((p) => p.categoriaIds.includes(c.id));
        if (c.padreId) {
          const suben = adentro.length
            ? `${cuenta(adentro.length, "producto pasa", "productos pasan")} a «${rutaDe(categorias, c.padreId)}». `
            : "";
          return (
            suben +
            arrastre(
              [cuenta(tasasDe(c), "tasa", "tasas")],
              "No se borra ningún producto, marca ni tasa. No se puede deshacer.",
            )
          );
        }
        // Lo que también está en otra categoría se conserva.
        const solo = <T extends { categoriaIds: string[] }>(lista: T[]) =>
          lista.filter((x) => x.categoriaIds.length === 1);
        return arrastre(
          [
            cuenta(solo(marcasDe(c)).length, "marca", "marcas"),
            cuenta(solo(adentro).length, "producto", "productos"),
            cuenta(tasasDe(c), "tasa", "tasas"),
          ],
          "No se borra ningún producto, marca ni tasa. No se puede deshacer.",
        );
      }}
    />
  );
}
