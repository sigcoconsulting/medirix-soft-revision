import type {
  SolicitudAprobacion,
  TipoSolicitud,
  SentidoAjuste,
} from '../api/solicitudes';

// Presentacion y textos del tramite de aprobacion dual (Paso 14, M09). Vive aparte de las pantallas
// por la misma razon que src/paginas/kardex/movimientos.ts: para poderlo probar. De la capa de datos
// importa UNICAMENTE tipos, que se borran al compilar, de modo que este modulo no arrastra el
// cliente de la base ni ningun componente y una prueba puede ejercitarlo con filas escritas a mano.
//
// AQUI NO SE CALCULA NINGUNA CANTIDAD NI NINGUNA FECHA. El saldo llega calculado de vw_saldo a
// traves de la vista, y los minutos en espera los resuelve la BASE con su reloj (regla innegociable
// 4, decision D10). Este modulo solo da formato a lo que ya viene decidido.
//
// NINGUN ESTADO SE COMUNICA SOLO CON COLOR (regla R17): cada etiqueta de aqui es texto, y los chips
// que la usan llevan ademas su icono.

// ===================================================================================
// Etiquetas del tipo de solicitud
// ===================================================================================
// El tipo y el sentido van JUNTOS en una sola etiqueta, y eso es deliberado. Un ajuste de entrada y
// uno de salida son dos hechos opuestos -uno suma existencia y el otro la retira- y la maqueta los
// rotula a los dos como "Ajuste de inventario", de modo que en la bandeja quedarian indistinguibles
// salvo por el signo de la cantidad. Quien aprueba tiene que ver de que lado esta antes de leer la
// cifra.
const ETIQUETA_TIPO: Record<TipoSolicitud, string> = {
  baja_vencimiento: 'Baja por vencimiento',
  baja_deterioro: 'Baja por deterioro',
  ajuste: 'Ajuste de inventario',
  liberacion_cuarentena: 'Liberación de cuarentena',
};

export function etiquetaTipoSolicitud(
  tipo: TipoSolicitud,
  sentido?: SentidoAjuste | null,
): string {
  if (tipo === 'ajuste') {
    if (sentido === 'entrada') {
      return 'Ajuste de entrada';
    }
    if (sentido === 'salida') {
      return 'Ajuste de salida';
    }
  }
  return ETIQUETA_TIPO[tipo] ?? tipo;
}

// ===================================================================================
// Motivo del bloqueo de un balde, para las pantallas que ofrecen lotes
// ===================================================================================
// Lo usan las cinco pantallas que ofrecen lotes para una operacion que el bloqueo impide -salidas,
// traslados, liberacion y devolucion de cuarentena, y el propio formulario de bajas y ajustes-, de
// modo que el operario lea la misma frase en todas y no una redaccion distinta por pantalla.
//
// EL TIPO PUEDE LLEGAR NULO y entonces la frase no lo califica. Eso no es un descuido: la funcion de
// la base devuelve el tipo de la solicitud que bloquea hoy, y si por cualquier motivo no pudiera
// resolverlo, decir "trámite en curso" es cierto, mientras que inventar un tipo seria afirmar cual
// es el trámite sin saberlo.
export function motivoDelBloqueo(tipo: TipoSolicitud | null): string {
  if (tipo === null) {
    return 'Trámite de aprobación en curso, pendiente de decisión';
  }
  return `${etiquetaTipoSolicitud(tipo)} pendiente de aprobación`;
}

// ===================================================================================
// Cantidad y unidad, presentadas como dato
// ===================================================================================
// POR QUE NO SE CONCATENA EL NUMERO CON EL NOMBRE DE LA UNIDAD. Escribir `${cantidad} ${unidad}`
// produce "5 tableta", que es lo que el propietario encontro en el dialogo de decision. Y no se
// puede arreglar pluralizando: las unidades de medida de este dominio no se pluralizan igual -"5
// tabletas" pero "5 mL", "5 g"- y una tabla de plurales escrita a mano seria una lista cableada de
// unidades, que el numeral 8 prohibe de forma expresa porque las unidades son parametrizables y las
// crea la institucion.
//
// La salida presenta las dos cifras COMO DATO y no como frase: "5 en unidad tableta". Eso es cierto
// para cualquier unidad, presente o futura, y se lee igual de bien en un parrafo. Cuando la unidad
// no se conoce, se dice solo la cantidad, sin inventar "unidades".
export function cantidadEnUnidad(cantidad: number, unidadBase: string | null): string {
  const magnitud = Math.abs(cantidad);
  return unidadBase ? `${magnitud} en unidad ${unidadBase}` : String(magnitud);
}

// ===================================================================================
// Cantidad con su sentido
// ===================================================================================
// La maqueta escribe "+5" para un ajuste que suma y "120" para una baja. Se conserva ese formato y
// se completa el que la maqueta no muestra: el ajuste que resta lleva un menos. El signo NO es la
// unica senal del sentido -la columna de tipo ya dice "Ajuste de entrada" o "Ajuste de salida"-,
// porque un signo solo es demasiado facil de pasar por alto en una tabla.
export function cantidadConSentido(
  cantidad: number,
  tipo: TipoSolicitud,
  sentido: SentidoAjuste | null,
): string {
  const magnitud = Math.abs(cantidad);
  if (tipo !== 'ajuste') {
    return String(magnitud);
  }
  return sentido === 'salida' ? `-${magnitud}` : `+${magnitud}`;
}

// ===================================================================================
// Tiempo en espera
// ===================================================================================
// Recibe los MINUTOS que calculo la base y los escribe en dias y horas (decision D10). Esta funcion
// no mira el reloj del equipo en ninguna parte: si lo hiciera, un computador con la hora corrida
// mostraria "3 dias" sobre una solicitud de esta manana.
//
// Por debajo de una hora se dice en minutos, y no "0 horas", porque la bandeja se mira sobre todo el
// mismo dia en que llega la solicitud.
export function formatearEspera(minutos: number): string {
  const total = Math.max(0, Math.floor(minutos));
  if (total < 60) {
    return total === 1 ? '1 minuto' : `${total} minutos`;
  }
  const horasTotales = Math.floor(total / 60);
  if (horasTotales < 24) {
    return horasTotales === 1 ? '1 hora' : `${horasTotales} horas`;
  }
  const dias = Math.floor(horasTotales / 24);
  const horas = horasTotales % 24;
  const textoDias = dias === 1 ? '1 día' : `${dias} días`;
  if (horas === 0) {
    return textoDias;
  }
  return `${textoDias} ${horas === 1 ? '1 hora' : `${horas} horas`}`;
}

// ===================================================================================
// Que ocurre al aprobar y que ocurre al rechazar
// ===================================================================================
// El dialogo de decision de la maqueta 07 lleva un parrafo que explica el efecto de cada opcion. Ese
// texto NO se escribe a mano en la pantalla: se deriva aqui del tipo y del sentido de la solicitud,
// que es lo que determina lo que la funcion de la base va a hacer de verdad. Si se escribiera a mano
// diria lo mismo para una baja y para un ajuste de entrada, y para el segundo seria falso: no retira
// nada, suma.
//
// Lo que estas frases afirman corresponde, una por una, a lo que hace decidir_solicitud
// (supabase/funciones/0011): al aprobar genera el documento con su consecutivo, escribe el
// movimiento con la clase y el sentido que corresponden, deja el usuario y la marca del SERVIDOR, y
// libera el bloqueo por el solo hecho de que la solicitud deja de estar pendiente; al rechazar no
// toca el inventario, libera el bloqueo y archiva la solicitud con su motivo de rechazo.
export interface EfectoDeLaDecision {
  alAprobar: string;
  alRechazar: string;
}

export function efectoDeLaDecision(
  s: Pick<
    SolicitudAprobacion,
    | 'tipo'
    | 'sentido_efectivo'
    | 'cantidad'
    | 'unidad_base'
    | 'almacen_nombre'
    | 'almacen_codigo'
  >,
): EfectoDeLaDecision {
  // La cantidad y la unidad van como DATO y no concatenadas en una frase (ver cantidadEnUnidad):
  // `${cantidad} ${unidad}` producia "5 tableta", y pluralizar a mano obligaria a una lista cableada
  // de unidades, que son parametrizables.
  const unidades = cantidadEnUnidad(s.cantidad, s.unidad_base);
  const almacen = s.almacen_nombre ?? s.almacen_codigo;

  let alAprobar: string;
  if (s.tipo === 'liberacion_cuarentena') {
    alAprobar =
      `Al aprobar, el sistema traslada ${unidades} del almacén de cuarentena ${almacen} al ` +
      'almacén general que usted indique, con su usuario y la fecha y hora del servidor. El lote ' +
      'queda entonces disponible para despacho, salvo que a esa fecha ya esté vencido: el bloqueo ' +
      'por vencimiento sigue rigiendo y es independiente de la cuarentena.';
  } else if (s.tipo === 'ajuste' && s.sentido_efectivo === 'entrada') {
    alAprobar =
      `Al aprobar, el sistema genera el documento de ajuste y SUMA ${unidades} al inventario del ` +
      `almacén ${almacen}, con su usuario y la fecha y hora del servidor, y libera el bloqueo ` +
      'del lote.';
  } else if (s.tipo === 'ajuste') {
    alAprobar =
      `Al aprobar, el sistema genera el documento de ajuste y RESTA ${unidades} del inventario ` +
      `del almacén ${almacen}, con su usuario y la fecha y hora del servidor, y libera el ` +
      'bloqueo del lote.';
  } else {
    alAprobar =
      `Al aprobar, el sistema genera el documento de baja y retira ${unidades} del inventario ` +
      `del almacén ${almacen} de forma definitiva, con su usuario y la fecha y hora del ` +
      'servidor, y libera el bloqueo del lote. La baja solo se corrige con un ajuste posterior, ' +
      'que requiere a su vez una nueva aprobación.';
  }

  const alRechazar =
    s.tipo === 'liberacion_cuarentena'
      ? 'Al rechazar, el lote permanece retenido en cuarentena, la existencia no cambia y la ' +
        'solicitud queda archivada con su motivo de rechazo, visible en el histórico.'
      : 'Al rechazar, el lote se libera sin afectar la existencia y la solicitud queda archivada ' +
        'con su motivo de rechazo, visible en el histórico. Ningún registro se borra.';

  return { alAprobar, alRechazar };
}

// ===================================================================================
// Mensaje de confirmacion tras registrar la decision
// ===================================================================================
// POR QUE ESTE TEXTO TAMBIEN SE DERIVA Y NO SE ESCRIBE EN LA PANTALLA. La auditoria de interfaz de
// este paso encontro que el aviso de exito de la bandeja decia, para TODA solicitud rechazada, "el
// lote quedo liberado sin afectar la existencia". Para una liberacion de cuarentena rechazada eso es
// FALSO -el lote sigue retenido- y, peor, contradecia el parrafo que el mismo dialogo acababa de
// mostrar dos segundos antes. Un texto escrito a mano en la pantalla que decide sobre existencia se
// desalinea del efecto real en cuanto aparece un tipo nuevo; derivado del tipo, no puede.
export function mensajeDeLaDecision(
  s: Pick<SolicitudAprobacion, 'tipo' | 'consecutivo'>,
  aprobada: boolean,
  resultado: string,
): string {
  if (!aprobada) {
    return s.tipo === 'liberacion_cuarentena'
      ? `Solicitud ${resultado} rechazada. El lote permanece retenido en cuarentena, la existencia no cambia y la solicitud queda archivada con su motivo de rechazo.`
      : `Solicitud ${resultado} rechazada. El lote quedó liberado del trámite sin afectar la existencia y la solicitud queda archivada con su motivo de rechazo.`;
  }
  if (s.tipo === 'liberacion_cuarentena') {
    return `Liberación aprobada. Se generó el documento ${resultado}: el producto salió del almacén de cuarentena al almacén general indicado.`;
  }
  // La preposicion va dentro de la frase y no se compone con el articulo aparte: "de" + "el ajuste"
  // produce "de el ajuste", que es lo que una prueba de este modulo detecto.
  const hecho = s.tipo === 'ajuste' ? 'del ajuste' : 'de la baja';
  return `Solicitud aprobada. Se generó el documento ${resultado} con el movimiento ${hecho} en el kardex, y el lote quedó liberado del trámite.`;
}

// ===================================================================================
// Estado de la solicitud, para el chip
// ===================================================================================
// Devuelve el texto y el color. El texto es lo que comunica; el color solo acompaña (regla R17). La
// solicitud decidida dice ademas QUIEN decidio, que es la mitad probatoria del tramite: una
// aprobacion sin responsable visible no sirve ante un auditor.
export function textoEstadoSolicitud(
  s: Pick<SolicitudAprobacion, 'estado' | 'decisor_nombre'>,
): string {
  if (s.estado === 'pendiente') {
    return 'Pendiente de aprobación';
  }
  const verbo = s.estado === 'aprobada' ? 'Aprobada' : 'Rechazada';
  return s.decisor_nombre ? `${verbo} por ${s.decisor_nombre}` : verbo;
}
