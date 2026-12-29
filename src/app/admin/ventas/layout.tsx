import type { Metadata } from "next";

export const metadata: Metadata = { title: "Ventas" };

export default function VentasAdminLayout({ children }: LayoutProps<"/admin/ventas">) {
  return children;
}
