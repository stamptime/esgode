"use client";

import { ElegirCategoria } from "@/components/ElegirCategoria";
import { conHijas } from "@/lib/categorias";
import { useEffect, useState } from "react";
import { useStore } from "@/lib/store";
import Link from "next/link";
import { Marco } from "@/components/contratos/Marco";
import { Chips, Fallo, Stock, textoStock } from "@/components/inventario/piezas";
import { TextField } from "@/components/ui";
import { cop } from "@/lib/formato";
import { buscarVariantes, estadoStock, type EstadoStock } from "@/lib/inventario";
import { INVENTARIO, SUPERVISION } from "@/lib/roles";
import { useRequerirRol } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useVariantes } from "@/lib/useInventario";
import { resumenCostos, type ResumenCostos } from "@/server/inventario";
import type { Usuario, Variante } from "@/lib/types";

// Inventario: qué hay, qué se acaba y qué no cuadra. Pensado para el celular, junto a la vitrina.

type Filtro = "todos" | Exclude<EstadoStock, "normal">;
const FILTROS: { value: Filtro; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "revisar", label: "Por revisar" },
  { value: "bajo", label: "Por agotarse" },
  { value: "agotado", label: "Agotados" },
];

export default function InventarioPage() {
  const usuario = useRequerirRol(INVENTARIO);
  return usuario ? <Inventario usuario={usuario} /> : null;
}

function Inventario({ usuario }: { usuario: Usuario }) {
  const { variantes, mapa, error } = useVariantes("inventario");
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [categoria, setCategoria] = useState("");
  const { categorias } = useStore();
  const vigentes = (variantes ?? []).filter((v) => v.activa || v.existencias !== 0);
  // Solo se ofrecen las categorías donde hay algo.
  const conAlgo = categorias.filter((c) => {
    const ids = conHijas(categorias, c.id);
    return vigentes.some((v) => v.categoriaIds.some((id) => ids.has(id)));
  });
  const elegidas = conAlgo.some((c) => c.id === categoria) ? conHijas(categorias, categoria) : null;
  const activas = elegidas ? vigentes.filter((v) => v.categoriaIds.some((id) => elegidas.has(id))) : vigentes;
  const en = (f: Filtro) =>
    f === "todos" ? activas : activas.filter((v) => v.tipo === "producto" && estadoStock(v) === f);

  // Una tarjeta por producto, con sus variantes adentro.
  const productos = new Map<string, Variante[]>();
  for (const v of buscarVariantes(en(filtro), busca))
    productos.set(v.productoId, [...(productos.get(v.productoId) ?? []), v]);

  return (
    <Marco
      volver={SUPERVISION.includes(usuario.rol) ? "/admin/dashboard" : "/calculadora"}
      titulo="Inventario"
      subtitulo="Las ventas descuentan solas."
      pie={
        <>
          <Link href="/inventario/entrada" className="es-btn es-btn--primary es-btn--lg es-btn--pill">
            Llegó mercancía
          </Link>
          <div className="flex gap-2">
            <Link href="/inventario/nuevo" className="es-btn es-btn--secondary es-btn--md flex-1">
              Producto nuevo
            </Link>
            <Link href="/inventario/contar" className="es-btn es-btn--secondary es-btn--md flex-1">
              Hacer conteo
            </Link>
          </div>
        </>
      }
    >
      <Fallo texto={error} />
      {usuario.rol === "admin" ? <Costos /> : null}
      <TextField
        className="max-w-none"
        placeholder="Buscar nombre, código o IMEI"
        leading="search"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
      />
      {conAlgo.length > 1 ? (
        <ElegirCategoria
          label="Categoría"
          categorias={conAlgo}
          antes={{ value: "", label: "Todas" }}
          valor={elegidas ? categoria : ""}
          onElegir={setCategoria}
        />
      ) : null}
      <Chips
        label="Mostrar"
        opciones={FILTROS.map((f) => ({
          ...f,
          label: f.value === "todos" ? f.label : `${f.label} (${en(f.value).length})`,
        }))}
        valor={filtro}
        onElegir={setFiltro}
      />
      {variantes && !productos.size ? (
        <div className="es-card callout py-8 text-center text-ink-secondary">
          {activas.length
            ? "Nada coincide con la búsqueda."
            : "Aún no hay productos. Registra el primero con «Producto nuevo»."}
        </div>
      ) : null}
      {[...productos].map(([id, lista]) => (
        <Link
          key={id}
          href={`/inventario/${id}`}
          className="es-card flex flex-col gap-2 px-4 py-3.5 text-ink no-underline"
        >
          <span className="headline">{lista[0].producto}</span>
          {lista.map((v) => (
            <span key={v.id} className="flex items-center justify-between gap-3">
              <span className="callout min-w-0 text-ink-secondary">
                {v.variante ? `${v.variante} · ` : ""}
                {v.existencias < 0 ? `${v.existencias} en el sistema` : textoStock(v, mapa)}
              </span>
              <Stock v={v} />
            </span>
          ))}
        </Link>
      ))}
    </Marco>
  );
}

/** Solo administración: cuánto cuesta lo que hay y cuánto se ha ganado este mes. */
function Costos() {
  const [r, setR] = useState<ResumenCostos | null>(null);
  useEffect(() => {
    // Sin este resumen el inventario se puede usar igual.
    pedir(resumenCostos()).then(
      (x) => setR(x.resumen),
      () => {},
    );
  }, []);
  if (!r) return null;
  const cifras = [
    {
      nombre: "Costo de lo que hay",
      valor: r.valor,
      nota: r.sinCosto ? `Sin costo registrado: ${r.sinCosto} und.` : "",
    },
    {
      nombre: "Ganancia del mes, sin IVA",
      valor: r.ganancia,
      nota: r.ventasSinCosto ? `Sin contar ventas sin costo: ${r.ventasSinCosto}` : "",
    },
  ];
  return (
    <div className="es-card flex flex-col gap-3 p-4">
      {cifras.map((c) => (
        <div key={c.nombre} className="flex items-baseline justify-between gap-3">
          <span className="flex flex-col">
            <span className="callout text-ink-secondary">{c.nombre}</span>
            {c.nota ? <span className="footnote text-ink-secondary">{c.nota}</span> : null}
          </span>
          <span className="title-3 whitespace-nowrap">{cop(c.valor)}</span>
        </div>
      ))}
    </div>
  );
}
