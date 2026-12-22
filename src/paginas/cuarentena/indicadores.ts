import type { ExistenciaRetenida, LiberacionEjecutada } from '../../api/cuarentena';

// Aritmetica de los cuatro indicadores de la pantalla de cuarentena (Paso 13, M08, maqueta
// diseno/maqueta/12_cuarentena.html). Vive aparte de la pantalla por una sola razon: para poderla
// probar. Importa de la capa de datos UNICAMENTE los tipos de fila, que se borran al compilar, de
// modo que este modulo no arrastra el cliente de la base ni ningun componente y una prueba puede
// ejercitarlo con filas escritas a mano.
//
// LAS CUATRO CIFRAS SE CALCULAN SOBRE DATOS REALES, nunca sobre constantes: salen de las filas que
// la pantalla ya leyo de vw_cuarentena y de vw_cuarentena_liberacion. Los numeros que muestra la
// maqueta (2 referencias, 64 unidades, 11 dias, 3 liberados) son dibujo, no datos.
//
// DOS DE LAS CUATRO CIFRAS DEPENDEN DE LA ZONA HORARIA DE LA INSTITUCION, Y ESE CALCULO NO SE HACE
// AQUI (decision D10). Los dias de permanencia de cada lote y la pertenencia de cada liberacion al
// mes en curso los resuelve la BASE, con la zona declarada en la tabla parametro: la vista
// vw_cuarentena entrega dias_permanencia ya calculado y vw_cuarentena_liberacion entrega
// del_mes_actual ya decidido. Este modulo solo promedia y cuenta. El motivo es el de siempre: si el
// navegador rehiciera esos calculos con el calendario del equipo del operario, la pantalla y la base
// podrian discrepar -con el servidor en UTC son cinco horas de diferencia frente a Colombia- y nadie
// sabria cual de las dos tiene razon. El calculo tiene una sola fuente y esta en la base.
//
// El inventario no se valoriza: ninguna cifra de aqui transporta valor (regla innegociable 9).

export interface IndicadoresCuarentena {
  // Numero de referencias distintas retenidas. Se cuentan PRODUCTOS distintos, no filas: un mismo
  // producto con tres lotes retenidos es una sola referencia inmovilizada, que es como lo lee quien
  // vigila el inventario.
  referenciasRetenidas: number;
  // Filas retenidas, es decir combinaciones de producto, lote y almacen. Se expone aparte porque es
  // lo que el operario cuenta en la tabla y permite explicar la cifra anterior en el pie.
  lotesRetenidos: number;
  // Suma de las cantidades retenidas, en unidad base de cada producto. Son unidades fisicas
  // inmovilizadas, sin ningun contenido monetario.
  unidadesInmovilizadas: number;
  // Promedio de dias de permanencia, redondeado a un decimal. Nulo cuando ninguna fila trae el dato
  // (porque no hay existencias retenidas, o porque la RLS le oculta al consultante la cabecera del
  // documento de ingreso).
  permanenciaPromedioDias: number | null;
  // Filas que si traen dias de permanencia, para explicar sobre cuantas se calculo el promedio.
  lotesConPermanencia: number;
  // Lineas liberadas en el mes institucional en curso.
  liberadosEnElMes: number;
  // Unidades liberadas en ese mismo mes.
  unidadesLiberadasEnElMes: number;
}

function redondearUnDecimal(valor: number): number {
  return Math.round(valor * 10) / 10;
}

export function calcularIndicadoresCuarentena(
  retenidas: ExistenciaRetenida[],
  liberaciones: LiberacionEjecutada[],
): IndicadoresCuarentena {
  const referencias = new Set<string>();
  let unidades = 0;
  let sumaDias = 0;
  let conPermanencia = 0;

  for (const fila of retenidas) {
    referencias.add(fila.producto_codigo);
    unidades += fila.cantidad;
    if (fila.dias_permanencia != null && Number.isFinite(fila.dias_permanencia)) {
      sumaDias += fila.dias_permanencia;
      conPermanencia += 1;
    }
  }

  let liberados = 0;
  let unidadesLiberadas = 0;
  for (const fila of liberaciones) {
    if (fila.del_mes_actual) {
      liberados += 1;
      unidadesLiberadas += fila.cantidad;
    }
  }

  return {
    referenciasRetenidas: referencias.size,
    lotesRetenidos: retenidas.length,
    unidadesInmovilizadas: unidades,
    permanenciaPromedioDias:
      conPermanencia > 0 ? redondearUnDecimal(sumaDias / conPermanencia) : null,
    lotesConPermanencia: conPermanencia,
    liberadosEnElMes: liberados,
    unidadesLiberadasEnElMes: unidadesLiberadas,
  };
}

// ===================================================================================
// Pies explicativos de los indicadores
// ===================================================================================
// Se escriben aqui, junto a la cifra que explican, y no dentro del componente: asi la prueba puede
// comprobar que el pie dice la verdad sobre el numero que acompana. Un pie que afirme un hecho que
// no ocurrio es el defecto del asunto P35, y se evita del mismo modo: el texto se deriva de los
// datos, no se escribe fijo.

export function pieReferenciasRetenidas(cifras: IndicadoresCuarentena): string {
  if (cifras.lotesRetenidos === 0) {
    return 'Sin existencias retenidas';
  }
  const lotes = cifras.lotesRetenidos === 1 ? '1 lote' : `${cifras.lotesRetenidos} lotes`;
  return `${lotes}, bloqueados para consumo y traslado ordinario`;
}

export function pieUnidadesInmovilizadas(cifras: IndicadoresCuarentena): string {
  if (cifras.unidadesInmovilizadas === 0) {
    return 'Sin unidades inmovilizadas';
  }
  // No se le nombra al operario la "valorizacion", que es un concepto que este sistema no tiene
  // (regla innegociable 9): decirlo en el comentario basta, y en el pie sobraba.
  return 'En unidad base de cada producto';
}

export function piePermanenciaPromedio(cifras: IndicadoresCuarentena): string {
  if (cifras.permanenciaPromedioDias == null) {
    return 'Sin datos de ingreso para calcular la permanencia';
  }
  const lotes =
    cifras.lotesConPermanencia === 1
      ? 'sobre 1 lote'
      : `sobre ${cifras.lotesConPermanencia} lotes`;
  return `Desde el ingreso a cuarentena, ${lotes}`;
}

// NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). Este pie AFIRMA que lo contado tiene aprobacion
// registrada, y puede afirmarlo porque la liberacion tiene UNA sola via. Conviene dejar escrito por
// que, porque la afirmacion dependio de una decision y no siempre fue cierta: mientras
// liberar_cuarentena estuvo abierta a la API existia una segunda via que liberaba sin crear
// solicitud, de modo que una liberacion contada aqui podia no tener ninguna aprobacion en ninguna
// parte, y el pie habria afirmado un hecho que el dato no sostiene (el defecto que el asunto P35
// dejo como vigilancia permanente). Al cerrar el asunto P38 esa via se cerro: toda liberacion nace
// de una solicitud y la escribe la decision que la aprueba. Lo que sostiene esta frase, por tanto,
// no es la confianza: es la prueba M08-20 del banco, que compara linea por linea la cuenta de la
// vista contra las solicitudes aprobadas y falla si aparece una liberacion sin aprobacion detras.
export function pieLiberadosEnElMes(cifras: IndicadoresCuarentena): string {
  if (cifras.liberadosEnElMes === 0) {
    return 'Ninguna liberación en el mes en curso';
  }
  return `${cifras.unidadesLiberadasEnElMes} unidades, con aprobación registrada`;
}

// Estado del indicador de referencias retenidas: la existencia retenida siempre exige atencion
// mientras exista, y cero es la unica cifra tranquila. El estado solo decide el color del valor y no
// sustituye al rotulo ni al pie (regla R17).
export function estadoReferenciasRetenidas(
  cifras: IndicadoresCuarentena,
): 'ok' | 'alerta' {
  return cifras.referenciasRetenidas > 0 ? 'alerta' : 'ok';
}
