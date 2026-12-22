import type { ConfiguracionInstitucion } from '../api/configuracion';
import type { LineaToma, TomaListado } from '../api/toma';
import { ETIQUETA_CATEGORIA } from '../componentes/IconosCategoria';
import { formatearFecha, formatearFechaHora } from '../dominio/fechas';
import NumeracionPagina from './NumeracionPagina';

// Hoja de conteo de inventario fisico impresa (Paso 15, M10). Es el cuarto documento del MVP y el
// unico que se imprime para LLENARSE A MANO: los otros tres son constancias de algo ya grabado.
//
// Es una pieza PRESENTACIONAL pura: recibe la toma y sus lineas ya resueltas, la configuracion
// institucional y el logotipo en data URL, y no consulta nada por su cuenta. Esa separacion permite
// que la prueba de interfaz la renderice con datos ficticios y verifique lo que queda en el papel
// sin tocar la base.
//
// =========================================================================================
// EL FORMATO, Y DE DONDE SALE CADA EXIGENCIA
// =========================================================================================
// Tamano carta VERTICAL (docs/07). Una sola tinta negra, bordes de tabla del grosor mas delgado,
// filas de datos sin relleno y relleno solo en la fila de encabezado y en escala de grises. El
// inventario no se valoriza: no hay ninguna columna ni total monetario (regla innegociable 9). El
// documento no se almacena: se reconstruye desde los datos cada vez que se imprime (docs/07).
//
// LAS COLUMNAS QUE NO APLICAN A LA CATEGORIA IMPRIMEN N/A Y NO SE DEJAN EN BLANCO. Es la misma
// regla del acta de recepcion y existe para que el auditor distinga un campo NO APLICABLE de uno
// omitido por descuido. En esta hoja el caso concreto es el vencimiento del insumo, que por su
// categoria no lleva fecha: imprime N/A.
//
// =========================================================================================
// ES UNA HOJA DE CONTEO CIEGO: NO IMPRIME EL SALDO TEORICO
// =========================================================================================
// DECISION PROPUESTA POR CLAUDE, SUJETA A REVISION DEL PROPIETARIO (decision D7 de la orden de
// etapa, que la enuncia con esa marca). La hoja lleva una casilla EN BLANCO para la cantidad
// contada y no la cifra que el sistema cree tener.
//
// El motivo es de validez del conteo y no de diseno. Si el papel dice «1.800» al lado de la casilla,
// quien cuenta tiende a confirmar esa cifra: cuenta hasta llegar al numero esperado y se detiene, o
// la escribe sin contar cuando el estante «se ve parecido». El conteo deja entonces de ser una
// medicion independiente y se convierte en una ratificacion del sistema, con lo cual la toma pierde
// precisamente lo que la justifica: descubrir las diferencias que el sistema no sabe que tiene. Esto
// es lo que en auditoria de inventarios se llama conteo ciego, y es la practica recomendada
// justamente por eso.
//
// LA PANTALLA SI MUESTRA EL SALDO TEORICO, y no es una contradiccion: la maqueta aprobada lo dibuja
// en la columna «Saldo teórico» y ahi cumple otra funcion, que es permitir al lider revisar las
// diferencias ANTES de grabar. Lo que se separa son los dos momentos: se cuenta a ciegas en el piso
// y se revisa con las dos cifras a la vista en el escritorio.
//
// SI EL PROPIETARIO PREFIERE IMPRIMIRLO, el cambio es una columna mas en esta tabla y una linea en
// la prueba que hoy exige su ausencia.

interface Props {
  toma: TomaListado;
  lineas: LineaToma[];
  configuracion: ConfiguracionInstitucion | null;
  logoDataUrl: string | null;
  // Marca de tiempo del servidor con la que se sella la impresion. Nunca el reloj del equipo
  // (regla innegociable 4).
  horaServidor: string | null;
  // DIA DE CALENDARIO EN LA INSTITUCION en que se inicio la toma, resuelto por diaInstitucional.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. Lo pidio la auditoria del paso. Antes la hoja
  // recortaba los diez primeros caracteres de fecha_inicio, que es una marca con zona: si la base la
  // entrega en el calendario de Greenwich -que es lo que hace un proyecto recien creado-, una toma
  // iniciada a las siete de la noche en Colombia se imprimia con la fecha del DIA SIGUIENTE. Es el
  // mismo defecto del asunto P42, esta vez sobre papel, y en papel no se corrige recargando.
  fechaInicioDia: string | null;
}

const SIN_IDENTIDAD = 'Identidad institucional sin configurar';

function textoOGuion(valor: string | null | undefined): string {
  return valor && valor.trim() !== '' ? valor : '—';
}

function identificacionInstitucion(c: ConfiguracionInstitucion | null): string {
  if (!c) {
    return '—';
  }
  return `${c.tipo_identificacion} ${c.numero_identificacion}`;
}

export default function HojaConteoImpresa({
  toma,
  lineas,
  configuracion,
  logoDataUrl,
  horaServidor,
  fechaInicioDia,
}: Props) {
  return (
    <div className="para-imprimir doc-conteo">
      {/* CADA HOJA LLEVA EL IDENTIFICADOR DE LA TOMA junto a «Pagina X de Y» (decision del
          propietario, 2026-11-21). Es el documento donde esta condicion mas pesa: la hoja de conteo
          se lleva al estante, vuelve con cifras a lapiz y puede ocupar muchas hojas, de modo que una
          hoja suelta tiene que poder emparejarse con la toma que la produjo. NO ES UN CONSECUTIVO y
          no puede serlo: el de la serie TI- nace cuando la toma se graba, y esta hoja se imprime
          antes; se usa el mismo numero interno que ya va en el encabezado, por la razon escrita
          abajo. El porque del mecanismo esta en NumeracionPagina.tsx. */}
      <NumeracionPagina pagina="conteo" identificador={`Toma n.º ${toma.id}`} />
      {/* Encabezado institucional. Logo y datos salen de la configuracion; jamas cableados. */}
      <header className="doc-cab">
        <div className="doc-cab-inst">
          {logoDataUrl ? <img className="doc-logo" src={logoDataUrl} alt="" /> : null}
          {configuracion ? (
            <div>
              <div className="doc-razon">{configuracion.razon_social}</div>
              <div className="doc-dato">{identificacionInstitucion(configuracion)}</div>
            </div>
          ) : (
            <div className="doc-razon">{SIN_IDENTIDAD}</div>
          )}
        </div>
        <div className="doc-cab-doc">
          <div className="doc-titulo">HOJA DE CONTEO DE INVENTARIO FÍSICO</div>
          <div className="doc-dato">
            Almacén: {toma.almacen_codigo} {toma.almacen_nombre ?? ''}
          </div>
          <div className="doc-dato">
            Fecha de inicio: {formatearFecha(fechaInicioDia)}
          </div>
          <div className="doc-dato">Toma: {textoOGuion(toma.nombre)}</div>
          {/* IDENTIFICADOR DE LA TOMA. Agregado en el Paso 16; decision de Claude sujeta a revision
              del propietario. La hoja NO PUEDE LLEVAR CONSECUTIVO: el consecutivo de la serie TI-
              nace cuando la toma se GRABA, y esta hoja se imprime antes, con la toma abierta, para
              llevarla al estante. Hasta aqui la hoja se identificaba solo por su nombre, que lo
              escribe un operario y puede repetirse o quedar vacio. El numero interno de la toma es
              el unico identificador que existe en ese momento, y una hoja que vuelve del piso con
              cifras escritas a lapiz tiene que poder emparejarse sin dudas con la toma que la
              produjo. Cuando la toma ya este grabada, el documento TI- es el que manda; esta hoja
              es anterior a el por definicion. */}
          <div className="doc-dato">Toma n.º {toma.id}</div>
        </div>
      </header>

      {/* La hoja se llena a mano en el piso, y por eso lo dice ella misma: quien la recibe tiene que
          saber que la casilla en blanco es para escribir y que el saldo del sistema no esta aqui a
          proposito. Sin esta linea, un operario podria pensar que la hoja salio incompleta. */}
      <p className="doc-nota">
        Anote la cantidad contada de cada lote en la casilla en blanco, en la unidad de
        medida que indica la columna. El saldo del sistema no se imprime a propósito: el
        conteo debe ser una medición independiente. Entregue la hoja firmada para que las
        cantidades se registren en el sistema; la toma la graba el líder de almacén.
      </p>

      <table className="doc-tabla doc-detalle">
        {/* LOS ANCHOS VIVEN EN UN COLGROUP Y NO EN CADA TH, porque con table-layout: fixed el ancho
            es de la COLUMNA y no del encabezado, y ponerlo en el th invita a cambiarlo mirando el
            rotulo en lugar del dato mas largo de la columna, que es justo el error que se corrigio
            aqui.
            REDISTRIBUIDOS EL 2026-11-20, tomando 44px de «Producto», que tenia holgura. En el papel
            la columna «Categoría» partia «Medicamento» como «Medicament» y «o», y «Vence» partia las
            fechas como «30/06/20» y «28». «Medicamento» es UNA palabra y «30/06/2028» no tiene donde
            partirse por una frontera de palabra, de modo que ensanchar no basta por si solo: las dos
            columnas llevan ademas, en la hoja de impresion, overflow-wrap normal -que prohibe partir
            a mitad de palabra- y la de la fecha white-space nowrap. El ancho y la regla van juntos a
            proposito: la regla sola desbordaria la celda e imprimiria encima del vecino, que es la
            restriccion 4 de documentos impresos. */}
        <colgroup>
          <col style={{ width: '22px' }} />
          <col />
          <col style={{ width: '92px' }} />
          <col style={{ width: '62px' }} />
          <col style={{ width: '78px' }} />
          <col style={{ width: '52px' }} />
          <col style={{ width: '70px' }} />
          <col style={{ width: '96px' }} />
        </colgroup>
        <thead>
          <tr>
            <th className="c">#</th>
            <th>Producto</th>
            <th>Categoría</th>
            <th>Lote</th>
            <th>Vence</th>
            <th>Unidad</th>
            <th>Cantidad contada</th>
            <th>Observaciones</th>
          </tr>
        </thead>
        <tbody>
          {lineas.map((l, i) => (
            <tr key={l.id}>
              <td className="c">{i + 1}</td>
              <td>
                <span className="doc-cod">{l.producto_codigo}</span>{' '}
                {l.producto_descripcion}
              </td>
              <td className="doc-cat">
                {ETIQUETA_CATEGORIA[l.categoria as never] ?? l.categoria}
              </td>
              <td>{l.lote ?? 'N/A'}</td>
              {/* N/A y no una raya: el insumo no lleva fecha de vencimiento por su categoria. */}
              <td className="doc-fecha">
                {l.fecha_vencimiento ? formatearFecha(l.fecha_vencimiento) : 'N/A'}
              </td>
              <td>{textoOGuion(l.unidad_base)}</td>
              {/* LA CASILLA DEL CONTEO VA EN BLANCO. Ver la nota del encabezado del archivo. */}
              <td className="doc-casilla" />
              <td className="doc-casilla" />
            </tr>
          ))}
        </tbody>
      </table>

      <p className="doc-nota">Referencias por contar: {toma.lineas_total}.</p>

      {/* EL CIERRE DE LA HOJA VIAJA JUNTO Y NO SE PARTE (decision del propietario, 2026-11-21).
          Esta hoja no tiene recuadro de observaciones -el conteo es ciego y no se observa nada al
          imprimirla-, de modo que lo que viaja junto son las firmas y el registro del sistema: la
          constancia de cuando se genero la hoja es lo que acompana a la rubrica de quien conto. */}
      <div className="doc-conjunto-cierre">
        {/* Dos bloques de firma fisica: quien cuenta y quien verifica. La firma es fisica sobre el
          impreso; no hay firma electronica (CLAUDE.md numeral 7, decision deliberada del MVP). */}
        <section className="doc-firmas">
          <div className="doc-fz">
            <div className="doc-fz-t">Contado por</div>
            <div className="doc-fz-ln" />
            <div className="doc-fz-cg">Nombre, cargo y fecha</div>
          </div>
          <div className="doc-fz">
            <div className="doc-fz-t">Verificado por</div>
            <div className="doc-fz-ln" />
            <div className="doc-fz-cg">Nombre, cargo y fecha</div>
          </div>
        </section>

        <div className="doc-registro">
          Hoja generada el {formatearFechaHora(horaServidor)} (hora del servidor). Se
          imprime, se diligencia a mano, se firma y se archiva en la institución.
        </div>
      </div>

      <footer className="doc-pie">
        <span>{configuracion ? configuracion.razon_social : SIN_IDENTIDAD}</span>
        <span>Documento de uso interno · MEDIRIX Soft</span>
      </footer>
    </div>
  );
}
