"use client";

import { ElegirCategoria, OtrasCategorias } from "@/components/ElegirCategoria";
import { ancestros, rutaDe } from "@/lib/categorias";
import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Marco, Opcion } from "@/components/contratos/Marco";
import { ElegirAtributos, FilasVariantes, HayUnidades, useArmado } from "@/components/inventario/ArmarVariantes";
import { BuscarVariante, Cantidad, Fallo, LlevaIdentifica, soloNumero } from "@/components/inventario/piezas";
import { Button, TextField } from "@/components/ui";
import { categoriaEquipoDe } from "@/lib/contratos";
import { cop, nombreDe } from "@/lib/formato";
import { TIPOS, erroresProducto, limpiarProducto, nombreCompleto } from "@/lib/inventario";
import { INVENTARIO } from "@/lib/roles";
import { refrescar, useRequerirRol, useStore } from "@/lib/store";
import { pedir } from "@/lib/useContrato";
import { useVariantes, useVuelta } from "@/lib/useInventario";
import { useTiendas } from "@/lib/useTiendas";
import { SelectorTienda } from "@/components/Tiendas";
import { crearProductoInventario } from "@/server/inventario";
import type { Identifica, ProductoNuevo, TipoProducto } from "@/lib/types";

// Producto nuevo: qué es, en qué versiones viene y cuántos hay de cada una.

const OTRA = "__otra__";

export default function NuevoProductoPage() {
  const usuario = useRequerirRol(INVENTARIO);
  const { vuelta, terminar } = useVuelta();
  // Desde el explorador llega con la carpeta donde se agregó.
  const donde = useSearchParams();
  const [categoria, marca] = [donde.get("categoria") ?? "", donde.get("marca") ?? ""];
  const { listo } = useStore();
  return usuario && listo ? (
    <Formulario key={`${vuelta}-${categoria}-${marca}`} categoriaId={categoria} marcaId={marca} onCreado={terminar} />
  ) : null;
}

function Formulario({
  categoriaId,
  marcaId,
  onCreado,
}: {
  categoriaId: string;
  marcaId: string;
  onCreado: () => void;
}) {
  const router = useRouter();
  const { categorias, marcas } = useStore();
  const { actual: tienda, supervisa } = useTiendas();
  const { variantes, mapa } = useVariantes("inventario", tienda);
  const [tipo, setTipo] = useState<TipoProducto>("producto");
  const [nombre, setNombre] = useState("");
  // Celulares y tablets casi siempre llevan IMEI; se puede apagar.
  const conImei = (id: string) =>
    ["celular", "tablet"].includes(categoriaEquipoDe(ancestros(categorias, id).map((c) => c.nombre)));
  const [categoria, setCategoria] = useState(categorias.some((c) => c.id === categoriaId) ? categoriaId : "");
  const [tambienEn, setTambienEn] = useState<string[]>([]);
  const [otra, setOtra] = useState("");
  const [marca, setMarca] = useState(nombreDe(marcas, marcaId));
  const [precio, setPrecio] = useState(0);
  const [garantia, setGarantia] = useState(0);
  const [identifica, setIdentifica] = useState<Identifica>(conImei(categoriaId) ? "imei" : "");
  const [componentes, setComponentes] = useState<{ varianteId: string; cantidad: number }[]>([]);
  const [intentado, setIntentado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState("");

  const armado = useArmado(variantes ?? []);
  const datos: ProductoNuevo = {
    tipo,
    nombre,
    categoria: categoria === OTRA ? otra : rutaDe(categorias, categoria),
    tambienEn,
    marca,
    precio,
    garantia,
    identifica,
    variantes: armado.datos(armado.lista),
    componentes,
  };
  const errores = erroresProducto(limpiarProducto(datos));
  const error = (k: string) => (intentado ? errores[k] : undefined);

  async function crear() {
    setIntentado(true);
    if (armado.exceso) return setFallo(armado.exceso);
    if (Object.keys(errores).length) return setFallo("Revisa los campos marcados.");
    setOcupado(true);
    setFallo("");
    try {
      const { id } = await pedir(crearProductoInventario(datos, tienda));
      refrescar();
      onCreado();
      router.replace(`/inventario/${id}`);
    } catch (e) {
      setFallo((e as Error).message);
      setOcupado(false);
    }
  }

  return (
    <Marco
      volver="/inventario"
      titulo="Producto nuevo"
      pie={
        <>
          <Fallo texto={fallo} />
          <Button size="lg" pill disabled={ocupado} onClick={crear}>
            {ocupado ? "Guardando…" : "Guardar producto"}
          </Button>
        </>
      }
    >
      <section className="flex flex-col gap-2" role="radiogroup" aria-label="Tipo">
        {TIPOS.map((t) => (
          <Opcion
            key={t.value}
            on={tipo === t.value}
            titulo={t.label}
            texto={t.texto}
            onClick={() => setTipo(t.value)}
          />
        ))}
      </section>

      <section className="flex flex-col gap-3">
        <div className="es-caption-label">Datos</div>
        <TextField
          className="max-w-none"
          label="Nombre"
          placeholder={
            tipo === "producto" ? "Galaxy A55" : tipo === "combo" ? "Combo A55 con forro" : "Cambio de pantalla"
          }
          hint={tipo === "producto" ? "Sin color ni memoria: eso va en las variantes." : undefined}
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          error={error("nombre")}
        />
        <div className="callout">Categoría</div>
        <ElegirCategoria
          label="Categoría"
          categorias={categorias}
          despues={{ value: OTRA, label: "Otra" }}
          valor={categoria}
          onElegir={(v) => {
            setCategoria(v);
            if (conImei(v)) setIdentifica((x) => x || "imei");
          }}
        />
        {categoria === OTRA ? (
          <TextField
            className="max-w-none"
            label="Nombre de la categoría"
            value={otra}
            onChange={(e) => setOtra(e.target.value)}
          />
        ) : null}
        <Fallo texto={error("categoria") ?? ""} />
        {categoria ? <OtrasCategorias categorias={categorias} valor={tambienEn} onChange={setTambienEn} /> : null}
        <datalist id="marcas-inventario">
          {[...new Set(marcas.map((m) => m.nombre))].map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <TextField
          className="max-w-none"
          label="Marca"
          placeholder="Opcional"
          list="marcas-inventario"
          autoComplete="off"
          value={marca}
          onChange={(e) => setMarca(e.target.value)}
        />
        <TextField
          className="max-w-none"
          label="Precio de venta"
          placeholder="$ 0"
          inputMode="numeric"
          hint={
            tipo === "producto"
              ? "Con IVA incluido. Si aún no lo sabes, déjalo vacío: se pide al vender."
              : "Con IVA incluido."
          }
          value={precio ? cop(precio) : ""}
          onChange={(e) => setPrecio(soloNumero(e.target.value))}
          error={error("precio")}
        />
        <TextField
          className="max-w-none"
          label="Garantía en meses"
          placeholder="Opcional, por ejemplo 12"
          inputMode="numeric"
          value={garantia ? String(garantia) : ""}
          onChange={(e) => setGarantia(soloNumero(e.target.value, 3))}
          error={error("garantia")}
        />
      </section>

      {tipo === "combo" ? (
        <section className="flex flex-col gap-3">
          <div className="es-caption-label">Qué trae el combo</div>
          {componentes.map((c, i) => (
            <div key={c.varianteId} className="es-card flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="headline">
                  {mapa.has(c.varianteId) ? nombreCompleto(mapa.get(c.varianteId)!) : ""}
                </span>
                <Button
                  variant="plain"
                  size="sm"
                  className="text-danger-text"
                  onClick={() => setComponentes((p) => p.filter((_, j) => j !== i))}
                >
                  Quitar
                </Button>
              </div>
              <Cantidad
                label="Cantidad en cada combo"
                valor={c.cantidad}
                onChange={(n) => setComponentes((p) => p.map((x, j) => (j === i ? { ...x, cantidad: n } : x)))}
              />
            </div>
          ))}
          <BuscarVariante
            label="Agregar al combo"
            variantes={(variantes ?? []).filter(
              (v) => v.activa && v.tipo === "producto" && !componentes.some((c) => c.varianteId === v.id),
            )}
            mapa={mapa}
            onElegir={(v) => setComponentes((p) => [...p, { varianteId: v.id, cantidad: 1 }])}
            error={error("componentes")}
          />
        </section>
      ) : null}

      {tipo === "producto" ? (
        <>
          <section className="flex flex-col gap-3">
            <div className="es-caption-label">¿Viene en varias versiones?</div>
            <div className="callout text-ink-secondary">
              Toca las que tengas; se arma una variante por cada combinación. Si solo hay una, sigue sin elegir.
            </div>
            <ElegirAtributos armado={armado} />
          </section>

          <section className="flex flex-col gap-3">
            <div className="es-caption-label">¿Hay unidades hoy?</div>
            <HayUnidades armado={armado} />
            {supervisa ? null : <SelectorTienda label="Quedan en" />}
            <LlevaIdentifica valor={identifica} onChange={setIdentifica} />
            <FilasVariantes
              armado={armado}
              lista={armado.lista}
              identifica={identifica}
              precio={precio}
              error={error}
            />
          </section>
        </>
      ) : null}
    </Marco>
  );
}
