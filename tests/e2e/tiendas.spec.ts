import { randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { expect, test, type Page } from "@playwright/test";
import { hashClave } from "@/server/clave";
import { entrar, nombrePrueba } from "./ayudas";
import { cargarEntorno } from "./entorno";

// Dos tiendas de punta a punta: mercancía que se reparte, venta de un producto que está en la otra,
// entrega, anulación y lo que ve cada quien.

const A = "356000000000111";
const B = "356000000000112";
const NORTE = nombrePrueba("Norte");
const CATEGORIA = nombrePrueba("Tiendas");

const base = () => {
  cargarEntorno();
  return neon(process.env.DATABASE_URL!);
};
async function cuenta(usuario: string, rol: string) {
  const clave = randomBytes(12).toString("base64url");
  await base()`insert into usuarios (usuario, nombre, rol, clave_hash, tienda_id)
    select ${usuario}, ${`Prueba ${rol} norte`}, ${rol}, ${hashClave(clave)}, id from tiendas where nombre = ${NORTE}
    on conflict (usuario) do update set clave_hash = excluded.clave_hash, tienda_id = excluded.tienda_id, activo = true`;
  return { usuario, clave };
}
/** Lo de cada tienda es la suma de sus movimientos, el total es la suma de las tiendas y los equipos cuadran. */
async function cuadra() {
  const malas = await base()`
    select v.id from variantes v join productos p on p.id = v.producto_id
    where v.existencias <> coalesce((select sum(cantidad) from existencias e where e.variante_id = v.id), 0)
      or exists (select 1 from existencias e where e.variante_id = v.id and (
        e.cantidad <> coalesce((select sum(m.cantidad) from movimientos m where m.variante_id = v.id and m.tienda_id = e.tienda_id), 0)
        or (p.nombre = 'Fono T' and e.cantidad <> (select count(*) from unidades u where u.variante_id = v.id
          and u.tienda_id = e.tienda_id and u.estado = 'disponible'))))`;
  expect(malas).toEqual([]);
}

async function producto(page: Page, nombre: string, llenar: () => Promise<void>) {
  await page.goto("/inventario/nuevo");
  await page.getByLabel("Nombre", { exact: true }).fill(nombre);
  await expect(page.getByRole("radio", { name: "Otra", exact: true })).toBeVisible();
  const cat = page.getByRole("radio", { name: CATEGORIA });
  if (await cat.count()) await cat.click();
  else {
    await page.getByRole("radio", { name: "Otra", exact: true }).click();
    await page.getByLabel("Nombre de la categoría").fill(CATEGORIA);
  }
  await page.getByLabel("Precio de venta").fill("100000");
  await page.getByRole("radio", { name: /^Ya hay unidades/ }).click();
  await llenar();
  await page.getByRole("button", { name: "Guardar producto" }).click();
  await page.waitForURL(/\/inventario\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}
const existencias = (page: Page, nombre: string) =>
  page.getByRole("region", { name: nombre }).locator(".title-3").first();

test("cada tienda lleva su inventario, se hacen traslados y una vende lo que tiene la otra", async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = await entrar(browser, "admin");
  admin.setDefaultTimeout(8000);
  await admin.goto("/admin/tiendas");
  await admin.getByRole("button", { name: "Nueva tienda" }).click();
  await admin.getByRole("textbox", { name: "Nombre" }).fill(NORTE);
  await admin.getByRole("textbox", { name: "Dirección" }).fill("Calle 40 # 5-10");
  await admin.getByRole("button", { name: "Crear tienda" }).click();
  await expect(admin.getByRole("row", { name: /Norte/ })).toContainText("0 personas");

  // Principal registra dos equipos y cinco cables.
  const staff = await entrar(browser, "staff");
  staff.setDefaultTimeout(8000);
  const fono = await producto(staff, "Fono T", async () => {
    await staff.getByText("Este producto tiene IMEI").click();
    await expect(staff.getByText("Quedan en: Principal")).toBeVisible();
    await staff.getByLabel("IMEI", { exact: true }).fill(A);
    await staff.getByLabel("IMEI", { exact: true }).fill(B);
  });
  await producto(staff, "Cable T", () => staff.getByLabel("Cantidad", { exact: true }).fill("5"));

  // Manda un equipo y dos cables a Norte: salen de Principal y no entran a Norte hasta que los reciban.
  await staff.goto("/traslados/nuevo");
  await staff.getByLabel("Agregar producto").fill("fono t");
  await staff.getByRole("button", { name: /^Fono T/ }).click();
  await staff.getByRole("checkbox", { name: B }).click();
  await staff.getByLabel("Agregar producto").fill("cable t");
  await staff.getByRole("button", { name: /^Cable T/ }).click();
  await staff.getByRole("group", { name: "Cable T" }).getByLabel("Cuántos van", { exact: true }).fill("2");
  await staff.getByRole("button", { name: "Enviar 3 unidades" }).click();
  await staff.waitForURL(/\/traslados$/);
  await expect(staff.getByRole("article")).toContainText("En camino");
  await expect(staff.getByRole("button", { name: "Ya llegó" })).toHaveCount(0); // lo recibe la otra tienda
  await cuadra();

  const norte = await entrar(browser, "staff", await cuenta("prueba.norte.staff", "staff"));
  norte.setDefaultTimeout(8000);
  await norte.goto(`/inventario/${fono}`);
  await expect(existencias(norte, "Fono T")).toHaveText("0");
  await expect(norte.getByRole("region", { name: "Fono T" })).toContainText("En otras tiendas: Principal 1");
  await norte.goto("/traslados");
  await norte.getByRole("button", { name: "Ya llegó" }).click();
  await expect(norte.getByRole("article")).toContainText("Recibido por");
  await norte.goto(`/inventario/${fono}`);
  await expect(existencias(norte, "Fono T")).toHaveText("1");
  await cuadra();

  // Principal vende el equipo que está en Norte.
  await staff.goto("/ventas/nueva");
  await staff.getByLabel("Agregar producto").fill("fono t");
  await expect(staff.getByText(`En otras tiendas: ${NORTE} 1`)).toBeVisible();
  await staff.getByRole("button", { name: /^Fono T/ }).click();
  // Escribir un IMEI de Norte sin decir que sale de allá se rechaza.
  await staff.getByText("No está en la lista").click();
  await staff.getByLabel("IMEI", { exact: true }).fill(B);
  await staff.getByLabel("Nombre o razón social").fill(nombrePrueba("Cliente traslado"));
  await staff.getByRole("radio", { name: "Ya pagó" }).click();
  await staff.getByRole("button", { name: "Registrar venta" }).click();
  await expect(staff.getByRole("alert").filter({ hasText: "está en la tienda" })).toBeVisible();
  await staff.getByRole("radio", { name: `${NORTE} (1)` }).click();
  await staff.getByRole("checkbox", { name: B }).click();
  await staff.getByRole("button", { name: "Registrar venta" }).click();
  await staff.waitForURL(/\/ventas\/[0-9a-f-]{36}$/);
  await expect(staff.getByRole("article")).toContainText("Tienda: Principal");
  const venta = staff.url();
  await cuadra();

  // En Norte, un asesor lo entrega sin ver la venta; Principal lo recibe.
  const asesor = await entrar(browser, "staff", await cuenta("prueba.norte.asesor", "asesor"));
  await asesor.getByRole("link", { name: /1 traslado por atender/ }).click();
  await asesor.getByRole("button", { name: "Ya lo envié" }).click();
  await expect(asesor.getByRole("article").first()).toContainText("En camino");
  await expect(asesor.getByText("Cliente traslado")).toHaveCount(0);
  for (const page of [asesor, norte]) {
    await page.goto(venta);
    await expect(page.getByText("Esa venta no existe. Vuelve al registro.")).toBeVisible();
  }
  await staff.goto("/ventas");
  await staff.getByRole("link", { name: /1 traslado por atender/ }).click();
  await staff.getByRole("button", { name: "Ya llegó" }).click();
  await expect(staff.getByRole("article").first()).toContainText("Recibido por");

  // La venta es de Principal en el dashboard y en el registro.
  await admin.goto("/admin/dashboard");
  await expect(admin.getByRole("region", { name: "Por tienda" })).toContainText(NORTE);
  await admin.getByRole("radio", { name: NORTE }).click();
  await expect(admin.getByText("Aún no hay ventas en este periodo.").first()).toBeVisible();
  await admin.goto("/admin/ventas");
  await expect(admin.getByRole("row", { name: /Cliente traslado/ })).toHaveCount(0);
  await admin.getByRole("radio", { name: "Todas", exact: true }).first().click();
  await admin.getByRole("row", { name: /Cliente traslado/ }).click();
  await expect(admin.getByText(`Sale de ${NORTE}`)).toBeVisible();

  // Al anularla, el equipo queda en Principal: allá está.
  await admin.getByRole("button", { name: "Anular venta" }).click();
  await admin.getByRole("dialog").getByLabel("Motivo").fill("Motivo de prueba");
  await admin.getByRole("dialog").getByRole("button", { name: "Anular venta" }).click();
  await expect(admin.getByRole("row", { name: /Cliente traslado/ })).toContainText("Anulada");
  await staff.goto(`/inventario/${fono}`);
  await expect(existencias(staff, "Fono T")).toHaveText("2");
  await cuadra();

  // Un traslado cancelado devuelve la mercancía.
  await staff.goto("/traslados/nuevo");
  await staff.getByLabel("Agregar producto").fill("fono t");
  await staff.getByRole("button", { name: /^Fono T/ }).click();
  await staff.getByRole("checkbox", { name: A }).click();
  await staff.getByRole("button", { name: /^Enviar 1/ }).click();
  await staff.waitForURL(/\/traslados$/);
  await staff.getByRole("button", { name: "Cancelar", exact: true }).click();
  await staff.getByRole("dialog").getByRole("button", { name: "Cancelar traslado" }).click();
  await expect(staff.getByRole("article").filter({ hasText: "Cancelado" })).toBeVisible();
  await staff.goto(`/inventario/${fono}`);
  await expect(existencias(staff, "Fono T")).toHaveText("2");
  await cuadra();

  // Administración escribe de una vez cuánto hay en cada tienda: al crear, al sumar y al corregir.
  const forro = await producto(admin, "Forro T", async () => {
    const por = admin.getByRole("group", { name: "Cantidad por tienda" });
    await por.getByLabel("Principal", { exact: true }).fill("4");
    await por.getByLabel(NORTE, { exact: true }).fill("6");
    await expect(por.getByRole("status")).toHaveText("Total: 10 unidades");
  });
  const enCada = async () =>
    (
      await base()`select t.nombre, e.cantidad from existencias e join variantes v on v.id = e.variante_id
        join tiendas t on t.id = e.tienda_id where v.producto_id = ${forro} order by t.id = 'principal' desc`
    ).map((x) => x.cantidad);
  expect(await enCada()).toEqual([4, 6]);
  const ficha = admin.getByRole("region", { name: "Forro T" });
  await ficha.getByRole("button", { name: "Sumar", exact: true }).click();
  await ficha.getByLabel(NORTE, { exact: true }).fill("5");
  await ficha.getByLabel("Principal", { exact: true }).fill("1");
  await ficha.getByRole("button", { name: "Sumar al inventario" }).click();
  await expect.poll(enCada).toEqual([5, 11]);
  await expect(ficha.getByLabel(NORTE, { exact: true })).toHaveCount(0);
  await ficha.getByRole("button", { name: "Editar", exact: true }).click();
  await ficha.getByLabel("Principal", { exact: true }).fill("7");
  await ficha.getByLabel(NORTE, { exact: true }).fill("9");
  await ficha.getByRole("button", { name: "Guardar cambios" }).click();
  await expect.poll(enCada).toEqual([7, 9]);
  // Con IMEI, cada equipo queda en la tienda donde se escribió.
  const fono2 = await producto(admin, "Fono T dos", async () => {
    await admin.getByText("Este producto tiene IMEI").click();
    for (const [tienda, imei] of [
      ["Principal", "356000000000113"],
      [NORTE, "356000000000114"],
    ])
      await admin.getByRole("group", { name: tienda, exact: true }).getByLabel("IMEI", { exact: true }).fill(imei);
  });
  const equipos = await base()`select u.serial from unidades u join variantes v on v.id = u.variante_id
    join tiendas t on t.id = u.tienda_id where v.producto_id = ${fono2} order by t.id = 'principal' desc`;
  expect(equipos.map((x) => x.serial)).toEqual(["356000000000113", "356000000000114"]);
  await cuadra();

  // Norte todavía tiene cables: no se puede cerrar.
  await admin.goto("/admin/tiendas");
  await admin.getByRole("row", { name: /Norte/ }).click();
  await admin.getByText("Abierta", { exact: true }).click();
  await admin.getByRole("button", { name: "Guardar tienda" }).click();
  await expect(admin.getByText("Todavía tiene productos")).toBeVisible();
  for (const p of [admin, staff, norte, asesor]) await p.context().close();
});
