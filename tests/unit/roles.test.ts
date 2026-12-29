import { describe, expect, it } from "vitest";
import { ADMIN, CALCULADORA, CONTRATOS, ROL, ROLES, SOLO_SUYAS, SUPERVISION, VENTAS, inicioDe } from "@/lib/roles";

describe("roles", () => {
  it("cada rol entra solo a lo suyo", () => {
    const tabla = Object.fromEntries(
      ROLES.map((r) => [
        r,
        [ADMIN, CONTRATOS, CALCULADORA, VENTAS, SUPERVISION, SOLO_SUYAS].map((l) => +l.includes(r)).join(""),
      ]),
    );
    // admin · contratos · calculadora · ventas · supervisión · solo las suyas
    expect(tabla).toEqual({
      asesor: "000101",
      ejecutivo: "001101",
      coordinador: "000110",
      staff: "011100",
      admin: "111110",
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
