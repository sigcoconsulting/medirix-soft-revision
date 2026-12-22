import { cliente } from './cliente';
import type { Categoria } from '../dominio/aplicabilidad';

// =================================================================================================
// CAPA DE DATOS DEL TABLERO DE INDICADORES (M11, Paso 17A)
// =================================================================================================
// ESTA CAPA NO CALCULA NADA. Ni suma, ni promedia, ni decide un semaforo, ni deduce una advertencia.
// Invoca las nueve funciones de lectura de la migracion 0045 y transcribe lo que devuelven. Es la
// decision T1 de la orden de etapa y se desprende del numeral critico 4 del contrato: la interfaz
// conversa directamente con la base con una clave publica que cualquiera lee en el codigo de la
// pagina, de modo que una cifra calculada aqui no seria una regla sino una sugerencia. Si esta capa
// sumara, habria dos definiciones de cada indicador -la de la base y la de la pantalla- y la que un
// auditor leyera en el Excel seria justamente la que nadie prueba.
//
// EL ALCANCE POR ALMACEN TAMPOCO SE DECIDE AQUI. Las funciones de la base se acotan ellas mismas a
// los almacenes asignados al usuario, con el mismo predicado que usan las politicas de fila
// (`almacen_asignado`). Pedir un almacen que no se tiene asignado NO devuelve ceros: la base se
// niega con MDPER, y eso es lo correcto -cero y «no tiene acceso» son hechos distintos-.
//
// LOS NUMEROS LLEGAN COMO CADENA Y SE CONVIERTEN AQUI. PostgREST serializa `numeric` como texto para
// no perder precision, de modo que toda cifra pasa por `aNumero`. Sin eso, `12` y `'12'` se mezclan
// y una comparacion o una suma en la pantalla daria un resultado sorprendente.

// -------------------------------------------------------------------------------------------------
// Filtros, comunes a los cuatro bloques (decision T3)
// -------------------------------------------------------------------------------------------------
// EL MISMO ESTADO SE APLICA A LOS CUATRO BLOQUES. Donde un filtro no tiene sentido para un bloque
// -el area sobre las existencias, el periodo sobre las alertas-, el bloque lo DICE en pantalla y en
// el Excel en lugar de ignorarlo en silencio, y la funcion de la base ni siquiera lo recibe. El
// mapa FILTROS_NO_APLICABLES de abajo es la fuente unica de esos avisos.
export interface FiltrosTablero {
  // Periodo en dias de calendario institucional, AAAA-MM-DD.
  desde: string;
  hasta: string;
  // Codigo de almacen, o cadena vacia para todos los asignados.
  almacen: string;
  // Categoria de producto, o cadena vacia para todas.
  categoria: '' | Categoria;
  // Identificador del area de servicio, o cadena vacia para todas.
  area: string;
}

export type BloqueTablero = 'alertas' | 'existencias' | 'rotacion' | 'desempeno';
export type NombreFiltro = 'periodo' | 'almacen' | 'categoria' | 'area';

// QUE FILTRO NO APLICA A QUE BLOQUE, Y POR QUE. Se declara en un solo sitio porque el mismo dato lo
// necesitan la pantalla (para escribir el aviso junto al bloque) y la exportacion (para escribirlo
// en la hoja). Dos listas separadas divergirian y el Excel afirmaria algo distinto de la pantalla.
export const FILTROS_NO_APLICABLES: Record<
  BloqueTablero,
  Partial<Record<NombreFiltro, string>>
> = {
  alertas: {
    periodo:
      'El periodo no aplica a las alertas: una alerta describe el estado de hoy, no un hecho del periodo. Un lote vencido lo está hoy.',
    area: 'El área aplica solo a las alertas de solicitudes de área; las demás alertas son de existencia y no tienen área.',
    almacen:
      'El almacén no aplica a la alerta de stock mínimo: el mínimo es un atributo del maestro de producto y no se reparte por almacén, de modo que la existencia se mide sobre todos los almacenes asignados. A las demás alertas sí aplica.',
  },
  existencias: {
    periodo:
      'El periodo no aplica a las existencias: la existencia es el estado de hoy, no un hecho del periodo.',
    area: 'El área no aplica a las existencias: un área no tiene existencia, tiene consumo.',
  },
  rotacion: {},
  desempeno: {},
};

function aNumero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

function aNumeroONulo(valor: unknown): number | null {
  if (valor === null || valor === undefined || valor === '') {
    return null;
  }
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function aTextoONulo(valor: unknown): string | null {
  return valor === null || valor === undefined ? null : String(valor);
}

// Argumentos que la base espera. Una cadena vacia viaja como nulo: en SQL «todos» es la ausencia de
// filtro, no una cadena vacia que no coincidiria con ningun codigo.
function nulificar(valor: string): string | null {
  return valor.trim() === '' ? null : valor.trim();
}

async function invocar(nombre: string, argumentos: Record<string, unknown>) {
  const { data, error } = await cliente.rpc(nombre, argumentos);
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as Record<string, unknown>[];
}

// -------------------------------------------------------------------------------------------------
// Encabezado: ultima exportacion y su alerta
// -------------------------------------------------------------------------------------------------
export interface EncabezadoTablero {
  ultima_exportacion: string | null;
  ultima_exportacion_dia: string | null;
  dias_sin_exportar: number | null;
  dias_parametro: number;
  alerta: boolean;
  total_exportaciones: number;
}

export async function obtenerEncabezadoTablero(): Promise<EncabezadoTablero> {
  const filas = await invocar('tablero_encabezado', {});
  const f = filas[0];
  if (!f) {
    // La funcion devuelve siempre una fila. Si no llegara ninguna, se informa el peor caso -no hay
    // exportaciones y la alerta esta activa- en lugar de afirmar que todo esta al dia.
    return {
      ultima_exportacion: null,
      ultima_exportacion_dia: null,
      dias_sin_exportar: null,
      dias_parametro: 0,
      alerta: true,
      total_exportaciones: 0,
    };
  }
  return {
    ultima_exportacion: aTextoONulo(f.ultima_exportacion),
    ultima_exportacion_dia: aTextoONulo(f.ultima_exportacion_dia),
    dias_sin_exportar: aNumeroONulo(f.dias_sin_exportar),
    dias_parametro: aNumero(f.dias_parametro),
    alerta: Boolean(f.alerta),
    total_exportaciones: aNumero(f.total_exportaciones),
  };
}

// -------------------------------------------------------------------------------------------------
// Historico: la advertencia de rotacion no confiable (R19)
// -------------------------------------------------------------------------------------------------
export interface HistoricoTablero {
  primer_movimiento: string | null;
  dias_historico: number | null;
  meses_historico: number | null;
  historico_insuficiente: boolean;
}

export async function obtenerHistoricoTablero(
  filtros: FiltrosTablero,
): Promise<HistoricoTablero> {
  const filas = await invocar('tablero_historico', {
    p_almacen: nulificar(filtros.almacen),
  });
  const f = filas[0];
  if (!f) {
    return {
      primer_movimiento: null,
      dias_historico: null,
      meses_historico: null,
      historico_insuficiente: true,
    };
  }
  return {
    primer_movimiento: aTextoONulo(f.primer_movimiento),
    dias_historico: aNumeroONulo(f.dias_historico),
    meses_historico: aNumeroONulo(f.meses_historico),
    historico_insuficiente: Boolean(f.historico_insuficiente),
  };
}

// -------------------------------------------------------------------------------------------------
// Alertas accionables
// -------------------------------------------------------------------------------------------------
export type TipoAlerta =
  | 'lote_vencido'
  | 'solicitud_pendiente'
  | 'cuarentena'
  | 'por_vencer'
  | 'bajo_minimo'
  | 'solicitud_area';

export type SeveridadAlerta = 'negro' | 'rojo' | 'amarillo' | 'info';

export interface AlertaTablero {
  orden: number;
  tipo: TipoAlerta;
  severidad: SeveridadAlerta;
  producto_codigo: string | null;
  producto_descripcion: string | null;
  categoria: Categoria | null;
  lote: string | null;
  almacen_codigo: string | null;
  almacen_nombre: string | null;
  fecha_vencimiento: string | null;
  dias_restantes: number | null;
  cantidad: number | null;
  unidad_base: string | null;
  detalle: string | null;
  accion: string;
  ruta: string;
  // Contexto que la pantalla de destino sabe recibir. Viene de la base y la pantalla lo convierte en
  // los parametros del enlace; es nulo donde la pantalla de destino no admite contexto, porque un
  // enlace que promete llevar a un registro y no lleva es peor que un enlace pelado.
  contexto: Record<string, string> | null;
}

export async function listarAlertasTablero(
  filtros: FiltrosTablero,
): Promise<AlertaTablero[]> {
  const filas = await invocar('tablero_alertas', {
    p_almacen: nulificar(filtros.almacen),
    p_categoria: nulificar(filtros.categoria),
    p_area: nulificar(filtros.area),
  });
  return filas.map((f) => ({
    orden: aNumero(f.orden),
    tipo: f.tipo as TipoAlerta,
    severidad: f.severidad as SeveridadAlerta,
    producto_codigo: aTextoONulo(f.producto_codigo),
    producto_descripcion: aTextoONulo(f.producto_descripcion),
    categoria: (aTextoONulo(f.categoria) as Categoria | null) ?? null,
    lote: aTextoONulo(f.lote),
    almacen_codigo: aTextoONulo(f.almacen_codigo),
    almacen_nombre: aTextoONulo(f.almacen_nombre),
    fecha_vencimiento: aTextoONulo(f.fecha_vencimiento),
    dias_restantes: aNumeroONulo(f.dias_restantes),
    cantidad: aNumeroONulo(f.cantidad),
    unidad_base: aTextoONulo(f.unidad_base),
    detalle: aTextoONulo(f.detalle),
    accion: String(f.accion ?? ''),
    ruta: String(f.ruta ?? ''),
    contexto: (f.contexto as Record<string, string> | null) ?? null,
  }));
}

// Convierte el contexto que devolvio la base en el destino del enlace. Sin contexto, la ruta sola.
export function enlaceDeAlerta(a: AlertaTablero): string {
  if (!a.contexto) {
    return a.ruta;
  }
  const parametros = new URLSearchParams();
  for (const [clave, valor] of Object.entries(a.contexto)) {
    if (valor !== null && valor !== undefined && String(valor) !== '') {
      parametros.set(clave, String(valor));
    }
  }
  const cadena = parametros.toString();
  return cadena === '' ? a.ruta : `${a.ruta}?${cadena}`;
}

// -------------------------------------------------------------------------------------------------
// Existencias y composicion
// -------------------------------------------------------------------------------------------------
export type DimensionExistencias = 'total' | 'categoria' | 'almacen' | 'vencimiento';

export interface FilaExistencias {
  dimension: DimensionExistencias;
  clave: string;
  etiqueta: string;
  unidad_base: string;
  unidades: number;
  referencias: number;
  lotes: number;
}

export async function listarExistenciasTablero(
  filtros: FiltrosTablero,
): Promise<FilaExistencias[]> {
  const filas = await invocar('tablero_existencias', {
    p_almacen: nulificar(filtros.almacen),
    p_categoria: nulificar(filtros.categoria),
  });
  return filas.map((f) => ({
    dimension: f.dimension as DimensionExistencias,
    clave: String(f.clave ?? ''),
    etiqueta: String(f.etiqueta ?? ''),
    unidad_base: String(f.unidad_base ?? ''),
    unidades: aNumero(f.unidades),
    referencias: aNumero(f.referencias),
    lotes: aNumero(f.lotes),
  }));
}

export interface FilaInmovilizado {
  producto_codigo: string;
  producto_descripcion: string;
  categoria: Categoria;
  lote: string | null;
  almacen_codigo: string;
  almacen_nombre: string;
  saldo: number;
  unidad_base: string;
  fecha_ultima_salida: string | null;
  fecha_primera_entrada: string | null;
  dias_sin_salida: number;
  dias_parametro: number;
}

export async function listarInmovilizadoTablero(
  filtros: FiltrosTablero,
): Promise<FilaInmovilizado[]> {
  const filas = await invocar('tablero_inmovilizado', {
    p_almacen: nulificar(filtros.almacen),
    p_categoria: nulificar(filtros.categoria),
  });
  return filas.map((f) => ({
    producto_codigo: String(f.producto_codigo ?? ''),
    producto_descripcion: String(f.producto_descripcion ?? ''),
    categoria: f.categoria as Categoria,
    lote: aTextoONulo(f.lote),
    almacen_codigo: String(f.almacen_codigo ?? ''),
    almacen_nombre: String(f.almacen_nombre ?? ''),
    saldo: aNumero(f.saldo),
    unidad_base: String(f.unidad_base ?? ''),
    fecha_ultima_salida: aTextoONulo(f.fecha_ultima_salida),
    fecha_primera_entrada: aTextoONulo(f.fecha_primera_entrada),
    dias_sin_salida: aNumero(f.dias_sin_salida),
    dias_parametro: aNumero(f.dias_parametro),
  }));
}

// -------------------------------------------------------------------------------------------------
// Rotacion y consumo
// -------------------------------------------------------------------------------------------------
export interface FilaRotacion {
  producto_codigo: string;
  producto_descripcion: string;
  categoria: Categoria;
  unidad_base: string;
  consumo: number;
  consumo_diario: number;
  saldo: number;
  // Nulo cuando no hubo consumo en el periodo. NO es cero ni infinito: no es calculable, y la
  // pantalla escribe «Sin consumo en el periodo» en lugar de un numero inventado.
  cobertura_dias: number | null;
  sin_consumo: boolean;
  dias_periodo: number;
}

export async function listarRotacionTablero(
  filtros: FiltrosTablero,
): Promise<FilaRotacion[]> {
  const filas = await invocar('tablero_rotacion', {
    p_desde: filtros.desde,
    p_hasta: filtros.hasta,
    p_almacen: nulificar(filtros.almacen),
    p_categoria: nulificar(filtros.categoria),
    p_area: nulificar(filtros.area),
  });
  return filas.map((f) => ({
    producto_codigo: String(f.producto_codigo ?? ''),
    producto_descripcion: String(f.producto_descripcion ?? ''),
    categoria: f.categoria as Categoria,
    unidad_base: String(f.unidad_base ?? ''),
    consumo: aNumero(f.consumo),
    consumo_diario: aNumero(f.consumo_diario),
    saldo: aNumero(f.saldo),
    cobertura_dias: aNumeroONulo(f.cobertura_dias),
    sin_consumo: Boolean(f.sin_consumo),
    dias_periodo: aNumero(f.dias_periodo),
  }));
}

export interface FilaConsumoArea {
  area_id: string | null;
  area_nombre: string;
  unidad_base: string;
  consumo: number;
  referencias: number;
}

export async function listarConsumoPorAreaTablero(
  filtros: FiltrosTablero,
): Promise<FilaConsumoArea[]> {
  const filas = await invocar('tablero_consumo_por_area', {
    p_desde: filtros.desde,
    p_hasta: filtros.hasta,
    p_almacen: nulificar(filtros.almacen),
    p_categoria: nulificar(filtros.categoria),
    p_area: nulificar(filtros.area),
  });
  return filas.map((f) => ({
    area_id: aTextoONulo(f.area_id),
    area_nombre: String(f.area_nombre ?? ''),
    unidad_base: String(f.unidad_base ?? ''),
    consumo: aNumero(f.consumo),
    referencias: aNumero(f.referencias),
  }));
}

export interface FilaTendencia {
  mes: string;
  unidad_base: string;
  consumo: number;
  referencias: number;
}

export async function listarTendenciaConsumoTablero(
  filtros: FiltrosTablero,
): Promise<FilaTendencia[]> {
  const filas = await invocar('tablero_tendencia_consumo', {
    p_desde: filtros.desde,
    p_hasta: filtros.hasta,
    p_almacen: nulificar(filtros.almacen),
    p_categoria: nulificar(filtros.categoria),
    p_area: nulificar(filtros.area),
  });
  return filas.map((f) => ({
    mes: String(f.mes ?? ''),
    unidad_base: String(f.unidad_base ?? ''),
    consumo: aNumero(f.consumo),
    referencias: aNumero(f.referencias),
  }));
}

// -------------------------------------------------------------------------------------------------
// Desempeno del proceso
// -------------------------------------------------------------------------------------------------
export type FormatoIndicador = 'porcentaje' | 'dias' | 'unidades' | 'conteo';

export interface FilaDesempeno {
  orden: number;
  indicador: string;
  etiqueta: string;
  unidad_base: string | null;
  valor: number | null;
  numerador: number | null;
  denominador: number | null;
  formato: FormatoIndicador;
  // Falso significa que el indicador NO SE PUDO MEDIR porque su denominador esta vacio, y entonces
  // `nota` dice por que. La pantalla escribe ese motivo en lugar de un cero: «cero por ciento de
  // cumplimiento» y «ninguna orden declaro fecha de entrega» son hechos distintos.
  aplicable: boolean;
  nota: string | null;
}

export async function listarDesempenoTablero(
  filtros: FiltrosTablero,
): Promise<FilaDesempeno[]> {
  const filas = await invocar('tablero_desempeno', {
    p_desde: filtros.desde,
    p_hasta: filtros.hasta,
    p_almacen: nulificar(filtros.almacen),
    p_categoria: nulificar(filtros.categoria),
    p_area: nulificar(filtros.area),
  });
  return filas
    .map((f) => ({
      orden: aNumero(f.orden),
      indicador: String(f.indicador ?? ''),
      etiqueta: String(f.etiqueta ?? ''),
      unidad_base: aTextoONulo(f.unidad_base),
      valor: aNumeroONulo(f.valor),
      numerador: aNumeroONulo(f.numerador),
      denominador: aNumeroONulo(f.denominador),
      formato: f.formato as FormatoIndicador,
      aplicable: Boolean(f.aplicable),
      nota: aTextoONulo(f.nota),
    }))
    .sort(
      (a, b) =>
        a.orden - b.orden || (a.unidad_base ?? '').localeCompare(b.unidad_base ?? ''),
    );
}
