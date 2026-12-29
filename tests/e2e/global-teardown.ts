import { rmSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { del, list } from "@vercel/blob";
import { ARCHIVO_ESTADO, MARCA, cargarEntorno } from "./entorno";

// Borra los contratos de prueba con sus fotos y la cuenta temporal.

export default async function globalTeardown() {
  cargarEntorno();
  const sql = neon(process.env.DATABASE_URL!);
  const filas = await sql`delete from contratos where cliente->>'nombre' like ${"%" + MARCA + "%"} returning id`;
  for (const { id } of filas) {
    const { blobs } = await list({ prefix: `contratos/${id}/` });
    if (blobs.length) await del(blobs.map((b) => b.pathname));
  }
  const ventas =
    await sql`delete from ventas where cliente->>'nombre' like ${"%" + MARCA + "%"} returning id, soportes`;
  for (const v of ventas)
    if (v.soportes.length) await del(v.soportes.map((s: { archivo: string }) => `ventas/${v.id}/${s.archivo}`));
  const tiendas = (await sql`select id from tiendas where nombre like ${"%" + MARCA + "%"}`).map((t) => t.id);
  await sql`delete from traslados where origen_id = any(${tiendas}::text[]) or destino_id = any(${tiendas}::text[])`;
  await sql`delete from clientes where nombre like ${"%" + MARCA + "%"}`;
  // Los movimientos y combos protegen sus variantes: se quitan antes que la categoría.
  const prueba = "%" + MARCA + "%";
  await sql`delete from combo_items where producto_id in (select p.id from productos p join categorias c on c.id = p.categoria_id where c.nombre like ${prueba})`;
  await sql`delete from movimientos where variante_id in (select v.id from variantes v join productos p on p.id = v.producto_id
    join categorias c on c.id = p.categoria_id where c.nombre like ${prueba})`;
  await sql`delete from conteos where categoria_id in (select id from categorias where nombre like ${prueba})`;
  // La categoría de prueba se lleva sus productos; las marcas que solo estaban ahí quedan sueltas.
  await sql`delete from categorias where nombre like ${"%" + MARCA + "%"}`;
  await sql`delete from marcas m where not exists (select 1 from marca_categorias k where k.marca_id = m.id)`;
  await sql`delete from usuarios where usuario in ('prueba.e2e', 'prueba.coordina', 'prueba.ejecutivo', 'prueba.norte.staff', 'prueba.norte.asesor')
    or nombre in ('Asesor de pruebas', 'Registro de pruebas', 'Registro de pruebas previo')`;
  await sql`delete from invitaciones where creado_por = 'Admin de pruebas'`;
  await sql`delete from tiendas where id = any(${tiendas}::text[])`;
  rmSync(ARCHIVO_ESTADO, { force: true });
  console.log(`Limpieza: ${filas.length} contratos de prueba borrados.`);
}
