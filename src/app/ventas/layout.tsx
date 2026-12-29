import { Suspense } from "react";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Ventas" };

// La página del comprobante lee el id de la URL, que solo se conoce al abrirla.
export default function VentasLayout({ children }: LayoutProps<"/ventas">) {
  return <Suspense>{children}</Suspense>;
}
