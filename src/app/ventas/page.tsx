"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Marco } from "@/components/contratos/Marco";
import { EstadoPagoBadge } from "@/components/ventas/EstadoPagoBadge";
import { BotonInstalar } from "@/components/Instalar";
import { Badge, Button } from "@/components/ui";
import { cop, fechaHora } from "@/lib/formato";
import { cerrarSesion, useRequerirRol } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { ESTADOS_VENTA, estadoVenta, numeroVenta } from "@/lib/ventas";
import { listarVentas } from "@/server/ventas";
import type { Venta } from "@/lib/types";

// Ventas en el celular: el asesor ve las suyas; el staff, las del equipo de las últimas dos semanas.

export default function VentasPage() {
  const usuario = useRequerirRol(["staff", "asesor", "admin"]);
  const router = useRouter();
  const [ventas, setVentas] = useState<Venta[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (usuario?.rol === "admin") router.replace("/admin/ventas");
  }, [usuario, router]);
  useEffect(() => {
    if (!usuario || usuario.rol === "admin") return;
    pedir(listarVentas())
      .then((r) => setVentas(r.ventas))
      .catch((e: Error) => setError(e.message));
  }, [usuario]);

  if (!usuario || usuario.rol === "admin") return null;
  const asesor = usuario.rol === "asesor";
  return (
    <Marco
      volver={asesor ? undefined : "/calculadora"}
      volverLabel="Volver a la calculadora"
      titulo={asesor ? "Mis ventas" : "Ventas"}
      subtitulo={asesor ? usuario.nombre : "Las de las últimas dos semanas."}
      // Para el asesor esta es la pantalla de inicio: aquí instala la app y cierra sesión.
      lado={
        asesor ? (
          <>
            <BotonInstalar />
            <Button variant="plain" size="sm" onClick={cerrarSesion}>
              Salir
            </Button>
          </>
        ) : undefined
      }
      pie={
        <Link href="/ventas/nueva" className="es-btn es-btn--primary es-btn--lg es-btn--pill">
          Nueva venta
        </Link>
      }
    >
      {error ? (
        <div className="callout text-danger-text" role="alert">
          {error}
        </div>
      ) : null}
      {ventas && !ventas.length ? (
        <div className="es-card callout py-8 text-center text-ink-secondary">
          Aún no hay ventas. Registra la primera con «Nueva venta».
        </div>
      ) : null}
      {(ventas ?? []).map((v) => {
        const estado = ESTADOS_VENTA[estadoVenta(v)];
        return (
          <Link
            key={v.id}
            href={`/ventas/${v.id}`}
            className="es-card flex flex-col gap-1.5 px-4 py-3.5 text-ink no-underline"
          >
            <span className="flex items-baseline justify-between gap-3">
              <span className="headline truncate">{v.cliente.nombre}</span>
              <span className="data whitespace-nowrap">{cop(v.total)}</span>
            </span>
            <span className="callout text-ink-secondary">
              {numeroVenta(v)} · {fechaHora(v.creadoEn)}
            </span>
            <span className="flex flex-wrap gap-1.5">
              <EstadoPagoBadge venta={v} />
              {estadoVenta(v) === "vendida" ? null : <Badge tone={estado.tono}>{estado.nombre}</Badge>}
            </span>
          </Link>
        );
      })}
    </Marco>
  );
}
