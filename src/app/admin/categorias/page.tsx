"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { arrastre, cuenta, igual } from "@/components/admin/Catalogo";
import { Button, Icon, TextField, cx } from "@/components/ui";
import { SEPARADOR, ancestros, conHijas, hijasDe, rutaDe } from "@/lib/categorias";
import { cop, nombreDe } from "@/lib/formato";
import { actualizarCategoria, actualizarProducto, crearCategorias, eliminarCategoria, useStore } from "@/lib/store";
import type { Categoria, Producto } from "@/lib/types";
import { ElegirDestino, FilaExplorador, NombreEnLinea, Tramo, useSoltar } from "./piezas";

/** Lo que se arrastra o se mueve; un producto sale de la categoría `desde`. */
type Cosa = { tipo: "categoria"; id: string } | { tipo: "producto"; id: string; desde: string };
type Aviso = { texto: string; malo?: boolean; deshacer?: () => Promise<unknown> };

const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export default function CategoriasPage() {
  const { listo, categorias, marcas, tasas, productos } = useStore();
  const [abierta, setAbierta] = useState("");
  const [productoId, setProductoId] = useState("");
  const [editando, setEditando] = useState<{ renombra: string } | { nuevaEn: string | null } | null>(null);
  const [arrastrada, setArrastrada] = useState<Cosa | null>(null);
  const [destino, setDestino] = useState<{ cosa: Cosa; copiar: boolean } | null>(null);
  const [borrando, setBorrando] = useState(false);
  const [confirma, setConfirma] = useState("");
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [busca, setBusca] = useState("");
  const columnas = useRef<HTMLDivElement>(null);

  const ruta = ancestros(categorias, abierta);
  const actual = ruta.at(-1) ?? null;
  const producto = productos.find((p) => p.id === productoId && p.categoriaIds.includes(actual?.id ?? "")) ?? null;

  // Al entrar a una categoría se ve la última columna.
  useEffect(() => {
    columnas.current?.scrollTo({ left: columnas.current.scrollWidth, behavior: "smooth" });
  }, [abierta, productoId]);
  useEffect(() => {
    if (!aviso || aviso.malo) return;
    const t = setTimeout(() => setAviso(null), 8000);
    return () => clearTimeout(t);
  }, [aviso]);

  if (!listo) return null;

  const nombre = (p: Producto) => {
    const marca = nombreDe(marcas, p.marcaId);
    return marca && marca !== "Genérica" ? `${marca} ${p.nombre}` : p.nombre;
  };
  const productosDe = (id: string) => productos.filter((p) => p.categoriaIds.includes(id));
  const productosEn = (id: string) => {
    const ids = conHijas(categorias, id);
    return productos.filter((p) => p.categoriaIds.some((x) => ids.has(x))).length;
  };
  const lugar = (id: string | null) => (id ? rutaDe(categorias, id) : "Categorías");

  function abrir(id: string | null, producto = "") {
    setAbierta(id ?? "");
    setProductoId(producto);
    setEditando(null);
    setBusca("");
  }

  /** Corre un cambio y cuenta cómo terminó. */
  async function hacer(tarea: () => Promise<unknown>, bien?: Aviso) {
    setOcupado(true);
    setAviso(null);
    try {
      await tarea();
      setAviso(bien ?? null);
      return true;
    } catch (e) {
      setAviso({ malo: true, texto: e instanceof Error ? e.message : "No se pudo guardar. Vuelve a intentar." });
      return false;
    } finally {
      setOcupado(false);
    }
  }

  const guardarProducto = (p: Producto, categoriaIds: string[]) =>
    actualizarProducto(p.id, {
      nombre: p.nombre,
      marcaId: p.marcaId,
      precio: p.precio,
      activo: p.activo,
      garantia: p.garantia,
      categoriaIds,
    });

  function sePuede(cosa: Cosa | null, a: string | null): boolean {
    if (!cosa || ocupado) return false;
    if (cosa.tipo === "producto") return !!a && !productos.find((p) => p.id === cosa.id)?.categoriaIds.includes(a);
    const c = categorias.find((x) => x.id === cosa.id);
    return !!c && (c.padreId ?? null) !== a && !(a && conHijas(categorias, c.id).has(a));
  }

  async function mover(cosa: Cosa, a: string | null, copiar: boolean) {
    setArrastrada(null);
    if (!sePuede(cosa, a)) return;
    if (cosa.tipo === "categoria") {
      const c = categorias.find((x) => x.id === cosa.id)!;
      const antes = c.padreId ?? null;
      const ok = await hacer(() => actualizarCategoria(c.id, c.nombre, a), {
        texto: `«${c.nombre}» se movió a ${lugar(a)}.`,
        deshacer: () => actualizarCategoria(c.id, c.nombre, antes),
      });
      if (ok) abrir(c.id);
      return;
    }
    const p = productos.find((x) => x.id === cosa.id)!;
    const antes = p.categoriaIds;
    const ids = copiar ? [...antes, a!] : antes.map((x) => (x === cosa.desde ? a! : x));
    await hacer(() => guardarProducto(p, ids), {
      texto: copiar ? `«${nombre(p)}» también está en ${lugar(a)}.` : `«${nombre(p)}» se movió a ${lugar(a)}.`,
      deshacer: () => guardarProducto(p, antes),
    });
  }

  function errorNombre(lista: string[], padreId: string | null, id = ""): string {
    if (lista.some((n) => n.includes(SEPARADOR))) return `El nombre no puede llevar «${SEPARADOR}».`;
    const vecinas = hijasDe(categorias, padreId).filter((c) => c.id !== id);
    const repetida = lista.find((n, i) =>
      [...vecinas.map((c) => c.nombre), ...lista.slice(0, i)].some((x) => igual(x, n)),
    );
    return repetida ? `Ya hay una categoría «${repetida}» en ese lugar; escribe otro nombre.` : "";
  }
  function crear(texto: string, padreId: string | null) {
    setEditando(null);
    const lista = texto
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    const malo = errorNombre(lista, padreId);
    if (malo) return setAviso({ malo: true, texto: malo });
    if (lista.length) void hacer(() => crearCategorias(lista, padreId));
  }
  function renombrar(c: Categoria, texto: string) {
    setEditando(null);
    const malo = errorNombre([texto], c.padreId ?? null, c.id);
    if (malo) return setAviso({ malo: true, texto: malo });
    void hacer(() => actualizarCategoria(c.id, texto, c.padreId ?? null), {
      texto: `«${c.nombre}» ahora se llama «${texto}».`,
      deshacer: () => actualizarCategoria(c.id, c.nombre, c.padreId ?? null),
    });
  }

  /** Lo que se borraría con la categoría abierta: lo que está solo en ella. */
  function alEliminar(c: Categoria): { aviso: string; pierde: boolean } {
    const nada = "No se borra ningún producto, marca ni tasa. No se puede deshacer.";
    const deTasas = tasas.filter((t) => t.categoriaId === c.id).length;
    const adentro = productosDe(c.id);
    const borra = arrastre([cuenta(deTasas, "tasa", "tasas")], nada);
    if (c.padreId) {
      const suben = cuenta(adentro.length, "producto pasa", "productos pasan");
      return {
        aviso: (adentro.length ? `${suben} a «${lugar(c.padreId)}». ` : "") + borra,
        pierde: deTasas > 0,
      };
    }
    const solo = <T extends { categoriaIds: string[] }>(lista: T[]) =>
      lista.filter((x) => x.categoriaIds.length === 1 && x.categoriaIds[0] === c.id).length;
    const [deMarcas, deProductos] = [solo(marcas), solo(productos)];
    return {
      aviso: arrastre(
        [
          cuenta(deMarcas, "marca", "marcas"),
          cuenta(deProductos, "producto", "productos"),
          cuenta(deTasas, "tasa", "tasas"),
        ],
        nada,
      ),
      pierde: deMarcas + deProductos + deTasas > 0,
    };
  }
  function pedirEliminar() {
    if (!actual) return;
    if (hijasDe(categorias, actual.id).length)
      return setAviso({
        malo: true,
        texto: `«${actual.nombre}» tiene categorías adentro. Primero muévelas a otro lugar o elimínalas.`,
      });
    setConfirma("");
    setBorrando(true);
  }

  /** Flechas como en el Finder: arriba y abajo en la columna, izquierda y derecha entre niveles. */
  function teclas(e: KeyboardEvent<HTMLDivElement>) {
    const fila = (e.target as HTMLElement).closest<HTMLElement>("[data-fila]");
    const columna = fila?.closest<HTMLElement>("[data-columna]");
    if (!fila || !columna) return;
    if (e.key === "F2" && actual && !producto) {
      e.preventDefault();
      return setEditando({ renombra: actual.id });
    }
    if (e.key === "Delete" && actual && !producto) return pedirEliminar();
    const filas = [...columna.querySelectorAll<HTMLElement>("[data-fila]")];
    const i = filas.indexOf(fila);
    const meta =
      e.key === "ArrowDown"
        ? filas[i + 1]
        : e.key === "ArrowUp"
          ? filas[i - 1]
          : e.key === "ArrowRight"
            ? columna.nextElementSibling?.querySelector<HTMLElement>("[data-fila]")
            : e.key === "ArrowLeft"
              ? columna.previousElementSibling?.querySelector<HTMLElement>("[aria-current]")
              : null;
    if (!e.key.startsWith("Arrow")) return;
    e.preventDefault();
    meta?.focus();
    meta?.click();
  }

  const fin = () => setArrastrada(null);
  const q = sinTildes(busca.trim());
  const hallados = q
    ? {
        categorias: categorias.filter((c) => sinTildes(c.nombre).includes(q)),
        productos: productos.filter((p) => sinTildes(nombre(p)).includes(q)),
      }
    : null;
  const lista = [null, ...ruta];
  // En el celular, para cambiar el nombre de la abierta se muestra la columna donde está.
  const editaAbierta = !!editando && "renombra" in editando && editando.renombra === actual?.id;
  const eliminacion = actual && borrando ? alEliminar(actual) : null;

  return (
    <main className="flex min-w-0 flex-1 flex-col gap-4 p-4 lg:h-dvh lg:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h1 className="title-1 m-0">Categorías</h1>
          <div className="callout hidden text-ink-secondary lg:block">
            Arrastra para mover. Doble clic para cambiar el nombre.
          </div>
        </div>
        <TextField
          className="w-full sm:w-60"
          placeholder="Buscar categoría o producto"
          leading="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      </header>

      <section className="es-card flex min-h-[420px] flex-1 flex-col overflow-hidden p-0" aria-label="Explorador">
        <div className="flex flex-wrap items-center gap-2 border-b border-hairline bg-surface-sunken px-2 py-1.5">
          <Button
            variant="plain"
            size="sm"
            label="Atrás"
            icon="chevron"
            className="rotate-180"
            disabled={!actual}
            onClick={() => (producto ? setProductoId("") : abrir(actual?.padreId ?? null))}
          />
          <nav className="flex min-w-0 flex-1 items-center overflow-x-auto" aria-label="Ruta">
            {lista.map((c, i) => (
              <span key={c?.id ?? "raiz"} className="flex flex-none items-center">
                {i ? <Icon name="chevron" className="text-ink-tertiary" /> : null}
                <Tramo
                  actual={i === lista.length - 1}
                  acepta={sePuede(arrastrada, c?.id ?? null)}
                  onSoltar={(copiar) => arrastrada && mover(arrastrada, c?.id ?? null, copiar)}
                  onClick={() => abrir(c?.id ?? null)}
                >
                  {c?.nombre ?? "Categorías"}
                </Tramo>
              </span>
            ))}
          </nav>
          {actual && !producto ? (
            <div className="flex w-full flex-none items-center justify-between sm:w-auto">
              <Button variant="plain" size="sm" disabled={ocupado} onClick={() => setEditando({ renombra: actual.id })}>
                Renombrar
              </Button>
              <Button
                variant="plain"
                size="sm"
                disabled={ocupado}
                onClick={() => setDestino({ cosa: { tipo: "categoria", id: actual.id }, copiar: false })}
              >
                Mover a…
              </Button>
              <Button variant="plain" size="sm" disabled={ocupado} onClick={pedirEliminar}>
                <span className="text-danger-text">Eliminar</span>
              </Button>
            </div>
          ) : null}
        </div>

        {hallados ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {!hallados.categorias.length && !hallados.productos.length ? (
              <div className="callout py-8 text-center text-ink-secondary">Nada coincide con la búsqueda.</div>
            ) : null}
            {hallados.categorias.map((c) => (
              <Resultado
                key={c.id}
                icono="folder"
                nombre={c.nombre}
                donde={lugar(c.padreId ?? null)}
                onClick={() => abrir(c.id)}
              />
            ))}
            {hallados.productos.map((p) => (
              <Resultado
                key={p.id}
                icono="box"
                nombre={nombre(p)}
                donde={p.categoriaIds.map(lugar).join(", ")}
                onClick={() => abrir(p.categoriaIds[0], p.id)}
              />
            ))}
          </div>
        ) : (
          <div ref={columnas} className="flex min-h-0 flex-1 overflow-x-auto" onKeyDown={teclas}>
            {lista.map((padre, i) => {
              const id = padre?.id ?? null;
              const carpetas = hijasDe(categorias, id);
              const suyos = id ? productosDe(id) : [];
              const ultima = i === lista.length - 1;
              return (
                <Columna
                  key={id ?? "raiz"}
                  nombre={padre?.nombre ?? "Categorías"}
                  // En el celular se ve un nivel a la vez.
                  className={(editaAbierta ? i === lista.length - 2 : ultima && !producto) ? "flex" : "hidden lg:flex"}
                  acepta={sePuede(arrastrada, id)}
                  onSoltar={(copiar) => arrastrada && mover(arrastrada, id, copiar)}
                  onFondo={() => abrir(id)}
                  onNueva={() => {
                    abrir(id);
                    setEditando({ nuevaEn: id });
                  }}
                  nueva={
                    editando && "nuevaEn" in editando && editando.nuevaEn === id ? (
                      <NombreEnLinea
                        label="Nombre de la categoría nueva"
                        inicial=""
                        ayuda="Enter para guardar. Separa con comas para crear varias."
                        onGuardar={(t) => crear(t, id)}
                        onCancelar={() => setEditando(null)}
                      />
                    ) : null
                  }
                  vacia={!carpetas.length && !suyos.length}
                >
                  {carpetas.map((c) =>
                    editando && "renombra" in editando && editando.renombra === c.id ? (
                      <NombreEnLinea
                        key={c.id}
                        label="Nombre de la categoría"
                        inicial={c.nombre}
                        onGuardar={(t) => renombrar(c, t)}
                        onCancelar={() => setEditando(null)}
                      />
                    ) : (
                      <FilaExplorador
                        key={c.id}
                        icono="folder"
                        nombre={c.nombre}
                        detalle={String(productosEn(c.id))}
                        abre
                        estado={!ruta.includes(c) ? "" : c === actual && !producto ? "activa" : "ruta"}
                        tenue={arrastrada?.id === c.id}
                        acepta={sePuede(arrastrada, c.id)}
                        onSoltar={(copiar) => arrastrada && mover(arrastrada, c.id, copiar)}
                        onArrastrar={() => setArrastrada({ tipo: "categoria", id: c.id })}
                        onFin={fin}
                        onElegir={() => abrir(c.id)}
                        onRenombrar={() => setEditando({ renombra: c.id })}
                      />
                    ),
                  )}
                  {suyos.map((p) => (
                    <FilaExplorador
                      key={p.id}
                      icono="box"
                      nombre={nombre(p)}
                      estado={ultima && p === producto ? "activa" : ""}
                      tenue={arrastrada?.id === p.id || !p.activo}
                      acepta={false}
                      onSoltar={() => {}}
                      onArrastrar={() => setArrastrada({ tipo: "producto", id: p.id, desde: id! })}
                      onFin={fin}
                      onElegir={() => abrir(id, p.id)}
                    />
                  ))}
                </Columna>
              );
            })}
            {producto && actual ? (
              <div className="flex w-full flex-none flex-col gap-4 overflow-y-auto p-4 lg:w-[300px]" data-columna>
                <Icon name="box" size="lg" className="text-ink-tertiary" />
                <div>
                  <h2 className="title-3 m-0">{nombre(producto)}</h2>
                  <div className="data text-ink-secondary">{cop(producto.precio)}</div>
                </div>
                <div className="flex flex-col gap-1">
                  <div className="es-caption-label">Está en</div>
                  {producto.categoriaIds.map((x) => (
                    <div key={x} className="flex min-h-9 items-center justify-between gap-2">
                      <span className="callout min-w-0">{lugar(x)}</span>
                      {producto.categoriaIds.length > 1 ? (
                        <Button
                          variant="plain"
                          size="sm"
                          disabled={ocupado}
                          onClick={() => {
                            const antes = producto.categoriaIds;
                            void hacer(
                              () =>
                                guardarProducto(
                                  producto,
                                  antes.filter((y) => y !== x),
                                ),
                              {
                                texto: `«${nombre(producto)}» ya no está en ${lugar(x)}.`,
                                deshacer: () => guardarProducto(producto, antes),
                              },
                            );
                          }}
                        >
                          Quitar
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
                <div className="flex flex-col gap-2">
                  {[false, true].map((copiar) => (
                    <Button
                      key={String(copiar)}
                      variant="secondary"
                      disabled={ocupado}
                      onClick={() =>
                        setDestino({ cosa: { tipo: "producto", id: producto.id, desde: actual.id }, copiar })
                      }
                    >
                      {copiar ? "Poner también en…" : "Mover a…"}
                    </Button>
                  ))}
                  <Link href="/admin/productos" className="callout py-2 text-center text-accent-text">
                    Editar precio y datos en Productos
                  </Link>
                </div>
              </div>
            ) : null}
          </div>
        )}

        <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 border-t border-hairline bg-surface-sunken px-3 py-1.5">
          {aviso ? (
            <>
              <span
                className={cx("callout min-w-0 flex-1", aviso.malo && "text-danger-text")}
                role={aviso.malo ? "alert" : "status"}
              >
                {aviso.texto}
              </span>
              {aviso.deshacer ? (
                <Button
                  variant="plain"
                  size="sm"
                  disabled={ocupado}
                  onClick={() => hacer(aviso.deshacer!, { texto: "Listo, quedó como antes." })}
                >
                  Deshacer
                </Button>
              ) : null}
            </>
          ) : (
            <span className="footnote text-ink-secondary" role="status">
              {ocupado
                ? "Guardando…"
                : [
                    cuenta(hijasDe(categorias, actual?.id ?? null).length, "categoría", "categorías"),
                    cuenta(actual ? productosEn(actual.id) : productos.length, "producto", "productos"),
                    ...(actual
                      ? [
                          cuenta(marcas.filter((m) => m.categoriaIds.includes(actual.id)).length, "marca", "marcas"),
                          cuenta(tasas.filter((t) => t.categoriaId === actual.id).length, "tasa", "tasas"),
                        ]
                      : []),
                  ].join(" · ")}
            </span>
          )}
        </div>
      </section>

      {destino ? (
        <ElegirDestino
          titulo={destino.copiar ? "Poner también en" : "Mover a"}
          categorias={categorias}
          conPrincipal={destino.cosa.tipo === "categoria"}
          permitido={(id) => sePuede(destino.cosa, id)}
          onElegir={(id) => {
            setDestino(null);
            void mover(destino.cosa, id, destino.copiar);
          }}
          onCerrar={() => setDestino(null)}
        />
      ) : null}
      {actual ? (
        <ConfirmSheet
          open={borrando}
          title={`¿Eliminar ${actual.nombre}?`}
          description={eliminacion?.aviso ?? ""}
          cancelLabel="Conservar categoría"
          confirmLabel="Eliminar categoría"
          onCancel={() => setBorrando(false)}
          onConfirm={() => {
            // Lo que no se puede deshacer pide escribir el nombre.
            if (eliminacion?.pierde && !igual(confirma, actual.nombre)) return setConfirma((x) => x || " ");
            setBorrando(false);
            const padre = actual.padreId ?? null;
            void hacer(() => eliminarCategoria(actual.id), { texto: `«${actual.nombre}» se eliminó.` }).then(
              (ok) => ok && abrir(padre),
            );
          }}
        >
          {eliminacion?.pierde ? (
            <TextField
              className="mt-4 max-w-none"
              label={`Escribe «${actual.nombre}» para confirmar`}
              autoComplete="off"
              value={confirma.trimStart()}
              onChange={(e) => setConfirma(e.target.value)}
              error={confirma === " " ? "Escribe el nombre de la categoría para eliminarla." : undefined}
            />
          ) : null}
        </ConfirmSheet>
      ) : null}
    </main>
  );
}

function Resultado(props: { icono: "folder" | "box"; nombre: string; donde: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md px-2 text-left text-ink hover:bg-surface-hover"
      onClick={props.onClick}
    >
      <Icon
        name={props.icono}
        size="lg"
        className={cx("flex-none", props.icono === "folder" ? "text-accent" : "text-ink-tertiary")}
      />
      <span className="min-w-0 flex-1 truncate">{props.nombre}</span>
      <span className="footnote min-w-0 truncate text-ink-secondary">{props.donde}</span>
    </button>
  );
}

function Columna(props: {
  nombre: string;
  className: string;
  acepta: boolean;
  vacia: boolean;
  nueva: ReactNode;
  children: ReactNode;
  onSoltar: (copiar: boolean) => void;
  onFondo: () => void;
  onNueva: () => void;
}) {
  const { encima, eventos } = useSoltar(props.acepta, props.onSoltar);
  return (
    <div
      data-columna
      role="group"
      aria-label={props.nombre}
      className={cx(
        "w-full flex-none flex-col border-hairline lg:w-[250px] lg:border-r",
        encima && "bg-surface-selected",
        props.className,
      )}
      {...eventos}
    >
      <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5" onClick={props.onFondo}>
        {props.children}
        {props.nueva ? <div onClick={(e) => e.stopPropagation()}>{props.nueva}</div> : null}
        {props.vacia && !props.nueva ? (
          <div className="callout px-3 py-8 text-center text-ink-secondary">
            {props.nombre === "Categorías"
              ? "Aún no hay categorías."
              : "Vacía. Arrastra algo aquí o crea una categoría."}
          </div>
        ) : null}
      </div>
      <button
        type="button"
        className="flex min-h-11 cursor-pointer items-center gap-2 border-t border-hairline px-3.5 text-left text-accent-text hover:bg-surface-hover lg:min-h-9"
        aria-label={`Nueva categoría en ${props.nombre}`}
        onClick={props.onNueva}
      >
        <Icon name="plus" />
        <span className="callout">Nueva categoría</span>
      </button>
    </div>
  );
}
