import { expect, test } from "@playwright/test";
import { entrar, nombrePrueba } from "./ayudas";

test("el admin organiza categorías dentro de categorías", async ({ browser }) => {
  test.setTimeout(90_000);
  const admin = await entrar(browser, "admin");
  admin.setDefaultTimeout(8000);
  const [raiz, uno, dos] = ["Árbol", "Rama uno", "Rama dos"].map(nombrePrueba);
  const panel = admin.getByRole("complementary").last();

  await admin.goto("/admin/categorias");
  await admin.getByRole("button", { name: "Nueva categoría" }).click();
  await panel.getByLabel("Nombre").fill(raiz);
  await panel.getByRole("button", { name: "Crear categoría" }).click();
  await expect(admin.getByRole("cell", { name: raiz })).toBeVisible();

  // Dos de una vez, dentro de la primera.
  await admin.getByRole("button", { name: "Nueva categoría" }).click();
  await panel.getByLabel("Nombre").fill(`${uno}, ${dos}`);
  await panel.getByRole("button", { name: raiz, exact: true }).click();
  await panel.getByRole("button", { name: "Crear categoría" }).click();
  await expect(admin.getByRole("cell", { name: `└ ${uno}` })).toBeVisible();
  await expect(admin.getByRole("cell", { name: `└ ${dos}` })).toBeVisible();

  // Un producto en la subcategoría se encuentra desde la principal.
  await admin.goto("/inventario/nuevo");
  await admin.getByLabel("Nombre", { exact: true }).fill("Hoja");
  await admin.getByRole("radio", { name: raiz }).click();
  await admin
    .getByRole("radiogroup", { name: `Dentro de ${raiz}` })
    .getByRole("radio", { name: uno })
    .click();
  await admin.getByLabel("Precio de venta").fill("10000");
  await admin.getByRole("button", { name: "Guardar producto" }).click();
  await admin.waitForURL(/\/inventario\/[0-9a-f-]{36}$/);
  await admin.goto("/inventario");
  await admin.getByRole("radio", { name: raiz }).click();
  await expect(admin.getByRole("link", { name: /Hoja/ })).toHaveCount(1);

  // En Productos se puede pasar a la otra.
  await admin.goto("/admin/productos");
  await admin.getByPlaceholder("Buscar producto o marca").fill("Hoja");
  await panel.getByRole("button", { name: `${raiz} › ${dos}` }).click(); // queda en las dos
  await panel.getByRole("button", { name: "Guardar producto" }).click();
  await expect(admin.getByRole("cell", { name: `${raiz} › ${uno}, ${raiz} › ${dos}` })).toBeVisible();
  await panel.getByRole("button", { name: `${raiz} › ${uno}` }).click(); // y luego solo en la segunda
  await panel.getByRole("button", { name: "Guardar producto" }).click();
  await expect(admin.getByRole("cell", { name: `${raiz} › ${dos}`, exact: true })).toBeVisible();

  // Una marca en dos categorías aparece en las tasas de ambas y no se puede repetir.
  await admin.goto("/admin/marcas");
  const marca = nombrePrueba("Marca");
  await admin.getByRole("button", { name: "Nueva marca" }).click();
  await panel.getByLabel("Nombre").fill(marca);
  for (const c of [raiz, `${raiz} › ${uno}`]) await panel.getByRole("button", { name: c, exact: true }).click();
  await panel.getByRole("button", { name: "Crear marca" }).click();
  await expect(admin.getByRole("cell", { name: `${raiz}, ${raiz} › ${uno}` })).toBeVisible();
  await admin.goto("/admin/tasas");
  for (const c of [raiz, `${raiz} › ${uno}`]) {
    await admin.getByRole("radio", { name: c }).first().click(); // la principal va antes que las de adentro
    await admin.getByRole("button", { name: "Nueva tasa" }).first().click();
    await expect(panel.getByRole("button", { name: marca })).toBeVisible();
  }

  // La principal no se elimina con otras adentro; al eliminar la subcategoría, el producto sube.
  await admin.goto("/admin/categorias");
  const eliminar = async (nombre: string) => {
    await admin.getByRole("cell", { name: nombre }).click();
    await panel.getByRole("button", { name: "Eliminar categoría" }).click();
  };
  const hoja = admin.getByRole("dialog").or(admin.getByRole("alertdialog"));
  await eliminar(raiz);
  await expect(hoja.getByText(/Tiene categorías adentro/)).toBeVisible();
  await hoja.getByRole("button", { name: "Eliminar categoría" }).click();
  await expect(panel.getByRole("alert")).toContainText("Tiene categorías adentro");
  await eliminar(dos);
  await expect(hoja.getByText(/1 producto pasa a/)).toBeVisible();
  await hoja.getByRole("button", { name: "Eliminar categoría" }).click();
  await expect(admin.getByRole("cell", { name: dos })).toHaveCount(0);
  await admin.goto("/admin/productos");
  await admin.getByPlaceholder("Buscar producto o marca").fill("Hoja");
  await expect(admin.getByRole("cell", { name: raiz, exact: true })).toBeVisible();
});
