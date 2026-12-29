"use client";

import { useEffect, useSyncExternalStore } from "react";
import { unstable_isUnrecognizedActionError, useRouter } from "next/navigation";
import * as servidor from "@/server/acciones";
import { borrarBorrador } from "./borrador";
import type { Resultado } from "@/server/acciones";
import { inicioDe } from "./roles";
import type {
  AjustesContratos,
  Datos,
  Producto,
  Rol,
  Tasa,
  TasaEditable,
  Tienda,
  Usuario,
  UsuarioEditable,
} from "./types";

// Copia en el navegador de lo que vive en la base de datos. Se carga al abrir,
// se refresca al volver a la pestaña y cada minuto, y cada escritura pasa por
// una acción del servidor que devuelve los datos frescos.

interface Estado extends Datos {
  listo: boolean; // false en el servidor y hasta la primera carga
  usuario: Usuario | null;
  sinConexion: boolean; // la última lectura no llegó
}

const VACIO: Datos = {
  tiendas: [],
  categorias: [],
  marcas: [],
  financieras: [],
  productos: [],
  tasas: [],
  usuarios: [],
  ajustes: { tasa: 1.9, usura: null },
};
const INICIAL: Estado = { listo: false, usuario: null, sinConexion: false, ...VACIO };
const REFRESCO_MS = 60_000;
const ESPERA_MS = 8_000; // más que esto es una conexión trabada
const REINTENTO_MS = 3_000;

let estado = INICIAL;
let cargando: Promise<void> | null = null;
/** Sube con cada escritura: una lectura que empezó antes ya no sirve. */
let cambios = 0;
const oyentes = new Set<() => void>();

function publicar(nuevo: Partial<Estado>) {
  estado = { ...estado, ...nuevo };
  oyentes.forEach((avisar) => avisar());
}

/** Vuelve a leer los datos del servidor, p. ej. si una venta agregó productos al catálogo. */
export function refrescar(): Promise<void> {
  cargando ??= leer().finally(() => {
    cargando = null;
  });
  return cargando;
}

async function leer() {
  const antes = cambios;
  try {
    const res = await fetch("/api/estado", { cache: "no-store", signal: AbortSignal.timeout(ESPERA_MS) });
    if (!res.ok) throw new Error(`Estado ${res.status}`);
    const r: Awaited<ReturnType<typeof servidor.obtenerEstado>> = await res.json();
    if (antes !== cambios) return publicar({ sinConexion: false });
    publicar({ listo: true, sinConexion: false, usuario: r?.usuario ?? null, ...(r?.datos ?? VACIO) });
  } catch {
    // Se conserva lo que haya. No saber quién es no es lo mismo que no tener sesión: nadie va al login por esto.
    publicar({ sinConexion: true });
    setTimeout(() => {
      if (estado.sinConexion && oyentes.size) refrescar();
    }, REINTENTO_MS);
  }
}

/** Para mostrar cuando una acción no llegó al servidor. */
export const mensajeDeFallo = (e: unknown, accion: "guardar" | "conectar") =>
  unstable_isUnrecognizedActionError(e)
    ? "Hay una versión nueva de la app. Recarga la página y vuelve a intentar."
    : `No se pudo ${accion}. Revisa tu conexión y vuelve a intentar.`;

function alVolver() {
  if (document.visibilityState === "visible" && estado.usuario) refrescar();
}
let reloj: ReturnType<typeof setInterval> | undefined;

function suscribir(avisar: () => void) {
  oyentes.add(avisar);
  if (oyentes.size === 1) {
    if (!estado.listo) refrescar();
    document.addEventListener("visibilitychange", alVolver);
    reloj = setInterval(alVolver, REFRESCO_MS);
  }
  return () => {
    oyentes.delete(avisar);
    if (oyentes.size === 0) {
      document.removeEventListener("visibilitychange", alVolver);
      clearInterval(reloj);
    }
  };
}

export function useStore(): Estado {
  return useSyncExternalStore(
    suscribir,
    () => estado,
    () => INICIAL,
  );
}

/* ---------- Sesión ---------- */

export { inicioDe };

export async function iniciarSesion(usuario: string, clave: string, recordar: boolean): Promise<Usuario | null> {
  const r = await servidor.entrar(usuario, clave, recordar);
  if (!r) return null;
  cambios++;
  publicar({ listo: true, usuario: r.usuario, ...r.datos });
  return r.usuario;
}

export async function cerrarSesion() {
  borrarBorrador(); // datos de clientes a medio llenar no quedan en el equipo
  cambios++;
  // Sin `listo` la pantalla queda en «Cargando…»: si el login saliera ya, la recarga borraría lo que se escriba en él.
  publicar({ listo: false, usuario: null, ...VACIO });
  try {
    await servidor.salir();
  } finally {
    // Next conserva ocultas las páginas visitadas: al recargar, la siguiente persona no ve datos de esta cuenta.
    window.location.replace("/login");
  }
}

export function useSesion(): { listo: boolean; usuario: Usuario | null } {
  const { listo, usuario } = useStore();
  return { listo, usuario };
}

/** Devuelve el usuario si su rol está permitido; si no, redirige y devuelve null. */
export function useRequerirRol(roles: Rol[]): Usuario | null {
  const { listo, usuario } = useSesion();
  const router = useRouter();
  const permitido = !!usuario && roles.includes(usuario.rol);
  const destino = !listo || permitido ? null : usuario ? inicioDe(usuario.rol) : "/login";
  useEffect(() => {
    if (destino) router.replace(destino);
  }, [destino, router]);
  return permitido ? usuario : null;
}

/* ---------- Configuración (solo admin) ---------- */
// Cada función resuelve con el id creado (si aplica) o rechaza con un Error
// cuyo mensaje ya está escrito para mostrarse.

async function escribir(pedido: Promise<Resultado>): Promise<string | undefined> {
  let r: Resultado;
  try {
    r = await pedido;
  } catch (e) {
    throw new Error(mensajeDeFallo(e, "guardar"));
  }
  cambios++;
  if (!r.ok) {
    if (r.sinSesion) publicar({ usuario: null, ...VACIO });
    throw new Error(r.error);
  }
  // Si el admin editó su propia cuenta, la sesión muestra el nombre nuevo.
  const yo = r.datos.usuarios.find((u) => u.id === estado.usuario?.id);
  publicar(yo ? { ...r.datos, usuario: yo } : r.datos);
  return r.id;
}

export const crearCategorias = (nombres: string[], padreId: string | null) =>
  escribir(servidor.crearCategorias(nombres, padreId));
export const actualizarCategoria = (id: string, nombre: string, padreId: string | null) =>
  escribir(servidor.actualizarCategoria(id, nombre, padreId));
export const eliminarCategoria = (id: string) => escribir(servidor.eliminarCategoria(id));

export const agregarMarcas = (nombres: string[], categoriaId: string) =>
  escribir(servidor.agregarMarcas(nombres, categoriaId));
export const moverMarca = (id: string, desde: string, hacia: string) => escribir(servidor.moverMarca(id, desde, hacia));
export const actualizarMarca = (id: string, nombre: string, categoriaIds: string[]) =>
  escribir(servidor.actualizarMarca(id, nombre, categoriaIds));
export const eliminarMarca = (id: string) => escribir(servidor.eliminarMarca(id));

export const crearFinanciera = (nombre: string) => escribir(servidor.crearFinanciera(nombre));
export const actualizarFinanciera = (id: string, nombre: string) => escribir(servidor.actualizarFinanciera(id, nombre));
export const eliminarFinanciera = (id: string) => escribir(servidor.eliminarFinanciera(id));

type ProductoEditable = Omit<Producto, "id" | "tipo" | "descontinuado" | "seVende">;
export const crearProducto = (datos: ProductoEditable) => escribir(servidor.crearProducto(datos));
export const actualizarProducto = (id: string, datos: ProductoEditable) =>
  escribir(servidor.actualizarProducto(id, datos));
export const descontinuarProducto = (id: string, si: boolean) => escribir(servidor.descontinuarProducto(id, si));
export const eliminarProducto = (id: string) => escribir(servidor.eliminarProducto(id));

export const crearTasa = (clave: Pick<Tasa, "categoriaId" | "marcaId" | "financieraId">, datos: TasaEditable) =>
  escribir(servidor.crearTasa(clave, datos));
export const actualizarTasa = (id: string, datos: TasaEditable) => escribir(servidor.actualizarTasa(id, datos));
export const eliminarTasa = (id: string) => escribir(servidor.eliminarTasa(id));

export const guardarTienda = (id: string | null, datos: Omit<Tienda, "id">) =>
  escribir(servidor.guardarTienda(id, datos));
export const eliminarTienda = (id: string) => escribir(servidor.eliminarTienda(id));

export const crearUsuario = (datos: UsuarioEditable) => escribir(servidor.crearUsuario(datos));
export const actualizarUsuario = (id: string, datos: UsuarioEditable) =>
  escribir(servidor.actualizarUsuario(id, datos));
export const eliminarUsuario = (id: string) => escribir(servidor.eliminarUsuario(id));

export const guardarAjustes = (datos: AjustesContratos) => escribir(servidor.guardarAjustes(datos));
