"use client";

import { usePathname, useRouter } from "next/navigation";
import { TarjetaInstalar } from "./Instalar";
import { Wordmark } from "./Mark";
import { Button, SidebarNav, cx, type SidebarItem } from "./ui";
import { ROL } from "@/lib/roles";
import { cerrarSesion } from "@/lib/store";
import type { Usuario } from "@/lib/types";

// Las secciones sin ruta aún no están diseñadas (docs/handoff/design-system/screens.md).
const RUTAS: Record<string, string> = {
  dashboard: "/admin/dashboard",
  clientes: "/admin/clientes",
  ventas: "/admin/ventas",
  inventario: "/inventario",
  tasas: "/admin/tasas",
  financieras: "/admin/financieras",
  calc: "/calculadora",
  contratos: "/admin/contratos",
  categorias: "/admin/categorias",
  marcas: "/admin/marcas",
  productos: "/admin/productos",
  usuarios: "/admin/usuarios",
};

const NAV: SidebarItem[] = [
  { id: "dashboard", label: "Dashboard", icon: "home" },
  { id: "clientes", label: "Clientes", icon: "person" },
  { id: "pedidos", label: "Pedidos", icon: "cart", disabled: true },
  { id: "conversaciones", label: "Conversaciones", icon: "chat", disabled: true },
  { id: "ventas", label: "Ventas", icon: "cart" },
  { id: "inventario", label: "Inventario", icon: "box" },
  { section: "Crédito" },
  { id: "tasas", label: "Tasas", icon: "chart" },
  { id: "financieras", label: "Financieras", icon: "check" },
  { id: "calc", label: "Calculadora", icon: "plus" },
  { id: "contratos", label: "Contratos", icon: "check" },
  { section: "Catálogo" },
  { id: "categorias", label: "Categorías", icon: "chevron" },
  { id: "marcas", label: "Marcas", icon: "chevron" },
  { id: "productos", label: "Productos", icon: "box" },
  { section: "Equipo" },
  { id: "usuarios", label: "Usuarios y roles", icon: "person" },
];

const NAV_COORDINADOR = NAV.filter(
  (i) => "id" in i && ["dashboard", "clientes", "ventas", "inventario"].includes(i.id),
);

export function AdminSidebar({
  usuario,
  className,
  onNavegar,
}: {
  usuario: Usuario;
  className?: string;
  /** Se llama al elegir una sección, p. ej. para cerrar el cajón en celular. */
  onNavegar?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const activo = Object.keys(RUTAS).find((id) => pathname.startsWith(RUTAS[id]));
  return (
    <SidebarNav
      className={cx("sticky top-0 h-dvh flex-none", className)}
      items={usuario.rol === "admin" ? NAV : NAV_COORDINADOR}
      activeId={activo}
      onSelect={(id) => {
        if (!RUTAS[id]) return;
        onNavegar?.();
        router.push(RUTAS[id]);
      }}
      logo={<Wordmark height={28} />}
      install={<TarjetaInstalar />}
      user={{ name: usuario.nombre, role: ROL[usuario.rol] }}
      userAction={
        <Button variant="plain" size="sm" onClick={cerrarSesion}>
          Salir
        </Button>
      }
    />
  );
}
