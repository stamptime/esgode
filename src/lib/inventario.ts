import type { Identifica, LineaVenta, ProductoNuevo, Reparto, TipoProducto, Variante, VarianteNueva } from "./types";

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

// Un equipo puede traer varios IMEI (doble SIM, eSIM). Se guardan juntos, separados por «/», y
// siguen siendo una sola unidad: "356…11/356…12". Cualquiera de ellos la identifica.

export const MAX_IMEI_EQUIPO = 4;
/** Lo que identifica a un equipo, como se guarda: mayúsculas, sin espacios ni signos, unido por «/». */
export const limpiarSerial = (s: unknown) =>
  String(s ?? "")
    .toUpperCase()
    .split("/")
    .map((x) => x.replace(/[^A-Z0-9]/g, "").slice(0, 30))
    .filter(Boolean)
    .join("/");
export const partesSerial = (s: string) => s.split("/").filter(Boolean);
/** Los dos nombran al mismo equipo: comparten al menos un IMEI o serial. */
export const mismoEquipo = (a: string, b: string) => partesSerial(a).some((x) => partesSerial(b).includes(x));
export const IDENTIFICAS: Identifica[] = ["", "imei", "serial", "ambos"];
export const esImei = (parte: string) => /^\d{15}$/.test(parte);
/** Problema de un equipo según lo que lleva su producto, o "". */
export function errorSerial(s: string, lleva: Identifica = "ambos"): string {
  const partes = partesSerial(s);
  if (!partes.length) return "Escribe el IMEI o serial completo.";
  if (partes.length > MAX_IMEI_EQUIPO) return `Un equipo lleva hasta ${MAX_IMEI_EQUIPO} IMEI o seriales.`;
  if (new Set(partes).size < partes.length) return "El mismo número está dos veces en el equipo.";
  if (lleva === "imei") return partes.every(esImei) ? "" : "El IMEI tiene 15 dígitos.";
  // Con 14 o 16 dígitos casi siempre es un IMEI mal copiado.
  if (lleva === "ambos" && partes.some((x) => /^(\d{14}|\d{16})$/.test(x))) return "El IMEI tiene 15 dígitos.";
  return partes.every((x) => x.length >= 4) ? "" : "Escribe el serial completo.";
}
/** Nombre de lo que se pide, para etiquetas. */
export const NOMBRE_IDENTIFICA: Record<Identifica, string> = {
  "": "IMEI o serial",
  imei: "IMEI",
  serial: "Serial",
  ambos: "IMEI o serial",
};
/** Varios pegados de una lista o leídos con un lector: un equipo por línea, coma o espacio. */
export const separarSeriales = (texto: string) => [
  ...new Set(
    texto
      .replace(/\s*\/\s*/g, "/")
      .split(/[\s,;]+/)
      .map(limpiarSerial)
      .filter(Boolean),
  ),
];
/** "356…11 / 356…12" */
export const verSerial = (s: string) => partesSerial(s).join(" / ");
export function textoSeriales(l: string[]): string {
  const partes = l.flatMap(partesSerial);
  const lleva = partes.every(esImei) ? "imei" : partes.some(esImei) ? "ambos" : "serial";
  return `${NOMBRE_IDENTIFICA[lleva]}: ${l.map(verSerial).join(", ")}`;
}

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
  const conSerial = serial && lista.find((v) => v.seriales.some((s) => mismoEquipo(s, serial)));
  if (conSerial) return { variante: conSerial, serial: conSerial.seriales.find((s) => mismoEquipo(s, serial)) };
  const t = leido.trim().toLowerCase();
  const variante = t && lista.find((v) => v.codigo.toLowerCase() === t || v.sku.toLowerCase() === t);
  return variante ? { variante } : null;
}

/* ---------- Existencias ---------- */

/** La variante con lo que hay en una sola tienda; sin tienda, con el total. */
export function enTienda(v: Variante, tiendaId: string): Variante {
  if (!tiendaId) return v;
  const t = v.stock.find((s) => s.tiendaId === tiendaId);
  return { ...v, existencias: t?.cantidad ?? 0, seriales: t?.seriales ?? [] };
}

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
export function estadoStock(v: Pick<Variante, "existencias" | "minimo" | "identifica" | "seriales">): EstadoStock {
  if (v.existencias < 0 || (v.identifica && v.seriales.length !== v.existencias)) return "revisar";
  if (v.existencias === 0) return "agotado";
  return v.minimo > 0 && v.existencias <= v.minimo ? "bajo" : "normal";
}

/* ---------- Filtrar por variante ---------- */

/** Los atributos que usan estas variantes con sus valores. «Negro» y «negro» son el mismo. */
export function valoresDe(lista: Pick<Variante, "atributos">[]) {
  const hay = new Map<string, Map<string, string>>();
  for (const v of lista)
    for (const [nombre, valor] of Object.entries(v.atributos)) {
      if (!hay.has(nombre)) hay.set(nombre, new Map());
      const valores = hay.get(nombre)!;
      if (!valores.has(sinTildes(valor))) valores.set(sinTildes(valor), valor);
    }
  // En el orden de siempre (64 GB, 128 GB… 1 TB); lo escrito a mano va después.
  const lugar = (l: string[], x: string) => (l.includes(x) ? l.indexOf(x) : l.length);
  const nombres = ATRIBUTOS.map((a) => a.nombre);
  return [...hay]
    .sort(([a], [b]) => lugar(nombres, a) - lugar(nombres, b) || a.localeCompare(b))
    .map(([nombre, valores]) => {
      const orden = (ATRIBUTOS.find((a) => a.nombre === nombre)?.valores ?? []).map(sinTildes);
      return {
        nombre,
        valores: [...valores]
          .map(([clave, x]) => ({ clave, nombre: x }))
          .sort(
            (a, b) =>
              lugar(orden, a.clave) - lugar(orden, b.clave) || a.clave.localeCompare(b.clave, "es", { numeric: true }),
          ),
      };
    });
}
/** Los tipos de variante y valores que se ofrecen: los de siempre y los que ya usó algún producto. */
export function atributosConocidos(lista: Pick<Variante, "atributos">[]): { nombre: string; valores: string[] }[] {
  const usados = valoresDe(lista);
  const propios = usados.filter((u) => !ATRIBUTOS.some((a) => a.nombre === u.nombre)).map((u) => u.nombre);
  return [...ATRIBUTOS.map((a) => a.nombre), ...propios].map((nombre) => {
    const base = ATRIBUTOS.find((a) => a.nombre === nombre)?.valores ?? [];
    const mas = usados.find((u) => u.nombre === nombre)?.valores ?? [];
    return { nombre, valores: [...base, ...mas.map((x) => x.nombre).filter((x) => !yaEsta(base, x))] };
  });
}
/** La misma variante, sin importar el orden de los tipos, las tildes ni las mayúsculas. */
export function mismosAtributos(a: Record<string, string>, b: Record<string, string>) {
  const clave = (x: Record<string, string>) =>
    JSON.stringify(
      Object.entries(x)
        .filter(([, v]) => v)
        .map((par) => par.map(sinTildes))
        .sort(([m], [n]) => (m < n ? -1 : 1)),
    );
  return clave(a) === clave(b);
}
/** El que ya existe escrito igual salvo tildes y mayúsculas. */
export const yaEsta = (lista: string[], x: string) => lista.find((y) => sinTildes(y) === sinTildes(x));
export const limpiarAtributo = (x: string) => x.trim().replace(/\s+/g, " ").slice(0, 40);
export const MAX_ATRIBUTOS = 8;

/** Cumple si tiene alguno de los valores elegidos de cada atributo: (negro o azul) y usado. */
export const cumpleAtributos = (v: Pick<Variante, "atributos">, elegidos: Record<string, string[]>) =>
  Object.entries(elegidos).every(([nombre, l]) => !l.length || l.includes(sinTildes(v.atributos[nombre] ?? "")));

/** Lo que una venta saca del inventario, sumado por variante y tienda. Lo que no dice de dónde sale es de la que vende. */
export function salidasDeVenta(
  lineas: Pick<LineaVenta, "varianteId" | "cantidad" | "tiendaId">[],
  variantes: Map<string, Pick<Variante, "id" | "tipo" | "componentes">>,
  tiendaId: string,
): { varianteId: string; tiendaId: string; cantidad: number }[] {
  const salidas = new Map<string, { varianteId: string; tiendaId: string; cantidad: number }>();
  const sacar = (varianteId: string, de: string, n: number) => {
    const clave = `${varianteId} ${de}`;
    salidas.set(clave, { varianteId, tiendaId: de, cantidad: (salidas.get(clave)?.cantidad ?? 0) + n });
  };
  for (const l of lineas) {
    const v = l.varianteId ? variantes.get(l.varianteId) : undefined;
    const de = l.tiendaId ?? tiendaId;
    if (v?.tipo === "producto") sacar(v.id, de, l.cantidad);
    if (v?.tipo === "combo") v.componentes.forEach((c) => sacar(c.varianteId, de, c.cantidad * l.cantidad));
  }
  // Siempre en el mismo orden: dos ventas a la vez no se bloquean entre sí.
  return [...salidas].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, s]) => s);
}

/** Diferencia entre lo contado y lo que decía el sistema en ese momento. */
export function diferenciaConteo(l: { contado: number; esperado: number; seriales: string[]; esperados: string[] }) {
  return {
    cantidad: l.contado - l.esperado,
    faltan: l.esperados.filter((s) => !l.seriales.some((x) => mismoEquipo(x, s))),
    sobran: l.seriales.filter((s) => !l.esperados.some((x) => mismoEquipo(x, s))),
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

/** Una fila por tienda y solo las que tienen algo. */
export function limpiarReparto(v: unknown, serializado: boolean): Reparto[] {
  const filas = new Map<string, Reparto>();
  for (const r of (Array.isArray(v) ? v : []).slice(0, 100)) {
    const seriales = serializado ? limpiarSeriales(r?.seriales) : [];
    const cantidad = serializado ? seriales.length : entero(r?.cantidad, MAX_CANTIDAD);
    const tiendaId = texto(r?.tiendaId, 60);
    if (tiendaId && cantidad) filas.set(tiendaId, { tiendaId, cantidad, seriales });
  }
  return [...filas.values()];
}

export function limpiarVariante(v: VarianteNueva, serializado: boolean): VarianteNueva {
  const reparto = limpiarReparto(v?.reparto, serializado);
  const seriales = reparto.length
    ? reparto.flatMap((r) => r.seriales)
    : serializado
      ? limpiarSeriales(v?.seriales)
      : [];
  const cantidad = reparto.length ? reparto.reduce((n, r) => n + r.cantidad, 0) : entero(v?.cantidad, MAX_CANTIDAD);
  return {
    atributos: Object.fromEntries(
      Object.entries(v?.atributos ?? {})
        .slice(0, MAX_ATRIBUTOS)
        .map(([k, x]) => [texto(k, 40), texto(x, 40)])
        .filter(([k, x]) => k && x),
    ),
    precio: entero(v?.precio, 999_999_999),
    codigo: limpiarCodigo(v?.codigo),
    minimo: entero(v?.minimo, MAX_CANTIDAD),
    cantidad: serializado ? seriales.length : cantidad,
    seriales,
    ...(reparto.length ? { reparto } : {}),
    costo: limpiarCosto(v?.costo),
  };
}

export function limpiarProducto(p: ProductoNuevo): ProductoNuevo {
  const tipo = TIPOS.find((t) => t.value === p?.tipo)?.value ?? "producto";
  const identifica = (tipo === "producto" && IDENTIFICAS.find((x) => x === p?.identifica)) || "";
  const variantes = (Array.isArray(p?.variantes) ? p.variantes : [])
    .slice(0, MAX_VARIANTES)
    .map((v) => limpiarVariante(v, !!identifica));
  const vacia = limpiarVariante({} as VarianteNueva, false);
  return {
    tipo,
    nombre: texto(p?.nombre, 80),
    categoria: texto(p?.categoria, 400),
    tambienEn: (Array.isArray(p?.tambienEn) ? p.tambienEn : [])
      .slice(0, 20)
      .map((x) => texto(x, 60))
      .filter(Boolean),
    marca: texto(p?.marca, 80),
    precio: entero(p?.precio, 999_999_999),
    garantia: entero(p?.garantia, 999),
    identifica,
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
/** Lo que falla en cada variante: `variante0`, `codigo0`, `seriales0`… */
export function erroresVariantes(variantes: VarianteNueva[], identifica: Identifica): Record<string, string> {
  const e: Record<string, string> = {};
  const nombres = new Set<string>();
  const codigos = new Set<string>();
  const seriales = new Set<string>();
  variantes.forEach((v, i) => {
    const nombre = nombreVariante(v.atributos);
    if (nombres.has(nombre)) e[`variante${i}`] = "Esta variante está repetida.";
    nombres.add(nombre);
    if (v.codigo && codigos.has(v.codigo)) e[`codigo${i}`] = "Este código está repetido.";
    codigos.add(v.codigo);
    const malo = errorSeriales(v.seriales, identifica, seriales);
    if (malo) e[`seriales${i}`] = malo;
  });
  return e;
}
export function erroresProducto(p: ProductoNuevo): Record<string, string> {
  const e: Record<string, string> = {};
  if (p.nombre.length < 2) e.nombre = "Escribe el nombre, por ejemplo Galaxy A55.";
  if (!p.categoria) e.categoria = "Elige o escribe la categoría.";
  // Un producto se puede inventariar antes de saber su precio; al vender se exige.
  if (!p.precio && p.tipo !== "producto") e.precio = "Escribe el precio de venta en pesos.";
  if (p.garantia > 60) e.garantia = "Hasta 60 meses.";
  Object.assign(e, erroresVariantes(p.variantes, p.identifica));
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
export function errorSeriales(lista: string[], lleva: Identifica = "ambos", vistos = new Set<string>()): string {
  for (const s of lista) {
    const e = errorSerial(s, lleva);
    if (e) return `${verSerial(s)}: ${e}`;
    const repetido = partesSerial(s).find((x) => vistos.has(x));
    if (repetido) return `${repetido} está repetido.`;
    partesSerial(s).forEach((x) => vistos.add(x));
  }
  return "";
}
