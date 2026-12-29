"use client";

import { ElegirCategoria, OtrasCategorias } from "@/components/ElegirCategoria";
import { ancestros, rutaDe } from "@/lib/categorias";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Marco, Opcion } from "@/components/contratos/Marco";
import {
  BuscarVariante,
  Cantidad,
  Chips,
  Fallo,
  LlevaIdentifica,
  Seriales,
  soloNumero,
} from "@/components/inventario/piezas";
import { Button, TextField } from "@/components/ui";
import { categoriaEquipoDe } from "@/lib/contratos";
import { cop, nombreDe } from "@/lib/formato";
import {
  MAX_ATRIBUTOS,
  MAX_VARIANTES,
  TIPOS,
  atributosConocidos,
  combinaciones,
  erroresProducto,
  limpiarAtributo,
  limpiarProducto,
  nombreCompleto,
  nombreVariante,
  yaEsta,
} from "@/lib/inventario";
import { INVENTARIO } from "@/lib/roles";
import { refrescar, useRequerirRol, useStore } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useVariantes, useVuelta } from "@/lib/useInventario";
import { crearProductoInventario } from "@/server/inventario";
import type { Identifica, ProductoNuevo, TipoProducto, VarianteNueva } from "@/lib/types";

// Producto nuevo: qué es, en qué versiones viene y cuántos hay de cada una.

type Fila = Pick<VarianteNueva, "cantidad" | "seriales" | "precio" | "costo" | "codigo">;
const FILA: Fila = { cantidad: 0, seriales: [], precio: 0, costo: null, codigo: "" };
const OTRA = "__otra__";

export default function NuevoProductoPage() {
  const usuario = useRequerirRol(INVENTARIO);
  const { vuelta, terminar } = useVuelta();
  // Desde el explorador llega con la carpeta donde se agregó.
  const donde = useSearchParams();
  const [categoria, marca] = [donde.get("categoria") ?? "", donde.get("marca") ?? ""];
  const { listo } = useStore();
  return usuario && listo ? (
    <Formulario key={`${vuelta}-${categoria}-${marca}`} categoriaId={categoria} marcaId={marca} onCreado={terminar} />
  ) : null;
}

function Formulario({
  categoriaId,
  marcaId,
  onCreado,
}: {
  categoriaId: string;
  marcaId: string;
  onCreado: () => void;
}) {
  const router = useRouter();
  const { categorias, marcas } = useStore();
  const { variantes, mapa } = useVariantes("inventario");
  const [tipo, setTipo] = useState<TipoProducto>("producto");
  const [nombre, setNombre] = useState("");
  // Celulares y tablets casi siempre llevan IMEI; se puede apagar.
  const conImei = (id: string) =>
    ["celular", "tablet"].includes(categoriaEquipoDe(ancestros(categorias, id).map((c) => c.nombre)));
  const [categoria, setCategoria] = useState(categorias.some((c) => c.id === categoriaId) ? categoriaId : "");
  const [tambienEn, setTambienEn] = useState<string[]>([]);
  const [otra, setOtra] = useState("");
  const [marca, setMarca] = useState(nombreDe(marcas, marcaId));
  const [precio, setPrecio] = useState(0);
  const [costo, setCosto] = useState(0);
  const [garantia, setGarantia] = useState(0);
  const [minimo, setMinimo] = useState(1);
  // Inventariar es también registrar lo que se maneja aunque hoy no haya.
  const [hay, setHay] = useState(false);
  const [identifica, setIdentifica] = useState<Identifica>(conImei(categoriaId) ? "imei" : "");
  const [elegidos, setElegidos] = useState<Record<string, string[]>>({});
  const [propios, setPropios] = useState<string[]>([]); // tipos de variante escritos aquí
  const [filas, setFilas] = useState<Record<string, Fila>>({});
  const [componentes, setComponentes] = useState<{ varianteId: string; cantidad: number }[]>([]);
  const [intentado, setIntentado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");

  const conocidos = atributosConocidos(variantes ?? []);
  const tipos = [
    ...conocidos,
    ...propios
      .filter(
        (n) =>
          !yaEsta(
            conocidos.map((a) => a.nombre),
            n,
          ),
      )
      .map((nombre) => ({ nombre, valores: [] })),
  ];
  const lista = combinaciones(Object.entries(elegidos).map(([n, valores]) => ({ nombre: n, valores })));
  const fila = (n: string) => filas[n] ?? FILA;
  const cambiar = (n: string, parche: Partial<Fila>) =>
    setFilas((p) => ({ ...p, [n]: { ...(p[n] ?? FILA), ...parche } }));
  const datos: ProductoNuevo = {
    tipo,
    nombre,
    categoria: categoria === OTRA ? otra : rutaDe(categorias, categoria),
    tambienEn,
    marca,
    precio,
    garantia,
    identifica,
    variantes: lista.map((atributos) => {
      const f = fila(nombreVariante(atributos));
      const unidades = hay ? {} : { cantidad: 0, seriales: [] }; // lo escrito antes de cambiar de idea no cuenta
      return { ...f, ...unidades, atributos, minimo, costo: f.costo ?? (costo || null) };
    }),
    componentes,
  };
  const errores = erroresProducto(limpiarProducto(datos));
  const error = (k: string) => (intentado ? errores[k] : undefined);

  async function crear() {
    setIntentado(true);
    if (Object.values(elegidos).filter((l) => l.length).length > MAX_ATRIBUTOS)
      return setFallo(`Usa hasta ${MAX_ATRIBUTOS} tipos de variante en un producto.`);
    if (lista.length > MAX_VARIANTES) return setFallo(`Son demasiadas combinaciones; el máximo es ${MAX_VARIANTES}.`);
    if (Object.keys(errores).length) return setFallo("Revisa los campos marcados.");
    setOcupado(true);
    setFallo("");
    try {
      const { id } = await pedir(crearProductoInventario(datos));
      refrescar();
      onCreado();
      router.replace(`/inventario/${id}`);
    } catch (e) {
      setFallo((e as Error).message);
      setOcupado(false);
    }
  }

  return (
    <Marco
      volver="/inventario"
      titulo="Producto nuevo"
      pie={
        <>
          <Fallo texto={fallo} />
          <Button size="lg" pill disabled={ocupado} onClick={crear}>
            {ocupado ? "Guardando…" : "Guardar producto"}
          </Button>
        </>
      }
    >
      <section className="flex flex-col gap-2" role="radiogroup" aria-label="Tipo">
        {TIPOS.map((t) => (
          <Opcion
            key={t.value}
            on={tipo === t.value}
            titulo={t.label}
            texto={t.texto}
            onClick={() => setTipo(t.value)}
          />
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <div className="es-caption-label">Datos</div>
        <TextField
          className="max-w-none"
          label="Nombre"
          placeholder={
            tipo === "producto" ? "Galaxy A55" : tipo === "combo" ? "Combo A55 con forro" : "Cambio de pantalla"
          }
          hint={tipo === "producto" ? "Sin color ni memoria: eso va en las variantes." : undefined}
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          error={error("nombre")}
        />
        <div className="callout">Categoría</div>
        <ElegirCategoria
          label="Categoría"
          categorias={categorias}
          despues={{ value: OTRA, label: "Otra" }}
          valor={categoria}
          onElegir={(v) => {
            setCategoria(v);
            if (conImei(v)) setIdentifica((x) => x || "imei");
          }}
        />
        {categoria === OTRA ? (
          <TextField
            className="max-w-none"
            label="Nombre de la categoría"
            value={otra}
            onChange={(e) => setOtra(e.target.value)}
          />
        ) : null}
        <Fallo texto={error("categoria") ?? ""} />
        {categoria ? <OtrasCategorias categorias={categorias} valor={tambienEn} onChange={setTambienEn} /> : null}
        <datalist id="marcas-inventario">
          {[...new Set(marcas.map((m) => m.nombre))].map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <TextField
          className="max-w-none"
          label="Marca"
          placeholder="Opcional"
          list="marcas-inventario"
          autoComplete="off"
          value={marca}
          onChange={(e) => setMarca(e.target.value)}
        />
        <TextField
          className="max-w-none"
          label="Precio de venta"
          placeholder="$ 0"
          inputMode="numeric"
          hint={
            tipo === "producto"
              ? "Con IVA incluido. Si aún no lo sabes, déjalo vacío: se pide al vender."
              : "Con IVA incluido."
          }
          value={precio ? cop(precio) : ""}
          onChange={(e) => setPrecio(soloNumero(e.target.value))}
          error={error("precio")}
        />
        <TextField
          className="max-w-none"
          label="Garantía en meses"
          placeholder="Opcional, por ejemplo 12"
          inputMode="numeric"
          value={garantia ? String(garantia) : ""}
          onChange={(e) => setGarantia(soloNumero(e.target.value, 3))}
          error={error("garantia")}
        />
      </section>

      {tipo === "combo" ? (
        <section className="flex flex-col gap-3">
          <div className="es-caption-label">Qué trae el combo</div>
          {componentes.map((c, i) => (
            <div key={c.varianteId} className="es-card flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="headline">
                  {mapa.has(c.varianteId) ? nombreCompleto(mapa.get(c.varianteId)!) : ""}
                </span>
                <Button
                  variant="plain"
                  size="sm"
                  className="text-danger-text"
                  onClick={() => setComponentes((p) => p.filter((_, j) => j !== i))}
                >
                  Quitar
                </Button>
              </div>
              <Cantidad
                label="Cantidad en cada combo"
                valor={c.cantidad}
                onChange={(n) => setComponentes((p) => p.map((x, j) => (j === i ? { ...x, cantidad: n } : x)))}
              />
            </div>
          ))}
          <BuscarVariante
            label="Agregar al combo"
            variantes={(variantes ?? []).filter(
              (v) => v.activa && v.tipo === "producto" && !componentes.some((c) => c.varianteId === v.id),
            )}
            mapa={mapa}
            onElegir={(v) => setComponentes((p) => [...p, { varianteId: v.id, cantidad: 1 }])}
            error={error("componentes")}
          />
        </section>
      ) : null}

      {tipo === "producto" ? (
        <>
          <section className="flex flex-col gap-3">
            <div className="es-caption-label">¿Viene en varias versiones?</div>
            <div className="callout text-ink-secondary">
              Toca las que tengas; se arma una variante por cada combinación. Si solo hay una, sigue sin elegir.
            </div>
            {tipos.map((a) => (
              <Atributo
                key={a.nombre}
                abierto={propios.includes(a.nombre)}
                nombre={a.nombre}
                sugeridos={a.valores}
                valor={elegidos[a.nombre] ?? []}
                onChange={(v) => setElegidos((p) => ({ ...p, [a.nombre]: v }))}
              />
            ))}
            <Agregar
              label="Otro tipo de variante"
              placeholder="Material, talla, región…"
              hint="Al guardar el producto, el tipo y sus valores quedan para los siguientes."
              onAgregar={(x) => {
                const nombre =
                  yaEsta(
                    tipos.map((a) => a.nombre),
                    x,
                  ) ?? x;
                setPropios((p) => (p.includes(nombre) ? p : [...p, nombre]));
              }}
            />
          </section>

          <section className="flex flex-col gap-3">
            <div className="es-caption-label">¿Hay unidades hoy?</div>
            <div className="flex flex-col gap-2" role="radiogroup" aria-label="Unidades">
              <Opcion
                on={!hay}
                titulo="Solo registrarlo"
                texto="Queda en el inventario con sus variantes en cero. Las unidades se suman cuando lleguen."
                onClick={() => setHay(false)}
              />
              <Opcion
                on={hay}
                titulo="Ya hay unidades"
                texto="Escribe ahora cuántas hay de cada variante, o sus IMEI."
                onClick={() => setHay(true)}
              />
            </div>
            <LlevaIdentifica valor={identifica} onChange={setIdentifica} />
            <div className="grid grid-cols-2 gap-3">
              <TextField
                className="max-w-none"
                label="Costo por unidad"
                placeholder="Opcional"
                inputMode="numeric"
                hint="Solo lo ve administración."
                value={costo ? cop(costo) : ""}
                onChange={(e) => setCosto(soloNumero(e.target.value))}
              />
              <TextField
                className="max-w-none"
                label="Avisar cuando queden"
                placeholder="No avisar"
                inputMode="numeric"
                value={minimo ? String(minimo) : ""}
                onChange={(e) => setMinimo(soloNumero(e.target.value, 4))}
              />
            </div>
            {lista.length > 1 ? (
              <div className="callout text-ink-secondary" role="status">
                Se crean {lista.length} variantes{hay ? "." : " sin unidades."}
              </div>
            ) : null}
            {lista.slice(0, MAX_VARIANTES).map((atributos, i) => {
              const n = nombreVariante(atributos);
              const f = fila(n);
              return (
                <div key={n} role="group" aria-label={n || "Existencias"} className="es-card flex flex-col gap-3 p-4">
                  {n ? <div className="headline">{n}</div> : null}
                  {!hay ? null : identifica ? (
                    <Seriales
                      lleva={identifica}
                      valor={f.seriales}
                      onChange={(seriales) => cambiar(n, { seriales })}
                      error={error(`seriales${i}`)}
                    />
                  ) : (
                    <Cantidad label="Cantidad" valor={f.cantidad} onChange={(cantidad) => cambiar(n, { cantidad })} />
                  )}
                  <details open={!!error(`codigo${i}`) || undefined}>
                    <summary className="callout cursor-pointer text-accent-text">
                      {n ? "Código, precio y costo propios" : "Código de barras"}
                    </summary>
                    <div className="mt-3 flex flex-col gap-3">
                      <TextField
                        className="max-w-none"
                        label="Código de barras"
                        placeholder="Opcional"
                        autoComplete="off"
                        value={f.codigo}
                        onChange={(e) => cambiar(n, { codigo: e.target.value })}
                        error={error(`codigo${i}`)}
                      />
                      {n ? (
                        <div className="grid grid-cols-2 gap-3">
                          <TextField
                            className="max-w-none"
                            label="Precio propio"
                            placeholder={precio ? cop(precio) : "El mismo"}
                            inputMode="numeric"
                            value={f.precio ? cop(f.precio) : ""}
                            onChange={(e) => cambiar(n, { precio: soloNumero(e.target.value) })}
                          />
                          <TextField
                            className="max-w-none"
                            label="Costo propio"
                            placeholder={costo ? cop(costo) : "El mismo"}
                            inputMode="numeric"
                            value={f.costo ? cop(f.costo) : ""}
                            onChange={(e) => cambiar(n, { costo: soloNumero(e.target.value) || null })}
                          />
                        </div>
                      ) : null}
                    </div>
                  </details>
                </div>
              );
            })}
          </section>
        </>
      ) : null}
    </Marco>
  );
}

function Atributo(props: {
  nombre: string;
  sugeridos: string[];
  /** Recién creado: se abre para escribir sus valores. */
  abierto: boolean;
  valor: string[];
  onChange: (v: string[]) => void;
}) {
  const opciones = [...new Set([...props.sugeridos, ...props.valor])];
  return (
    <details className="es-card p-4" open={props.valor.length || props.abierto ? true : undefined}>
      <summary className="headline cursor-pointer">
        {props.nombre}
        {props.valor.length ? <span className="callout text-ink-secondary"> · {props.valor.join(", ")}</span> : null}
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        {opciones.length ? (
          <Chips
            label={props.nombre}
            opciones={opciones.map((o) => ({ value: o, label: o }))}
            valor={props.valor}
            onElegir={(v) =>
              props.onChange(props.valor.includes(v) ? props.valor.filter((x) => x !== v) : [...props.valor, v])
            }
          />
        ) : null}
        <Agregar
          label={`Otro valor de ${props.nombre.toLowerCase()}`}
          onAgregar={(x) => {
            // «negro» es el «Negro» que ya está: así se reusa y se filtra junto.
            const v = yaEsta(opciones, x) ?? x;
            if (!props.valor.includes(v)) props.onChange([...props.valor, v]);
          }}
        />
      </div>
    </details>
  );
}

/** Campo con su botón; también agrega al salir de él, para no perder lo escrito. */
function Agregar(props: { label: string; placeholder?: string; hint?: string; onAgregar: (texto: string) => void }) {
  const [texto, setTexto] = useState("");
  function agregar() {
    const v = limpiarAtributo(texto);
    if (v) props.onAgregar(v);
    setTexto("");
  }
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        agregar();
      }}
      onBlur={agregar}
    >
      <div className="flex items-end gap-2">
        <TextField
          className="max-w-none min-w-0 flex-1"
          label={props.label}
          placeholder={props.placeholder}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <Button type="submit" variant="tinted">
          Agregar
        </Button>
      </div>
      {props.hint ? <div className="footnote text-ink-secondary">{props.hint}</div> : null}
    </form>
  );
}
