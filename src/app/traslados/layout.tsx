import type { Metadata } from "next";

export const metadata: Metadata = { title: "Traslados" };

export default function TrasladosLayout({ children }: LayoutProps<"/traslados">) {
  return children;
}
