import "server-only";
import type { resolverCatalogo } from "@/lib/ventas";
import { sql } from "./db";

// Consultas del catálogo que comparten la configuración, el inventario y las ventas.
// `productos.categoria_id` es la categoría principal; `producto_categorias` guarda solo las otras.

export const categoriasSql = () => sql`select id, nombre, padre_id as "padreId" from categorias order by orden`;
export const marcasSql = () => sql`select m.id, m.nombre,
    array(select k.categoria_id from marca_categorias k join categorias c on c.id = k.categoria_id
      where k.marca_id = m.id order by c.orden) as "categoriaIds"
  from marcas m order by m.orden`;
export const productosSql = () => sql`select p.id, p.marca_id as "marcaId", p.nombre,
    p.precio::float8 as precio, p.activo, p.garantia, p.tipo, p.descontinuado,
    p.activo and (not p.descontinuado or exists (select 1 from variantes v
      where v.producto_id = p.id and v.activa and v.existencias > 0)) as "seVende",
    p.categoria_id || array(select x.categoria_id from producto_categorias x
      where x.producto_id = p.id and x.categoria_id <> p.categoria_id order by x.categoria_id) as "categoriaIds"
  from productos p order by p.orden`;

/** Categorías y marcas que `resolverCatalogo` pide crear. */
export const nuevosSql = ({ categorias, marcas }: ReturnType<typeof resolverCatalogo>["nuevos"]) => [
  ...categorias.map(
    (c) => sql`insert into categorias (id, nombre, padre_id) values (${c.id}, ${c.nombre}, ${c.padreId ?? null})`,
  ),
  ...marcas.map((m) => sql`insert into marcas (id, nombre) values (${m.id}, ${m.nombre})`),
];

/** Pone un producto también en otras categorías, además de la principal. */
export const otrasCategoriasSql = (productoId: string, ids: string[]) => sql`
  insert into producto_categorias (producto_id, categoria_id)
  select p.id, c.id from productos p join categorias c on c.id = any(${ids}::text[]) and c.id <> p.categoria_id
  where p.id = ${productoId} on conflict do nothing`;

/**
 * Una marca está en toda categoría donde tiene productos, directamente o por una que la contiene.
 * Si falta, se agrega a la principal. Corre después de crear o mover productos y categorías.
 */
export const cubrirMarcasSql = () => sql`
  with recursive arriba as (
    select id as hoja, id, padre_id from categorias
    union
    select a.hoja, c.id, c.padre_id from arriba a join categorias c on c.id = a.padre_id
  ), usa as (
    select marca_id, categoria_id from productos
    union
    select p.marca_id, x.categoria_id from productos p join producto_categorias x on x.producto_id = p.id
  )
  insert into marca_categorias (marca_id, categoria_id)
  select distinct u.marca_id, a.id from usa u join arriba a on a.hoja = u.categoria_id and a.padre_id is null
  where not exists (select 1 from marca_categorias k join arriba b on b.id = k.categoria_id
    where k.marca_id = u.marca_id and b.hoja = u.categoria_id)
  on conflict do nothing`;
