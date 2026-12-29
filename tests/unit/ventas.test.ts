import { describe, expect, it } from "vitest";
import {
  claveDocumento,
  descuentoEnPesos,
  erroresVenta,
  garantiaHasta,
  textoGarantia,
  estadoVenta,
  limpiarVenta,
  nacimientoValido,
  nombreDescuento,
  numeroVenta,
  porCobrar,
  resolverCatalogo,
  resumenPagos,
  totalesVenta,
} from "@/lib/ventas";
import type { LineaNueva, VentaNueva } from "@/lib/types";

const linea = (parche: Partial<LineaNueva> = {}): LineaNueva => ({
  productoId: null,
  descripcion: "Cargador",
  detalle: "",
  imeis: [],
  garantia: 0,
  categoria: "Accesorios",
  marca: "",
  cantidad: 2,
  precio: 59_500,
  ...parche,
});

const venta = (parche: Partial<VentaNueva> = {}): VentaNueva => ({
  cliente: { nombre: "Laura Pérez", tipoDoc: "cc", documento: "", correo: "", cel: "", dir: "", nacimiento: "" },
  lineas: [linea()],
  medio: "efectivo",
  pago: "pagada",
  descuento: 0,
  descuentoEn: "pesos",
  sinIva: false,
  notas: "",
  electronica: false,
  ...parche,
});

describe("totales", () => {
  it("separan la base y el IVA de un precio que ya lo incluye", () => {
    expect(totalesVenta(venta().lineas)).toMatchObject({ total: 119_000, base: 100_000, iva: 19_000 });
  });
  it("el descuento, en pesos o en %, se resta antes de separar el IVA", () => {
    const en = (descuento: number, descuentoEn: VentaNueva["descuentoEn"]) => venta({ descuento, descuentoEn });
    expect(descuentoEnPesos(en(10, "porcentaje"))).toBe(11_900);
    expect(descuentoEnPesos(en(10, "pesos"))).toBe(10);
    const t = totalesVenta(venta().lineas, 11_900);
    expect(t).toEqual({ subtotal: 119_000, descuento: 11_900, total: 107_100, base: 90_000, iva: 17_100 });
    expect(nombreDescuento(t)).toBe("Descuento (10 %)");
    expect(nombreDescuento({ subtotal: 119_000, descuento: 10_000 })).toBe("Descuento (8,4 %)");
  });
  it("el descuento no puede dejar la venta en cero", () => {
    expect(erroresVenta(venta({ descuento: 118_999 }))).toEqual({});
    expect(erroresVenta(venta({ descuento: 119_000 }))).toHaveProperty("descuento");
    expect(erroresVenta(venta({ descuento: 100, descuentoEn: "porcentaje" }))).toHaveProperty("descuento");
    expect(limpiarVenta({ ...venta(), descuento: -5 }).descuento).toBe(0);
  });
  it("base más IVA siempre da el total, aunque haya redondeo", () => {
    for (const precio of [1, 99, 1_899_901, 3_333_333]) {
      const t = totalesVenta([{ cantidad: 3, precio }]);
      expect(t.base + t.iva).toBe(precio * 3);
    }
  });
});

describe("número y estado", () => {
  it("cada emisor lleva su prefijo", () => {
    expect(numeroVenta({ emisor: "elex", anio: 2026, numero: 7 })).toBe("ELEX-2026-0007");
    expect(numeroVenta({ emisor: "esmer", anio: 2027, numero: 12345 })).toBe("EGD-2027-12345");
  });
  it("la anulación pesa más que la factura electrónica", () => {
    expect(estadoVenta({ anulada: false, electronica: "pendiente" })).toBe("porfacturar");
    expect(estadoVenta({ anulada: true, electronica: "pendiente" })).toBe("anulada");
  });
});

describe("validación", () => {
  it("basta el nombre del cliente si no pide factura electrónica", () => {
    expect(erroresVenta(venta())).toEqual({});
  });
  it("con factura electrónica exige documento y correo", () => {
    expect(Object.keys(erroresVenta(venta({ electronica: true })))).toEqual(["documento", "correo"]);
  });
  it("exige productos, cantidad y precio", () => {
    expect(Object.keys(erroresVenta(venta({ lineas: [] })))).toEqual(["lineas"]);
    const l = linea({ descripcion: "", categoria: "", cantidad: 0, precio: 0 });
    expect(Object.keys(erroresVenta(venta({ lineas: [l] })))).toEqual([
      "descripcion0",
      "categoria0",
      "cantidad0",
      "precio0",
    ]);
  });
  it("limpia lo que llega con otra forma sin dejar pasar valores negativos", () => {
    const sucia = {
      lineas: [{ descripcion: " Cable ", cantidad: -2, precio: "x" }],
      electronica: "sí",
    } as unknown as VentaNueva;
    const v = limpiarVenta(sucia);
    expect(v.electronica).toBe(false);
    expect(v.lineas[0]).toEqual(
      linea({ varianteId: null, tiendaId: null, descripcion: "Cable", categoria: "", cantidad: 0, precio: 0 }),
    );
  });
});

describe("IMEI", () => {
  const A = "351234567890123";
  it("acepta varios por producto y no exige los vacíos", () => {
    expect(erroresVenta(venta({ lineas: [linea({ imeis: [A, "", "351234567890124"] })] }))).toEqual({});
  });
  it("señala el campo incompleto o repetido, también entre productos", () => {
    const v = venta({ lineas: [linea({ imeis: ["", "123"] }), linea({ imeis: [A] }), linea({ imeis: [A] })] });
    expect(Object.keys(erroresVenta(v))).toEqual(["imei0-1", "imei2-0"]);
  });
});

describe("productos que no están en el catálogo", () => {
  const catalogo = {
    categorias: [{ id: "cel", nombre: "Teléfonos" }],
    marcas: [{ id: "ap", categoriaIds: ["cel"], nombre: "Apple" }],
    productos: [{ id: "ip15", categoriaIds: ["cel"], marcaId: "ap", nombre: "iPhone 15" }],
  };
  const ids = () => {
    let n = 0;
    return () => `n${++n}`;
  };
  it("crea categoría, marca y producto una sola vez aunque se repita en la venta", () => {
    const r = resolverCatalogo([linea({ garantia: 6 }), linea({ descripcion: "cargador " })], catalogo, ids());
    expect(r.nuevos.categorias.map((c) => c.nombre)).toEqual(["Accesorios"]);
    expect(r.nuevos.marcas.map((m) => m.nombre)).toEqual(["Genérica"]);
    expect(r.nuevos.productos).toEqual([
      { id: "n3", categoriaIds: ["n1"], marcaId: "n2", nombre: "Cargador", precio: 59_500, garantia: 6 },
    ]);
    expect(r.lineas.map((l) => l.productoId)).toEqual(["n3", "n3"]);
  });
  it("reconoce uno que ya existe sin importar tildes, mayúsculas ni la marca en el nombre", () => {
    const l = linea({ descripcion: "APPLE iphone 15", categoria: "telefonos", marca: "apple", imeis: ["", "1"] });
    const r = resolverCatalogo([l], catalogo, ids());
    expect(r.nuevos).toEqual({ categorias: [], marcas: [], productos: [] });
    expect(r.lineas[0]).toMatchObject({ productoId: "ip15", descripcion: "APPLE iphone 15", imeis: ["1"] });
  });
  it("los del catálogo no crean nada y la línea guardada no lleva categoría ni marca", () => {
    const r = resolverCatalogo([linea({ productoId: "ip15" })], catalogo, ids());
    expect(r.nuevos.productos).toEqual([]);
    expect(r.lineas[0]).not.toHaveProperty("categoria");
  });
});

describe("garantía", () => {
  const dia = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];
  it("vence el mismo día; si el mes es más corto, su último día", () => {
    expect(dia(garantiaHasta("2026-12-28T17:00:00.000Z", 12))).toEqual([2027, 12, 28]);
    expect(dia(garantiaHasta("2027-01-31T17:00:00.000Z", 1))).toEqual([2027, 2, 28]);
    expect(dia(garantiaHasta("2026-08-31T17:00:00.000Z", 6))).toEqual([2027, 2, 28]);
  });
  it("el comprobante la escribe en singular o plural y no menciona la que no se definió", () => {
    const en = "2026-12-28T17:00:00.000Z";
    expect(textoGarantia({ garantia: 1 }, en)).toBe("Garantía: 1 mes, hasta el 28 ene 2027");
    expect(textoGarantia({ garantia: 12 }, en)).toBe("Garantía: 12 meses, hasta el 28 dic 2027");
    expect(textoGarantia({}, en)).toBe("");
  });
  it("es opcional y tiene un máximo", () => {
    expect(erroresVenta(venta({ lineas: [linea()] }))).toEqual({});
    expect(Object.keys(erroresVenta(venta({ lineas: [linea({ garantia: 61 })] })))).toEqual(["garantia0"]);
  });
});

describe("pago", () => {
  const v = (total: number, pago: "pagada" | "pendiente", creadoPor = "Ana", anulada = false) => ({
    total,
    pago,
    creadoPor,
    anulada,
  });
  it("hay que decir si ya pagó; un valor desconocido no cuenta", () => {
    expect(Object.keys(erroresVenta(venta({ pago: "" })))).toEqual(["pago"]);
    expect(limpiarVenta({ ...venta(), pago: "otra" as never }).pago).toBe("");
  });
  it("una venta anulada no se cobra", () => {
    expect(porCobrar(v(1, "pendiente"))).toBe(true);
    expect(porCobrar(v(1, "pendiente", "Ana", true))).toBe(false);
    expect(porCobrar(v(1, "pagada"))).toBe(false);
  });
  it("el resumen separa pagado y pendiente, por asesor y sin las anuladas", () => {
    const r = resumenPagos([
      v(100, "pagada"),
      v(50, "pendiente"),
      v(300, "pendiente", "Luis"),
      v(999, "pagada", "Eva", true),
    ]);
    expect(r).toMatchObject({ ventas: 3, total: 450, pagado: 100, pendiente: 350, pendientes: 2 });
    expect(r.asesores.map((a) => [a.nombre, a.total, a.pendiente])).toEqual([
      ["Luis", 300, 300],
      ["Ana", 150, 50],
    ]);
  });
});

describe("cliente", () => {
  const con = (parche: Partial<VentaNueva["cliente"]>) => venta({ cliente: { ...venta().cliente, ...parche } });
  it("reconoce el mismo documento con puntos, guiones o espacios", () => {
    expect(claveDocumento("1.118.000-111 ")).toBe("1118000111");
    expect(claveDocumento("ab 12345")).toBe("AB12345");
  });
  it("la fecha de nacimiento existe, no es futura y necesita el documento", () => {
    const hoy = new Date("2026-12-28T12:00:00Z");
    for (const f of ["1990-05-03", "2000-02-29", "2026-12-28"]) expect(nacimientoValido(f, hoy)).toBe(true);
    for (const f of ["2026-12-29", "2001-02-29", "1899-12-31", "03/05/1990", ""])
      expect(nacimientoValido(f, hoy)).toBe(false);
    expect(erroresVenta(con({ documento: "1118000111", nacimiento: "1990-05-03" }))).toEqual({});
    expect(Object.keys(erroresVenta(con({ nacimiento: "1990-05-03" })))).toEqual(["documento"]);
    expect(Object.keys(erroresVenta(con({ documento: "1118000111", nacimiento: "2990-01-01" })))).toEqual([
      "nacimiento",
    ]);
  });
  it("una empresa no lleva fecha de nacimiento", () => {
    expect(limpiarVenta(con({ tipoDoc: "nit", nacimiento: "1990-05-03" })).cliente.nacimiento).toBe("");
  });
});
