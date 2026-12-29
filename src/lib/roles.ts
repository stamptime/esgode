import type { Rol } from "./types";

// Qué puede hacer cada rol. Lo usan el menú, las pantallas y, sobre todo, el
// servidor: cada acción declara una de estas listas (src/server/conSesion.ts).

/** En el orden en que se ofrecen al crear un usuario. */
export const ROLES: Rol[] = ["asesor", "ejecutivo", "coordinador", "staff", "admin"];
export const ROL: Record<Rol, string> = {
  asesor: "Asesor de ventas",
  ejecutivo: "Ejecutivo de ventas",
  coordinador: "Coordinador",
  staff: "Staff",
  admin: "Administrador",
};
export const PERMISOS: Record<Rol, string> = {
  asesor: "registra ventas y ve solo las suyas",
  ejecutivo: "como el asesor, y además usa la calculadora",
  coordinador: "dashboard, inventario, ventas y pagos de todas las tiendas, y consulta de clientes",
  staff: "calculadora, contratos, y el inventario y las ventas de su tienda",
  admin: "todo, incluidos tasas, catálogo, tiendas y usuarios",
};

export const ADMIN: Rol[] = ["admin"];
/** Los contratos tienen cédulas y fotos de clientes. */
export const CONTRATOS: Rol[] = ["admin", "staff"];
export const CALCULADORA: Rol[] = ["admin", "staff", "ejecutivo"];
/** Registrar ventas y ver al menos las propias. */
export const VENTAS: Rol[] = ROLES;
/** Dashboard, ventas de todo el equipo, sus pagos y consulta de clientes. */
export const SUPERVISION: Rol[] = ["admin", "coordinador"];
/** Registrar productos, entradas, bajas y conteos. Los costos solo los ve administración. */
export const INVENTARIO: Rol[] = ["admin", "coordinador", "staff"];
/** De las ventas, solo ven las que registraron. */
export const SOLO_SUYAS: Rol[] = ["asesor", "ejecutivo"];

/** Pantalla con la que empieza cada rol. */
export const inicioDe = (rol: Rol) =>
  SUPERVISION.includes(rol) ? "/admin/dashboard" : CALCULADORA.includes(rol) ? "/calculadora" : "/ventas";
