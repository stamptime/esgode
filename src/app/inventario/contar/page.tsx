"use client";

import { ElegirCategoria } from "@/components/ElegirCategoria";
import { conHijas } from "@/lib/categorias";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Marco } from "@/components/contratos/Marco";
import { Cantidad, Fallo, Seriales } from "@/components/inventario/piezas";
import { Badge, Button, TextField } from "@/components/ui";
import { fechaHora } from "@/lib/formato";
import { buscarVariantes, diferenciaConteo, nombreCompleto } from "@/lib/inventario";
import { INVENTARIO } from "@/lib/roles";
import { useRequerirRol, useStore } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useVariantes } from "@/lib/useInventario";
import { useTiendas } from "@/lib/useTiendas";
import { SelectorTienda } from "@/components/Tiendas";
import { aplicarConteo, cancelarConteo, contar, iniciarConteo, verConteo } from "@/server/inventario";
import type { Conteo, LineaConteo, Variante } from "@/lib/types";

// Conteo físico «a ciegas»: primero se cuenta y después se ve qué decía el sistema.
// Queda guardado producto por producto; se puede seguir más tarde o entre varias personas.

const TODO = "";

export default function ContarPage() {
  const usuario = useRequerirRol(INVENTARIO);
  const { actual } = useTiendas();
  return usuario ? <Pantalla key={actual} tienda={actual} /> : null;
}

function textoDiferencia(l: LineaConteo): string {
  const d = diferenciaConteo(l);
  if (d.cantidad < 0) return d.cantidad === -1 ? "Falta 1" : `Faltan ${-d.cantidad}`;
  if (d.cantidad > 0) return d.cantidad === 1 ? "Sobra 1" : `Sobran ${d.cantidad}`;
  return d.faltan.length ? "IMEI distintos" : "Cuadra";
}

function Pantalla({ tienda }: { tienda: string }) {
  const router = useRouter();
  const { categorias } = useStore();
  const { variantes, error } = useVariantes("inventario", tienda);
  const [conteo, setConteo] = useState<Conteo | null | undefined>();
  const [categoria, setCategoria] = useState(TODO);
  const [busca, setBusca] = useState("");
  const [cerrar, setCerrar] = useState<"aplicar" | "cancelar" | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");

  const leer = async () => setConteo((await pedir(verConteo(tienda))).conteo);
  useEffect(() => {
    pedir(verConteo(tienda))
      .then((r) => setConteo(r.conteo))
      .catch((e: Error) => setFallo(e.message));
  }, [tienda]);

  async function hacer(tarea: () => Promise<unknown>) {
    setOcupado(true);
    setFallo("");
    try {
      await tarea();
    } catch (e) {
      setFallo((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  if (conteo === undefined || !variantes)
    return (
      <Marco volver="/inventario" titulo="Hacer conteo">
        <Fallo texto={fallo || error} />
      </Marco>
    );

  if (!conteo)
    return (
      <Marco
        volver="/inventario"
        titulo="Hacer conteo"
        subtitulo="Compara lo que hay en la tienda con el sistema."
        pie={
          <>
            <Fallo texto={fallo} />
            <Button
              size="lg"
              pill
              disabled={ocupado}
              onClick={() =>
                hacer(async () => {
                  await pedir(iniciarConteo(categoria || null, tienda));
                  await leer();
                })
              }
            >
              Empezar a contar
            </Button>
          </>
        }
      >
        <SelectorTienda label="Tienda que cuentas" />
        <ol className="callout m-0 flex flex-col gap-2 pl-5 text-ink-secondary">
          <li>Elige qué vas a contar.</li>
          <li>Cuenta cada producto y guárdalo. Si hay 0, también guárdalo.</li>
          <li>Al terminar, revisa las diferencias y ajusta el inventario.</li>
        </ol>
        <ElegirCategoria
          label="Qué vas a contar"
          categorias={categorias}
          antes={{ value: TODO, label: "Todo" }}
          valor={categoria}
          onElegir={setCategoria}
        />
      </Marco>
    );

  const cuentan = conteo.categoriaId ? conHijas(categorias, conteo.categoriaId) : null;
  const alcance = variantes.filter(
    (v) =>
      v.tipo === "producto" &&
      (v.activa || v.existencias !== 0) &&
      (!cuentan || v.categoriaIds.some((id) => cuentan.has(id))),
  );
  const lineas = new Map(conteo.lineas.map((l) => [l.varianteId, l]));
  const contados = alcance.filter((v) => lineas.has(v.id)).length;
  const difieren = conteo.lineas.filter((l) => textoDiferencia(l) !== "Cuadra");
  // Lo que falta por contar va primero.
  const visibles = buscarVariantes(alcance, busca).sort((a, b) => Number(lineas.has(a.id)) - Number(lineas.has(b.id)));

  return (
    <Marco
      volver="/inventario"
      titulo="Conteo en curso"
      subtitulo={`${contados} de ${alcance.length} contados · empezó ${conteo.creadoPor}, ${fechaHora(conteo.creadoEn)}`}
      pie={
        <>
          <Fallo texto={fallo} />
          <Button size="lg" pill disabled={ocupado || !conteo.lineas.length} onClick={() => setCerrar("aplicar")}>
            Terminar conteo
          </Button>
          <Button variant="plain" className="text-danger-text" disabled={ocupado} onClick={() => setCerrar("cancelar")}>
            Descartar conteo
          </Button>
        </>
      }
    >
      <SelectorTienda label="Tienda que cuentas" />
      <TextField
        className="max-w-none"
        placeholder="Buscar nombre, código o IMEI"
        leading="search"
        value={busca}
        onChange={(e) => setBusca(e.target.value)}
      />
      {visibles.length ? null : (
        <div className="es-card callout py-8 text-center text-ink-secondary">No hay productos para contar aquí.</div>
      )}
      {visibles.map((v) => (
        <Contable
          key={`${v.id}:${lineas.get(v.id)?.contado ?? ""}`}
          v={v}
          linea={lineas.get(v.id)}
          onGuardar={async (n, seriales) => {
            await pedir(contar(conteo.id, v.id, n, seriales));
            await leer();
          }}
        />
      ))}
      <ConfirmSheet
        open={cerrar !== null}
        title={cerrar === "cancelar" ? "¿Descartar este conteo?" : "¿Ajustar el inventario?"}
        description={
          cerrar === "cancelar"
            ? "Se pierde lo contado y las existencias quedan como estaban."
            : `${difieren.length ? `${difieren.length === 1 ? "Un producto no cuadra" : `${difieren.length} productos no cuadran`} y quedará con lo que contaste.` : "Todo lo contado cuadra."} ${contados < alcance.length ? `Los ${alcance.length - contados} sin contar no cambian.` : ""}`
        }
        cancelLabel="Seguir contando"
        confirmLabel={cerrar === "cancelar" ? "Descartar" : "Ajustar"}
        onCancel={() => setCerrar(null)}
        onConfirm={() => {
          const accion = cerrar === "cancelar" ? cancelarConteo : aplicarConteo;
          setCerrar(null);
          hacer(async () => {
            await pedir(accion(conteo.id, tienda));
            setConteo(null);
            router.push("/inventario");
          });
        }}
      >
        {cerrar === "aplicar" && difieren.length ? (
          <ul className="callout m-0 mt-3 flex max-h-60 flex-col gap-1.5 overflow-y-auto pl-5">
            {difieren.map((l) => {
              const v = variantes.find((x) => x.id === l.varianteId);
              return (
                <li key={l.varianteId}>
                  {v ? nombreCompleto(v) : "Producto"}: contaste {l.contado}, el sistema decía {l.esperado}
                </li>
              );
            })}
          </ul>
        ) : null}
      </ConfirmSheet>
    </Marco>
  );
}

function Contable(props: {
  v: Variante;
  linea?: LineaConteo;
  onGuardar: (n: number, seriales: string[]) => Promise<void>;
}) {
  const { v, linea } = props;
  const [abierto, setAbierto] = useState(!linea);
  const [n, setN] = useState<number | null>(linea?.contado ?? null);
  const [seriales, setSeriales] = useState(linea?.seriales ?? []);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");

  async function guardar() {
    if (!v.identifica && n == null) return setFallo("Escribe cuántos hay; si no hay, escribe 0.");
    setOcupado(true);
    setFallo("");
    try {
      await props.onGuardar(n ?? 0, seriales);
      setAbierto(false);
    } catch (e) {
      setFallo((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const texto = linea ? textoDiferencia(linea) : "";
  return (
    <div role="group" aria-label={nombreCompleto(v)} className="es-card flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="headline">{nombreCompleto(v)}</span>
        {linea ? <Badge tone={texto === "Cuadra" ? "success" : "warning"}>{texto}</Badge> : null}
      </div>
      {linea && !abierto ? (
        <div className="flex items-center justify-between gap-3">
          <span className="callout text-ink-secondary">
            Contados: {linea.contado} · {linea.contadoPor}
          </span>
          <Button variant="plain" size="sm" onClick={() => setAbierto(true)}>
            Volver a contar
          </Button>
        </div>
      ) : (
        <>
          {v.identifica ? (
            <Seriales lleva={v.identifica} valor={seriales} onChange={setSeriales} />
          ) : (
            <Cantidad label="Cuántos hay" valor={n} onChange={setN} />
          )}
          <Fallo texto={fallo} />
          <Button variant="tinted" disabled={ocupado} onClick={guardar}>
            {ocupado ? "Guardando…" : v.identifica && !seriales.length ? "Guardar: no hay ninguno" : "Guardar conteo"}
          </Button>
        </>
      )}
    </div>
  );
}
