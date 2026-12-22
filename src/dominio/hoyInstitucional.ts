// EL UNICO LUGAR DE LA INTERFAZ DONDE SE CALCULA QUE DIA ES HOY.
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (toma de inventario, M10), Tarea B de la orden de
// etapa. La forma de la solucion -un solo lugar, alimentado por `hora_servidor` y por el parametro
// `zona_horaria`, con un guardian estatico que impida reincidir- es DECISION DEL PROPIETARIO, tomada
// al cerrar el Paso 14. Cierra el asunto P42 de docs/13.
//
// =========================================================================================
// EL DEFECTO QUE CORRIGE, CON NUMEROS
// =========================================================================================
// La interfaz derivaba «hoy» de dos formas, las dos equivocadas, y las dos en la misma direccion.
//
//   1. EN UTC. `src/api/salida.ts` hacia `new Date(horaServidor).toISOString().slice(0, 10)`. La
//      hora del servidor era la correcta, pero ese metodo la lee en el calendario de Greenwich.
//      Colombia esta cinco horas al oeste: entre las siete de la noche y la medianoche la fecha de
//      Greenwich ya es la de manana, de modo que la pantalla marcaba VENCIDO un lote que vence
//      manana y durante esas cinco horas cada noche impedia un despacho que la institucion SI puede
//      hacer. La base nunca se eludio -juzga con `hoy_institucional()`, que es la que decide-, asi
//      que el efecto era sobrebloqueo en pantalla. Es la clase de defecto que mas desgasta la
//      confianza del operario: le niega una operacion legitima sin explicacion, y a la manana
//      siguiente la misma operacion funciona.
//   2. EN LA ZONA DEL EQUIPO. `aDia` en `src/dominio/semaforo.ts` recibia bien la hora del servidor
//      y la normalizaba a dia con `getFullYear`, `getMonth` y `getDate`, que son los campos de la
//      zona horaria DEL COMPUTADOR del operario. En un equipo mal configurado, o simplemente en otra
//      zona, el limite del dia no era el de la institucion. Y `fechaHoy` en la pantalla de ordenes
//      de pedido derivaba la fecha ENTERAMENTE del reloj del equipo, que la regla innegociable 4
//      excluye de toda decision.
//
// =========================================================================================
// POR QUE EL CALCULO VIVE AQUI Y NO EN CADA PANTALLA
// =========================================================================================
// Eran seis los lugares que comparaban contra «hoy» y cada uno lo derivaba por su cuenta. Escrito
// seis veces, basta que uno se quede atras para que el defecto vuelva en esa pantalla, y vuelva en
// silencio: la pantalla sigue funcionando, solo decide mal cinco horas al dia. Escrito aqui se
// prueba una vez y se usa en los seis. Es el mismo reparto que `src/dominio/bloqueos.ts` (Paso 14)
// y el mismo que `src/dominio/semaforo.ts` hace con la escala de vencimientos.
//
// LOS DOS INSUMOS SON LOS MISMOS QUE USA LA BASE, Y ESO ES EL PUNTO. `hoy_institucional()` de la
// migracion 0029 resuelve el dia aplicando el parametro `zona_horaria` al reloj del servidor. Esta
// funcion hace exactamente eso con los mismos dos datos: la marca que devuelve `hora_servidor` y el
// valor de `zona_horaria` que la sesion ya trae en sus parametros. De modo que la pantalla y la base
// no pueden discrepar sobre que dia es hoy, que es la unica garantia que sirve: la pantalla repite
// las validaciones por comodidad (numeral 5 del CLAUDE.md) y una comodidad que contradice a la
// barrera es peor que no tenerla.
//
// NO HAY RESPALDO AL RELOJ DEL EQUIPO, A PROPOSITO. Si falta la hora del servidor o falta la zona,
// esta funcion devuelve NULO y la pantalla no afirma nada sobre vencimientos: ni «vigente» ni
// «vencido». La alternativa -caer al reloj del equipo cuando falte un dato- reintroduciria el
// defecto exacto que este archivo corrige, y de la peor forma posible: invisible. Es la misma
// decision que el Paso 14 tomo con los parametros que la pantalla no pudo leer (no afirmar una cifra
// que no se sabe) y la misma que la base tomo con `MDZON` (fallar en voz alta antes que adivinar).
//
// POR QUE Intl Y NO ARITMETICA DE HORAS. La diferencia entre una zona y la de Greenwich no es una
// constante: hay husos de media hora y hay horario de verano. Restar cinco horas funcionaria para
// Colombia y quedaria mal para cualquier otro cliente, y MEDIRIX Soft se despliega por institucion
// con su zona declarada en configuracion. `Intl.DateTimeFormat` con `timeZone` resuelve el
// calendario real de esa zona en ese instante, que es lo mismo que hace `at time zone` en la base.

// Dia de calendario en formato AAAA-MM-DD. Es el mismo formato en que la base entrega toda columna
// `date` (fecha_vencimiento, fecha_documento), de modo que una comparacion entre dos valores de este
// tipo es una comparacion de cadenas y no necesita construir ninguna fecha.
export type DiaIso = string;

// Lo que la pantalla dice cuando no puede saber que dia es hoy en la institucion. No se afirma un
// estado de vencimiento sin saber contra que dia se compara.
export const AVISO_SIN_DIA_INSTITUCIONAL =
  'No se pudo establecer la fecha de hoy en la institución, de modo que no se muestra el estado ' +
  'de vencimiento de los lotes. Vuelva a cargar la página y, si persiste, revise que la zona ' +
  'horaria esté declarada en Configuración.';

const FORMATO_DIA = /^\d{4}-\d{2}-\d{2}$/;

// Dia de calendario que la marca de tiempo del servidor tiene EN LA INSTITUCION. Devuelve nulo si
// falta cualquiera de los dos insumos, si la marca no es una fecha valida o si el motor no reconoce
// el nombre de la zona. Nunca devuelve el dia del equipo.
export function diaInstitucional(
  horaServidor: string | null | undefined,
  zonaHoraria: string | null | undefined,
): DiaIso | null {
  if (!horaServidor || !zonaHoraria) {
    return null;
  }
  const instante = new Date(horaServidor);
  if (Number.isNaN(instante.getTime())) {
    return null;
  }
  let partes: Intl.DateTimeFormatPart[];
  try {
    // formatToParts y no format: `format` depende del orden y de los separadores que el idioma
    // imponga, y ese orden cambia con la configuracion del equipo. Las partes vienen rotuladas y se
    // ensamblan aqui, de modo que el resultado no depende del idioma de nadie.
    partes = new Intl.DateTimeFormat('en-US', {
      timeZone: zonaHoraria,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(instante);
  } catch {
    // Zona no reconocida por el motor. La barrera de verdad es el disparador
    // interno.validar_zona_horaria de la migracion 0029, que impide guardarla; aqui solo se evita
    // afirmar un dia inventado.
    return null;
  }
  const buscar = (tipo: string) => partes.find((p) => p.type === tipo)?.value ?? '';
  const anio = buscar('year').padStart(4, '0');
  const mes = buscar('month').padStart(2, '0');
  const dia = buscar('day').padStart(2, '0');
  const resultado = `${anio}-${mes}-${dia}`;
  return FORMATO_DIA.test(resultado) ? resultado : null;
}

// Verdadero si la cadena tiene la forma de un dia de calendario. No comprueba que el dia exista en
// el calendario: eso lo garantiza su origen (una columna `date` de la base o esta misma funcion).
export function esDiaIso(valor: string | null | undefined): boolean {
  return typeof valor === 'string' && FORMATO_DIA.test(valor);
}

// Componentes numericos de un dia, o nulo si la cadena no tiene la forma esperada. Es el unico
// camino por el que el resto del codigo descompone un dia: nadie construye un Date para esto.
export function partesDeDia(
  valor: string | null | undefined,
): { anio: number; mes: number; dia: number } | null {
  if (!esDiaIso(valor)) {
    return null;
  }
  const texto = valor as string;
  return {
    anio: Number(texto.slice(0, 4)),
    mes: Number(texto.slice(5, 7)),
    dia: Number(texto.slice(8, 10)),
  };
}

// Numero de dias desde una referencia fija. Sirve para restar dos dias y para nada mas. Usa Date.UTC
// como ARITMETICA DE CALENDARIO sobre componentes que ya le dieron -no lee ningun reloj y no deriva
// «hoy» de ninguna parte-, que es el mismo uso legitimo que hace `diaSiguiente` en
// src/api/kardex.ts. Greenwich y no la zona local a proposito: alli no hay horario de verano, de
// modo que todos los dias miden exactamente lo mismo y la resta nunca se desvia en una hora.
function numeroDeDia(valor: string): number | null {
  const p = partesDeDia(valor);
  if (!p) {
    return null;
  }
  return Date.UTC(p.anio, p.mes - 1, p.dia) / 86400000;
}

// Dias calendario entre dos dias: positivo si `hasta` es posterior. Nulo si alguno no es un dia.
export function diasEntre(desde: DiaIso, hasta: DiaIso): number | null {
  const a = numeroDeDia(desde);
  const b = numeroDeDia(hasta);
  if (a === null || b === null) {
    return null;
  }
  return b - a;
}

// Suma meses a un dia, conservando el dia del mes cuando el mes destino lo admite y desbordando al
// mes siguiente cuando no (31 de enero mas un mes cae en marzo). Es el mismo comportamiento que
// tenia `setMonth` en la version anterior de la escala de semaforizacion, de modo que la regla de
// limites de R17 no cambia. Nulo si el dia de partida no es un dia.
export function sumarMesesADia(valor: DiaIso, meses: number): DiaIso | null {
  const p = partesDeDia(valor);
  if (!p) {
    return null;
  }
  const d = new Date(Date.UTC(p.anio, p.mes - 1 + meses, p.dia));
  const anio = String(d.getUTCFullYear()).padStart(4, '0');
  const mes = String(d.getUTCMonth() + 1).padStart(2, '0');
  const diaDelMes = String(d.getUTCDate()).padStart(2, '0');
  return `${anio}-${mes}-${diaDelMes}`;
}

// Suma dias a un dia de calendario; con un numero negativo, resta. La aritmetica es en UTC a
// proposito, igual que en el resto de este archivo: construir una fecha local para desplazarla
// introduciria el salto de la hora de verano de la zona del EQUIPO en el calculo de un dia que
// pertenece al calendario de la institucion. Nulo si el dia de partida no es un dia.
//
// La usa el tablero para proponer el periodo por omision -los ultimos noventa dias hasta hoy- sin
// derivarlo del reloj del equipo (asunto P42).
export function sumarDiasADia(valor: DiaIso, dias: number): DiaIso | null {
  const p = partesDeDia(valor);
  if (!p) {
    return null;
  }
  const d = new Date(Date.UTC(p.anio, p.mes - 1, p.dia + dias));
  const anio = String(d.getUTCFullYear()).padStart(4, '0');
  const mes = String(d.getUTCMonth() + 1).padStart(2, '0');
  const diaDelMes = String(d.getUTCDate()).padStart(2, '0');
  return `${anio}-${mes}-${diaDelMes}`;
}
