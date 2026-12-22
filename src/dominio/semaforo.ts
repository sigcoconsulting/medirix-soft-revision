// Escala de semaforizacion de vencimientos (docs/03, R17). Esta es la fuente unica: aqui se
// decide el estado de un lote segun el tiempo que falta para su vencimiento, y de aqui lo
// consumen los chips, los indicadores del tablero y cualquier otro elemento que muestre
// vencimientos. No se define la escala en ningun otro lugar.
//
// Los umbrales no estan cableados: se reciben como argumentos y provienen de los parametros
// de configuracion (semaforo_verde_meses y semaforo_amarillo_meses), que el superadministrador
// ajusta sin tocar el codigo (CLAUDE.md, numeral 8). Los accesos tipados estan en
// src/api/parametros.ts.
//
// Regla de limites (R17): cada limite pertenece al estado mas urgente. A los seis meses
// exactos el lote es de alerta (amarillo) y a los tres meses exactos es critico (rojo). Un
// lote cuya fecha de vencimiento es igual o anterior a hoy esta vencido (negro) y queda
// bloqueado (R3). Un producto sin fecha de vencimiento -el insumo- no participa de la escala:
// su estado es "sin vencimiento".
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10), Tarea B de la orden de etapa (asunto P42).
// «HOY» YA NO SE NORMALIZA AQUI: LLEGA RESUELTO COMO DIA DE CALENDARIO. Estas funciones recibian
// `hoyServidor` como `Date | string` y lo normalizaban a dia con `getFullYear`, `getMonth` y
// `getDate`, que son los campos de la zona horaria DEL EQUIPO del operario. Eso convertia a este
// archivo, sin que se viera, en un segundo lugar donde se decidia que dia es hoy, y lo decidia con
// el calendario equivocado: en un equipo en otra zona el limite del dia no era el de la institucion.
// Ahora el parametro es un `DiaIso` -AAAA-MM-DD- que resuelve `diaInstitucional` en
// src/dominio/hoyInstitucional.ts a partir de la hora del servidor y del parametro `zona_horaria`,
// que es el UNICO lugar de la interfaz donde se calcula hoy. La escala no cambio en nada: los
// limites siguen perteneciendo al estado mas urgente y la suma de meses desborda igual que antes.
// Lo que cambio es que la comparacion es entre dos dias de calendario -cadenas comparables
// directamente, porque el formato esta rellenado con ceros- y aqui no se construye ninguna fecha.

import { diasEntre, esDiaIso, sumarMesesADia, type DiaIso } from './hoyInstitucional';

export type EstadoVencimiento =
  'vigente' | 'alerta' | 'critico' | 'vencido' | 'sin-vencimiento';

// Color de chip asociado a cada estado. Coincide con la paleta de semaforizacion de la
// maqueta (verde 2E7D32, amarillo B26A00, rojo C0362C, negro 2B3138) y el gris neutro para
// el producto que no participa de la escala.
export type ColorSemaforo = 'verde' | 'amarillo' | 'rojo' | 'negro' | 'gris';

export interface MetaSemaforo {
  // Etiqueta visible. El estado nunca se comunica solo con color (R17): siempre lleva texto.
  etiqueta: string;
  color: ColorSemaforo;
}

export const META_SEMAFORO: Record<EstadoVencimiento, MetaSemaforo> = {
  vigente: { etiqueta: 'Vigente', color: 'verde' },
  alerta: { etiqueta: 'Alerta', color: 'amarillo' },
  critico: { etiqueta: 'Crítico', color: 'rojo' },
  vencido: { etiqueta: 'Vencido', color: 'negro' },
  'sin-vencimiento': { etiqueta: 'Sin vencimiento', color: 'gris' },
};

// Recorta una fecha ISO -que puede venir con hora, como `2027-04-20T00:00:00Z`- a su dia de
// calendario, SIN construir ninguna fecha y por tanto sin tocar ninguna zona horaria. La fecha de
// vencimiento viaja desde una columna `date` de la base y por tanto ya es un dia; el recorte cubre
// el caso de un dato que llegue con hora pegada.
function aDia(valor: string): DiaIso | null {
  const dia = valor.slice(0, 10);
  return esDiaIso(dia) ? dia : null;
}

// Determina el estado de semaforizacion de un lote. `fechaVencimiento` es la fecha del lote (ISO o
// nula para el producto sin vencimiento) y `hoy` es el DIA DE CALENDARIO EN LA INSTITUCION, que
// resuelve `diaInstitucional` a partir del reloj de la base y de la zona horaria declarada; nunca
// se deriva del equipo cliente (R4 y asunto P42). Un `hoy` ausente o mal formado devuelve
// "sin-vencimiento": la pantalla no afirma un estado que no puede calcular.
export function calcularSemaforo(
  fechaVencimiento: string | null | undefined,
  hoy: DiaIso | null | undefined,
  umbralVerdeMeses: number,
  umbralAmarilloMeses: number,
): EstadoVencimiento {
  if (!fechaVencimiento) {
    return 'sin-vencimiento';
  }
  const venc = aDia(fechaVencimiento);
  if (venc === null) {
    return 'sin-vencimiento';
  }
  const diaHoy = hoy ? aDia(hoy) : null;
  if (diaHoy === null) {
    return 'sin-vencimiento';
  }
  // Vencido: la fecha de vencimiento es igual o anterior a hoy (R3). Queda bloqueado. La
  // comparacion es entre dos dias AAAA-MM-DD rellenados con ceros, donde el orden alfabetico y el
  // orden cronologico coinciden.
  if (venc <= diaHoy) {
    return 'vencido';
  }
  const limiteVerde = sumarMesesADia(diaHoy, umbralVerdeMeses);
  const limiteAmarillo = sumarMesesADia(diaHoy, umbralAmarilloMeses);
  if (limiteVerde === null || limiteAmarillo === null) {
    return 'sin-vencimiento';
  }
  // Vigente solo si falta estrictamente mas que el umbral verde.
  if (venc > limiteVerde) {
    return 'vigente';
  }
  // Alerta entre el umbral amarillo (excluido) y el verde (incluido): a los seis meses exactos,
  // alerta.
  if (venc > limiteAmarillo) {
    return 'alerta';
  }
  // Critico: el tiempo restante positivo hasta el umbral amarillo incluido: a los tres meses
  // exactos, critico.
  return 'critico';
}

// Dias que faltan para el vencimiento, contados en el calendario de la institucion. Negativo si ya
// vencio, cero si vence hoy, null si el producto no tiene fecha de vencimiento o si no se pudo
// establecer que dia es hoy.
export function diasHastaVencimiento(
  fechaVencimiento: string | null | undefined,
  hoy: DiaIso | null | undefined,
): number | null {
  if (!fechaVencimiento) {
    return null;
  }
  const venc = aDia(fechaVencimiento);
  const diaHoy = hoy ? aDia(hoy) : null;
  if (venc === null || diaHoy === null) {
    return null;
  }
  return diasEntre(diaHoy, venc);
}

// Texto breve de los dias restantes para acompanar al chip donde el espacio lo permita (R17,
// numeral 21). Devuelve null si el producto no tiene vencimiento.
export function textoDiasVencimiento(dias: number | null): string | null {
  if (dias === null) {
    return null;
  }
  if (dias < 0) {
    const n = Math.abs(dias);
    return `Venció hace ${n} ${n === 1 ? 'día' : 'días'}`;
  }
  if (dias === 0) {
    return 'Vence hoy';
  }
  return `Faltan ${dias} ${dias === 1 ? 'día' : 'días'}`;
}
