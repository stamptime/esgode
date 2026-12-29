import type { Metadata } from "next";

export const metadata: Metadata = { title: "Clientes" };

export default function ClientesLayout({ children }: LayoutProps<"/admin/clientes">) {
  return children;
}
