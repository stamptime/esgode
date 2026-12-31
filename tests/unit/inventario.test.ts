import { describe, expect, it } from "vitest";
import {
  buscarVariantes,
  combinaciones,
  diferenciaConteo,
  disponibles,
  errorSerial,
  errorSeriales,
  erroresProducto,
  estadoStock,
  leerCodigo,
  limpiarProducto,
  nombreVariante,
  enTienda,
  salidasDeVenta,
  atributosConocidos,
  cumpleAtributos,
  mismosAtributos,
  separarSeriales,
  textoSeriales,
  valoresDe,
} from "@/lib/inventario";
import type { ProductoNuevo, Variante } from "@/lib/types";

const A = "351234567890123";
const B = "351234567890124";
const v = (id: string, parche: Partial<Variante> = {}) =>
  ({
    id,
    tipo: "producto",
    identifica: "",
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
  it("exige lo que lleva el producto: IMEI, serial o ambos", () => {
    const acepta = (s: string) => (["imei", "serial", "ambos"] as const).filter((x) => !errorSerial(s, x));
    expect(acepta(A)).toEqual(["imei", "serial", "ambos"]);
    expect(acepta("C02XK1ABJG5H")).toEqual(["serial", "ambos"]);
    expect(acepta("20481234")).toEqual(["serial", "ambos"]); // hay seriales solo de números
    expect(acepta(A.slice(1))).toEqual(["serial"]); // un IMEI al que le falta un dígito
    expect(acepta(`${A}/C02XK1`)).toEqual(["serial", "ambos"]);
    expect(acepta("123")).toEqual([]);
  });
  it("recibe una lista pegada y quita los repetidos", () => {
    expect(separarSeriales(`${A}\n${B}, ${A}  c02-xk1`)).toEqual([A, B, "C02XK1"]);
    expect(textoSeriales([A])).toBe(`IMEI: ${A}`);
    expect(textoSeriales(["C02XK1"])).toBe("Serial: C02XK1");
    expect(textoSeriales([A, "C02XK1"])).toMatch(/^IMEI o serial:/);
  });
});

describe("un equipo con varios IMEI", () => {
  const AB = `${A}/${B}`;
  it("se guarda junto y se valida cada IMEI", () => {
    expect(separarSeriales(`${A} / ${B}\n356000000000011`)).toEqual([AB, "356000000000011"]);
    expect(errorSerial(AB)).toBe("");
    expect(errorSerial(`${A}/123`, "imei")).toMatch(/15 dígitos/);
    expect(errorSerial(`${A}/${A}`)).toMatch(/dos veces/);
    expect(errorSeriales([AB, B])).toMatch(/repetido/);
    expect(textoSeriales([AB])).toBe(`IMEI: ${A} / ${B}`);
  });
  it("cualquiera de sus IMEI lo identifica, también al contar", () => {
    const lista = [{ producto: "Fono", variante: "", sku: "ESG-1", codigo: "", seriales: [AB] }];
    expect(leerCodigo(lista, B)).toEqual({ variante: lista[0], serial: AB });
    expect(diferenciaConteo({ contado: 1, esperado: 1, seriales: [B], esperados: [AB] })).toEqual({
      cantidad: 0,
      faltan: [],
      sobran: [],
    });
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
    expect(salidasDeVenta(lineas, todas, "centro")).toEqual([
      { varianteId: "cel", tiendaId: "centro", cantidad: 2 },
      { varianteId: "forro", tiendaId: "centro", cantidad: 5 },
    ]);
    // Lo que sale de otra tienda va aparte, también los componentes de un combo.
    const deNorte = lineas.map((l, i) => (i ? l : { ...l, tiendaId: "norte" }));
    expect(salidasDeVenta(deNorte, todas, "centro")).toEqual([
      { varianteId: "cel", tiendaId: "norte", cantidad: 2 },
      { varianteId: "forro", tiendaId: "centro", cantidad: 1 },
      { varianteId: "forro", tiendaId: "norte", cantidad: 4 },
    ]);
  });
  it("enTienda deja lo de una sola tienda; sin tienda, el total", () => {
    const x = v("x", { existencias: 3, seriales: [A, B], stock: [{ tiendaId: "norte", cantidad: 1, seriales: [B] }] });
    expect(enTienda(x, "norte")).toMatchObject({ existencias: 1, seriales: [B] });
    expect(enTienda(x, "sur")).toMatchObject({ existencias: 0, seriales: [] });
    expect(enTienda(x, "")).toBe(x);
  });
  it("avisa lo agotado, lo que se acaba y lo que no cuadra", () => {
    expect(estadoStock(v("x", { existencias: 0 }))).toBe("agotado");
    expect(estadoStock(v("x", { existencias: 2, minimo: 2 }))).toBe("bajo");
    expect(estadoStock(v("x", { existencias: 2 }))).toBe("normal");
    expect(estadoStock(v("x", { existencias: -1 }))).toBe("revisar");
    expect(estadoStock(v("x", { existencias: 2, identifica: "imei", seriales: [A] }))).toBe("revisar");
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
    identifica: "imei",
    variantes: [
      { atributos: { Color: "Negro" }, precio: 0, codigo: "", minimo: 1, cantidad: 9, seriales: [A], costo: null },
    ],
    componentes: [],
  };
  it("con IMEI, la cantidad es la de los seriales", () => {
    const p = limpiarProducto(base);
    // Con reparto, el total es la suma de las tiendas y las vacías no cuentan.
    const reparto = [
      { tiendaId: "a", cantidad: 3, seriales: [] },
      { tiendaId: "b", cantidad: 2, seriales: [] },
      { tiendaId: "c", cantidad: 0, seriales: [] },
    ];
    const [r] = limpiarProducto({ ...base, identifica: "", variantes: [{ ...base.variantes[0], reparto }] }).variantes;
    expect([r.cantidad, r.reparto?.map((x) => x.tiendaId)]).toEqual([5, ["a", "b"]]);
    // El mismo IMEI en dos tiendas es un error.
    const doble = ["a", "b"].map((tiendaId) => ({ tiendaId, cantidad: 1, seriales: [A] }));
    const q = limpiarProducto({ ...base, identifica: "imei", variantes: [{ ...base.variantes[0], reparto: doble }] });
    expect(Object.keys(erroresProducto(q))).toContain("seriales0");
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
  it("un producto se registra sin precio ni unidades; un servicio sí lleva precio", () => {
    const p = limpiarProducto({ ...base, precio: 0, variantes: [{ ...base.variantes[0], cantidad: 0, seriales: [] }] });
    expect([p.variantes[0].cantidad, erroresProducto(p)]).toEqual([0, {}]);
    expect(Object.keys(erroresProducto(limpiarProducto({ ...base, precio: 0, tipo: "servicio" })))).toEqual(["precio"]);
  });
  it("un servicio no lleva existencias y un combo necesita componentes", () => {
    const s = limpiarProducto({ ...base, tipo: "servicio" });
    expect([s.identifica, s.variantes.length, s.variantes[0].cantidad]).toEqual(["", 1, 0]);
    expect(Object.keys(erroresProducto(limpiarProducto({ ...base, tipo: "combo" })))).toEqual(["componentes"]);
  });
});

describe("filtro por variante", () => {
  const lista: { atributos: Record<string, string> }[] = [
    { atributos: { Almacenamiento: "1 TB", Color: "Negro", Estado: "Usado" } },
    { atributos: { Almacenamiento: "256 GB", Color: "negro", Estado: "Nuevo" } },
    { atributos: { Almacenamiento: "64 GB", Color: "Burgundy" } },
  ];
  it("ofrece lo que hay, sin repetir y en orden", () => {
    const [color, memoria, estado] = valoresDe(lista);
    expect(color.valores.map((x) => x.nombre)).toEqual(["Negro", "Burgundy"]);
    expect(memoria.valores.map((x) => x.nombre)).toEqual(["64 GB", "256 GB", "1 TB"]);
    expect(estado.valores.map((x) => x.clave)).toEqual(["nuevo", "usado"]);
  });
  it("lo que se escribió en un producto se ofrece en los demás", () => {
    const conocidos = atributosConocidos([...lista, { atributos: { Material: "Cuero" } }]);
    const de = (n: string) => conocidos.find((a) => a.nombre === n)?.valores;
    expect(de("Color")?.at(-1)).toBe("Burgundy");
    expect(de("Color")?.filter((x) => x.toLowerCase() === "negro")).toEqual(["Negro"]);
    expect(de("Material")).toEqual(["Cuero"]);
  });
  it("reconoce la misma variante aunque cambie el orden o la escritura", () => {
    expect(mismosAtributos({ Color: "Negro", Estado: "Usado" }, { Estado: "usado", Color: "negro" })).toBe(true);
    expect(mismosAtributos({ Color: "Negro" }, { Color: "Negro", Estado: "Usado" })).toBe(false);
  });
  it("suma valores del mismo atributo y cruza los distintos", () => {
    const cuantas = (e: Record<string, string[]>) => lista.filter((v) => cumpleAtributos(v, e)).length;
    expect(cuantas({ Color: ["negro"] })).toBe(2);
    expect(cuantas({ Color: ["negro", "burgundy"] })).toBe(3);
    expect(cuantas({ Color: ["negro"], Estado: ["usado"] })).toBe(1);
    expect(cuantas({ Estado: [] })).toBe(3);
  });
});
