"use client";

import { Catalogo, type Valores } from "@/components/admin/Catalogo";
import { Invitaciones } from "@/components/admin/Invitaciones";
import { Badge } from "@/components/ui";
import { actualizarUsuario, crearUsuario, eliminarUsuario, useStore } from "@/lib/store";
import { PERMISOS, ROL, ROLES } from "@/lib/roles";
import { erroresFicha, limpiarFicha, limpiarUsuario } from "@/lib/usuarios";
import { useTiendas } from "@/lib/useTiendas";
import type { FichaUsuario, Rol, Usuario } from "@/lib/types";

type Fila = Usuario & FichaUsuario;

/** Cuenta nueva: la cédula. Al corregir la cédula de quien ingresa con ella, el usuario la sigue. */
function usuarioDe(v: Valores, actual: Fila | null): string {
  const { cedula } = limpiarFicha(v);
  const escrito = limpiarUsuario(v.usuario);
  if (!actual) return cedula;
  return cedula && escrito === actual.usuario && actual.usuario === actual.cedula ? cedula : escrito;
}

export default function UsuariosPage() {
  const { listo, usuarios, tiendas, usuario: yo } = useStore();
  const { activas, varias, propia } = useTiendas();
  const tiendaDe = (u: Usuario) => tiendas.find((t) => t.id === u.tiendaId)?.nombre ?? "";
  if (!listo) return null;

  const estado = (u: Usuario) => (
    <Badge tone={u.activo ? "success" : "neutral"}>{u.activo ? "Activo" : "Inactivo"}</Badge>
  );

  return (
    <Catalogo<Fila>
      titulo="Usuarios y roles"
      subtitulo="Quién puede ingresar y qué puede hacer cada persona."
      textos={{
        nuevo: "Nuevo usuario",
        crear: "Crear usuario",
        guardar: "Guardar usuario",
        eliminar: "Eliminar usuario",
        conservar: "Conservar usuario",
        buscar: "Buscar nombre, usuario o cédula",
        vacio: "Aún no hay usuarios. Crea el primero con «Nuevo usuario».",
      }}
      columnas={[
        { key: "nombre", label: "Nombre", render: (u) => (u.id === yo?.id ? `${u.nombre} (tú)` : u.nombre) },
        { key: "usuario", label: "Usuario", mono: true },
        { key: "cedula", label: "Cédula", render: (u) => u.cedula || "—" },
        { key: "rol", label: "Rol", render: (u) => ROL[u.rol] },
        ...(varias ? [{ key: "tienda", label: "Tienda", render: tiendaDe }] : []),
        { key: "activo", label: "Estado", render: estado },
      ]}
      tarjeta={(u) => ({
        titulo: u.id === yo?.id ? `${u.nombre} (tú)` : u.nombre,
        detalle: `${u.usuario} · ${ROL[u.rol]}${varias ? ` · ${tiendaDe(u)}` : ""}`,
        lado: u.activo ? null : estado(u),
      })}
      extra={<Invitaciones />}
      filas={usuarios}
      textoDe={(u) => `${u.nombre} ${u.usuario} ${ROL[u.rol]} ${u.cedula} ${u.correo} ${tiendaDe(u)}`}
      nombreDe={(u) => u.nombre}
      campos={[
        { clave: "nombre", etiqueta: "Nombre", tipo: "texto", placeholder: "Nombre Apellido" },
        {
          clave: "cedula",
          etiqueta: "Cédula",
          tipo: "texto",
          ayuda: "En las cuentas nuevas es el usuario con el que ingresa.",
        },
        { clave: "correo", etiqueta: "Correo", tipo: "texto", placeholder: "Opcional" },
        { clave: "direccion", etiqueta: "Dirección", tipo: "texto", placeholder: "Opcional" },
        {
          clave: "nacimiento",
          etiqueta: "Fecha de cumpleaños",
          tipo: "fecha",
          ayuda: "Opcional. Con el año de nacimiento.",
        },
        {
          clave: "usuario",
          etiqueta: "Usuario",
          tipo: "texto",
          soloAlEditar: true,
          ayuda: "Con este dato ingresa. En las cuentas nuevas es la cédula.",
        },
        {
          clave: "rol",
          etiqueta: "Rol",
          tipo: "opcion",
          opciones: ROLES.map((r) => ({ valor: r, etiqueta: ROL[r] })),
          ayuda: ROLES.map((r) => `${ROL[r]}: ${PERMISOS[r]}.`).join(" "),
        },
        {
          clave: "tiendaId",
          etiqueta: "Tienda",
          tipo: "opcion",
          opciones: varias ? activas.map((t) => ({ valor: t.id, etiqueta: t.nombre })) : [],
          ayuda: "Donde vende y lleva inventario. Administración y coordinación pueden trabajar en todas.",
        },
        {
          clave: "clave",
          etiqueta: "Contraseña",
          tipo: "texto",
          placeholder: "Mínimo 8 caracteres",
          ayuda: "Compártela con la persona. Al editar, déjala vacía para conservar la actual.",
        },
        { clave: "activo", etiqueta: "Puede ingresar", tipo: "interruptor" },
      ]}
      valoresDe={(u) => ({
        nombre: u?.nombre ?? "",
        cedula: u?.cedula ?? "",
        correo: u?.correo ?? "",
        direccion: u?.direccion ?? "",
        nacimiento: u?.nacimiento ?? "",
        usuario: u?.usuario ?? "",
        rol: u?.rol ?? "asesor",
        tiendaId: u?.tiendaId ?? propia,
        clave: "",
        activo: u?.activo ?? true,
      })}
      validar={(v, actual) => {
        const errores = erroresFicha(limpiarFicha(v));
        const usuario = usuarioDe(v, actual);
        const clave = String(v.clave);
        if (!String(v.nombre).trim()) errores.nombre = "Escribe el nombre de la persona, por ejemplo Laura Pérez.";
        if (!actual) {
          if (!usuario) errores.cedula = "Escribe la cédula: con ese número ingresa.";
          else if (usuarios.some((u) => u.usuario === usuario)) errores.cedula = "Ya hay una cuenta con esa cédula.";
        } else if (!/^[a-z0-9._-]{3,40}$/.test(usuario))
          errores.usuario = "Usa de 3 a 40 letras, números o puntos, sin espacios ni tildes; por ejemplo laura.perez.";
        else if (usuarios.some((u) => u.id !== actual?.id && u.usuario === usuario))
          errores.usuario = "Ese usuario ya existe; escribe otro.";
        if (!actual && !clave) errores.clave = "Escribe la contraseña con la que va a ingresar.";
        else if (clave && clave.length < 8) errores.clave = "Escribe al menos 8 caracteres.";
        if (actual && actual.id === yo?.id) {
          if (v.rol !== "admin")
            errores.rol = "No puedes quitarte el rol de administrador; pídeselo a otro administrador.";
          if (v.activo !== true)
            errores.activo = "No puedes desactivar tu propia cuenta; pídeselo a otro administrador.";
        }
        return errores;
      }}
      guardar={(v, actual) => {
        const datos = {
          nombre: String(v.nombre).trim(),
          usuario: usuarioDe(v, actual),
          rol: v.rol as Rol,
          activo: v.activo === true,
          tiendaId: String(v.tiendaId),
          clave: String(v.clave) || undefined,
          ...limpiarFicha(v),
        };
        if (!actual) return crearUsuario(datos);
        return actualizarUsuario(actual.id, datos);
      }}
      eliminar={(u) => eliminarUsuario(u.id)}
      avisoEliminar={() =>
        "Ya no podrá ingresar y no se puede deshacer. Si solo quieres quitarle el acceso, desactívalo."
      }
    />
  );
}
