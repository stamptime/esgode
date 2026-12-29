"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Aviso, Marco } from "@/components/contratos/Marco";
import { Cantidad, Chips, Fallo, Seriales, Stock, soloNumero, textoStock } from "@/components/inventario/piezas";
import { Button, TextField, Toggle } from "@/components/ui";
import { cop, fechaHora } from "@/lib/formato";
import { ATRIBUTOS, MOTIVOS_BAJA, nombreCompleto } from "@/lib/inventario";
import { INVENTARIO } from "@/lib/roles";
import { useRequerirRol } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useVariantes } from "@/lib/useInventario";
import {
  agregarVariante,
  cambiarSerializado,
  darDeBaja,
  editarVariante,
  movimientosDe,
  registrarEntrada,
} from "@/server/inventario";
import type { Movimiento, Variante } from "@/lib/types";

// Un producto: existencias de cada variante, lo que se le puede hacer y su historia.

const TIPO_MOVIMIENTO: Record<Movimiento["tipo"], string> = {
  entrada: "Entrada",
  venta: "Venta",
  anulacion: "Venta anulada",
  baja: "Baja",
  conteo: "Ajuste por conteo",
};
type Accion = { tipo: "entrada" | "baja" | "editar"; id: string } | { tipo: "variante" } | null;

export default function ProductoInventarioPage() {
  const usuario = useRequerirRol(INVENTARIO);
  const { id } = useParams<{ id: string }>();
  return usuario ? <Producto key={id} id={id} admin={usuario.rol === "admin"} /> : null;
}

function Producto({ id, admin }: { id: string; admin: boolean }) {
  const { variantes, mapa, error, recargar } = useVariantes("inventario");
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [accion, setAccion] = useState<Accion>(null);
  const [fallo, setFallo] = useState("");

  const leerMovimientos = async () => setMovimientos((await pedir(movimientosDe(id))).movimientos);
  useEffect(() => {
    pedir(movimientosDe(id)).then(
      (r) => setMovimientos(r.movimientos),
      (e: Error) => setFallo(e.message),
    );
  }, [id]);

  if (!variantes) return error ? <Aviso titulo="No se pudo abrir el producto" texto={error} /> : null;
  const lista = variantes.filter((v) => v.productoId === id);
  if (!lista.length)
    return (
      <Aviso
        titulo="Este producto ya no existe"
        accion={
          <Link className="es-btn es-btn--secondary es-btn--md" href="/inventario">
            Volver al inventario
          </Link>
        }
      />
    );
  const [p] = lista;
  const esProducto = p.tipo === "producto";
  const vacio = lista.every((v) => v.existencias === 0 && !v.seriales.length);

  /** Corre un cambio, vuelve a leer todo y cierra el panel. */
  async function hacer(tarea: () => Promise<unknown>) {
    await tarea();
    setAccion(null);
    await Promise.all([recargar(), leerMovimientos()]);
  }

  return (
    <Marco
      volver="/inventario"
      titulo={p.producto}
      subtitulo={p.garantia ? `Garantía: ${p.garantia} meses` : undefined}
    >
      <Fallo texto={fallo} />
      {lista.map((v) => {
        const abierta = accion && "id" in accion && accion.id === v.id ? accion.tipo : null;
        const abrir = (tipo: "entrada" | "baja" | "editar") => setAccion(abierta === tipo ? null : { tipo, id: v.id });
        return (
          <section key={v.id} aria-label={nombreCompleto(v)} className="es-card flex flex-col gap-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="headline">{v.variante || (esProducto ? "Existencias" : v.producto)}</span>
                <span className="footnote text-ink-secondary">
                  {v.sku}
                  {v.codigo ? ` · ${v.codigo}` : ""}
                  {v.activa ? "" : " · Inactivo"}
                </span>
              </div>
              <Stock v={v} />
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="title-3">{esProducto ? v.existencias : textoStock(v, mapa)}</span>
              <span className="data">{cop(v.precio)}</span>
            </div>
            {admin && v.costo != null ? (
              <div className="callout text-ink-secondary">Costo promedio: {cop(v.costo)}</div>
            ) : null}
            {v.componentes.map((c) => (
              <div key={c.varianteId} className="callout text-ink-secondary">
                {c.cantidad} × {mapa.has(c.varianteId) ? nombreCompleto(mapa.get(c.varianteId)!) : "producto"}
              </div>
            ))}
            {v.serializado && v.seriales.length !== v.existencias ? (
              <div className="callout text-danger-text">
                Hay {v.seriales.length} IMEI registrados y {v.existencias} en existencias. Haz un conteo de este
                producto para cuadrarlo.
              </div>
            ) : null}
            {v.seriales.length ? (
              <details>
                <summary className="callout cursor-pointer text-accent-text">Ver IMEI o seriales</summary>
                <ul className="data m-0 mt-2 flex list-none flex-col gap-1 p-0">
                  {v.seriales.map((s) => (
                    <li key={s}>{s}</li>
                  ))}
                </ul>
              </details>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {esProducto ? (
                <>
                  <Button variant="tinted" size="sm" onClick={() => abrir("entrada")}>
                    Sumar
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => abrir("baja")}>
                    Dar de baja
                  </Button>
                </>
              ) : null}
              <Button variant="secondary" size="sm" onClick={() => abrir("editar")}>
                Editar
              </Button>
            </div>
            {abierta === "entrada" ? <Entrada v={v} hacer={hacer} /> : null}
            {abierta === "baja" ? <Baja v={v} hacer={hacer} /> : null}
            {abierta === "editar" ? <Editar v={v} admin={admin} hacer={hacer} /> : null}
          </section>
        );
      })}

      {esProducto ? (
        <section className="flex flex-col gap-3">
          <Button
            variant="tinted"
            icon="plus"
            className="self-start"
            onClick={() => setAccion(accion?.tipo === "variante" ? null : { tipo: "variante" })}
          >
            Agregar variante
          </Button>
          {accion?.tipo === "variante" ? <NuevaVariante p={p} hacer={hacer} /> : null}
          {vacio ? (
            <Toggle
              checked={p.serializado}
              label="Cada equipo tiene IMEI o serial"
              onChange={(s) => {
                setFallo("");
                hacer(() => pedir(cambiarSerializado(id, s))).catch((e: Error) => setFallo(e.message));
              }}
            />
          ) : null}
        </section>
      ) : null}

      {esProducto ? (
        <section className="flex flex-col gap-2">
          <h2 className="es-caption-label m-0">Movimientos</h2>
          {movimientos.length ? null : <div className="callout text-ink-secondary">Aún no hay movimientos.</div>}
          <ul className="m-0 flex list-none flex-col p-0">
            {movimientos.map((m) => {
              const v = mapa.get(m.varianteId);
              return (
                <li key={m.id} className="flex items-start justify-between gap-3 border-b border-hairline py-2.5">
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="callout">
                      {TIPO_MOVIMIENTO[m.tipo]}
                      {v?.variante ? ` · ${v.variante}` : ""}
                    </span>
                    <span className="footnote text-ink-secondary">
                      {fechaHora(m.creadoEn)} · {m.creadoPor}
                      {m.motivo ? ` · ${m.motivo}` : ""}
                    </span>
                    {m.ventaId ? (
                      <Link className="footnote" href={`/ventas/${m.ventaId}`}>
                        Ver venta
                      </Link>
                    ) : null}
                  </span>
                  <span className="flex flex-none flex-col items-end">
                    <span className="data">{m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad}</span>
                    <span className="footnote text-ink-secondary">Quedaron {m.saldo}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </Marco>
  );
}

type Hacer = (tarea: () => Promise<unknown>) => Promise<void>;

/** Botón que guarda un panel, con su error. */
function Guardar({ texto, hacer, tarea }: { texto: string; hacer: Hacer; tarea: () => Promise<unknown> }) {
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");
  return (
    <>
      <Fallo texto={fallo} />
      <Button
        disabled={ocupado}
        onClick={async () => {
          setOcupado(true);
          setFallo("");
          try {
            await hacer(tarea);
          } catch (e) {
            setFallo((e as Error).message);
          } finally {
            setOcupado(false);
          }
        }}
      >
        {ocupado ? "Guardando…" : texto}
      </Button>
    </>
  );
}

const PANEL = "flex flex-col gap-3 border-t border-hairline pt-3";
function CampoCosto(props: { valor: number; onChange: (n: number) => void }) {
  return (
    <TextField
      className="max-w-none"
      label="Costo por unidad"
      placeholder="Opcional"
      hint="Solo lo ve administración."
      inputMode="numeric"
      value={props.valor ? cop(props.valor) : ""}
      onChange={(e) => props.onChange(soloNumero(e.target.value))}
    />
  );
}

function Entrada({ v, hacer }: { v: Variante; hacer: Hacer }) {
  const [id] = useState(() => crypto.randomUUID());
  const [cantidad, setCantidad] = useState(1);
  const [seriales, setSeriales] = useState<string[]>([]);
  const [costo, setCosto] = useState(0);
  return (
    <div className={PANEL}>
      {v.serializado ? (
        <Seriales valor={seriales} onChange={setSeriales} />
      ) : (
        <Cantidad label="Cuántos llegaron" valor={cantidad} onChange={setCantidad} />
      )}
      <CampoCosto valor={costo} onChange={setCosto} />
      <Guardar
        texto="Sumar al inventario"
        hacer={hacer}
        tarea={() => pedir(registrarEntrada(id, [{ varianteId: v.id, cantidad, seriales, costo: costo || null }], ""))}
      />
    </div>
  );
}

function Baja({ v, hacer }: { v: Variante; hacer: Hacer }) {
  const [id] = useState(() => crypto.randomUUID());
  const [cantidad, setCantidad] = useState(1);
  const [seriales, setSeriales] = useState<string[]>([]);
  const [motivo, setMotivo] = useState("");
  return (
    <div className={PANEL}>
      <div className="callout">¿Por qué sale?</div>
      <Chips
        label="Motivo"
        opciones={MOTIVOS_BAJA.map((m) => ({ value: m, label: m }))}
        valor={motivo}
        onElegir={setMotivo}
      />
      {v.seriales.length ? (
        <>
          <div className="callout">¿Cuáles salen?</div>
          <Chips
            label="Equipos"
            opciones={v.seriales.map((s) => ({ value: s, label: s }))}
            valor={seriales}
            onElegir={(s) => setSeriales((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]))}
          />
        </>
      ) : (
        <Cantidad label="Cuántos salen" valor={cantidad} onChange={setCantidad} />
      )}
      <Guardar
        texto="Dar de baja"
        hacer={hacer}
        tarea={() =>
          pedir(darDeBaja(id, v.id, { cantidad: v.seriales.length ? seriales.length : cantidad, seriales, motivo }))
        }
      />
    </div>
  );
}

function Editar({ v, admin, hacer }: { v: Variante; admin: boolean; hacer: Hacer }) {
  const [codigo, setCodigo] = useState(v.codigo);
  const [minimo, setMinimo] = useState(v.minimo);
  const [precio, setPrecio] = useState(v.precio);
  const [activa, setActiva] = useState(v.activa);
  return (
    <div className={PANEL}>
      <TextField
        className="max-w-none"
        label="Código de barras"
        placeholder="Escríbelo o usa el lector"
        autoComplete="off"
        value={codigo}
        onChange={(e) => setCodigo(e.target.value)}
      />
      {v.tipo === "producto" ? (
        <TextField
          className="max-w-none"
          label="Avisar cuando queden"
          placeholder="No avisar"
          inputMode="numeric"
          value={minimo ? String(minimo) : ""}
          onChange={(e) => setMinimo(soloNumero(e.target.value, 4))}
        />
      ) : null}
      {admin ? (
        <TextField
          className="max-w-none"
          label="Precio de venta"
          inputMode="numeric"
          value={precio ? cop(precio) : ""}
          onChange={(e) => setPrecio(soloNumero(e.target.value))}
        />
      ) : null}
      <Toggle checked={activa} onChange={setActiva} label="Se puede vender" />
      <Guardar
        texto="Guardar cambios"
        hacer={hacer}
        tarea={() => pedir(editarVariante(v.id, { codigo, minimo, precio, activa }))}
      />
    </div>
  );
}

function NuevaVariante({ p, hacer }: { p: Variante; hacer: Hacer }) {
  const [atributos, setAtributos] = useState<Record<string, string>>({});
  const [cantidad, setCantidad] = useState(0);
  const [seriales, setSeriales] = useState<string[]>([]);
  const [costo, setCosto] = useState(0);
  const [precio, setPrecio] = useState(0);
  return (
    <div className="es-card flex flex-col gap-3 p-4" role="group" aria-label="Variante nueva">
      <div className="callout text-ink-secondary">Llena solo lo que la diferencia de las demás.</div>
      {ATRIBUTOS.map((a) => (
        <TextField
          key={a.nombre}
          className="max-w-none"
          label={a.nombre}
          placeholder={a.valores.slice(0, 3).join(", ")}
          value={atributos[a.nombre] ?? ""}
          onChange={(e) => setAtributos((x) => ({ ...x, [a.nombre]: e.target.value }))}
        />
      ))}
      {p.serializado ? (
        <Seriales valor={seriales} onChange={setSeriales} />
      ) : (
        <Cantidad label="Cuántos hay" valor={cantidad} onChange={setCantidad} />
      )}
      <TextField
        className="max-w-none"
        label="Precio de venta"
        placeholder={`El del producto si lo dejas vacío`}
        inputMode="numeric"
        value={precio ? cop(precio) : ""}
        onChange={(e) => setPrecio(soloNumero(e.target.value))}
      />
      <CampoCosto valor={costo} onChange={setCosto} />
      <Guardar
        texto="Guardar variante"
        hacer={hacer}
        tarea={() =>
          pedir(
            agregarVariante(p.productoId, {
              atributos,
              precio,
              codigo: "",
              minimo: p.minimo,
              cantidad,
              seriales,
              costo: costo || null,
            }),
          )
        }
      />
    </div>
  );
}
