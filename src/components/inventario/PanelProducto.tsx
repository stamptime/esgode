"use client";

import Link from "next/link";
import { DondeHay } from "@/components/Tiendas";
import { useTiendas } from "@/lib/useTiendas";
import { useState } from "react";
import { igual } from "@/components/admin/Catalogo";
import { Stock, soloNumero, textoStock, unidades } from "@/components/inventario/piezas";
import { Badge, Button, Icon, TextField, Toggle } from "@/components/ui";
import { cop, nombreDe, verPrecio } from "@/lib/formato";
import { MAX_GARANTIA } from "@/lib/ventas";
import type { Marca, Producto, Variante } from "@/lib/types";

/** Última columna del explorador: qué es el producto, cuánto hay y dónde está. */
export function PanelProducto(props: {
  producto: Producto;
  nombre: string;
  variantes: Variante[];
  mapa: Map<string, Variante>;
  marcas: Marca[];
  lugar: (id: string) => string;
  admin: boolean;
  ocupado: boolean;
  onGuardar: (cambios: Partial<Producto>) => Promise<boolean>;
  onQuitar: (categoriaId: string) => void;
  onMover: (copiar: boolean) => void;
  onDescontinuar: () => void;
}) {
  const { producto: p, admin, ocupado } = props;
  const total = props.variantes.reduce((n, v) => n + v.existencias, 0);
  const { vista } = useTiendas();
  const [editando, setEditando] = useState(false);
  return (
    <div className="flex w-full flex-none flex-col gap-4 overflow-y-auto p-4 lg:w-[320px]" data-columna>
      <div className="flex items-start gap-3">
        <Icon name="box" size="lg" className="mt-1 flex-none text-ink-tertiary" />
        <div className="min-w-0">
          <h2 className="title-3 m-0">{props.nombre}</h2>
          <div className="data text-ink-secondary">{verPrecio(p.precio)}</div>
          <div className="footnote text-ink-secondary">
            {p.garantia ? `Garantía: ${p.garantia} ${p.garantia === 1 ? "mes" : "meses"}` : "Sin garantía escrita"}
            {p.activo ? "" : " · Inactivo"}
          </div>
          {p.descontinuado ? <Badge className="mt-1.5">Descontinuado</Badge> : null}
        </div>
      </div>
      <div className="flex flex-col gap-1">
        {p.tipo === "producto" ? (
          <div className="es-caption-label">
            {props.variantes.length > 1 ? `${props.variantes.length} variantes · ` : ""}
            {unidades(total)}
          </div>
        ) : null}
        <ul className="m-0 flex list-none flex-col p-0" aria-label="Existencias">
          {props.variantes.map((v) => (
            <li key={v.id} className="flex items-center justify-between gap-3 border-b border-hairline py-2">
              <span className="flex min-w-0 flex-col gap-0.5">
                {v.variante ? <span className="callout">{v.variante}</span> : null}
                <span className="footnote text-ink-secondary">
                  {v.tipo === "producto" ? unidades(v.existencias) : textoStock(v, props.mapa)}
                  {v.precio !== p.precio ? ` · ${verPrecio(v.precio)}` : ""}
                </span>
                <DondeHay v={v} mapa={props.mapa} menos={vista} />
              </span>
              <Stock v={v} />
            </li>
          ))}
        </ul>
      </div>
      <Link href={`/inventario/${p.id}`} className="es-btn es-btn--primary es-btn--md flex-none">
        Existencias y variantes
      </Link>
      <div className="flex flex-col gap-1">
        <div className="es-caption-label">Está en</div>
        {p.categoriaIds.map((x) => (
          <div key={x} className="flex min-h-9 items-center justify-between gap-2">
            <span className="callout min-w-0">{props.lugar(x)}</span>
            {admin && p.categoriaIds.length > 1 ? (
              <Button variant="plain" size="sm" disabled={ocupado} onClick={() => props.onQuitar(x)}>
                Quitar
              </Button>
            ) : null}
          </div>
        ))}
      </div>
      {admin ? (
        editando ? (
          <EditarProducto {...props} onCerrar={() => setEditando(false)} />
        ) : (
          <div className="flex flex-col gap-2">
            <Button variant="secondary" disabled={ocupado} onClick={() => setEditando(true)}>
              Editar datos
            </Button>
            <Button variant="secondary" disabled={ocupado} onClick={() => props.onMover(false)}>
              Mover a…
            </Button>
            <Button variant="secondary" disabled={ocupado} onClick={() => props.onMover(true)}>
              Poner también en…
            </Button>
            <Button variant="secondary" disabled={ocupado} onClick={props.onDescontinuar}>
              {p.descontinuado ? "Volver a manejarlo" : "Descontinuar"}
            </Button>
          </div>
        )
      ) : null}
    </div>
  );
}

function EditarProducto(props: {
  producto: Producto;
  marcas: Marca[];
  ocupado: boolean;
  onGuardar: (cambios: Partial<Producto>) => Promise<boolean>;
  onCerrar: () => void;
}) {
  const { producto: p, marcas } = props;
  const [nombre, setNombre] = useState(p.nombre);
  const [marca, setMarca] = useState(nombreDe(marcas, p.marcaId));
  const [precio, setPrecio] = useState(p.precio);
  const [garantia, setGarantia] = useState(p.garantia);
  const [activo, setActivo] = useState(p.activo);
  const [intentado, setIntentado] = useState(false);
  const elegida = marcas.find((m) => igual(m.nombre, marca));
  const errores = {
    nombre: nombre.trim() ? "" : "Escribe el nombre.",
    marca: elegida ? "" : "Esa marca no existe. Agrégala primero en una categoría.",
    garantia: garantia > MAX_GARANTIA ? `Escribe hasta ${MAX_GARANTIA} meses.` : "",
  };
  const error = (k: keyof typeof errores) => (intentado && errores[k]) || undefined;
  return (
    <form
      className="flex flex-col gap-3 border-t border-hairline pt-4"
      // Las flechas y F2 del explorador no aplican mientras se escribe.
      onKeyDown={(e) => e.stopPropagation()}
      onSubmit={async (e) => {
        e.preventDefault();
        setIntentado(true);
        if (Object.values(errores).some(Boolean)) return;
        const ok = await props.onGuardar({ nombre: nombre.trim(), marcaId: elegida!.id, precio, garantia, activo });
        if (ok) props.onCerrar();
      }}
    >
      <TextField
        className="max-w-none"
        label="Nombre"
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        error={error("nombre")}
      />
      <TextField
        className="max-w-none"
        label="Marca"
        list="marcas-explorador"
        autoComplete="off"
        value={marca}
        onChange={(e) => setMarca(e.target.value)}
        error={error("marca")}
      />
      <TextField
        className="max-w-none"
        label="Precio"
        inputMode="numeric"
        placeholder="Sin precio"
        value={precio ? cop(precio) : ""}
        onChange={(e) => setPrecio(soloNumero(e.target.value))}
      />
      <TextField
        className="max-w-none"
        label="Garantía en meses"
        inputMode="numeric"
        value={garantia ? String(garantia) : ""}
        onChange={(e) => setGarantia(soloNumero(e.target.value))}
        error={error("garantia")}
      />
      <Toggle checked={activo} onChange={setActivo} label="A la venta y en la calculadora" />
      <div className="flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={props.onCerrar}>
          Cancelar
        </Button>
        <Button type="submit" className="flex-1" disabled={props.ocupado}>
          Guardar
        </Button>
      </div>
    </form>
  );
}
