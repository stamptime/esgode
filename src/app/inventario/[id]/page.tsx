"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Aviso, Marco } from "@/components/contratos/Marco";
import { ElegirAtributos, FilasVariantes, HayUnidades, useArmado } from "@/components/inventario/ArmarVariantes";
import {
  Cantidad,
  Chips,
  Fallo,
  LlevaIdentifica,
  Stock,
  soloNumero,
  textoStock,
  unidades,
} from "@/components/inventario/piezas";
import { Button, TextField, Toggle } from "@/components/ui";
import { cop, fechaHora, verPrecio } from "@/lib/formato";
import {
  MAX_IMEI_EQUIPO,
  MOTIVOS_BAJA,
  MAX_VARIANTES,
  erroresVariantes,
  limpiarVariante,
  mismosAtributos,
  nombreCompleto,
  nombreVariante,
  partesSerial,
  verSerial,
} from "@/lib/inventario";
import { INVENTARIO } from "@/lib/roles";
import { descontinuarProducto, useRequerirRol, useStore } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useVariantes } from "@/lib/useInventario";
import { useTiendas } from "@/lib/useTiendas";
import { DondeHay, SelectorTienda, UnidadesPorTienda } from "@/components/Tiendas";
import {
  agregarImei,
  agregarVariantes,
  cambiarIdentifica,
  corregirSerial,
  darDeBaja,
  editarVariante,
  movimientosDe,
  registrarEntrada,
} from "@/server/inventario";
import type { Movimiento, Reparto, Variante } from "@/lib/types";

// Un producto: existencias de cada variante, lo que se le puede hacer y su historia.

const TIPO_MOVIMIENTO: Record<Movimiento["tipo"], string> = {
  entrada: "Entrada",
  venta: "Venta",
  anulacion: "Venta anulada",
  baja: "Baja",
  conteo: "Ajuste por conteo",
  traslado: "Traslado",
};
type Accion = { tipo: "entrada" | "baja" | "editar"; id: string } | { tipo: "variante" } | null;

export default function ProductoInventarioPage() {
  const usuario = useRequerirRol(INVENTARIO);
  const { id } = useParams<{ id: string }>();
  return usuario ? <Producto key={id} id={id} admin={usuario.rol === "admin"} /> : null;
}

function Producto({ id, admin }: { id: string; admin: boolean }) {
  const { actual: tienda, varias, nombre: nombreTienda } = useTiendas();
  const { variantes, mapa, error, recargar } = useVariantes("inventario", tienda);
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [accion, setAccion] = useState<Accion>(null);
  const [fallo, setFallo] = useState("");

  const leerMovimientos = async () => setMovimientos((await pedir(movimientosDe(id, tienda))).movimientos);
  useEffect(() => {
    let vigente = true;
    pedir(movimientosDe(id, tienda)).then(
      (r) => vigente && setMovimientos(r.movimientos),
      (e: Error) => vigente && setFallo(e.message),
    );
    return () => {
      vigente = false;
    };
  }, [id, tienda]);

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
      {esProducto ? <SelectorTienda /> : null}
      {p.descontinuado ? (
        <div className="es-card callout px-4 py-3" role="status">
          <strong>Descontinuado.</strong> No se le suma mercancía
          {esProducto ? "; lo que queda se puede vender." : " y ya no se ofrece al vender."}
        </div>
      ) : null}
      {esProducto && lista.length > 1 ? (
        <div className="callout text-ink-secondary">
          {lista.length} variantes · {unidades(lista.reduce((n, v) => n + v.existencias, 0))}{" "}
          {varias ? `en ${nombreTienda(tienda)}` : "en total"}
        </div>
      ) : null}
      {lista.map((v) => {
        const abierta = accion && "id" in accion && accion.id === v.id ? accion.tipo : null;
        const abrir = (tipo: "entrada" | "baja" | "editar") => setAccion(abierta === tipo ? null : { tipo, id: v.id });
        return (
          <section key={`${v.id}-${tienda}`} aria-label={nombreCompleto(v)} className="es-card flex flex-col gap-3 p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="headline">{v.variante || (esProducto ? "Existencias" : v.producto)}</span>
                <span className="footnote text-ink-secondary">
                  {v.sku}
                  {v.codigo ? ` · ${v.codigo}` : ""}
                  {v.habilitada ? "" : " · Inactivo"}
                </span>
              </div>
              <Stock v={v} />
            </div>
            <div className="flex items-baseline justify-between gap-3">
              <span className="title-3">{esProducto ? v.existencias : textoStock(v, mapa)}</span>
              <span className="data">{verPrecio(v.precio)}</span>
            </div>
            <DondeHay v={v} mapa={mapa} menos={tienda} />
            {admin && v.costo != null ? (
              <div className="callout text-ink-secondary">Costo promedio: {cop(v.costo)}</div>
            ) : null}
            {v.componentes.map((c) => (
              <div key={c.varianteId} className="callout text-ink-secondary">
                {c.cantidad} × {mapa.has(c.varianteId) ? nombreCompleto(mapa.get(c.varianteId)!) : "producto"}
              </div>
            ))}
            {v.identifica && v.seriales.length !== v.existencias ? (
              <div className="callout text-danger-text">
                Hay {v.seriales.length} equipos registrados y {v.existencias} en existencias. Haz un conteo de este
                producto para cuadrarlo.
              </div>
            ) : null}
            {v.seriales.length ? (
              <details>
                <summary className="callout cursor-pointer text-accent-text">Ver IMEI o seriales</summary>
                <ul className="data m-0 mt-2 flex list-none flex-col gap-1 p-0">
                  {v.seriales.map((s) => (
                    <Equipo key={s} v={v} serial={s} hacer={hacer} />
                  ))}
                </ul>
              </details>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {esProducto ? (
                <>
                  {p.descontinuado ? null : (
                    <Button variant="tinted" size="sm" onClick={() => abrir("entrada")}>
                      Sumar
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={() => abrir("baja")}>
                    Dar de baja
                  </Button>
                  {varias && v.existencias > 0 ? (
                    <Link href="/traslados/nuevo" className="es-btn es-btn--secondary es-btn--sm">
                      Trasladar
                    </Link>
                  ) : null}
                </>
              ) : null}
              <Button variant="secondary" size="sm" onClick={() => abrir("editar")}>
                Editar
              </Button>
            </div>
            {abierta === "entrada" ? <Entrada v={v} hacer={hacer} /> : null}
            {abierta === "baja" ? <Baja v={v} hacer={hacer} /> : null}
            {abierta === "editar" ? <Editar v={v} lista={lista} todas={variantes} admin={admin} hacer={hacer} /> : null}
          </section>
        );
      })}

      {esProducto ? (
        <section className="flex flex-col gap-3">
          <Button
            variant="tinted"
            icon="plus"
            className={p.descontinuado ? "hidden" : "self-start"}
            onClick={() => setAccion(accion?.tipo === "variante" ? null : { tipo: "variante" })}
          >
            Agregar variantes
          </Button>
          {accion?.tipo === "variante" ? <NuevasVariantes lista={lista} todas={variantes} hacer={hacer} /> : null}
          <LlevaIdentifica
            valor={p.identifica}
            onChange={(x) => {
              setFallo("");
              hacer(() => pedir(cambiarIdentifica(id, x))).catch((e: Error) => setFallo(e.message));
            }}
          />
        </section>
      ) : null}

      {admin ? (
        <Button
          variant="secondary"
          className="self-start"
          onClick={() => {
            setFallo("");
            hacer(() => descontinuarProducto(id, !p.descontinuado)).catch((e: Error) => setFallo(e.message));
          }}
        >
          {p.descontinuado ? "Volver a manejarlo" : "Descontinuar producto"}
        </Button>
      ) : null}

      {esProducto ? (
        <section className="flex flex-col gap-2">
          <h2 className="es-caption-label m-0">Movimientos{varias ? ` en ${nombreTienda(tienda)}` : ""}</h2>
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

/** Un equipo disponible, con todos sus IMEI; se le puede sumar otro o corregirlos. */
function Equipo({ v, serial, hacer }: { v: Variante; serial: string; hacer: Hacer }) {
  const [abierto, setAbierto] = useState<"otro" | "corregir" | null>(null);
  const [numero, setNumero] = useState("");
  const abrir = (que: "otro" | "corregir") => {
    setAbierto(que);
    setNumero(que === "otro" ? "" : verSerial(serial));
  };
  const nombre = v.identifica === "ambos" ? "IMEI o serial" : v.identifica === "serial" ? "Serial" : "IMEI";
  return (
    <li className="flex flex-col gap-2 border-b border-hairline py-1.5 last:border-b-0">
      <span className="flex flex-wrap items-center justify-between gap-x-2">
        {verSerial(serial)}
        {abierto ? (
          <Button variant="plain" size="sm" onClick={() => setAbierto(null)}>
            Cancelar
          </Button>
        ) : (
          <span className="flex">
            {v.identifica !== "serial" && partesSerial(serial).length < MAX_IMEI_EQUIPO ? (
              <Button variant="plain" size="sm" onClick={() => abrir("otro")}>
                {v.identifica === "ambos" ? "+ IMEI o serial" : "+ Otro IMEI"}
              </Button>
            ) : null}
            <Button variant="plain" size="sm" onClick={() => abrir("corregir")}>
              Corregir
            </Button>
          </span>
        )}
      </span>
      {abierto ? (
        <>
          <TextField
            className="max-w-none"
            label={
              abierto === "otro"
                ? `${v.identifica === "ambos" ? "Otro IMEI o serial" : "Otro IMEI"} del equipo ${verSerial(serial)}`
                : `${nombre} correcto`
            }
            hint={
              abierto === "corregir" && partesSerial(serial).length > 1
                ? "Separa los del mismo equipo con /."
                : undefined
            }
            autoComplete="off"
            value={numero}
            onChange={(e) => setNumero(e.target.value)}
          />
          <Guardar
            texto="Guardar número"
            hacer={async (tarea) => {
              await hacer(tarea);
              setAbierto(null);
            }}
            tarea={() => pedir((abierto === "otro" ? agregarImei : corregirSerial)(v.id, serial, numero))}
          />
        </>
      ) : null}
    </li>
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
  const { actual: tienda, varias, supervisa } = useTiendas();
  const [id] = useState(() => crypto.randomUUID());
  // Con una sola tienda lo normal es sumar uno; repartiendo entre varias se escribe cada una.
  const [reparto, setReparto] = useState<Reparto[]>(
    v.identifica || (varias && supervisa) ? [] : [{ tiendaId: tienda, cantidad: 1, seriales: [] }],
  );
  const [costo, setCosto] = useState(0);
  return (
    <div className={PANEL}>
      <UnidadesPorTienda label="Cuántos llegaron" lleva={v.identifica} valor={reparto} onChange={setReparto} />
      <CampoCosto valor={costo} onChange={setCosto} />
      <Guardar
        texto="Sumar al inventario"
        hacer={hacer}
        tarea={async () => {
          const llegan = reparto.filter((r) => r.cantidad);
          if (!llegan.length)
            throw new Error(v.identifica ? "Agrega los IMEI o seriales que llegaron." : "Escribe cuántos llegaron.");
          const lineas = llegan.map((r) => ({ ...r, varianteId: v.id, costo: costo || null }));
          await pedir(registrarEntrada(id, lineas, "", tienda));
        }}
      />
    </div>
  );
}

function Baja({ v, hacer }: { v: Variante; hacer: Hacer }) {
  const { actual: tienda } = useTiendas();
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
            opciones={v.seriales.map((s) => ({ value: s, label: verSerial(s) }))}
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
          pedir(
            darDeBaja(id, v.id, {
              cantidad: v.seriales.length ? seriales.length : cantidad,
              seriales,
              motivo,
              tiendaId: tienda,
            }),
          )
        }
      />
    </div>
  );
}

function Editar(props: { v: Variante; lista: Variante[]; todas: Variante[]; admin: boolean; hacer: Hacer }) {
  const { v, admin, hacer } = props;
  const { actual: tienda, varias, supervisa, activas } = useTiendas();
  const [codigo, setCodigo] = useState(v.codigo);
  const [minimo, setMinimo] = useState(v.minimo);
  const [precio, setPrecio] = useState(v.precio);
  const [activa, setActiva] = useState(v.habilitada);
  // Sin tocarlos no se envían: el costo es un promedio y las unidades pueden moverse mientras tanto.
  const [costo, setCosto] = useState<number>();
  const [cuantas, setCuantas] = useState<Reparto[]>([]);
  const hay = (id: string) => v.stock.find((s) => s.tiendaId === id)?.cantidad ?? 0;
  const enTiendas = (varias && supervisa ? activas.map((t) => t.id) : [tienda]).map(
    (id) => cuantas.find((r) => r.tiendaId === id) ?? { tiendaId: id, cantidad: hay(id), seriales: [] },
  );
  const armado = useArmado(props.todas, tiposDe([v, ...props.lista]), v.minimo, v.atributos);
  const verCosto = costo ?? Math.round(v.costo ?? 0);
  return (
    <div className={PANEL} role="group" aria-label="Editar variante">
      {v.tipo === "producto" ? <ElegirAtributos armado={armado} uno /> : null}
      <TextField
        className="max-w-none"
        label="Código de barras"
        placeholder="Escríbelo o usa el lector"
        autoComplete="off"
        value={codigo}
        onChange={(e) => setCodigo(e.target.value)}
      />
      {admin ? (
        <TextField
          className="max-w-none"
          label="Precio de venta"
          inputMode="numeric"
          value={precio ? cop(precio) : ""}
          onChange={(e) => setPrecio(soloNumero(e.target.value))}
        />
      ) : null}
      {v.tipo === "producto" ? (
        <>
          {admin ? (
            <TextField
              className="max-w-none"
              label="Costo por unidad"
              placeholder="Sin registrar"
              hint="Vale para las unidades que hay; las ventas ya hechas no cambian."
              inputMode="numeric"
              value={verCosto ? cop(verCosto) : ""}
              onChange={(e) => setCosto(soloNumero(e.target.value))}
            />
          ) : null}
          <TextField
            className="max-w-none"
            label="Avisar cuando queden"
            placeholder="No avisar"
            inputMode="numeric"
            value={minimo ? String(minimo) : ""}
            onChange={(e) => setMinimo(soloNumero(e.target.value, 4))}
          />
          {v.identifica ? (
            <div className="footnote text-ink-secondary">
              Los IMEI o seriales se corrigen en «Ver IMEI o seriales»; las unidades cambian con Sumar o Dar de baja.
            </div>
          ) : (
            <>
              <UnidadesPorTienda label="Unidades que hay" lleva="" valor={enTiendas} onChange={setCuantas} />
              <div className="footnote text-ink-secondary">
                Solo para corregir un error: queda en los movimientos. Si llegó mercancía, usa Sumar.
              </div>
            </>
          )}
        </>
      ) : null}
      <Toggle checked={activa} onChange={setActiva} label="Se puede vender" />
      <Guardar
        texto="Guardar cambios"
        hacer={hacer}
        tarea={async () => {
          if (armado.exceso) throw new Error(armado.exceso);
          await pedir(
            editarVariante(v.id, {
              atributos: armado.lista[0],
              codigo,
              minimo,
              precio,
              activa,
              costo,
              unidades: enTiendas
                .filter((r) => r.cantidad !== hay(r.tiendaId))
                .map((r) => ({ antes: hay(r.tiendaId), ahora: r.cantidad, tiendaId: r.tiendaId })),
            }),
          );
        }}
      />
    </div>
  );
}

/** Suma variantes eligiendo los valores que ya se usan, como al crear el producto. */
function NuevasVariantes({ lista, todas, hacer }: { lista: Variante[]; todas: Variante[]; hacer: Hacer }) {
  const [p] = lista;
  const { actual: tienda } = useTiendas();
  const { productos } = useStore();
  const conNombre = lista.filter((v) => v.variante);
  const armado = useArmado(todas, tiposDe(lista), p.minimo);
  const [intentado, setIntentado] = useState(false);
  const elegidas = armado.lista.filter((a) => nombreVariante(a));
  const existe = (a: Record<string, string>) => lista.some((v) => mismosAtributos(v.atributos, a));
  const nuevas = elegidas.filter((a) => !existe(a));
  const repetidas = elegidas.filter(existe);
  const datos = armado.datos(nuevas);
  const errores = erroresVariantes(
    datos.slice(0, MAX_VARIANTES).map((v) => limpiarVariante(v, !!p.identifica)),
    p.identifica,
  );
  return (
    <div className="flex flex-col gap-3" role="group" aria-label="Variantes nuevas">
      <div className="callout text-ink-secondary">
        Toca lo que tiene la variante nueva. Si eliges varios valores, se crea una por cada combinación.
      </div>
      {conNombre.length ? (
        <div className="flex flex-col gap-2">
          <div className="callout">Empezar desde una que ya existe</div>
          <Chips
            label="Empezar desde una que ya existe"
            opciones={conNombre.map((v) => ({ value: v.id, label: v.variante }))}
            valor={conNombre.find((v) => elegidas.length === 1 && mismosAtributos(v.atributos, elegidas[0]))?.id ?? ""}
            onElegir={(id) => {
              const { atributos } = conNombre.find((v) => v.id === id)!;
              armado.setElegidos((x) =>
                Object.fromEntries(
                  [...new Set([...Object.keys(x), ...Object.keys(atributos)])].map((n) => [
                    n,
                    atributos[n] ? [atributos[n]] : [],
                  ]),
                ),
              );
            }}
          />
        </div>
      ) : null}
      <ElegirAtributos armado={armado} />
      {repetidas.length ? (
        <div className="callout text-ink-secondary" role="status">
          Ya existe {repetidas.map((a) => `«${nombreVariante(a)}»`).join(", ")}: no se vuelve a crear.
          {nuevas.length ? "" : " Cambia o agrega un valor, por ejemplo otro color."}
        </div>
      ) : null}
      {nuevas.length ? (
        <>
          <div className="es-caption-label mt-2">¿Hay unidades hoy?</div>
          <HayUnidades armado={armado} />
          <FilasVariantes
            armado={armado}
            lista={nuevas}
            identifica={p.identifica}
            precio={productos.find((x) => x.id === p.productoId)?.precio ?? 0}
            error={(k) => (intentado ? errores[k] : undefined)}
          />
        </>
      ) : null}
      <Guardar
        texto={nuevas.length > 1 ? `Guardar ${nuevas.length} variantes` : "Guardar variante"}
        hacer={hacer}
        tarea={async () => {
          setIntentado(true);
          if (armado.exceso) throw new Error(armado.exceso);
          if (!nuevas.length) throw new Error("Elige qué cambia en la variante nueva, por ejemplo el color.");
          if (Object.keys(errores).length) throw new Error("Revisa los campos marcados.");
          await pedir(agregarVariantes(p.productoId, datos, tienda));
        }}
      />
    </div>
  );
}

/** Los tipos que usa el producto, en el orden en que salen en el nombre de sus variantes. */
function tiposDe(lista: Variante[]) {
  const orden = lista.flatMap((v) => {
    const partes = v.variante.split(" · ");
    return Object.entries(v.atributos)
      .sort(([, a], [, b]) => partes.indexOf(a) - partes.indexOf(b))
      .map(([nombre]) => nombre);
  });
  return [...new Set(orden)];
}
