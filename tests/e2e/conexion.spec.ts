import { expect, test } from "@playwright/test";
import { entrar } from "./ayudas";

test("con la conexión trabada la app avisa, no saca a nadie y se recupera sola", async ({ browser }) => {
  const admin = await entrar(browser, "admin");
  // Las lecturas salen pero nunca responden.
  await admin.route("**/api/estado", () => {});
  await admin.goto("/inventario");
  await expect(admin.getByText("Cargando…")).toBeVisible();
  await expect(admin.getByText(/La conexión no responde/)).toBeVisible({ timeout: 12_000 });
  await expect(admin.getByRole("button", { name: "Recargar" })).toBeVisible();
  expect(new URL(admin.url()).pathname).toBe("/inventario");
  await admin.unroute("**/api/estado");
  await expect(admin.getByRole("heading", { name: "Inventario" })).toBeVisible({ timeout: 15_000 });
  await expect(admin.getByText(/La conexión no responde/)).toHaveCount(0);

  // Ya adentro, si se traba una lectura, el menú sigue sirviendo.
  await admin.route("**/api/estado", () => {});
  await admin.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await admin.getByRole("navigation").first().getByRole("button", { name: "Ventas", exact: true }).click();
  await admin.waitForURL(/\/admin\/ventas$/, { timeout: 5000 });
  await admin.context().close();
});
