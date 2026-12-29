"use client";

import { useEffect, useState } from "react";
import { Catalogo, cuenta, type Valores } from "@/components/admin/Catalogo";
import { cop, fecha } from "@/lib/formato";
import { useSesion } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { DOCUMENTOS, claveDocumento, documentoCliente, erroresCliente, limpiarCliente } from "@/lib/ventas";
import { eliminarCliente, guardarCliente, listarClientes } from "@/server/clientes";
import type { Cliente, ClienteNuevo } from "@/lib/types";

// Base de clientes: se llena con las ventas que llevan documento.

const datosDe = (v: Valores) => limpiarCliente(v as unknown as ClienteNuevo);
const nacimiento = (c: Cliente) => (c.nacimiento ? fecha(`${c.nacimiento}T12:00:00`) : "—");

export default function ClientesPage() {
  const [clientes, setClientes] = useState<Cliente[] | null>(null);
  const [error, setError] = useState("");
  const admin = useSesion().usuario?.rol === "admin";

  const cargar = async () => setClientes((await pedir(listarClientes())).clientes);
  useEffect(() => {
    pedir(listarClientes())
      .then((r) => setClientes(r.clientes))
      .catch((e: Error) => setError(e.message));
  }, []);

  if (!clientes) {
    return error ? (
      <main className="flex min-w-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
        <div className="title-3">No se pudieron cargar los clientes</div>
        <div className="callout text-ink-secondary">{error}</div>
      </main>
    ) : null;
  }

  return (
    <Catalogo<Cliente>
      titulo="Clientes"
      soloLectura={!admin}
      subtitulo="Se guardan solos con cada venta que lleve documento."
      textos={{
        nuevo: "Nuevo cliente",
        crear: "Crear cliente",
        guardar: "Guardar cliente",
        eliminar: "Eliminar cliente",
        conservar: "Conservar cliente",
        buscar: "Buscar nombre, documento o celular",
        vacio: "Aún no hay clientes. Aparecerán con la primera venta que lleve documento.",
      }}
      columnas={[
        { key: "nombre", label: "Nombre" },
        { key: "documento", label: "Documento", render: documentoCliente },
        { key: "cel", label: "Celular", render: (c) => c.cel || "—" },
        { key: "nacimiento", label: "Nacimiento", render: nacimiento },
        { key: "compras", label: "Compras", align: "right", mono: true },
        { key: "comprado", label: "Comprado", align: "right", mono: true, render: (c) => cop(c.comprado) },
      ]}
      tarjeta={(c) => ({
        titulo: c.nombre,
        detalle: `${documentoCliente(c)} · ${cuenta(c.compras, "compra", "compras")}`,
        lado: <span className="data">{cop(c.comprado)}</span>,
      })}
      filas={clientes}
      textoDe={(c) => `${c.nombre} ${c.documento} ${claveDocumento(c.documento)} ${c.cel} ${c.correo}`}
      nombreDe={(c) => c.nombre}
      campos={[
        { clave: "nombre", etiqueta: "Nombre o razón social", tipo: "texto" },
        {
          clave: "tipoDoc",
          etiqueta: "Tipo de documento",
          tipo: "opcion",
          opciones: DOCUMENTOS.map((d) => ({ valor: d.value, etiqueta: d.label })),
        },
        { clave: "documento", etiqueta: "Número de documento", tipo: "texto" },
        { clave: "nacimiento", etiqueta: "Fecha de nacimiento", tipo: "fecha", ayuda: "Opcional; no aplica con NIT." },
        { clave: "cel", etiqueta: "Celular", tipo: "texto", placeholder: "Opcional" },
        { clave: "correo", etiqueta: "Correo", tipo: "texto", placeholder: "Opcional" },
        { clave: "dir", etiqueta: "Dirección", tipo: "texto", placeholder: "Opcional" },
      ]}
      valoresDe={(c) => ({
        nombre: c?.nombre ?? "",
        tipoDoc: c?.tipoDoc ?? "cc",
        documento: c?.documento ?? "",
        nacimiento: c?.nacimiento ?? "",
        cel: c?.cel ?? "",
        correo: c?.correo ?? "",
        dir: c?.dir ?? "",
      })}
      validar={(v, actual) => {
        const c = datosDe(v);
        const errores = erroresCliente(c);
        const clave = claveDocumento(c.documento);
        if (!clave) errores.documento = "Escribe el número de documento.";
        else if (
          clientes.some((x) => x.id !== actual?.id && x.tipoDoc === c.tipoDoc && claveDocumento(x.documento) === clave)
        )
          errores.documento = "Ya hay un cliente con ese documento.";
        return errores;
      }}
      guardar={async (v, actual) => {
        const { id } = await pedir(guardarCliente(actual?.id ?? null, datosDe(v)));
        await cargar();
        return id;
      }}
      eliminar={async (c) => {
        await pedir(eliminarCliente(c.id));
        await cargar();
      }}
      avisoEliminar={() =>
        "Sus datos dejan de cargarse en las ventas nuevas. Las ventas ya registradas conservan los suyos. No se puede deshacer."
      }
    />
  );
}
