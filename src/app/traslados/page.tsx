"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ConfirmSheet } from "@/components/ConfirmSheet";
import { Marco } from "@/components/contratos/Marco";
import { Fallo } from "@/components/inventario/piezas";
import { Badge, Button } from "@/components/ui";
import { fechaHora } from "@/lib/formato";
import { textoSeriales } from "@/lib/inventario";
import { INVENTARIO, VENTAS } from "@/lib/roles";
import { useRequerirRol } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useTiendas } from "@/lib/useTiendas";
import { cancelarTraslado, enviarTraslado, listarTraslados, recibirTraslado } from "@/server/traslados";
import type { Traslado, Usuario } from "@/lib/types";

// Lo que va de una tienda a otra: ventas que entrega otra tienda y mercancía que se reparte.

const ESTADOS = {
  pendiente: { nombre: "Por enviar", tono: "warning" },
  enviado: { nombre: "En camino", tono: "accent" },
  recibido: { nombre: "Recibido", tono: "success" },
  cancelado: { nombre: "Cancelado", tono: "neutral" },
} as const;

export default function TrasladosPage() {
  const usuario = useRequerirRol(VENTAS);
  return usuario ? <Lista usuario={usuario} /> : null;
}

function Lista({ usuario }: { usuario: Usuario }) {
  const [traslados, setTraslados] = useState<Traslado[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");
  const [cancelando, setCancelando] = useState<Traslado | null>(null);
  const inventario = INVENTARIO.includes(usuario.rol);

  const leer = async () => setTraslados((await pedir(listarTraslados())).traslados);
  useEffect(() => {
    pedir(listarTraslados())
      .then((r) => setTraslados(r.traslados))
      .catch((e: Error) => setFallo(e.message));
  }, []);

  async function hacer(tarea: () => Promise<unknown>) {
    setOcupado(true);
    setFallo("");
    try {
      await tarea();
    } catch (e) {
      setFallo((e as Error).message);
    }
    // También si falló: casi siempre es porque la otra tienda ya lo cambió.
    await leer().catch(() => {});
    setOcupado(false);
  }

  const abierto = (t: Traslado) => t.estado === "pendiente" || t.estado === "enviado";
  const grupos = [
    { titulo: "En curso", lista: (traslados ?? []).filter(abierto) },
    { titulo: "Terminados", lista: (traslados ?? []).filter((t) => !abierto(t)) },
  ];
  return (
    <Marco
      volver={inventario ? "/inventario" : "/ventas"}
      titulo="Traslados"
      subtitulo="Productos que van de una tienda a otra."
      pie={
        inventario ? (
          <Link href="/traslados/nuevo" className="es-btn es-btn--primary es-btn--lg es-btn--pill">
            Enviar a otra tienda
          </Link>
        ) : undefined
      }
    >
      <Fallo texto={fallo} />
      {traslados && !traslados.length ? (
        <div className="es-card callout py-8 text-center text-ink-secondary">Aún no hay traslados.</div>
      ) : null}
      {grupos
        .filter((g) => g.lista.length)
        .map((g) => (
          <section key={g.titulo} aria-label={g.titulo} className="flex flex-col gap-3">
            <h2 className="es-caption-label m-0">{g.titulo}</h2>
            {g.lista.map((t) => (
              <Tarjeta
                key={t.id}
                t={t}
                usuario={usuario}
                ocupado={ocupado}
                onEnviar={() => hacer(() => pedir(enviarTraslado(t.id)))}
                onRecibir={() => hacer(() => pedir(recibirTraslado(t.id)))}
                onCancelar={() => setCancelando(t)}
              />
            ))}
          </section>
        ))}
      <ConfirmSheet
        open={!!cancelando}
        title="¿Cancelar este traslado?"
        description="Los productos vuelven al inventario de la tienda que los envió."
        cancelLabel="Conservar traslado"
        confirmLabel="Cancelar traslado"
        onCancel={() => setCancelando(null)}
        onConfirm={() => {
          const { id } = cancelando!;
          setCancelando(null);
          void hacer(() => pedir(cancelarTraslado(id)));
        }}
      />
    </Marco>
  );
}

function Tarjeta(props: {
  t: Traslado;
  usuario: Usuario;
  ocupado: boolean;
  onEnviar: () => void;
  onRecibir: () => void;
  onCancelar: () => void;
}) {
  const { t, usuario, ocupado } = props;
  const { nombre, supervisa, propia } = useTiendas();
  const [envia, recibe] = [t.origenId, t.destinoId].map((x) => supervisa || x === propia);
  const e = ESTADOS[t.estado];
  return (
    <article className="es-card flex flex-col gap-3 p-4" aria-label={`Traslado ${t.numero}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="headline">
            {nombre(t.origenId)} → {nombre(t.destinoId)}
          </span>
          <span className="footnote text-ink-secondary">
            N.º {t.numero} · {t.ventaId ? "Vendido por" : "Enviado por"} {t.creadoPor}, {fechaHora(t.creadoEn)}
          </span>
        </div>
        <Badge tone={e.tono}>{e.nombre}</Badge>
      </div>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {t.lineas.map((l, i) => (
          <li key={i} className="callout">
            {l.cantidad} × {l.descripcion}
            {l.imeis.length ? (
              <span className="footnote block text-ink-secondary">{textoSeriales(l.imeis)}</span>
            ) : null}
          </li>
        ))}
      </ul>
      {t.nota ? <div className="callout text-ink-secondary">{t.nota}</div> : null}
      {t.estado === "pendiente" ? (
        <div className="callout text-ink-secondary">
          Ya está vendido y salió del inventario de {nombre(t.origenId)}: falta mandarlo a {nombre(t.destinoId)}.
        </div>
      ) : null}
      {t.recibidoEn ? (
        <div className="footnote text-ink-secondary">
          Recibido por {t.recibidoPor}, {fechaHora(t.recibidoEn)}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2 empty:hidden">
        {t.estado === "pendiente" && envia ? (
          <Button size="sm" disabled={ocupado} onClick={props.onEnviar}>
            Ya lo envié
          </Button>
        ) : null}
        {recibe && (t.estado === "enviado" || (t.estado === "pendiente" && t.ventaId)) ? (
          <Button
            size="sm"
            variant={t.estado === "enviado" ? "primary" : "secondary"}
            disabled={ocupado}
            onClick={props.onRecibir}
          >
            Ya llegó
          </Button>
        ) : null}
        {t.estado === "enviado" && !t.ventaId && envia && INVENTARIO.includes(usuario.rol) ? (
          <Button size="sm" variant="plain" className="text-danger-text" disabled={ocupado} onClick={props.onCancelar}>
            Cancelar
          </Button>
        ) : null}
      </div>
    </article>
  );
}
