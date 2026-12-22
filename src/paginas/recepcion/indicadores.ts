import type { RecepcionListado } from '../../api/recepcion';
import { partesDeDia, type DiaIso } from '../../dominio/hoyInstitucional';

// Aritmetica de los cuatro indicadores del listado de recepcion (Paso 10, M05). Vive aparte de la
// pantalla por una sola razon: para poderla probar. Importa de la capa de datos UNICAMENTE el tipo
// de la fila, que se borra al compilar, de modo que este modulo no arrastra el cliente de la base
// ni ningun componente y una prueba puede ejercitarlo con filas escritas a mano.
//
// Los indicadores se calculan sobre las actas que la pantalla ya leyo, no con una consulta aparte:
// el volumen esperado por cliente es de cincuenta movimientos al mes (CLAUDE.md, numeral 3) y
// agregar en la base lo que cabe en memoria seria complejidad sin motivo. Todos los conteos
// excluyen las actas anuladas salvo el pie del primer indicador, que precisamente las informa.
//
// El inventario no se valoriza: ninguna cifra de aqui transporta valor (regla innegociable 9).

// Ventana de los indicadores de desempeno, en dias. Tomada del pie de la maqueta aprobada
// ("Promedio de los ultimos 90 dias").
export const DIAS_VENTANA_INDICADORES = 90;

const MILISEGUNDOS_POR_DIA = 86_400_000;

// ===================================================================================
// Fechas de los indicadores
// ===================================================================================
// Convierte 'AAAA-MM-DD' en un numero de dia comparable, sin construir una fecha local: en husos
// al oeste de Greenwich, interpretar la cadena como medianoche UTC correria el dia al anterior.
function diaDeFechaIso(fecha: string): number {
  const partes = fecha.slice(0, 10).split('-');
  if (partes.length !== 3) {
    return Number.NaN;
  }
  return Date.UTC(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]));
}

// SOBRE DE DONDE SALE «HOY» EN ESTE ARCHIVO.
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10), Tarea B. Estas tres funciones derivaban el dia,
// el mes y el nombre del mes de la marca de tiempo del servidor usando `getFullYear`, `getMonth` y
// `getDate`, que son los campos de la zona horaria DEL EQUIPO del operario. El inventario de P42 en
// docs/13 no las enumero -listaba los seis lugares que comparan contra hoy para decidir si un lote
// esta vencido- pero son EL MISMO DEFECTO de la misma clase: deciden que actas son «de hoy» y
// «de este mes» con el calendario del computador. En un equipo en otra zona, los primeros y los
// ultimos movimientos de cada mes se contarian en el mes vecino, y el rotulo del indicador diria un
// mes equivocado. Se corrigen aqui, en el mismo lote, y se anota en docs/13 como ampliacion del
// inventario del asunto. Ahora el dia llega resuelto como `DiaIso` desde useHoyInstitucional y este
// archivo solo lo descompone, sin construir ninguna fecha y sin leer ningun reloj.
function diaDeDiaIso(dia: DiaIso): number {
  return diaDeFechaIso(dia);
}

function mesDeFechaIso(fecha: string): string {
  return fecha.slice(0, 7);
}

// Nombre del mes en curso segun el reloj del servidor, para que el rotulo del indicador diga que
// periodo esta contando ("Actas de noviembre de 2026") en lugar de un "del mes" que el operario
// debe adivinar. Ver la nota del periodo, mas abajo.
const NOMBRE_MES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

function nombreMesDeDiaIso(dia: DiaIso): string {
  const p = partesDeDia(dia);
  if (!p) {
    return '';
  }
  return `${NOMBRE_MES[p.mes - 1]} de ${p.anio}`;
}

// Numero con un decimal y coma decimal, como lo escribe la maqueta ("6,4 d", "88,0 %").
export function conUnDecimal(valor: number): string {
  return valor.toFixed(1).replace('.', ',');
}

// ===================================================================================
// Las cifras
// ===================================================================================
export type CifrasRecepcion = {
  // Nombre del mes que estan contando los dos primeros indicadores. Cadena vacia cuando la hora
  // del servidor todavia no llego o no se pudo leer; en ese caso el rotulo cae a un texto neutro.
  nombreMes: string;
  actasDelMes: number;
  cerradasDelMes: number;
  anuladasDelMes: number;
  // Actas del listado que NO pertenecen al mes contado. Alimenta la advertencia del pie.
  actasFueraDelMes: number;
  lineasEnCuarentena: number;
  promedioDias: number | null;
  actasMedibles: number;
  anterioresALaOrden: number;
  cumplimiento: number | null;
  actasConSolicitud: number;
};

// NOTA DE IMPLEMENTACION (2026-11-02). DOS INDICADORES QUE MOSTRABAN CERO JUNTO A UN DATO VISIBLE.
// Propuesta por Claude sobre una eleccion que el propietario dejo abierta entre dos caminos.
//
//   EL SINTOMA. "Actas del mes" y "No conformidad tecnica" marcaban cero mientras la tabla, justo
//   debajo, mostraba un acta con no conformidad tecnica. No era un defecto de calculo: el acta
//   tenia fecha de documento de octubre, el reloj del servidor ya estaba en noviembre, y los dos
//   indicadores cuentan el mes en curso mientras la tabla lista todas las actas sin filtrar por
//   periodo. Un cero correcto al lado de un dato visible, sin nada que explique la diferencia.
//
//   LO QUE SE ELIGIO. Se conserva la fecha de DOCUMENTO como criterio de conteo y se pone el
//   periodo en el rotulo: "Actas de noviembre de 2026", y el pie advierte que el listado puede
//   mostrar actas de otros periodos. Se descarto contar por fecha de REGISTRO, que era la otra
//   opcion disponible, por dos razones. La primera es de verdad del dato: la fecha de documento es
//   el dia en que la mercancia entro fisicamente al almacen, y es la que va impresa en el acta que
//   se archiva y se firma; la fecha de registro es el dia en que alguien la digito, que puede ser
//   dias despues y no dice nada del inventario. Contar por registro haria que una recepcion de
//   octubre apareciera como recepcion de noviembre, lo cual es falso justo en el dato que el
//   indicador pretende resumir. La segunda es de coherencia: los indicadores del tablero del Paso
//   15 miden por fecha de documento por la misma razon, y tener dos pantallas que cuentan el mismo
//   hecho con criterios distintos produce dos cifras que no cuadran y nadie sabe cual creer.
//   El cero sigue siendo posible -los primeros dias de cualquier mes-, pero ya no es inexplicable:
//   el rotulo nombra el mes que cuenta y el pie dice que la tabla no esta limitada a ese mes.
export function calcularIndicadoresRecepcion(
  actas: RecepcionListado[],
  // DIA DE CALENDARIO EN LA INSTITUCION (AAAA-MM-DD), resuelto por useHoyInstitucional. Nulo
  // mientras no se sepa: en ese caso los indicadores del periodo quedan en cero y el rotulo no
  // nombra ningun mes, antes que contar actas contra un calendario que no es el de la institucion.
  diaDeHoy: DiaIso | null,
): CifrasRecepcion {
  const mes = diaDeHoy ? mesDeFechaIso(diaDeHoy) : '';
  const nombreMes = diaDeHoy ? nombreMesDeDiaIso(diaDeHoy) : '';
  const hoy = diaDeHoy ? diaDeDiaIso(diaDeHoy) : Number.NaN;

  const delMes = mes ? actas.filter((a) => mesDeFechaIso(a.fecha_documento) === mes) : [];
  const cerradasDelMes = delMes.filter((a) => a.estado === 'cerrada').length;
  const anuladasDelMes = delMes.filter((a) => a.estado === 'anulada').length;

  // Lineas dirigidas a cuarentena en el mes. Se cuentan lineas y no actas porque lo que queda
  // retenido es la mercancia: un acta con tres lineas no conformes retuvo tres referencias.
  const lineasEnCuarentena = delMes
    .filter((a) => a.estado !== 'anulada')
    .reduce((suma, a) => suma + a.lineas_no_conformes_tecnica, 0);

  const enVentana = Number.isNaN(hoy)
    ? []
    : actas.filter((a) => {
        if (a.estado === 'anulada') {
          return false;
        }
        const dia = diaDeFechaIso(a.fecha_documento);
        if (Number.isNaN(dia)) {
          return false;
        }
        const dias = (hoy - dia) / MILISEGUNDOS_POR_DIA;
        return dias >= 0 && dias <= DIAS_VENTANA_INDICADORES;
      });

  // Tiempo de pedido a recepcion: promedio de los dias que la vista ya calculo entre la fecha de
  // la orden y la del acta. Solo participan las actas enlazadas a una orden; un acta sin orden no
  // tiene tiempo que medir y no se cuenta como cero.
  //
  // NOTA DE IMPLEMENTACION (2026-11-02). EL PROMEDIO MOSTRABA MENOS CINCO DIAS. Propuesta por
  // Claude sobre una eleccion que el propietario dejo abierta entre excluir o acotar.
  //
  // La base permite, con razon, que un acta lleve fecha de documento anterior a la de su orden:
  // ocurre cuando la mercancia llego primero y la orden se formalizo despues. Pero entonces
  // dias_desde_orden sale negativo y arrastra el promedio por debajo de cero, y un tiempo de
  // entrega negativo no significa nada para un operario de almacen.
  //
  // SE EXCLUYEN, NO SE ACOTAN A CERO. Acotar a cero diria que el proveedor entrego el mismo dia
  // en que se le pidio, lo cual es falso y, al promediarse, hunde artificialmente el tiempo de
  // entrega de toda la institucion: el indicador mentiria a favor del proveedor. Un acta recibida
  // antes de la fecha de su orden no tiene tiempo de entrega medible, igual que un acta sin orden
  // no lo tiene, y el criterio que ya se aplicaba a esa es el que se aplica a esta: no participa
  // en el promedio. Lo que no se hace es esconderlas: el pie informa cuantas quedaron fuera y por
  // que, para que el operario no eche de menos un acta que si ve en la tabla.
  const conOrden = enVentana.filter((a) => a.dias_desde_orden != null);
  const medibles = conOrden.filter((a) => (a.dias_desde_orden as number) >= 0);
  const anterioresALaOrden = conOrden.length - medibles.length;
  const promedioDias =
    medibles.length === 0
      ? null
      : medibles.reduce((s, a) => s + (a.dias_desde_orden as number), 0) /
        medibles.length;

  // Cumplimiento en cantidad: cuanto de lo solicitado llego. Se acota cada acta a lo solicitado
  // para que una entrega en exceso no infle el indicador por encima del cien por ciento.
  const conSolicitud = enVentana.filter((a) => a.total_solicitado > 0);
  const solicitado = conSolicitud.reduce((s, a) => s + a.total_solicitado, 0);
  const recibido = conSolicitud.reduce(
    (s, a) => s + Math.min(a.total_recibido, a.total_solicitado),
    0,
  );
  const cumplimiento = solicitado === 0 ? null : (recibido / solicitado) * 100;

  return {
    nombreMes,
    actasDelMes: delMes.length,
    cerradasDelMes,
    anuladasDelMes,
    actasFueraDelMes: actas.length - delMes.length,
    lineasEnCuarentena,
    promedioDias,
    actasMedibles: medibles.length,
    anterioresALaOrden,
    cumplimiento,
    actasConSolicitud: conSolicitud.length,
  };
}

// ===================================================================================
// Rotulos y pies
// ===================================================================================
// El rotulo nombra el mes que esta contando: asi un cero en los primeros dias de noviembre queda
// explicado al lado de un acta de octubre que sigue visible en el listado.
export function rotuloActasDelMes(nombreMes: string): string {
  return nombreMes ? `Actas de ${nombreMes}` : 'Actas del mes en curso';
}

export function pieNoConformidadTecnica(nombreMes: string): string {
  return nombreMes
    ? `Líneas dirigidas a cuarentena en ${nombreMes}, por fecha de recepción`
    : 'Líneas del mes en curso dirigidas a cuarentena, por fecha de recepción';
}

// Pie del indicador de actas del mes. Al desglose de cerradas y anuladas se le agrega, solo cuando
// corresponde, la advertencia de que el listado de abajo no esta limitado al mes del indicador:
// esa es la frase que faltaba cuando el indicador decia cero junto a un acta visible.
export function pieActasDelMes(
  cerradas: number,
  anuladas: number,
  fueraDelMes: number,
): string {
  const base = `${cerradas} cerradas, ${anuladas} anuladas, por fecha de recepción`;
  if (fueraDelMes <= 0) {
    return base;
  }
  const actas = fueraDelMes === 1 ? '1 acta' : `${fueraDelMes} actas`;
  return `${base}. El listado muestra además ${actas} de otros periodos.`;
}

// Pie del indicador de tiempo de pedido a recepcion. Dice que mide -dias entre la fecha de la orden
// y la del acta- y, cuando hay actas recibidas antes de la fecha de su orden, declara cuantas se
// dejaron fuera del promedio y por que. Ver la nota del promedio negativo, arriba.
export function pieTiempoPedidoARecepcion(
  promedio: number | null,
  medibles: number,
  anterioresALaOrden: number,
): string {
  const excluidas =
    anterioresALaOrden === 0
      ? ''
      : ` Se excluyen ${
          anterioresALaOrden === 1
            ? '1 acta recibida'
            : `${anterioresALaOrden} actas recibidas`
        } antes de la fecha de su orden, sin tiempo de entrega medible.`;
  if (promedio == null) {
    const sinDato =
      anterioresALaOrden === 0
        ? `Sin actas enlazadas a una orden en los últimos ${DIAS_VENTANA_INDICADORES} días`
        : `Sin actas con tiempo de entrega medible en los últimos ${DIAS_VENTANA_INDICADORES} días.`;
    return `${sinDato}${excluidas}`;
  }
  const actas = medibles === 1 ? '1 acta' : `${medibles} actas`;
  return `Días entre la fecha de la orden y la del acta. Promedio de ${actas}, últimos ${DIAS_VENTANA_INDICADORES} días.${excluidas}`;
}

export function pieCumplimientoProveedor(cumplimiento: number | null): string {
  // El pie dice exactamente lo que mide: cantidad recibida frente a cantidad solicitada. La maqueta
  // decia "Cantidad y oportunidad", y medir oportunidad exige comparar contra la fecha de entrega
  // esperada de la orden, que es trabajo del tablero del Paso 15 (asunto P21). Anunciar aqui una
  // medicion que no se hace seria mentirle al operario sobre el significado de la cifra.
  return cumplimiento == null
    ? `Sin cantidades solicitadas que comparar en los últimos ${DIAS_VENTANA_INDICADORES} días`
    : `Cantidad recibida frente a la solicitada, últimos ${DIAS_VENTANA_INDICADORES} días. No mide oportunidad de entrega.`;
}
