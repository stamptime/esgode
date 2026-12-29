"use client";

import { useEffect, useState } from "react";
import { Button, Icon, SegmentedControl, TextField } from "@/components/ui";
import { fechaHora } from "@/lib/formato";
import { pedir } from "@/lib/useContrato";
import { DIAS_INVITACION, ROL } from "@/lib/usuarios";
import { anularInvitacion, crearInvitacion, listarInvitaciones } from "@/server/invitaciones";
import type { Invitacion, Rol } from "@/lib/types";

const ROLES = (["asesor", "staff", "admin"] as const).map((r) => ({ value: r, label: ROL[r] }));

/** Genera links de registro de un solo uso y muestra los que siguen sin usar. */
export function Invitaciones() {
  const [rol, setRol] = useState<Rol>("asesor");
  const [link, setLink] = useState<{ url: string; rol: Rol } | null>(null);
  const [pendientes, setPendientes] = useState<Invitacion[]>([]);
  const [copiado, setCopiado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");

  useEffect(() => {
    pedir(listarInvitaciones())
      .then((r) => setPendientes(r.invitaciones))
      .catch((e: Error) => setFallo(e.message));
  }, []);

  async function hacer(tarea: () => Promise<void>) {
    setOcupado(true);
    setFallo("");
    try {
      await tarea();
      setPendientes((await pedir(listarInvitaciones())).invitaciones);
    } catch (e) {
      setFallo((e as Error).message);
    } finally {
      setOcupado(false);
    }
  }

  const generar = () =>
    hacer(async () => {
      const { token } = await pedir(crearInvitacion(rol));
      // Tras el «#» no viaja al servidor ni queda en sus registros.
      setLink({ url: `${window.location.origin}/registro#${token}`, rol });
      setCopiado(false);
    });

  async function copiar() {
    try {
      await navigator.clipboard.writeText(link!.url);
      setCopiado(true);
    } catch {
      setFallo("No se pudo copiar. Selecciona el link y cópialo a mano.");
    }
  }

  return (
    <section className="es-card flex flex-col gap-3 p-4" aria-label="Link de registro">
      <div className="flex flex-col gap-0.5">
        <h2 className="headline m-0">Invitar con un link</h2>
        <div className="callout text-ink-secondary">
          La persona crea su usuario y contraseña y llena sus datos. Sirve una sola vez y vence en {DIAS_INVITACION}{" "}
          días.
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          className="max-w-full overflow-x-auto"
          label="Rol del link"
          options={ROLES}
          value={rol}
          onChange={(v) => setRol(v as Rol)}
        />
        <Button icon="plus" disabled={ocupado} onClick={generar}>
          Generar link
        </Button>
      </div>
      {rol === "admin" ? (
        <div className="callout text-danger-text">
          Quien reciba este link podrá ver y cambiar todo, incluidos los usuarios.
        </div>
      ) : null}
      {link ? (
        <div className="flex flex-col gap-3 rounded-md border border-hairline p-3">
          <TextField
            className="max-w-none"
            outlined
            label={`Link para ${ROL[link.rol]}`}
            value={link.url}
            onChange={() => {}}
            hint="Cópialo ahora: no se vuelve a mostrar."
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={copiar}>
              {copiado ? "Copiado" : "Copiar link"}
            </Button>
            <a
              className="es-btn es-btn--secondary es-btn--md"
              href={`https://wa.me/?text=${encodeURIComponent(`Crea tu cuenta de Esgode con este link. Sirve una sola vez y vence en ${DIAS_INVITACION} días: ${link.url}`)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="whatsapp" />
              WhatsApp
            </a>
          </div>
        </div>
      ) : null}
      {fallo ? (
        <div className="callout text-danger-text" role="alert">
          {fallo}
        </div>
      ) : null}
      {pendientes.length ? (
        <div className="flex flex-col">
          <div className="es-caption-label">Links sin usar</div>
          {pendientes.map((i) => (
            <div key={i.id} className="fila items-center">
              <span className="min-w-0">
                {ROL[i.rol]}
                <span className="footnote block text-ink-secondary">
                  Vence {fechaHora(i.venceEn)} · generado por {i.creadoPor}
                </span>
              </span>
              <Button
                variant="plain"
                size="sm"
                disabled={ocupado}
                onClick={() =>
                  hacer(async () => {
                    await pedir(anularInvitacion(i.id));
                    setLink(null);
                  })
                }
              >
                Anular link
              </Button>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
