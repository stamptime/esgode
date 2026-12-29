import type { Metadata } from "next";

export const metadata: Metadata = { title: "Crea tu cuenta", robots: { index: false } };

export default function RegistroLayout({ children }: LayoutProps<"/registro">) {
  return children;
}
