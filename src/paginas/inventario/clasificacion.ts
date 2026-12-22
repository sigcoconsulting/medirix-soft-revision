import type { ClasificacionLinea, LineaToma, TomaListado } from '../../api/toma';
import { estaBloqueado, tipoQueBloquea, type MapaBloqueos } from '../../dominio/bloqueos';
import { motivoDelBloqueo } from '../../dominio/solicitudes';

// Decisiones de presentacion de la toma de inventario fisico (Paso 15, M10). Vive aparte de la
// pantalla por una sola razon: para poderla probar. No importa ningun componente ni el cliente de
// la base, de modo que una prueba puede ejercitarla con filas escritas a mano.
//
// LO QUE AQUI NO SE DECIDE, Y ES LA MITAD IMPORTANTE. La clasificacion de cada linea -sin
// diferencia, faltante, sobrante, pendiente de conteo-, la diferencia contra la fotografia y la
// marca de «linea desactualizada» NO se calculan aqui: llegan resueltas de la base
// (vw_toma_inventario_linea, migracion 0042). Este modulo solo decide como se NOMBRAN y que hace la
// pantalla con ellas. Si clasificara por su cuenta habria dos definiciones de la misma
// clasificacion -la de la base, que es la que queda escrita en el documento y la que lee un
// auditor, y la del navegador- y pueden separarse sin que nadie lo note (asuntos P18 y P29).

// ===================================================================================
// Como se nombra cada clasificacion
// ===================================================================================
// EL ESTADO NUNCA SE COMUNICA SOLO CON COLOR (regla R17, numeral 21): cada clasificacion lleva su
// palabra, y el color la acompana.
export type ColorClasificacion = 'verde' | 'amarillo' | 'rojo' | 'info' | 'gris';

export interface MetaClasificacion {
  etiqueta: string;
  color: ColorClasificacion;
}

// LA PALABRA DE LA CLASIFICACION, QUE SE MIDE CONTRA LA FOTOGRAFIA. La trae resuelta la base en la
// columna «clasificacion» de vw_toma_inventario_linea y es la que pide el criterio 1 de la ficha
// M10: la diferencia que el operario firma se mide contra lo que el sistema decia tener cuando
// empezo a contar. Aqui solo se nombra.
//
// NINGUNA DE ESTAS PALABRAS HABLA DEL AJUSTE, Y ESO ES DELIBERADO desde el 2026-11-20. Ver la nota
// de metaDeLinea, que es quien decide si la etiqueta puede prometer un ajuste.
export const META_CLASIFICACION: Record<ClasificacionLinea, MetaClasificacion> = {
  sin_diferencia: { etiqueta: 'Sin diferencia', color: 'gris' },
  faltante: { etiqueta: 'Faltante', color: 'rojo' },
  sobrante: { etiqueta: 'Sobrante', color: 'amarillo' },
  pendiente: { etiqueta: 'Pendiente de conteo', color: 'info' },
};

// LA ETIQUETA COMPLETA DE UNA LINEA: la palabra de la clasificacion y, SOLO CUANDO ES CIERTO, el
// anuncio de que va a generar un ajuste.
//
// NOTA DE IMPLEMENTACION. 2026-11-20. Paso 15. Corrige un defecto que el propietario encontro en el
// recorrido manual y que es de la misma familia del asunto P35: LA PANTALLA AFIRMABA UN HECHO FALSO.
// La etiqueta de «faltante» y «sobrante» venia escrita en el mapa anterior como «Faltante, genera
// ajuste», de modo que la promesa del ajuste quedaba atada a la CLASIFICACION, que se mide contra la
// fotografia, mientras que el ajuste que la base escribe se calcula contra el SALDO VIGENTE. Cuando
// las dos cifras se separan -y se separan sin que la linea quede desactualizada, porque la marca de
// agua se graba al contar- la etiqueta mentia. Caso medido por el propietario: fotografia 30, una
// salida de 10 deja el saldo del sistema en 20, el operario recuenta 20; la linea mostraba
// diferencia -10, «Ajuste: 0» y la etiqueta «Faltante, genera ajuste». No se iba a generar ningun
// ajuste, porque el ajuste es cero.
//
// LA REGLA QUE IMPONE ESTA FUNCION, en los dos sentidos: la etiqueta NO afirma que se genera un
// ajuste cuando el ajuste previsto es cero, y NO lo niega cuando no es cero. Lo segundo importa
// tanto como lo primero: una linea clasificada «sin diferencia» contra la fotografia puede tener un
// ajuste real -el estante coincide con la fotografia pero el saldo del sistema se movio durante la
// toma- y una etiqueta que dijera solo «Sin diferencia» ocultaria un movimiento que el grabado SI va
// a escribir. En ese caso la etiqueta lo dice y el color lo acompana, porque un distintivo gris que
// anuncia un ajuste se contradice a si mismo.
//
// LA CIFRA LA DA LA BASE, no este modulo: «ajuste_previsto» de vw_toma_inventario_linea es conteo
// menos saldo vigente, el MISMO calculo que grabar_toma_inventario aplica al escribir. De ese modo
// no existen dos definiciones del ajuste, que es la condicion del numeral 7 del CLAUDE.md.
export function metaDeLinea(linea: LineaToma): MetaClasificacion {
  const base = META_CLASIFICACION[linea.clasificacion];
  // Una linea sin contar no anuncia nada: todavia no hay conteo del que derivar un ajuste, y
  // ajuste_previsto es nulo por eso mismo.
  if (linea.clasificacion === 'pendiente') {
    return base;
  }
  const ajuste = linea.ajuste_previsto;
  const generaAjuste = ajuste !== null && ajuste !== 0;
  if (!generaAjuste) {
    return base;
  }
  return {
    etiqueta: `${base.etiqueta}, genera ajuste`,
    // El color sigue a la clasificacion mientras esa palabra ya sea una advertencia; cuando la
    // clasificacion dice «sin diferencia» pero el ajuste no es cero, el color lo toma del ajuste
    // para no dibujar un distintivo neutro sobre un anuncio que no lo es.
    color:
      linea.clasificacion === 'sin_diferencia' ? colorDiferencia(ajuste) : base.color,
  };
}

// La maqueta escribe la diferencia con signo explicito en el sobrante («+5») y con el menos en el
// faltante («-3»), y deja el cero sin signo. Una linea sin contar no muestra cero: muestra una raya,
// porque cero es un conteo valido y confundirlos es el error que este modulo evita en todas partes.
export function textoDiferencia(diferencia: number | null): string {
  if (diferencia === null) {
    return '—';
  }
  if (diferencia > 0) {
    return `+${diferencia}`;
  }
  return String(diferencia);
}

// Color del numero de la diferencia. El numero NO es la unica senal: la columna de clasificacion
// dice la palabra al lado.
export function colorDiferencia(diferencia: number | null): ColorClasificacion {
  if (diferencia === null || diferencia === 0) {
    return 'gris';
  }
  return diferencia < 0 ? 'rojo' : 'amarillo';
}

// ===================================================================================
// Avance del conteo
// ===================================================================================
// El rotulo de la maqueta («154 de 196, 79 %»). Se redondea al entero: una cifra con decimales en un
// avance de conteo no aporta nada y la maqueta no los muestra. Con cero lineas no se afirma un
// porcentaje -no existe-, se dice que no hay lineas.
export function textoAvance(toma: TomaListado): string {
  if (toma.lineas_total === 0) {
    return 'Sin líneas por contar';
  }
  const contadas = toma.lineas_total - toma.lineas_pendientes;
  const porcentaje = Math.round((contadas / toma.lineas_total) * 100);
  return `${contadas} de ${toma.lineas_total}, ${porcentaje} %`;
}

// ===================================================================================
// Lo que impide grabar, anticipado en la pantalla
// ===================================================================================
// ESTA FUNCION NO ES LA BARRERA Y CONVIENE DECIRLO DE FRENTE. La barrera son los CINCO rechazos de
// grabar_toma_inventario (supabase/funciones/0012): MDVAL por toma sin lineas, MDVAL por lineas
// pendientes, MDBLQ por balde con tramite pendiente, MDTOM por linea desactualizada y MDVAL por
// sobrante sobre un balde sin historia viva o sin fecha de vencimiento. Esto es la comodidad del
// numeral 5: anticipar en pantalla lo que la base va a rechazar, para que el operario no pierda el
// trabajo al pulsar el boton.
//
// EL QUINTO NO SE ANTICIPA AQUI, Y SE DICE POR QUE: solo puede ocurrir si el unico documento que
// sostenia el balde se anula DURANTE la toma, y para juzgarlo haria falta repetir en el navegador el
// predicado de historia viva de la base, que es la segunda definicion que este modulo evita en todas
// partes. Cuando ocurra, el mensaje de la base nombra el lote y dice que hacer. Lo anticipado son
// los cuatro primeros.
//
// Y ES COMODIDAD EN UN SENTIDO Y NO EN EL OTRO. Si esta lista sale vacia y la base rechaza igual, el
// operario ve el mensaje de la base, que nombra el obstaculo concreto: molesto pero correcto. Lo que
// NO puede pasar es lo contrario -que la pantalla ofrezca grabar y la base rechace sin que nada lo
// anticipara-, y por eso los cuatro obstaculos se miran con los MISMOS datos que la base usa:
// las cifras del resumen vienen de la vista y el bloqueo por tramite viene de
// baldes_bloqueados_por_solicitud.
//
// EL BLOQUEO POR TRAMITE SE PREGUNTA A LA BASE, NO SE DEDUCE DE LA TABLA DE SOLICITUDES. Es el
// numeral 17 y la leccion que costo dos hallazgos del Paso 14: la politica de solicitud_aprobacion
// deja ver a cada usuario UNICAMENTE sus propias solicitudes, de modo que una pantalla que leyera esa
// tabla no veria el bloqueo creado por otra persona -que es casi siempre el caso peligroso- y
// ofreceria grabar una toma que la base va a rechazar con MDBLQ. El mapa lo entrega
// src/api/bloqueos.ts a partir de la funcion de la base.
//
// UN MAPA NULO SIGNIFICA «NO SE SABE» Y NO SE INVENTA UN OBSTACULO: el filtro deja pasar, porque
// ocultar sin saber es peor, y la pantalla muestra AVISO_BLOQUEOS_NO_VERIFICADOS para que un rechazo
// posterior de la base no parezca arbitrario. Es la misma decision de src/dominio/bloqueos.ts.
export function obstaculosParaGrabar(
  toma: TomaListado,
  lineas: LineaToma[],
  bloqueos: MapaBloqueos | null | undefined,
): string[] {
  const motivos: string[] = [];

  if (toma.lineas_total === 0) {
    motivos.push(
      'La toma no tiene ninguna línea, de modo que no hay nada que grabar. El almacén no tenía ' +
        'existencia al iniciarla.',
    );
    return motivos;
  }

  if (toma.lineas_pendientes > 0) {
    motivos.push(
      `Faltan ${toma.lineas_pendientes} de ${toma.lineas_total} líneas por contar. Si un estante ` +
        'está vacío, registre cero: cero es un conteo válido y distinto de «pendiente de conteo».',
    );
  }

  if (toma.lineas_desactualizadas > 0) {
    motivos.push(
      `${toma.lineas_desactualizadas} línea(s) se movieron después de contarse y exigen reconteo. ` +
        'Están marcadas en la tabla.',
    );
  }

  const bloqueadas = lineas.filter((l) =>
    estaBloqueado(bloqueos, l.producto_codigo, l.lote, toma.almacen_codigo),
  );
  for (const l of bloqueadas) {
    // La frase del tramite la compone motivoDelBloqueo, que es la MISMA que usan las otras cinco
    // pantallas que ofrecen lotes: el operario lee la misma redaccion en todas y no una por
    // pantalla. Un tipo nulo no se inventa: la frase dice «trámite de aprobación en curso».
    const tipo = tipoQueBloquea(bloqueos, l.producto_codigo, l.lote, toma.almacen_codigo);
    motivos.push(
      `El lote ${l.lote ?? 'sin lote'} del producto ${l.producto_codigo}: ` +
        `${motivoDelBloqueo(tipo)}. Pida al responsable técnico que lo decida antes de grabar.`,
    );
  }

  return motivos;
}

// ===================================================================================
// El texto del bloque «Efecto al grabar la toma»
// ===================================================================================
// DERIVADO DEL COMPORTAMIENTO REAL, como exige la decision D6, y no copiado de la maqueta. Cada
// frase corresponde a algo que la base hace de verdad y que una prueba demuestra:
//   * «genera los movimientos de ajuste que igualan la existencia real»: grabar_toma_inventario
//     calcula el ajuste como conteo menos saldo vigente, de modo que el saldo queda exactamente
//     igual al conteo (criterio 3 de la ficha M10).
//   * «las líneas sin diferencia no generan ningún movimiento»: criterio 4 de la ficha.
//   * «no requieren aprobación adicional»: regla R13, excepcion; no se crea ninguna solicitud, y la
//     prueba M09-11 lo demuestra contando las solicitudes creadas, que son cero.
//   * «consecutivo propio, responsable, fecha y detalle de diferencias»: es lo que el numeral 19
//     exige que conste, y es lo que el documento de la serie TI- guarda.
// Si manana la base dejara de hacer alguna de las cuatro, este texto quedaria afirmando un hecho que
// no ocurre, que es la clase de defecto de los asuntos P34 y P35. Por eso vive aqui, junto a las
// pruebas que lo sostienen, y no escrito a mano dentro del JSX.
//
// LA SEGUNDA FRASE SE PRECISO EL 2026-11-20, por la misma razon que la etiqueta de metaDeLinea, y
// hubo que precisarla DOS VECES el mismo dia, lo cual vale la pena dejar escrito.
// Decia originalmente «las líneas sin diferencia no generan ningún movimiento»: cierto, pero da a
// entender que son las UNICAS que no lo generan, y no lo son. La primera correccion escribio que las
// de ajuste cero «son tanto las que no tienen diferencia contra la fotografía como aquellas cuya
// diferencia ya quedó cubierta», y la auditoria de interfaz la delato: esa enumeracion afirma que una
// linea sin diferencia contra la fotografia tiene ajuste cero, y es FALSO en el caso que metaDeLinea
// acaba de aprender a distinguir -fotografia 100, conteo 100, saldo vigente 85, ajuste +15-. Dos
// textos de la misma pantalla se contradecian: el distintivo decia «Sin diferencia, genera ajuste» y
// el bloque de efecto decia que no generaba nada.
// LA REDACCION DEFINITIVA NO ENUMERA CASOS: declara la regla que la base aplica -una linea mueve
// existencia cuando su ajuste contra el saldo vigente no es cero, y eso no es lo mismo que tener
// diferencia contra la fotografia- y deja que el operario la aplique a lo que ve. Enumerar casos fue
// el error las dos veces.
export const EFECTO_AL_GRABAR =
  'Al grabar, el sistema genera los movimientos de ajuste que igualan la existencia del sistema ' +
  'al conteo físico: el saldo de cada lote queda exactamente en lo contado. Las líneas cuyo ' +
  'ajuste resulta cero no generan ningún movimiento, y ese ajuste se mide contra el saldo que el ' +
  'sistema tiene al grabar, no contra la fotografía del inicio: una línea puede tener diferencia ' +
  'contra la fotografía y no mover nada, y puede no tenerla y sí moverlo.';

// ===================================================================================
// La advertencia de que el ajuste no va a ser la diferencia contada
// ===================================================================================
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. La agrego la auditoria del paso, que encontro el
// hueco: la pantalla previsualizaba la diferencia contra la FOTOGRAFIA y la base aplica el ajuste
// contra el SALDO VIGENTE. Un movimiento ocurrido ENTRE la fotografia y el conteo no deja la linea
// desactualizada -la marca de agua se guarda al contar, de modo que ese movimiento es anterior y
// MDTOM no lo ve, con razon- pero si cambia el saldo. Caso medido: fotografia 100, entra una
// recepcion de 734, el operario cuenta 100; la pantalla decia «Sin diferencia» y el grabado iba a
// escribir una salida de 734.
//
// NO IMPIDE GRABAR, Y ESO ES DELIBERADO: el ajuste de la base es el correcto -el estante tiene 100 y
// el sistema debe decir 100- y bloquear seria inventar una regla que el propietario no fijo. Lo que
// hacia falta es que el lider LO VEA antes de grabar, porque estos ajustes no pasan por aprobacion
// dual y el es la unica revision que hay.
//
// LAS DOS CIFRAS LAS DA LA BASE (ajuste_previsto y diferencia_calculada de vw_toma_inventario_linea);
// aqui solo se redactan.
export function advertenciasDeAjuste(lineas: LineaToma[]): string[] {
  return lineas
    .filter((l) => l.ajuste_difiere)
    .map(
      (l) =>
        `El lote ${l.lote ?? 'sin lote'} del producto ${l.producto_codigo}: se contaron ` +
        `${l.conteo_fisico} y la diferencia contra la fotografía es ` +
        `${textoDiferencia(l.diferencia_calculada)}, pero el saldo del sistema cambió durante la ` +
        `toma y el ajuste que se va a aplicar es ${textoDiferencia(l.ajuste_previsto)}. El conteo ` +
        `es el correcto: revise el movimiento en el kardex antes de grabar.`,
    );
}

// ===================================================================================
// La fila «Unidades que se van a ajustar» del resumen de diferencias
// ===================================================================================
// NOTA DE IMPLEMENTACION. 2026-11-20. Paso 15. Misma correccion que la etiqueta, aplicada al
// resumen. La fila ya existia y mostraba la cifra correcta -unidades_ajuste, que la vista suma
// contra el saldo vigente-, pero la dibujaba SIEMPRE en rojo y sin decir nada, de modo que en el
// caso del propietario el resumen anunciaba «Unidades que se van a ajustar: 0» en rojo de alarma,
// que es una cifra cierta leida como lo contrario de lo que dice. Esta funcion redacta la aclaracion
// y la pantalla toma el color de la cifra con colorDiferencia, como hace la columna de diferencia.
//
// SE DEVUELVE NULO CUANDO LAS DOS CIFRAS COINCIDEN, que es el caso normal: nada se movio durante la
// toma, la fila no se dibuja y no hay nada que aclarar.
//
// LA DECISION SE TOMA LINEA POR LINEA Y NO CON EL AGREGADO, y esa es la correccion del mismo dia.
// La primera version de esta funcion decidia con «unidades_ajuste === 0» que el grabado no iba a
// mover ninguna existencia, y la auditoria de interfaz la delato por reincidir en el defecto que
// venia a corregir: «unidades_ajuste» es la SUMA CON SIGNO de los ajustes previstos, de modo que dos
// lineas con ajuste +5 y -5 suman cero y el grabado escribe DOS movimientos. La base decide linea por
// linea -omite la linea cuyo propio ajuste es cero, nunca por el total- y por eso esta funcion recibe
// las lineas y cuenta cuantas van a moverse. Un agregado no determina lo que la base va a escribir, y
// afirmarlo a partir de el es la clase de defecto de los asuntos P34 y P35.
export function notaDeUnidadesPorAjustar(
  toma: TomaListado,
  lineas: LineaToma[],
): string | null {
  if (toma.unidades_ajuste === toma.unidades_netas) {
    return null;
  }
  const conAjuste = lineas.filter(
    (l) => l.ajuste_previsto !== null && l.ajuste_previsto !== 0,
  ).length;

  if (conAjuste === 0) {
    return (
      'El conteo coincide con el saldo que el sistema tiene ahora, de modo que el grabado no va a ' +
      'mover ninguna existencia: la diferencia contada se explica por movimientos registrados ' +
      'durante la toma. Revíselos en el kardex antes de grabar.'
    );
  }
  if (toma.unidades_ajuste === 0) {
    // El total es cero porque los ajustes se compensan, pero cada linea se ajusta por separado.
    return (
      `El total es cero porque los ajustes de las líneas se compensan entre sí, pero el grabado sí ` +
      `va a escribir movimientos: son ${conAjuste} línea(s) con ajuste distinto de cero. El total ` +
      'no dice cuántas existencias se mueven; mírelo línea por línea.'
    );
  }
  return (
    'Las unidades contadas se miden contra la fotografía del inicio y las que se van a ajustar ' +
    `contra el saldo que el sistema tiene ahora. El grabado va a mover ${conAjuste} línea(s): ` +
    'la segunda cifra es su efecto neto.'
  );
}

export const POR_QUE_SIN_APROBACION_DUAL =
  'Estos ajustes no requieren aprobación adicional, porque el conteo físico firmado es el soporte ' +
  'documental: la toma queda registrada como documento con consecutivo propio, responsable, fecha ' +
  'y detalle de diferencias. En el kardex los movimientos aparecen identificados como ajuste por ' +
  'toma de inventario, distinguibles de un ajuste aprobado.';
