"use client";

import { enArbol, rutaDe } from "@/lib/categorias";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Marco, Visto } from "@/components/contratos/Marco";
import { BuscarVariante, Chips, LlevaIdentifica, Seriales } from "@/components/inventario/piezas";
import { ElegirSoporte } from "@/components/ventas/PagoVenta";
import { subirSoporte } from "@/lib/fotos";
import { Button, SegmentedControl, TextField } from "@/components/ui";
import { cop } from "@/lib/formato";
import { NOMBRE_IDENTIFICA, disponibles, enTienda, nombreCompleto, verSerial } from "@/lib/inventario";
import { SUPERVISION, VENTAS } from "@/lib/roles";
import { refrescar, useRequerirRol, useStore } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useVariantes } from "@/lib/useInventario";
import { useTiendas } from "@/lib/useTiendas";
import { DondeHay, SelectorTienda, cuantosEn } from "@/components/Tiendas";
import {
  DOCUMENTOS,
  IVA,
  MAX_IMEIS,
  MAX_LINEAS,
  MEDIOS,
  PAGOS,
  claveDocumento,
  descuentoEnPesos,
  erroresVenta,
  limpiarVenta,
  nombreDescuento,
  totalesVenta,
  valorLinea,
} from "@/lib/ventas";
import { buscarCliente } from "@/server/clientes";
import { crearVenta } from "@/server/ventas";
import type {
  ClienteNuevo,
  Datos,
  LineaNueva,
  EstadoPago,
  Identifica,
  MedioPago,
  TipoDocumento,
  Usuario,
  Variante,
  VentaNueva,
} from "@/lib/types";

// Nueva venta en una sola pantalla: productos, cliente, pago y si el cliente
// pide factura electrónica. Al registrarla queda numerada y ya no se edita.

const VACIA: VentaNueva = {
  cliente: { nombre: "", tipoDoc: "cc", documento: "", correo: "", cel: "", dir: "", nacimiento: "" },
  lineas: [],
  medio: "efectivo",
  pago: "",
  descuento: 0,
  descuentoEn: "pesos",
  sinIva: false,
  notas: "",
  electronica: false,
};
const RECORDADOS = ["nombre", "correo", "cel", "dir", "nacimiento"] as const;
const completar = (c: ClienteNuevo, guardado: ClienteNuevo): ClienteNuevo => {
  const r = { ...c };
  for (const k of RECORDADOS) r[k] ||= guardado[k];
  return r;
};
const retirar = (c: ClienteNuevo, guardado: ClienteNuevo): ClienteNuevo => {
  const r = { ...c };
  for (const k of RECORDADOS) if (r[k] === guardado[k]) r[k] = "";
  return r;
};
const soloNumero = (s: string) => Number(s.replace(/\D/g, "").slice(0, 9));

export default function NuevaVentaPage() {
  const usuario = useRequerirRol(VENTAS);
  const datos = useStore();
  const [vuelta, setVuelta] = useState(0);
  if (!usuario) return null;
  return <Formulario key={vuelta} usuario={usuario} datos={datos} onTerminada={() => setVuelta((n) => n + 1)} />;
}

function Formulario({
  usuario,
  datos,
  onTerminada,
}: {
  usuario: Usuario;
  datos: Datos;
  /** La venta quedó registrada y ya se salió de la pantalla: la próxima empieza de cero. */
  onTerminada: () => void;
}) {
  const router = useRouter();
  const registrada = useRef(false);
  // Next conserva el estado de la página al salir (la oculta sin desmontarla): sin esto, la
  // siguiente venta encontraría el formulario anterior, con su mismo id.
  const terminar = useRef(onTerminada);
  useEffect(
    () => () => {
      if (registrada.current) terminar.current();
    },
    [],
  );
  // El mismo id en cada reintento: si la respuesta se pierde, la venta no se duplica.
  const [id] = useState(() => crypto.randomUUID());
  const [d, setD] = useState<VentaNueva>(VACIA);
  const tienda = useTiendas();
  const vende = tienda.actual;
  const { variantes, mapa, error: sinCatalogo } = useVariantes("venta", vende);
  const [intentado, setIntentado] = useState(false);
  const [soporte, setSoporte] = useState<File | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");

  const cambiar = (parche: Partial<VentaNueva>) => setD((p) => ({ ...p, ...parche }));
  const cliente = (parche: Partial<VentaNueva["cliente"]>) =>
    setD((p) => ({ ...p, cliente: { ...p.cliente, ...parche } }));
  // Datos traídos de la base de clientes por el documento escrito.
  const [conocido, setConocido] = useState<ClienteNuevo | null>(null);
  const { tipoDoc, documento: numeroDoc } = d.cliente;
  useEffect(() => {
    if (claveDocumento(numeroDoc).length < 5) return;
    let vigente = true;
    const espera = setTimeout(async () => {
      // Si la búsqueda falla, la venta se puede llenar a mano.
      const r = await buscarCliente(tipoDoc, numeroDoc).catch(() => null);
      if (!vigente || !r?.ok || !r.cliente) return;
      const c = r.cliente;
      setConocido(c);
      // Lo que ya se escribió manda sobre lo guardado.
      setD((p) => ({ ...p, cliente: completar(p.cliente, c) }));
    }, 400);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [tipoDoc, numeroDoc]);
  /** Con otro documento es otra persona: se quitan los datos que se habían cargado. */
  function documento(parche: Partial<ClienteNuevo>) {
    setD((p) => ({ ...p, cliente: { ...(conocido ? retirar(p.cliente, conocido) : p.cliente), ...parche } }));
    setConocido(null);
  }
  const linea = (i: number, parche: Partial<LineaNueva>) =>
    setD((p) => ({ ...p, lineas: p.lineas.map((l, j) => (j === i ? { ...l, ...parche } : l)) }));

  function agregar(nombre: string, v?: Variante, serial?: string) {
    const nueva: LineaNueva = {
      productoId: v?.productoId ?? null,
      varianteId: v?.id ?? null,
      // Si se leyó el IMEI de un equipo que está en otra tienda, sale de allá.
      tiendaId: (serial && v?.stock.find((s) => s.seriales.includes(serial))?.tiendaId) || null,
      descripcion: nombre,
      detalle: "",
      // Un combo pide lo que lleven sus componentes.
      identifica:
        v?.tipo === "combo"
          ? v.componentes.some((c) => mapa.get(c.varianteId)?.identifica)
            ? "ambos"
            : ""
          : (v?.identifica ?? ""),
      imeis: serial ? [serial] : [],
      categoria: "",
      marca: "",
      cantidad: 1,
      precio: v?.precio ?? 0,
      garantia: v?.garantia ?? 0,
    };
    setD((x) => ({ ...x, lineas: [...x.lineas, nueva] }));
  }

  const errores = erroresVenta(limpiarVenta(d));
  const error = (k: string) => (intentado ? errores[k] : undefined);
  const totales = totalesVenta(d.lineas, descuentoEnPesos(d));
  const conDescuento = totales.descuento > 0 && totales.total > 0;
  const lleno = d.lineas.length >= MAX_LINEAS;

  async function registrar() {
    setIntentado(true);
    if (Object.keys(errores).length) return setFallo("Revisa los campos marcados.");
    setOcupado(true);
    setFallo("");
    try {
      await pedir(crearVenta(id, d, vende));
      if (d.lineas.some((l) => !l.productoId)) refrescar();
      // La venta ya quedó: si la foto no sube, se agrega desde su pantalla.
      const subida = soporte
        ? await subirSoporte(id, soporte).then(
            () => true,
            () => false,
          )
        : true;
      registrada.current = true;
      router.replace(`/ventas/${id}${subida ? "" : "?foto=no"}`);
    } catch (e) {
      setFallo((e as Error).message);
      setOcupado(false);
    }
  }

  return (
    <Marco
      volver={SUPERVISION.includes(usuario.rol) ? "/admin/ventas" : "/ventas"}
      volverLabel="Volver a ventas"
      titulo="Nueva venta"
      pie={
        <>
          {fallo ? (
            <div className="callout text-danger-text" role="alert">
              {fallo}
            </div>
          ) : null}
          <div className="flex items-baseline justify-between">
            <span className="callout text-ink-secondary">
              {d.sinIva ? "Total" : "Total, IVA incluido"}
              {conDescuento ? ` · ahorra ${cop(totales.descuento)}` : ""}
            </span>
            <span className="title-3">{cop(Math.max(totales.total, 0))}</span>
          </div>
          <Button size="lg" pill disabled={ocupado} onClick={registrar}>
            {ocupado ? "Registrando…" : "Registrar venta"}
          </Button>
        </>
      }
    >
      <SelectorTienda label="Vende" />
      <section className="flex flex-col gap-3">
        <div className="es-caption-label">Productos</div>
        <datalist id="categorias-catalogo">
          {enArbol(datos.categorias).map((c) => (
            <option key={c.id} value={rutaDe(datos.categorias, c.id)} />
          ))}
        </datalist>
        <datalist id="marcas-catalogo">
          {[...new Set(datos.marcas.map((m) => m.nombre))].map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {d.lineas.map((l, i) => (
          <div key={i} role="group" aria-label={`Producto ${i + 1}`} className="es-card flex flex-col gap-3 p-4">
            <TextField
              className="max-w-none"
              label="Producto"
              value={l.descripcion}
              onChange={(e) => linea(i, { descripcion: e.target.value })}
              error={error(`descripcion${i}`)}
            />
            <TextField
              className="max-w-none"
              label="Detalle"
              placeholder="Opcional"
              value={l.detalle}
              onChange={(e) => linea(i, { detalle: e.target.value })}
            />
            <Existencias
              linea={l}
              mapa={mapa}
              vende={vende}
              onTienda={(tiendaId) => linea(i, { tiendaId, imeis: [] })}
              error={intentado ? l.imeis.map((_, j) => errores[`imei${i}-${j}`]).find(Boolean) : undefined}
              onIdentifica={(identifica) => linea(i, { identifica, imeis: identifica ? l.imeis : [] })}
              onSeriales={(todos) => {
                const imeis = todos.slice(0, MAX_IMEIS);
                // Cada equipo es una unidad; en un combo, los equipos son de sus componentes.
                const combo = mapa.get(l.varianteId ?? "")?.tipo === "combo";
                linea(i, combo ? { imeis } : { imeis, cantidad: imeis.length || 1 });
              }}
            />
            {l.productoId ? null : (
              <div className="flex flex-col gap-3 rounded-md bg-surface-sunken p-3">
                <div className="footnote text-ink-secondary">
                  Producto nuevo: al registrar la venta se agrega al catálogo y al inventario con este precio y
                  garantía.
                </div>
                <TextField
                  className="max-w-none"
                  outlined
                  label="Categoría"
                  placeholder="Ej: Accesorios"
                  list="categorias-catalogo"
                  autoComplete="off"
                  value={l.categoria}
                  onChange={(e) => linea(i, { categoria: e.target.value })}
                  error={error(`categoria${i}`)}
                />
                <TextField
                  className="max-w-none"
                  outlined
                  label="Marca"
                  placeholder="Opcional"
                  hint="Si la dejas vacía, queda como Genérica."
                  list="marcas-catalogo"
                  autoComplete="off"
                  value={l.marca}
                  onChange={(e) => linea(i, { marca: e.target.value })}
                />
              </div>
            )}
            <div className="grid grid-cols-[88px_1fr] gap-3">
              <TextField
                className="max-w-none"
                label="Cantidad"
                inputMode="numeric"
                value={l.cantidad ? String(l.cantidad) : ""}
                onChange={(e) => linea(i, { cantidad: Math.min(soloNumero(e.target.value), 999) })}
                error={error(`cantidad${i}`)}
              />
              <TextField
                className="max-w-none"
                label="Precio por unidad"
                placeholder="$ 0"
                inputMode="numeric"
                value={l.precio ? cop(l.precio) : ""}
                onChange={(e) => linea(i, { precio: soloNumero(e.target.value) })}
                error={error(`precio${i}`)}
              />
            </div>
            <TextField
              className="max-w-none"
              label="Garantía en meses"
              placeholder="Opcional, por ejemplo 12"
              inputMode="numeric"
              value={l.garantia ? String(l.garantia) : ""}
              onChange={(e) => linea(i, { garantia: Math.min(soloNumero(e.target.value), 999) })}
              error={error(`garantia${i}`)}
            />
            <div className="flex items-center justify-between">
              <Button
                variant="plain"
                size="sm"
                className="text-danger-text"
                onClick={() => setD((p) => ({ ...p, lineas: p.lineas.filter((_, j) => j !== i) }))}
              >
                Quitar
              </Button>
              <span className="data">{cop(valorLinea(l))}</span>
            </div>
          </div>
        ))}
        {lleno ? (
          <div className="footnote text-ink-secondary">Una venta lleva hasta {MAX_LINEAS} productos.</div>
        ) : (
          <>
            <BuscarVariante
              label="Agregar producto"
              // Se encuentran también los IMEI de las otras tiendas.
              variantes={(variantes ?? []).map((v) => ({ ...v, seriales: v.stock.flatMap((s) => s.seriales) }))}
              mapa={mapa}
              nota={(v) => <DondeHay v={v} mapa={mapa} menos={vende} />}
              onElegir={(v, serial) => agregar(nombreCompleto(v), v, serial)}
              error={error("lineas") ?? (sinCatalogo || undefined)}
              otra={(texto, limpiar) => (
                <button
                  type="button"
                  className="callout min-h-11 cursor-pointer px-4 py-2.5 text-left font-semibold text-accent-text active:bg-surface-hover"
                  onClick={() => {
                    agregar(texto);
                    limpiar();
                  }}
                >
                  Agregar «{texto}» como producto nuevo
                </button>
              )}
            />
          </>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="es-caption-label">Cliente</div>
        <SegmentedControl
          className="self-start"
          label="Tipo de documento"
          options={DOCUMENTOS}
          value={d.cliente.tipoDoc}
          onChange={(v) => documento({ tipoDoc: v as TipoDocumento })}
        />
        <TextField
          className="max-w-none"
          label="Número de documento"
          placeholder={d.electronica ? undefined : "Opcional"}
          autoComplete="off"
          hint={
            d.cliente.tipoDoc === "nit"
              ? "Con el dígito de verificación, por ejemplo 900123456-7."
              : "Con el documento, el cliente queda guardado para la próxima venta."
          }
          value={d.cliente.documento}
          onChange={(e) => documento({ documento: e.target.value })}
          error={error("documento")}
        />
        {conocido ? (
          <div className="callout rounded-md bg-surface-sunken p-3" role="status">
            <b>Cliente registrado.</b> Cargamos sus datos; si algo cambió, corrígelo aquí.
          </div>
        ) : null}
        <TextField
          className="max-w-none"
          label="Nombre o razón social"
          autoComplete="off"
          value={d.cliente.nombre}
          onChange={(e) => cliente({ nombre: e.target.value })}
          error={error("nombre")}
        />
        <button
          type="button"
          role="checkbox"
          aria-checked={d.electronica}
          className={d.electronica ? "casilla casilla--on" : "casilla"}
          onClick={() => cambiar({ electronica: !d.electronica })}
        >
          <Visto />
          <span className="flex flex-col gap-0.5">
            <span className="headline">El cliente requiere factura electrónica</span>
            <span className="callout text-ink-secondary">
              La venta queda pendiente para que administración la emita en el proveedor.
            </span>
          </span>
        </button>
        <TextField
          className="max-w-none"
          label="Correo"
          type="email"
          inputMode="email"
          placeholder={d.electronica ? undefined : "Opcional"}
          value={d.cliente.correo}
          onChange={(e) => cliente({ correo: e.target.value })}
          error={error("correo")}
        />
        <TextField
          className="max-w-none"
          label="Celular"
          inputMode="tel"
          placeholder="Opcional"
          value={d.cliente.cel}
          onChange={(e) => cliente({ cel: e.target.value })}
        />
        <TextField
          className="max-w-none"
          label="Dirección"
          placeholder="Opcional"
          value={d.cliente.dir}
          onChange={(e) => cliente({ dir: e.target.value })}
        />
        {d.cliente.tipoDoc === "nit" ? null : (
          <TextField
            className="max-w-none"
            label="Fecha de nacimiento"
            type="date"
            hint="Opcional"
            value={d.cliente.nacimiento}
            onChange={(e) => cliente({ nacimiento: e.target.value })}
            error={error("nacimiento")}
          />
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="es-caption-label">Descuento</div>
        <div className="flex items-end gap-3">
          <TextField
            className="max-w-none min-w-0 flex-1"
            label="Descuento a toda la venta"
            placeholder="Opcional"
            inputMode="numeric"
            value={!d.descuento ? "" : d.descuentoEn === "pesos" ? cop(d.descuento) : String(d.descuento)}
            onChange={(e) => {
              const n = soloNumero(e.target.value);
              cambiar({ descuento: d.descuentoEn === "pesos" ? n : Math.min(n, 999) });
            }}
          />
          <SegmentedControl
            label="Descuento en"
            options={[
              { value: "pesos", label: "$" },
              { value: "porcentaje", label: "%" },
            ]}
            value={d.descuentoEn}
            // Un valor en pesos no sirve como porcentaje, ni al revés.
            onChange={(v) => {
              if (v !== d.descuentoEn) cambiar({ descuentoEn: v as VentaNueva["descuentoEn"], descuento: 0 });
            }}
          />
        </div>
        {/* Se avisa al escribirlo, sin esperar a registrar. */}
        {errores.descuento ? (
          <div className="callout text-danger-text" role="alert">
            {errores.descuento}
          </div>
        ) : null}
      </section>

      <section className="flex flex-col gap-3">
        <div className="es-caption-label">Pago</div>
        <SegmentedControl
          className="max-w-full self-start overflow-x-auto"
          label="Método de pago"
          options={MEDIOS}
          value={d.medio}
          onChange={(v) => cambiar({ medio: v as MedioPago })}
        />
        <div className="flex flex-col gap-2">
          <SegmentedControl
            className="self-start"
            label="Estado del pago"
            options={PAGOS}
            value={d.pago}
            onChange={(v) => cambiar({ pago: v as EstadoPago })}
          />
          {error("pago") ? <div className="callout text-danger-text">{error("pago")}</div> : null}
        </div>
        <div className="flex flex-col gap-2">
          <div className="callout text-ink-secondary">Comprobante de pago (opcional)</div>
          {soporte ? (
            <div className="flex items-center justify-between gap-3 rounded-md bg-surface-sunken px-3 py-1.5">
              <span className="callout min-w-0 truncate" role="status">
                {soporte.name}
              </span>
              <Button
                variant="plain"
                size="sm"
                className="text-danger-text"
                disabled={ocupado}
                onClick={() => setSoporte(null)}
              >
                Quitar foto
              </Button>
            </div>
          ) : (
            <ElegirSoporte texto="Agregar foto del pago" onElegir={setSoporte} />
          )}
        </div>
        <TextField
          className="max-w-none"
          label="Observaciones"
          placeholder="Opcional"
          value={d.notas}
          onChange={(e) => cambiar({ notas: e.target.value })}
        />
        <button
          type="button"
          role="checkbox"
          aria-checked={d.sinIva}
          className={d.sinIva ? "casilla casilla--on" : "casilla"}
          onClick={() => cambiar({ sinIva: !d.sinIva })}
        >
          <Visto />
          <span className="flex flex-col gap-0.5">
            <span className="headline">No mostrar el IVA</span>
            <span className="callout text-ink-secondary">
              El comprobante lleva solo el total, sin base ni IVA. El precio no cambia.
            </span>
          </span>
        </button>
        {conDescuento || !d.sinIva ? (
          <div className="es-card flex flex-col px-4 py-1" role="group" aria-label="Resumen">
            {conDescuento ? (
              <>
                <div className="fila">
                  <span className="text-ink-secondary">Subtotal</span>
                  <span>{cop(totales.subtotal)}</span>
                </div>
                <div className="fila">
                  <span className="text-ink-secondary">{nombreDescuento(totales)}</span>
                  <span>-{cop(totales.descuento)}</span>
                </div>
              </>
            ) : null}
            {d.sinIva ? null : (
              <>
                <div className="fila">
                  <span className="text-ink-secondary">Base sin IVA</span>
                  <span>{cop(Math.max(totales.base, 0))}</span>
                </div>
                <div className="fila">
                  <span className="text-ink-secondary">IVA {IVA} % incluido</span>
                  <span>{cop(Math.max(totales.iva, 0))}</span>
                </div>
              </>
            )}
          </div>
        ) : null}
      </section>
    </Marco>
  );
}

/** Qué equipo sale, por IMEI o serial, y aviso si el sistema dice que no alcanza; nunca frena la venta. */
function Existencias(props: {
  linea: LineaNueva;
  mapa: Map<string, Variante>;
  /** La tienda que vende; el producto puede salir de otra. */
  vende: string;
  onTienda: (id: string | null) => void;
  error?: string;
  onIdentifica: (v: Identifica) => void;
  onSeriales: (seriales: string[]) => void;
}) {
  const { linea: l, vende } = props;
  const t = useTiendas();
  const sale = l.tiendaId ?? vende;
  const mapa = useMemo(() => new Map([...props.mapa].map(([k, x]) => [k, enTienda(x, sale)])), [props.mapa, sale]);
  const v = l.varianteId ? mapa.get(l.varianteId) : undefined;
  if (v?.tipo === "servicio") return null;
  const tiendas = v
    ? t.activas
        .map((x) => ({ ...x, n: cuantosEn(v, mapa, x.id) }))
        .filter((x) => x.id === vende || x.id === sale || x.n > 0)
        .sort((a, b) => Number(b.id === vende) - Number(a.id === vende))
    : [];
  const hay = v ? disponibles(v, mapa) : null;
  // En un combo, los equipos con IMEI son los de sus componentes.
  const partes = v?.tipo === "combo" ? v.componentes.map((c) => mapa.get(c.varianteId)) : [v];
  const seriales = partes.flatMap((x) => x?.seriales ?? []);
  const lleva = l.identifica || "";
  const sueltos = l.imeis.filter((s) => !seriales.includes(s));
  const elegidos = l.imeis.filter((s) => seriales.includes(s));
  const escribir = (
    <Seriales
      lleva={lleva}
      valor={sueltos}
      onChange={(x) => props.onSeriales([...elegidos, ...x])}
      error={props.error}
    />
  );
  return (
    <>
      {tiendas.length > 1 ? (
        <div className="flex flex-col gap-2">
          <div className="callout">¿De qué tienda sale?</div>
          <Chips
            label="Tienda de donde sale"
            opciones={tiendas.map((x) => ({ value: x.id, label: `${x.nombre} (${x.n})` }))}
            valor={sale}
            onElegir={(id) => id !== sale && props.onTienda(id === vende ? null : id)}
          />
          {sale === vende ? null : (
            <div className="callout text-ink-secondary" role="status">
              Se descuenta de {t.nombre(sale)}, que verá el traslado por enviar. La venta es de {t.nombre(vende)}.
            </div>
          )}
        </div>
      ) : null}
      {v ? null : <LlevaIdentifica valor={lleva} onChange={props.onIdentifica} />}
      {seriales.length ? (
        <div className="flex flex-col gap-2">
          <div className="callout">¿Cuál sale? Toca el {NOMBRE_IDENTIFICA[lleva]}.</div>
          <div className="max-h-44 overflow-y-auto">
            <Chips
              label="Equipo que sale"
              opciones={seriales.map((s) => ({ value: s, label: verSerial(s) }))}
              valor={l.imeis}
              onElegir={(s) => props.onSeriales(l.imeis.includes(s) ? l.imeis.filter((x) => x !== s) : [...l.imeis, s])}
            />
          </div>
          <details open={sueltos.length || props.error ? true : undefined}>
            <summary className="callout cursor-pointer text-accent-text">No está en la lista</summary>
            <div className="mt-3">{escribir}</div>
          </details>
        </div>
      ) : lleva ? (
        escribir
      ) : null}
      {hay != null && hay < l.cantidad ? (
        <div className="callout text-ink-secondary" role="status">
          {hay > 0 ? `El sistema solo tiene ${hay}.` : "El sistema no tiene existencias."} Puedes venderlo; quedará «Por
          revisar» en el inventario.
        </div>
      ) : null}
    </>
  );
}
