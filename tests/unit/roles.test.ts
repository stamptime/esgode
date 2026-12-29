import { describe, expect, it } from "vitest";
import {
  ADMIN,
  CALCULADORA,
  CONTRATOS,
  INVENTARIO,
  ROL,
  ROLES,
  SOLO_SUYAS,
  SUPERVISION,
  VENTAS,
  inicioDe,
} from "@/lib/roles";

describe("roles", () => {
  it("cada rol entra solo a lo suyo", () => {
    const tabla = Object.fromEntries(
      ROLES.map((r) => [
        r,
        [ADMIN, CONTRATOS, CALCULADORA, VENTAS, SUPERVISION, SOLO_SUYAS, INVENTARIO]
          .map((l) => +l.includes(r))
          .join(""),
      ]),
    );
    // admin · contratos · calculadora · ventas · supervisión · solo las suyas · inventario
    expect(tabla).toEqual({
      asesor: "0001010",
      ejecutivo: "0011010",
      coordinador: "0001101",
      staff: "0111001",
      admin: "1111101",
    });
    expect(ROLES.length).toBe(Object.keys(ROL).length);
  });
  it("cada uno empieza en una pantalla que puede abrir", () => {
    expect(ROLES.map(inicioDe)).toEqual([
      "/ventas",
      "/calculadora",
      "/admin/dashboard",
      "/calculadora",
      "/admin/dashboard",
    ]);
  });
});
