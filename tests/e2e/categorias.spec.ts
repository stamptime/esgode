import { expect, test } from "@playwright/test";
import { entrar, nombrePrueba } from "./ayudas";

test("el admin organiza categorías, marcas y productos en el inventario", async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = await entrar(browser, "admin");
  admin.setDefaultTimeout(8000);
  const [raiz, uno, dos, marca, hoja] = ["Árbol", "Rama uno", "Rama dos", "Marca", "Hoja"].map(nombrePrueba);

  const columna = (nombre: string) => admin.getByRole("group", { name: nombre, exact: true });
  const fila = (nombre: string) => admin.locator("[data-fila]", { hasText: nombre });
  const buscar = (texto: string) => admin.getByPlaceholder("Buscar producto, marca, categoría o IMEI").fill(texto);
  const opcion = (nombre: string) => admin.getByRole("menuitem", { name: nombre, exact: true }).click();
  const escribir = async (campo: string, texto: string) => {
    await admin.getByLabel(campo, { exact: true }).fill(texto);
    await admin.getByLabel(campo, { exact: true }).press("Enter");
  };
  const dialogo = admin.getByRole("dialog");
  const deshacer = async () => {
    await admin.getByRole("button", { name: "Deshacer" }).click();
    await expect(admin.getByText("Listo, quedó como antes.")).toBeVisible();
  };

  // Las direcciones viejas llevan al inventario.
  await admin.goto("/admin/categorias");
  await admin.waitForURL(/\/inventario$/);
  await admin.getByRole("button", { name: "Nueva categoría en Inventario" }).click();
  await escribir("Nombre de la categoría nueva", raiz);

  // Clic derecho en la carpeta: dos categorías de una vez, dentro de ella.
  await fila(raiz).click({ button: "right" });
  await opcion("Nueva categoría");
  await escribir("Nombre de la categoría nueva", `${uno}, ${dos}`);
  await expect(columna(raiz).locator("[data-fila]")).toHaveCount(2);

  // Doble clic cambia el nombre; un nombre repetido se rechaza.
  await fila(dos).dblclick();
  await escribir("Nombre de la categoría", uno);
  await expect(admin.locator("main [role=alert]")).toContainText("Ya hay una categoría");

  // Arrastrar una dentro de otra, y deshacer.
  await admin.getByRole("navigation", { name: "Ruta" }).getByRole("button", { name: raiz }).click();
  await fila(dos).dragTo(fila(uno));
  await expect(columna(uno).getByText(dos)).toBeVisible();
  await deshacer();
  await expect(columna(raiz).locator("[data-fila]")).toHaveCount(2);

  // Clic derecho: una marca en la categoría y un producto dentro de la marca.
  await fila(uno).click({ button: "right" });
  await opcion("Agregar marca");
  await escribir("Nombre de la marca nueva", marca);
  await columna(uno).locator("[data-fila]", { hasText: marca }).click({ button: "right" });
  await opcion("Agregar producto");
  await admin.waitForURL(/\/inventario\/nuevo\?/);
  await admin.getByLabel("Nombre", { exact: true }).fill(hoja);
  await expect(admin.getByRole("radio", { name: raiz })).toBeChecked();
  await expect(admin.getByLabel(/^Marca/)).toHaveValue(marca);
  await admin.getByLabel("Precio de venta").fill("10000");
  await admin.getByRole("button", { name: "Guardar producto" }).click();
  await admin.waitForURL(/\/inventario\/[0-9a-f-]{36}$/);

  // Un solo buscador, con filtro por tipo.
  await admin.goto("/inventario");
  await buscar(marca);
  await expect(admin.getByRole("region", { name: "Marcas" }).locator("[data-fila]")).toHaveCount(1);
  await expect(admin.getByRole("region", { name: "Productos" }).locator("[data-fila]")).toHaveCount(1);
  await admin.getByRole("radio", { name: "Marcas" }).click();
  await expect(admin.getByRole("region", { name: "Productos" })).toHaveCount(0);
  await expect(fila(marca)).toHaveCount(1);
  await admin.getByRole("radio", { name: "Categorías" }).click();
  await buscar(uno);
  await expect(fila(uno)).toHaveCount(1);

  // Arrastrar el producto a otra categoría, también desde la búsqueda.
  await admin.getByRole("radio", { name: "Todo" }).click();
  await buscar(nombrePrueba("").trim());
  await admin
    .getByRole("region", { name: "Productos" })
    .locator("[data-fila]", { hasText: hoja })
    .dragTo(admin.getByRole("region", { name: "Categorías" }).locator("[data-fila]", { hasText: dos }));
  await expect(admin.getByText(`se movió a ${raiz} › ${dos}.`)).toBeVisible();
  await deshacer();

  // Se pone también en la otra y luego se quita de la primera.
  await buscar(hoja);
  await fila(hoja).click();
  await admin.getByRole("button", { name: "Poner también en…" }).click();
  await dialogo.getByRole("button", { name: dos }).click();
  await expect(admin.getByText(`también está en ${raiz} › ${dos}.`)).toBeVisible();
  await admin.getByRole("button", { name: "Quitar" }).first().click();
  await expect(admin.getByText(`ya no está en ${raiz} › ${uno}.`)).toBeVisible();

  // La marca, arrastrada a otra categoría, se lleva sus productos.
  await fila(dos).click();
  await columna(dos)
    .locator("[data-fila]", { hasText: marca })
    .dragTo(columna(raiz).locator("[data-fila]", { hasText: uno }));
  await expect(columna(marca).getByText(hoja)).toBeVisible();
  await expect(admin.getByRole("navigation", { name: "Ruta" })).toContainText(uno);

  // La categoría donde está la marca ya le sirve para las tasas.
  await admin.goto("/admin/tasas");
  await admin
    .getByRole("radio", { name: `${raiz} › ${uno}` })
    .first()
    .click();
  await admin.getByRole("button", { name: "Nueva tasa" }).first().click();
  await expect(admin.getByRole("complementary").last().getByRole("button", { name: marca })).toBeVisible();

  // La principal no se elimina con otras adentro; al eliminar la subcategoría, el producto sube.
  await admin.goto("/inventario");
  await fila(raiz).click({ button: "right" });
  await opcion("Eliminar");
  await expect(admin.locator("main [role=alert]")).toContainText("tiene categorías adentro");
  await fila(raiz).click();
  await fila(uno).click({ button: "right" });
  await opcion("Eliminar");
  await expect(dialogo.getByText(/1 producto pasa a/)).toBeVisible();
  await dialogo.getByRole("button", { name: "Eliminar categoría" }).click();
  await expect(fila(uno)).toHaveCount(0);
  await expect(columna(raiz).locator("[data-fila]", { hasText: marca })).toBeVisible();

  // Una principal con contenido pide escribir su nombre antes de borrarlo.
  await fila(dos).click({ button: "right" });
  await opcion("Mover a…");
  await dialogo.getByRole("button", { name: /^Inventario/ }).click();
  await expect(admin.getByText(/se movió a Inventario/)).toBeVisible();
  await fila(raiz).click({ button: "right" });
  await opcion("Eliminar");
  await dialogo.getByRole("button", { name: "Eliminar categoría" }).click();
  await expect(dialogo.getByText("Escribe el nombre para eliminar.")).toBeVisible();
  await dialogo.getByRole("button", { name: "Conservar" }).click();
  await fila(raiz).click();
  await expect(columna(raiz).locator("[data-fila]", { hasText: marca })).toBeVisible();
});
