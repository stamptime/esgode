import { describe, expect, it } from "vitest";
import {
  buscarVariantes,
  combinaciones,
  diferenciaConteo,
  disponibles,
  errorSerial,
  erroresProducto,
  estadoStock,
  leerCodigo,
  limpiarProducto,
  nombreVariante,
  salidasDeVenta,
  separarSeriales,
  textoSeriales,
} from "@/lib/inventario";
import type { ProductoNuevo, Variante } from "@/lib/types";

const A = "351234567890123";
const B = "351234567890124";
const v = (id: string, parche: Partial<Variante> = {}) =>
  ({
    id,
    tipo: "producto",
    serializado: false,
    existencias: 5,
    minimo: 0,
    seriales: [],
    componentes: [],
    ...parche,
  }) as Variante;

describe("variantes", () => {
  it("combina las características elegidas; sin ninguna queda una sola", () => {
    const c = combinaciones([
      { nombre: "Color", valores: ["Negro", "Azul"] },
      { nombre: "RAM", valores: [] },
      { nombre: "Almacenamiento", valores: ["128 GB", "256 GB"] },
    ]);
    expect(c.map(nombreVariante)).toEqual(["Negro · 128 GB", "Negro · 256 GB", "Azul · 128 GB", "Azul · 256 GB"]);
    expect(combinaciones([])).toEqual([{}]);
  });
});

describe("seriales", () => {
  it("un IMEI tiene 15 dígitos; con letras es un serial", () => {
    expect(errorSerial(A)).toBe("");
    expect(errorSerial("123")).not.toBe("");
    expect(errorSerial("C02XK1ABJG5H")).toBe("");
  });
  it("recibe una lista pegada y quita los repetidos", () => {
    expect(separarSeriales(`${A}\n${B}, ${A}  c02-xk1`)).toEqual([A, B, "C02XK1"]);
    expect(textoSeriales([A])).toBe(`IMEI: ${A}`);
    expect(textoSeriales([A, "C02XK1"])).toMatch(/^IMEI o serial:/);
  });
});

describe("búsqueda", () => {
  const lista = [
    { producto: "Samsung Galaxy A55", variante: "Azul", sku: "ESG-00001", codigo: "7701234", seriales: [A] },
    { producto: "Teléfono básico", variante: "", sku: "ESG-00002", codigo: "", seriales: [] },
  ];
  it("encuentra por palabras sueltas, sin tildes, o por IMEI", () => {
    expect(buscarVariantes(lista, "a55 azul")).toEqual([lista[0]]);
    expect(buscarVariantes(lista, "telefono")).toEqual([lista[1]]);
    expect(buscarVariantes(lista, "890123")).toEqual([lista[0]]);
  });
  it("un lector elige con el código o el IMEI exacto", () => {
    expect(leerCodigo(lista, A)).toEqual({ variante: lista[0], serial: A });
    expect(leerCodigo(lista, "esg-00002")).toEqual({ variante: lista[1] });
    expect(leerCodigo(lista, "77012")).toBeNull();
    expect(leerCodigo(lista, "")).toBeNull();
  });
});

describe("existencias", () => {
  const todas = new Map(
    [
      v("cel", { existencias: 3 }),
      v("forro", { existencias: 5 }),
      v("combo", {
        tipo: "combo",
        componentes: [
          { varianteId: "cel", cantidad: 1 },
          { varianteId: "forro", cantidad: 2 },
        ],
      }),
      v("arreglo", { tipo: "servicio" }),
    ].map((x) => [x.id, x]),
  );
  it("un combo alcanza hasta el componente más escaso y un servicio no se cuenta", () => {
    expect(disponibles(todas.get("combo")!, todas)).toBe(2);
    expect(disponibles(todas.get("arreglo")!, todas)).toBeNull();
  });
  it("una venta suma por variante lo suelto y lo que va en combos", () => {
    const lineas = [
      { varianteId: "combo", cantidad: 2 },
      { varianteId: "forro", cantidad: 1 },
      { varianteId: "arreglo", cantidad: 1 },
      { varianteId: null, cantidad: 1 },
    ];
    expect(salidasDeVenta(lineas, todas)).toEqual([
      { varianteId: "cel", cantidad: 2 },
      { varianteId: "forro", cantidad: 5 },
    ]);
  });
  it("avisa lo agotado, lo que se acaba y lo que no cuadra", () => {
    expect(estadoStock(v("x", { existencias: 0 }))).toBe("agotado");
    expect(estadoStock(v("x", { existencias: 2, minimo: 2 }))).toBe("bajo");
    expect(estadoStock(v("x", { existencias: 2 }))).toBe("normal");
    expect(estadoStock(v("x", { existencias: -1 }))).toBe("revisar");
    expect(estadoStock(v("x", { existencias: 2, serializado: true, seriales: [A] }))).toBe("revisar");
  });
  it("el conteo compara contra lo que había al contar", () => {
    expect(diferenciaConteo({ contado: 1, esperado: 2, seriales: ["N"], esperados: [A, B] })).toEqual({
      cantidad: -1,
      faltan: [A, B],
      sobran: ["N"],
    });
  });
});

describe("producto nuevo", () => {
  const base: ProductoNuevo = {
    tipo: "producto",
    nombre: "Galaxy A55",
    categoria: "Tecnología",
    marca: "Samsung",
    precio: 1_899_900,
    garantia: 12,
    serializado: true,
    variantes: [
      { atributos: { Color: "Negro" }, precio: 0, codigo: "", minimo: 1, cantidad: 9, seriales: [A], costo: null },
    ],
    componentes: [],
  };
  it("con IMEI, la cantidad es la de los seriales", () => {
    const p = limpiarProducto(base);
    expect(p.variantes[0].cantidad).toBe(1);
    expect(erroresProducto(p)).toEqual({});
  });
  it("no deja repetir un IMEI entre variantes", () => {
    const p = limpiarProducto({
      ...base,
      variantes: [base.variantes[0], { ...base.variantes[0], atributos: { Color: "Azul" } }],
    });
    expect(Object.keys(erroresProducto(p))).toEqual(["seriales1"]);
  });
  it("un servicio no lleva existencias y un combo necesita componentes", () => {
    const s = limpiarProducto({ ...base, tipo: "servicio" });
    expect([s.serializado, s.variantes.length, s.variantes[0].cantidad]).toEqual([false, 1, 0]);
    expect(Object.keys(erroresProducto(limpiarProducto({ ...base, tipo: "combo" })))).toEqual(["componentes"]);
  });
});
