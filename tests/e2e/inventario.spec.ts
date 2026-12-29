import { expect, test, type Page } from "@playwright/test";
import { neon } from "@neondatabase/serverless";
import { entrar, nombrePrueba } from "./ayudas";
import { cargarEntorno } from "./entorno";

// Inventario de punta a punta: producto con variantes, venta que descuenta, anulación que devuelve,
// combo, servicio, mercancía, baja y conteo.

const A = "356000000000011";
const B = "356000000000012";
const C = "356000000000013";
const A2 = "356000000000021"; // el segundo de A
const B2 = "356000000000022";
const CATEGORIA = nombrePrueba("Inventario");

async function producto(page: Page, tipo: RegExp, nombre: string, precio: string) {
  await page.goto("/inventario/nuevo");
  await page.getByRole("radiogroup", { name: "Tipo" }).getByRole("radio", { name: tipo }).click();
  await page.getByLabel("Nombre", { exact: true }).fill(nombre);
  const cat = page.getByRole("radio", { name: CATEGORIA });
  await expect(
    page
      .getByRole("radio", { name: "Accesorios" })
      .or(page.getByRole("radio", { name: "Otra" }))
      .first(),
  ).toBeVisible();
  if (await cat.count()) await cat.click();
  else {
    await page.getByRole("radio", { name: "Otra", exact: true }).click();
    await page.getByLabel("Nombre de la categoría").fill(CATEGORIA);
  }
  await page.getByLabel("Precio de venta").fill(precio);
  const hay = page.getByRole("radio", { name: /^Ya hay unidades/ });
  if (await hay.count()) await hay.click();
}
async function guardar(page: Page) {
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await page.waitForURL(/\/inventario\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

test("un producto se registra con sus variantes sin unidades ni precio, y se le suman después", async ({ browser }) => {
  const staff = await entrar(browser, "staff");
  staff.setDefaultTimeout(8000);
  const nombre = nombrePrueba("Vacío");
  await staff.goto("/inventario/nuevo");
  await staff.getByLabel("Nombre", { exact: true }).fill(nombre);
  await staff.getByRole("radio", { name: "Otra", exact: true }).click();
  await staff.getByLabel("Nombre de la categoría").fill(nombrePrueba("Vacíos"));
  await staff.getByText("Color", { exact: true }).click();
  await staff.getByRole("checkbox", { name: "Negro" }).click();
  await staff.getByRole("checkbox", { name: "Azul" }).click();
  // Lo escrito en «Ya hay unidades» no cuenta si al final solo se registra.
  await staff.getByRole("radio", { name: /^Ya hay unidades/ }).click();
  await staff.getByRole("group", { name: "Negro" }).getByLabel("Cantidad", { exact: true }).fill("3");
  await staff.getByRole("radio", { name: /^Solo registrarlo/ }).click();
  await expect(staff.getByText("Se crean 2 variantes sin unidades.")).toBeVisible();
  await guardar(staff);
  const negro = staff.getByRole("region", { name: `${nombre} Negro` });
  await expect(negro.locator(".title-3")).toHaveText("0");
  await expect(negro).toContainText("Sin precio");
  await expect(staff.getByRole("region", { name: `${nombre} Azul` }).locator(".title-3")).toHaveText("0");
  await expect(staff.getByText("Aún no hay movimientos.")).toBeVisible();

  // Llegan dos unidades.
  await negro.getByRole("button", { name: "Sumar", exact: true }).click();
  await negro.getByLabel("Cuántos llegaron", { exact: true }).fill("2");
  await negro
    .getByRole("button", { name: /^Sumar/ })
    .last()
    .click();
  await expect(negro.locator(".title-3").first()).toHaveText("2");

  // Al vender se exige el precio.
  await staff.goto("/ventas/nueva");
  await staff.getByLabel("Agregar producto").fill(nombre);
  await staff
    .getByRole("button", { name: new RegExp("Negro") })
    .first()
    .click();
  await staff.getByRole("button", { name: "Registrar venta" }).click();
  await expect(staff.getByText("Escribe el precio en pesos.")).toBeVisible();

  // Administración puede cambiar otros datos sin definir el precio, y después ponerlo.
  const admin = await entrar(browser, "admin");
  await admin.goto("/inventario");
  await admin.getByPlaceholder("Buscar producto, marca, categoría o IMEI").fill(nombre);
  await admin.locator("[data-fila]", { hasText: nombre }).click();
  await admin.getByRole("button", { name: "Editar datos" }).click();
  await admin.getByRole("textbox", { name: "Garantía en meses" }).fill("6");
  await admin.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(admin.getByText("Garantía: 6 meses")).toBeVisible();
  await expect(admin.getByText("Sin precio")).toBeVisible();
  await admin.getByRole("button", { name: "Editar datos" }).click();
  await admin.getByRole("textbox", { name: "Precio", exact: true }).fill("50000");
  await admin.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(admin.getByText("$ 50.000")).toBeVisible();
  await admin.context().close();
  await staff.context().close();
});

test("el inventario se registra, se vende, se devuelve y se cuenta", async ({ browser }) => {
  test.setTimeout(120_000);
  const staff = await entrar(browser, "staff");
  staff.setDefaultTimeout(8000);

  // Celular con dos colores, cada equipo con su IMEI.
  await producto(staff, /^Producto/, "Fono", "1000000");
  await staff.getByRole("button", { name: "Guardar producto" }).waitFor();
  await staff.getByText("Color", { exact: true }).click();
  await staff.getByRole("checkbox", { name: "Negro" }).click();
  await staff.getByRole("checkbox", { name: "Azul" }).click();
  await staff.getByText("Este producto tiene IMEI").click();
  await staff.getByLabel("Costo por unidad").fill("700000");
  const negro = staff.getByRole("group", { name: "Negro" });
  await negro.getByLabel("IMEI", { exact: true }).fill(A);
  await negro.getByLabel("IMEI", { exact: true }).fill(B);
  // El primero es de doble SIM: sigue siendo un equipo.
  await negro.getByRole("listitem").filter({ hasText: A }).getByRole("button", { name: "+ Otro IMEI" }).click();
  await negro.getByLabel(`Otro IMEI del equipo ${A}`).fill(A2);
  await expect(negro.getByRole("button", { name: `Quitar ${A} / ${A2}` })).toBeVisible();
  await expect(negro.getByText("2 equipos")).toBeVisible();
  const fono = await guardar(staff);
  const ficha = staff.getByRole("region", { name: "Fono Negro" });
  await expect(ficha).toContainText("ESG-");
  await expect(ficha).toContainText("Disponible");
  await expect(staff.getByRole("region", { name: "Fono Azul" })).toContainText("Agotado");
  // Un IMEI mal escrito se corrige; aquí queda como estaba.
  await ficha.getByText("Ver IMEI o seriales").click();
  for (const [antes, despues] of [
    [B, "356000000000099"],
    ["356000000000099", B],
  ]) {
    await ficha.getByRole("listitem").filter({ hasText: antes }).getByRole("button", { name: "Corregir" }).click();
    await ficha.getByRole("textbox", { name: "IMEI correcto" }).fill(despues);
    await ficha.getByRole("button", { name: "Guardar número" }).click();
    await expect(ficha.getByRole("listitem").filter({ hasText: despues })).toBeVisible();
  }
  await ficha.getByText("Ver IMEI o seriales").click();
  await expect(staff.getByText(/Costo promedio/)).toHaveCount(0); // el costo es solo de administración

  // Accesorio por cantidad, combo con los dos y un servicio.
  await producto(staff, /^Producto/, "Forro Inv", "20000");
  await staff.getByLabel("Cantidad", { exact: true }).fill("5");
  const forro = await guardar(staff);
  await producto(staff, /^Combo/, "Combo Fono", "1010000");
  for (const [busca, elige] of [
    ["fono negro", /^Fono Negro/],
    ["forro inv", /^Forro Inv/],
  ] as const) {
    await staff.getByLabel("Agregar al combo").fill(busca);
    await staff.getByRole("button", { name: elige }).click();
  }
  await staff
    .getByRole("button", { name: /^Sumar uno/ })
    .last()
    .click(); // dos forros por combo
  await guardar(staff);
  await expect(staff.getByText("Alcanza para 2")).toBeVisible();
  await producto(staff, /^Servicio/, "Instalación", "15000");
  await guardar(staff);

  // Venta: el combo con su IMEI, el servicio, y un forro más de los que hay.
  await staff.goto("/ventas/nueva");
  for (const [busca, elige] of [
    ["combo fono", /^Combo Fono/],
    ["instalacion", /^Instalación/],
    ["forro inv", /^Forro Inv/],
  ] as const) {
    await staff.getByLabel("Agregar producto").fill(busca);
    await staff.getByRole("button", { name: elige }).first().click();
  }
  await staff
    .getByRole("group", { name: "Producto 1" })
    .getByRole("checkbox", { name: `${A} / ${A2}` })
    .click();
  const suelto = staff.getByRole("group", { name: "Producto 3" });
  await suelto.getByLabel("Cantidad", { exact: true }).fill("6");
  await expect(suelto.getByText(/El sistema solo tiene 5/)).toBeVisible();
  await staff.getByRole("radio", { name: "Ya pagó" }).click();
  await staff.getByLabel("Nombre o razón social").fill(nombrePrueba("Compra Inventario"));
  await staff.getByRole("button", { name: "Registrar venta" }).click();
  await staff.waitForURL(/\/ventas\/[0-9a-f-]{36}$/);
  await expect(staff.getByRole("article")).toContainText(`IMEI: ${A} / ${A2}`);

  await staff.goto(`/inventario/${fono}`);
  await expect(ficha.locator(".title-3")).toHaveText("1");
  await staff.goto(`/inventario/${forro}`);
  await expect(staff.getByText("Por revisar")).toBeVisible(); // 5 − 2 − 6
  await expect(staff.getByText("Quedaron -3")).toBeVisible();

  // Anular la venta devuelve todo.
  const admin = await entrar(browser, "admin");
  await admin.goto("/admin/ventas");
  await admin.getByPlaceholder("Buscar por número, cliente, documento o IMEI").fill(A2);
  await admin.getByRole("row", { name: /Compra Inventario/ }).click();
  await admin.getByRole("button", { name: "Anular venta" }).click();
  await admin.getByRole("dialog").getByLabel("Motivo").fill("Prueba de inventario");
  await admin.getByRole("dialog").getByRole("button", { name: "Anular venta" }).click();
  await expect(admin.getByText(/Motivo de la anulación/)).toBeVisible();
  await admin.goto(`/inventario/${fono}`);
  await expect(admin.getByText("Costo promedio: $ 700.000").first()).toBeVisible();
  await expect(admin.getByRole("region", { name: "Fono Negro" }).locator(".title-3")).toHaveText("2");
  await admin.goto("/inventario");
  await expect(admin.getByText("Costo de lo que hay")).toBeVisible();
  await admin.context().close();

  // Llega un equipo azul; uno repetido se rechaza.
  await staff.goto("/inventario/entrada");
  await staff.getByLabel("Agregar producto").fill("fono azul");
  await staff.getByRole("button", { name: /^Fono Azul/ }).click();
  await staff.getByLabel("IMEI", { exact: true }).fill(A);
  await staff.getByRole("button", { name: "Sumar 1 unidad" }).click();
  await expect(staff.getByText(`${A} / ${A2} ya está en el inventario.`)).toBeVisible();
  await staff.getByRole("button", { name: `Quitar ${A}` }).click();
  await staff.getByLabel("IMEI", { exact: true }).fill(C);
  await staff.getByRole("button", { name: "Sumar 1 unidad" }).click();
  await staff.waitForURL(/\/inventario$/);

  // Al otro negro se le agrega su segundo IMEI ya estando en el inventario.
  await staff.goto(`/inventario/${fono}`);
  await ficha.getByText("Ver IMEI o seriales").click();
  await ficha.getByRole("listitem").filter({ hasText: B }).getByRole("button", { name: "+ Otro IMEI" }).click();
  await ficha.getByLabel(`Otro IMEI del equipo ${B}`).fill(B2);
  await ficha.getByRole("button", { name: "Guardar número" }).click();
  await expect(ficha.getByText(`${B} / ${B2}`)).toBeVisible();
  await expect(ficha.locator(".title-3")).toHaveText("2");

  // Un computador con serial y un teléfono con ambos: pide el serial después del IMEI.
  await producto(staff, /^Producto/, "Portátil Inv", "2000000");
  await staff.getByText("Este producto tiene serial").click();
  await staff.getByLabel("Serial", { exact: true }).fill("20481234");
  await staff.getByLabel("Serial", { exact: true }).press("Enter");
  await staff.getByRole("button", { name: "Quitar 20481234" }).click();
  await staff.getByText("Este producto tiene IMEI").click();
  await staff.getByText("Cada uno trae 2 IMEI (doble SIM)").click();
  await staff.getByLabel("IMEI", { exact: true }).fill("356000000000031");
  await staff.getByLabel(/^Otro IMEI del equipo/).fill("356000000000032");
  await staff.getByLabel(/^Serial del equipo/).fill("SN-77x");
  await staff.getByLabel(/^Serial del equipo/).press("Enter");
  await expect(staff.getByText("1 equipo", { exact: true })).toBeVisible();
  await guardar(staff);
  await staff.getByText("Ver IMEI o seriales").click();
  await expect(staff.getByText("356000000000031 / 356000000000032 / SN77X")).toBeVisible();

  // Un forro dañado.
  await staff.goto(`/inventario/${forro}`);
  await staff.getByRole("button", { name: "Dar de baja" }).click();
  await staff.getByRole("radio", { name: "Dañado" }).click();
  await staff.getByRole("button", { name: "Dar de baja" }).last().click();
  await expect(staff.getByText("Quedaron 4")).toBeVisible();

  // Conteo: falta un equipo negro y sobra un forro.
  await staff.goto("/inventario/contar");
  await staff.getByRole("radio", { name: CATEGORIA }).click();
  await staff.getByRole("button", { name: "Empezar a contar" }).click();
  const cn = staff.getByRole("group", { name: "Fono Negro" });
  // Leer los dos IMEI del mismo equipo por aparte cuenta uno.
  await cn.getByLabel("IMEI", { exact: true }).fill(A);
  await cn.getByLabel("IMEI", { exact: true }).fill(A2);
  await cn.getByRole("button", { name: "Guardar conteo" }).click();
  await expect(cn.getByText("Falta 1")).toBeVisible();
  const cf = staff.getByRole("group", { name: "Forro Inv", exact: true });
  await cf.getByLabel("Cuántos hay", { exact: true }).fill("5");
  await cf.getByRole("button", { name: "Guardar conteo" }).click();
  await expect(cf.getByText("Sobra 1")).toBeVisible();
  await expect(staff.getByText(/^2 de 4 contados/)).toBeVisible();
  await staff.getByRole("button", { name: "Terminar conteo" }).click();
  await expect(staff.getByRole("dialog")).toContainText("Fono Negro: contaste 1, el sistema decía 2");
  await staff.getByRole("dialog").getByRole("button", { name: "Ajustar" }).click();
  await staff.waitForURL(/\/inventario$/);

  // Las existencias son siempre la suma de los movimientos, y los equipos cuadran con ellas.
  cargarEntorno();
  const sql = neon(process.env.DATABASE_URL!);
  const filas = await sql`select p.nombre || ' ' || v.nombre as n, v.existencias,
      (select coalesce(sum(cantidad), 0)::int from movimientos m where m.variante_id = v.id) as suma,
      (select count(*)::int from unidades u where u.variante_id = v.id and u.estado = 'disponible') as equipos
    from variantes v join productos p on p.id = v.producto_id where p.id in (${fono}, ${forro}) order by 1`;
  expect(filas).toEqual([
    { n: "Fono Azul", existencias: 1, suma: 1, equipos: 1 },
    { n: "Fono Negro", existencias: 1, suma: 1, equipos: 1 },
    { n: "Forro Inv ", existencias: 5, suma: 5, equipos: 0 },
  ]);
  await staff.context().close();
});
