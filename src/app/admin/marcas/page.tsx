"use client";

import { Catalogo, arrastre, cuenta, igual, separar } from "@/components/admin/Catalogo";
import { enArbol, rutaDe } from "@/lib/categorias";
import { actualizarMarca, crearMarca, eliminarMarca, useStore } from "@/lib/store";
import type { Marca } from "@/lib/types";

export default function MarcasPage() {
  const { listo, categorias, marcas, tasas, productos } = useStore();
  if (!listo) return null;
  const donde = (m: Marca) => m.categoriaIds.map((id) => rutaDe(categorias, id)).join(", ");
  const de = <T extends { marcaId: string }>(lista: T[], m: Marca) => lista.filter((x) => x.marcaId === m.id).length;

  return (
    <Catalogo<Marca>
      titulo="Marcas"
      subtitulo="Una marca puede estar en varias categorías; las tasas se definen por marca en cada una."
      textos={{
        nuevo: "Nueva marca",
        crear: "Crear marca",
        guardar: "Guardar marca",
        eliminar: "Eliminar marca",
        conservar: "Conservar marca",
        buscar: "Buscar marca o categoría",
        vacio: "Aún no hay marcas. Crea la primera con «Nueva marca».",
      }}
      bloqueo={categorias.length ? undefined : "Crea primero una categoría; las marcas se agregan dentro de ella."}
      columnas={[
        { key: "nombre", label: "Marca" },
        { key: "categoria", label: "Categorías", render: (m) => donde(m) },
        { key: "productos", label: "Productos", align: "right", mono: true, render: (m) => de(productos, m) },
        { key: "tasas", label: "Tasas", align: "right", mono: true, render: (m) => de(tasas, m) },
      ]}
      tarjeta={(m) => ({
        titulo: m.nombre,
        detalle: `${donde(m)} · ${cuenta(de(tasas, m), "tasa", "tasas")}`,
      })}
      filas={marcas}
      textoDe={(m) => `${m.nombre} ${donde(m)}`}
      nombreDe={(m) => m.nombre}
      campos={[
        { clave: "nombre", etiqueta: "Nombre", tipo: "texto", placeholder: "Samsung" },
        {
          clave: "categoriaIds",
          etiqueta: "Categorías",
          tipo: "varias",
          ayuda: "Sirve también para las categorías que tenga adentro.",
          opciones: enArbol(categorias).map((c) => ({ valor: c.id, etiqueta: rutaDe(categorias, c.id) })),
        },
      ]}
      valoresDe={(m) => ({ nombre: m?.nombre ?? "", categoriaIds: m?.categoriaIds.join(",") ?? "" })}
      validar={(v, actual) => {
        const nombre = String(v.nombre);
        if (!nombre.trim()) return { nombre: "Escribe el nombre de la marca, por ejemplo Samsung." };
        if (marcas.some((m) => m.id !== actual?.id && igual(m.nombre, nombre)))
          return {
            nombre: "Esa marca ya existe: ábrela y agrégale la categoría.",
          };
        if (!v.categoriaIds) return { categoriaIds: "Elige al menos una categoría." };
        return {};
      }}
      guardar={(v, actual) => {
        const nombre = String(v.nombre).trim();
        if (!actual) return crearMarca(separar(v.categoriaIds), nombre);
        return actualizarMarca(actual.id, nombre, separar(v.categoriaIds));
      }}
      eliminar={(m) => eliminarMarca(m.id)}
      avisoEliminar={(m) =>
        arrastre(
          [cuenta(de(productos, m), "producto", "productos"), cuenta(de(tasas, m), "tasa", "tasas")],
          "No tiene productos ni tasas. No se puede deshacer.",
        )
      }
    />
  );
}
