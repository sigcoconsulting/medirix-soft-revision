import type { EstadoOrden, OrdenDetalle } from '../api/ordenes';
import type { ConfiguracionInstitucion } from '../api/configuracion';
import { ETIQUETA_CATEGORIA } from '../componentes/IconosCategoria';
import { formatearFecha } from '../dominio/fechas';
import NumeracionPagina from './NumeracionPagina';

// Documento impreso de la orden de pedido (Paso 9, M04). Es una pieza PRESENTACIONAL pura: recibe
// la orden ya resuelta, la configuracion institucional y, si existe, el logotipo en data URL, y no
// consulta nada por su cuenta. Esa separacion permite que la prueba de interfaz lo renderice con
// datos ficticios y verifique que el papel lleva los datos del proveedor, sin tocar la base.
//
// El formato es el obligatorio de docs/07_documentos_impresos.md: tamano carta vertical, una sola
// tinta negra, encabezado institucional tomado de la configuracion (nunca cableado), proveedor con
// los datos de contacto del maestro a los que se dirige el envio externo, tabla de lineas con la
// cantidad solicitada y espacio de firma de quien autoriza. El inventario no se valoriza: no hay
// ninguna columna ni total monetario (regla innegociable 9). El documento no se almacena: se
// reconstruye a partir de los datos cada vez que se imprime (docs/07). Las columnas que una
// categoria no admite -por ejemplo la presentacion comercial de un producto que no la tiene- se
// rotulan N/A, no se dejan en blanco, para que el proveedor no las confunda con un olvido.

interface Props {
  orden: OrdenDetalle;
  configuracion: ConfiguracionInstitucion | null;
  logoDataUrl: string | null;
}

// Texto que aparece en el encabezado y en el pie cuando aun no se ha cargado la identidad
// institucional. Se enuncia de forma explicita en lugar de dejar rayas, que un auditor podria
// confundir con un error de impresion (feedback del propietario, 2026-10-28). El unico camino
// correcto es cargar la identidad en Configuracion -> Identidad institucional.
const SIN_IDENTIDAD = 'Identidad institucional sin configurar';

// Rotulo en espanol del estado operativo de la orden. El estado lo deriva la vista vw_orden_pedido
// (regla innegociable 7); aqui solo se traduce para el papel.
const ETIQUETA_ESTADO: Record<EstadoOrden, string> = {
  abierta: 'Abierta',
  parcial: 'Parcial',
  cerrada: 'Cerrada',
  anulada: 'Anulada',
};

// Arma la identificacion tributaria del proveedor (tipo, numero y digito de verificacion) en una
// sola linea legible. Un digito de verificacion ausente no inventa guion.
function identificacionProveedor(orden: OrdenDetalle): string {
  const p = orden.proveedor;
  if (!p) {
    return '—';
  }
  const dv = p.digito_verificacion ? `-${p.digito_verificacion}` : '';
  return `${p.tipo_identificacion} ${p.numero_identificacion}${dv}`;
}

// Identificacion de la institucion desde la configuracion, con el mismo criterio. Si aun no hay
// configuracion guardada, se muestra un guion antes que un dato inventado.
function identificacionInstitucion(c: ConfiguracionInstitucion | null): string {
  if (!c) {
    return '—';
  }
  return `${c.tipo_identificacion} ${c.numero_identificacion}`;
}

function textoOGuion(valor: string | null): string {
  return valor && valor.trim() !== '' ? valor : '—';
}

export default function OrdenPedidoImpresa({ orden, configuracion, logoDataUrl }: Props) {
  const totalUnidades = orden.lineas.reduce((suma, l) => suma + l.cantidad_solicitada, 0);

  return (
    <div className="para-imprimir doc-orden">
      {/* Cada hoja lleva el consecutivo de la orden junto a «Pagina X de Y» (decision del
          propietario, 2026-11-21). Una orden de muchas lineas ocupa varias hojas y el proveedor
          recibe el juego completo; una hoja suelta sin consecutivo no se puede atribuir a su
          pedido. El porque del mecanismo esta en NumeracionPagina.tsx. */}
      <NumeracionPagina pagina="orden" identificador={orden.consecutivo} />
      {/* Encabezado institucional. Logo y datos salen de la configuracion; jamas cableados. */}
      <header className="doc-cab">
        <div className="doc-cab-inst">
          {logoDataUrl ? <img className="doc-logo" src={logoDataUrl} alt="" /> : null}
          {configuracion ? (
            <div>
              <div className="doc-razon">{configuracion.razon_social}</div>
              <div className="doc-dato">{identificacionInstitucion(configuracion)}</div>
              <div className="doc-dato">
                {textoOGuion(configuracion.direccion ?? null)}
                {configuracion.ciudad ? ` · ${configuracion.ciudad}` : ''}
              </div>
              <div className="doc-dato">
                Tel. {textoOGuion(configuracion.telefono ?? null)}
                {configuracion.correo ? ` · ${configuracion.correo}` : ''}
              </div>
            </div>
          ) : (
            <div>
              <div className="doc-razon">{SIN_IDENTIDAD}</div>
            </div>
          )}
        </div>
        <div className="doc-cab-doc">
          <div className="doc-titulo">ORDEN DE PEDIDO</div>
          <div className="doc-consec">{orden.consecutivo}</div>
          <div className="doc-dato">Fecha: {formatearFecha(orden.fecha_documento)}</div>
          <div className="doc-dato">Estado: {ETIQUETA_ESTADO[orden.estado_derivado]}</div>
        </div>
      </header>

      {/* Proveedor al que se dirige el pedido, con sus datos de contacto del maestro. */}
      <section className="doc-prov">
        <div className="doc-seccion-tit">Proveedor</div>
        <div className="doc-prov-rejilla">
          <div>
            <span className="doc-etq">Razón social</span>
            <span className="doc-val">
              {orden.proveedor ? orden.proveedor.razon_social : '—'}
            </span>
          </div>
          <div>
            <span className="doc-etq">Identificación</span>
            <span className="doc-val">{identificacionProveedor(orden)}</span>
          </div>
          <div>
            <span className="doc-etq">Dirección</span>
            <span className="doc-val">
              {textoOGuion(orden.proveedor?.direccion ?? null)}
            </span>
          </div>
          <div>
            <span className="doc-etq">Ciudad</span>
            <span className="doc-val">
              {textoOGuion(orden.proveedor?.ciudad ?? null)}
            </span>
          </div>
          <div>
            <span className="doc-etq">Teléfono</span>
            <span className="doc-val">
              {textoOGuion(orden.proveedor?.telefono ?? null)}
            </span>
          </div>
          <div>
            <span className="doc-etq">Correo</span>
            <span className="doc-val">
              {textoOGuion(orden.proveedor?.correo ?? null)}
            </span>
          </div>
        </div>
      </section>

      {/* Lineas del pedido. Solo cantidad solicitada: ningun dato de valor (regla 9). */}
      <table className="doc-tabla">
        <thead>
          <tr>
            <th style={{ width: '28px', textAlign: 'center' }}>#</th>
            <th style={{ width: '110px' }}>Código</th>
            <th>Descripción</th>
            <th style={{ width: '120px' }}>Categoría</th>
            <th style={{ width: '130px' }}>Presentación</th>
            <th style={{ width: '90px', textAlign: 'right' }}>Cantidad solicitada</th>
          </tr>
        </thead>
        <tbody>
          {orden.lineas.map((l) => (
            <tr key={l.numero_linea}>
              <td style={{ textAlign: 'center' }}>{l.numero_linea}</td>
              <td>{l.producto_codigo}</td>
              <td>{l.descripcion}</td>
              <td>{ETIQUETA_CATEGORIA[l.categoria]}</td>
              <td>{l.presentacion ? l.presentacion : 'N/A'}</td>
              <td style={{ textAlign: 'right' }}>{l.cantidad_solicitada}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={5} style={{ textAlign: 'right', fontWeight: 700 }}>
              Total de unidades solicitadas
            </td>
            <td style={{ textAlign: 'right', fontWeight: 700 }}>{totalUnidades}</td>
          </tr>
        </tfoot>
      </table>

      {/* Cierre manual. Cuando la orden se cerro a mano con saldo pendiente (regla R14), el documento
          debe dejar constancia impresa del hecho: el saldo que quedaba, la justificacion escrita
          completa y quien la cerro. Sin esto, el soporte documental que revisa el auditor queda
          incompleto (feedback del propietario, 2026-10-28). Si la orden no se cerro a mano, esta
          seccion no se imprime. */}
      {/* EL CIERRE Y LA FIRMA VIAJAN JUNTOS Y NO SE PARTEN (decision del propietario, 2026-11-21,
          aplicada tambien aqui). En la orden, el equivalente del recuadro de observaciones del acta
          es la constancia del cierre manual: lo que quien autoriza esta avalando con su rubrica. Una
          hoja con la firma sola, separada de la justificacion del cierre, deja el soporte
          documental incompleto, que es justo el defecto que el propietario senalo en el Paso 9. */}
      <div className="doc-conjunto-cierre">
        {orden.cierre_manual ? (
          <section className="doc-cierre">
            <div className="doc-seccion-tit">Cierre manual de la orden</div>
            <div className="doc-dato">
              Orden cerrada con {orden.total_pendiente} unidad(es) pendiente(s) de
              recibir.
            </div>
            <div style={{ marginTop: '6px' }}>
              <span className="doc-etq">Justificación del cierre</span>
              <span className="doc-val" style={{ fontWeight: 400 }}>
                {textoOGuion(orden.justificacion_cierre)}
              </span>
            </div>
            <div style={{ marginTop: '4px' }}>
              <span className="doc-etq">Cerrada por</span>
              <span className="doc-val">{textoOGuion(orden.cerrada_por_nombre)}</span>
            </div>
          </section>
        ) : null}

        {/* Firma de quien autoriza el pedido (docs/07). La firma es fisica sobre el impreso. */}
        <section className="doc-firma">
          <div className="doc-firma-linea" />
          <div className="doc-dato">{textoOGuion(orden.responsable_nombre)}</div>
          <div className="doc-etq">Autoriza el pedido</div>
        </section>
      </div>

      {/* Pie: razon social, naturaleza del documento y marca del sistema. Preparado para la
          codificacion documental MDM-FO (docs/07); hoy sin numero asignado. */}
      <footer className="doc-pie">
        <span>{configuracion ? configuracion.razon_social : SIN_IDENTIDAD}</span>
        <span>Documento de uso interno · MEDIRIX Soft</span>
      </footer>
    </div>
  );
}
