// Modelo de datos del handoff (docs/handoff/HANDOFF.md).

export type TipoTasa = "mensual" | "ea"; // mensual o efectiva anual
/** Lo que puede hacer cada uno está en src/lib/roles.ts. */
export type Rol = "admin" | "staff" | "asesor" | "ejecutivo" | "coordinador";

export interface Usuario {
  id: string;
  usuario: string;
  nombre: string;
  rol: Rol;
  activo: boolean;
  tiendaId: string; // donde trabaja; administración y coordinación pueden actuar en todas
}

export interface Tienda {
  id: string;
  nombre: string;
  direccion: string;
  telefono: string;
  activa: boolean;
}

/** Datos personales de quien usa la cuenta; opcionales y solo los ve administración. */
export interface FichaUsuario {
  cedula: string; // solo números
  correo: string;
  direccion: string;
  nacimiento: string; // "1990-05-03" · "" sin dato
}

/** Link de registro sin usar. */
export interface Invitacion {
  id: string;
  rol: Rol;
  tiendaId: string;
  creadoPor: string;
  venceEn: string; // 30 minutos después de generarlo
}

export interface Categoria {
  id: string;
  nombre: string;
  padreId?: string | null; // la categoría que la contiene; sin ella, es principal
}

export interface Marca {
  id: string;
  categoriaIds: string[];
  nombre: string;
}

export interface Financiera {
  id: string;
  nombre: string;
}

export interface Producto {
  id: string;
  categoriaIds: string[]; // la primera es la principal
  marcaId: string;
  nombre: string;
  precio: number; // pesos, sin decimales
  activo: boolean; // solo los activos aparecen en la calculadora
  garantia: number; // meses que se proponen al venderlo; 0 sin definir
  tipo: TipoProducto;
  descontinuado: boolean; // ya no se pide; se vende lo que queda
  seVende: boolean; // activo y, si está descontinuado, con unidades
}

/** Un servicio no lleva existencias; un combo descuenta las de sus componentes. */
export type TipoProducto = "producto" | "servicio" | "combo";

/** Con qué se controla cada unidad; "" si solo se cuenta por cantidad. */
export type Identifica = "" | "imei" | "serial" | "ambos";

/** Lo que se vende y se cuenta: un producto en un color, una memoria… */
export interface Variante {
  id: string;
  productoId: string;
  tipo: TipoProducto;
  identifica: Identifica; // cómo se distingue cada unidad
  producto: string; // "Samsung Galaxy A55"
  variante: string; // "256 GB · Negro" · "" si solo hay una
  sku: string; // "ESG-00012"
  codigo: string; // código de barras
  categoriaIds: string[];
  precio: number;
  garantia: number;
  minimo: number; // avisa al llegar a esta cantidad; 0 no avisa
  existencias: number; // en todas las tiendas, o en una si pasó por enTienda()
  seriales: string[]; // los disponibles, igual
  stock: { tiendaId: string; cantidad: number; seriales: string[] }[]; // lo que hay en cada tienda
  componentes: { varianteId: string; cantidad: number }[];
  activa: boolean; // se puede vender hoy
  habilitada: boolean; // el interruptor de la variante, aunque el producto no se venda
  descontinuado: boolean;
  atributos: Record<string, string>; // { Color: "Negro", Almacenamiento: "256 GB" }
  costo?: number | null; // promedio, solo llega a administración
}

export interface Movimiento {
  id: string;
  varianteId: string;
  tipo: "entrada" | "venta" | "anulacion" | "baja" | "conteo" | "traslado";
  cantidad: number;
  saldo: number;
  motivo: string;
  ventaId: string | null;
  creadoPor: string;
  creadoEn: string;
  costo?: number | null;
}

/** Lo que hay o llega de una variante en una tienda. */
export interface Reparto {
  tiendaId: string;
  cantidad: number;
  seriales: string[];
}
export interface VarianteNueva {
  atributos: Record<string, string>;
  precio: number; // 0: el del producto
  codigo: string;
  minimo: number;
  cantidad: number; // existencias iniciales; con IMEI cuentan los seriales
  seriales: string[];
  costo: number | null;
  reparto?: Reparto[]; // cuánto en cada tienda; si viene, `cantidad` y `seriales` son su suma
}
export interface ProductoNuevo {
  tipo: TipoProducto;
  nombre: string;
  categoria: string;
  tambienEn?: string[]; // ids de otras categorías donde también va
  marca: string;
  precio: number;
  garantia: number;
  identifica: Identifica;
  variantes: VarianteNueva[];
  componentes: { varianteId: string; cantidad: number }[];
}
export interface LineaEntrada {
  varianteId: string;
  tiendaId?: string; // sin ella, la de toda la entrada
  cantidad: number;
  seriales: string[];
  costo: number | null;
}

export interface LineaTraslado {
  varianteId: string | null;
  descripcion: string;
  cantidad: number;
  imeis: string[];
}
/** Productos que van de una tienda a otra: de una venta, o mercancía. */
export interface Traslado {
  id: string;
  numero: number;
  origenId: string;
  destinoId: string;
  estado: "pendiente" | "enviado" | "recibido" | "cancelado"; // pendiente: vendido, sin entregar
  ventaId: string | null;
  lineas: LineaTraslado[];
  nota: string;
  creadoPor: string;
  creadoEn: string;
  enviadoPor: string | null;
  enviadoEn: string | null;
  recibidoPor: string | null;
  recibidoEn: string | null;
}

export interface Conteo {
  id: string;
  categoriaId: string | null;
  creadoPor: string;
  creadoEn: string;
  lineas: LineaConteo[];
}
export interface LineaConteo {
  varianteId: string;
  contado: number;
  seriales: string[];
  esperado: number;
  esperados: string[]; // seriales que el sistema daba por disponibles
  contadoPor: string;
}

// Unicidad: una Tasa por (categoriaId, marcaId, financieraId).
export interface Tasa {
  id: string;
  categoriaId: string;
  marcaId: string;
  financieraId: string;
  tipo: TipoTasa;
  tasa: number; // porcentaje, p. ej. 2.1
  plazos: number[]; // meses permitidos, p. ej. [6, 12, 18, 24]
  inicialMin: number; // % de cuota inicial mínima, 0 si no aplica
  activa: boolean; // solo las activas aparecen en la calculadora
  actualizadoEn: string; // ISO
  actualizadoPor: string;
}

export type TasaEditable = Pick<Tasa, "tipo" | "tasa" | "plazos" | "inicialMin" | "activa">;

/** Lo que el admin configura. */
export interface Datos {
  tiendas: Tienda[];
  categorias: Categoria[];
  marcas: Marca[];
  financieras: Financiera[];
  productos: Producto[];
  tasas: Tasa[];
  usuarios: (Usuario & FichaUsuario)[]; // solo llega a los admin; vacío para staff
  ajustes: AjustesContratos;
}

/** Lo que el admin escribe de un usuario; sin `clave` se conserva la contraseña. */
export type UsuarioEditable = Omit<Usuario, "id"> & FichaUsuario & { clave?: string };

/* ---------- Contratos ---------- */

export type TipoContrato = "acuerdo" | "compraventa"; // acuerdo: Esgode vende a crédito · compraventa: Esgode compra
export type FormaPago = "cuotas" | "unico";
export type FormaFirma = "pendiente" | "digital" | "papel";
export type Copia = "original" | "contabilidad" | "tienda" | "gerencia";
/** Quién firma por Esgode: Esmer Gómez Delgado (persona natural) o ELEX COMPANY SAS, que opera la marca. */
export type Acreedor = "esmer" | "elex";
export type Periodo = "mensual" | "quincenal" | "semanal";
/** Borrador: se edita, sin número · Aprobado: número asignado, bloqueado · Firmado: definitivo. */
export type Etapa = "borrador" | "aprobado" | "firmado";

export interface ClienteContrato {
  trato: "sr" | "sra";
  nombre: string;
  cc: string;
  exp: string; // ciudad de expedición de la cédula
  ciudad: string;
  dir: string; // dirección de residencia, obligatoria
  correo: string;
  cel: string;
}

export interface EquipoContrato {
  categoria: "celular" | "tablet" | "portatil" | "otro";
  marca: string;
  modelo: string;
  color: string;
  capacidad: string;
  estado: "nuevo" | "seminuevo" | "usado";
  serial: string; // obligatorio en compraventa
  imeis: string[]; // celulares y tablets, hasta 4; el primero es obligatorio en la compraventa de un celular
}

/** Lo que el asesor llena en el formulario. */
export interface ContratoNuevo {
  tipo: TipoContrato;
  acreedor: Acreedor;
  forma: FormaPago; // solo acuerdos; la compraventa se paga a la firma
  conIntereses: boolean;
  cliente: ClienteContrato;
  equipo: EquipoContrato;
  precio: number | null; // acuerdos: valor del producto; null en contratos anteriores
  inicial: number | null; // acuerdos: cuota inicial
  capital: number; // pesos; en acuerdos, precio − inicial; en compraventa, el valor de compra
  nCuotas: number; // 1 en pago único
  periodo: Periodo; // periodicidad de las cuotas
  fechaPago: string; // YYYY-MM-DD: primera cuota o pago único
  tasa: number; // % mensual que aplica a este contrato; 0 sin intereses
  mesTasa: string; // "octubre", como va en la cláusula de intereses
  intereses: number | null; // total de intereses del pago único; null = calculado
  diasDevolucion: number | null; // compraventa
}

/** Quién y cuándo. */
export interface Registro {
  en: string; // ISO
  por: string;
}

/** Foto guardada en el almacenamiento privado; se ve por /api/contratos/<id>/fotos/<archivo>. */
export interface Foto extends Registro {
  archivo: string;
}

export type FotoCedula = "cedulaFrente" | "cedulaReverso";
export type FotoEquipo = "frente" | "reverso" | "pantalla" | "detalle";
/** Huecos de una sola foto; las entregas son una lista. */
export type HuecoFoto = FotoCedula | FotoEquipo | "firmado";

export interface Fotos {
  cedulaFrente?: Foto;
  cedulaReverso?: Foto;
  frente?: Foto;
  reverso?: Foto;
  pantalla?: Foto;
  detalle?: Foto;
  firmado?: Foto; // foto del original firmado en papel
  entregas?: Foto[]; // evidencia de entrega (o recepción) del equipo
}

export interface Contrato extends ContratoNuevo {
  id: string;
  etapa: Etapa;
  paso: number; // último paso del formulario en el borrador (1 a 4)
  anio: number | null; // se fija al aprobar por primera vez
  numero: number | null; // consecutivo por tipo y año, asignado al aprobar
  aprobadoEn: string | null;
  aprobadoPor: string | null;
  firma: FormaFirma;
  firmaTrazo: string | null; // path SVG de la firma en el celular
  firmaLienzo: string; // "ancho alto" del lienzo de la firma, p. ej. "800 260"
  firmadoEn: string | null;
  firmaDispositivo: string | null;
  verificacion: string | null; // código impreso en el pie del PDF firmado
  pagos: Registro[]; // uno por cuota pagada, en orden
  copias: Partial<Record<Copia, Registro>>; // última descarga de cada copia
  fotos: Fotos;
  anulado: boolean;
  motivoAnulacion: string | null;
  creadoEn: string;
  creadoPor: string;
  editadoEn: string;
  editadoPor: string;
}

/** Tasa propia de Esgode para los acuerdos con intereses. */
export interface AjustesContratos {
  tasa: number; // % mensual sugerido
  usura: number | null; // % mensual máximo legal del mes, si administración lo registró
}

/* ---------- Ventas ---------- */

export type TipoDocumento = "cc" | "nit" | "ce" | "pasaporte";
export type MedioPago = "efectivo" | "transferencia" | "tarjeta" | "credito";

export interface LineaVenta {
  productoId: string | null; // null si no está en el catálogo
  varianteId?: string | null; // la que sale del inventario
  tiendaId?: string | null; // de qué tienda sale, si no es la que vende
  descripcion: string; // copia del nombre: el comprobante no cambia si cambia el catálogo
  detalle: string; // serial, color…
  identifica?: Identifica; // qué se pide al venderlo
  imeis?: string[]; // sin él en las ventas anteriores a este campo
  garantia?: number; // meses; 0 o sin él, el comprobante no la menciona
  cantidad: number;
  precio: number; // pesos por unidad, con IVA incluido
}

/** Línea del formulario: si el producto no está en el catálogo, lleva con qué categoría y marca crearlo. */
export interface LineaNueva extends LineaVenta {
  imeis: string[];
  garantia: number;
  categoria: string;
  marca: string;
}

/** Lo que el asesor llena en el formulario. */
export type EstadoPago = "pagada" | "pendiente";

export interface ClienteVenta {
  nombre: string;
  tipoDoc: TipoDocumento;
  documento: string;
  correo: string;
  cel: string;
  dir: string;
}
/** Con lo que se guarda en la base de clientes; el comprobante no lleva la fecha de nacimiento. */
export interface ClienteNuevo extends ClienteVenta {
  nacimiento: string; // "1990-05-03" · "" sin dato
}
export interface Cliente extends ClienteNuevo {
  id: string;
  compras: number; // ventas sin anular
  comprado: number;
}

export interface VentaNueva {
  cliente: ClienteNuevo;
  lineas: LineaNueva[];
  medio: MedioPago;
  pago: EstadoPago | ""; // "" mientras no se elige
  descuento: number; // sobre toda la venta, en pesos o en %
  descuentoEn: "pesos" | "porcentaje";
  sinIva: boolean; // el comprobante no menciona el IVA; el total no cambia
  notas: string;
  electronica: boolean; // el cliente pidió factura electrónica
}

/** Venta registrada. No se edita: si algo quedó mal, se anula y se hace otra. */
export interface Venta extends Omit<VentaNueva, "cliente" | "electronica" | "lineas" | "pago" | "descuentoEn"> {
  cliente: ClienteVenta;
  pago: EstadoPago;
  pagadoEn: string | null;
  pagadoPor: string | null;
  lineas: LineaVenta[];
  id: string;
  tiendaId: string; // la que vendió
  emisor: Acreedor; // siempre ELEX en las ventas nuevas
  anio: number;
  numero: number; // consecutivo por emisor y año
  iva: number; // tarifa en %, incluida en los precios
  descuento: number; // en pesos
  total: number; // con el descuento ya restado
  soportes: Foto[]; // con qué pagó el cliente: foto o PDF
  electronica: "no" | "pendiente" | "emitida";
  facturaNumero: string | null; // el de la factura electrónica, cuando se emite en el proveedor
  anulada: boolean;
  motivoAnulacion: string | null;
  creadoEn: string;
  creadoPor: string;
}
