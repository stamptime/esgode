// Prepara la base de datos y administra usuarios.
//
//   node --env-file=.env.local scripts/db.mjs setup
//       Crea las tablas y, si están vacías, carga los datos de ejemplo.
//   node --env-file=.env.local scripts/db.mjs usuario <usuario> "<Nombre>" <admin|staff|asesor|ejecutivo|coordinador> <contraseña>
//       Crea el usuario o le cambia nombre, rol y contraseña.
//   node --env-file=.env.local scripts/db.mjs desactivar <usuario>

import { neon } from "@neondatabase/serverless";
import { CATEGORIAS, FINANCIERAS, MARCAS, PRODUCTOS, TASAS_SEMILLA } from "../src/lib/seed.ts";
import { hashClave } from "../src/server/clave.ts";

const sql = neon(process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL);
const [comando, ...args] = process.argv.slice(2);

async function setup() {
  await sql.transaction([
    sql`create table if not exists usuarios (
      id text primary key default gen_random_uuid()::text,
      usuario text not null unique,
      nombre text not null,
      rol text not null constraint usuarios_rol_check check (rol in ('admin', 'staff', 'asesor')),
      activo boolean not null default true,
      clave_hash text not null)`,
    sql`create table if not exists categorias (
      id text primary key, nombre text not null, orden serial)`,
    sql`create table if not exists marcas (
      id text primary key,
      categoria_id text not null references categorias on delete cascade,
      nombre text not null, orden serial)`,
    sql`create table if not exists financieras (
      id text primary key, nombre text not null, orden serial)`,
    sql`create table if not exists productos (
      id text primary key,
      categoria_id text not null references categorias on delete cascade,
      marca_id text not null references marcas on delete cascade,
      nombre text not null,
      precio bigint not null check (precio > 0),
      activo boolean not null default true, orden serial)`,
    sql`create table if not exists tasas (
      id text primary key,
      categoria_id text not null references categorias on delete cascade,
      marca_id text not null references marcas on delete cascade,
      financiera_id text not null references financieras on delete cascade,
      tipo text not null check (tipo in ('mensual', 'ea')),
      tasa numeric(6, 3) not null check (tasa > 0),
      plazos int[] not null,
      inicial_min int not null default 0,
      activa boolean not null default true,
      actualizado_en timestamptz not null default now(),
      actualizado_por text not null default '',
      orden serial,
      unique (categoria_id, marca_id, financiera_id))`,
    sql`create table if not exists ajustes (
      id int primary key default 1 check (id = 1),
      tasa_contratos numeric(6, 3) not null default 1.9 check (tasa_contratos > 0),
      usura numeric(6, 3) check (usura > 0),
      actualizado_en timestamptz not null default now(),
      actualizado_por text not null default '')`,
    sql`insert into ajustes (id) values (1) on conflict do nothing`,
    sql`create table if not exists contratos (
      id text primary key,
      tipo text not null check (tipo in ('acuerdo', 'compraventa')),
      anio int not null,
      numero int not null,
      forma text not null check (forma in ('cuotas', 'unico')),
      con_intereses boolean not null default false,
      cliente jsonb not null,
      equipo jsonb not null,
      capital bigint not null check (capital > 0),
      n_cuotas int not null default 1,
      fecha_pago date,
      tasa numeric(6, 3) not null default 0,
      mes_tasa text not null default '',
      intereses bigint,
      dias_devolucion int,
      firma text not null default 'pendiente' check (firma in ('pendiente', 'digital', 'papel')),
      firma_trazo text,
      firmado_en timestamptz,
      firma_dispositivo text,
      verificacion text,
      pagos jsonb not null default '[]',
      copias jsonb not null default '{}',
      anulado boolean not null default false,
      creado_en timestamptz not null default now(),
      creado_por text not null,
      unique (tipo, anio, numero))`,
  ]);
  await migrar();
  console.log("Tablas listas.");

  const [{ n }] = await sql`select count(*)::int as n from categorias`;
  if (n > 0) return console.log("Ya hay datos; no se cargan los de ejemplo.");
  await sql.transaction([
    ...CATEGORIAS.map((c) => sql`insert into categorias (id, nombre) values (${c.id}, ${c.nombre})`),
    ...MARCAS.map((m) => sql`insert into marcas (id, nombre) values (${m.id}, ${m.nombre})`),
    ...MARCAS.flatMap((m) => m.categoriaIds.map((c) => sql`insert into marca_categorias values (${m.id}, ${c})`)),
    ...FINANCIERAS.map((f) => sql`insert into financieras (id, nombre) values (${f.id}, ${f.nombre})`),
    ...PRODUCTOS.map(
      (p) => sql`insert into productos (id, categoria_id, marca_id, nombre, precio, activo)
        values (${p.id}, ${p.categoriaIds[0]}, ${p.marcaId}, ${p.nombre}, ${p.precio}, ${p.activo})`,
    ),
    sql`insert into variantes (id, producto_id) select gen_random_uuid()::text, id from productos`,
    sql`update productos set identifica = 'imei'`,
    ...TASAS_SEMILLA.map(
      (
        t,
      ) => sql`insert into tasas (id, categoria_id, marca_id, financiera_id, tipo, tasa, plazos, inicial_min, activa, actualizado_por)
        values (${t.id}, ${t.categoriaId}, ${t.marcaId}, ${t.financieraId}, ${t.tipo}, ${t.tasa}, ${t.plazos}::int[],
          ${t.inicialMin}, ${t.activa}, ${t.actualizadoPor})`,
    ),
  ]);
  console.log("Datos de ejemplo cargados.");
}

// Cambios sobre tablas que ya existen. Cada migración corre una sola vez.
const MIGRACIONES = {
  "2026-10-contratos-borradores": [
    sql`alter table contratos
      add column if not exists acreedor text not null default 'esmer' check (acreedor in ('esmer', 'elex')),
      add column if not exists periodo text not null default 'mensual' check (periodo in ('mensual', 'quincenal', 'semanal')),
      add column if not exists precio bigint,
      add column if not exists inicial bigint,
      add column if not exists paso int not null default 1,
      add column if not exists aprobado_en timestamptz,
      add column if not exists aprobado_por text,
      add column if not exists firma_lienzo text not null default '358 168',
      add column if not exists fotos jsonb not null default '{}',
      add column if not exists motivo_anulacion text,
      add column if not exists editado_en timestamptz not null default now(),
      add column if not exists editado_por text not null default '',
      add column if not exists creado_por_id text`,
    sql`alter table contratos alter column anio drop not null, alter column numero drop not null`,
    sql`alter table contratos drop constraint if exists contratos_capital_check`,
    sql`alter table contratos add constraint contratos_capital_check check (capital >= 0)`,
    // Los contratos generados antes de los borradores ya tenían número: quedan aprobados (o firmados).
    sql`update contratos set aprobado_en = creado_en, aprobado_por = creado_por, editado_en = creado_en, editado_por = creado_por
      where aprobado_en is null and numero is not null`,
    // Las copias cambian de nombre por posición: Cartera, Contabilidad, Archivo → Contabilidad, Tienda, Gerencia.
    sql`update contratos set copias = jsonb_strip_nulls(jsonb_build_object(
      'original', copias->'original', 'contabilidad', copias->'cartera', 'tienda', copias->'contabilidad', 'gerencia', copias->'archivo'))`,
  ],
  // Contratos que generó la versión anterior mientras se publicaba esta (tienen número pero no aprobación).
  "2026-10-contratos-previos": [
    sql`update contratos set aprobado_en = creado_en, aprobado_por = creado_por, editado_en = creado_en, editado_por = creado_por
      where aprobado_en is null and numero is not null and editado_por = ''`,
  ],
  "2026-12-ventas": [
    sql`create table if not exists ventas (
      id text primary key,
      emisor text not null check (emisor in ('esmer', 'elex')),
      anio int not null,
      numero int not null,
      cliente jsonb not null,
      lineas jsonb not null,
      medio text not null check (medio in ('efectivo', 'transferencia', 'tarjeta', 'credito')),
      notas text not null default '',
      iva numeric(5, 2) not null,
      total bigint not null check (total > 0),
      electronica text not null default 'no' check (electronica in ('no', 'pendiente', 'emitida')),
      factura_numero text,
      anulada boolean not null default false,
      motivo_anulacion text,
      creado_en timestamptz not null default now(),
      creado_por text not null,
      creado_por_id text,
      unique (emisor, anio, numero))`,
    sql`create index if not exists ventas_creado_en on ventas (creado_en desc)`,
  ],
  "2026-12-garantia-productos": [
    sql`alter table productos
      add column if not exists garantia int not null default 0 check (garantia between 0 and 60)`,
  ],
  "2026-12-rol-asesor": [
    sql`alter table usuarios drop constraint if exists usuarios_rol_check`,
    sql`alter table usuarios add constraint usuarios_rol_check check (rol in ('admin', 'staff', 'asesor'))`,
  ],
  // `cambios` sube con cada modificación: count + sum(cambios) dice si el registro cambió sin leerlo entero.
  "2026-12-pago-ventas": [
    sql`alter table ventas
      add column if not exists pago text not null default 'pendiente' check (pago in ('pendiente', 'pagada')),
      add column if not exists pagado_en timestamptz,
      add column if not exists pagado_por text,
      add column if not exists cambios int not null default 0`,
  ],
  // `clave` es el documento sin puntos, guiones ni espacios (claveDocumento en src/lib/ventas.ts).
  "2026-12-clientes": [
    sql`create table if not exists clientes (
      id text primary key,
      tipo_doc text not null check (tipo_doc in ('cc', 'nit', 'ce', 'pasaporte')),
      documento text not null,
      clave text not null check (clave <> ''),
      nombre text not null,
      correo text not null default '',
      cel text not null default '',
      dir text not null default '',
      nacimiento date,
      creado_en timestamptz not null default now(),
      actualizado_en timestamptz not null default now(),
      unique (tipo_doc, clave))`,
    // Los clientes de las ventas ya registradas, con los datos de su venta más reciente.
    sql`insert into clientes (id, tipo_doc, documento, clave, nombre, correo, cel, dir, creado_en)
      select distinct on (tipo, clave) gen_random_uuid()::text, tipo, documento, clave, nombre, correo, cel, dir, creado_en
      from (select cliente->>'tipoDoc' as tipo, cliente->>'documento' as documento,
          regexp_replace(upper(cliente->>'documento'), '[^A-Z0-9]', '', 'g') as clave, cliente->>'nombre' as nombre,
          coalesce(cliente->>'correo', '') as correo, coalesce(cliente->>'cel', '') as cel,
          coalesce(cliente->>'dir', '') as dir, creado_en
        from ventas) v
      where clave <> ''
      order by tipo, clave, creado_en desc
      on conflict (tipo_doc, clave) do nothing`,
  ],
  "2026-12-ficha-usuarios": [
    sql`alter table usuarios
      add column if not exists cedula text not null default '',
      add column if not exists correo text not null default '',
      add column if not exists direccion text not null default '',
      add column if not exists nacimiento date`,
  ],
  // Del link solo se guarda el hash: quien lea la base no puede usarlo.
  "2026-12-invitaciones": [
    sql`create table if not exists invitaciones (
      id text primary key,
      token_hash text not null unique,
      rol text not null check (rol in ('admin', 'staff', 'asesor')),
      creado_por text not null,
      creado_en timestamptz not null default now(),
      vence_en timestamptz not null,
      usada_en timestamptz,
      usuario_id text)`,
  ],
  "2026-12-roles-ventas": [
    sql`alter table usuarios drop constraint if exists usuarios_rol_check`,
    sql`alter table usuarios add constraint usuarios_rol_check check (rol in ('admin', 'staff', 'asesor', 'ejecutivo', 'coordinador'))`,
    sql`alter table invitaciones drop constraint if exists invitaciones_rol_check`,
    sql`alter table invitaciones add constraint invitaciones_rol_check check (rol in ('admin', 'staff', 'asesor', 'ejecutivo', 'coordinador'))`,
  ],
  // Inventario. Todo producto tiene al menos una variante; las existencias son de la variante y
  // siempre iguales a la suma de sus movimientos, que no se editan ni se borran.
  "2026-12-inventario": [
    sql`alter table productos
      add column if not exists tipo text not null default 'producto' check (tipo in ('producto', 'servicio', 'combo')),
      add column if not exists serializado boolean not null default false`,
    sql`create table if not exists variantes (
      id text primary key,
      producto_id text not null references productos(id) on delete cascade,
      numero serial unique,
      nombre text not null default '',
      atributos jsonb not null default '{}',
      codigo text not null default '',
      precio bigint check (precio > 0),
      minimo int not null default 0 check (minimo >= 0),
      activa boolean not null default true,
      existencias int not null default 0,
      costo numeric(14, 2) check (costo >= 0),
      creado_en timestamptz not null default now(),
      unique (producto_id, nombre))`,
    sql`create unique index if not exists variantes_codigo on variantes (codigo) where codigo <> ''`,
    sql`create table if not exists movimientos (
      id text primary key,
      orden bigserial,
      variante_id text not null references variantes(id) on delete restrict,
      tipo text not null check (tipo in ('entrada', 'venta', 'anulacion', 'baja', 'conteo')),
      cantidad int not null check (cantidad <> 0),
      costo numeric(14, 2),
      motivo text not null default '',
      venta_id text,
      operacion text,
      creado_por text not null,
      creado_por_id text,
      creado_en timestamptz not null default now())`,
    // Un reintento no descuenta ni suma dos veces.
    sql`create unique index if not exists movimientos_venta on movimientos (venta_id, variante_id, tipo) where venta_id is not null`,
    sql`create unique index if not exists movimientos_operacion on movimientos (operacion, variante_id) where operacion is not null`,
    sql`create index if not exists movimientos_variante on movimientos (variante_id, orden desc)`,
    // Cada equipo con IMEI o serial. Uno vendido puede volver a entrar, así que solo es único entre los disponibles.
    sql`create table if not exists unidades (
      id text primary key,
      variante_id text not null references variantes(id) on delete cascade,
      serial text not null,
      estado text not null default 'disponible' check (estado in ('disponible', 'vendida', 'baja')),
      costo numeric(14, 2),
      venta_id text,
      creado_en timestamptz not null default now())`,
    sql`create unique index if not exists unidades_serial on unidades (serial) where estado = 'disponible'`,
    sql`create index if not exists unidades_variante on unidades (variante_id)`,
    sql`create index if not exists unidades_venta on unidades (venta_id)`,
    sql`create table if not exists combo_items (
      producto_id text not null references productos(id) on delete cascade,
      variante_id text not null references variantes(id) on delete restrict,
      cantidad int not null check (cantidad > 0),
      primary key (producto_id, variante_id))`,
    sql`create table if not exists conteos (
      id text primary key,
      categoria_id text references categorias(id) on delete set null,
      estado text not null default 'abierto' check (estado in ('abierto', 'aplicado', 'cancelado')),
      creado_por text not null,
      creado_en timestamptz not null default now(),
      cerrado_por text,
      cerrado_en timestamptz)`,
    sql`create unique index if not exists conteos_abierto on conteos (estado) where estado = 'abierto'`,
    // "esperado" es lo que decía el sistema al contar: una venta posterior no daña la diferencia.
    sql`create table if not exists conteo_lineas (
      conteo_id text not null references conteos(id) on delete cascade,
      variante_id text not null references variantes(id) on delete cascade,
      contado int not null check (contado >= 0),
      seriales jsonb not null default '[]',
      esperado int not null,
      esperados jsonb not null default '[]',
      contado_por text not null,
      contado_en timestamptz not null default now(),
      primary key (conteo_id, variante_id))`,
    sql`insert into variantes (id, producto_id) select gen_random_uuid()::text, id from productos p
      where not exists (select 1 from variantes v where v.producto_id = p.id)`,
    sql`update productos set serializado = true where categoria_id in ('cel', 'tab')`,
  ],
  // Un producto puede llevar IMEI, serial o ambos; reemplaza a "serializado", que ya no se usa.
  "2026-12-identifica": [
    sql`alter table productos add column if not exists identifica text not null default ''
      check (identifica in ('', 'imei', 'serial', 'ambos'))`,
    sql`update productos p set identifica = case when exists (
        select 1 from unidades u join variantes v on v.id = u.variante_id
        where v.producto_id = p.id and u.serial !~ '^[0-9]{15}(/[0-9]{15})*$') then 'ambos' else 'imei' end
      where serializado`,
  ],
  // Categorías dentro de categorías.
  "2026-12-subcategorias": [
    sql`alter table categorias add column if not exists padre_id text references categorias (id)`,
  ],
  // Marcas y productos en varias categorías. Las marcas repetidas por categoría se unen en una, con sus
  // productos y tasas; `marcas.categoria_id` queda sin uso.
  "2026-12-varias-categorias": [
    sql`create table if not exists marca_categorias (
      marca_id text not null references marcas on delete cascade,
      categoria_id text not null references categorias on delete cascade,
      primary key (marca_id, categoria_id))`,
    sql`create table if not exists producto_categorias (
      producto_id text not null references productos on delete cascade,
      categoria_id text not null references categorias on delete cascade,
      primary key (producto_id, categoria_id))`,
    sql`create temp table marcas_unidas on commit drop as
      select id, categoria_id, first_value(id) over (partition by lower(trim(nombre)) order by orden) as queda from marcas`,
    sql`insert into marca_categorias select distinct queda, categoria_id from marcas_unidas`,
    sql`update productos p set marca_id = u.queda from marcas_unidas u where u.id = p.marca_id and u.queda <> u.id`,
    sql`update tasas t set marca_id = u.queda from marcas_unidas u where u.id = t.marca_id and u.queda <> u.id`,
    sql`delete from marcas m using marcas_unidas u where u.id = m.id and u.queda <> u.id`,
    sql`alter table marcas alter column categoria_id drop not null,
      drop constraint marcas_categoria_id_fkey,
      add constraint marcas_categoria_id_fkey foreign key (categoria_id) references categorias on delete set null`,
  ],
  // Un producto se puede registrar sin precio (0); al vender se exige.
  "2026-12-sin-precio": [
    sql`alter table productos drop constraint if exists productos_precio_check`,
    sql`alter table productos add constraint productos_precio_check check (precio >= 0)`,
  ],
  // Descontinuado: no se le suma mercancía y se vende solo lo que queda.
  "2026-12-descontinuado": [
    sql`alter table productos add column if not exists descontinuado boolean not null default false`,
  ],
  // En pesos; «total» ya lo trae restado.
  "2026-12-descuento": [
    sql`alter table ventas add column if not exists descuento bigint not null default 0 check (descuento >= 0)`,
    sql`alter table ventas add column if not exists sin_iva boolean not null default false`,
  ],
  // Fotos o PDF con que pagó el cliente, en el almacenamiento privado.
  "2026-12-soportes": [sql`alter table ventas add column if not exists soportes jsonb not null default '[]'`],
  // Varias tiendas. Lo que ya había queda en «principal», que también es el valor por defecto de las columnas.
  // `existencias` guarda cuánto hay en cada tienda y la mantiene un disparador con cada movimiento;
  // `variantes.existencias` sigue siendo el total.
  "2026-12-tiendas": [
    sql`create table tiendas (
      id text primary key,
      nombre text not null,
      direccion text not null default '',
      telefono text not null default '',
      activa boolean not null default true,
      creado_en timestamptz not null default now())`,
    sql`create unique index tiendas_nombre on tiendas (lower(nombre))`,
    sql`insert into tiendas (id, nombre, direccion) values ('principal', 'Principal', 'Carrera 22 # 09-34, Yopal, Casanare')`,
    sql`alter table usuarios add column tienda_id text not null default 'principal' references tiendas`,
    sql`alter table invitaciones add column tienda_id text not null default 'principal' references tiendas`,
    sql`alter table ventas add column tienda_id text not null default 'principal' references tiendas`,
    sql`alter table movimientos add column tienda_id text not null default 'principal' references tiendas`,
    sql`alter table unidades add column tienda_id text not null default 'principal' references tiendas`,
    sql`alter table conteos add column tienda_id text not null default 'principal' references tiendas`,
    sql`create table existencias (
      variante_id text not null references variantes on delete cascade,
      tienda_id text not null references tiendas,
      cantidad int not null default 0,
      primary key (variante_id, tienda_id))`,
    sql`insert into existencias select id, 'principal', existencias from variantes`,
    sql`create function sumar_movimiento() returns trigger language plpgsql as $$
      begin
        insert into existencias (variante_id, tienda_id, cantidad) values (new.variante_id, new.tienda_id, new.cantidad)
        on conflict (variante_id, tienda_id) do update set cantidad = existencias.cantidad + excluded.cantidad;
        return null;
      end $$`,
    sql`create trigger movimientos_existencias after insert on movimientos for each row execute function sumar_movimiento()`,
    // Una venta o un traslado puede mover la misma variante en dos tiendas.
    sql`drop index movimientos_venta`,
    sql`create unique index movimientos_venta on movimientos (venta_id, variante_id, tipo, tienda_id) where venta_id is not null`,
    sql`drop index movimientos_operacion`,
    sql`create unique index movimientos_operacion on movimientos (operacion, variante_id, tienda_id) where operacion is not null`,
    sql`alter table movimientos drop constraint movimientos_tipo_check`,
    sql`alter table movimientos add constraint movimientos_tipo_check
      check (tipo in ('entrada', 'venta', 'anulacion', 'baja', 'conteo', 'traslado'))`,
    // Un equipo en camino sigue siendo de la empresa: su IMEI no puede entrar por otro lado.
    sql`alter table unidades drop constraint unidades_estado_check`,
    sql`alter table unidades add constraint unidades_estado_check check (estado in ('disponible', 'vendida', 'baja', 'traslado'))`,
    sql`drop index unidades_serial`,
    sql`create unique index unidades_serial on unidades (serial) where estado in ('disponible', 'traslado')`,
    sql`drop index conteos_abierto`,
    sql`create unique index conteos_abierto on conteos (tienda_id) where estado = 'abierto'`,
    sql`create table traslados (
      id text primary key,
      numero serial unique,
      origen_id text not null references tiendas,
      destino_id text not null references tiendas,
      estado text not null check (estado in ('pendiente', 'enviado', 'recibido', 'cancelado')),
      venta_id text references ventas on delete cascade,
      lineas jsonb not null,
      nota text not null default '',
      creado_por text not null,
      creado_por_id text,
      creado_en timestamptz not null default now(),
      enviado_por text,
      enviado_en timestamptz,
      recibido_por text,
      recibido_en timestamptz,
      cancelado_por text,
      cancelado_en timestamptz,
      check (origen_id <> destino_id),
      unique (venta_id, origen_id))`,
    sql`create index traslados_abiertos on traslados (estado) where estado in ('pendiente', 'enviado')`,
  ],
};

async function migrar() {
  await sql`create table if not exists migraciones (nombre text primary key, en timestamptz not null default now())`;
  const hechas = new Set((await sql`select nombre from migraciones`).map((f) => f.nombre));
  for (const [nombre, pasos] of Object.entries(MIGRACIONES)) {
    if (hechas.has(nombre)) continue;
    await sql.transaction([...pasos, sql`insert into migraciones (nombre) values (${nombre})`]);
    console.log(`Migración ${nombre} aplicada.`);
  }
}

async function usuario() {
  const [nombreUsuario, nombre, rol, clave] = args;
  if (!nombreUsuario || !nombre || !["admin", "staff", "asesor", "ejecutivo", "coordinador"].includes(rol) || !clave) {
    throw new Error('Uso: usuario <usuario> "<Nombre>" <admin|staff|asesor|ejecutivo|coordinador> <contraseña>');
  }
  await sql`
    insert into usuarios (usuario, nombre, rol, clave_hash)
    values (${nombreUsuario.toLowerCase()}, ${nombre}, ${rol}, ${hashClave(clave)})
    on conflict (usuario) do update
      set nombre = excluded.nombre, rol = excluded.rol, clave_hash = excluded.clave_hash, activo = true`;
  console.log(`Usuario ${nombreUsuario.toLowerCase()} (${rol}) listo.`);
}

async function desactivar() {
  const filas = await sql`update usuarios set activo = false where usuario = ${args[0] ?? ""} returning usuario`;
  console.log(filas.length ? `Usuario ${args[0]} desactivado.` : "No existe ese usuario.");
}

const comandos = { setup, usuario, desactivar };
if (!comandos[comando]) {
  console.error("Comandos: setup · usuario · desactivar");
  process.exit(1);
}
await comandos[comando]();
