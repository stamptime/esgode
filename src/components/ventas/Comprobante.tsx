/* eslint-disable @next/next/no-img-element */
import { cop, fecha, hora } from "@/lib/formato";
import { textoSeriales } from "@/lib/inventario";
import {
  DIRECCION,
  EMISORES,
  documentoCliente,
  nombreDescuento,
  nombreMedio,
  numeroVenta,
  textoGarantia,
  totalesVenta,
  valorLinea,
} from "@/lib/ventas";
import { useStore } from "@/lib/store";
import type { Venta } from "@/lib/types";

/** Comprobante de venta en hoja carta, con los estilos del documento de los contratos. */
export function Comprobante({ venta: v }: { venta: Venta }) {
  const { tiendas } = useStore();
  const tienda = tiendas.length > 1 ? tiendas.find((t) => t.id === v.tiendaId) : undefined;
  const e = EMISORES[v.emisor];
  const t = totalesVenta(v.lineas, v.descuento, v.iva);
  const c = v.cliente;
  const datos = [documentoCliente(c), c.cel, c.correo, c.dir].filter(Boolean).join(" · ");
  return (
    <article className="doc-hoja doc-hoja--venta" aria-label={`Comprobante de venta ${numeroVenta(v)}`}>
      {v.anulada ? <div className="doc-marca">ANULADA</div> : null}
      <header className="doc-venta__cabecera">
        <div>
          <img src="/logos/esgode-lockup-ink.png" alt="esgode, tiendas de tecnología" />
          <div className="doc-venta__emisor">
            <b>{e.razon}</b>
            <br />
            {e.documento}
            <br />
            {DIRECCION}
            {e.contacto ? (
              <>
                <br />
                {e.contacto}
              </>
            ) : null}
          </div>
        </div>
        <div className="doc-venta__numero">
          <b>Comprobante de venta</b>
          <span>{numeroVenta(v)}</span>
          <span>
            {fecha(v.creadoEn)}, {hora(v.creadoEn)}
          </span>
        </div>
      </header>

      <section className="doc-venta__cliente">
        <div>
          <b>Cliente:</b> {c.nombre}
        </div>
        {datos ? <div>{datos}</div> : null}
      </section>

      <table className="doc-venta__tabla">
        <thead>
          <tr>
            <th>Producto</th>
            <th className="num">Cant.</th>
            <th className="num">Valor unitario</th>
            <th className="num">Valor total</th>
          </tr>
        </thead>
        <tbody>
          {v.lineas.map((l, i) => (
            <tr key={i}>
              <td>
                {l.descripcion}
                {l.detalle ? <small>{l.detalle}</small> : null}
                {l.imeis?.length ? <small>{textoSeriales(l.imeis)}</small> : null}
                {l.garantia ? <small>{textoGarantia(l, v.creadoEn)}</small> : null}
              </td>
              <td className="num">{l.cantidad}</td>
              <td className="num">{cop(l.precio)}</td>
              <td className="num">{cop(valorLinea(l))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="doc-venta__totales">
        {v.descuento ? (
          <>
            <span>Subtotal</span>
            <span className="num">{cop(t.subtotal)}</span>
            <span>{nombreDescuento(t)}</span>
            <span className="num">-{cop(v.descuento)}</span>
          </>
        ) : null}
        {v.sinIva ? null : (
          <>
            <span>Base sin IVA</span>
            <span className="num">{cop(t.base)}</span>
            <span>IVA {String(v.iva).replace(".", ",")} % incluido</span>
            <span className="num">{cop(t.iva)}</span>
          </>
        )}
        <b>Total</b>
        <b className="num">{cop(v.total)}</b>
      </div>

      <div className="doc-venta__notas">
        <div>
          <b>Forma de pago:</b> {nombreMedio(v.medio)}
          {v.anulada ? null : v.pago === "pagada" ? " · Pagada" : " · Pendiente de pago"}
        </div>
        {tienda ? (
          <div>
            <b>Tienda:</b> {[tienda.nombre, tienda.direccion, tienda.telefono].filter(Boolean).join(" · ")}
          </div>
        ) : null}
        <div>
          <b>Atendido por:</b> {v.creadoPor}
        </div>
        {v.notas ? (
          <div>
            <b>Observaciones:</b> {v.notas}
          </div>
        ) : null}
        {v.electronica !== "no" ? (
          <div>
            <b>Factura electrónica:</b>{" "}
            {v.electronica === "emitida" ? `emitida con el número ${v.facturaNumero}` : "solicitada por el cliente"}
          </div>
        ) : null}
        {v.anulada ? (
          <div>
            <b>Anulada:</b> {v.motivoAnulacion}
          </div>
        ) : null}
      </div>

      <footer className="doc-venta__pie">
        Este comprobante es un soporte interno de la compra y no reemplaza la factura electrónica de venta. Consérvalo
        para garantías y cambios.
      </footer>
    </article>
  );
}
