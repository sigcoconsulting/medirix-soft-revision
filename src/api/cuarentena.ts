import { cliente } from './cliente';
import type { MotivoRetencion } from './traslado';

// Lecturas y escrituras del modulo de cuarentena (Paso 13, M08).
//
// ESTA CAPA NO ESCRIBE EN NINGUNA TABLA DE MOVIMIENTO. La solicitud de liberacion se crea invocando
// solicitar_liberacion_cuarentena, la decision se toma invocando decidir_solicitud y la devolucion
// al proveedor se graba invocando registrar_devolucion_proveedor. documento, documento_linea,
// movimiento_kardex y solicitud_aprobacion estan cerradas a escritura directa por las politicas de
// la base (CLAUDE.md, numeral critico 4): si esta capa intentara insertar o actualizar una fila, la
// base la rechazaria con 42501.
//
// LA CUARENTENA NO ES UN ESTADO ALMACENADO. Las existencias retenidas se leen de vw_cuarentena, que
// deriva de vw_saldo filtrando por almacenes de tipo cuarentena (regla innegociable 7, decision D1).
// Esta capa no suma movimientos ni mantiene bandera alguna.
//
// El inventario no se valoriza: ninguna estructura de este archivo transporta valor (regla
// innegociable 9).

// ===================================================================================
// Existencias retenidas
// ===================================================================================
export interface ExistenciaRetenida {
  producto_codigo: string;
  producto_descripcion: string;
  categoria: string;
  unidad_base: string | null;
  lote: string | null;
  fecha_vencimiento: string | null;
  almacen_codigo: string;
  almacen_nombre: string | null;
  cantidad: number;
  documento_origen: string | null;
  documento_origen_tipo: string | null;
  clase_ingreso: string | null;
  fecha_ingreso: string | null;
  motivo_retencion: MotivoRetencion | null;
  justificacion_retencion: string | null;
  // Dias cumplidos en cuarentena, calculados en la base con la zona horaria institucional
  // (decision D10). Nulo cuando no se pudo ubicar el movimiento de ingreso.
  dias_permanencia: number | null;
  // Consecutivo de la solicitud de aprobacion pendiente sobre el balde, o nulo.
  solicitud_pendiente: string | null;
}

export async function listarExistenciasRetenidas(): Promise<ExistenciaRetenida[]> {
  const { data, error } = await cliente
    .from('vw_cuarentena')
    .select(
      'producto_codigo, producto_descripcion, categoria, unidad_base, lote, fecha_vencimiento, almacen_codigo, almacen_nombre, cantidad, documento_origen, documento_origen_tipo, clase_ingreso, fecha_ingreso, motivo_retencion, justificacion_retencion, dias_permanencia, solicitud_pendiente',
    )
    .order('producto_codigo');
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as Record<string, unknown>[]).map((f) => ({
    producto_codigo: f.producto_codigo as string,
    producto_descripcion: f.producto_descripcion as string,
    categoria: f.categoria as string,
    unidad_base: (f.unidad_base as string | null) ?? null,
    lote: (f.lote as string | null) ?? null,
    fecha_vencimiento: (f.fecha_vencimiento as string | null) ?? null,
    almacen_codigo: f.almacen_codigo as string,
    almacen_nombre: (f.almacen_nombre as string | null) ?? null,
    cantidad: Number(f.cantidad ?? 0),
    documento_origen: (f.documento_origen as string | null) ?? null,
    documento_origen_tipo: (f.documento_origen_tipo as string | null) ?? null,
    clase_ingreso: (f.clase_ingreso as string | null) ?? null,
    fecha_ingreso: (f.fecha_ingreso as string | null) ?? null,
    motivo_retencion: (f.motivo_retencion as MotivoRetencion | null) ?? null,
    justificacion_retencion: (f.justificacion_retencion as string | null) ?? null,
    dias_permanencia: f.dias_permanencia == null ? null : Number(f.dias_permanencia),
    solicitud_pendiente: (f.solicitud_pendiente as string | null) ?? null,
  }));
}

// ===================================================================================
// Liberaciones ya ejecutadas
// ===================================================================================
// `del_mes_actual` lo resuelve la base con la zona horaria de la institucion (decision D10). La
// pantalla NO vuelve a decidir a que mes pertenece una liberacion con el calendario del equipo del
// operario: ese calculo tiene una sola fuente y esta en vw_cuarentena_liberacion.
export interface LiberacionEjecutada {
  documento: string;
  fecha_documento: string;
  fecha_registro: string;
  almacen_origen: string;
  almacen_origen_nombre: string | null;
  almacen_destino: string;
  almacen_destino_nombre: string | null;
  numero_linea: number;
  producto_codigo: string;
  producto_descripcion: string;
  lote: string | null;
  fecha_vencimiento: string | null;
  cantidad: number;
  responsable_id: string | null;
  mes_institucional: string;
  del_mes_actual: boolean;
}

export async function listarLiberaciones(): Promise<LiberacionEjecutada[]> {
  const { data, error } = await cliente
    .from('vw_cuarentena_liberacion')
    .select(
      'documento, fecha_documento, fecha_registro, almacen_origen, almacen_origen_nombre, almacen_destino, almacen_destino_nombre, numero_linea, producto_codigo, producto_descripcion, lote, fecha_vencimiento, cantidad, responsable_id, mes_institucional, del_mes_actual',
    )
    .order('fecha_registro', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as Record<string, unknown>[]).map((f) => ({
    documento: f.documento as string,
    fecha_documento: f.fecha_documento as string,
    fecha_registro: f.fecha_registro as string,
    almacen_origen: f.almacen_origen as string,
    almacen_origen_nombre: (f.almacen_origen_nombre as string | null) ?? null,
    almacen_destino: f.almacen_destino as string,
    almacen_destino_nombre: (f.almacen_destino_nombre as string | null) ?? null,
    numero_linea: Number(f.numero_linea),
    producto_codigo: f.producto_codigo as string,
    producto_descripcion: f.producto_descripcion as string,
    lote: (f.lote as string | null) ?? null,
    fecha_vencimiento: (f.fecha_vencimiento as string | null) ?? null,
    cantidad: Number(f.cantidad ?? 0),
    responsable_id: (f.responsable_id as string | null) ?? null,
    mes_institucional: f.mes_institucional as string,
    del_mes_actual: f.del_mes_actual === true,
  }));
}

// ===================================================================================
// Solicitudes de liberacion pendientes
// ===================================================================================
// NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Aqui vivia
// listarSolicitudesLiberacion, que leia solicitud_aprobacion y resolvia a mano el nombre del
// producto, el del almacen y el del solicitante con tres consultas mas. Se ELIMINO por la decision
// D1 de la orden de etapa: la bandeja de aprobaciones y esta pantalla leen ahora la MISMA vista,
// vw_solicitud_aprobacion (migracion 0038), a traves de listarPendientesPorTipo de
// src/api/solicitudes.ts, que trae esos tres nombres resueltos por la base junto con el saldo del
// balde y los minutos en espera. Dos consultas distintas para la misma bandeja eran dos sitios
// donde una columna podia quedarse atras.
//
// decidirSolicitud y su tipo DecisionLiberacion tambien se eliminaron de aqui: la decision la toma
// el componente compartido src/componentes/solicitudes/DialogoDecision.tsx, que invoca la misma
// funcion de la base. La orden de etapa lo pide de forma expresa: en ningun caso quedan dos
// implementaciones del dialogo de decision.

// ===================================================================================
// Escrituras, todas por funcion de la base
// ===================================================================================
export interface DatosSolicitudLiberacion {
  producto_codigo: string;
  lote: string | null;
  almacen_codigo: string;
  cantidad: number;
  motivo: string;
}

export async function solicitarLiberacion(
  datos: DatosSolicitudLiberacion,
): Promise<string> {
  const { data, error } = await cliente.rpc('solicitar_liberacion_cuarentena', {
    p_datos: datos,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}

export interface CabeceraDevolucion {
  almacen_origen: string;
  proveedor_id: string;
  justificacion: string;
  fecha_documento: string | null;
}

export interface LineaDevolucion {
  producto_codigo: string;
  lote: string | null;
  cantidad: number;
}

export async function registrarDevolucion(
  cabecera: CabeceraDevolucion,
  lineas: LineaDevolucion[],
): Promise<string> {
  const { data, error } = await cliente.rpc('registrar_devolucion_proveedor', {
    p_cabecera: cabecera,
    p_lineas: lineas,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}
