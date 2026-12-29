"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { AdminBarraMovil } from "@/components/AdminBarraMovil";
import { AdminSidebar } from "@/components/AdminSidebar";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { arrastre, cuenta, igual } from "@/components/admin/Catalogo";
import { Costos } from "@/components/inventario/Costos";
import { FiltroVariantes, type Atributos } from "@/components/inventario/FiltroVariantes";
import { PanelProducto } from "@/components/inventario/PanelProducto";
import {
  Columna,
  ElegirDestino,
  FilaExplorador,
  Menu,
  NombreEnLinea,
  Tramo,
  type OpcionMenu,
} from "@/components/inventario/explorador";
import { Chips, Fallo, Stock, unidades } from "@/components/inventario/piezas";
import { Button, Icon, TextField, cx } from "@/components/ui";
import { SEPARADOR, ancestros, conHijas, hijasDe, rutaDe } from "@/lib/categorias";
import { nombreDe } from "@/lib/formato";
import { buscarVariantes, cumpleAtributos, estadoStock, valoresDe, type EstadoStock } from "@/lib/inventario";
import { INVENTARIO, SUPERVISION } from "@/lib/roles";
import {
  actualizarCategoria,
  actualizarMarca,
  actualizarProducto,
  agregarMarcas,
  crearCategorias,
  descontinuarProducto,
  eliminarCategoria,
  eliminarMarca,
  eliminarProducto,
  moverMarca,
  refrescar,
  useRequerirRol,
  useStore,
} from "@/lib/store";
import type { Categoria, Marca, Producto, Usuario, Variante } from "@/lib/types";
import { useVariantes } from "@/lib/useInventario";
import { useTiendas } from "@/lib/useTiendas";
import { AvisoTraslados, SelectorTienda } from "@/components/Tiendas";

// Todo el inventario en un explorador: las categorías son carpetas y adentro van otras categorías, marcas
// y productos. Una marca, dentro de una categoría, se abre como carpeta con sus productos de ahí.

/** Una columna: la raíz (`cat` null), una categoría o una marca dentro de una categoría. */
type Lugar = { cat: string | null; marca?: string };
/** Lo que se arrastra o se mueve; las marcas y los productos salen de la categoría `desde`. */
type Cosa = { tipo: "categoria"; id: string } | { tipo: "marca" | "producto"; id: string; desde: string };
type Aviso = { texto: string; malo?: boolean; deshacer?: () => Promise<unknown> };
type Edicion = { renombra: string } | { nuevaEn: string; que: "categoria" | "marca" };
type Filtro = "todo" | "categorias" | "marcas" | "productos" | "descontinuados" | Exclude<EstadoStock, "normal">;

const GENERICA = "Genérica";
const clave = (l: Lugar) => `${l.cat ?? "raiz"}/${l.marca ?? ""}`;
const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const partir = (texto: string) =>
  texto
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export default function InventarioPage() {
  const usuario = useRequerirRol(INVENTARIO);
  if (!usuario) return null;
  const supervisa = SUPERVISION.includes(usuario.rol);
  return (
    <div className="min-h-dvh lg:flex">
      {supervisa ? <AdminSidebar usuario={usuario} className="hidden lg:flex" /> : null}
      {supervisa ? <AdminBarraMovil usuario={usuario} /> : null}
      <Explorador usuario={usuario} conMenu={supervisa} />
    </div>
  );
}

function Explorador({ usuario, conMenu }: { usuario: Usuario; conMenu: boolean }) {
  const admin = usuario.rol === "admin"; // solo administración reorganiza
  const router = useRouter();
  const { categorias, marcas, tasas, productos } = useStore();
  const tienda = useTiendas();
  const { variantes, mapa, error, recargar } = useVariantes("inventario", tienda.vista);
  const [abierta, setAbierta] = useState("");
  const [marcaId, setMarcaId] = useState("");
  const [productoId, setProductoId] = useState("");
  const [editando, setEditando] = useState<Edicion | null>(null);
  const [arrastrada, setArrastrada] = useState<Cosa | null>(null);
  const [destino, setDestino] = useState<{ cosa: Cosa; copiar: boolean } | null>(null);
  const [borrando, setBorrando] = useState<Cosa | null>(null);
  const [confirma, setConfirma] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; opciones: OpcionMenu[] } | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todo");
  const [verVariantes, setVerVariantes] = useState(false);
  const [atributos, setAtributos] = useState<Atributos>({});
  const [conUnidades, setConUnidades] = useState(false);
  const columnas = useRef<HTMLDivElement>(null);

  const ruta = ancestros(categorias, abierta);
  const actual = ruta.at(-1) ?? null;
  const marca = (actual && marcas.find((m) => m.id === marcaId)) || null;
  const producto = productos.find((p) => p.id === productoId && p.categoriaIds.includes(actual?.id ?? "")) ?? null;

  // Otra persona pudo cambiar el catálogo desde la última visita.
  useEffect(() => void refrescar(), []);
  // Al abrir una carpeta se ve la última columna.
  useEffect(() => {
    columnas.current?.scrollTo({ left: columnas.current.scrollWidth, behavior: "smooth" });
  }, [abierta, marcaId, productoId]);
  useEffect(() => {
    if (!aviso || aviso.malo) return;
    const t = setTimeout(() => setAviso(null), 8000);
    return () => clearTimeout(t);
  }, [aviso]);

  /* ---------- Qué hay en cada parte ---------- */

  const nombre = (p: Producto) => {
    const m = nombreDe(marcas, p.marcaId);
    return m && m !== GENERICA ? `${m} ${p.nombre}` : p.nombre;
  };
  const productosDe = (cat: string, deMarca?: string) =>
    productos.filter((p) => p.categoriaIds.includes(cat) && (!deMarca || p.marcaId === deMarca));
  const productosEn = (id: string) => {
    const ids = conHijas(categorias, id);
    return productos.filter((p) => p.categoriaIds.some((x) => ids.has(x))).length;
  };
  /** Las marcas puestas en la categoría y las de sus productos. Lo genérico va suelto, sin carpeta. */
  const marcasDe = (cat: string) => {
    const usadas = new Set(productosDe(cat).map((p) => p.marcaId));
    return marcas.filter((m) => m.nombre !== GENERICA && (m.categoriaIds.includes(cat) || usadas.has(m.id)));
  };
  const sueltos = (cat: string) => productosDe(cat).filter((p) => nombreDe(marcas, p.marcaId) === GENERICA);
  const lugar = (id: string | null) => (id ? rutaDe(categorias, id) : "Inventario");
  const variantesDe = (id: string) => (variantes ?? []).filter((v) => v.productoId === id);

  /* ---------- Moverse y guardar ---------- */

  function abrir(l: Lugar, prod = "") {
    setAbierta(l.cat ?? "");
    setMarcaId(l.marca ?? "");
    setProductoId(prod);
    setEditando(null);
    setBusca("");
    setFiltro("todo");
    setAtributos({});
    setConUnidades(false);
  }
  /** Muestra un producto en la columna donde está. */
  function mostrar(p: Producto, cat = p.categoriaIds[0]) {
    abrir({ cat, marca: nombreDe(marcas, p.marcaId) === GENERICA ? undefined : p.marcaId }, p.id);
  }
  function atras() {
    if (producto) return setProductoId("");
    if (marca) return setMarcaId("");
    abrir({ cat: actual?.padreId ?? null });
  }

  /** Corre un cambio y cuenta cómo terminó. */
  async function hacer(tarea: () => Promise<unknown>, bien?: Aviso) {
    setOcupado(true);
    setAviso(null);
    try {
      await tarea();
      setAviso(bien ?? null);
      recargar().catch(() => {}); // las existencias llevan el nombre y la categoría del producto
      return true;
    } catch (e) {
      setAviso({ malo: true, texto: e instanceof Error ? e.message : "No se pudo guardar. Vuelve a intentar." });
      return false;
    } finally {
      setOcupado(false);
    }
  }
  const guardarProducto = (p: Producto, cambios: Partial<Producto>) =>
    actualizarProducto(p.id, {
      nombre: p.nombre,
      marcaId: p.marcaId,
      precio: p.precio,
      activo: p.activo,
      garantia: p.garantia,
      categoriaIds: p.categoriaIds,
      ...cambios,
    });

  const descontinuar = (p: Producto) =>
    void hacer(() => descontinuarProducto(p.id, !p.descontinuado), {
      texto: p.descontinuado
        ? `«${nombre(p)}» se vuelve a manejar.`
        : `«${nombre(p)}» quedó descontinuado${p.tipo === "producto" ? "; lo que queda se puede vender" : ""}.`,
      deshacer: () => descontinuarProducto(p.id, p.descontinuado),
    });

  /* ---------- Mover ---------- */

  function sePuede(cosa: Cosa | null, a: Lugar): boolean {
    if (!cosa || ocupado || !admin) return false;
    if (cosa.tipo === "categoria") {
      const c = categorias.find((x) => x.id === cosa.id);
      return !!c && !a.marca && (c.padreId ?? null) !== a.cat && !(a.cat && conHijas(categorias, c.id).has(a.cat));
    }
    if (!a.cat) return false;
    if (cosa.tipo === "marca") return !a.marca && a.cat !== cosa.desde;
    const p = productos.find((x) => x.id === cosa.id);
    return !!p && !(p.categoriaIds.includes(a.cat) && (!a.marca || a.marca === p.marcaId));
  }

  async function mover(cosa: Cosa, a: Lugar, copiar: boolean) {
    setArrastrada(null);
    if (!sePuede(cosa, a)) return;
    if (cosa.tipo === "categoria") {
      const c = categorias.find((x) => x.id === cosa.id)!;
      const antes = c.padreId ?? null;
      const ok = await hacer(() => actualizarCategoria(c.id, c.nombre, a.cat), {
        texto: `«${c.nombre}» se movió a ${lugar(a.cat)}.`,
        deshacer: () => actualizarCategoria(c.id, c.nombre, antes),
      });
      if (ok) abrir({ cat: c.id });
      return;
    }
    const cat = a.cat!;
    if (cosa.tipo === "marca") {
      const m = marcas.find((x) => x.id === cosa.id)!;
      const ids = m.categoriaIds;
      if (copiar)
        return void hacer(() => agregarMarcas([m.nombre], cat), {
          texto: `«${m.nombre}» también está en ${lugar(cat)}.`,
          deshacer: ids.includes(cat) ? undefined : () => actualizarMarca(m.id, m.nombre, ids),
        });
      // Si allá ya había algo de la marca, quedan mezclados y no hay cómo separarlos.
      const mezcla = ids.includes(cat) || productosDe(cat, m.id).length > 0;
      const ok = await hacer(() => moverMarca(m.id, cosa.desde, cat), {
        texto: `«${m.nombre}» se movió a ${lugar(cat)}.`,
        deshacer: mezcla ? undefined : () => moverMarca(m.id, cat, cosa.desde),
      });
      if (ok) abrir({ cat, marca: m.id });
      return;
    }
    const p = productos.find((x) => x.id === cosa.id)!;
    const { categoriaIds, marcaId: antesMarca } = p;
    const ids = [...new Set(copiar ? [...categoriaIds, cat] : categoriaIds.map((x) => (x === cosa.desde ? cat : x)))];
    const donde = a.marca ? `${lugar(cat)} ${SEPARADOR} ${nombreDe(marcas, a.marca)}` : lugar(cat);
    await hacer(() => guardarProducto(p, { categoriaIds: ids, marcaId: a.marca ?? p.marcaId }), {
      texto: copiar ? `«${nombre(p)}» también está en ${donde}.` : `«${nombre(p)}» se movió a ${donde}.`,
      deshacer: () => guardarProducto(p, { categoriaIds, marcaId: antesMarca }),
    });
  }

  /** Saca una marca o un producto de una categoría sin borrarlo. */
  function quitar(cosa: { tipo: "marca" | "producto"; id: string }, cat: string) {
    if (cosa.tipo === "producto") {
      const p = productos.find((x) => x.id === cosa.id)!;
      const antes = p.categoriaIds;
      return hacer(() => guardarProducto(p, { categoriaIds: antes.filter((x) => x !== cat) }), {
        texto: `«${nombre(p)}» ya no está en ${lugar(cat)}.`,
        deshacer: () => guardarProducto(p, { categoriaIds: antes }),
      });
    }
    const m = marcas.find((x) => x.id === cosa.id)!;
    const antes = m.categoriaIds;
    return hacer(
      () =>
        actualizarMarca(
          m.id,
          m.nombre,
          antes.filter((x) => x !== cat),
        ),
      {
        texto: `«${m.nombre}» ya no está en ${lugar(cat)}.`,
        deshacer: () => actualizarMarca(m.id, m.nombre, antes),
      },
    );
  }

  /* ---------- Crear, cambiar el nombre y eliminar ---------- */

  function errorCategoria(lista: string[], padreId: string | null, id = ""): string {
    if (lista.some((n) => n.includes(SEPARADOR))) return `El nombre no puede llevar «${SEPARADOR}».`;
    const vecinas = hijasDe(categorias, padreId).filter((c) => c.id !== id);
    const repetida = lista.find((n, i) =>
      [...vecinas.map((c) => c.nombre), ...lista.slice(0, i)].some((x) => igual(x, n)),
    );
    return repetida ? `Ya hay una categoría «${repetida}» en ese lugar; escribe otro nombre.` : "";
  }
  function crear(texto: string, que: "categoria" | "marca", cat: string | null) {
    setEditando(null);
    const lista = partir(texto);
    if (!lista.length) return;
    if (que === "marca") return void hacer(() => agregarMarcas(lista, cat!));
    const malo = errorCategoria(lista, cat);
    if (malo) return setAviso({ malo: true, texto: malo });
    void hacer(() => crearCategorias(lista, cat));
  }
  function renombrar(cosa: Categoria | Marca, texto: string) {
    setEditando(null);
    const guardar = (n: string) =>
      "categoriaIds" in cosa
        ? actualizarMarca(cosa.id, n, cosa.categoriaIds)
        : actualizarCategoria(cosa.id, n, cosa.padreId ?? null);
    const malo = "categoriaIds" in cosa ? "" : errorCategoria([texto], cosa.padreId ?? null, cosa.id);
    if (malo) return setAviso({ malo: true, texto: malo });
    void hacer(() => guardar(texto), {
      texto: `«${cosa.nombre}» ahora se llama «${texto}».`,
      deshacer: () => guardar(cosa.nombre),
    });
  }

  /** Lo que se perdería al eliminar, para la confirmación. */
  function alEliminar(cosa: Cosa) {
    const nada = "No se borra ningún producto, marca ni tasa. No se puede deshacer.";
    if (cosa.tipo === "producto") {
      const p = productos.find((x) => x.id === cosa.id);
      if (!p) return null;
      return {
        nombre: nombre(p),
        que: "producto",
        pierde: false,
        aviso:
          "Se quita del inventario y de todas sus categorías. No se puede deshacer. Si ya no lo vas a manejar, mejor usa «Descontinuar»: conserva su historia.",
        eliminar: () => eliminarProducto(p.id),
        despues: () => setProductoId(""),
      };
    }
    if (cosa.tipo === "marca") {
      const m = marcas.find((x) => x.id === cosa.id);
      if (!m) return null;
      const deProductos = productos.filter((p) => p.marcaId === m.id).length;
      const deTasas = tasas.filter((t) => t.marcaId === m.id).length;
      return {
        nombre: m.nombre,
        que: "marca",
        pierde: deProductos + deTasas > 0,
        aviso: arrastre(
          [cuenta(deProductos, "producto", "productos"), cuenta(deTasas, "tasa", "tasas")],
          "Se quita de todas las categorías. No tiene productos ni tasas. No se puede deshacer.",
        ),
        eliminar: () => eliminarMarca(m.id),
        despues: () => setMarcaId(""),
      };
    }
    const c = categorias.find((x) => x.id === cosa.id);
    if (!c) return null;
    const base = {
      nombre: c.nombre,
      que: "categoría",
      eliminar: () => eliminarCategoria(c.id),
      despues: () => abrir({ cat: c.padreId ?? null }),
    };
    const deTasas = tasas.filter((t) => t.categoriaId === c.id).length;
    if (c.padreId) {
      const suben = productosDe(c.id).length;
      return {
        ...base,
        pierde: deTasas > 0,
        aviso:
          (suben ? `${cuenta(suben, "producto pasa", "productos pasan")} a «${lugar(c.padreId)}». ` : "") +
          arrastre([cuenta(deTasas, "tasa", "tasas")], nada),
      };
    }
    // De una principal se pierde lo que está solo en ella.
    const solo = (lista: { categoriaIds: string[] }[]) =>
      lista.filter((x) => x.categoriaIds.length === 1 && x.categoriaIds[0] === c.id).length;
    const [deMarcas, deProductos] = [solo(marcas), solo(productos)];
    return {
      ...base,
      pierde: deMarcas + deProductos + deTasas > 0,
      aviso: arrastre(
        [
          cuenta(deMarcas, "marca", "marcas"),
          cuenta(deProductos, "producto", "productos"),
          cuenta(deTasas, "tasa", "tasas"),
        ],
        nada,
      ),
    };
  }
  function pedirEliminar(cosa: Cosa) {
    const c = cosa.tipo === "categoria" && categorias.find((x) => x.id === cosa.id);
    if (c && hijasDe(categorias, c.id).length)
      return setAviso({
        malo: true,
        texto: `«${c.nombre}» tiene categorías adentro. Primero muévelas a otro lugar o elimínalas.`,
      });
    setConfirma("");
    setBorrando(cosa);
  }

  /* ---------- Menú de clic derecho ---------- */

  function paraAgregar(l: Lugar): OpcionMenu[] {
    const nueva = (que: "categoria" | "marca") => () => {
      abrir(l);
      setEditando({ nuevaEn: clave(l), que });
    };
    const alProducto = `/inventario/nuevo?categoria=${l.cat}${l.marca ? `&marca=${l.marca}` : ""}`;
    return [
      ...(l.cat ? [{ texto: "Agregar producto", icono: "box" as const, onClick: () => router.push(alProducto) }] : []),
      ...(l.cat && !l.marca && admin
        ? [{ texto: "Agregar marca", icono: "tag" as const, onClick: nueva("marca") }]
        : []),
      ...(!l.marca && admin
        ? [{ texto: "Nueva categoría", icono: "folder" as const, onClick: nueva("categoria") }]
        : []),
    ];
  }
  function paraCosa(cosa: Cosa): OpcionMenu[] {
    const p = cosa.tipo === "producto" && productos.find((x) => x.id === cosa.id);
    const m = cosa.tipo === "marca" && marcas.find((x) => x.id === cosa.id);
    const primero: OpcionMenu[] = p
      ? [{ texto: "Existencias y variantes", icono: "box", onClick: () => router.push(`/inventario/${p.id}`) }]
      : paraAgregar(cosa.tipo === "categoria" ? { cat: cosa.id } : { cat: cosa.desde!, marca: cosa.id });
    if (!admin) return primero;
    const varias = (p || m || { categoriaIds: [] }).categoriaIds.length > 1;
    return [
      ...primero,
      "-",
      ...(p
        ? []
        : [
            {
              texto: "Cambiar nombre",
              onClick: () => {
                // Su fila tiene que estar a la vista para escribir ahí.
                if (cosa.tipo === "marca") abrir({ cat: cosa.desde });
                else abrir({ cat: categorias.find((x) => x.id === cosa.id)?.padreId ?? null });
                setEditando({ renombra: cosa.id });
              },
            },
          ]),
      { texto: "Mover a…", onClick: () => setDestino({ cosa, copiar: false }) },
      ...(cosa.tipo === "categoria"
        ? []
        : [
            { texto: "Poner también en…", onClick: () => setDestino({ cosa, copiar: true }) },
            ...(varias
              ? [
                  {
                    texto: "Quitar de esta categoría",
                    onClick: () => void quitar({ tipo: cosa.tipo, id: cosa.id }, cosa.desde),
                  },
                ]
              : []),
          ]),
      "-",
      ...(p
        ? [
            {
              texto: p.descontinuado ? "Volver a manejarlo" : "Descontinuar",
              onClick: () => descontinuar(p),
            },
          ]
        : []),
      { texto: "Eliminar", peligro: true, onClick: () => pedirEliminar(cosa) },
    ];
  }
  const alMenu = (opciones: () => OpcionMenu[]) => (x: number, y: number) => {
    const lista = opciones();
    if (lista.length) setMenu({ x, y, opciones: lista });
  };
  /** Lo que está abierto ahora, para el botón «Acciones» y el teclado. */
  const elegida: Cosa | null = !actual
    ? null
    : producto
      ? { tipo: "producto", id: producto.id, desde: actual.id }
      : marca
        ? { tipo: "marca", id: marca.id, desde: actual.id }
        : { tipo: "categoria", id: actual.id };

  /** Flechas como en el Finder: arriba y abajo en la columna, izquierda y derecha entre niveles. */
  function teclas(e: KeyboardEvent<HTMLDivElement>) {
    const fila = (e.target as HTMLElement).closest<HTMLElement>("[data-fila]");
    const columna = fila?.closest<HTMLElement>("[data-columna]");
    if (!fila || !columna) return;
    if (admin && elegida && e.key === "F2" && elegida.tipo !== "producto") {
      e.preventDefault();
      return setEditando({ renombra: elegida.id });
    }
    if (admin && elegida && e.key === "Delete") return pedirEliminar(elegida);
    if (!e.key.startsWith("Arrow")) return;
    const filas = [...columna.querySelectorAll<HTMLElement>("[data-fila]")];
    const i = filas.indexOf(fila);
    const metas: Record<string, () => HTMLElement | null | undefined> = {
      ArrowDown: () => filas[i + 1],
      ArrowUp: () => filas[i - 1],
      ArrowRight: () => columna.nextElementSibling?.querySelector<HTMLElement>("[data-fila]"),
      ArrowLeft: () => columna.previousElementSibling?.querySelector<HTMLElement>("[aria-current]"),
    };
    const meta = metas[e.key]?.();
    e.preventDefault();
    meta?.focus();
    meta?.click();
  }

  /* ---------- Filas ---------- */

  const arrastreDe = (cosa: Cosa) => ({
    arrastrable: admin,
    tenue: arrastrada?.id === cosa.id,
    onArrastrar: () => setArrastrada(cosa),
    onFin: () => setArrastrada(null),
    onMenu: alMenu(() => paraCosa(cosa)),
  });
  const recibe = (a: Lugar) => ({
    acepta: sePuede(arrastrada, a),
    onSoltar: (copiar: boolean) => void (arrastrada && mover(arrastrada, a, copiar)),
  });
  const alRenombrar = (id: string) => (admin ? () => setEditando({ renombra: id }) : undefined);

  function filaCategoria(c: Categoria, detalle?: string) {
    if (!detalle && editando && "renombra" in editando && editando.renombra === c.id)
      return (
        <NombreEnLinea
          key={c.id}
          label="Nombre de la categoría"
          icono="folder"
          inicial={c.nombre}
          onGuardar={(t) => renombrar(c, t)}
          onCancelar={() => setEditando(null)}
        />
      );
    return (
      <FilaExplorador
        key={c.id}
        icono="folder"
        nombre={c.nombre}
        detalle={detalle ?? productosEn(c.id)}
        abre
        estado={detalle || !ruta.includes(c) ? "" : c === actual && !marca && !producto ? "activa" : "ruta"}
        {...arrastreDe({ tipo: "categoria", id: c.id })}
        {...recibe({ cat: c.id })}
        onElegir={() => abrir({ cat: c.id })}
        onRenombrar={detalle ? undefined : alRenombrar(c.id)}
      />
    );
  }
  function filaMarca(m: Marca, cat: string, detalle?: string) {
    if (!detalle && editando && "renombra" in editando && editando.renombra === m.id && cat === actual?.id)
      return (
        <NombreEnLinea
          key={m.id}
          label="Nombre de la marca"
          icono="tag"
          inicial={m.nombre}
          onGuardar={(t) => renombrar(m, t)}
          onCancelar={() => setEditando(null)}
        />
      );
    return (
      <FilaExplorador
        key={m.id}
        icono="tag"
        nombre={m.nombre}
        detalle={detalle ?? productosDe(cat, m.id).length}
        abre
        estado={detalle || m !== marca || cat !== actual?.id ? "" : producto ? "ruta" : "activa"}
        {...arrastreDe({ tipo: "marca", id: m.id, desde: cat })}
        {...recibe({ cat, marca: m.id })}
        onElegir={() => abrir({ cat, marca: m.id })}
        onRenombrar={detalle ? undefined : alRenombrar(m.id)}
      />
    );
  }
  function filaProducto(p: Producto, cat: string, detalle?: string, suyas = variantesDe(p.id)) {
    const cuantos = suyas.reduce((n, v) => n + v.existencias, 0);
    const mal = suyas.some((v) => v.tipo === "producto" && estadoStock(v) === "revisar");
    const propios = arrastreDe({ tipo: "producto", id: p.id, desde: cat });
    return (
      <FilaExplorador
        key={p.id}
        icono="box"
        nombre={detalle || !marca ? nombre(p) : p.nombre}
        detalle={
          <>
            {detalle ? <span className="mr-3 hidden sm:inline">{detalle}</span> : null}
            {p.tipo === "producto" ? (
              <span className={cx(mal && p !== producto && "text-danger-text")}>
                {p.descontinuado ? "Descontinuado · " : ""}
                {mal ? "Por revisar" : suyas.length ? `${cuantos} und.` : ""}
              </span>
            ) : p.tipo === "combo" ? (
              "Combo"
            ) : (
              "Servicio"
            )}
          </>
        }
        estado={!detalle && p === producto && cat === actual?.id ? "activa" : ""}
        {...propios}
        tenue={propios.tenue || !p.seVende}
        acepta={false}
        onSoltar={() => {}}
        onElegir={() => mostrar(p, cat)}
      />
    );
  }

  /* ---------- Buscador y filtros ---------- */

  const q = sinTildes(busca.trim());
  const deProducto = (variantes ?? []).filter((v) => v.tipo === "producto" && (v.activa || v.existencias !== 0));
  // De lo descontinuado no se avisa que se acaba; sí lo que no cuadra.
  const cumpleEstado = (v: Variante, e: string) =>
    estadoStock(v) === e && !(v.descontinuado && e !== "revisar") && (v.activa || v.existencias !== 0);
  const conEstado = (e: string) => new Set(deProducto.filter((v) => cumpleEstado(v, e)).map((v) => v.productoId));
  const descontinuados = productos.filter((p) => p.descontinuado).length;
  const porVariante = conUnidades || Object.values(atributos).some((l) => l.length);
  const estados: { value: Filtro; label: string }[] = [
    { value: "revisar", label: `Por revisar (${conEstado("revisar").size})` },
    { value: "bajo", label: `Por agotarse (${conEstado("bajo").size})` },
    { value: "agotado", label: `Agotados (${conEstado("agotado").size})` },
    ...(descontinuados || filtro === "descontinuados"
      ? [{ value: "descontinuados" as const, label: `Descontinuados (${descontinuados})` }]
      : []),
  ];
  function hallar() {
    const ver = (f: Filtro) => !porVariante && (filtro === "todo" || filtro === f);
    const deEstado = ["revisar", "bajo", "agotado"].includes(filtro);
    // Por variante se encuentra también con color, código, SKU o IMEI.
    const cumplen = new Map<string, Variante[]>();
    for (const v of buscarVariantes(deEstado ? deProducto : (variantes ?? []), busca)) {
      if (deEstado && !cumpleEstado(v, filtro)) continue;
      if (conUnidades && !(v.existencias > 0)) continue;
      if (!cumpleAtributos(v, atributos)) continue;
      cumplen.set(v.productoId, [...(cumplen.get(v.productoId) ?? []), v]);
    }
    const porNombre = (p: Producto) => sinTildes(nombre(p)).includes(q);
    return {
      categorias: ver("categorias") ? categorias.filter((c) => sinTildes(c.nombre).includes(q)) : [],
      marcas: ver("marcas") ? marcas.filter((m) => m.categoriaIds.length && sinTildes(m.nombre).includes(q)) : [],
      productos: (filtro === "categorias" || filtro === "marcas"
        ? []
        : productos.filter(
            (p) =>
              (filtro !== "descontinuados" || p.descontinuado) &&
              (cumplen.has(p.id) || (!porVariante && !deEstado && porNombre(p))),
          )
      ).map((p) => {
        const suyas = cumplen.get(p.id) ?? variantesDe(p.id);
        // Se listan las variantes cuando son ellas las que se buscaban.
        return { p, suyas, detallar: suyas.some((v) => v.variante) && (porVariante || deEstado || !porNombre(p)) };
      }),
    };
  }
  const hallados = q || filtro !== "todo" || porVariante ? hallar() : null;
  const grupos = hallados
    ? [
        {
          titulo: "Categorías",
          filas: hallados.categorias.map((c) =>
            filaCategoria(c, c.padreId ? lugar(c.padreId) : cuenta(productosEn(c.id), "producto", "productos")),
          ),
        },
        {
          titulo: "Marcas",
          filas: hallados.marcas.map((m) => filaMarca(m, m.categoriaIds[0], m.categoriaIds.map(lugar).join(", "))),
        },
        {
          titulo: "Productos",
          nota: porVariante
            ? unidades(hallados.productos.reduce((n, x) => n + x.suyas.reduce((m, v) => m + v.existencias, 0), 0))
            : "",
          filas: hallados.productos.map(({ p, suyas, detallar }) => (
            <div key={p.id}>
              {filaProducto(p, p.categoriaIds[0], p.categoriaIds.map(lugar).join(", "), suyas)}
              {detallar ? (
                <ul className="m-0 mb-2 flex list-none flex-col p-0 pl-9" aria-label={`Variantes de ${nombre(p)}`}>
                  {suyas.map((v) => (
                    <li key={v.id} className="flex items-center justify-between gap-3 py-1 pr-2">
                      <span className="callout min-w-0 text-ink-secondary">{v.variante}</span>
                      <span className="flex flex-none items-center gap-3">
                        <span className="footnote text-ink-secondary">{v.existencias} und.</span>
                        <Stock v={v} />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          )),
        },
      ].filter((g) => g.filas.length)
    : [];

  const lista: Lugar[] = [
    { cat: null },
    ...ruta.map((c) => ({ cat: c.id })),
    ...(marca ? [{ cat: actual!.id, marca: marca.id }] : []),
  ];
  const nombreLugar = (l: Lugar) =>
    l.marca ? nombreDe(marcas, l.marca) : l.cat ? nombreDe(categorias, l.cat) : "Inventario";
  // En el celular se ve una columna a la vez; para cambiar el nombre de lo abierto, la que lo contiene.
  const editaAbierta =
    !!editando && "renombra" in editando && editando.renombra === (marca?.id ?? actual?.id) && !producto;
  const visible = lista.length - (editaAbierta ? 2 : 1);
  const eliminacion = borrando ? alEliminar(borrando) : null;

  return (
    <main className={cx("flex min-w-0 flex-1 flex-col gap-3 p-4 lg:h-dvh lg:p-6", !conMenu && "pt-13")}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {conMenu ? null : (
            <Link
              href="/calculadora"
              aria-label="Volver"
              className="inline-flex size-9 flex-none items-center justify-center rounded-md text-accent-text"
            >
              <Icon name="chevron" size="lg" className="rotate-180" />
            </Link>
          )}
          <div className="flex flex-col gap-0.5">
            <h1 className="title-1 m-0">Inventario</h1>
            <div className="callout hidden text-ink-secondary lg:block">
              {admin ? "Clic derecho para agregar o cambiar. Arrastra para mover." : "Las ventas descuentan solas."}
            </div>
          </div>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          {tienda.varias ? (
            <Link href="/traslados" className="es-btn es-btn--secondary es-btn--md flex-1">
              Traslados
            </Link>
          ) : null}
          <Link href="/inventario/contar" className="es-btn es-btn--secondary es-btn--md flex-1">
            Hacer conteo
          </Link>
          <Link href="/inventario/entrada" className="es-btn es-btn--primary es-btn--md flex-1">
            Llegó mercancía
          </Link>
        </div>
      </header>
      <Fallo texto={error} />
      <AvisoTraslados />
      <SelectorTienda todas />
      {admin ? <Costos key={tienda.vista} tiendaId={tienda.vista} /> : null}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
        <TextField
          className="max-w-none xl:w-[360px] xl:flex-none"
          placeholder="Buscar producto, marca, categoría o IMEI"
          leading="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <Chips<Filtro>
          label="Mostrar"
          opciones={[
            { value: "todo", label: "Todo" },
            { value: "categorias", label: "Categorías" },
            { value: "marcas", label: "Marcas" },
            { value: "productos", label: "Productos" },
            ...estados,
          ]}
          valor={filtro}
          onElegir={(f) => {
            setFiltro(f);
            if (f !== "categorias" && f !== "marcas") return;
            setAtributos({});
            setConUnidades(false);
          }}
        />
      </div>
      <button
        type="button"
        className={cx("chip flex-none self-start", porVariante && "chip--on")}
        aria-expanded={verVariantes}
        onClick={() => setVerVariantes((x) => !x)}
      >
        Filtrar por variante: color, GB, estado…
        {porVariante ? ` (${Object.values(atributos).flat().length + (conUnidades ? 1 : 0)})` : ""}
      </button>
      {verVariantes ? (
        <FiltroVariantes
          opciones={valoresDe(variantes ?? [])}
          valor={atributos}
          onChange={(a) => {
            setAtributos(a);
            if (filtro === "categorias" || filtro === "marcas") setFiltro("todo");
          }}
          conUnidades={conUnidades}
          onConUnidades={(si) => {
            setConUnidades(si);
            if (filtro === "categorias" || filtro === "marcas") setFiltro("todo");
          }}
        />
      ) : null}

      <section
        className="es-card flex min-h-[420px] flex-1 flex-col overflow-hidden p-0"
        aria-label="Explorador del inventario"
      >
        <div className="flex items-center gap-2 border-b border-hairline bg-surface-sunken px-2 py-1.5">
          <Button
            variant="plain"
            size="sm"
            label="Atrás"
            icon="chevron"
            className="rotate-180"
            disabled={!actual}
            onClick={atras}
          />
          <nav className="flex min-w-0 flex-1 items-center overflow-x-auto" aria-label="Ruta">
            {lista.map((l, i) => (
              <span key={clave(l)} className="flex flex-none items-center">
                {i ? <Icon name="chevron" className="text-ink-tertiary" /> : null}
                <Tramo actual={i === lista.length - 1} {...recibe(l)} onClick={() => abrir(l)}>
                  {nombreLugar(l)}
                </Tramo>
              </span>
            ))}
          </nav>
          {elegida && !hallados ? (
            <button
              type="button"
              className="es-btn es-btn--plain es-btn--sm flex-none"
              aria-haspopup="menu"
              disabled={ocupado}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                alMenu(() => paraCosa(elegida))(r.right - 224, r.bottom + 4);
              }}
            >
              Acciones
            </button>
          ) : null}
        </div>

        <datalist id="marcas-explorador">
          {marcas.map((m) => (
            <option key={m.id} value={m.nombre} />
          ))}
        </datalist>
        {hallados ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {grupos.map((g) => (
              <section key={g.titulo} className="mb-3" aria-label={g.titulo}>
                <h2 className="es-caption-label m-0 px-2 py-1.5">
                  {g.titulo} ({g.filas.length}){"nota" in g && g.nota ? ` · ${g.nota}` : ""}
                </h2>
                {g.filas}
              </section>
            ))}
            {grupos.length ? null : (
              <div className="callout py-8 text-center text-ink-secondary">
                {q ? "Nada coincide con la búsqueda." : "No hay nada para mostrar aquí."}
              </div>
            )}
          </div>
        ) : (
          <div ref={columnas} className="flex min-h-0 flex-1 overflow-x-auto" onKeyDown={teclas}>
            {lista.map((l, i) => {
              const carpetas = l.marca ? [] : hijasDe(categorias, l.cat);
              const deMarcas = l.cat && !l.marca ? marcasDe(l.cat) : [];
              const suyos = !l.cat ? [] : l.marca ? productosDe(l.cat, l.marca) : sueltos(l.cat);
              const nueva = editando && "nuevaEn" in editando && editando.nuevaEn === clave(l) ? editando.que : null;
              const agregar = paraAgregar(l);
              return (
                <Columna
                  key={clave(l)}
                  nombre={nombreLugar(l)}
                  className={i === visible && !producto ? "flex" : "hidden lg:flex"}
                  {...recibe(l)}
                  onFondo={() => abrir(l)}
                  onMenu={alMenu(() => agregar)}
                  agregar={agregar.length > 1 ? "Agregar" : agregar[0] && agregar[0] !== "-" ? agregar[0].texto : ""}
                  onAgregar={(x, y) => {
                    const [unica] = agregar;
                    if (agregar.length === 1 && unica !== "-") unica.onClick();
                    else setMenu({ x, y, opciones: agregar });
                  }}
                  nueva={
                    nueva ? (
                      <NombreEnLinea
                        label={nueva === "marca" ? "Nombre de la marca nueva" : "Nombre de la categoría nueva"}
                        icono={nueva === "marca" ? "tag" : "folder"}
                        list={nueva === "marca" ? "marcas-explorador" : undefined}
                        inicial=""
                        ayuda="Enter para guardar. Separa con comas para crear varias."
                        onGuardar={(t) => crear(t, nueva, l.cat)}
                        onCancelar={() => setEditando(null)}
                      />
                    ) : null
                  }
                  vacia={
                    carpetas.length + deMarcas.length + suyos.length
                      ? ""
                      : !l.cat
                        ? "Aún no hay categorías."
                        : l.marca
                          ? "Aún no hay productos de esta marca aquí."
                          : admin
                            ? "Vacía. Haz clic derecho para agregar, o arrastra algo aquí."
                            : "Vacía."
                  }
                >
                  {carpetas.map((c) => filaCategoria(c))}
                  {deMarcas.map((m) => filaMarca(m, l.cat!))}
                  {suyos.map((p) => filaProducto(p, l.cat!))}
                </Columna>
              );
            })}
            {producto && actual ? (
              <PanelProducto
                key={producto.id}
                producto={producto}
                nombre={nombre(producto)}
                variantes={variantesDe(producto.id)}
                mapa={mapa}
                marcas={marcas}
                lugar={lugar}
                admin={admin}
                ocupado={ocupado}
                onGuardar={async (cambios) => {
                  const ok = await hacer(() => guardarProducto(producto, cambios), { texto: "Cambios guardados." });
                  if (ok && marca && cambios.marcaId) setMarcaId(cambios.marcaId);
                  return ok;
                }}
                onDescontinuar={() => descontinuar(producto)}
                onQuitar={(cat) => void quitar({ tipo: "producto", id: producto.id }, cat)}
                onMover={(copiar) =>
                  setDestino({ cosa: { tipo: "producto", id: producto.id, desde: actual.id }, copiar })
                }
              />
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
                    cuenta(
                      actual ? hijasDe(categorias, actual.id).length : categorias.length,
                      "categoría",
                      "categorías",
                    ),
                    cuenta(actual ? marcasDe(actual.id).length : marcas.length, "marca", "marcas"),
                    cuenta(actual ? productosEn(actual.id) : productos.length, "producto", "productos"),
                  ].join(" · ")}
            </span>
          )}
        </div>
      </section>

      {menu ? <Menu {...menu} onCerrar={() => setMenu(null)} /> : null}
      {destino ? (
        <ElegirDestino
          titulo={destino.copiar ? "Poner también en" : "Mover a"}
          categorias={categorias}
          conPrincipal={destino.cosa.tipo === "categoria"}
          permitido={(id) => sePuede(destino.cosa, { cat: id })}
          onElegir={(id) => {
            setDestino(null);
            void mover(destino.cosa, { cat: id }, destino.copiar);
          }}
          onCerrar={() => setDestino(null)}
        />
      ) : null}
      <ConfirmSheet
        open={!!eliminacion}
        title={`¿Eliminar ${eliminacion?.nombre ?? ""}?`}
        description={eliminacion?.aviso ?? ""}
        cancelLabel="Conservar"
        confirmLabel={`Eliminar ${eliminacion?.que ?? ""}`}
        onCancel={() => setBorrando(null)}
        onConfirm={() => {
          if (!eliminacion) return;
          // Lo que se lleva otras cosas pide escribir el nombre.
          if (eliminacion.pierde && !igual(confirma, eliminacion.nombre)) return setConfirma((x) => x || " ");
          setBorrando(null);
          void hacer(eliminacion.eliminar, { texto: `«${eliminacion.nombre}» se eliminó.` }).then(
            (ok) => ok && eliminacion.despues(),
          );
        }}
      >
        {eliminacion?.pierde ? (
          <TextField
            className="mt-4 max-w-none"
            label={`Escribe «${eliminacion.nombre}» para confirmar`}
            autoComplete="off"
            value={confirma.trimStart()}
            onChange={(e) => setConfirma(e.target.value)}
            error={confirma === " " ? "Escribe el nombre para eliminar." : undefined}
          />
        ) : null}
      </ConfirmSheet>
    </main>
  );
}
