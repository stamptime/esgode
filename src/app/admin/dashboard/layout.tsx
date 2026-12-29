import type { Metadata } from "next";

export const metadata: Metadata = { title: "Dashboard de ventas" };

export default function DashboardLayout({ children }: LayoutProps<"/admin/dashboard">) {
  return children;
}
