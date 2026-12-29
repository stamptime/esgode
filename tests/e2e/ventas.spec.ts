import { expect, test } from "@playwright/test";
import { entrar, nombrePrueba } from "./ayudas";

// Ventas: el staff registra con factura electrónica; administración la marca emitida y anula.

test("venta con factura electrónica, de la caja al registro", async ({ browser }) => {
  const nombre = nombrePrueba("Venta Laura");
  const producto = nombrePrueba("Cargador");
  const staff = await entrar(browser, "staff");
  await staff.goto("/calculadora");
  await staff.getByRole("button", { name: /Cuenta de/ }).click();
  await staff.getByRole("menuitem", { name: "Nueva venta" }).click();
  const registrar = staff.getByRole("button", { name: "Registrar venta" });

  await registrar.click();
  await expect(staff.getByText("Agrega al menos un producto.")).toBeVisible();
  await staff.getByLabel("Agregar producto").fill(producto);
  await staff.getByRole("button", { name: /como producto nuevo/ }).click();
  await staff.getByRole("combobox", { name: "Categoría" }).fill(nombrePrueba("Categoría"));
  await staff.getByText("Este producto tiene IMEI").click();
  for (const imei of ["351234567890123", "351234567890124"]) await staff.getByLabel("IMEI", { exact: true }).fill(imei);
  await expect(staff.getByLabel("Cantidad", { exact: true })).toHaveValue("2"); // dos equipos
  await staff.getByLabel("Precio por unidad").fill("59500");
  await staff.getByLabel("Garantía en meses").fill("6");
  await staff.getByLabel("Nombre o razón social").fill(nombre);
  await staff.getByRole("checkbox", { name: /requiere factura electrónica/ }).click();
  await registrar.click();
  await expect(staff.getByText("La factura electrónica necesita el documento del cliente.")).toBeVisible();
  await expect(staff.getByText("Elige si el cliente ya pagó o queda pendiente.")).toBeVisible();
  await staff.getByRole("radio", { name: "Ya pagó" }).click();
  await staff.getByLabel("Número de documento").fill("1118000111");
  await staff.getByLabel("Correo").fill("prueba@correo.com");
  await registrar.click();

  await staff.waitForURL(/\/ventas\/[0-9a-f-]{36}$/);
  const hoja = staff.getByRole("article", { name: /Comprobante de venta ELEX-/ });
  await expect(hoja).toContainText("$ 119.000");
  await expect(hoja).toContainText("$ 19.000");
  await expect(hoja).toContainText("IMEI: 351234567890123, 351234567890124");
  await expect(hoja).toContainText(/Garantía: 6 meses, hasta el \d+ \w{3} \d{4}/);
  await expect(hoja).toContainText("Efectivo · Pagada");
  await expect(hoja).toContainText("no reemplaza la factura electrónica");
  await staff.getByRole("button", { name: "Imprimir o guardar PDF" }).click();
  expect(await staff.evaluate(() => (window as unknown as { impresiones: number }).impresiones)).toBe(1);
  // El producto ya se puede elegir del catálogo en la siguiente venta.
  await staff.getByRole("link", { name: "Volver a ventas" }).click();
  await staff.getByRole("link", { name: "Nueva venta" }).click();
  await expect(staff.getByLabel("Nombre o razón social")).toHaveValue("");
  await expect(registrar).toBeEnabled();
  await staff.getByLabel("Agregar producto").fill(producto);
  await expect(staff.getByRole("button", { name: /^Cargador/ })).toContainText("$ 59.500");
  await staff.getByRole("button", { name: /^Cargador/ }).click();
  await expect(staff.getByLabel("Garantía en meses")).toHaveValue("6");
  await staff.context().close();

  const admin = await entrar(browser, "admin");
  // Administración cambia la garantía del producto en el catálogo.
  await admin.goto("/inventario");
  await admin.getByPlaceholder("Buscar producto, marca, categoría o IMEI").fill(producto);
  await admin.locator("[data-fila]", { hasText: producto }).click();
  await admin.getByRole("button", { name: "Editar datos" }).click();
  await admin.getByRole("textbox", { name: "Garantía en meses" }).fill("12");
  await admin.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(admin.getByText("Garantía: 12 meses")).toBeVisible();

  await admin.goto("/admin/ventas");
  await admin.getByPlaceholder("Buscar por número, cliente, documento o IMEI").fill("351234567890124");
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
