import { expect, test } from "@playwright/test";
import { entrar, nombrePrueba } from "./ayudas";

// Clientes: la primera venta lo guarda; la segunda carga sus datos con el documento.

test("una venta guarda al cliente y la siguiente lo recuerda", async ({ browser }) => {
  const nombre = nombrePrueba("Clienta Frecuente");
  const staff = await entrar(browser, "staff");
  const campo = (n: string) => staff.getByLabel(n, { exact: true });
  const registrar = async () => {
    await staff.getByLabel("Agregar producto").fill(nombrePrueba("Vidrio"));
    const nuevo = staff.getByRole("button", { name: /como producto nuevo/ });
    await nuevo.click();
    await staff.getByRole("combobox", { name: "Categoría" }).fill(nombrePrueba("Categoría"));
    await campo("Precio por unidad").fill("15000");
    await staff.getByRole("radio", { name: "Ya pagó" }).click();
    await staff.getByRole("button", { name: "Registrar venta" }).click();
    await staff.waitForURL(/\/ventas\/[0-9a-f-]{36}$/);
    await expect(staff.getByRole("article")).toContainText(nombre);
  };

  await staff.goto("/ventas/nueva");
  await campo("Número de documento").fill("1.118.777.001");
  await campo("Nombre o razón social").fill(nombre);
  await campo("Celular").fill("3001234567");
  await campo("Correo").fill("clienta@correo.com");
  await campo("Fecha de nacimiento").fill("1990-05-03");
  await registrar();
  await expect(staff.getByRole("article")).not.toContainText("1990");

  // Sin puntos también la reconoce; al cambiar el documento se quitan sus datos.
  await staff.goto("/ventas/nueva");
  await campo("Número de documento").fill("1118777001");
  await expect(staff.getByText("Cliente registrado.")).toBeVisible();
  await expect(campo("Nombre o razón social")).toHaveValue(nombre);
  await expect(campo("Celular")).toHaveValue("3001234567");
  await expect(campo("Fecha de nacimiento")).toHaveValue("1990-05-03");
  await campo("Número de documento").fill("1118777002");
  await expect(staff.getByText("Cliente registrado.")).toHaveCount(0);
  await expect(campo("Nombre o razón social")).toHaveValue("");
  await expect(campo("Correo")).toHaveValue("");
  await campo("Celular").fill("3110000000");
  await campo("Número de documento").fill("1118777001");
  await expect(campo("Nombre o razón social")).toHaveValue(nombre);
  await expect(campo("Celular")).toHaveValue("3110000000");
  await campo("Correo").fill("");
  await registrar();
  await staff.goto("/admin/clientes");
  await staff.waitForURL(/\/calculadora$/);
  await staff.context().close();

  const admin = await entrar(browser, "admin");
  await admin.goto("/admin/clientes");
  await admin.getByPlaceholder("Buscar nombre, documento o celular").fill("1118777001");
  const fila = admin.getByRole("row", { name: /Clienta Frecuente/ });
  await expect(fila).toHaveCount(1);
  await expect(fila).toContainText("3110000000");
  await expect(fila).toContainText("3 may 1990");
  await expect(fila).toContainText("$ 30.000");
  // El correo en blanco de la segunda venta no borró el guardado.
  await expect(admin.getByLabel("Correo", { exact: true })).toHaveValue("clienta@correo.com");
  await admin.getByLabel("Fecha de nacimiento", { exact: true }).fill("1991-06-04");
  await admin.getByRole("button", { name: "Guardar cliente" }).click();
  await expect(fila).toContainText("4 jun 1991");
  await admin.getByRole("button", { name: "Eliminar cliente" }).click();
  await admin.getByRole("dialog").getByRole("button", { name: "Eliminar cliente" }).click();
  await expect(fila).toHaveCount(0);
  await admin.context().close();
});
