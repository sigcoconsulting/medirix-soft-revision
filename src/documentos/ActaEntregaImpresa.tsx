import type { ActaEntregaDetalle, ReglaAplicada } from '../api/salida';
import type { ConfiguracionInstitucion } from '../api/configuracion';
import { formatearFecha, formatearFechaHora } from '../dominio/fechas';
import { cantidadEnUnidad } from '../dominio/solicitudes';

// Acta de entrega de medicamentos, dispositivos medicos e insumos impresa (Paso 12, M07). Reemplaza
// el formato MDM-FO-15 que hoy la institucion diligencia en Excel. Es una pieza PRESENTACIONAL pura:
// recibe el acta ya resuelta, la configuracion institucional y el logotipo en data URL, y no consulta
// nada por su cuenta. Esa separacion permite que la prueba de interfaz la renderice con datos
// ficticios y verifique lo que queda en el papel sin tocar la base.
//
// El formato es el obligatorio de docs/07_documentos_impresos.md: media carta horizontal (8.5 x 5.5
// pulgadas, 215.9 x 139.7 mm exactos; nunca 216 x 140, ver la restriccion 6 de documentos
// impresos en CLAUDE.md), una sola tinta negra, encabezado institucional tomado de la configuracion y nunca
// cableado, bloque de metadatos (area solicitante, persona que solicita, almacen de origen,
// responsable de la entrega), tabla de detalle con nueve columnas (numero, descripcion, lote,
// vencimiento, unidad de medida, cant. solicitada, cant. entregada, saldo pendiente, regla
// aplicada), recuadro
// de observaciones cuando la solicitud queda parcial, y dos bloques de firma fisica (recibido por,
// entregado por). El inventario no se valoriza: no hay ninguna columna ni total monetario (regla
// innegociable 9). El documento no se almacena: se reconstruye a partir de los datos cada vez que se
// imprime (docs/07).
//
// LA FIRMA ES FISICA. No hay firma electronica ni bandeja de firmas: el acta se imprime, se rubrica
// de puno y letra y se archiva (CLAUDE.md numeral 7, decision deliberada que revirtio la firma con
// token). Por eso cada recuadro de firma lleva su linea en blanco para la rubrica manuscrita.

interface Props {
  acta: ActaEntregaDetalle;
  configuracion: ConfiguracionInstitucion | null;
  logoDataUrl: string | null;
}

const SIN_IDENTIDAD = 'Identidad institucional sin configurar';

function textoOGuion(valor: string | null | undefined): string {
  return valor && valor.trim() !== '' ? valor : '—';
}

const ETIQUETAS_REGLA: Record<ReglaAplicada, string> = {
  fefo: 'Vencimiento más próximo',
  siguiente_por_saldo: 'Siguiente lote por saldo',
  excepcion: 'Excepción justificada',
};

function textoRegla(regla: ReglaAplicada | null): string {
  return regla ? (ETIQUETAS_REGLA[regla] ?? '—') : '—';
}

function identificacionInstitucion(c: ConfiguracionInstitucion | null): string {
  if (!c) {
    return '—';
  }
  return `${c.tipo_identificacion} ${c.numero_identificacion}`;
}

export function fraseObservacionParcial(acta: ActaEntregaDetalle): string | null {
  const parciales = acta.lineas.filter((l) => l.saldo_pendiente > 0);
  if (parciales.length === 0) {
    return null;
  }
  // LA CANTIDAD Y LA UNIDAD VAN COMO DATO, NO CONCATENADAS EN LA FRASE.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-18. Paso 14 (M09). Hallazgo de la auditoria de barreras de ese
  // paso, sobre un texto que viene del Paso 12. Aqui se escribia
  // `${cantidad} ${unidad.toLowerCase()}(s)`, que imprime en el PAPEL "5 mL(s)" y "1 tableta(s)":
  // un plural improvisado con un parentesis, que ademas queda mal cuando la cantidad es uno. No se
  // puede arreglar pluralizando, porque las unidades de este dominio no se pluralizan igual y una
  // tabla de plurales seria una lista cableada de unidades, que el numeral 8 prohibe: las unidades
  // las crea la institucion. Se usa el mismo ayudante que el resto del sistema, que presenta las dos
  // cifras como dato y es cierto para cualquier unidad, presente o futura.
  const detalle = parciales
    .map(
      (l) =>
        `la línea ${l.numero_linea} presenta saldo pendiente de ${cantidadEnUnidad(
          l.saldo_pendiente,
          l.unidad_nombre.toLowerCase(),
        )}`,
    )
    .join(', ');
  return `La solicitud queda en estado parcial por existencia insuficiente. ${detalle.charAt(0).toUpperCase()}${detalle.slice(1)}. El saldo pendiente se mantiene abierto hasta completarse o cerrarse con justificación.`;
}

export default function ActaEntregaImpresa({ acta, configuracion, logoDataUrl }: Props) {
  const observacion = fraseObservacionParcial(acta);

  return (
    <div className="para-imprimir doc-entrega">
      <header className="doc-cab">
        {logoDataUrl ? <img className="doc-logo" src={logoDataUrl} alt="" /> : null}
        <div className="doc-cab-ti">
          <div className="doc-titulo">
            ACTA DE ENTREGA DE MEDICAMENTOS, DISPOSITIVOS MÉDICOS E INSUMOS
          </div>
          <div className="doc-razon">
            {configuracion ? configuracion.razon_social : SIN_IDENTIDAD}
          </div>
          {configuracion ? (
            <div className="doc-dato">
              {identificacionInstitucion(configuracion)}
              {configuracion.ciudad ? ` · ${configuracion.ciudad}` : ''}
            </div>
          ) : null}
        </div>
        <div className="doc-cab-rt">
          <b>{acta.consecutivo}</b>
          <div>Fecha del documento: {formatearFecha(acta.fecha_documento)}</div>
          <div>Fecha de registro: {formatearFechaHora(acta.fecha_registro)}</div>
        </div>
      </header>

      <table className="doc-meta">
        <tbody>
          <tr>
            <td className="l">Área solicitante</td>
            <td>{textoOGuion(acta.area_nombre)}</td>
            <td className="l">Solicitado por</td>
            <td>{textoOGuion(acta.persona_solicita)}</td>
          </tr>
          <tr>
            <td className="l">Almacén de origen</td>
            <td>
              {acta.almacen_origen}
              {acta.almacen_nombre ? ` ${acta.almacen_nombre}` : ''}
            </td>
            <td className="l">Entregado por</td>
            <td>{textoOGuion(acta.responsable_nombre)}</td>
          </tr>
        </tbody>
      </table>

      <table className="doc-detalle">
        <colgroup>
          <col style={{ width: '3%' }} />
          <col style={{ width: '24%' }} />
          <col style={{ width: '10%' }} />
          <col style={{ width: '10%' }} />
          <col style={{ width: '10%' }} />
          <col style={{ width: '8%' }} />
          <col style={{ width: '8%' }} />
          <col style={{ width: '8%' }} />
          <col style={{ width: '19%' }} />
        </colgroup>
        <thead>
          <tr>
            <th className="c">#</th>
            <th>Descripción del producto</th>
            <th>Lote</th>
            <th>Vencimiento</th>
            <th>Unidad de medida</th>
            <th className="n">Cant. solicitada</th>
            <th className="n">Cant. entregada</th>
            <th className="n">Saldo pendiente</th>
            <th>Regla aplicada</th>
          </tr>
        </thead>
        <tbody>
          {acta.lineas.map((l) => (
            <tr key={l.numero_linea}>
              <td className="c">{l.numero_linea}</td>
              <td>{l.descripcion}</td>
              <td>{textoOGuion(l.lote)}</td>
              {/* La fecha no se parte: con `doc-fecha` la hoja de impresion le prohibe partir
                  renglon. Una fecha repartida en dos, como «30/06/20» y «28», es un dato ilegible y
                  no un renglon de mas (restriccion 7 de documentos impresos). */}
              <td className="doc-fecha">
                {l.fecha_vencimiento ? formatearFecha(l.fecha_vencimiento) : 'No aplica'}
              </td>
              <td>{l.unidad_nombre}</td>
              <td className="n">{l.cantidad_solicitada}</td>
              <td className="n">{l.cantidad_entregada}</td>
              <td className="n">{l.saldo_pendiente}</td>
              <td>{textoRegla(l.regla_aplicada)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* OBSERVACION Y FIRMAS VIAJAN JUNTAS Y NO SE PARTEN. Se extiende aqui la condicion que el
          propietario puso el 2026-11-21 para los documentos de varias hojas. Este acta es una sola
          media carta por la decision del Paso 12 -y por eso no se numera-, de modo que hoy no hay
          defecto visible; la agrupacion se pone porque el defecto es LATENTE: una entrega de muchas
          lineas desbordaria la media carta y entonces la firma de quien recibe podria quedar
          separada de la observacion que explica por que la entrega fue parcial, que es precisamente
          lo que esa persona esta avalando. Es el mismo criterio con que se extendio el cierre de
          P26 a los documentos donde el defecto aun no se veia. */}
      <div className="doc-conjunto-cierre">
        {observacion ? (
          <div className="doc-obs">
            <b>Observación.</b> {observacion}
          </div>
        ) : null}

        <div className="doc-firmas">
          <div className="doc-fz">
            <div className="doc-fz-t">Recibido por</div>
            <div className="doc-fz-ln">&nbsp;</div>
            <div className="doc-fz-cg">Nombre, cargo y documento de identidad</div>
          </div>
          <div className="doc-fz">
            <div className="doc-fz-t">Entregado por</div>
            <div className="doc-fz-ln">{textoOGuion(acta.responsable_nombre)}</div>
            <div className="doc-fz-cg">{acta.responsable_cargo ?? ''}</div>
          </div>
        </div>

        {/* El registro del sistema entra en el conjunto por la misma razon que en el acta de
            recepcion, donde la medicion mostro una hoja huerfana con esta sola linea. */}
        <div className="doc-nota doc-registro">
          <b>Registro del sistema.</b> Acta grabada el{' '}
          {formatearFechaHora(acta.fecha_registro)} por{' '}
          {textoOGuion(acta.responsable_nombre)}. El documento se imprime, se firma de
          puño y letra por los responsables indicados y se archiva en la institución.
        </div>
      </div>

      <div className="doc-pie">
        <span>
          {configuracion ? configuracion.razon_social : SIN_IDENTIDAD} · Documento de uso
          interno · Generado por MEDIRIX Soft
        </span>
      </div>
    </div>
  );
}
