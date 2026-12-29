import { Suspense } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Inventario" };

// La página de un producto lee el id de la URL, que solo se conoce al abrirla.
export default function InventarioLayout({ children }: LayoutProps<"/inventario">) {
  return <Suspense>{children}</Suspense>;
}
