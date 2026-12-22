import { cliente } from './cliente';

// Lecturas y escrituras de la toma de inventario fisico (Paso 15, M10).
//
// ESTA CAPA NO ESCRIBE EN NINGUNA TABLA, y desde este paso tampoco podria. Hasta el Paso 14 las dos
// tablas de la toma admitian escritura directa -la apertura y la captura del conteo no tocan el
// kardex-, y la orden de etapa del Paso 15 lo cerro: `toma_inventario` y `toma_inventario_linea`
// quedaron en solo lectura para la API (supabase/politicas/0002 y 0003), de modo que si esta capa
// intentara insertar o actualizar una fila la base la rechazaria con 42501. La prueba M10-16 del
// banco lo demuestra para las cuatro operaciones y para cada rol. Las cinco operaciones del ciclo de
// vida se invocan como funciones: iniciar, agregar una linea, registrar el conteo, cancelar y grabar.
//
// NINGUNA CIFRA SE CALCULA AQUI. La clasificacion de cada linea -sin diferencia, faltante, sobrante,
// pendiente de conteo-, la diferencia contra la fotografia, el saldo vigente del balde, el resumen
// de diferencias y la marca de «linea desactualizada» llegan resueltos de la base
// (vw_toma_inventario, vw_toma_inventario_linea y vw_toma_movimiento_posterior, migracion 0042).
// Esta capa los transporta y la pantalla los presenta. El motivo no es de rendimiento: si la
// pantalla clasificara por su cuenta existirian DOS definiciones de la misma clasificacion -la de la
// base, que es la que queda escrita en el documento y la que lee un auditor, y la del navegador- y
// pueden separarse con el tiempo sin que nadie lo note. Es la leccion de los asuntos P18 y P29.
//
// QUIEN VE QUE NO LO DECIDE ESTA CAPA. Las consultas de abajo no filtran por usuario ni por almacen:
// lo hace la politica toma_inventario_lectura, que deja ver las tomas de los almacenes asignados, y
// las tres vistas son security_invoker, de modo que heredan ese recorte con la identidad de quien
// consulta.
//
// El inventario no se valoriza: ninguna estructura de este archivo transporta valor (regla
// innegociable 9).

export type EstadoToma = 'en_conteo' | 'cerrada' | 'cancelada';

export type ClasificacionLinea = 'pendiente' | 'sin_diferencia' | 'faltante' | 'sobrante';

export interface TomaListado {
  id: number;
  almacen_codigo: string;
  almacen_nombre: string | null;
  almacen_tipo: string | null;
  nombre: string | null;
  estado: EstadoToma;
  fecha_inicio: string;
  fecha_cierre: string | null;
  responsable_id: string | null;
  responsable_nombre: string | null;
  grabada_por: string | null;
  grabada_por_nombre: string | null;
  cancelada_en: string | null;
  cancelada_por: string | null;
  cancelada_por_nombre: string | null;
  motivo_cancelacion: string | null;
  // Id maximo del kardex al iniciar. La pantalla no lo muestra; existe para que el aviso de
  // movimientos posteriores tenga una referencia que explicar.
  marca_kardex: number;
  // Documento de la serie TI- que nacio al grabar. Nulo en una toma abierta y en una cancelada.
  documento_consecutivo: string | null;
  lineas_total: number;
  lineas_pendientes: number;
  lineas_sin_diferencia: number;
  lineas_faltante: number;
  lineas_sobrante: number;
  // Lineas contadas cuyo balde se movio despues del conteo. Mientras sea mayor que cero, la base
  // rechaza el grabado con MDTOM.
  lineas_desactualizadas: number;
  // Lineas cuyo AJUSTE REAL no coincide con la diferencia contada, porque el balde se movio entre la
  // fotografia y el conteo. No impiden grabar -el ajuste de la base sigue siendo el correcto- pero la
  // pantalla tiene que advertirlo: sin esto el lider aprobaria un ajuste de otra magnitud que la que
  // ve. Lo encontro la auditoria del Paso 15.
  lineas_ajuste_distinto: number;
  // Suma de las diferencias de las lineas contadas, contra la FOTOGRAFIA. Es lo que el operario
  // conto. Puede ser negativa.
  unidades_netas: number;
  // Suma de los ajustes que el grabado va a aplicar DE VERDAD, contra el saldo vigente. Coincide con
  // unidades_netas mientras nada se mueva durante la toma.
  unidades_ajuste: number;
}

export interface LineaToma {
  id: number;
  toma_id: number;
  almacen_codigo: string;
  toma_estado: EstadoToma;
  producto_codigo: string;
  producto_descripcion: string;
  categoria: string;
  unidad_base: string | null;
  lote: string | null;
  // Vencimiento congelado al tomar la fotografia. Nulo en el insumo, que no lleva fecha.
  fecha_vencimiento: string | null;
  saldo_teorico: number;
  conteo_fisico: number | null;
  // Diferencia y ajuste que el grabado dejo escritos. Nulos mientras la toma esta abierta.
  diferencia: number | null;
  ajuste_aplicado: number | null;
  contado_por: string | null;
  contado_por_nombre: string | null;
  contado_en: string | null;
  marca_kardex_linea: number | null;
  // Saldo vigente del balde, tomado de vw_saldo. Nulo cuando el balde no tiene saldo; la pantalla
  // no lo muestra como cero, porque no es lo mismo.
  saldo_actual: number | null;
  // Diferencia contra la fotografia, recalculada al leer. Nula mientras la linea no se cuenta.
  diferencia_calculada: number | null;
  clasificacion: ClasificacionLinea;
  // Ajuste que el grabado aplicara en esta linea: conteo menos saldo VIGENTE. Distinto de
  // diferencia_calculada, que se mide contra la fotografia. Nulo mientras la linea no se cuenta.
  ajuste_previsto: number | null;
  // Verdadero cuando las dos cifras no coinciden. Es la senal con la que la pantalla advierte.
  ajuste_difiere: boolean;
  desactualizada: boolean;
}

export interface MovimientoPosteriorToma {
  toma_id: number;
  documento_consecutivo: string;
  documento_tipo: string | null;
  fecha_documento: string | null;
  movimientos: number;
  primer_movimiento: number;
  primera_fecha_hora: string;
}

const COLUMNAS_TOMA =
  'id, almacen_codigo, almacen_nombre, almacen_tipo, nombre, estado, fecha_inicio, fecha_cierre, ' +
  'responsable_id, responsable_nombre, grabada_por, grabada_por_nombre, cancelada_en, ' +
  'cancelada_por, cancelada_por_nombre, motivo_cancelacion, marca_kardex, documento_consecutivo, ' +
  'lineas_total, lineas_pendientes, lineas_sin_diferencia, lineas_faltante, lineas_sobrante, ' +
  'lineas_desactualizadas, lineas_ajuste_distinto, unidades_netas, unidades_ajuste';

const COLUMNAS_LINEA =
  'id, toma_id, almacen_codigo, toma_estado, producto_codigo, producto_descripcion, categoria, ' +
  'unidad_base, lote, fecha_vencimiento, saldo_teorico, conteo_fisico, diferencia, ' +
  'ajuste_aplicado, contado_por, contado_por_nombre, contado_en, marca_kardex_linea, ' +
  'saldo_actual, diferencia_calculada, clasificacion, ajuste_previsto, ajuste_difiere, ' +
  'desactualizada';

// La lista de columnas vive en una constante y no repetida en cada consulta. Tiene una consecuencia
// de tipos que conviene dejar dicha, la misma que en src/api/solicitudes.ts: el cliente de Supabase
// deduce la forma de la fila del LITERAL que recibe en .select(), de modo que al pasarle una
// constante no puede deducirla. Por eso las conversiones pasan por `unknown` y el tipo real lo
// impone la funcion de mapeo, columna por columna.
function aToma(f: Record<string, unknown>): TomaListado {
  return {
    id: Number(f.id),
    almacen_codigo: f.almacen_codigo as string,
    almacen_nombre: (f.almacen_nombre as string | null) ?? null,
    almacen_tipo: (f.almacen_tipo as string | null) ?? null,
    nombre: (f.nombre as string | null) ?? null,
    estado: f.estado as EstadoToma,
    fecha_inicio: f.fecha_inicio as string,
    fecha_cierre: (f.fecha_cierre as string | null) ?? null,
    responsable_id: (f.responsable_id as string | null) ?? null,
    responsable_nombre: (f.responsable_nombre as string | null) ?? null,
    grabada_por: (f.grabada_por as string | null) ?? null,
    grabada_por_nombre: (f.grabada_por_nombre as string | null) ?? null,
    cancelada_en: (f.cancelada_en as string | null) ?? null,
    cancelada_por: (f.cancelada_por as string | null) ?? null,
    cancelada_por_nombre: (f.cancelada_por_nombre as string | null) ?? null,
    motivo_cancelacion: (f.motivo_cancelacion as string | null) ?? null,
    marca_kardex: Number(f.marca_kardex ?? 0),
    documento_consecutivo: (f.documento_consecutivo as string | null) ?? null,
    lineas_total: Number(f.lineas_total ?? 0),
    lineas_pendientes: Number(f.lineas_pendientes ?? 0),
    lineas_sin_diferencia: Number(f.lineas_sin_diferencia ?? 0),
    lineas_faltante: Number(f.lineas_faltante ?? 0),
    lineas_sobrante: Number(f.lineas_sobrante ?? 0),
    lineas_desactualizadas: Number(f.lineas_desactualizadas ?? 0),
    lineas_ajuste_distinto: Number(f.lineas_ajuste_distinto ?? 0),
    unidades_netas: Number(f.unidades_netas ?? 0),
    unidades_ajuste: Number(f.unidades_ajuste ?? 0),
  };
}

function aLinea(f: Record<string, unknown>): LineaToma {
  return {
    id: Number(f.id),
    toma_id: Number(f.toma_id),
    almacen_codigo: f.almacen_codigo as string,
    toma_estado: f.toma_estado as EstadoToma,
    producto_codigo: f.producto_codigo as string,
    producto_descripcion: f.producto_descripcion as string,
    categoria: f.categoria as string,
    unidad_base: (f.unidad_base as string | null) ?? null,
    lote: (f.lote as string | null) ?? null,
    fecha_vencimiento: (f.fecha_vencimiento as string | null) ?? null,
    saldo_teorico: Number(f.saldo_teorico ?? 0),
    conteo_fisico: f.conteo_fisico == null ? null : Number(f.conteo_fisico),
    diferencia: f.diferencia == null ? null : Number(f.diferencia),
    ajuste_aplicado: f.ajuste_aplicado == null ? null : Number(f.ajuste_aplicado),
    contado_por: (f.contado_por as string | null) ?? null,
    contado_por_nombre: (f.contado_por_nombre as string | null) ?? null,
    contado_en: (f.contado_en as string | null) ?? null,
    marca_kardex_linea:
      f.marca_kardex_linea == null ? null : Number(f.marca_kardex_linea),
    saldo_actual: f.saldo_actual == null ? null : Number(f.saldo_actual),
    diferencia_calculada:
      f.diferencia_calculada == null ? null : Number(f.diferencia_calculada),
    clasificacion: f.clasificacion as ClasificacionLinea,
    ajuste_previsto: f.ajuste_previsto == null ? null : Number(f.ajuste_previsto),
    ajuste_difiere: Boolean(f.ajuste_difiere),
    desactualizada: Boolean(f.desactualizada),
  };
}

// ===================================================================================
// Lecturas
// ===================================================================================

// Tomas visibles para el usuario, de la mas reciente a la mas antigua. No se filtra por estado: el
// listado muestra las abiertas, las cerradas y las canceladas, porque una toma cancelada queda
// visible con su motivo y eso es parte de la decision D1 (nada se borra).
export async function listarTomas(): Promise<TomaListado[]> {
  const { data, error } = await cliente
    .from('vw_toma_inventario')
    .select(COLUMNAS_TOMA)
    .order('fecha_inicio', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(aToma);
}

export async function obtenerToma(id: number): Promise<TomaListado | null> {
  const { data, error } = await cliente
    .from('vw_toma_inventario')
    .select(COLUMNAS_TOMA)
    .eq('id', id)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return data ? aToma(data as unknown as Record<string, unknown>) : null;
}

// Detalle de una toma. El orden es por descripcion del producto y despues por lote, que es el orden
// en que se recorre un estante y el mismo en que se imprime la hoja de conteo: la pantalla y el
// papel tienen que poder leerse en paralelo mientras se cuenta.
export async function listarLineasToma(tomaId: number): Promise<LineaToma[]> {
  const { data, error } = await cliente
    .from('vw_toma_inventario_linea')
    .select(COLUMNAS_LINEA)
    .eq('toma_id', tomaId)
    .order('producto_descripcion', { ascending: true })
    .order('lote', { ascending: true, nullsFirst: true });
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(aLinea);
}

// Documentos que ingresaron movimientos al almacen DESPUES de congelar la fotografia. Es el criterio
// 2 de la ficha M10: la pantalla lo advierte antes de permitir grabar y ofrece revisarlos en el
// kardex. La vista ya se acota a las tomas abiertas, porque en una cerrada el aviso no significa
// nada.
export async function listarMovimientosPosteriores(
  tomaId: number,
): Promise<MovimientoPosteriorToma[]> {
  const { data, error } = await cliente
    .from('vw_toma_movimiento_posterior')
    .select(
      'toma_id, documento_consecutivo, documento_tipo, fecha_documento, movimientos, ' +
        'primer_movimiento, primera_fecha_hora',
    )
    .eq('toma_id', tomaId)
    .order('primer_movimiento', { ascending: true });
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as unknown as Record<string, unknown>[]).map((f) => ({
    toma_id: Number(f.toma_id),
    documento_consecutivo: f.documento_consecutivo as string,
    documento_tipo: (f.documento_tipo as string | null) ?? null,
    fecha_documento: (f.fecha_documento as string | null) ?? null,
    movimientos: Number(f.movimientos ?? 0),
    primer_movimiento: Number(f.primer_movimiento ?? 0),
    primera_fecha_hora: f.primera_fecha_hora as string,
  }));
}

// Baldes que EXISTEN en el kardex de un almacen, para el selector de «agregar línea».
//
// POR QUE SE OFRECE UNA LISTA Y NO UN CAMPO LIBRE DE LOTE. Es el numeral 17: la pantalla no debe
// ofrecer una operacion que la base va a rechazar. Un campo libre deja escribir el numero de un lote
// que nunca entro a ese almacen, y la base lo rechaza -con razon, porque un lote que nunca existio
// no se crea contandolo-, de modo que el operario descubre el limite despues de escribir. La lista
// se arma de vw_kardex, que es security_invoker y por tanto solo trae los almacenes que el usuario
// tiene asignados.
//
// LO QUE ESTA LISTA NO GARANTIZA, Y SE DICE PARA NO PROMETER DE MAS. Trae los baldes con CUALQUIER
// movimiento, que es la condicion debil (la que impone el disparador de la tabla). La condicion
// fuerte -historia VIVA, es decir descartando documentos anulados y movimientos de reversion- la
// comprueba agregar_linea_toma, y un balde cuyos movimientos esten todos anulados aparecera en la
// lista y sera rechazado con su mensaje. Afinar la lista a la condicion fuerte exigiria repetir en
// el navegador el predicado de la base, que es la segunda definicion que este modulo evita en todas
// partes; es preferible ofrecer de mas y que la base explique, que deducir mal.
export async function listarBaldesDelAlmacen(
  almacen: string,
): Promise<{ producto_codigo: string; lote: string | null }[]> {
  const { data, error } = await cliente
    .from('vw_kardex')
    .select('producto_codigo, lote')
    .eq('almacen_codigo', almacen);
  if (error) {
    throw new Error(error.message);
  }
  const vistos = new Map<string, { producto_codigo: string; lote: string | null }>();
  for (const f of (data ?? []) as { producto_codigo: string; lote: string | null }[]) {
    const clave = `${f.producto_codigo}|${f.lote ?? ''}`;
    if (!vistos.has(clave)) {
      vistos.set(clave, { producto_codigo: f.producto_codigo, lote: f.lote ?? null });
    }
  }
  return [...vistos.values()].sort(
    (a, b) =>
      a.producto_codigo.localeCompare(b.producto_codigo) ||
      (a.lote ?? '').localeCompare(b.lote ?? ''),
  );
}

// ===================================================================================
// Escrituras: las cinco son funciones de la base
// ===================================================================================
// El mensaje de error se propaga TAL COMO LO ESCRIBE LA BASE, sin reinterpretarlo. Los textos de
// rechazo de las funciones del modulo nombran el obstaculo concreto -la linea desactualizada y el
// documento que la movio, la solicitud pendiente que bloquea, cuantas lineas faltan por contar- y
// reescribirlos aqui los empobreceria y crearia una segunda redaccion de la misma regla. El codigo
// estable viaja en error.code (MDTOM, MDBLQ, MDVAL, MDPER, MDR08) para lo que la pantalla necesite
// decidir sin leer el texto.

export async function iniciarToma(datos: {
  almacen_codigo: string;
  nombre?: string | null;
}): Promise<number> {
  const { data, error } = await cliente.rpc('iniciar_toma_inventario', {
    p_datos: { almacen_codigo: datos.almacen_codigo, nombre: datos.nombre ?? null },
  });
  if (error) {
    throw new Error(error.message);
  }
  return Number(data);
}

export async function agregarLineaToma(datos: {
  toma_id: number;
  producto_codigo: string;
  lote: string | null;
}): Promise<number> {
  const { data, error } = await cliente.rpc('agregar_linea_toma', {
    p_datos: {
      toma_id: datos.toma_id,
      producto_codigo: datos.producto_codigo,
      lote: datos.lote,
    },
  });
  if (error) {
    throw new Error(error.message);
  }
  return Number(data);
}

// cantidad en NULO deja la linea otra vez pendiente de conteo. No es lo mismo que cero: cero es un
// conteo valido («conte y no habia nada») y nulo significa «todavia no lo he contado».
export async function registrarConteoToma(
  linea: number,
  cantidad: number | null,
): Promise<void> {
  const { error } = await cliente.rpc('registrar_conteo_toma', {
    p_linea: linea,
    p_cantidad: cantidad,
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function cancelarToma(toma: number, motivo: string): Promise<void> {
  const { error } = await cliente.rpc('cancelar_toma_inventario', {
    p_toma: toma,
    p_datos: { motivo },
  });
  if (error) {
    throw new Error(error.message);
  }
}

// Devuelve el consecutivo del documento emitido (serie TI-).
export async function grabarToma(toma: number): Promise<string> {
  const { data, error } = await cliente.rpc('grabar_toma_inventario', {
    p_toma: toma,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}
