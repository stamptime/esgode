"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Marco } from "@/components/contratos/Marco";
import { SelectorTienda } from "@/components/Tiendas";
import { BuscarVariante, Cantidad, Chips, Fallo, textoStock, unidades } from "@/components/inventario/piezas";
import { Button, TextField } from "@/components/ui";
import { NOMBRE_IDENTIFICA, nombreCompleto, verSerial } from "@/lib/inventario";
import { INVENTARIO } from "@/lib/roles";
import { useRequerirRol } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useVariantes, useVuelta } from "@/lib/useInventario";
import { useTiendas } from "@/lib/useTiendas";
import { crearTraslado } from "@/server/traslados";

// Mandar mercancía a otra tienda: sale de aquí al enviarla y entra allá cuando la reciben.

type Linea = { varianteId: string; cantidad: number; seriales: string[] };

export default function NuevoTrasladoPage() {
  const usuario = useRequerirRol(INVENTARIO);
  const { vuelta, terminar } = useVuelta();
  const { actual } = useTiendas();
  // Al cambiar la tienda que envía, lo elegido ya no aplica.
  return usuario ? <Formulario key={`${vuelta}-${actual}`} onEnviado={terminar} /> : null;
}

function Formulario({ onEnviado }: { onEnviado: () => void }) {
  const router = useRouter();
  const { actual, activas, varias, nombre } = useTiendas();
  const { variantes, mapa, error } = useVariantes("inventario", actual);
  const [id] = useState(() => crypto.randomUUID());
  const [destino, setDestino] = useState("");
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");
  const cambiar = (i: number, parche: Partial<Linea>) =>
    setLineas((p) => p.map((l, j) => (j === i ? { ...l, ...parche } : l)));
  const otras = activas.filter((t) => t.id !== actual);
  const va = destino || (otras.length === 1 ? otras[0].id : "");
  const total = lineas.reduce((s, l) => s + (mapa.get(l.varianteId)?.identifica ? l.seriales.length : l.cantidad), 0);

  async function enviar() {
    if (!va) return setFallo("Elige a qué tienda va.");
    setOcupado(true);
    setFallo("");
    try {
      await pedir(crearTraslado(id, { origenId: actual, destinoId: va, lineas, nota }));
      onEnviado();
      router.replace("/traslados");
    } catch (e) {
      setFallo((e as Error).message);
      setOcupado(false);
    }
  }

  return (
    <Marco
      volver="/traslados"
      titulo="Enviar a otra tienda"
      subtitulo={varias ? `Sale del inventario de ${nombre(actual)}.` : "Primero crea otra tienda en Tiendas."}
      pie={
        <>
          <Fallo texto={fallo} />
          <Button size="lg" pill disabled={ocupado || !total} onClick={enviar}>
            {ocupado ? "Enviando…" : total ? `Enviar ${unidades(total)}` : "Enviar"}
          </Button>
        </>
      }
    >
      <Fallo texto={error} />
      <SelectorTienda label="Sale de" />
      {otras.length ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="callout text-ink-secondary">Va para</span>
          <Chips
            label="Va para"
            opciones={otras.map((t) => ({ value: t.id, label: t.nombre }))}
            valor={va}
            onElegir={setDestino}
          />
        </div>
      ) : null}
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
              <>
                <div className="callout">¿Cuáles van? Toca cada {NOMBRE_IDENTIFICA[v.identifica]}.</div>
                <Chips
                  label="Equipos que van"
                  opciones={v.seriales.map((s) => ({ value: s, label: verSerial(s) }))}
                  valor={l.seriales}
                  onElegir={(s) =>
                    cambiar(i, {
                      seriales: l.seriales.includes(s) ? l.seriales.filter((x) => x !== s) : [...l.seriales, s],
                    })
                  }
                />
              </>
            ) : (
              <Cantidad label="Cuántos van" valor={l.cantidad} onChange={(cantidad) => cambiar(i, { cantidad })} />
            )}
          </div>
        );
      })}
      <BuscarVariante
        label="Agregar producto"
        variantes={(variantes ?? []).filter(
          (v) => v.tipo === "producto" && v.existencias > 0 && !lineas.some((l) => l.varianteId === v.id),
        )}
        mapa={mapa}
        onElegir={(v, serial) =>
          setLineas((p) => [...p, { varianteId: v.id, cantidad: 1, seriales: serial ? [serial] : [] }])
        }
      />
      <TextField
        className="max-w-none"
        label="Nota"
        placeholder="Opcional, por ejemplo quién lo lleva"
        value={nota}
        onChange={(e) => setNota(e.target.value)}
      />
    </Marco>
  );
}
