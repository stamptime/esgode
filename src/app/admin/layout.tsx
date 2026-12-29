"use client";

import { AdminBarraMovil } from "@/components/AdminBarraMovil";
import { AdminSidebar } from "@/components/AdminSidebar";
import { usePathname } from "next/navigation";
import { ADMIN, SUPERVISION } from "@/lib/roles";
import { useRequerirRol } from "@/lib/store";

// Las secciones que también abre coordinación; el resto es solo de administración.
const SUPERVISADAS = ["/admin/dashboard", "/admin/ventas", "/admin/clientes"];
const rolesDe = (ruta: string) => (SUPERVISADAS.some((r) => ruta.startsWith(r)) ? SUPERVISION : ADMIN);

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  const pathname = usePathname();
  const usuario = useRequerirRol(rolesDe(pathname));
  if (!usuario) return null;
  return (
    <div className="min-h-dvh lg:flex">
      <AdminSidebar usuario={usuario} className="hidden lg:flex" />
      <AdminBarraMovil usuario={usuario} />
      <div className="flex min-w-0 flex-1 flex-wrap">{children}</div>
    </div>
  );
}
