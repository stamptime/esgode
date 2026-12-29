import { ACREEDORES, ELEX, ACREEDOR } from "./contratos";
import { cop } from "./formato";
import type { Acreedor, LineaVenta, MedioPago, TipoDocumento, Venta, VentaNueva } from "./types";

// Reglas de las ventas que comparten el formulario, el comprobante, el registro
// y el servidor. El comprobante es interno: no reemplaza la factura electrónica
// de la DIAN; si el cliente la pide, la venta queda marcada como pendiente.

/** Los precios incluyen IVA; la tarifa se guarda con cada venta. */
export const IVA = 19;
export const MAX_LINEAS = 20;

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

/** "ELEX-2026-0007": cada emisor lleva su propio consecutivo por año. */
export const numeroVenta = (v: Pick<Venta, "emisor" | "anio" | "numero">) =>
  `${v.emisor === "elex" ? "ELEX" : "EGD"}-${v.anio}-${String(v.numero).padStart(4, "0")}`;

export const documentoCliente = (c: VentaNueva["cliente"]) =>
  c.documento ? `${DOCUMENTOS.find((d) => d.value === c.tipoDoc)!.label} ${c.documento}` : "";

export const valorLinea = (l: Pick<LineaVenta, "cantidad" | "precio">) => l.cantidad * l.precio;

/** El total es la suma de los precios (con IVA incluido); la base y el IVA se separan de ahí. */
export function totalesVenta(lineas: Pick<LineaVenta, "cantidad" | "precio">[], iva = IVA) {
  const total = lineas.reduce((a, l) => a + valorLinea(l), 0);
  const base = Math.round(total / (1 + iva / 100));
  return { total, base, iva: total - base };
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

/** Mensaje de WhatsApp para el cliente. */
export const resumenVenta = (v: Venta) =>
  [
    `Comprobante de venta ${numeroVenta(v)} · Esgode`,
    ...v.lineas.map((l) => `${l.cantidad} × ${l.descripcion}: ${cop(valorLinea(l))}`),
    `Total: ${cop(v.total)} (IVA incluido)`,
    "Gracias por tu compra.",
  ].join("\n");

/* ---------- Validación ---------- */

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Errores por campo; cada uno dice cómo corregirlo. Los de una línea llevan su posición: `precio0`. */
export function erroresVenta(v: VentaNueva): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.emisor) e.emisor = "Elige quién vende.";
  if (!v.lineas.length) e.lineas = "Agrega al menos un producto.";
  v.lineas.forEach((l, i) => {
    if (!l.descripcion) e[`descripcion${i}`] = "Escribe el producto.";
    if (!(l.cantidad >= 1 && l.cantidad <= 999)) e[`cantidad${i}`] = "Entre 1 y 999.";
    if (!(l.precio >= 1)) e[`precio${i}`] = "Escribe el precio en pesos.";
  });
  if (v.cliente.nombre.length < 3) e.nombre = "Escribe el nombre del cliente.";
  const doc = v.cliente.documento;
  if (doc && !/^[A-Za-z0-9.-]{5,20}$/.test(doc)) e.documento = "Revisa el número del documento.";
  if (v.cliente.correo && !CORREO.test(v.cliente.correo))
    e.correo = "Escribe un correo válido, por ejemplo nombre@correo.com.";
  if (v.electronica) {
    if (!doc) e.documento = "La factura electrónica necesita el documento del cliente.";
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

/** Deja solo valores con la forma esperada; lo que falte lo dice erroresVenta. */
export function limpiarVenta(v: VentaNueva): VentaNueva {
  const c = v?.cliente ?? ({} as VentaNueva["cliente"]);
  return {
    emisor: (["elex", "esmer"] as const).find((x) => x === v?.emisor) ?? null,
    cliente: {
      nombre: texto(c.nombre, 120),
      tipoDoc: DOCUMENTOS.find((d) => d.value === c.tipoDoc)?.value ?? "cc",
      documento: texto(c.documento, 20),
      correo: texto(c.correo, 120),
      cel: texto(c.cel, 20),
      dir: texto(c.dir, 160),
    },
    lineas: (Array.isArray(v?.lineas) ? v.lineas : []).slice(0, MAX_LINEAS).map((l) => ({
      productoId: l?.productoId ? texto(l.productoId, 60) : null,
      descripcion: texto(l?.descripcion, 120),
      detalle: texto(l?.detalle, 80),
      cantidad: entero(l?.cantidad, 9999),
      precio: entero(l?.precio, 999_999_999),
    })),
    medio: MEDIOS.find((m) => m.value === v?.medio)?.value ?? "efectivo",
    notas: texto(v?.notas, 300),
    electronica: v?.electronica === true,
  };
}
