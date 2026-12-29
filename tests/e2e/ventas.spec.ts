import { expect, test } from "@playwright/test";
import { entrar, nombrePrueba } from "./ayudas";

// Ventas: el staff registra con factura electrónica; administración la marca emitida y anula.

test("venta con factura electrónica, de la caja al registro", async ({ browser }) => {
  const nombre = nombrePrueba("Venta Laura");
  const staff = await entrar(browser, "staff");
  await staff.goto("/calculadora");
  await staff.getByRole("button", { name: /Cuenta de/ }).click();
  await staff.getByRole("menuitem", { name: "Nueva venta" }).click();
  const registrar = staff.getByRole("button", { name: "Registrar venta" });

  await registrar.click();
  await expect(staff.getByText("Elige quién vende.")).toBeVisible();
  await staff.getByRole("radio", { name: "Esgode · ELEX" }).click();
  await staff.getByLabel("Agregar producto").fill("Cargador de prueba");
  await staff.getByRole("button", { name: "Agregar «Cargador de prueba» sin catálogo" }).click();
  await staff.getByLabel("Cantidad", { exact: true }).fill("2");
  await staff.getByLabel("Precio por unidad").fill("59500");
  await staff.getByLabel("Nombre o razón social").fill(nombre);
  await staff.getByRole("checkbox", { name: /requiere factura electrónica/ }).click();
  await registrar.click();
  await expect(staff.getByText("La factura electrónica necesita el documento del cliente.")).toBeVisible();
  await staff.getByLabel("Número de documento").fill("1118000111");
  await staff.getByLabel("Correo").fill("prueba@correo.com");
  await registrar.click();

  await staff.waitForURL(/\/ventas\/[0-9a-f-]{36}$/);
  const hoja = staff.getByRole("article", { name: /Comprobante de venta ELEX-/ });
  await expect(hoja).toContainText("$ 119.000");
  await expect(hoja).toContainText("$ 19.000");
  await expect(hoja).toContainText("no reemplaza la factura electrónica");
  await staff.getByRole("button", { name: "Imprimir o guardar PDF" }).click();
  expect(await staff.evaluate(() => (window as unknown as { impresiones: number }).impresiones)).toBe(1);
  await staff.context().close();

  const admin = await entrar(browser, "admin");
  await admin.goto("/admin/ventas");
  await admin.getByPlaceholder("Buscar por número, cliente o documento").fill(nombre);
  await admin.getByRole("row", { name: new RegExp("Venta Laura") }).click();
  const detalle = admin.getByRole("complementary", { name: "Detalle de la venta" });
  await detalle.getByLabel("Número de la factura electrónica").fill("FE-100");
  await detalle.getByRole("button", { name: "Marcar como emitida" }).click();
  await expect(detalle.getByText("Factura electrónica: FE-100")).toBeVisible();
  await detalle.getByRole("button", { name: "Anular venta" }).click();
  const hojaAnular = admin.getByRole("dialog");
  await hojaAnular.getByLabel("Motivo").fill("Prueba automática");
  await hojaAnular.getByRole("button", { name: "Anular venta" }).click();
  await expect(detalle.getByText(/Motivo de la anulación: Prueba automática/)).toBeVisible();
  await admin.context().close();
});
