"use server";

import { SEPARADOR, ancestros, conHijas, hijasDe, rutaDe } from "@/lib/categorias";
import { randomUUID } from "node:crypto";
import type {
  Categoria,
  AjustesContratos,
  Datos,
  Producto,
  Rol,
  Tasa,
  TasaEditable,
  Tienda,
  Usuario,
  UsuarioEditable,
} from "@/lib/types";
import { CALCULADORA } from "@/lib/roles";
import { limpiarFicha, limpiarUsuario } from "@/lib/usuarios";
import { MAX_GARANTIA } from "@/lib/ventas";
import { claveCoincide, hashClave } from "./clave";
import { categoriasSql, cubrirMarcasSql, marcasSql, otrasCategoriasSql, productosSql } from "./catalogo";
import { sql } from "./db";
import { Invalido } from "./conSesion";
import { nombreValido, usuarioValido } from "./usuarioValido";
import { abrirSesion, cerrarSesion, usuarioActual } from "./sesion";

// Todas las acciones son endpoints públicos: cada una verifica la sesión y el rol.

export type Resultado = { ok: true; datos: Datos; id?: string } | { ok: false; error: string; sinSesion?: boolean };

const SIN_SESION: Resultado = { ok: false, error: "Tu sesión terminó. Vuelve a ingresar.", sinSesion: true };

/** Cada rol recibe solo lo suyo: las cuentas, solo admin; sin calculadora, solo el catálogo. */
async function leerDatos(rol: Rol): Promise<Datos> {
  const [categorias, marcas, financieras, productos, tasas, usuarios, ajustes, tiendas] = await sql.transaction(
    [
      categoriasSql(),
      marcasSql(),
      sql`select id, nombre from financieras order by orden`,
      productosSql(),
      sql`select id, categoria_id as "categoriaId", marca_id as "marcaId", financiera_id as "financieraId",
            tipo, tasa::float8 as tasa, plazos, inicial_min as "inicialMin", activa,
            actualizado_en as "actualizadoEn", actualizado_por as "actualizadoPor"
          from tasas order by orden`,
      sql`select id, usuario, nombre, rol, activo, tienda_id as "tiendaId", cedula, correo, direccion,
            coalesce(nacimiento::text, '') as nacimiento from usuarios order by lower(nombre)`,
      sql`select tasa_contratos::float8 as tasa, usura::float8 as usura from ajustes where id = 1`,
      sql`select id, nombre, direccion, telefono, activa from tiendas order by creado_en`,
    ],
    { readOnly: true },
  );
  const credito = CALCULADORA.includes(rol);
  return {
    tiendas,
    categorias,
    marcas,
    financieras: credito ? financieras : [],
    productos,
    tasas: credito ? tasas.map((t) => ({ ...t, actualizadoEn: new Date(t.actualizadoEn).toISOString() })) : [],
    usuarios: rol === "admin" ? usuarios : [],
    ajustes: (credito && (ajustes[0] as AjustesContratos | undefined)) || { tasa: 1.9, usura: null },
  } as Datos;
}

/* ---------- Sesión ---------- */

export async function obtenerEstado(): Promise<{ usuario: Usuario; datos: Datos } | null> {
  const usuario = await usuarioActual();
  return usuario ? { usuario, datos: await leerDatos(usuario.rol) } : null;
}

export async function entrar(
  usuario: string,
  clave: string,
  recordar: boolean,
): Promise<{ usuario: Usuario; datos: Datos } | null> {
  const nombre = limpiarUsuario(usuario);
  const filas = await sql`
    select id, usuario, nombre, rol, activo, tienda_id, clave_hash from usuarios where usuario = ${nombre} and activo`;
  const fila = filas[0];
  if (!fila || !claveCoincide(String(clave), fila.clave_hash)) return null;
  await abrirSesion(fila.id, recordar === true);
  const { id, nombre: completo, rol, activo } = fila;
  return {
    usuario: { id, usuario: nombre, nombre: completo, rol, activo, tiendaId: fila.tienda_id },
    datos: await leerDatos(rol),
  };
}

export async function salir() {
  await cerrarSesion();
}

/* ---------- Configuración (solo admin) ---------- */

/** Corre una escritura como admin y devuelve los datos frescos. */
async function comoAdmin(escribir: (admin: Usuario) => Promise<string | void>): Promise<Resultado> {
  const usuario = await usuarioActual();
  if (!usuario) return SIN_SESION;
  if (usuario.rol !== "admin") return { ok: false, error: "Solo administración puede cambiar la configuración." };
  try {
    const id = await escribir(usuario);
    return { ok: true, datos: await leerDatos("admin"), id: id ?? undefined };
  } catch (e) {
    if (e instanceof Invalido) return { ok: false, error: e.message };
    // 23505: unique_violation · 23503: foreign_key_violation
    const codigo = (e as { code?: string }).code;
    if (codigo === "23505")
      return { ok: false, error: "Ya existe un registro igual; cambia el nombre o la combinación." };
    // Eliminar algo del que dependen movimientos o combos borraría la historia del inventario.
    if (codigo === "23001" || (codigo === "23503" && /delete on table/.test((e as Error).message)))
      return {
        ok: false,
        error: "Tiene productos con historia en el inventario o dentro de un combo. Desactívalos en vez de eliminar.",
      };
    if (codigo === "23503")
      return { ok: false, error: "Lo que elegiste ya no existe. Recarga la página y vuelve a intentar." };
    console.error(e);
    return { ok: false, error: "No se pudo guardar. Revisa tu conexión y vuelve a intentar." };
  }
}

const leerCategorias = async () => (await categoriasSql()) as Categoria[];

/** Nombre libre entre las que están en el mismo lugar; puede repetirse dentro de otra. */
function nombreLibre(lista: Categoria[], nombre: string, padreId: string | null, id?: string) {
  const limpio = nombreValido(nombre);
  if (limpio.includes(SEPARADOR)) throw new Invalido(`El nombre no puede llevar «${SEPARADOR}».`);
  if (hijasDe(lista, padreId).some((c) => c.id !== id && c.nombre.toLowerCase() === limpio.toLowerCase()))
    throw new Invalido(`Ya hay una categoría «${limpio}» en ese lugar; escribe otro nombre.`);
  return limpio;
}

/** Crea una o varias en el mismo lugar. */
export async function crearCategorias(nombres: string[], padreId: string | null) {
  return comoAdmin(async () => {
    const lista = await leerCategorias();
    const padre = padreId || null;
    if (!Array.isArray(nombres) || !nombres.length || nombres.length > 30)
      throw new Invalido("Escribe entre 1 y 30 categorías.");
    const nuevas: Categoria[] = [];
    for (const n of nombres)
      nuevas.push({ id: randomUUID(), nombre: nombreLibre([...lista, ...nuevas], n, padre), padreId: padre });
    await sql.transaction(
      nuevas.map((c) => sql`insert into categorias (id, nombre, padre_id) values (${c.id}, ${c.nombre}, ${padre})`),
    );
    return nuevas[0].id;
  });
}

export async function actualizarCategoria(id: string, nombre: string, padreId: string | null) {
  return comoAdmin(async () => {
    const lista = await leerCategorias();
    const padre = padreId || null;
    const propias = conHijas(lista, id);
    if (padre && propias.has(padre)) throw new Invalido("Una categoría no puede quedar dentro de sí misma.");
    await sql.transaction([
      sql`update categorias set nombre = ${nombreLibre(lista, nombre, padre, id)}, padre_id = ${padre} where id = ${id}`,
      cubrirMarcasSql(),
    ]);
  });
}

/**
 * Nada que siga en otra categoría se borra. Si está dentro de otra, sus productos y marcas suben a ella; si es
 * principal, se lleva (on delete cascade) los que solo estaban ahí. Sus tasas se borran siempre.
 */
export async function eliminarCategoria(id: string) {
  return comoAdmin(async () => {
    const lista = await leerCategorias();
    if (hijasDe(lista, id).length)
      throw new Invalido("Tiene categorías adentro. Primero muévelas a otro lugar o elimínalas.");
    const padre = lista.find((c) => c.id === id)?.padreId ?? null;
    await sql.transaction([
      sql`insert into producto_categorias (producto_id, categoria_id)
        select producto_id, ${padre}::text from producto_categorias where categoria_id = ${id} and ${padre}::text is not null
        union select id, ${padre}::text from productos where categoria_id = ${id} and ${padre}::text is not null
        on conflict do nothing`,
      sql`insert into marca_categorias (marca_id, categoria_id)
        select marca_id, ${padre}::text from marca_categorias where categoria_id = ${id} and ${padre}::text is not null
        on conflict do nothing`,
      // La principal del producto pasa a la que la contiene o, si no hay, a otra de las suyas.
      sql`update productos p set categoria_id = x.categoria_id
        from (select distinct on (producto_id) producto_id, categoria_id from producto_categorias
          where categoria_id <> ${id} order by producto_id, (categoria_id = ${padre ?? ""}) desc, categoria_id) x
        where x.producto_id = p.id and p.categoria_id = ${id}`,
      sql`delete from producto_categorias x using productos p where p.id = x.producto_id and p.categoria_id = x.categoria_id`,
      sql`delete from categorias where id = ${id}`,
      cubrirMarcasSql(),
      sql`delete from marcas m where not exists (select 1 from marca_categorias k where k.marca_id = m.id)`,
    ]);
  });
}

/** Ids de categorías que existen, sin repetir y en el orden elegido. */
function categoriasElegidas(lista: Categoria[], ids: string[]): string[] {
  const elegidas = [...new Set(Array.isArray(ids) ? ids.map(String) : [])].slice(0, 30);
  if (!elegidas.length) throw new Invalido("Elige al menos una categoría.");
  if (elegidas.some((id) => !lista.some((c) => c.id === id)))
    throw new Invalido("Una de las categorías ya no existe. Recarga la página y vuelve a intentar.");
  return elegidas;
}

async function marcaValida(nombre: string, categoriaIds: string[], id = "") {
  const limpio = nombreValido(nombre);
  if ((await sql`select 1 from marcas where lower(nombre) = lower(${limpio}) and id <> ${id}`).length)
    throw new Invalido(`La marca «${limpio}» ya existe; escribe otro nombre.`);
  const lista = await leerCategorias();
  return { limpio, lista, ids: categoriasElegidas(lista, categoriaIds) };
}

const enlazarMarca = (id: string, categoriaIds: string[]) => sql`insert into marca_categorias (marca_id, categoria_id)
  select ${id}, unnest(${categoriaIds}::text[]) on conflict do nothing`;

/** Agrega marcas a una categoría. Las que ya existen en otra solo se ponen también aquí. */
export async function agregarMarcas(nombres: string[], categoriaId: string) {
  return comoAdmin(async () => {
    const [categoria] = categoriasElegidas(await leerCategorias(), [categoriaId]);
    if (!Array.isArray(nombres) || !nombres.length || nombres.length > 30)
      throw new Invalido("Escribe entre 1 y 30 marcas.");
    const limpios = [...new Map(nombres.map((n) => [nombreValido(n).toLowerCase(), nombreValido(n)])).values()];
    await sql.transaction(
      limpios.flatMap((nombre) => [
        sql`insert into marcas (id, nombre) select ${randomUUID()}, ${nombre}
          where not exists (select 1 from marcas where lower(nombre) = lower(${nombre}))`,
        sql`insert into marca_categorias (marca_id, categoria_id)
          select id, ${categoria} from marcas where lower(nombre) = lower(${nombre}) on conflict do nothing`,
      ]),
    );
  });
}

/** Pasa una marca a otra categoría con los productos y las tasas que tiene directamente en la primera. */
export async function moverMarca(id: string, desde: string, hacia: string) {
  return comoAdmin(async () => {
    const [origen, destino] = categoriasElegidas(await leerCategorias(), [desde, hacia]);
    if (!destino) throw new Invalido("La marca ya está en esa categoría.");
    const [choque] = await sql`select 1 from tasas a join tasas b
      on b.marca_id = a.marca_id and b.financiera_id = a.financiera_id and b.categoria_id = ${destino}
      where a.marca_id = ${id} and a.categoria_id = ${origen} limit 1`;
    if (choque)
      throw new Invalido("La marca ya tiene tasas de la misma financiera en las dos categorías. Elimina antes una.");
    await sql.transaction([
      sql`update tasas set categoria_id = ${destino} where marca_id = ${id} and categoria_id = ${origen}`,
      sql`insert into producto_categorias (producto_id, categoria_id)
        select x.producto_id, ${destino} from producto_categorias x join productos p on p.id = x.producto_id
        where p.marca_id = ${id} and x.categoria_id = ${origen} on conflict do nothing`,
      sql`delete from producto_categorias x using productos p
        where p.id = x.producto_id and p.marca_id = ${id} and x.categoria_id = ${origen}`,
      sql`update productos set categoria_id = ${destino} where marca_id = ${id} and categoria_id = ${origen}`,
      sql`delete from producto_categorias x using productos p where p.id = x.producto_id and p.categoria_id = x.categoria_id`,
      sql`delete from marca_categorias where marca_id = ${id} and categoria_id = ${origen}`,
      enlazarMarca(id, [destino]),
      cubrirMarcasSql(),
    ]);
  });
}

export async function actualizarMarca(id: string, nombre: string, categoriaIds: string[]) {
  return comoAdmin(async () => {
    const { limpio, lista, ids } = await marcaValida(nombre, categoriaIds, id);
    // Quitarle una categoría no puede dejar tasas ni productos sueltos.
    const [tasa] = await sql`select categoria_id as c from tasas where marca_id = ${id}
      and categoria_id <> all(${ids}::text[]) limit 1`;
    if (tasa) throw new Invalido(`Tiene tasas en «${rutaDe(lista, tasa.c)}». Elimínalas primero en Tasas de crédito.`);
    const usadas = await sql`select categoria_id as c from productos where marca_id = ${id}
      union select x.categoria_id from producto_categorias x join productos p on p.id = x.producto_id where p.marca_id = ${id}`;
    const suelta = usadas.find(({ c }) => !ancestros(lista, c).some((a) => ids.includes(a.id)));
    if (suelta) throw new Invalido(`Tiene productos en «${rutaDe(lista, suelta.c)}». Muévelos o elimínalos primero.`);
    await sql.transaction([
      sql`update marcas set nombre = ${limpio} where id = ${id}`,
      sql`delete from marca_categorias where marca_id = ${id} and categoria_id <> all(${ids}::text[])`,
      enlazarMarca(id, ids),
    ]);
  });
}

// Eliminar una marca o una financiera arrastra lo que depende (on delete cascade): sus tasas y productos.
export async function eliminarMarca(id: string) {
  return comoAdmin(async () => {
    await sql`delete from marcas where id = ${id}`;
  });
}

export async function crearFinanciera(nombre: string) {
  return comoAdmin(async () => {
    const id = randomUUID();
    await sql`insert into financieras (id, nombre) values (${id}, ${nombreValido(nombre)})`;
    return id;
  });
}

export async function actualizarFinanciera(id: string, nombre: string) {
  return comoAdmin(async () => {
    await sql`update financieras set nombre = ${nombreValido(nombre)} where id = ${id}`;
  });
}

export async function eliminarFinanciera(id: string) {
  return comoAdmin(async () => {
    await sql`delete from financieras where id = ${id}`;
  });
}

type ProductoEditable = Omit<Producto, "id" | "tipo" | "descontinuado" | "seVende">;

function productoValido(p: ProductoEditable) {
  const precio = Number(p.precio);
  if (!Number.isInteger(precio) || precio < 0 || precio > 9_999_999_999)
    throw new Invalido("Escribe el precio en pesos, sin decimales.");
  const garantia = Number(p.garantia ?? 0);
  if (!Number.isInteger(garantia) || garantia < 0 || garantia > MAX_GARANTIA)
    throw new Invalido(`Escribe la garantía en meses, entre 0 y ${MAX_GARANTIA}.`);
  return { nombre: nombreValido(p.nombre), marcaId: String(p.marcaId), precio, activo: p.activo === true, garantia };
}

export async function crearProducto(datos: ProductoEditable) {
  return comoAdmin(async () => {
    const p = productoValido(datos);
    const [principal, ...otras] = categoriasElegidas(await leerCategorias(), datos.categoriaIds);
    const id = randomUUID();
    await sql.transaction([
      sql`
      insert into productos (id, categoria_id, marca_id, nombre, precio, activo, garantia)
      select ${id}, ${principal}, m.id, ${p.nombre}, ${p.precio}, ${p.activo}, ${p.garantia} from marcas m where m.id = ${p.marcaId}`,
      sql`insert into variantes (id, producto_id) select ${randomUUID()}, id from productos where id = ${id}`,
      otrasCategoriasSql(id, otras),
      cubrirMarcasSql(),
    ]);
    return id;
  });
}

export async function actualizarProducto(id: string, datos: ProductoEditable) {
  return comoAdmin(async () => {
    const p = productoValido(datos);
    const [principal, ...otras] = categoriasElegidas(await leerCategorias(), datos.categoriaIds);
    await sql.transaction([
      sql`
      update productos set nombre = ${p.nombre}, precio = ${p.precio}, activo = ${p.activo}, garantia = ${p.garantia},
        marca_id = m.id, categoria_id = ${principal}
      from marcas m where m.id = ${p.marcaId} and productos.id = ${id}`,
      sql`delete from producto_categorias where producto_id = ${id}`,
      otrasCategoriasSql(id, otras),
      cubrirMarcasSql(),
    ]);
  });
}

/** Descontinuado no recibe mercancía y se vende solo lo que queda; conserva su historia y se puede devolver. */
export async function descontinuarProducto(id: string, si: boolean) {
  return comoAdmin(async () => {
    const filas = await sql`update productos set descontinuado = ${si === true} where id = ${String(id)} returning id`;
    if (!filas.length) throw new Invalido("Ese producto ya no existe. Recarga la página.");
  });
}

export async function eliminarProducto(id: string) {
  return comoAdmin(async () => {
    await sql`delete from productos where id = ${id}`;
  });
}

function tasaValida(t: TasaEditable) {
  const tasa = Number(t.tasa);
  const inicialMin = Number(t.inicialMin);
  const plazos = [...new Set((t.plazos ?? []).map(Number))].sort((a, b) => a - b);
  if (t.tipo !== "mensual" && t.tipo !== "ea") throw new Invalido("Elige el tipo de tasa.");
  if (!(tasa > 0 && tasa <= 100)) throw new Invalido("Escribe una tasa mayor que 0, por ejemplo 2,1.");
  if (!plazos.length || plazos.some((p) => !Number.isInteger(p) || p < 1 || p > 120))
    throw new Invalido("Elige al menos un plazo.");
  if (!Number.isInteger(inicialMin) || inicialMin < 0 || inicialMin > 90)
    throw new Invalido("Escribe un porcentaje entero entre 0 y 90.");
  return { tipo: t.tipo, tasa, plazos, inicialMin, activa: t.activa === true };
}

export async function crearTasa(clave: Pick<Tasa, "categoriaId" | "marcaId" | "financieraId">, datos: TasaEditable) {
  return comoAdmin(async (admin) => {
    const t = tasaValida(datos);
    const id = randomUUID();
    await sql`
      insert into tasas (id, categoria_id, marca_id, financiera_id, tipo, tasa, plazos, inicial_min, activa, actualizado_por)
      select ${id}, m.categoria_id, m.marca_id, ${clave.financieraId}, ${t.tipo}, ${t.tasa}, ${t.plazos}::int[],
        ${t.inicialMin}, ${t.activa}, ${admin.nombre}
      from marca_categorias m where m.marca_id = ${clave.marcaId} and m.categoria_id = ${clave.categoriaId}`;
    return id;
  });
}

export async function actualizarTasa(id: string, datos: TasaEditable) {
  return comoAdmin(async (admin) => {
    const t = tasaValida(datos);
    await sql`
      update tasas set tipo = ${t.tipo}, tasa = ${t.tasa}, plazos = ${t.plazos}::int[], inicial_min = ${t.inicialMin},
        activa = ${t.activa}, actualizado_en = now(), actualizado_por = ${admin.nombre}
      where id = ${id}`;
  });
}

export async function eliminarTasa(id: string) {
  return comoAdmin(async () => {
    await sql`delete from tasas where id = ${id}`;
  });
}

/* ---------- Tiendas ---------- */

/** Crea una tienda, o cambia la de `id`. */
export async function guardarTienda(id: string | null, datos: Omit<Tienda, "id">) {
  return comoAdmin(async () => {
    const nombre = nombreValido(datos?.nombre);
    const corto = (v: unknown, max: number) =>
      String(v ?? "")
        .trim()
        .slice(0, max);
    const [direccion, telefono, activa] = [
      corto(datos?.direccion, 160),
      corto(datos?.telefono, 40),
      datos?.activa === true,
    ];
    const repetida =
      await sql`select 1 from tiendas where lower(nombre) = lower(${nombre}) and id is distinct from ${id}::text`;
    if (repetida.length) throw new Invalido("Ya hay una tienda con ese nombre; escribe otro.");
    if (!id) {
      const nueva = randomUUID();
      await sql`insert into tiendas (id, nombre, direccion, telefono, activa) values (${nueva}, ${nombre}, ${direccion}, ${telefono}, ${activa})`;
      return nueva;
    }
    if (!activa) {
      // Cerrarla no puede dejar productos, personas ni traslados sin tienda.
      const [f] = await sql`select
        exists (select 1 from existencias where tienda_id = ${id} and cantidad <> 0) as productos,
        exists (select 1 from usuarios where tienda_id = ${id} and activo) as personas,
        exists (select 1 from traslados where ${id} in (origen_id, destino_id) and estado in ('pendiente', 'enviado')) as traslados,
        exists (select 1 from tiendas where activa and id <> ${id}) as otra`;
      if (!f.otra) throw new Invalido("Es la única tienda activa: crea otra antes de cerrarla.");
      if (f.productos) throw new Invalido("Todavía tiene productos: trasládalos a otra tienda antes de cerrarla.");
      if (f.traslados) throw new Invalido("Tiene traslados sin terminar. Recíbelos o cancélalos primero.");
      if (f.personas) throw new Invalido("Tiene personas asignadas: cámbialas de tienda en Usuarios y roles.");
    }
    await sql`update tiendas set nombre = ${nombre}, direccion = ${direccion}, telefono = ${telefono}, activa = ${activa} where id = ${id}`;
  });
}

/** Solo una tienda sin historia se puede eliminar; las demás se cierran. */
export async function eliminarTienda(id: string) {
  return comoAdmin(async () => {
    try {
      await sql`delete from tiendas where id = ${String(id)}`;
    } catch (e) {
      if (!["23001", "23503"].includes((e as { code?: string }).code ?? "")) throw e;
      throw new Invalido("Ya tiene personas, ventas o movimientos. En vez de eliminarla, desactívala.");
    }
  });
}

/* ---------- Usuarios y roles ---------- */

export async function crearUsuario(datos: UsuarioEditable) {
  return comoAdmin(async () => {
    // El usuario de una cuenta nueva es siempre su cédula.
    const { cedula } = limpiarFicha(datos);
    if (!cedula) throw new Invalido("Escribe la cédula: con ese número ingresa.");
    const u = usuarioValido({ ...datos, usuario: cedula }, true);
    const id = randomUUID();
    await sql`
      insert into usuarios (id, tienda_id, usuario, nombre, rol, activo, clave_hash, cedula, correo, direccion, nacimiento)
      values (${id}, ${u.tiendaId}, ${u.usuario}, ${u.nombre}, ${u.rol}, ${u.activo}, ${hashClave(u.clave)},
        ${u.cedula}, ${u.correo}, ${u.direccion}, ${u.nacimiento || null}::date)`;
    return id;
  });
}

// Nadie se quita a sí mismo el acceso: así siempre queda un administrador activo.
export async function actualizarUsuario(id: string, datos: UsuarioEditable) {
  return comoAdmin(async (admin) => {
    const u = usuarioValido(datos, false);
    if (id === admin.id && (u.rol !== "admin" || !u.activo))
      throw new Invalido(
        "No puedes quitarte el rol de administrador ni desactivar tu cuenta; pídeselo a otro administrador.",
      );
    await sql`
      update usuarios set usuario = ${u.usuario}, nombre = ${u.nombre}, rol = ${u.rol}, activo = ${u.activo}, tienda_id = ${u.tiendaId},
        cedula = ${u.cedula}, correo = ${u.correo}, direccion = ${u.direccion}, nacimiento = ${u.nacimiento || null}::date,
        clave_hash = coalesce(${u.clave ? hashClave(u.clave) : null}, clave_hash)
      where id = ${id}`;
  });
}

export async function eliminarUsuario(id: string) {
  return comoAdmin(async (admin) => {
    if (id === admin.id) throw new Invalido("No puedes eliminar tu propia cuenta; pídeselo a otro administrador.");
    await sql`delete from usuarios where id = ${id}`;
  });
}

/* ---------- Contratos: tasa del mes ---------- */

export async function guardarAjustes(datos: AjustesContratos) {
  return comoAdmin(async (admin) => {
    const tasa = Number(datos.tasa);
    const usura = datos.usura == null ? null : Number(datos.usura);
    if (!(tasa > 0 && tasa <= 10)) throw new Invalido("Escribe la tasa mensual, por ejemplo 1,9.");
    if (usura != null && !(usura > 0 && usura <= 10))
      throw new Invalido("Escribe la usura mensual, por ejemplo 2,1, o déjala vacía.");
    await sql`
      insert into ajustes (id, tasa_contratos, usura, actualizado_por) values (1, ${tasa}, ${usura}, ${admin.nombre})
      on conflict (id) do update set tasa_contratos = excluded.tasa_contratos, usura = excluded.usura,
        actualizado_en = now(), actualizado_por = excluded.actualizado_por`;
  });
}
