import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { entrar } from "./ayudas";

// Link de registro: administración define el rol; sirve una sola vez y se puede anular.

async function generar(admin: Page, rol: string): Promise<string> {
  const panel = admin.getByRole("region", { name: "Link de registro" });
  await panel.getByRole("radio", { name: rol }).click();
  await panel.getByRole("button", { name: "Generar link" }).click();
  const campo = panel.getByLabel(`Link para ${rol}`);
  await expect(campo).toHaveValue(/\/registro#[\w-]{43}$/);
  return campo.inputValue();
}

test("una persona crea su cuenta con el link y el link no vuelve a servir", async ({ browser }) => {
  const clave = randomBytes(12).toString("base64url");
  const admin = await entrar(browser, "admin");
  await admin.goto("/admin/usuarios");
  const link = await generar(admin, "Asesor de ventas");

  const persona = await (await browser.newContext()).newPage();
  await persona.goto(link);
  await expect(persona.getByText("Tu rol será Asesor de ventas")).toBeVisible();
  const campo = (n: string) => persona.getByLabel(n, { exact: true });
  const crear = persona.getByRole("button", { name: "Crear cuenta" });
  await crear.click();
  await expect(persona.getByText("Escribe tu cédula.")).toBeVisible();
  await campo("Nombre y apellido").fill("Registro de pruebas");
  await campo("Cédula").fill("1.118.444.555");
  await campo("Fecha de cumpleaños").fill("1998-02-10");
  await campo("Correo").fill("registro@correo.com");
  await campo("Dirección").fill("Carrera 5 # 8-10");
  await campo("Contraseña").fill(clave);
  await campo("Repite la contraseña").fill(clave);
  // Un usuario ocupado no gasta el link.
  await campo("Usuario").fill("prueba.e2e");
  await crear.click();
  await expect(persona.getByText(/Ese usuario ya existe/)).toBeVisible();
  await campo("Usuario").fill("prueba.registro");
  await crear.click();
  await persona.waitForURL(/\/ventas$/);
  await expect(persona.getByText("Registro de pruebas")).toBeVisible();
  await persona.context().close();

  const otra = await (await browser.newContext()).newPage();
  await otra.goto(link);
  await expect(otra.getByText("Este link ya se usó o venció.")).toBeVisible();
  await expect(otra.getByRole("button", { name: "Crear cuenta" })).toHaveCount(0);

  // Anulado antes de usarse, tampoco sirve.
  await admin.reload();
  const anulado = await generar(admin, "Staff");
  await admin.getByRole("button", { name: "Anular link" }).first().click(); // el más reciente va primero
  await expect(admin.getByLabel("Link para Staff")).toHaveCount(0);
  await otra.goto("about:blank");
  await otra.goto(anulado);
  await expect(otra.getByText("Este link ya se usó o venció.")).toBeVisible();
  await otra.context().close();

  await admin.getByRole("row", { name: /prueba\.registro/ }).click();
  await expect(admin.getByRole("row", { name: /prueba\.registro/ })).toContainText("Asesor de ventas");
  await expect(admin.getByRole("textbox", { name: "Cédula", exact: true })).toHaveValue("1118444555");
  await expect(admin.getByRole("textbox", { name: "Dirección" })).toHaveValue("Carrera 5 # 8-10");
  await admin.context().close();
});
