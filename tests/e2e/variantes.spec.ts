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
  await expect(admin.getByText(/^4 variantes · 5 unidades en /)).toBeVisible();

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
    // Por rol: la pantalla anterior sigue montada, oculta.
    const donde = admin.getByRole("textbox", { name: campo, exact: true });
    await donde.fill(texto);
    await donde.press("Enter");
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
  await admin.getByRole("button", { name: "Agregar variantes" }).click();
  const nueva = admin.getByRole("group", { name: "Variantes nuevas" });
  // Parte de la que hay: la misma no se repite, y con dos colores más salen dos nuevas.
  await nueva.getByRole("radio", { name: "Burgundy · Cuero" }).click();
  await expect(nueva.getByText(/Ya existe «Burgundy · Cuero»/)).toBeVisible();
  await nueva.getByRole("checkbox", { name: "Negro", exact: true }).click();
  await nueva.getByRole("checkbox", { name: "Azul", exact: true }).click();
  await nueva.getByRole("radio", { name: /^Ya hay unidades/ }).click();
  await nueva.getByRole("group", { name: "Negro · Cuero" }).getByLabel("Cantidad", { exact: true }).fill("4");
  await nueva.getByRole("button", { name: "Guardar 2 variantes" }).click();
  await expect(admin.getByRole("region", { name: /Azul · Cuero$/ })).toBeVisible();
  await expect(admin.getByText(/^3 variantes · 4 unidades en /)).toBeVisible();

  // Con un tipo nuevo escrito ahí mismo.
  await admin.getByRole("button", { name: "Agregar variantes" }).click();
  await nueva.getByRole("checkbox", { name: "Cuero" }).click();
  await agregar("Otro tipo de variante", "Talla");
  await agregar("Otro valor de talla", "Grande");
  await nueva.getByRole("button", { name: "Guardar variante" }).click();
  await expect(admin.getByRole("region", { name: /Cuero · Grande$/ })).toBeVisible();

  // De una variante se edita todo: valores, precio, costo y unidades.
  const azul = admin.getByRole("region", { name: /Azul · Cuero$/ });
  await azul.getByRole("button", { name: "Editar" }).click();
  await azul.getByRole("radio", { name: "Negro", exact: true }).click();
  await azul.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(azul.getByText("«Negro · Cuero» ya existe en este producto.")).toBeVisible();
  await azul.getByRole("radio", { name: "Blanco", exact: true }).click();
  await azul.getByRole("textbox", { name: "Precio de venta" }).fill("45000");
  await azul.getByRole("textbox", { name: "Costo por unidad" }).fill("20000");
  await azul.getByLabel("Unidades que hay", { exact: true }).fill("7");
  await azul.getByRole("button", { name: "Guardar cambios" }).click();
  const blanco = admin.getByRole("region", { name: /Blanco · Cuero$/ });
  await expect(blanco).toContainText("Costo promedio: $ 20.000");
  await expect(blanco).toContainText("$ 45.000");
  await expect(admin.getByText(/unidades en (total|Principal)$/)).toContainText("11 unidades");
  await expect(admin.getByText(/Corrección al editar/)).toBeVisible();
  await admin.goto("/inventario");
  await admin.getByRole("button", { name: /^Filtrar por variante/ }).click();
  const filtros = admin.getByRole("region", { name: "Filtrar variantes" });
  await filtros.getByRole("checkbox", { name: "Grande" }).click();
  await expect(admin.locator("[data-fila]")).toHaveCount(1);
  await admin.context().close();
});
