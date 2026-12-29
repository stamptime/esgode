import { SEPARADOR, ancestros } from "./categorias";
import { ACREEDORES, ELEX, ACREEDOR } from "./contratos";
import { cop, fecha } from "./formato";
import { IDENTIFICAS, errorSerial, limpiarSerial, partesSerial } from "./inventario";
import type {
  Acreedor,
  Categoria,
  ClienteNuevo,
  ClienteVenta,
  EstadoPago,
  LineaVenta,
  Marca,
  MedioPago,
  Producto,
  TipoDocumento,
  Venta,
  VentaNueva,
} from "./types";

// Reglas de las ventas que comparten el formulario, el comprobante, el registro
// y el servidor. El comprobante es interno: no reemplaza la factura electrónica
// de la DIAN; si el cliente la pide, la venta queda marcada como pendiente.

/** Los precios incluyen IVA; la tarifa se guarda con cada venta. */
export const IVA = 19;
export const MAX_LINEAS = 20;
export const MAX_IMEIS = 40; // por línea
export const MAX_GARANTIA = 60; // meses
export const MAX_SOPORTES = 5; // comprobantes de pago por venta
/** Todas las ventas las hace ELEX COMPANY SAS; no se elige en el formulario. */
export const EMISOR: Acreedor = "elex";

/** Quién vende, con lo que va en el encabezado del comprobante. */
export const EMISORES: Record<Acreedor, { nombre: string; razon: string; documento: string; contacto: string }> = {
  elex: {
    nombre: ACREEDORES.elex.nombre,
    razon: ELEX.nombre,
    documento: `NIT ${ELEX.nit}`,
    contacto: `${ELEX.tel} · ${ELEX.correo}`,
  },
  esmer: {
    nombre: ACREEDORES.esmer.nombre,
    razon: ACREEDOR.nombre,
    documento: `C.C. ${ACREEDOR.cc}`,
    contacto: "",
  },
};
export const DIRECCION = "Carrera 22 # 09-34, Yopal, Casanare";

export const DOCUMENTOS: { value: TipoDocumento; label: string }[] = [
  { value: "cc", label: "C.C." },
  { value: "nit", label: "NIT" },
  { value: "ce", label: "C.E." },
  { value: "pasaporte", label: "Pasaporte" },
];

export const MEDIOS: { value: MedioPago; label: string }[] = [
  { value: "efectivo", label: "Efectivo" },
  { value: "transferencia", label: "Transferencia" },
  { value: "tarjeta", label: "Tarjeta" },
  { value: "credito", label: "Crédito" },
];
export const nombreMedio = (m: MedioPago) => MEDIOS.find((x) => x.value === m)!.label;

export const PAGOS: { value: EstadoPago; label: string }[] = [
  { value: "pagada", label: "Ya pagó" },
  { value: "pendiente", label: "Pendiente de pago" },
];
/** Vendida y sin pagar; una venta anulada no se cobra. */
export const porCobrar = (v: Pick<Venta, "anulada" | "pago">) => !v.anulada && v.pago === "pendiente";
export const sumaVentas = (l: Pick<Venta, "total">[]) => l.reduce((a, v) => a + v.total, 0);

/** Cifras del dashboard; las anuladas no cuentan. */
export function resumenPagos(ventas: Pick<Venta, "anulada" | "pago" | "total" | "creadoPor">[]) {
  const validas = ventas.filter((v) => !v.anulada);
  const cifras = (l: typeof validas) => {
    const pendientes = l.filter(porCobrar);
    const [total, pendiente] = [sumaVentas(l), sumaVentas(pendientes)];
    return { ventas: l.length, total, pagado: total - pendiente, pendiente, pendientes: pendientes.length };
  };
  const asesores = [...new Set(validas.map((v) => v.creadoPor))]
    .map((nombre) => ({ nombre, ...cifras(validas.filter((v) => v.creadoPor === nombre)) }))
    .sort((a, b) => b.total - a.total);
  return { ...cifras(validas), asesores };
}

/** "ELEX-2026-0007": cada emisor lleva su propio consecutivo por año. */
export const numeroVenta = (v: Pick<Venta, "emisor" | "anio" | "numero">) =>
  `${v.emisor === "elex" ? "ELEX" : "EGD"}-${v.anio}-${String(v.numero).padStart(4, "0")}`;

/** Para reconocer el mismo documento escrito con puntos, guiones o espacios. */
export const claveDocumento = (documento: string) => documento.toUpperCase().replace(/[^A-Z0-9]/g, "");

export const documentoCliente = (c: Pick<ClienteVenta, "tipoDoc" | "documento">) =>
  c.documento ? `${DOCUMENTOS.find((d) => d.value === c.tipoDoc)!.label} ${c.documento}` : "";

export const valorLinea = (l: Pick<LineaVenta, "cantidad" | "precio">) => l.cantidad * l.precio;

type Lineas = Pick<LineaVenta, "cantidad" | "precio">[];
const sumaLineas = (lineas: Lineas) => lineas.reduce((a, l) => a + valorLinea(l), 0);

/** El total es la suma de los precios (con IVA incluido) menos el descuento en pesos; la base y el IVA se separan de ahí. */
export function totalesVenta(lineas: Lineas, descuento = 0, iva = IVA) {
  const subtotal = sumaLineas(lineas);
  const total = subtotal - descuento;
  const base = Math.round(total / (1 + iva / 100));
  return { subtotal, descuento, total, base, iva: total - base };
}

/** El descuento escrito, en pesos. */
export const descuentoEnPesos = (v: Pick<VentaNueva, "descuento" | "descuentoEn"> & { lineas: Lineas }) =>
  v.descuentoEn === "porcentaje" ? Math.round((sumaLineas(v.lineas) * v.descuento) / 100) : v.descuento;

/** "Descuento (10 %)", con un decimal si no es exacto. */
export function nombreDescuento(t: { subtotal: number; descuento: number }) {
  const pct = Math.round((t.descuento / t.subtotal) * 1000) / 10;
  return pct ? `Descuento (${String(pct).replace(".", ",")} %)` : "Descuento";
}

export type EstadoVenta = "vendida" | "porfacturar" | "facturada" | "anulada";
export const ESTADOS_VENTA: Record<
  EstadoVenta,
  { nombre: string; tono: "neutral" | "accent" | "success" | "warning" | "danger" }
> = {
  vendida: { nombre: "Vendida", tono: "neutral" },
  porfacturar: { nombre: "Factura electrónica pendiente", tono: "warning" },
  facturada: { nombre: "Factura electrónica emitida", tono: "success" },
  anulada: { nombre: "Anulada", tono: "danger" },
};

export function estadoVenta(v: Pick<Venta, "anulada" | "electronica">): EstadoVenta {
  if (v.anulada) return "anulada";
  return ({ no: "vendida", pendiente: "porfacturar", emitida: "facturada" } as const)[v.electronica];
}

/** Último día de garantía: el mismo día, `meses` después; si ese mes es más corto, su último día. */
export function garantiaHasta(desde: string, meses: number): Date {
  const d = new Date(desde);
  const ultimo = new Date(d.getFullYear(), d.getMonth() + meses + 1, 0).getDate();
  return new Date(d.getFullYear(), d.getMonth() + meses, Math.min(d.getDate(), ultimo));
}

/** "Garantía: 12 meses, hasta el 28 dic 2027" · vacío si no se definió. */
export const textoGarantia = (l: Pick<LineaVenta, "garantia">, desde: string) =>
  l.garantia
    ? `Garantía: ${l.garantia} ${l.garantia === 1 ? "mes" : "meses"}, hasta el ${fecha(garantiaHasta(desde, l.garantia).toISOString())}`
    : "";

/** Mensaje de WhatsApp para el cliente. */
export const resumenVenta = (v: Venta) =>
  [
    `Comprobante de venta ${numeroVenta(v)} · Esgode`,
    ...v.lineas.flatMap((l) => [
      `${l.cantidad} × ${l.descripcion}: ${cop(valorLinea(l))}`,
      ...(l.garantia ? [textoGarantia(l, v.creadoEn)] : []),
    ]),
    ...(v.descuento ? [`${nombreDescuento(totalesVenta(v.lineas, v.descuento))}: -${cop(v.descuento)}`] : []),
    `Total: ${cop(v.total)}${v.sinIva ? "" : " (IVA incluido)"}`,
    ...(porCobrar(v) ? ["Pendiente de pago."] : []),
    "Gracias por tu compra.",
  ].join("\n");

/* ---------- Validación ---------- */

export const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Una fecha que existe, desde 1900 y no futura. */
export function nacimientoValido(f: string, hoy = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f)) return false;
  const d = new Date(`${f}T00:00:00Z`);
  return !isNaN(+d) && d.toISOString().startsWith(f) && f >= "1900-01-01" && +d <= +hoy;
}

/** Errores de los datos del cliente, en la venta y en la base de clientes. */
export function erroresCliente(c: ClienteNuevo): Record<string, string> {
  const e: Record<string, string> = {};
  if (c.nombre.length < 3) e.nombre = "Escribe el nombre del cliente.";
  if (c.documento && !/^[A-Za-z0-9.-]{5,20}$/.test(c.documento)) e.documento = "Revisa el número del documento.";
  if (c.correo && !CORREO.test(c.correo)) e.correo = "Escribe un correo válido, por ejemplo nombre@correo.com.";
  if (c.nacimiento && !nacimientoValido(c.nacimiento)) e.nacimiento = "Revisa la fecha de nacimiento.";
  else if (c.nacimiento && !c.documento) e.documento = "Escribe el documento para guardar la fecha de nacimiento.";
  return e;
}

/** Errores por campo; cada uno dice cómo corregirlo. Los de una línea llevan su posición: `precio0`. */
export function erroresVenta(v: VentaNueva): Record<string, string> {
  const e: Record<string, string> = {};
  const vistos = new Set<string>();
  if (!v.lineas.length) e.lineas = "Agrega al menos un producto.";
  v.lineas.forEach((l, i) => {
    if (!l.descripcion) e[`descripcion${i}`] = "Escribe el producto.";
    if (!l.productoId && !l.categoria) e[`categoria${i}`] = "Escribe la categoría para agregarlo al catálogo.";
    l.imeis.forEach((imei, j) => {
      if (!imei) return;
      const malo = errorSerial(imei, l.identifica || undefined);
      if (malo) e[`imei${i}-${j}`] = malo;
      else if (partesSerial(imei).some((x) => vistos.has(x)))
        e[`imei${i}-${j}`] = "Este IMEI está repetido en la venta.";
      partesSerial(imei).forEach((x) => vistos.add(x));
    });
    if (!(l.cantidad >= 1 && l.cantidad <= 999)) e[`cantidad${i}`] = "Entre 1 y 999.";
    if (l.garantia > MAX_GARANTIA) e[`garantia${i}`] = `Hasta ${MAX_GARANTIA} meses.`;
    if (!(l.precio >= 1)) e[`precio${i}`] = "Escribe el precio en pesos.";
  });
  if (v.descuentoEn === "porcentaje" && v.descuento > 99) e.descuento = "Hasta 99 %.";
  else if (v.descuento && sumaLineas(v.lineas) && descuentoEnPesos(v) >= sumaLineas(v.lineas))
    e.descuento = "El descuento debe ser menor que el valor de la venta.";
  Object.assign(e, erroresCliente(v.cliente));
  if (!v.pago) e.pago = "Elige si el cliente ya pagó o queda pendiente.";
  if (v.electronica) {
    if (!v.cliente.documento) e.documento = "La factura electrónica necesita el documento del cliente.";
    if (!v.cliente.correo) e.correo = "La factura electrónica se envía a este correo.";
  }
  return e;
}

/* ---------- Limpieza ---------- */

const texto = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const entero = (v: unknown, max: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
};

export function limpiarCliente(v: ClienteNuevo): ClienteNuevo {
  const c = v ?? ({} as ClienteNuevo);
  const tipoDoc = DOCUMENTOS.find((d) => d.value === c.tipoDoc)?.value ?? "cc";
  return {
    nombre: texto(c.nombre, 120),
    tipoDoc,
    documento: texto(c.documento, 20),
    correo: texto(c.correo, 120),
    cel: texto(c.cel, 20),
    dir: texto(c.dir, 160),
    nacimiento: tipoDoc === "nit" ? "" : texto(c.nacimiento, 10), // una empresa no tiene
  };
}

/** Deja solo valores con la forma esperada; lo que falte lo dice erroresVenta. */
export function limpiarVenta(v: VentaNueva): VentaNueva {
  return {
    cliente: limpiarCliente(v?.cliente),
    lineas: (Array.isArray(v?.lineas) ? v.lineas : []).slice(0, MAX_LINEAS).map((l) => ({
      productoId: l?.productoId ? texto(l.productoId, 60) : null,
      varianteId: l?.varianteId ? texto(l.varianteId, 60) : null,
      tiendaId: l?.tiendaId ? texto(l.tiendaId, 60) : null,
      descripcion: texto(l?.descripcion, 120),
      detalle: texto(l?.detalle, 80),
      identifica: IDENTIFICAS.find((x) => x && x === l?.identifica),
      // Los vacíos se conservan para que los errores apunten al campo correcto; no se guardan.
      imeis: (Array.isArray(l?.imeis) ? l.imeis : []).slice(0, MAX_IMEIS).map(limpiarSerial),
      categoria: texto(l?.categoria, 400),
      marca: texto(l?.marca, 80),
      garantia: entero(l?.garantia, 999),
      cantidad: entero(l?.cantidad, 9999),
      precio: entero(l?.precio, 999_999_999),
    })),
    medio: MEDIOS.find((m) => m.value === v?.medio)?.value ?? "efectivo",
    pago: PAGOS.find((p) => p.value === v?.pago)?.value ?? "",
    descuento: entero(v?.descuento, 999_999_999),
    descuentoEn: v?.descuentoEn === "porcentaje" ? "porcentaje" : "pesos",
    sinIva: v?.sinIva === true,
    notas: texto(v?.notas, 300),
    electronica: v?.electronica === true,
  };
}

/* ---------- Catálogo ---------- */

const MARCA_GENERICA = "Genérica";
/** Para comparar nombres sin tildes, mayúsculas ni espacios de más. */
const clave = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");

export interface Catalogo {
  categorias: Categoria[];
  marcas: Marca[];
  productos: Pick<Producto, "id" | "categoriaIds" | "marcaId" | "nombre">[];
}

/**
 * Busca en el catálogo los productos escritos a mano y dice qué hay que crear
 * (categoría, marca o producto) para los que no están. Devuelve las líneas
 * como se guardan en la venta.
 */
export function resolverCatalogo(lineas: VentaNueva["lineas"], catalogo: Catalogo, nuevoId: () => string) {
  const nuevos = {
    categorias: [] as Categoria[],
    marcas: [] as Marca[],
    productos: [] as (Catalogo["productos"][number] & { precio: number; garantia: number })[],
  };
  const todas = () => [...catalogo.categorias, ...nuevos.categorias];
  /** Por nombre o por ruta («Tecnología › Celulares»); crea lo que falte. */
  function ubicarCategoria(texto: string): string {
    const partes = texto
      .split(SEPARADOR)
      .map((x) => x.trim().slice(0, 80))
      .filter(Boolean);
    const llamadas = todas().filter((x) => clave(x.nombre) === clave(texto));
    const directa = llamadas.find((x) => !x.padreId) ?? llamadas[0];
    if (directa) return directa.id;
    let padreId: string | null = null;
    for (const nombre of partes.length ? partes : [texto]) {
      const dentro: string | null = padreId;
      let c: Categoria | undefined = todas().find(
        (x) => (x.padreId ?? null) === dentro && clave(x.nombre) === clave(nombre),
      );
      if (!c) nuevos.categorias.push((c = { id: nuevoId(), nombre, padreId: dentro }));
      padreId = c.id;
    }
    return padreId!;
  }
  const guardadas = lineas.map(({ categoria, marca, ...l }): LineaVenta => {
    const linea = { ...l, imeis: l.imeis.filter(Boolean) };
    if (l.productoId) return linea;

    const categoriaId = ubicarCategoria(categoria);
    const ruta = ancestros(todas(), categoriaId).map((c) => c.id);

    const nombreMarca = marca || MARCA_GENERICA;
    // La marca es una sola en todo el catálogo, aunque se use en otra categoría.
    let m = [...catalogo.marcas, ...nuevos.marcas].find((x) => clave(x.nombre) === clave(nombreMarca));
    if (!m) nuevos.marcas.push((m = { id: nuevoId(), categoriaIds: [ruta[0]], nombre: nombreMarca }));
    const marcaId = m.id;

    // «Apple Cargador» con marca Apple queda como «Cargador»: el catálogo muestra la marca aparte.
    const conMarca = clave(l.descripcion).startsWith(clave(nombreMarca) + " ");
    const nombre = ((conMarca && l.descripcion.slice(nombreMarca.length).trim()) || l.descripcion).slice(0, 80);
    // El mismo nombre en dos subcategorías hermanas («Forro» de celular y de tablet) son dos productos.
    const iguales = [...catalogo.productos, ...nuevos.productos].filter(
      (x) =>
        x.marcaId === marcaId &&
        clave(x.nombre) === clave(nombre) &&
        x.categoriaIds.some((id) => ruta.includes(id) || ancestros(todas(), id).some((a) => a.id === categoriaId)),
    );
    let p = iguales.find((x) => x.categoriaIds.includes(categoriaId)) ?? iguales[0];
    if (!p) {
      const nuevo = {
        id: nuevoId(),
        categoriaIds: [categoriaId],
        marcaId,
        nombre,
        precio: l.precio,
        garantia: l.garantia,
      };
      nuevos.productos.push(nuevo);
      p = nuevo;
    }
    return {
      ...linea,
      productoId: p.id,
      descripcion: marca && !conMarca ? `${m.nombre} ${l.descripcion}` : l.descripcion,
    };
  });
  return { lineas: guardadas, nuevos };
}
