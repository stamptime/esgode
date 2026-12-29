import { createHash, randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { expect, test, type Page } from "@playwright/test";
import { entrar } from "./ayudas";
import { cargarEntorno } from "./entorno";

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
  // Otra cuenta con esa cédula, creada a mano.
  await admin.getByRole("button", { name: "Nuevo usuario" }).click();
  await admin.getByRole("textbox", { name: "Nombre", exact: true }).fill("Registro de pruebas previo");
  await admin.getByRole("textbox", { name: "Contraseña" }).fill(clave);
  await admin.getByRole("button", { name: "Crear usuario" }).click();
  await expect(admin.getByText("Escribe la cédula: con ese número ingresa.")).toBeVisible();
  await admin.getByRole("textbox", { name: "Cédula", exact: true }).fill("1118444999");
  await admin.getByRole("button", { name: "Crear usuario" }).click();
  await expect(admin.getByRole("row", { name: /Registro de pruebas previo/ })).toContainText("1118444999");
  const link = await generar(admin, "Asesor de ventas");

  const persona = await (await browser.newContext()).newPage();
  await persona.goto(link);
  await expect(persona.getByText("Tu rol será Asesor de ventas")).toBeVisible();
  const campo = (n: string) => persona.getByLabel(n, { exact: true });
  const crear = persona.getByRole("button", { name: "Crear cuenta" });
  await crear.click();
  await expect(persona.getByText("Escribe tu cédula.")).toBeVisible();
  await campo("Nombre y apellido").fill("Registro de pruebas");
  await campo("Cédula").fill("1118444999");
  await campo("Fecha de cumpleaños").fill("1998-02-10");
  await campo("Correo").fill("registro@correo.com");
  await campo("Dirección").fill("Carrera 5 # 8-10");
  await campo("Contraseña").fill(clave);
  await campo("Repite la contraseña").fill(clave);
  await expect(persona.getByText("Tu usuario será tu número de cédula.")).toBeVisible();
  // Una cédula que ya tiene cuenta no gasta el link.
  await crear.click();
  await expect(persona.getByText(/Ya hay una cuenta con esa cédula/)).toBeVisible();
  await campo("Cédula").fill("1.118.444.555");
  await crear.click();
  await persona.waitForURL(/\/ventas$/);
  await expect(persona.getByText("Registro de pruebas")).toBeVisible();
  // Vuelve a entrar con la cédula escrita con puntos.
  // Aunque cerrar la sesión tarde, el login no aparece antes para luego recargarse y borrar lo escrito.
  await persona.route("**/*", async (r) => {
    if (r.request().method() === "POST") await new Promise((listo) => setTimeout(listo, 1500));
    await r.continue();
  });
  await persona.getByRole("button", { name: "Salir" }).click();
  await persona.waitForURL(/\/login$/);
  await persona.unroute("**/*");
  await campo("Usuario").fill("1.118.444.555");
  await campo("Contraseña").fill(clave);
  await persona.getByRole("button", { name: "Ingresar" }).click();
  await persona.waitForURL(/\/ventas$/);
  await persona.context().close();

  const otra = await (await browser.newContext()).newPage();
  await otra.goto(link);
  await expect(otra.getByText("Este link ya se usó o venció.")).toBeVisible();
  await expect(otra.getByRole("button", { name: "Crear cuenta" })).toHaveCount(0);

  // Vencido (pasaron los 30 minutos), tampoco.
  cargarEntorno();
  const sql = neon(process.env.DATABASE_URL!);
  await admin.reload();
  const vencido = await generar(admin, "Asesor de ventas");
  const hash = createHash("sha256").update(vencido.split("#")[1]).digest("hex");
  const [f] =
    await sql`select extract(epoch from vence_en - creado_en)::int as segundos from invitaciones where token_hash = ${hash}`;
  expect(f.segundos).toBe(30 * 60);
  await sql`update invitaciones set vence_en = now() - interval '1 second' where token_hash = ${hash}`;
  await otra.goto("about:blank");
  await otra.goto(vencido);
  await expect(otra.getByText("Este link ya se usó o venció.")).toBeVisible();

  // Anulado antes de usarse, tampoco sirve.
  await admin.reload();
  const anulado = await generar(admin, "Staff");
  await admin.getByRole("button", { name: "Anular link" }).first().click(); // el más reciente va primero
  await expect(admin.getByLabel("Link para Staff")).toHaveCount(0);
  await otra.goto("about:blank");
  await otra.goto(anulado);
  await expect(otra.getByText("Este link ya se usó o venció.")).toBeVisible();
  await otra.context().close();

  await admin.getByRole("row", { name: /1118444555/ }).click();
  await expect(admin.getByRole("row", { name: /1118444555/ })).toContainText("Asesor de ventas");
  await expect(admin.getByRole("textbox", { name: "Cédula", exact: true })).toHaveValue("1118444555");
  await expect(admin.getByRole("textbox", { name: "Dirección" })).toHaveValue("Carrera 5 # 8-10");
  await admin.context().close();
});
