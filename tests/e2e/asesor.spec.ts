import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { entrar, nombrePrueba } from "./ayudas";

// Rol asesor de ventas: administración crea la cuenta; vende, ve solo lo suyo y no entra a contratos.

async function vender(page: Page, cliente: string) {
  await page.goto("/ventas/nueva");
  await page.getByLabel("Agregar producto").fill(nombrePrueba("Cable"));
  await page.getByRole("button", { name: /como producto nuevo/ }).click();
  await page.getByRole("combobox", { name: "Categoría" }).fill(nombrePrueba("Categoría"));
  await page.getByLabel("Precio por unidad").fill("20000");
  await page.getByLabel("Nombre o razón social").fill(cliente);
  await page.getByRole("radio", { name: "Pendiente de pago" }).click();
  await page.getByRole("button", { name: "Registrar venta" }).click();
  await page.waitForURL(/\/ventas\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("article")).toContainText(cliente);
}

test("administración crea un asesor, que vende y solo ve lo suyo", async ({ browser }) => {
  const cuenta = { usuario: "1118222333", clave: randomBytes(12).toString("base64url") };
  const admin = await entrar(browser, "admin");
  await admin.goto("/admin/usuarios");
  await admin.getByRole("button", { name: "Nuevo usuario" }).click();
  await admin.getByRole("textbox", { name: "Nombre", exact: true }).fill("Asesor de pruebas");
  await admin.getByRole("textbox", { name: "Cédula", exact: true }).fill("1.118.222.333");
  await admin.getByRole("textbox", { name: "Correo" }).fill("asesor@correo.com");
  await admin.getByRole("textbox", { name: "Dirección" }).fill("Calle 10 # 5-20");
  await admin.getByLabel("Fecha de cumpleaños").fill("1995-07-15");
  await expect(admin.getByRole("textbox", { name: "Usuario", exact: true })).toHaveCount(0);
  await admin.getByRole("textbox", { name: "Contraseña" }).fill(cuenta.clave);
  await expect(admin.getByRole("button", { name: "Asesor de ventas" })).toHaveAttribute("aria-pressed", "true");
  await admin.getByRole("button", { name: "Crear usuario" }).click();
  await expect(admin.getByRole("row", { name: /Asesor de pruebas/ })).toContainText("Asesor de ventas");
  await expect(admin.getByRole("row", { name: /Asesor de pruebas/ })).toContainText("1118222333");
  await admin.reload();
  await admin.getByRole("row", { name: /Asesor de pruebas/ }).click();
  await expect(admin.getByRole("textbox", { name: "Correo" })).toHaveValue("asesor@correo.com");
  await expect(admin.getByRole("textbox", { name: "Dirección" })).toHaveValue("Calle 10 # 5-20");
  await expect(admin.getByLabel("Fecha de cumpleaños")).toHaveValue("1995-07-15");

  // El staff vende y abre contratos; se guardan sus llamadas al servidor para repetirlas como asesor.
  const staff = await entrar(browser, "staff");
  await vender(staff, nombrePrueba("Cliente del staff"));
  const ajena = new URL(staff.url()).pathname;
  const llamadas: { accion: string; cuerpo: string }[] = [];
  staff.on("request", (r) => {
    const accion = r.headers()["next-action"];
    if (accion) llamadas.push({ accion, cuerpo: r.postData() ?? "[]" });
  });
  for (const ruta of ["/contratos", "/contratos/nuevo"]) {
    await staff.goto(ruta);
    await staff.waitForLoadState("networkidle");
  }
  await staff.context().close();

  const asesor = await entrar(browser, "staff", cuenta);
  await asesor.waitForURL(/\/ventas$/);
  await vender(asesor, nombrePrueba("Cliente del asesor"));
  await asesor.getByRole("link", { name: "Volver a ventas" }).click();
  await expect(asesor.getByRole("heading", { name: "Mis ventas" })).toBeVisible();
  await expect(asesor.getByRole("link", { name: /Cliente del asesor/ })).toBeVisible();
  await expect(asesor.getByText(nombrePrueba("Cliente del staff"))).toHaveCount(0);
  await asesor.goto(ajena);
  await expect(asesor.getByText("Esa venta no existe. Vuelve al registro.")).toBeVisible();

  // Ni por la dirección ni llamando al servidor directamente.
  for (const ruta of ["/contratos", "/contratos/nuevo", "/calculadora", "/admin/ventas", "/admin/usuarios"]) {
    await asesor.goto(ruta);
    await asesor.waitForURL(/\/ventas$/);
  }
  const respuestas: string[] = [];
  for (const { accion, cuerpo } of llamadas) {
    const r = await asesor.request.post("/contratos", {
      headers: { "next-action": accion, accept: "text/x-component", "content-type": "text/plain;charset=UTF-8" },
      data: cuerpo,
    });
    respuestas.push(await r.text());
  }
  const todo = respuestas.join("\n");
  expect(todo).toContain("Tu rol no tiene acceso a esta sección.");
  expect(todo).not.toContain('"contratos":[');
  expect(todo).not.toContain('"compraventa":');
  expect((await asesor.request.get("/api/contratos/x/fotos/y.jpg")).status()).toBe(401);
  expect((await asesor.request.post("/api/contratos/x/fotos", { multipart: { hueco: "entrega" } })).status()).toBe(401);

  await asesor.getByRole("button", { name: "Salir" }).click();
  await asesor.waitForURL(/\/login$/);
  await expect(asesor.getByRole("button", { name: "Ingresar" })).toBeVisible();
  await expect(asesor.getByText(/Cliente del asesor/)).toHaveCount(0);
  await asesor.context().close();

  // Administración ve las dos, con quién vendió.
  await admin.goto("/admin/ventas");
  await admin.getByRole("row", { name: /Cliente del staff/ }).waitFor();
  await admin.getByRole("row", { name: /Cliente del asesor/ }).click();
  await expect(admin.getByRole("complementary", { name: "Detalle de la venta" })).toContainText(
    "por Asesor de pruebas",
  );
  await admin.context().close();
});
