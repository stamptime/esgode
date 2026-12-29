import { expect, test } from "@playwright/test";
import { entrar, nombrePrueba } from "./ayudas";

test("se filtra por variante y un producto se descontinúa sin perder lo que queda", async ({ browser }) => {
  test.setTimeout(90_000);
  const admin = await entrar(browser, "admin");
  admin.setDefaultTimeout(8000);
  const nombre = nombrePrueba("Filtrable");
  await admin.goto("/inventario/nuevo");
  await admin.getByLabel("Nombre", { exact: true }).fill(nombre);
  await admin.getByRole("radio", { name: "Accesorios" }).click();
  await admin.getByLabel("Precio de venta").fill("90000");
  for (const [atributo, valores] of [
    ["Color", ["Negro", "Azul"]],
    ["Estado", ["Nuevo", "Usado"]],
  ] as const) {
    await admin.getByText(atributo, { exact: true }).click();
    for (const v of valores) await admin.getByRole("checkbox", { name: v, exact: true }).click();
  }
  await admin.getByRole("radio", { name: /^Ya hay unidades/ }).click();
  await admin.getByRole("group", { name: "Negro · Usado" }).getByLabel("Cantidad", { exact: true }).fill("3");
  await admin.getByRole("group", { name: "Azul · Nuevo" }).getByLabel("Cantidad", { exact: true }).fill("2");
  await admin.getByRole("button", { name: "Guardar producto" }).click();
  await admin.waitForURL(/\/inventario\/[0-9a-f-]{36}$/);
  await expect(admin.getByText("4 variantes · 5 unidades en total")).toBeVisible();

  // Negro y usado: una sola variante, con sus unidades.
  await admin.goto("/inventario");
  await admin.getByPlaceholder("Buscar producto, marca, categoría o IMEI").fill(nombre);
  await admin.getByRole("button", { name: /^Filtrar por variante/ }).click();
  const filtros = admin.getByRole("region", { name: "Filtrar variantes" });
  await filtros.getByRole("checkbox", { name: "Negro" }).click();
  const halladas = admin.getByRole("list", { name: `Variantes de ${nombre}` }).getByRole("listitem");
  await expect(halladas).toHaveCount(2);
  await filtros.getByRole("checkbox", { name: "Usado" }).click();
  await expect(halladas).toHaveCount(1);
  await expect(halladas.first()).toContainText("Negro · Usado");
  await expect(halladas.first()).toContainText("3 und.");
  await filtros.getByRole("button", { name: "Quitar filtros" }).click();
  await filtros.getByRole("checkbox", { name: "Solo con unidades" }).click();
  await expect(halladas).toHaveCount(2);

  // El panel muestra las unidades de cada variante; se descontinúa y se puede deshacer.
  await admin.locator("[data-fila]", { hasText: nombre }).click();
  await expect(admin.getByText("4 variantes · 5 unidades")).toBeVisible();
  await expect(admin.getByRole("list", { name: "Existencias" }).getByRole("listitem")).toHaveCount(4);
  await admin.getByRole("button", { name: "Descontinuar", exact: true }).click();
  await expect(admin.getByText(/quedó descontinuado; lo que queda se puede vender/)).toBeVisible();
  await admin.getByRole("button", { name: "Deshacer" }).click();
  await expect(admin.getByText("Listo, quedó como antes.")).toBeVisible();
  await admin.locator("[data-fila]", { hasText: nombre }).click({ button: "right" });
  await admin.getByRole("menuitem", { name: "Descontinuar" }).click();
  await admin.getByRole("radio", { name: /^Descontinuados \(\d+\)/ }).click();
  await expect(admin.locator("[data-fila]", { hasText: nombre })).toHaveCount(1);

  // No recibe mercancía; se venden solo las variantes con unidades.
  await admin.goto("/inventario/entrada");
  await admin.getByLabel("Agregar producto").fill(nombre);
  await expect(admin.getByRole("button", { name: new RegExp("Usado") })).toHaveCount(0);
  await admin.goto("/ventas/nueva");
  await admin.getByLabel("Agregar producto").fill(nombre);
  await expect(admin.getByRole("button", { name: /Negro · Usado/ })).toBeVisible();
  await expect(admin.getByRole("button", { name: /Negro · Nuevo/ })).toHaveCount(0);
  await admin.context().close();
});

test("los valores y tipos de variante propios se reúsan en otros productos", async ({ browser }) => {
  test.setTimeout(90_000);
  const admin = await entrar(browser, "admin");
  admin.setDefaultTimeout(8000);
  const agregar = async (campo: string, texto: string) => {
    await admin.getByLabel(campo, { exact: true }).fill(texto);
    await admin.getByLabel(campo, { exact: true }).press("Enter");
  };
  const empezar = async (nombre: string) => {
    await admin.goto("/inventario/nuevo");
    await admin.getByLabel("Nombre", { exact: true }).fill(nombrePrueba(nombre));
    await admin.getByRole("radio", { name: "Accesorios" }).click();
  };
  const guardar = async () => {
    await admin.getByRole("button", { name: "Guardar producto" }).click();
    await admin.waitForURL(/\/inventario\/[0-9a-f-]{36}$/);
  };
  await empezar("Estuche uno");
  await admin.getByText("Color", { exact: true }).click();
  await agregar("Otro valor de color", "Burgundy");
  await agregar("Otro valor de color", "negro"); // es el «Negro» de la lista
  await expect(admin.getByRole("checkbox", { name: "Negro", exact: true })).toBeChecked();
  await agregar("Otro tipo de variante", "Material");
  await agregar("Otro valor de material", "Cuero");
  await expect(admin.getByText("Se crean 2 variantes sin unidades.")).toBeVisible();
  await guardar();
  await expect(admin.getByRole("region", { name: /Burgundy · Cuero$/ })).toBeVisible();

  // En otro producto ya están para elegir.
  await empezar("Estuche dos");
  await admin.getByText("Color", { exact: true }).click();
  await admin.getByRole("checkbox", { name: "Burgundy" }).click();
  await admin.getByText("Material", { exact: true }).click();
  await admin.getByRole("checkbox", { name: "Cuero" }).click();
  await guardar();

  // También al agregarle una variante a uno que ya existe, y para filtrar.
  await admin.getByRole("button", { name: "Agregar variante" }).click();
  const nueva = admin.getByRole("group", { name: "Variante nueva" });
  await nueva.getByLabel("Material", { exact: true }).fill("cuero");
  await nueva.getByLabel("Otro tipo de variante").fill("Talla");
  await nueva.getByLabel("Valor", { exact: true }).fill("Grande");
  await nueva.getByRole("button", { name: "Guardar variante" }).click();
  await expect(admin.getByRole("region", { name: /Cuero · Grande$/ })).toBeVisible();
  await admin.goto("/inventario");
  await admin.getByRole("button", { name: /^Filtrar por variante/ }).click();
  const filtros = admin.getByRole("region", { name: "Filtrar variantes" });
  await filtros.getByRole("checkbox", { name: "Grande" }).click();
  await expect(admin.locator("[data-fila]")).toHaveCount(1);
  await admin.context().close();
});
