# Esgode CRM

Back-office de Esgode tech store (Yopal, Casanare). Primera capacidad: acceso por rol y módulo de crédito (calculadora para staff, tasas para administración).

## Correr en local

```bash
npm install
vercel env pull .env.local   # DATABASE_URL (Neon), SESSION_SECRET y BLOB_READ_WRITE_TOKEN
npm run dev                  # http://localhost:3000
```

Local y producción usan la misma base de datos y el mismo almacenamiento de fotos: lo que cambies en local se ve en el sitio. Después de cambiar `scripts/db.mjs`, aplica las migraciones con `node --env-file=.env.local scripts/db.mjs setup`.

## Pruebas

```bash
npm run lint           # ESLint
npm run format:check   # Prettier (npm run format corrige)
npm test               # reglas de contratos, plantillas y borrador local (Vitest)
npm run test:e2e       # flujo completo en el navegador (Playwright), con el servidor en :3123
```

Las pruebas de punta a punta corren contra `E2E_URL` (por defecto `http://localhost:3123`; arráncalo con `npx next dev -p 3123`). Usan la base de `DATABASE_URL`; sin definirla no arrancan, salvo con `E2E_BASE_REAL=1`, que usa la base y el almacenamiento reales de `.env.local`: crean una cuenta de administración temporal (`prueba.e2e`) y contratos con «(PRUEBA E2E)» en el nombre, y los borran al terminar. Mientras corren, un contrato de prueba aprobado ocupa un número del consecutivo.

## Usuarios

| Usuario       | Rol   | Entra a        | Contraseña              |
| ------------- | ----- | -------------- | ----------------------- |
| `esmer.gomez` | admin | `/admin/dashboard` | la tiene administración |
| `demo`        | staff | `/calculadora` | `demo2026`              |

Los usuarios viven en la base de datos, con la contraseña cifrada (scrypt). Se administran en **Usuarios y roles** del escritorio. La consola sirve para crear el primer administrador o recuperar el acceso:

```bash
# crear un usuario, o cambiarle nombre, rol y contraseña
node --env-file=.env.local scripts/db.mjs usuario maria.perez "María Pérez" asesor 'su-contraseña'
node --env-file=.env.local scripts/db.mjs desactivar maria.perez
# crear las tablas en una base nueva (carga datos de ejemplo si está vacía)
node --env-file=.env.local scripts/db.mjs setup
```

## Qué hay

- `/login` — una pantalla para ambos roles; el rol vive en la cuenta.
- `/calculadora` — celular y escritorio. Lee las tasas activas y cotiza con amortización francesa.
- `/admin/dashboard` — ventas en vivo (se consulta cada 5 segundos con la pestaña visible): vendido, pagado y pendiente por periodo, ventas por cobrar y cifras por tienda y por asesor.
- `/registro#…` — link de un solo uso que genera administración en `/admin/usuarios`, con el rol ya definido; vence a los 30 minutos. La persona llena sus datos y crea su contraseña; su usuario es la cédula.
- `/admin/clientes` — base de clientes. Se llena sola con cada venta que lleve documento; al escribirlo en una nueva venta se cargan sus datos.
- `/admin/tasas` — escritorio. Crear, editar, activar y eliminar tasas por categoría › marca › financiera.
- Roles: **administrador** (todo), **coordinador** (dashboard, inventario, ventas y pagos de todas las tiendas, y consulta de clientes; no anula ni configura), **staff** (calculadora, contratos, y el inventario y las ventas de su tienda), **ejecutivo de ventas** (registra ventas, ve solo las suyas y usa la calculadora) y **asesor de ventas** (registra ventas y ve solo las suyas). Se asignan en `/admin/usuarios`; los permisos están en `src/lib/roles.ts` y cada acción del servidor declara cuáles admite.
- Contratos: un contrato pasa por **borrador** (se edita, PDF con marca BORRADOR, sin número) → **aprobado** (administración lo aprueba, se asigna el número y se bloquea; volver a borrador quita la aprobación y conserva el número) → **firmado** (definitivo). La evidencia de entrega se agrega en cualquier etapa.
- `/contratos/nuevo` — celular. Formulario de 4 pasos (tipo y acreedor —Esmer Gómez Delgado o ELEX COMPANY SAS—, cliente con foto de la cédula, equipo con IMEI y fotos, condiciones con valor del producto, cuota inicial, periodicidad y tasa del contrato). Se guarda en el servidor al cambiar de paso o con «Guardar borrador»; `?borrador=<id>` sigue uno guardado.
- `/contratos` — celular, staff: borradores, por firmar y firmados de las últimas dos semanas. Se abre desde el menú de la cuenta en la calculadora.
- `/contratos/[id]` — revisión con el PDF, enviar a revisión, aprobar (solo administración), forma de firma, copias (Original + Contabilidad, Tienda, Gerencia), evidencias y la foto del original firmado en papel. `/contratos/[id]/firma` es la pantalla que firma el cliente: acepta las condiciones y firma en un recuadro a pantalla completa en horizontal (sin código SMS); se guardan fecha, hora y dispositivo. `/contratos/[id]/documento` es el documento en hojas carta con el anexo de evidencias fotográficas; el PDF sale de «Guardar como PDF» al imprimir.
- `/admin/contratos` — registro: borradores con su progreso, estado, plan de pagos, registrar pagos, evidencias, copias descargadas y anular con motivo. En **Ajustes** se define la tasa mensual sugerida y la usura del mes (ningún contrato se aprueba con una tasa mayor).
- `/ventas/nueva`, `/ventas` y `/ventas/[id]` — celular, staff y admin: registrar una venta (productos del catálogo o nuevos, que se agregan al catálogo al registrarla; varios IMEI y meses de garantía por producto; cliente, descuento a toda la venta en pesos o en %, casilla para que el IVA no aparezca, método de pago y foto o PDF del pago, que no sale en el comprobante), ver las de las últimas dos semanas y el comprobante en PDF. Los precios incluyen IVA (19 %) y el comprobante separa la base. Vende siempre ELEX COMPANY SAS, con un consecutivo por año. Es un comprobante interno, no una factura electrónica: si el cliente la pide, se marca la casilla y queda pendiente.
- `/inventario` — administración, coordinación y staff: todo el inventario en un explorador de columnas, como el Finder. Las categorías son carpetas y adentro van otras categorías (`padre_id`), marcas y productos; una marca se abre con sus productos de esa categoría y lo genérico queda suelto. Un solo buscador encuentra productos, marcas, categorías, códigos e IMEI, con filtros por tipo, por existencias y por variante (color, memoria, estado…, con los valores que hay). Un producto descontinuado no recibe mercancía, se vende solo lo que queda y conserva su historia. Solo administración reorganiza: clic derecho (o «Acciones») agrega, cambia, mueve y elimina; arrastrar mueve (con Ctrl u Opción, queda en las dos), doble clic o F2 cambia el nombre y las flechas navegan. `/inventario/nuevo` crea productos con variantes (color, memoria…), con o sin unidades y precio; los valores y tipos de variante que se escriben («Burgundy», «Material») se ofrecen en los siguientes productos, servicios (sin existencias) y combos (descuentan sus componentes); `/inventario/entrada` suma mercancía; `/inventario/contar` es el conteo físico, que se puede seguir entre varias personas; `/inventario/[id]` muestra el producto, sus movimientos, bajas y edición de todos los datos de cada variante (corregir las unidades deja su movimiento), y le suma variantes con las mismas opciones que al crearlo. Cada venta descuenta sola y anularla devuelve lo vendido; vender sin existencias no se bloquea, queda «Por revisar». Las existencias solo cambian con un movimiento (`movimientos`), que no se edita. Cada producto dice si sus unidades llevan IMEI, serial o ambos; uno con varios IMEI (doble SIM) es una sola unidad y se identifica con cualquiera de ellos. Costos, valor del inventario y ganancia solo los ve administración.
- `/admin/tiendas` — las tiendas del negocio. Cada persona trabaja en una; administración y coordinación ven todas y eligen con cuál trabajar. Con una sola tienda activa la app no menciona tiendas. Cada movimiento, equipo, conteo y venta lleva su tienda: `existencias` guarda cuánto hay en cada una (la mantiene un disparador sobre `movimientos`) y `variantes.existencias` es el total. Se ve cuánto hay en las otras tiendas, pero no sus ventas. Al crear un producto, agregar variantes, sumar o corregir, administración y coordinación escriben la cantidad (o los IMEI) de cada tienda; los demás, solo la de la suya.
- `/traslados` — lo que va de una tienda a otra. Al vender algo que está en otra tienda, sale de allá en ese momento, la venta es de quien vende y queda un traslado por entregar. La mercancía que se reparte sale al enviarla y entra cuando la otra tienda la recibe.
- `/admin/ventas` — registro: facturas electrónicas pendientes (se emiten en el proveedor y aquí se anota su número) y anular con motivo. Una venta no se edita.
- Fotos: privadas en Vercel Blob (`esgode-contratos`); se suben por `/api/contratos/[id]/fotos` y se ven por `/api/contratos/[id]/fotos/[archivo]`, siempre con sesión.
- `/admin/financieras` — financieras. `/admin/categorias`, `/admin/marcas` y `/admin/productos` llevan ahora a `/inventario`. Marcas y productos pueden estar en varias (`marca_categorias`, `producto_categorias`); la marca es una sola en todo el catálogo y sus tasas se definen por categoría. Al eliminar una categoría, lo que también está en otra se conserva; si está dentro de otra, sus productos y marcas suben a ella, y si es principal se lleva los que solo estaban ahí. Sus tasas se borran. Los productos activos aparecen en la calculadora para cargar el precio.

## Estructura

- `docs/handoff/` — paquete de diseño original (fuente de verdad: `HANDOFF.md`, `design-system/`, `design/screens/`).
- `src/styles/` — `tokens.css` y `components.css` del sistema de diseño, tal cual el handoff.
- `src/app/globals.css` — Tailwind 4 mapeado a los tokens (colores por tema con `data-theme`, radios, fuentes).
- `src/components/ui/` — los 10 componentes del sistema portados a TSX (mismas clases y props).
- `src/lib/` — modelo de datos (`types.ts`), fórmula (`finanzas.ts`), formato es-CO (`formato.ts`), datos de ejemplo (`seed.ts`) y la copia en el navegador de los datos del servidor (`store.ts`). Contratos: reglas, plan de pagos y estados (`contratos.ts`) y el texto de las plantillas originales con la paginación (`documento.ts`).
- `src/server/` — base de datos (`db.ts`), sesión en cookie firmada (`sesion.ts`), las acciones del servidor que leen y escriben (`acciones.ts`, `contratos.ts`; cada una verifica sesión y rol), la lectura de contratos (`registro.ts`) y las fotos en Blob (`fotos.ts`).
- `tests/unit/` (Vitest) y `tests/e2e/` (Playwright).
- `scripts/db.mjs` — tablas, datos de ejemplo y usuarios.

## Pendiente por decidir

- Código por SMS al firmar en el celular (el diseño lo pide; se dejó por fuera por decisión de la tienda).
- Revisión legal del texto con ELEX COMPANY SAS y con cuotas semanales o quincenales (la cláusula de intereses sigue diciendo «de manera mensual»).
- Ventas: conectar el proveedor de factura electrónica y confirmar con el contador qué productos están excluidos de IVA (hoy todos llevan 19 %).
- Financieras reales y sus reglas (comisiones, seguros, tasa plana); las actuales son placeholders.
- El resto del CRM (`docs/handoff/design-system/screens.md`). En el menú aparecen deshabilitados.
- Logo en SVG o alta resolución.
