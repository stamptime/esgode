"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Lockup } from "@/components/Mark";
import { Button, TextField } from "@/components/ui";
import { hora } from "@/lib/formato";
import { pedir } from "@/lib/useContrato";
import { ROL } from "@/lib/roles";
import { erroresRegistro, limpiarFicha } from "@/lib/usuarios";
import { registrarse, verInvitacion } from "@/server/invitaciones";
import type { Rol } from "@/lib/types";

// Registro con un link de un solo uso. El token va tras el «#» de la dirección.

const VACIO = {
  nombre: "",
  cedula: "",
  correo: "",
  direccion: "",
  nacimiento: "",
  clave: "",
  repetida: "",
};
type Clave = keyof typeof VACIO;

export default function RegistroPage() {
  const [invitacion, setInvitacion] = useState<{ token: string; rol: Rol; venceEn: string } | null>(null);
  const [invalido, setInvalido] = useState("");
  const [v, setV] = useState(VACIO);
  const [intentado, setIntentado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");

  useEffect(() => {
    let vigente = true;
    const token = window.location.hash.slice(1);
    pedir(verInvitacion(token))
      .then((r) => vigente && setInvitacion({ token, rol: r.rol, venceEn: r.venceEn }))
      .catch((e: Error) => vigente && setInvalido(e.message));
    // Otro link abierto en la misma pestaña solo cambia lo que va tras el «#».
    const otro = () => window.location.reload();
    window.addEventListener("hashchange", otro);
    return () => {
      vigente = false;
      window.removeEventListener("hashchange", otro);
    };
  }, []);

  const errores = erroresRegistro({ ...v, ficha: limpiarFicha(v) });

  async function crear(e: FormEvent) {
    e.preventDefault();
    setIntentado(true);
    if (Object.keys(errores).length) return setFallo("Revisa los campos marcados.");
    setOcupado(true);
    setFallo("");
    try {
      const { nombre, clave } = v;
      await pedir(registrarse(invitacion!.token, { nombre, clave, ...limpiarFicha(v) }));
      // Entra con la sesión nueva; al reemplazar, el link gastado no queda en «Atrás».
      window.location.replace("/");
    } catch (err) {
      setFallo((err as Error).message);
      setOcupado(false);
    }
  }

  const campo = (clave: Clave, label: string, mas: Partial<Parameters<typeof TextField>[0]> = {}) => (
    <TextField
      className="max-w-none"
      label={label}
      name={clave}
      value={v[clave]}
      onChange={(e) => setV((p) => ({ ...p, [clave]: e.target.value }))}
      error={intentado ? errores[clave] : undefined}
      {...mas}
    />
  );

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[390px] flex-col gap-6 px-6 pt-10 pb-8">
      <Lockup width={180} />
      {invalido ? (
        <div className="flex flex-col gap-2" role="alert">
          <h1 className="title-1 m-0">No se puede usar este link</h1>
          <p className="body m-0 text-ink-secondary">{invalido}</p>
        </div>
      ) : null}
      {invitacion ? (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="title-1 m-0">Crea tu cuenta</h1>
            <p className="body m-0 text-ink-secondary">
              Tu rol será <b>{ROL[invitacion.rol]}</b>. Administración podrá ver los datos que escribas, menos tu
              contraseña. Este link vence a las {hora(invitacion.venceEn)}.
            </p>
          </div>
          <form className="flex flex-col gap-4" onSubmit={crear} noValidate>
            <div className="es-caption-label">Tus datos</div>
            {campo("nombre", "Nombre y apellido", { autoComplete: "name" })}
            {campo("cedula", "Cédula", { inputMode: "numeric", autoComplete: "username" })}
            {campo("nacimiento", "Fecha de cumpleaños", { type: "date", autoComplete: "bday" })}
            {campo("correo", "Correo", { type: "email", inputMode: "email", autoComplete: "email" })}
            {campo("direccion", "Dirección", { autoComplete: "street-address" })}
            <div className="es-caption-label mt-2">Para ingresar</div>
            <div className="callout text-ink-secondary">Tu usuario será tu número de cédula.</div>
            {campo("clave", "Contraseña", {
              type: "password",
              autoComplete: "new-password",
              hint: "Mínimo 8 caracteres.",
            })}
            {campo("repetida", "Repite la contraseña", { type: "password", autoComplete: "new-password" })}
            {fallo ? (
              <div className="callout text-danger-text" role="alert">
                {fallo}
              </div>
            ) : null}
            <Button type="submit" size="lg" pill className="w-full" disabled={ocupado}>
              {ocupado ? "Creando…" : "Crear cuenta"}
            </Button>
          </form>
        </>
      ) : null}
    </div>
  );
}
