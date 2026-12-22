import { cliente } from './cliente';

// Lecturas y escrituras del tramite de aprobacion dual: bajas, ajustes y la decision de todas las
// solicitudes (Paso 14, M09).
//
// ESTA CAPA NO ESCRIBE EN NINGUNA TABLA. La solicitud se crea invocando solicitar_baja_o_ajuste y la
// decision se toma invocando decidir_solicitud. solicitud_aprobacion, documento, documento_linea y
// movimiento_kardex estan cerradas a escritura directa por las politicas de la base (CLAUDE.md,
// numeral critico 4): si esta capa intentara insertar o actualizar una fila, la base la rechazaria
// con 42501. La prueba M09-21 del banco lo demuestra para las cuatro operaciones.
//
// QUIEN VE QUE NO LO DECIDE ESTA CAPA. Las consultas de abajo no filtran por usuario: lo hace la
// politica solicitud_aprobacion_lectura, que deja ver a cada quien las solicitudes que creo y, a
// quien tiene solicitudes/decidir, todas. La vista vw_solicitud_aprobacion es security_invoker, de
// modo que hereda ese recorte con la identidad de quien consulta.
//
// NINGUNA CIFRA SE CALCULA AQUI. El saldo del balde llega de vw_saldo a traves de la vista, y los
// minutos que una solicitud lleva esperando los resuelve la base con SU reloj (regla innegociable 4,
// decision D10): esta capa los transporta y la pantalla los formatea.
//
// El inventario no se valoriza: ninguna estructura de este archivo transporta valor (regla
// innegociable 9).

export type TipoSolicitud =
  'baja_vencimiento' | 'baja_deterioro' | 'ajuste' | 'liberacion_cuarentena';

export type EstadoSolicitudAprobacion = 'pendiente' | 'aprobada' | 'rechazada';

export type SentidoAjuste = 'entrada' | 'salida';

export interface SolicitudAprobacion {
  consecutivo: string;
  tipo: TipoSolicitud;
  estado: EstadoSolicitudAprobacion;
  producto_codigo: string;
  producto_descripcion: string;
  categoria: string;
  unidad_base: string | null;
  lote: string | null;
  almacen_codigo: string;
  almacen_nombre: string | null;
  almacen_tipo: string | null;
  // Siempre positiva: el sentido viaja aparte desde la migracion 0036.
  cantidad: number;
  // Sentido del movimiento que producira la aprobacion. Nulo en la liberacion de cuarentena, cuyo
  // efecto es un traslado y no un ajuste.
  sentido_efectivo: SentidoAjuste | null;
  motivo: string;
  solicitante_id: string | null;
  solicitante_nombre: string | null;
  fecha_solicitud: string;
  decisor_id: string | null;
  decisor_nombre: string | null;
  fecha_decision: string | null;
  observacion_decision: string | null;
  motivo_rechazo: string | null;
  documento_generado: string | null;
  // Saldo vigente del balde. Nulo cuando el balde no tiene saldo o cuando la RLS del kardex se lo
  // oculta a quien consulta: la pantalla no lo muestra como cero, porque no es lo mismo.
  saldo_actual: number | null;
  fecha_vencimiento: string | null;
  // Minutos en espera, calculados por la base contra SU reloj (decision D10).
  minutos_espera: number;
}

// Lista de columnas en una sola constante, y no repetida en cada consulta, porque las cuatro
// lecturas de abajo traen exactamente el mismo conjunto y lo unico que cambia entre ellas es el
// filtro. Tiene una consecuencia de tipos que conviene dejar dicha: el cliente de Supabase deduce la
// forma de la fila del LITERAL que recibe en .select(), de modo que al pasarle una constante no
// puede deducirla y tipa el resultado como un error genérico. Por eso las conversiones de abajo
// pasan por `unknown`: el tipo real lo impone aSolicitud, columna por columna.
const COLUMNAS =
  'consecutivo, tipo, estado, producto_codigo, producto_descripcion, categoria, unidad_base, ' +
  'lote, almacen_codigo, almacen_nombre, almacen_tipo, cantidad, sentido_efectivo, motivo, ' +
  'solicitante_id, solicitante_nombre, fecha_solicitud, decisor_id, decisor_nombre, ' +
  'fecha_decision, observacion_decision, motivo_rechazo, documento_generado, saldo_actual, ' +
  'fecha_vencimiento, minutos_espera';

function aSolicitud(f: Record<string, unknown>): SolicitudAprobacion {
  return {
    consecutivo: f.consecutivo as string,
    tipo: f.tipo as TipoSolicitud,
    estado: f.estado as EstadoSolicitudAprobacion,
    producto_codigo: f.producto_codigo as string,
    producto_descripcion: f.producto_descripcion as string,
    categoria: f.categoria as string,
    unidad_base: (f.unidad_base as string | null) ?? null,
    lote: (f.lote as string | null) ?? null,
    almacen_codigo: f.almacen_codigo as string,
    almacen_nombre: (f.almacen_nombre as string | null) ?? null,
    almacen_tipo: (f.almacen_tipo as string | null) ?? null,
    cantidad: Number(f.cantidad ?? 0),
    sentido_efectivo: (f.sentido_efectivo as SentidoAjuste | null) ?? null,
    motivo: f.motivo as string,
    solicitante_id: (f.solicitante_id as string | null) ?? null,
    solicitante_nombre: (f.solicitante_nombre as string | null) ?? null,
    fecha_solicitud: f.fecha_solicitud as string,
    decisor_id: (f.decisor_id as string | null) ?? null,
    decisor_nombre: (f.decisor_nombre as string | null) ?? null,
    fecha_decision: (f.fecha_decision as string | null) ?? null,
    observacion_decision: (f.observacion_decision as string | null) ?? null,
    motivo_rechazo: (f.motivo_rechazo as string | null) ?? null,
    documento_generado: (f.documento_generado as string | null) ?? null,
    saldo_actual: f.saldo_actual == null ? null : Number(f.saldo_actual),
    fecha_vencimiento: (f.fecha_vencimiento as string | null) ?? null,
    minutos_espera: Number(f.minutos_espera ?? 0),
  };
}

// Solicitudes pendientes de decision, de TODOS los tipos: es la bandeja unica de la decision D1.
// Quien no tiene solicitudes/decidir solo vera aqui las suyas, porque asi lo recorta la politica.
export async function listarPendientes(): Promise<SolicitudAprobacion[]> {
  const { data, error } = await cliente
    .from('vw_solicitud_aprobacion')
    .select(COLUMNAS)
    .eq('estado', 'pendiente')
    .order('fecha_solicitud', { ascending: true });
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(aSolicitud);
}

// Solicitudes pendientes de UN tipo. Lo usa la pantalla de cuarentena para su seccion de
// liberaciones pendientes: la bandeja unica las muestra todas y esa pantalla las muestra en su
// contexto, pero las dos leen la MISMA vista y abren el MISMO dialogo de decision (decision D1), de
// modo que no hay dos implementaciones del tramite.
export async function listarPendientesPorTipo(
  tipo: TipoSolicitud,
): Promise<SolicitudAprobacion[]> {
  const { data, error } = await cliente
    .from('vw_solicitud_aprobacion')
    .select(COLUMNAS)
    .eq('estado', 'pendiente')
    .eq('tipo', tipo)
    .order('fecha_solicitud', { ascending: true });
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(aSolicitud);
}

// Solicitudes ya decididas, de la mas reciente a la mas antigua. Alimenta tanto las "Decisiones
// recientes" de la bandeja como el historial "Mis solicitudes" de la pantalla de bajas: es la misma
// consulta porque la politica ya decide que filas ve cada quien.
export async function listarDecididas(): Promise<SolicitudAprobacion[]> {
  const { data, error } = await cliente
    .from('vw_solicitud_aprobacion')
    .select(COLUMNAS)
    .neq('estado', 'pendiente')
    .order('fecha_decision', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(aSolicitud);
}

// Todas las solicitudes visibles para quien consulta, en cualquier estado. Es lo que necesita el
// historial de la pantalla de bajas, que muestra las pendientes y las decididas en una sola tabla,
// como la maqueta 19.
export async function listarSolicitudes(): Promise<SolicitudAprobacion[]> {
  const { data, error } = await cliente
    .from('vw_solicitud_aprobacion')
    .select(COLUMNAS)
    .order('fecha_solicitud', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(aSolicitud);
}

// ===================================================================================
// Escrituras, todas por funcion de la base
// ===================================================================================
export interface DatosSolicitudBajaAjuste {
  tipo: 'baja_vencimiento' | 'baja_deterioro' | 'ajuste';
  producto_codigo: string;
  lote: string | null;
  almacen_codigo: string;
  // Siempre positiva. El sentido NO se expresa con el signo (decision D2, migracion 0036): la base
  // rechaza con MDVAL una cantidad que no sea positiva.
  cantidad: number;
  // Obligatorio y solo admitido cuando el tipo es ajuste. La base lo exige con MDVAL.
  sentido?: SentidoAjuste;
  motivo: string;
}

export async function solicitarBajaOAjuste(
  datos: DatosSolicitudBajaAjuste,
): Promise<string> {
  const { data, error } = await cliente.rpc('solicitar_baja_o_ajuste', {
    p_datos: datos,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}

export interface Decision {
  aprobar: boolean;
  // Obligatorio al aprobar una liberacion de cuarentena, y solo entonces: es el almacen general al
  // que entra el producto liberado. La base valida que exista, este activo y sea de tipo general.
  almacen_destino?: string;
  observacion_decision?: string;
  // Obligatorio al rechazar. La base lo exige con MDVAL.
  motivo_rechazo?: string;
}

export async function decidirSolicitud(
  consecutivo: string,
  decision: Decision,
): Promise<string> {
  const { data, error } = await cliente.rpc('decidir_solicitud', {
    p_consecutivo: consecutivo,
    p_datos: decision,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}

// ===================================================================================
// Anulacion de documentos
// ===================================================================================
// La anulacion es generica: revierte cualquier documento cerrado que haya escrito movimientos, de
// cualquier tipo (decision D6). La barrera es la base: exige documentos/anular (MDPER), el plazo
// parametrizado y que ningun lote haya tenido movimiento posterior (MDR16). Los textos de esos
// rechazos los compone la base y viajan dentro del error, de modo que la pantalla los muestra tal
// cual y no tiene que adivinarlos (decision D9).
export async function anularDocumento(
  consecutivo: string,
  justificacion: string,
): Promise<string> {
  const { data, error } = await cliente.rpc('anular_documento', {
    p_consecutivo: consecutivo,
    p_datos: { justificacion },
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}
