import { cliente } from './cliente';
import { mapaNombresSolos } from './nombresUsuario';
import { listarBaldesBloqueados as listarBaldesBloqueadosEnLaBase } from './bloqueos';

// Lecturas y escritura del modulo de traslados entre almacenes (Paso 13, M08).
//
// ESTA CAPA NO ESCRIBE EN NINGUNA TABLA. documento, documento_linea y movimiento_kardex estan
// cerradas a escritura directa por las politicas de la base: el traslado se graba invocando la
// funcion registrar_traslado, que verifica sesion y permiso (traslados/crear), valida los dos
// almacenes, bloquea el saldo del lote y escribe cabecera, lineas y los DOS movimientos en una sola
// transaccion (CLAUDE.md, numeral critico 4). Si esta capa intentara insertar una fila, la base la
// rechazaria con 42501.
//
// El inventario no se valoriza: ninguna estructura de este archivo transporta valor unitario ni
// total (regla innegociable 9).

export type MotivoRetencion =
  | 'no_conformidad_tecnica'
  | 'alerta_sanitaria'
  | 'recall_proveedor'
  | 'registro_sanitario_no_vigente'
  | 'otro';

// Los cinco valores que admite la base (restriccion ck_motivo_retencion_valores, migracion 0034).
// La lista se repite aqui para poblar el selector; la barrera es la restriccion, no este arreglo.
export const MOTIVOS_RETENCION: MotivoRetencion[] = [
  'no_conformidad_tecnica',
  'alerta_sanitaria',
  'recall_proveedor',
  'registro_sanitario_no_vigente',
  'otro',
];

// ===================================================================================
// Listado de traslados
// ===================================================================================
// Trae los traslados y las devoluciones al proveedor, que es lo que muestra el bloque "Traslados
// recientes" de la maqueta. Se leen de documento directamente y no de una vista nueva: no hay nada
// que derivar ni agregar, solo cabeceras con el conteo de sus lineas, de modo que una vista seria
// una capa sin contenido propio. El conteo de lineas se resuelve con una segunda consulta por
// documento_consecutivo, igual que hace la capa de recepcion.
export interface TrasladoListado {
  consecutivo: string;
  tipo: 'traslado' | 'devolucion';
  fecha_documento: string;
  fecha_registro: string;
  almacen_origen: string | null;
  almacen_origen_nombre: string | null;
  almacen_destino: string | null;
  almacen_destino_nombre: string | null;
  proveedor_id: string | null;
  proveedor_nombre: string | null;
  justificacion: string | null;
  estado: string;
  responsable_id: string | null;
  responsable_nombre: string | null;
  numero_lineas: number;
  // Motivo acotado de la retencion, cuando el traslado llevo existencia a cuarentena. Vive en la
  // linea (migracion 0034); como todas las lineas de un traslado comparten destino, comparten
  // motivo, y aqui se expone el de la primera linea que lo declare.
  motivo_retencion: MotivoRetencion | null;
}

export async function listarTraslados(): Promise<TrasladoListado[]> {
  const { data, error } = await cliente
    .from('documento')
    .select(
      'consecutivo, tipo, fecha_documento, fecha_registro, almacen_origen, almacen_destino, proveedor_id, justificacion, estado, usuario_id',
    )
    .in('tipo', ['traslado', 'devolucion'])
    .order('fecha_registro', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  const cabeceras = (data ?? []) as Record<string, unknown>[];
  if (cabeceras.length === 0) {
    return [];
  }
  const consecutivos = cabeceras.map((c) => c.consecutivo as string);

  const { data: lineas, error: errLineas } = await cliente
    .from('documento_linea')
    .select('documento_consecutivo, numero_linea, motivo_retencion')
    .in('documento_consecutivo', consecutivos)
    .order('numero_linea');
  if (errLineas) {
    throw new Error(errLineas.message);
  }
  const conteoPorDoc = new Map<string, number>();
  const motivoPorDoc = new Map<string, MotivoRetencion>();
  for (const l of (lineas ?? []) as Record<string, unknown>[]) {
    const doc = l.documento_consecutivo as string;
    conteoPorDoc.set(doc, (conteoPorDoc.get(doc) ?? 0) + 1);
    const motivo = (l.motivo_retencion as MotivoRetencion | null) ?? null;
    if (motivo && !motivoPorDoc.has(doc)) {
      motivoPorDoc.set(doc, motivo);
    }
  }

  const { data: almacenes } = await cliente.from('almacen').select('codigo, nombre');
  const nombrePorAlmacen = new Map<string, string>();
  for (const a of (almacenes ?? []) as { codigo: string; nombre: string }[]) {
    nombrePorAlmacen.set(a.codigo, a.nombre);
  }

  const { data: proveedores } = await cliente
    .from('proveedor')
    .select('id, razon_social');
  const nombrePorProveedor = new Map<string, string>();
  for (const p of (proveedores ?? []) as { id: string; razon_social: string }[]) {
    nombrePorProveedor.set(p.id, p.razon_social);
  }

  // EL NOMBRE DEL RESPONSABLE LO RESUELVE LA BASE, NO LA TABLA `usuario` (asunto P48, numeral 7
  // del contrato). La politica de lectura de `usuario` deja ver a cada identidad solo su propia
  // fila, de modo que el mapa que se armaba leyendo la tabla traia UN nombre -el de quien mira- y
  // este listado imprimia un guion en todo documento ajeno. Ver src/api/nombresUsuario.ts.
  const nombrePorUsuario = await mapaNombresSolos(
    cabeceras.map((f) => f.usuario_id as string | null),
  );

  return cabeceras.map((c) => {
    const consecutivo = c.consecutivo as string;
    const origen = (c.almacen_origen as string | null) ?? null;
    const destino = (c.almacen_destino as string | null) ?? null;
    const proveedor = (c.proveedor_id as string | null) ?? null;
    const responsable = (c.usuario_id as string | null) ?? null;
    return {
      consecutivo,
      tipo: c.tipo as 'traslado' | 'devolucion',
      fecha_documento: c.fecha_documento as string,
      fecha_registro: c.fecha_registro as string,
      almacen_origen: origen,
      almacen_origen_nombre: origen ? (nombrePorAlmacen.get(origen) ?? null) : null,
      almacen_destino: destino,
      almacen_destino_nombre: destino ? (nombrePorAlmacen.get(destino) ?? null) : null,
      proveedor_id: proveedor,
      proveedor_nombre: proveedor ? (nombrePorProveedor.get(proveedor) ?? null) : null,
      justificacion: (c.justificacion as string | null) ?? null,
      estado: c.estado as string,
      responsable_id: responsable,
      responsable_nombre: responsable
        ? (nombrePorUsuario.get(responsable) ?? null)
        : null,
      numero_lineas: conteoPorDoc.get(consecutivo) ?? 0,
      motivo_retencion: motivoPorDoc.get(consecutivo) ?? null,
    };
  });
}

// ===================================================================================
// Lotes con saldo en un almacen
// ===================================================================================
// Se lee de vw_saldo, que es la unica definicion del saldo por balde (regla innegociable 7). No se
// suma nada en el navegador.
export interface LoteEnAlmacen {
  producto_codigo: string;
  lote: string | null;
  almacen_codigo: string;
  fecha_vencimiento: string | null;
  saldo: number;
}

export async function listarLotesDeAlmacen(
  almacenCodigo: string,
): Promise<LoteEnAlmacen[]> {
  const { data, error } = await cliente
    .from('vw_saldo')
    .select('producto_codigo, lote, almacen_codigo, fecha_vencimiento, saldo')
    .eq('almacen_codigo', almacenCodigo)
    .gt('saldo', 0);
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as Record<string, unknown>[]).map((f) => ({
    producto_codigo: f.producto_codigo as string,
    lote: (f.lote as string | null) ?? null,
    almacen_codigo: f.almacen_codigo as string,
    fecha_vencimiento: (f.fecha_vencimiento as string | null) ?? null,
    saldo: Number(f.saldo),
  }));
}

// Lotes de un almacen que tienen una solicitud de aprobacion pendiente y por tanto estan
// bloqueados para traslado (regla R13). La clave es `producto|lote`, con cadena vacia cuando el
// lote es nulo. La barrera real es la funcion de la base, que rechaza con MDBLQ; esto solo evita
// ofrecer al operario una linea que la base va a rechazar.
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 14 (M09). Aqui habia una lectura directa de
// solicitud_aprobacion filtrada por estado pendiente, y dejo de servir en ese mismo paso: la
// politica de esa tabla deja ver a cada usuario UNICAMENTE sus propias solicitudes, de modo que el
// bloqueo producido por la solicitud de otra persona era invisible y el formulario ofrecia el lote
// como disponible. Ahora lo responde la base con baldes_bloqueados_por_solicitud, que devuelve el
// balde y el tipo de tramite y nada mas. Ver src/api/bloqueos.ts.
export async function listarBaldesBloqueados(
  almacenCodigo: string,
): Promise<Set<string>> {
  const bloqueados = new Set<string>();
  for (const b of await listarBaldesBloqueadosEnLaBase()) {
    if (b.almacen_codigo === almacenCodigo) {
      bloqueados.add(`${b.producto_codigo}|${b.lote ?? ''}`);
    }
  }
  return bloqueados;
}

// ===================================================================================
// Grabado del traslado
// ===================================================================================
export interface CabeceraTraslado {
  almacen_origen: string;
  almacen_destino: string;
  fecha_documento: string | null;
  justificacion: string | null;
  // Obligatorio solo cuando el almacen de destino es de tipo cuarentena; la base lo exige.
  motivo_retencion: MotivoRetencion | null;
}

export interface LineaTraslado {
  producto_codigo: string;
  lote: string | null;
  cantidad: number;
}

export async function registrarTraslado(
  cabecera: CabeceraTraslado,
  lineas: LineaTraslado[],
): Promise<string> {
  const { data, error } = await cliente.rpc('registrar_traslado', {
    p_cabecera: cabecera,
    p_lineas: lineas,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}
