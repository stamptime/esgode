import { describe, expect, it } from "vitest";
import { conHijas, cotizaEn, enArbol, rutaDe } from "@/lib/categorias";
import { resolverCatalogo, type Catalogo } from "@/lib/ventas";

const categorias = [
  { id: "tec", nombre: "Tecnología", padreId: null },
  { id: "acc", nombre: "Accesorios" },
  { id: "cel", nombre: "Celulares", padreId: "tec" },
  { id: "tab", nombre: "Tablets", padreId: "tec" },
  { id: "gama", nombre: "Gama alta", padreId: "cel" },
];

describe("árbol de categorías", () => {
  it("arma la ruta, lo que tiene adentro y el orden", () => {
    expect(rutaDe(categorias, "gama")).toBe("Tecnología › Celulares › Gama alta");
    expect(rutaDe(categorias, "no-existe")).toBe("");
    expect([...conHijas(categorias, "tec")].sort()).toEqual(["cel", "gama", "tab", "tec"]);
    expect(enArbol(categorias).map((c) => c.id)).toEqual(["tec", "cel", "gama", "tab", "acc"]);
  });
  it("un ciclo en los datos no la deja colgada", () => {
    const ciclo = [
      { id: "a", nombre: "A", padreId: "b" },
      { id: "b", nombre: "B", padreId: "a" },
    ];
    expect(rutaDe(ciclo, "a")).toBe("B › A");
  });
});

describe("producto nuevo dentro de una subcategoría", () => {
  const catalogo: Catalogo = {
    categorias,
    marcas: [{ id: "sam", categoriaIds: ["tec"], nombre: "Samsung" }],
    productos: [{ id: "forro", categoriaIds: ["cel"], marcaId: "sam", nombre: "Forro" }],
  };
  const resolver = (categoria: string, descripcion = "A55", marca = "samsung") => {
    let n = 0;
    const l = { productoId: null, descripcion, detalle: "", imeis: [], cantidad: 1, precio: 1, garantia: 0 };
    return resolverCatalogo([{ ...l, categoria, marca }], catalogo, () => `n${++n}`);
  };
  it("ubica la categoría por ruta o por nombre y reutiliza la marca", () => {
    for (const texto of ["Tecnología › Celulares", "celulares"]) {
      const { nuevos } = resolver(texto);
      expect(nuevos.categorias).toEqual([]);
      expect(nuevos.marcas).toEqual([]);
      expect(nuevos.productos[0]).toMatchObject({ categoriaIds: ["cel"], marcaId: "sam" });
    }
  });
  it("crea solo lo que falta de la ruta, y la marca en la principal", () => {
    const { nuevos } = resolver("Tecnología › Relojes", "Reloj X", "Casio");
    expect(nuevos.categorias).toEqual([{ id: "n1", nombre: "Relojes", padreId: "tec" }]);
    expect(nuevos.marcas).toEqual([{ id: "n2", nombre: "Casio", categoriaIds: ["tec"] }]);
  });
  it("el mismo nombre en otra subcategoría es otro producto; en la que la contiene, el mismo", () => {
    expect(resolver("Tablets", "Forro").nuevos.productos).toHaveLength(1);
    expect(resolver("Tecnología", "Forro").lineas[0].productoId).toBe("forro");
  });
  it("una marca que ya existe en otra categoría no se duplica", () => {
    const { nuevos } = resolver("Accesorios", "Cargador");
    expect(nuevos.marcas).toEqual([]);
    expect(nuevos.productos[0]).toMatchObject({ categoriaIds: ["acc"], marcaId: "sam" });
  });
});

describe("dónde se cotiza un producto", () => {
  it("en la categoría con tasas más cercana de cada una de las suyas", () => {
    const en = (ids: string[], ...tasas: string[]) => [...cotizaEn(categorias, ids, new Set(tasas))];
    expect(en(["gama"], "tec")).toEqual(["tec"]);
    expect(en(["tab"], "tec", "tab")).toEqual(["tab"]);
    expect(en(["cel", "acc"], "tec", "acc")).toEqual(["tec", "acc"]);
    expect(en(["acc"], "tec")).toEqual([]);
  });
});
