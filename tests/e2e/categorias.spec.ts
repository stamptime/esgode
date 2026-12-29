import { expect, test } from "@playwright/test";
import { entrar, nombrePrueba } from "./ayudas";

test("el admin organiza categorías dentro de categorías", async ({ browser }) => {
  test.setTimeout(90_000);
  const admin = await entrar(browser, "admin");
  admin.setDefaultTimeout(8000);
  const [raiz, uno, dos] = ["Árbol", "Rama uno", "Rama dos"].map(nombrePrueba);
  const panel = admin.getByRole("complementary").last();

  const columna = (nombre: string) => admin.getByRole("group", { name: nombre, exact: true });
  const fila = (nombre: string) => admin.locator("[data-fila]", { hasText: nombre });
  const crear = async (donde: string, texto: string) => {
    await admin.getByRole("button", { name: `Nueva categoría en ${donde}`, exact: true }).click();
    await admin.getByLabel("Nombre de la categoría nueva").fill(texto);
    await admin.getByLabel("Nombre de la categoría nueva").press("Enter");
  };

  await admin.goto("/admin/categorias");
  await crear("Categorías", raiz);
  await fila(raiz).click();
  await crear(raiz, `${uno}, ${dos}`); // dos de una vez, dentro de la primera
  await expect(columna(raiz).locator("[data-fila]")).toHaveCount(2);

  // Doble clic cambia el nombre; un nombre repetido se rechaza.
  const nombre = admin.getByLabel("Nombre de la categoría", { exact: true });
  await fila(dos).dblclick();
  await nombre.fill(uno);
  await nombre.press("Enter");
  await expect(admin.locator("main [role=alert]")).toContainText("Ya hay una categoría");

  // Arrastrar una dentro de otra, y deshacer.
  await fila(dos).dragTo(fila(uno));
  await expect(columna(uno).getByText(dos)).toBeVisible();
  await admin.getByRole("button", { name: "Deshacer" }).click();
  await expect(admin.getByText("Listo, quedó como antes.")).toBeVisible();
  await expect(columna(raiz).locator("[data-fila]")).toHaveCount(2);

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

  // El producto se pone también en la otra y luego se quita de la primera.
  await admin.goto("/admin/categorias");
  await admin.getByPlaceholder("Buscar categoría o producto").fill("hoja");
  await admin.getByRole("button", { name: /^Hoja/ }).click();
  await admin.getByRole("button", { name: "Poner también en…" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: dos }).click();
  await expect(admin.getByText(`también está en ${raiz} › ${dos}`)).toBeVisible();
  await admin.getByRole("button", { name: "Quitar" }).first().click();
  await expect(admin.getByText(`ya no está en ${raiz} › ${uno}`)).toBeVisible();
  await admin.goto("/admin/productos");
  await admin.getByPlaceholder("Buscar producto o marca").fill("Hoja");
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
  await fila(raiz).click();
  await admin.getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(admin.locator("main [role=alert]")).toContainText("tiene categorías adentro");
  await fila(dos).click();
  await admin.getByRole("button", { name: "Eliminar", exact: true }).click();
  const hoja = admin.getByRole("dialog");
  await expect(hoja.getByText(/1 producto pasa a/)).toBeVisible();
  await hoja.getByRole("button", { name: "Eliminar categoría" }).click();
  await expect(fila(dos)).toHaveCount(0);
  await expect(columna(raiz).getByText("Hoja")).toBeVisible();

  // Una principal con contenido pide escribir su nombre antes de borrarlo.
  await fila(uno).click();
  await admin.getByRole("button", { name: "Mover a…" }).click();
  await hoja.getByRole("button", { name: /Categorías/ }).click();
  await expect(admin.getByText(/se movió a Categorías/)).toBeVisible();
  await fila(raiz).click();
  await admin.getByRole("button", { name: "Eliminar", exact: true }).click();
  await hoja.getByRole("button", { name: "Eliminar categoría" }).click();
  await expect(hoja.getByText("Escribe el nombre de la categoría para eliminarla.")).toBeVisible();
  await hoja.getByRole("button", { name: "Conservar categoría" }).click();
  await admin.goto("/admin/productos");
  await admin.getByPlaceholder("Buscar producto o marca").fill("Hoja");
  await expect(admin.getByRole("cell", { name: raiz, exact: true })).toBeVisible();
});
