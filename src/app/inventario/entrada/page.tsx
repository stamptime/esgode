"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Marco } from "@/components/contratos/Marco";
import {
  BuscarVariante,
  Cantidad,
  Fallo,
  Seriales,
  soloNumero,
  textoStock,
  unidades,
} from "@/components/inventario/piezas";
import { Button, TextField } from "@/components/ui";
import { cop } from "@/lib/formato";
import { nombreCompleto } from "@/lib/inventario";
import { INVENTARIO } from "@/lib/roles";
import { useRequerirRol } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useVariantes, useVuelta } from "@/lib/useInventario";
import { useTiendas } from "@/lib/useTiendas";
import { SelectorTienda } from "@/components/Tiendas";
import { registrarEntrada } from "@/server/inventario";
import type { LineaEntrada } from "@/lib/types";

// Llegó mercancía: se busca cada producto, se dice cuántos llegaron y se suma al inventario.

export default function EntradaPage() {
  const usuario = useRequerirRol(INVENTARIO);
  const { vuelta, terminar } = useVuelta();
  return usuario ? <Formulario key={vuelta} onGuardada={terminar} /> : null;
}

function Formulario({ onGuardada }: { onGuardada: () => void }) {
  const router = useRouter();
  const { actual: tienda } = useTiendas();
  const { variantes, mapa, error } = useVariantes("inventario", tienda);
  // El mismo id en cada reintento: la mercancía no se suma dos veces.
  const [id] = useState(() => crypto.randomUUID());
  const [lineas, setLineas] = useState<LineaEntrada[]>([]);
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");
  const cambiar = (i: number, parche: Partial<LineaEntrada>) =>
    setLineas((p) => p.map((l, j) => (j === i ? { ...l, ...parche } : l)));
  const total = lineas.reduce((s, l) => s + (mapa.get(l.varianteId)?.identifica ? l.seriales.length : l.cantidad), 0);

  async function guardar() {
    setOcupado(true);
    setFallo("");
    try {
      await pedir(registrarEntrada(id, lineas, nota, tienda));
      onGuardada();
      router.replace("/inventario");
    } catch (e) {
      setFallo((e as Error).message);
      setOcupado(false);
    }
  }

  return (
    <Marco
      volver="/inventario"
      titulo="Llegó mercancía"
      subtitulo="Busca cada producto y di cuántos llegaron."
      pie={
        <>
          <Fallo texto={fallo} />
          <Button size="lg" pill disabled={ocupado || !total} onClick={guardar}>
            {ocupado ? "Guardando…" : total ? `Sumar ${unidades(total)}` : "Sumar al inventario"}
          </Button>
        </>
      }
    >
      <Fallo texto={error} />
      <SelectorTienda label="Llegó a" />
      {lineas.map((l, i) => {
        const v = mapa.get(l.varianteId);
        if (!v) return null;
        return (
          <div
            key={l.varianteId}
            role="group"
            aria-label={nombreCompleto(v)}
            className="es-card flex flex-col gap-3 p-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex flex-col">
                <span className="headline">{nombreCompleto(v)}</span>
                <span className="footnote text-ink-secondary">{textoStock(v, mapa)}</span>
              </div>
              <Button
                variant="plain"
                size="sm"
                className="text-danger-text"
                onClick={() => setLineas((p) => p.filter((_, j) => j !== i))}
              >
                Quitar
              </Button>
            </div>
            {v.identifica ? (
              <Seriales lleva={v.identifica} valor={l.seriales} onChange={(seriales) => cambiar(i, { seriales })} />
            ) : (
              <Cantidad label="Cuántos llegaron" valor={l.cantidad} onChange={(cantidad) => cambiar(i, { cantidad })} />
            )}
            <TextField
              className="max-w-none"
              label="Costo por unidad"
              placeholder="Opcional"
              hint="Lo que pagó la tienda, con IVA. Solo lo ve administración."
              inputMode="numeric"
              value={l.costo ? cop(l.costo) : ""}
              onChange={(e) => cambiar(i, { costo: soloNumero(e.target.value) || null })}
            />
          </div>
        );
      })}
      <BuscarVariante
        label="Agregar producto"
        variantes={(variantes ?? []).filter(
          (v) => v.activa && !v.descontinuado && v.tipo === "producto" && !lineas.some((l) => l.varianteId === v.id),
        )}
        mapa={mapa}
        onElegir={(v) =>
          setLineas((p) => [...p, { varianteId: v.id, cantidad: v.identifica ? 0 : 1, seriales: [], costo: null }])
        }
      />
      <div className="callout text-ink-secondary">
        ¿No aparece? <Link href="/inventario/nuevo">Regístralo como producto nuevo</Link>; ahí mismo pones cuántos hay.
      </div>
      <TextField
        className="max-w-none"
        label="Proveedor o número de factura"
        placeholder="Opcional"
        value={nota}
        onChange={(e) => setNota(e.target.value)}
      />
    </Marco>
  );
}
