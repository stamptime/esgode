import { describe, expect, it } from "vitest";
import { erroresFicha, erroresRegistro, limpiarFicha, limpiarUsuario } from "@/lib/usuarios";

describe("ficha del usuario", () => {
  it("es opcional y guarda la cédula solo con números", () => {
    expect(erroresFicha(limpiarFicha({}))).toEqual({});
    expect(limpiarFicha({ cedula: " 1.118.222-333 " }).cedula).toBe("1118222333");
  });
  it("señala lo que no sirve", () => {
    const f = limpiarFicha({ cedula: "abc", correo: "sin-arroba", nacimiento: "2990-01-01" });
    expect(Object.keys(erroresFicha(f))).toEqual(["cedula", "correo", "nacimiento"]);
  });
});

describe("registro con link", () => {
  const datos = {
    nombre: "Laura Pérez",
    clave: "clave-larga",
    repetida: "clave-larga",
    ficha: { cedula: "1118222333", correo: "laura@correo.com", direccion: "Calle 1", nacimiento: "1995-07-15" },
  };
  it("pide todos los datos y que las contraseñas coincidan", () => {
    expect(erroresRegistro(datos)).toEqual({});
    expect(Object.keys(erroresRegistro({ ...datos, repetida: "otra" }))).toEqual(["repetida"]);
    expect(Object.keys(erroresRegistro({ ...datos, ficha: limpiarFicha({}) }))).toEqual([
      "cedula",
      "correo",
      "direccion",
      "nacimiento",
    ]);
  });
});

it("al ingresar, la cédula vale con puntos o espacios y los usuarios anteriores siguen igual", () => {
  expect(limpiarUsuario(" 1.118.222 333 ")).toBe("1118222333");
  expect(limpiarUsuario("Esmer.Gomez")).toBe("esmer.gomez");
});
