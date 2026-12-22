import type { Categoria } from '../dominio/aplicabilidad';
import type {
  RecepcionDetalle,
  LineaRecepcionDetalle,
  FirmanteActa,
} from '../api/recepcion';
import type { ConfiguracionInstitucion } from '../api/configuracion';
import { formatearFecha, formatearFechaHora } from '../dominio/fechas';
import NumeracionPagina from './NumeracionPagina';

// Acta de recepcion tecnica y administrativa impresa (Paso 10, M05). Reemplaza el formato que hoy
// la institucion diligencia en Excel (referencia/). Es una pieza PRESENTACIONAL pura: recibe el
// acta ya resuelta, la configuracion institucional y el logotipo en data URL, y no consulta nada
// por su cuenta. Esa separacion permite que la prueba de interfaz la renderice con datos ficticios
// y verifique lo que queda en el papel sin tocar la base.
//
// El formato es el obligatorio de docs/07_documentos_impresos.md: tamano CARTA HORIZONTAL -de ahi
// la pagina con nombre `acta` de impresion.css-, una sola tinta negra, encabezado institucional
// tomado de la configuracion y nunca cableado, bloque de metadatos, tabla de detalle con una linea
// por lote, convencion de abreviaturas, recuadro de observaciones, bloques de firma fisica y linea
// final de registro del sistema. El inventario no se valoriza: no hay ninguna columna ni total
// monetario (regla innegociable 9). El documento no se almacena: se reconstruye a partir de los
// datos cada vez que se imprime (docs/07).
//
// LA FIRMA ES FISICA. No hay firma electronica ni bandeja de firmas: el acta se imprime, se rubrica
// de puno y letra y se archiva (CLAUDE.md numeral 7, decision deliberada que revirtio la firma con
// token). Por eso cada recuadro de firma lleva su linea en blanco para la rubrica manuscrita.
//
// ---------------------------------------------------------------------------------------------
// DECISION DEL PROPIETARIO, Paso 16 (D2). CIERRA EL ASUNTO P25.
// El acta imprime LAS DIECINUEVE COLUMNAS de docs/07, TEMPERATURA y HORA incluidas. Hasta el Paso
// 15 salia con diecisiete: esas dos se omitian porque son registro de cadena de frio, que sigue
// diferida del alcance, y ningun campo del sistema las captura.
// La decision no es capturarlas, es IMPRIMIRLAS PARA DILIGENCIAR A MANO, distinguiendo dos casos:
//   - producto de ambiente controlado: imprimen N/A, porque para ese producto la lectura de
//     temperatura y la hora de recepcion no aplican, y N/A es justamente la convencion que
//     distingue un campo no aplicable de uno olvidado.
//   - producto refrigerado o congelado: imprimen una CASILLA EN BLANCO, para que quien recibe
//     anote de su puno la lectura del termometro y la hora de la recepcion.
// El sistema no captura ni almacena esos datos: quedan en el papel firmado, que es el soporte
// auditable. La convencion de abreviaturas bajo la tabla explica tambien esta regla, de modo que un
// auditor que lea la hoja sin conocer el sistema entienda por que una fila trae casilla y otra N/A.
// ---------------------------------------------------------------------------------------------
// DECISION DEL PROPIETARIO, Paso 16 (D1). DIVERGE DE docs/07 A PROPOSITO.
// El acta imprime SIEMPRE LOS TRES BLOQUES DE FIRMA: el auxiliar que registro, el responsable
// tecnico y el lider biomedico. El tercero lleva ademas una casilla impresa y vacia con el texto
// «No aplica: esta recepcion no incluye equipos biomedicos», para que se marque a mano cuando
// corresponda.
// docs/07 pedia otra cosa -decidir por categoria y clase de riesgo si el tercer bloque se imprime,
// y sacar dos o tres bloques- y asi estaba construido hasta el Paso 15. El propietario lo revirtio
// con una razon de fondo: LA CLASE DE RIESGO NO DISTINGUE UN EQUIPO BIOMEDICO DE UN INSUMO DEL
// MISMO RIESGO. Un dispositivo medico de clase IIb puede ser un equipo que exige concepto del lider
// biomedico o un insumo esteril que no lo exige, y el dato que el sistema guarda no permite
// separarlos. Quien recibe SI lo sabe. De modo que la decision se devuelve al papel: el bloque sale
// siempre y se marca a mano cuando no aplica. Un bloque de mas que se tacha es recuperable; un
// bloque que falto porque el sistema decidio mal deja el acta sin el concepto que la norma pide.
// Por eso tambien desaparecio la funcion que deducia la tecnologia biomedica de las lineas.
// ---------------------------------------------------------------------------------------------

interface Props {
  acta: RecepcionDetalle;
  configuracion: ConfiguracionInstitucion | null;
  logoDataUrl: string | null;
}

// Mismo texto que usa la orden de pedido cuando la identidad institucional aun no se ha cargado.
// Se enuncia de forma explicita en lugar de dejar rayas, que un auditor podria confundir con un
// error de impresion (feedback del propietario, 2026-10-28).
const SIN_IDENTIDAD = 'Identidad institucional sin configurar';

// Abreviatura de categoria para la columna estrecha del detalle. La convencion completa se imprime
// bajo la tabla, de modo que la abreviatura nunca queda sin explicar.
const ABREVIATURA_CATEGORIA: Record<Categoria, string> = {
  medicamento: 'M',
  dispositivo_medico: 'DM',
  reactivo_diagnostico: 'RD',
  insumo: 'I',
};

// Rotulo del bloque de firma de cada rol. El auxiliar que registro firma la recepcion
// administrativa; el responsable tecnico, la tecnica; el lider biomedico, la tecnica de tecnologia
// biomedica, que se imprime siempre y se marca a mano cuando no aplica (decision D1).
const TITULO_FIRMA: Record<FirmanteActa['rol'], string> = {
  auxiliar_registro: 'Recepción administrativa',
  responsable_tecnico: 'Recepción técnica',
  lider_biomedico: 'Recepción técnica, tecnología biomédica',
};

// EL ROL DE QUIEN DEBE FIRMAR CADA BLOQUE, impreso bajo el titulo. Lo exige D1 -«cada bloque lleva
// el titulo del rol»- y la auditoria del Paso 16 mostro por que importa: los titulos de arriba
// nombran el ACTO (recepcion administrativa, recepcion tecnica), no a la persona, de modo que un
// bloque SIN designado quedaba sin ninguna indicacion de quien tenia que rubricarlo. Con el rol
// impreso, una linea en blanco sigue diciendo a quien hay que pedirle la firma, que es precisamente
// lo que hace util un bloque sin nombre.
const ROL_FIRMA: Record<FirmanteActa['rol'], string> = {
  auxiliar_registro: 'Auxiliar que registró la recepción',
  responsable_tecnico: 'Responsable técnico',
  lider_biomedico: 'Líder biomédico',
};

// Leyenda de la casilla del tercer bloque de firma. Se imprime vacia para marcarse a mano.
const LEYENDA_NO_APLICA = 'No aplica: esta recepción no incluye equipos biomédicos';

// Condiciones de conservacion que exigen anotar a mano la temperatura y la hora de recepcion. El
// resto -ambiente controlado- imprime N/A en esas dos columnas (decision D2). Se enumeran las que
// SI exigen casilla y no las que no, para que una condicion nueva del maestro -una cadena de
// ultracongelado, por ejemplo- entre por omision al caso seguro, que es pedir la anotacion.
// Condicion de conservacion que NO exige anotar temperatura ni hora: el ambiente controlado. Se
// enumera esta y no las contrarias, y la diferencia importa: cualquier otra condicion -las dos de
// frio que hoy existen, y la que se agregue manana al enumerado, como un ultracongelado- cae por
// omision en el caso SEGURO, que es pedir la anotacion a mano. Una condicion nueva que cayera por
// omision en «N/A» dejaria de pedir la lectura del termometro sin que nadie se enterara, y el
// defecto solo se veria en el papel ya archivado.
// Un valor nulo -que la base no admite, porque la columna es NOT NULL, pero que llegaria si el
// producto no se pudiera leer- tambien cae en el caso seguro, por la misma razon.
const CONSERVACION_SIN_CASILLA = new Set(['ambiente_menor_25']);

function exigeAnotacionManual(condicion: string | null): boolean {
  return condicion === null || !CONSERVACION_SIN_CASILLA.has(condicion);
}

// Rotulo impreso del estado del registro sanitario que amparaba el lote. 'na_rs' es el registro
// cargado como no exigible para ese producto -la matriz lo admite solo en insumo-; se imprime
// "N/A RS" para que no se confunda con un amparo vencido. Un lote sin registro asociado imprime
// "No requiere" en el numero y deja el estado en N/A.
const ETIQUETA_ESTADO_REGISTRO: Record<'vigente' | 'vencido' | 'na_rs', string> = {
  vigente: 'Vigente',
  vencido: 'Vencido',
  na_rs: 'N/A RS',
};

function textoOGuion(valor: string | null | undefined): string {
  return valor && valor.trim() !== '' ? valor : '—';
}

// Campo que la categoria del producto no admite imprime N/A, no blanco, para que el auditor
// distinga un campo no aplicable de uno omitido por descuido (docs/07).
function valorONoAplica(valor: string | null | undefined): string {
  return valor && valor.trim() !== '' ? valor : 'N/A';
}

function identificacionInstitucion(c: ConfiguracionInstitucion | null): string {
  if (!c) {
    return '—';
  }
  return `${c.tipo_identificacion} ${c.numero_identificacion}`;
}

function identificacionProveedor(acta: RecepcionDetalle): string {
  const p = acta.proveedor;
  if (!p) {
    return '—';
  }
  const dv = p.digito_verificacion ? `-${p.digito_verificacion}` : '';
  return `${p.tipo_identificacion} ${p.numero_identificacion}${dv}`;
}

// Remision y su fecha en una sola celda, como en la maqueta ("REM-4410 del 14/10/2026"). Sin
// remision no se inventa texto: queda el guion.
function textoRemision(acta: RecepcionDetalle): string {
  if (!acta.numero_remision) {
    return '—';
  }
  return acta.fecha_remision
    ? `${acta.numero_remision} del ${formatearFecha(acta.fecha_remision)}`
    : acta.numero_remision;
}

// Marca de verificacion impresa. Una marca sin diligenciar no se imprime como "No": se imprime
// "Sin dato", porque no responder una verificacion y responderla negativamente son hechos
// distintos y el acta es el soporte auditable de cual de los dos ocurrio.
function textoMarca(valor: boolean | null): string {
  if (valor === null) {
    return 'Sin dato';
  }
  return valor ? 'Sí' : 'No';
}

// Clase de riesgo impresa. Dispositivo medico y reactivo de diagnostico la tienen; medicamento e
// insumo no, y en ellos la columna sale N/A por aplicacion de la matriz.
function textoRiesgo(l: LineaRecepcionDetalle): string {
  return valorONoAplica(l.clase_riesgo);
}

// AQUI VIVIA `incluyeTecnologiaBiomedica`, que deducia de la categoria y la clase de riesgo de las
// lineas si el acta debia llevar el tercer bloque de firma. SE RETIRO en el Paso 16 por la decision
// D1 del propietario, explicada en la cabecera de este archivo: la clase de riesgo no distingue un
// equipo biomedico de un insumo del mismo riesgo, de modo que la deduccion era insegura. El tercer
// bloque se imprime siempre y se marca a mano. La funcion no se conserva ni se deja comentada:
// dejar la maquinaria de una regla que ya no rige es dejar una trampa para quien la lea despues.

// Compone el recuadro de observaciones de la recepcion. NO es un campo que alguien escriba: se
// DERIVA de las lineas, por el mismo principio de la regla innegociable 7 que prohibe almacenar un
// saldo. Recoge los dos hechos que docs/07 exige dejar por escrito: los faltantes frente a la
// cantidad solicitada en la orden de pedido, y las lineas que no cumplen la verificacion tecnica
// con el almacen de destino al que la base las desvio.
export function frasesDeObservacion(acta: RecepcionDetalle): string[] {
  const frases: string[] = [];

  const faltantes = acta.lineas.filter(
    (l) => l.cantidad_solicitada !== null && l.cantidad_recibida < l.cantidad_solicitada,
  );
  if (faltantes.length > 0) {
    const detalle = faltantes
      .map(
        (l) =>
          `la línea ${l.numero_linea} presenta faltante de ${
            (l.cantidad_solicitada ?? 0) - l.cantidad_recibida
          } unidad(es)`,
      )
      .join(', ');
    const orden = acta.orden_pedido_ref
      ? ` frente a la cantidad solicitada en la orden de pedido ${acta.orden_pedido_ref}, que permanece abierta con saldo pendiente`
      : ' frente a la cantidad solicitada';
    frases.push(`${detalle.charAt(0).toUpperCase()}${detalle.slice(1)}${orden}.`);
  }

  const noConformes = acta.lineas.filter((l) => l.cumple_tecnica === false);
  for (const l of noConformes) {
    const destino = l.almacen_destino_nombre
      ? `${l.almacen_destino} ${l.almacen_destino_nombre}`
      : (l.almacen_destino ?? 'cuarentena');
    frases.push(
      `La línea ${l.numero_linea} no cumple la verificación técnica y su producto ingresa al almacén ${destino}, bloqueado para consumo hasta su liberación, devolución al proveedor o baja. Motivo registrado: ${textoOGuion(l.observaciones)}`,
    );
  }

  const administrativas = acta.lineas.filter((l) => l.cumple_administrativa === false);
  for (const l of administrativas) {
    frases.push(
      `La línea ${l.numero_linea} no cumple la verificación administrativa. Motivo registrado: ${textoOGuion(l.observaciones)}`,
    );
  }

  // =============================================================================================
  // UNA VERIFICACION SIN DILIGENCIAR NO ES UN CUMPLIMIENTO, Y EL RECUADRO NO PUEDE AFIRMAR QUE LO
  // SEA. 2026-11-25, Paso 17A, defecto que el propietario encontro en el acta de la demostracion.
  // =============================================================================================
  // La columna de la linea ya imprimia «Sin dato» cuando la marca venia nula -y eso es correcto:
  // `textoMarca` distingue a proposito no responder de responder que no-, pero el recuadro de
  // observaciones no lo veia: los dos filtros de arriba comparan con `false`, y un nulo no es
  // `false`. El resultado era un acta que en la tabla decia «Sin dato» y, tres centimetros mas
  // abajo, afirmaba que «todas las líneas cumplen la verificación administrativa y técnica», sobre
  // la misma hoja y sobre las mismas firmas. Esa contradiccion es grave precisamente porque el acta
  // es el soporte que un auditor lee: la frase de cierre es una declaracion, no un adorno.
  // LA CORRECCION ES AQUI Y NO EN LA FRASE POR OMISION. La frase por omision solo aparece cuando no
  // hay ninguna observacion; basta con que la verificacion sin diligenciar PRODUZCA una, y entonces
  // el acta deja de afirmar lo que no sabe y dice exactamente lo que ocurrio.
  // ESTO NO SUSTITUYE LA BARRERA DE LA BASE: desde este paso `registrar_recepcion` rechaza con
  // MDVAL una linea sin las dos marcas, de modo que no nacen actas nuevas con el dato vacio. Esta
  // frase existe por las que YA se grabaron, que no se pueden reescribir (regla innegociable 5).
  const sinDiligenciar = acta.lineas.filter(
    (l) => l.cumple_administrativa === null || l.cumple_tecnica === null,
  );
  for (const l of sinDiligenciar) {
    const faltan: string[] = [];
    if (l.cumple_administrativa === null) {
      faltan.push('administrativa');
    }
    if (l.cumple_tecnica === null) {
      faltan.push('técnica');
    }
    const cuales = faltan.join(' ni la ');
    frases.push(
      `La línea ${l.numero_linea} no tiene diligenciada la verificación ${cuales}: el dato quedó sin registrar al grabar el acta y este documento no afirma su cumplimiento.`,
    );
  }

  return frases;
}

export default function ActaRecepcionImpresa({
  acta,
  configuracion,
  logoDataUrl,
}: Props) {
  const observaciones = frasesDeObservacion(acta);

  // Firmantes del acta. SON SIEMPRE TRES, en este orden, por la decision D1: el auxiliar que
  // registro, el responsable tecnico designado y el lider biomedico designado. Los tres los
  // resuelve la BASE y llegan ya resueltos en `acta.firmantes`; esta pieza no decide quien firma.
  //
  // UN BLOQUE SIN DESIGNADO IMPRIME SU LINEA DE NOMBRE EN BLANCO, JAMAS UN NOMBRE INVENTADO. El
  // papel debe poder firmarse aunque la designacion falte, y la pantalla ya advirtio antes de
  // imprimir (DisparadorImpresionActa). Un nombre supuesto en un acta firmada seria una falsedad
  // documental, no una comodidad.
  const porRol = (rol: FirmanteActa['rol']) =>
    acta.firmantes.find((f) => f.rol === rol) ?? null;

  const bloquesFirma: {
    titulo: string;
    rol: string;
    nombre: string;
    cargo: string | null;
    leyenda: string | null;
  }[] = (['auxiliar_registro', 'responsable_tecnico', 'lider_biomedico'] as const).map(
    (rol) => {
      const f = porRol(rol);
      return {
        titulo: TITULO_FIRMA[rol],
        rol: ROL_FIRMA[rol],
        nombre: f?.nombre ?? '',
        cargo: f?.cargo ?? null,
        // Solo el tercer bloque lleva la casilla de «no aplica»: es el unico cuya intervencion
        // depende de si la recepcion trajo equipos biomedicos, y eso lo sabe quien recibe.
        leyenda: rol === 'lider_biomedico' ? LEYENDA_NO_APLICA : null,
      };
    },
  );

  return (
    <div className="para-imprimir doc-acta">
      {/* CADA HOJA LLEVA EL CONSECUTIVO DEL ACTA JUNTO A «Pagina X de Y» (decision del propietario,
          2026-11-21). El acta puede ocupar dos o mas hojas desde la sexta linea, y la segunda suele
          llevar las firmas: sin el consecutivo impreso en el pie, una hoja de firmas que se cae de
          la carpeta no se puede devolver a su expediente. El porque del mecanismo -una caja de
          margen de @page generada con el consecutivo dentro- esta en NumeracionPagina.tsx. */}
      <NumeracionPagina pagina="acta" identificador={acta.consecutivo} />
      {/* Encabezado. Logotipo y datos institucionales salen de la configuracion, jamas cableados. */}
      <header className="doc-cab">
        {logoDataUrl ? <img className="doc-logo" src={logoDataUrl} alt="" /> : null}
        <div className="doc-cab-ti">
          <div className="doc-titulo">ACTA DE RECEPCIÓN TÉCNICA Y ADMINISTRATIVA</div>
          <div className="doc-razon">
            {configuracion ? configuracion.razon_social : SIN_IDENTIDAD}
          </div>
          {configuracion ? (
            <div className="doc-dato">
              {identificacionInstitucion(configuracion)}
              {configuracion.direccion ? ` · ${configuracion.direccion}` : ''}
              {configuracion.ciudad ? `, ${configuracion.ciudad}` : ''}
              {configuracion.telefono ? ` · Teléfono ${configuracion.telefono}` : ''}
            </div>
          ) : null}
        </div>
        <div className="doc-cab-rt">
          <b>Acta {acta.consecutivo}</b>
          <div>Fecha del documento: {formatearFecha(acta.fecha_documento)}</div>
          <div>Fecha de registro: {formatearFechaHora(acta.fecha_registro)}</div>
          <div>Estado: {acta.estado === 'anulada' ? 'Anulada' : 'Cerrada'}</div>
        </div>
      </header>

      {/* Metadatos del acta: proveedor, soportes comerciales y responsable del registro. */}
      <table className="doc-meta">
        <tbody>
          <tr>
            <td className="l">Proveedor</td>
            <td>{textoOGuion(acta.proveedor?.razon_social)}</td>
            <td className="l">Identificación</td>
            <td>{identificacionProveedor(acta)}</td>
            <td className="l">Factura</td>
            <td>{textoOGuion(acta.numero_factura)}</td>
          </tr>
          <tr>
            <td className="l">Dirección</td>
            <td>
              {textoOGuion(acta.proveedor?.direccion)}
              {acta.proveedor?.ciudad ? `, ${acta.proveedor.ciudad}` : ''}
            </td>
            <td className="l">Teléfono</td>
            <td>{textoOGuion(acta.proveedor?.telefono)}</td>
            <td className="l">Remisión</td>
            <td>{textoRemision(acta)}</td>
          </tr>
          <tr>
            <td className="l">Orden de pedido</td>
            <td>{textoOGuion(acta.orden_pedido_ref)}</td>
            <td className="l">Almacén de ingreso</td>
            <td>
              {acta.almacen_destino
                ? `${acta.almacen_destino} ${acta.almacen_destino_nombre ?? ''}`.trim()
                : '—'}
            </td>
            <td className="l">Responsable del registro</td>
            <td>{textoOGuion(acta.responsable_nombre)}</td>
          </tr>
        </tbody>
      </table>

      <div className="doc-sec">Detalle de productos recibidos, una línea por lote</div>

      {/* Detalle. Una fila por LOTE, no por producto: una misma referencia recibida en dos lotes
          ocupa dos filas, porque el lote es la unidad que el inventario rastrea. Ninguna columna
          de valor (regla innegociable 9). */}
      <table className="doc-detalle">
        {/* REPARTO DEL ANCHO EN PORCENTAJE, NO EN PIXELES. Antes ocho columnas llevaban un ancho
            fijo en pixeles y las otras nueve quedaban al algoritmo automatico de la tabla; con
            datos reales la suma de los anchos minimos de contenido superaba el area imprimible de
            la carta horizontal y la ultima columna, Observaciones, salia cortada en el margen
            derecho. Aqui las DIECINUEVE columnas se declaran en porcentaje y suman exactamente
            100, y la hoja de impresion fija table-layout: fixed, de modo que el reparto es el
            declarado y la tabla no puede exceder el ancho de la hoja por mas largo que sea un
            dato.

            EL ANCHO VA EN EL colgroup Y NO EN CADA th, y no es indiferente: con table-layout fixed
            el ancho es de la COLUMNA, y ponerlo en el encabezado invita a calcularlo mirando el
            rotulo en lugar del dato mas largo que va debajo (restriccion 7 de documentos impresos).

            COMO SE REPARTIO, Y CONTRA QUE SE MIDIO. 2026-11-20, Paso 16. Al pasar de diecisiete a
            diecinueve columnas hubo que redistribuir, y el reparto se calculo contra DOS exigencias
            a la vez, no contra la estetica:
              1. Que la palabra mas larga de cada ROTULO quepa entera en su columna, porque el
                 encabezado ya no admite partirse a mitad de palabra (cierre de P26; la regla vive
                 en impresion.css). El area imprimible de la carta horizontal con margenes de 10 mm
                 es de 259.4 mm, de modo que un 1 por ciento son unos 9.8 px y el rotulo se compone
                 a 6.4 pt.
              2. Que la FECHA quepa en un solo renglon, porque una fecha partida como «30/06/20» y
                 «28» es un dato ilegible. De ahi que las dos columnas de fecha lleven 6 por ciento
                 cada una, que es mas de lo que pide su rotulo: lo que manda ahi es el dato.
            Por eso tambien los rotulos de fecha se abreviaron a «F. fab.» y «F. venc.»: con
            diecinueve columnas, sostener «F. fabricación» entero habria costado ancho a las
            columnas de dato sin que nadie lo gane, y la convencion bajo la tabla las explica. El
            acta ya abrevia asi en «Cat.», «Est. reg.», «Cant. sol.» y «Cumple adm.».
            Los anchos se verificaron reproduciendo la tabla en el navegador con las hojas reales y
            contando, con un rango del DOM, cuantos renglones ocupa cada celda y si alguna desborda
            su columna. Ninguna prueba de Vitest puede hacerlo: jsdom no calcula cajas. */}
        <colgroup>
          <col style={{ width: '2%' }} />
          <col style={{ width: '13%' }} />
          <col style={{ width: '2.5%' }} />
          <col style={{ width: '5.5%' }} />
          <col style={{ width: '5%' }} />
          <col style={{ width: '6%' }} />
          <col style={{ width: '6%' }} />
          <col style={{ width: '7%' }} />
          <col style={{ width: '7%' }} />
          <col style={{ width: '4.5%' }} />
          <col style={{ width: '4%' }} />
          <col style={{ width: '7.5%' }} />
          <col style={{ width: '3.5%' }} />
          <col style={{ width: '3.5%' }} />
          <col style={{ width: '3.5%' }} />
          <col style={{ width: '3.5%' }} />
          <col style={{ width: '4%' }} />
          <col style={{ width: '4%' }} />
          <col style={{ width: '8%' }} />
        </colgroup>
        <thead>
          <tr>
            <th className="c">#</th>
            <th>Descripción del producto</th>
            <th className="c">Cat.</th>
            <th>Marca</th>
            <th>Lote</th>
            <th>F. fab.</th>
            <th>F. venc.</th>
            <th>Presentación comercial</th>
            <th>Registro sanitario</th>
            <th className="c">Est. reg.</th>
            <th className="c">Riesgo</th>
            <th>Fabricante o laboratorio</th>
            <th className="n">Cant. sol.</th>
            <th className="n">Cant. rec.</th>
            <th className="c">Temp.</th>
            <th className="c">Hora</th>
            <th className="c">Cumple adm.</th>
            <th className="c">Cumple téc.</th>
            <th>Observaciones</th>
          </tr>
        </thead>
        <tbody>
          {acta.lineas.map((l) => {
            // Temperatura y hora: casilla en blanco si el producto se conserva en frio, N/A si es
            // de ambiente controlado (decision D2). La condicion la trae el maestro de productos;
            // el acta no la deduce de nada.
            const aMano = exigeAnotacionManual(l.condicion_conservacion);
            return (
              <tr key={l.numero_linea}>
                <td className="c">{l.numero_linea}</td>
                <td>{l.descripcion}</td>
                <td className="c">{ABREVIATURA_CATEGORIA[l.categoria]}</td>
                <td>{valorONoAplica(l.marca)}</td>
                <td>{textoOGuion(l.lote)}</td>
                <td className="doc-fecha">
                  {l.fecha_fabricacion ? formatearFecha(l.fecha_fabricacion) : 'N/A'}
                </td>
                <td className="doc-fecha">
                  {l.fecha_vencimiento ? formatearFecha(l.fecha_vencimiento) : 'N/A'}
                </td>
                <td>{valorONoAplica(l.presentacion)}</td>
                <td>{l.registro_sanitario_numero ?? 'No requiere'}</td>
                <td className="c doc-estreg">
                  {l.registro_sanitario_estado
                    ? ETIQUETA_ESTADO_REGISTRO[l.registro_sanitario_estado]
                    : 'N/A'}
                </td>
                <td className="c">{textoRiesgo(l)}</td>
                <td>{valorONoAplica(l.fabricante)}</td>
                <td className="n">
                  {l.cantidad_solicitada === null ? 'N/A' : l.cantidad_solicitada}
                </td>
                <td className="n">{l.cantidad_recibida}</td>
                <td className={aMano ? 'c doc-casilla' : 'c'}>{aMano ? '' : 'N/A'}</td>
                <td className={aMano ? 'c doc-casilla' : 'c'}>{aMano ? '' : 'N/A'}</td>
                <td className="c">{textoMarca(l.cumple_administrativa)}</td>
                <td className="c">{textoMarca(l.cumple_tecnica)}</td>
                <td>{textoOGuion(l.observaciones)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Convencion de abreviaturas, obligatoria bajo la tabla (docs/07). SE REDACTA CORTA A
          PROPOSITO: cada renglon que ocupa esta nota se lo quita al cuerpo de la hoja, y el bloque
          de firmas no se puede partir, de modo que una nota de dos renglones de mas empuja las tres
          firmas enteras a una segunda hoja. Medido en PDF: con la primera redaccion, mas explicita,
          un acta de siete lineas salia en dos paginas y la segunda llevaba solo las firmas. */}
      <div className="doc-nota">
        Convenciones: M medicamento, DM dispositivo médico, RD reactivo de diagnóstico in
        vitro, I insumo. F. fab. fecha de fabricación, F. venc. fecha de vencimiento, Est.
        reg. estado del registro sanitario, Cant. sol. y Cant. rec. cantidades solicitada
        y recibida, Cumple adm. y Cumple téc. verificación administrativa y técnica. N/A
        indica campo no aplicable a la categoría. Temp. y Hora se diligencian a mano: en
        blanco en productos refrigerados o congelados, N/A en los de ambiente controlado.
      </div>

      {/* OBSERVACIONES Y FIRMAS VIAJAN JUNTAS Y NO SE PARTEN (decision del propietario,
          2026-11-21). Las dos piezas ya eran indivisibles cada una por separado, pero nada impedia
          que la paginacion las separara: el recuadro de observaciones al final de una hoja y las
          firmas al principio de la siguiente. Eso deja una hoja firmada que no dice que se
          observo, y las observaciones son precisamente lo que el firmante esta avalando. El
          contenedor las vuelve un solo bloque indivisible; su regla esta en la hoja de impresion. */}
      <div className="doc-conjunto-cierre">
        {/* Recuadro de observaciones de la recepcion. Se deriva de las lineas; nadie lo redacta. */}
        <div className="doc-obs">
          <b>Observaciones de la recepción.</b>{' '}
          {observaciones.length === 0
            ? 'La recepción se realizó sin novedades: todas las líneas cumplen la verificación administrativa y técnica, y no se registran faltantes frente a la cantidad solicitada.'
            : observaciones.join(' ')}
        </div>

        {/* Bloques de firma fisica, uno por responsable. La linea en blanco es para la rubrica
            manuscrita; el nombre y el cargo vienen del maestro de usuarios. */}
        <div className="doc-firmas">
          {bloquesFirma.map((b) => (
            <div className="doc-fz" key={b.titulo}>
              <div className="doc-fz-t">{b.titulo}</div>
              <div className="doc-fz-rol">{b.rol}</div>
              <div className="doc-fz-ln">{b.nombre}</div>
              <div className="doc-fz-cg">{b.cargo ?? ''}</div>
              <div className="doc-fz-dt">Firma y fecha</div>
              {b.leyenda ? (
                <div className="doc-fz-na">
                  <span className="doc-casilla-na" aria-hidden="true" /> {b.leyenda}
                </div>
              ) : null}
            </div>
          ))}
        </div>

        {/* EL REGISTRO DEL SISTEMA VIAJA DENTRO DEL CONJUNTO, Y ESO SE MIDIO, NO SE SUPUSO. Al
            comprobar la condicion del propietario se imprimieron actas de cuatro a veintiuna
            lineas y aparecio un caso que la condicion no nombraba: con dieciseis lineas, la
            tercera hoja salia con el registro del sistema y el pie COMO UNICO CONTENIDO, separado
            de las firmas que avala. La condicion pedia que observaciones y firmas no se separaran
            -y no se separaban-, pero una hoja huerfana con una sola linea es el mismo defecto por
            otra puerta. Metiendo el registro en el conjunto, el cierre entero viaja junto.
            NOTA DE IMPLEMENTACION: decision de Claude sujeta a revision del propietario. */}
        {/* Linea final de registro del sistema: cuando se grabo, quien la grabo y que debe hacerse
            con el papel. La marca temporal es la del reloj de la base, nunca la del equipo del
            operario (regla innegociable 4). */}
        <div className="doc-nota doc-registro">
          <b>Registro del sistema.</b> Acta grabada el{' '}
          {formatearFechaHora(acta.fecha_registro)} por{' '}
          {textoOGuion(acta.responsable_nombre)}. El documento se imprime, se firma de
          puño y letra por los responsables indicados y se archiva en la institución.
        </div>
      </div>

      {/* Pie: razon social, naturaleza del documento y marca del sistema, sin linea separadora.
          Preparado para la codificacion documental MDM-FO (docs/07); hoy sin numero asignado. */}
      <div className="doc-pie">
        <span>
          {configuracion ? configuracion.razon_social : SIN_IDENTIDAD} · Documento de uso
          interno · Generado por MEDIRIX Soft
        </span>
      </div>
    </div>
  );
}
