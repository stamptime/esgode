import { expect, test } from "@playwright/test";
import { entrar, nombrePrueba } from "./ayudas";

// Dashboard: una venta pendiente aparece sin recargar y, al marcarla pagada, deja de estar por cobrar.

test("el dashboard sigue las ventas en vivo y su pago", async ({ browser }) => {
  const cliente = nombrePrueba("Cliente en vivo");
  const admin = await entrar(browser, "admin");
  await admin.goto("/admin/dashboard");
  const deuda = admin.getByRole("region", { name: "Por cobrar" });
  const ultimas = admin.getByRole("region", { name: "Últimas ventas" });
  await expect(deuda).toBeVisible();
  await expect(deuda.getByText(cliente)).toHaveCount(0);
  await admin.evaluate(() => ((window as unknown as { sinRecargar: boolean }).sinRecargar = true));

  const staff = await entrar(browser, "staff");
  await staff.goto("/ventas/nueva");
  await staff.getByLabel("Agregar producto").fill(nombrePrueba("Forro"));
  await staff.getByRole("button", { name: /como producto nuevo/ }).click();
  await staff.getByRole("combobox", { name: "Categoría" }).fill(nombrePrueba("Categoría"));
  await staff.getByLabel("Precio por unidad").fill("35000");
  await staff.getByLabel("Nombre o razón social").fill(cliente);
  await staff.getByRole("radio", { name: "Pendiente de pago" }).click();
  await staff.getByRole("button", { name: "Registrar venta" }).click();
  await staff.waitForURL(/\/ventas\/[0-9a-f-]{36}$/);
  await expect(staff.getByRole("article")).toContainText("Efectivo · Pendiente de pago");

  const fila = deuda.locator(".fila", { hasText: cliente });
  await expect(fila).toContainText("$ 35.000");
  await expect(ultimas.locator(".fila", { hasText: cliente })).toContainText("Pendiente de pago");
  await fila.getByRole("button", { name: "Marcar como pagada" }).click();
  await expect(fila).toHaveCount(0);
  await expect(ultimas.locator(".fila", { hasText: cliente })).toContainText("Pagada");
  expect(await admin.evaluate(() => (window as unknown as { sinRecargar?: boolean }).sinRecargar)).toBe(true);

  // Administración la devuelve a pendiente y quien vendió la marca como pagada.
  await admin.goto("/admin/ventas");
  await admin.getByRole("row", { name: /Cliente en vivo/ }).click();
  const detalle = admin.getByRole("complementary", { name: "Detalle de la venta" });
  await expect(detalle).toContainText("Marcada como pagada");
  await detalle.getByRole("button", { name: "Devolver a pendiente de pago" }).click();
  await expect(detalle.getByText("Pendiente de pago", { exact: true })).toBeVisible();
  await staff.reload();
  await staff.getByRole("button", { name: "Marcar como pagada" }).click();
  await expect(staff.getByRole("article")).toContainText("Efectivo · Pagada");
  await expect(detalle.getByText("Pagada", { exact: true })).toBeVisible();
  await staff.context().close();
  await admin.context().close();
});
