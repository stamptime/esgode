import { Badge } from "@/components/ui";
import type { Venta } from "@/lib/types";

/** Pagada o pendiente de pago; una venta anulada no lo muestra. */
export function EstadoPagoBadge({ venta }: { venta: Pick<Venta, "anulada" | "pago"> }) {
  if (venta.anulada) return null;
  return venta.pago === "pagada" ? (
    <Badge tone="success">Pagada</Badge>
  ) : (
    <Badge tone="warning">Pendiente de pago</Badge>
  );
}
