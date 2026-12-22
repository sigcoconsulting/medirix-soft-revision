// Tabla "Reglas de corrección del inventario" de la maqueta 19_bajas_ajustes.html (Paso 14, M09).
//
// POR QUE ESTE ARCHIVO EXISTE EN LUGAR DE ESCRIBIR LA TABLA EN EL JSX. La maqueta trae esa tabla con
// sus cifras escritas a mano: "mínimo 120 caracteres", "dentro de 30 días calendario
// parametrizables". Copiarlas tal cual habria producido el peor defecto posible en una pantalla que
// explica reglas: una tabla que AFIRMA un plazo que la base ya no aplica, porque el
// superadministrador lo cambio en la configuracion y nadie se acordo de esta pantalla. La tabla se
// compone entonces a partir de la definicion real -los parametros y las series de consecutivo que
// la propia base entrega- y aqui no hay ningun numero ni ninguna etiqueta cableada (decision D11).
//
// De donde sale cada dato:
//   longitud minima del motivo  parametro longitud_minima_motivo, el mismo que leen
//                               solicitar_baja_o_ajuste y solicitar_liberacion_cuarentena para
//                               rechazar con MDR13.
//   plazo de anulacion          parametro plazo_anulacion_dias, el mismo que lee anular_documento
//                               para rechazar con MDR16.
//   series de consecutivo       funcion consecutivos_estado, que es la misma fuente que usa la
//                               pestana de consecutivos de la pantalla de configuracion. No se
//                               escriben los prefijos "SB" y "SA" aqui: se leen del formato que esa
//                               funcion devuelve.
//
// Vive aparte de la pantalla para poderlo probar: no importa ningun componente ni el cliente de la
// base, de modo que una prueba lo ejercita con valores escritos a mano.

export interface ReglaCorreccion {
  clave: string;
  situacion: string;
  procedimiento: string;
}

export interface DatosDeLasReglas {
  // NULO SIGNIFICA "LA CONFIGURACION TODAVIA NO SE PUDO LEER", y entonces la frase se escribe SIN
  // la cifra. No se admite un valor por omision: esta tabla explica las reglas que la base impone,
  // y afirmar "al menos 120 caracteres" cuando el parametro dice otra cosa -o cuando no se pudo
  // leer- es exactamente el defecto que este archivo existe para evitar. Mejor una frase mas vaga
  // y cierta que una precisa y falsa.
  longitudMinimaMotivo: number | null;
  plazoAnulacionDias: number | null;
  // Formato de la serie tal como lo devuelve consecutivos_estado, por ejemplo 'SB-AAAA-NNNNNN'.
  // Nulo cuando la consulta todavia no respondio o cuando esa serie no figura.
  formatoSerieBaja: string | null;
  formatoSerieAjuste: string | null;
}

// Nombre corto de una serie a partir de su formato ('SB-AAAA-NNNNNN' -> 'SB'). Si el formato no
// tiene la forma esperada se devuelve nulo y la frase se arma sin nombrar la serie, antes que
// afirmar un prefijo inventado.
export function prefijoDeSerie(formato: string | null): string | null {
  if (!formato) {
    return null;
  }
  const prefijo = formato.split('-')[0];
  return prefijo && prefijo !== formato ? prefijo : null;
}

export function reglasDeCorreccion(datos: DatosDeLasReglas): ReglaCorreccion[] {
  const sb = prefijoDeSerie(datos.formatoSerieBaja);
  const sa = prefijoDeSerie(datos.formatoSerieAjuste);
  const minimo = datos.longitudMinimaMotivo;
  const plazo = datos.plazoAnulacionDias;
  // Las dos frases se arman con la cifra cuando se conoce y sin ella cuando no.
  const conMinimo =
    minimo === null
      ? 'con la longitud mínima que fije la configuración'
      : `de al menos ${minimo} caracteres`;
  const dias =
    plazo === null
      ? 'el plazo que fije la configuración'
      : plazo === 1
        ? '1 día calendario'
        : `${plazo} días calendario`;

  return [
    {
      clave: 'vencido_deteriorado',
      situacion: 'Producto vencido o deteriorado',
      procedimiento:
        `Baja solicitada con motivo escrito ${conMinimo}` +
        (sb ? `, numerada en la serie ${sb}` : '') +
        ', y aprobada por el responsable técnico o el superadministrador. Quien la solicita no ' +
        'puede aprobarla.',
    },
    {
      clave: 'diferencia_fuera_de_toma',
      situacion: 'Diferencia detectada fuera de una toma',
      procedimiento:
        `Ajuste solicitado con motivo escrito ${conMinimo}` +
        (sa ? `, numerado en la serie ${sa}` : '') +
        ', indicando si la corrección suma o resta existencia, y sujeto a la misma aprobación.',
    },
    {
      clave: 'diferencia_en_conteo',
      situacion: 'Diferencia detectada en conteo físico',
      procedimiento:
        'Ajuste generado por la toma de inventario físico. No requiere aprobación adicional ' +
        'porque el conteo firmado es el soporte, y queda registrado bajo el documento de la toma.',
    },
    {
      clave: 'anulacion_procedente',
      situacion: 'Documento cerrado sin movimiento posterior',
      procedimiento:
        `Anulación por el superadministrador, con justificación obligatoria, dentro de ${dias} ` +
        'contados desde el registro del documento, y solo sobre un documento que haya escrito ' +
        'movimientos. No borra nada: genera un documento de ' +
        'anulación con los movimientos de reversión.',
    },
    {
      clave: 'anulacion_bloqueada',
      situacion: 'Documento cerrado con movimiento posterior',
      procedimiento:
        'La anulación queda bloqueada, porque revertir pisaría una operación más reciente. La ' +
        'corrección se hace por ajuste con aprobación dual.',
    },
  ];
}
