import { randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { expect, test, type Page } from "@playwright/test";
import { hashClave } from "@/server/clave";
import { entrar, nombrePrueba } from "./ayudas";
import { cargarEntorno } from "./entorno";

// Coordinador: supervisa ventas sin anular ni configurar. Ejecutivo: vende y cotiza, sin contratos.

async function cuentaDe(usuario: string, rol: string) {
  cargarEntorno();
  const clave = randomBytes(12).toString("base64url");
  const sql = neon(process.env.DATABASE_URL!);
  await sql`insert into usuarios (usuario, nombre, rol, clave_hash) values (${usuario}, ${`Prueba ${rol}`}, ${rol}, ${hashClave(clave)})
    on conflict (usuario) do update set rol = excluded.rol, clave_hash = excluded.clave_hash, activo = true`;
  return { usuario, clave };
}

async function vender(page: Page, cliente: string) {
  await page.goto("/ventas/nueva");
  await page.getByLabel("Agregar producto").fill(nombrePrueba("Cable"));
  await page.getByRole("button", { name: /como producto nuevo/ }).click();
  await page.getByRole("combobox", { name: "Categoría" }).fill(nombrePrueba("Categoría"));
  await page.getByLabel("Precio por unidad").fill("20000");
  await page.getByLabel("Número de documento").fill("1118999001");
  await page.getByLabel("Nombre o razón social").fill(cliente);
  await page.getByRole("radio", { name: "Pendiente de pago" }).click();
  await page.getByRole("button", { name: "Registrar venta" }).click();
  await page.waitForURL(/\/ventas\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("article")).toContainText(cliente);
}

/** Repite una llamada al servidor con la sesión de otra persona. */
const repetir = async (page: Page, ruta: string, { accion, cuerpo }: { accion: string; cuerpo: string }) =>
  (
    await page.request.post(ruta, {
      headers: { "next-action": accion, accept: "text/x-component", "content-type": "text/plain;charset=UTF-8" },
      data: cuerpo,
    })
  ).text();

test("ejecutivo y coordinador hacen solo lo que su rol permite", async ({ browser }) => {
  const cliente = nombrePrueba("Cliente del ejecutivo");
  const staff = await entrar(browser, "staff");
  await vender(staff, nombrePrueba("Cliente ajeno"));
  const contratos: { accion: string; cuerpo: string }[] = [];
  staff.on("request", (r) => {
    const accion = r.headers()["next-action"];
    if (accion) contratos.push({ accion, cuerpo: r.postData() ?? "[]" });
  });
  await staff.goto("/contratos");
  await staff.waitForLoadState("networkidle");
  await staff.context().close();

  // Ejecutivo: calculadora con tasas y sus ventas; nada de contratos ni administración.
  const ejecutivo = await entrar(browser, "staff", await cuentaDe("prueba.ejecutivo", "ejecutivo"));
  await ejecutivo.waitForURL(/\/calculadora$/);
  await expect(ejecutivo.getByText(/Tasas actualizadas/)).toBeVisible();
  await ejecutivo.getByRole("button", { name: /Cuenta de/ }).click();
  await expect(ejecutivo.getByText("Ejecutivo de ventas")).toBeVisible();
  await expect(ejecutivo.getByRole("menuitem", { name: /contrato/i })).toHaveCount(0);
  await vender(ejecutivo, cliente);
  await ejecutivo.goto("/ventas");
  await expect(ejecutivo.getByRole("link", { name: /Cliente del ejecutivo/ })).toBeVisible();
  await expect(ejecutivo.getByRole("link", { name: /Cliente ajeno/ })).toHaveCount(0);
  for (const ruta of ["/contratos", "/admin/dashboard", "/admin/clientes"]) {
    await ejecutivo.goto(ruta);
    await ejecutivo.waitForURL(/\/calculadora$/);
  }
  const intentos = await Promise.all(contratos.map((c) => repetir(ejecutivo, "/contratos", c)));
  expect(intentos.join("\n")).toContain("Tu rol no tiene acceso a esta sección.");
  await ejecutivo.context().close();

  // Coordinador: ve todo el equipo y cambia pagos.
  const coordina = await entrar(browser, "admin", await cuentaDe("prueba.coordina", "coordinador"));
  await coordina.waitForURL(/\/admin\/dashboard$/);
  const menu = coordina.getByRole("navigation").getByRole("button");
  await expect(menu.filter({ hasText: /Dashboard|Clientes|Ventas/ })).toHaveCount(3);
  await expect(menu.filter({ hasText: /Usuarios|Tasas|Contratos|Productos/ })).toHaveCount(0);
  await coordina.goto("/admin/ventas");
  await expect(coordina.getByRole("row", { name: /Cliente ajeno/ })).toBeVisible();
  await coordina.getByRole("row", { name: /Cliente del ejecutivo/ }).click();
  const detalle = coordina.getByRole("complementary", { name: "Detalle de la venta" });
  await detalle.getByRole("button", { name: "Marcar como pagada" }).click();
  await detalle.getByRole("button", { name: "Devolver a pendiente de pago" }).click();
  await expect(detalle.getByRole("button", { name: "Marcar como pagada" })).toBeVisible();
  await expect(detalle.getByRole("button", { name: "Anular venta" })).toHaveCount(0);
  await coordina.goto("/admin/clientes");
  await coordina.getByPlaceholder("Buscar nombre, documento o celular").fill("1118999001");
  await expect(coordina.getByLabel("Número de documento")).toBeDisabled();
  await expect(coordina.getByRole("button", { name: /Nuevo cliente|Guardar cliente|Eliminar cliente/ })).toHaveCount(0);
  for (const ruta of ["/admin/usuarios", "/admin/tasas", "/contratos", "/calculadora"]) {
    await coordina.goto(ruta);
    await coordina.waitForURL(/\/admin\/dashboard$/);
  }

  // En el inventario busca y mira, pero no reorganiza.
  await coordina.goto("/admin/productos");
  await coordina.waitForURL(/\/inventario$/);
  await expect(coordina.getByRole("heading", { name: "Inventario" })).toBeVisible();
  await expect(coordina.locator("[data-fila]").first()).toHaveAttribute("draggable", "false");
  await expect(coordina.getByRole("button", { name: /^Nueva categoría/ })).toHaveCount(0);
  await expect(coordina.getByText("Costo de lo que hay")).toHaveCount(0);

  // La anulación que pide administración, repetida como coordinador, se rechaza.
  const admin = await entrar(browser, "admin");
  await admin.goto("/admin/ventas");
  await admin.getByRole("row", { name: /Cliente del ejecutivo/ }).click();
  await admin.getByRole("button", { name: "Anular venta" }).click();
  let anular: { accion: string; cuerpo: string } | undefined;
  await admin.route("**/admin/ventas", (r) => {
    const cuerpo = r.request().postData() ?? "";
    if (!cuerpo.includes("Motivo de prueba")) return r.continue();
    anular = { accion: r.request().headers()["next-action"], cuerpo };
    return r.abort();
  });
  await admin.getByRole("dialog").getByLabel("Motivo").fill("Motivo de prueba");
  await admin.getByRole("dialog").getByRole("button", { name: "Anular venta" }).click();
  await expect.poll(() => anular?.accion).toBeTruthy();
  expect(await repetir(coordina, "/admin/ventas", anular!)).toContain("Solo administración puede hacer esto.");
  await admin.unroute("**/admin/ventas");
  await admin.reload();
  await expect(admin.getByRole("row", { name: /Cliente del ejecutivo/ })).not.toContainText("Anulada");
  await coordina.context().close();
  await admin.context().close();
});
