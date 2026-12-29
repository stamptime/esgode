import type { LineaVenta, ProductoNuevo, TipoProducto, Variante, VarianteNueva } from "./types";

// Reglas del inventario que comparten las pantallas y el servidor.

export const MAX_VARIANTES = 60;
export const MAX_SERIALES = 200; // por línea de entrada o conteo
export const MAX_CANTIDAD = 9999;

export const TIPOS: { value: TipoProducto; label: string; texto: string }[] = [
  { value: "producto", label: "Producto", texto: "Se cuenta y se descuenta al vender: celulares, cargadores, forros…" },
  { value: "servicio", label: "Servicio", texto: "No lleva existencias: reparación, instalación, configuración…" },
  { value: "combo", label: "Combo", texto: "Varios productos por un solo precio; al venderlo se descuenta cada uno." },
];

/** Características usuales en tecnología, con valores para elegir de un toque. */
export const ATRIBUTOS: { nombre: string; valores: string[] }[] = [
  { nombre: "Color", valores: ["Negro", "Blanco", "Azul", "Gris", "Dorado", "Verde", "Morado", "Rosado"] },
  { nombre: "Almacenamiento", valores: ["64 GB", "128 GB", "256 GB", "512 GB", "1 TB"] },
  { nombre: "RAM", valores: ["4 GB RAM", "6 GB RAM", "8 GB RAM", "12 GB RAM", "16 GB RAM"] },
  { nombre: "Estado", valores: ["Nuevo", "Usado", "Exhibición"] },
  { nombre: "Conector", valores: ["USB-C", "Lightning", "Micro USB"] },
  { nombre: "Compatible con", valores: [] },
];

export const MOTIVOS_BAJA = ["Dañado", "Perdido o robado", "Uso de la tienda", "Devuelto al proveedor", "Corrección"];

/** Todas las combinaciones de los valores elegidos; sin características, una sola variante. */
export function combinaciones(atributos: { nombre: string; valores: string[] }[]): Record<string, string>[] {
  return atributos
    .filter((a) => a.valores.length)
    .reduce<Record<string, string>[]>(
      (lista, a) => lista.flatMap((x) => a.valores.map((v) => ({ ...x, [a.nombre]: v }))),
      [{}],
    );
}
/** "Negro · 256 GB" */
export const nombreVariante = (atributos: Record<string, string>) =>
  Object.values(atributos).filter(Boolean).join(" · ").slice(0, 120);
export const nombreCompleto = (v: Pick<Variante, "producto" | "variante">) =>
  v.variante ? `${v.producto} ${v.variante}` : v.producto;

/* ---------- Seriales ---------- */

/** IMEI o serial como se guarda: mayúsculas, sin espacios ni signos. */
export const limpiarSerial = (s: unknown) =>
  String(s ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 30);
/** Solo números es un IMEI (15 dígitos); con letras, el serial de otro equipo. */
export function errorSerial(s: string): string {
  if (/^\d+$/.test(s)) return s.length === 15 ? "" : "El IMEI tiene 15 dígitos.";
  return s.length >= 4 ? "" : "Escribe el serial completo.";
}
/** Varios pegados de una lista o leídos con un lector: separados por líneas, comas o espacios. */
export const separarSeriales = (texto: string) => [
  ...new Set(
    texto
      .split(/[\s,;]+/)
      .map(limpiarSerial)
      .filter(Boolean),
  ),
];
export const textoSeriales = (l: string[]) =>
  `${l.every((s) => /^\d{15}$/.test(s)) ? "IMEI" : "IMEI o serial"}: ${l.join(", ")}`;

/* ---------- Búsqueda ---------- */

const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
type Buscable = Pick<Variante, "producto" | "variante" | "sku" | "codigo" | "seriales">;
/** Por palabras del nombre, código de barras, SKU, IMEI o serial. */
export function buscarVariantes<V extends Buscable>(lista: V[], busca: string): V[] {
  const palabras = sinTildes(busca).split(/\s+/).filter(Boolean);
  if (!palabras.length) return lista;
  const serial = limpiarSerial(busca);
  return lista.filter((v) => {
    const donde = sinTildes(`${v.producto} ${v.variante} ${v.sku} ${v.codigo}`);
    return (
      palabras.every((p) => donde.includes(p)) || (serial.length >= 4 && v.seriales.some((s) => s.includes(serial)))
    );
  });
}
/** Lo que se leyó con un lector: el código, el SKU o el serial exacto de una sola variante. */
export function leerCodigo<V extends Buscable>(lista: V[], leido: string): { variante: V; serial?: string } | null {
  const serial = limpiarSerial(leido);
  const conSerial = serial && lista.find((v) => v.seriales.includes(serial));
  if (conSerial) return { variante: conSerial, serial };
  const t = leido.trim().toLowerCase();
  const variante = t && lista.find((v) => v.codigo.toLowerCase() === t || v.sku.toLowerCase() === t);
  return variante ? { variante } : null;
}

/* ---------- Existencias ---------- */

/** Cuántos se pueden vender; null si no aplica (servicios). Un combo alcanza hasta donde llegue el componente más escaso. */
export function disponibles(v: Variante, todas: Map<string, Variante>): number | null {
  if (v.tipo === "servicio") return null;
  if (v.tipo === "producto") return v.existencias;
  const de = v.componentes.map((c) => Math.floor(Math.max(todas.get(c.varianteId)?.existencias ?? 0, 0) / c.cantidad));
  return de.length ? Math.min(...de) : 0;
}

export type EstadoStock = "revisar" | "agotado" | "bajo" | "normal";
export const ESTADOS_STOCK: Record<
  EstadoStock,
  { nombre: string; tono: "danger" | "neutral" | "warning" | "success" }
> = {
  revisar: { nombre: "Por revisar", tono: "danger" },
  agotado: { nombre: "Agotado", tono: "neutral" },
  bajo: { nombre: "Por agotarse", tono: "warning" },
  normal: { nombre: "Disponible", tono: "success" },
};
/** «Por revisar»: se vendió más de lo registrado, o los IMEI no cuadran con la cantidad. */
export function estadoStock(v: Pick<Variante, "existencias" | "minimo" | "serializado" | "seriales">): EstadoStock {
  if (v.existencias < 0 || (v.serializado && v.seriales.length !== v.existencias)) return "revisar";
  if (v.existencias === 0) return "agotado";
  return v.minimo > 0 && v.existencias <= v.minimo ? "bajo" : "normal";
}

/** Lo que una venta saca del inventario, sumado por variante. */
export function salidasDeVenta(
  lineas: Pick<LineaVenta, "varianteId" | "cantidad">[],
  variantes: Map<string, Pick<Variante, "id" | "tipo" | "componentes">>,
): { varianteId: string; cantidad: number }[] {
  const salidas = new Map<string, number>();
  const sacar = (id: string, n: number) => salidas.set(id, (salidas.get(id) ?? 0) + n);
  for (const l of lineas) {
    const v = l.varianteId ? variantes.get(l.varianteId) : undefined;
    if (v?.tipo === "producto") sacar(v.id, l.cantidad);
    if (v?.tipo === "combo") v.componentes.forEach((c) => sacar(c.varianteId, c.cantidad * l.cantidad));
  }
  // Siempre en el mismo orden: dos ventas a la vez no se bloquean entre sí.
  return [...salidas]
    .map(([varianteId, cantidad]) => ({ varianteId, cantidad }))
    .sort((a, b) => (a.varianteId < b.varianteId ? -1 : 1));
}

/** Diferencia entre lo contado y lo que decía el sistema en ese momento. */
export function diferenciaConteo(l: { contado: number; esperado: number; seriales: string[]; esperados: string[] }) {
  return {
    cantidad: l.contado - l.esperado,
    faltan: l.esperados.filter((s) => !l.seriales.includes(s)),
    sobran: l.seriales.filter((s) => !l.esperados.includes(s)),
  };
}

/* ---------- Producto nuevo ---------- */

const texto = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, max);
const entero = (v: unknown, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
};
/** Costo en pesos; vacío es «no se sabe», no cero. */
export const limpiarCosto = (v: unknown) => (v == null || v === "" ? null : entero(v, 999_999_999) || null);
export const limpiarSeriales = (v: unknown) =>
  (Array.isArray(v) ? v : []).slice(0, MAX_SERIALES).map(limpiarSerial).filter(Boolean);
export const limpiarCodigo = (v: unknown) => texto(v, 60).replace(/\s/g, "");

export function limpiarVariante(v: VarianteNueva, serializado: boolean): VarianteNueva {
  const seriales = serializado ? limpiarSeriales(v?.seriales) : [];
  return {
    atributos: Object.fromEntries(
      Object.entries(v?.atributos ?? {})
        .slice(0, 8)
        .map(([k, x]) => [texto(k, 40), texto(x, 40)])
        .filter(([k, x]) => k && x),
    ),
    precio: entero(v?.precio, 999_999_999),
    codigo: limpiarCodigo(v?.codigo),
    minimo: entero(v?.minimo, MAX_CANTIDAD),
    cantidad: serializado ? seriales.length : entero(v?.cantidad, MAX_CANTIDAD),
    seriales,
    costo: limpiarCosto(v?.costo),
  };
}

export function limpiarProducto(p: ProductoNuevo): ProductoNuevo {
  const tipo = TIPOS.find((t) => t.value === p?.tipo)?.value ?? "producto";
  const serializado = tipo === "producto" && p?.serializado === true;
  const variantes = (Array.isArray(p?.variantes) ? p.variantes : [])
    .slice(0, MAX_VARIANTES)
    .map((v) => limpiarVariante(v, serializado));
  const vacia = limpiarVariante({} as VarianteNueva, false);
  return {
    tipo,
    nombre: texto(p?.nombre, 80),
    categoria: texto(p?.categoria, 80),
    marca: texto(p?.marca, 80),
    precio: entero(p?.precio, 999_999_999),
    garantia: entero(p?.garantia, 999),
    serializado,
    // Un servicio o un combo no tienen variantes ni existencias propias.
    variantes: tipo === "producto" && variantes.length ? variantes : [{ ...vacia, codigo: variantes[0]?.codigo ?? "" }],
    componentes:
      tipo === "combo"
        ? (Array.isArray(p?.componentes) ? p.componentes : [])
            .slice(0, 20)
            .map((c) => ({ varianteId: texto(c?.varianteId, 60), cantidad: entero(c?.cantidad, 99) }))
        : [],
  };
}

/** Errores por campo del producto ya limpio. Los de una variante llevan su posición: `codigo0`. */
export function erroresProducto(p: ProductoNuevo): Record<string, string> {
  const e: Record<string, string> = {};
  if (p.nombre.length < 2) e.nombre = "Escribe el nombre, por ejemplo Galaxy A55.";
  if (!p.categoria) e.categoria = "Elige o escribe la categoría.";
  if (!p.precio) e.precio = "Escribe el precio de venta en pesos.";
  if (p.garantia > 60) e.garantia = "Hasta 60 meses.";
  const nombres = new Set<string>();
  const codigos = new Set<string>();
  const seriales = new Set<string>();
  p.variantes.forEach((v, i) => {
    const nombre = nombreVariante(v.atributos);
    if (nombres.has(nombre)) e[`variante${i}`] = "Esta variante está repetida.";
    nombres.add(nombre);
    if (v.codigo && codigos.has(v.codigo)) e[`codigo${i}`] = "Este código está repetido.";
    codigos.add(v.codigo);
    const malo = errorSeriales(v.seriales, seriales);
    if (malo) e[`seriales${i}`] = malo;
  });
  if (p.tipo === "combo") {
    if (!p.componentes.length) e.componentes = "Agrega los productos que trae el combo.";
    else if (p.componentes.some((c) => !c.varianteId || !c.cantidad))
      e.componentes = "Revisa las cantidades del combo.";
    else if (new Set(p.componentes.map((c) => c.varianteId)).size < p.componentes.length)
      e.componentes = "Hay un producto repetido; súbele la cantidad.";
  }
  return e;
}

/** Primer problema de una lista de seriales, o "". Los agrega a `vistos` para detectar repetidos entre listas. */
export function errorSeriales(lista: string[], vistos = new Set<string>()): string {
  for (const s of lista) {
    const e = errorSerial(s);
    if (e) return `${s}: ${e}`;
    if (vistos.has(s)) return `${s} está repetido.`;
    vistos.add(s);
  }
  return "";
}
