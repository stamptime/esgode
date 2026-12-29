"use client";

import { Catalogo } from "@/components/admin/Catalogo";
import { Badge } from "@/components/ui";
import { eliminarTienda, guardarTienda, useStore } from "@/lib/store";
import type { Tienda } from "@/lib/types";

// Las tiendas del negocio. Cada una lleva su inventario, sus ventas y su equipo.

export default function TiendasPage() {
  const { listo, tiendas, usuarios } = useStore();
  if (!listo) return null;
  const personas = (t: Tienda) => {
    const n = usuarios.filter((u) => u.activo && u.tiendaId === t.id).length;
    return `${n} ${n === 1 ? "persona" : "personas"}`;
  };
  const estado = (t: Tienda) => (
    <Badge tone={t.activa ? "success" : "neutral"}>{t.activa ? "Activa" : "Cerrada"}</Badge>
  );
  return (
    <Catalogo<Tienda>
      titulo="Tiendas"
      subtitulo="Cada tienda lleva su inventario, sus ventas y su equipo."
      textos={{
        nuevo: "Nueva tienda",
        crear: "Crear tienda",
        guardar: "Guardar tienda",
        eliminar: "Eliminar tienda",
        conservar: "Conservar tienda",
        buscar: "Buscar tienda",
        vacio: "Aún no hay tiendas. Crea la primera con «Nueva tienda».",
      }}
      columnas={[
        { key: "nombre", label: "Nombre" },
        { key: "direccion", label: "Dirección", render: (t) => t.direccion || "—" },
        { key: "personas", label: "Equipo", render: personas },
        { key: "activa", label: "Estado", render: estado },
      ]}
      tarjeta={(t) => ({
        titulo: t.nombre,
        detalle: [t.direccion, personas(t)].filter(Boolean).join(" · "),
        lado: t.activa ? null : estado(t),
      })}
      filas={tiendas}
      textoDe={(t) => `${t.nombre} ${t.direccion}`}
      nombreDe={(t) => t.nombre}
      campos={[
        { clave: "nombre", etiqueta: "Nombre", tipo: "texto", placeholder: "Ej: Centro" },
        {
          clave: "direccion",
          etiqueta: "Dirección",
          tipo: "texto",
          placeholder: "Opcional",
          ayuda: "Sale en el comprobante de las ventas de esta tienda.",
        },
        { clave: "telefono", etiqueta: "Teléfono", tipo: "texto", placeholder: "Opcional" },
        {
          clave: "activa",
          etiqueta: "Abierta",
          tipo: "interruptor",
          ayuda: "Para cerrarla no puede tener productos, personas ni traslados sin terminar. Conserva su historia.",
        },
      ]}
      valoresDe={(t) => ({
        nombre: t?.nombre ?? "",
        direccion: t?.direccion ?? "",
        telefono: t?.telefono ?? "",
        activa: t?.activa ?? true,
      })}
      validar={(v) =>
        String(v.nombre).trim() ? {} : { nombre: "Escribe el nombre de la tienda, por ejemplo Centro." }
      }
      guardar={(v, actual) =>
        guardarTienda(actual?.id ?? null, {
          nombre: String(v.nombre),
          direccion: String(v.direccion),
          telefono: String(v.telefono),
          activa: v.activa === true,
        })
      }
      eliminar={(t) => eliminarTienda(t.id)}
      avisoEliminar={() => "Solo se puede eliminar una tienda que nunca se usó. No se puede deshacer."}
    />
  );
}
