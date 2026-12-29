import { describe, expect, it } from "vitest";
import { erroresVenta, estadoVenta, limpiarVenta, numeroVenta, totalesVenta } from "@/lib/ventas";
import type { VentaNueva } from "@/lib/types";

const venta = (parche: Partial<VentaNueva> = {}): VentaNueva => ({
  emisor: "elex",
  cliente: { nombre: "Laura Pérez", tipoDoc: "cc", documento: "", correo: "", cel: "", dir: "" },
  lineas: [{ productoId: null, descripcion: "Cargador", detalle: "", cantidad: 2, precio: 59_500 }],
  medio: "efectivo",
  notas: "",
  electronica: false,
  ...parche,
});

describe("totales", () => {
  it("separan la base y el IVA de un precio que ya lo incluye", () => {
    expect(totalesVenta(venta().lineas)).toEqual({ total: 119_000, base: 100_000, iva: 19_000 });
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
  it("exige emisor, productos, cantidad y precio", () => {
    expect(Object.keys(erroresVenta(venta({ emisor: null, lineas: [] })))).toEqual(["emisor", "lineas"]);
    const l = { productoId: null, descripcion: "", detalle: "", cantidad: 0, precio: 0 };
    expect(Object.keys(erroresVenta(venta({ lineas: [l] })))).toEqual(["descripcion0", "cantidad0", "precio0"]);
  });
  it("limpia lo que llega con otra forma sin dejar pasar valores negativos", () => {
    const sucia = {
      emisor: "otro",
      lineas: [{ descripcion: " Cable ", cantidad: -2, precio: "x" }],
      electronica: "sí",
    } as unknown as VentaNueva;
    const v = limpiarVenta(sucia);
    expect(v.emisor).toBeNull();
    expect(v.electronica).toBe(false);
    expect(v.lineas[0]).toEqual({ productoId: null, descripcion: "Cable", detalle: "", cantidad: 0, precio: 0 });
  });
});
