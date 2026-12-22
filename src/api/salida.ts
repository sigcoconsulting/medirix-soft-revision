import { cliente } from './cliente';
import { mapaNombresSolos } from './nombresUsuario';
import type { DiaIso } from '../dominio/hoyInstitucional';
import { mapaBaldesBloqueados } from './bloqueos';
import { claveBalde } from '../dominio/bloqueos';
import { motivoDelBloqueo } from '../dominio/solicitudes';

// Lecturas y escritura del modulo de salidas y acta de entrega (Paso 12, M07).
//
// ESTA CAPA NO ESCRIBE EN NINGUNA TABLA. documento, documento_linea, movimiento_kardex, solicitud
// y solicitud_linea estan cerradas a escritura directa por las politicas de la base: el acta se
// graba invocando la funcion registrar_salida, que verifica sesion y permiso (salidas/crear),
// valida el area de destino, aplica FEFO, bloquea saldos y escribe cabecera, lineas, movimientos
// y solicitud en una sola transaccion (CLAUDE.md, numeral critico 4). Si esta capa intentara
// insertar una fila, la base la rechazaria con 42501.
//
// El inventario no se valoriza: ninguna estructura de este archivo transporta valor unitario ni
// total (regla innegociable 9).

export type EstadoSolicitud = 'abierta' | 'parcial' | 'atendida' | 'cerrada';

export type EstadoDocumento = 'borrador' | 'cerrada' | 'anulada';

// ===================================================================================
// Listado de actas de entrega
// ===================================================================================
export interface ActaEntregaListado {
  consecutivo: string;
  fecha_documento: string;
  fecha_registro: string;
  almacen_origen: string;
  almacen_nombre: string | null;
  area_id: string;
  area_nombre: string | null;
  persona_solicita: string | null;
  fecha_solicitud: string | null;
  estado_solicitud: EstadoSolicitud | null;
  estado: EstadoDocumento;
  responsable_id: string;
  responsable_nombre: string | null;
  numero_lineas: number;
  total_solicitado: number;
  total_entregado: number;
}

export async function listarActasEntrega(): Promise<ActaEntregaListado[]> {
  const { data, error } = await cliente
    .from('vw_acta_entrega')
    .select(
      'consecutivo, fecha_documento, fecha_registro, almacen_origen, almacen_nombre, area_id, area_nombre, persona_solicita, fecha_solicitud, estado_solicitud, estado, responsable_id, numero_lineas, total_solicitado, total_entregado',
    )
    .order('consecutivo', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  const filas = (data ?? []) as Record<string, unknown>[];

  // EL NOMBRE DEL RESPONSABLE LO RESUELVE LA BASE, NO LA TABLA `usuario` (asunto P48, numeral 7
  // del contrato). La politica de lectura de `usuario` deja ver a cada identidad solo su propia
  // fila, de modo que el mapa que se armaba leyendo la tabla traia UN nombre -el de quien mira- y
  // este listado imprimia un guion en todo documento ajeno. Ver src/api/nombresUsuario.ts.
  const nombrePorUsuario = await mapaNombresSolos(
    filas.map((f) => f.responsable_id as string | null),
  );

  return filas.map((f) => {
    const respId = f.responsable_id as string;
    return {
      consecutivo: f.consecutivo as string,
      fecha_documento: f.fecha_documento as string,
      fecha_registro: f.fecha_registro as string,
      almacen_origen: f.almacen_origen as string,
      almacen_nombre: (f.almacen_nombre as string | null) ?? null,
      area_id: f.area_id as string,
      area_nombre: (f.area_nombre as string | null) ?? null,
      persona_solicita: (f.persona_solicita as string | null) ?? null,
      fecha_solicitud: (f.fecha_solicitud as string | null) ?? null,
      estado_solicitud: (f.estado_solicitud as EstadoSolicitud | null) ?? null,
      estado: f.estado as EstadoDocumento,
      responsable_id: respId,
      responsable_nombre: nombrePorUsuario.get(respId) ?? null,
      numero_lineas: Number(f.numero_lineas ?? 0),
      total_solicitado: Number(f.total_solicitado ?? 0),
      total_entregado: Number(f.total_entregado ?? 0),
    };
  });
}

// ===================================================================================
// Detalle de un acta de entrega (impresion)
// ===================================================================================
export type ReglaAplicada = 'fefo' | 'siguiente_por_saldo' | 'excepcion';

export interface LineaActaEntrega {
  numero_linea: number;
  producto_codigo: string;
  descripcion: string;
  lote: string;
  fecha_vencimiento: string | null;
  unidad_nombre: string;
  cantidad_solicitada: number;
  cantidad_entregada: number;
  saldo_pendiente: number;
  regla_aplicada: ReglaAplicada | null;
}

export interface ActaEntregaDetalle {
  consecutivo: string;
  fecha_documento: string;
  fecha_registro: string;
  almacen_origen: string;
  almacen_nombre: string | null;
  area_nombre: string | null;
  persona_solicita: string | null;
  estado_solicitud: EstadoSolicitud | null;
  estado: EstadoDocumento;
  responsable_nombre: string | null;
  responsable_cargo: string | null;
  lineas: LineaActaEntrega[];
}

export async function obtenerActaEntrega(
  consecutivo: string,
): Promise<ActaEntregaDetalle | null> {
  const { data: cab, error: errCab } = await cliente
    .from('vw_acta_entrega')
    .select(
      'consecutivo, fecha_documento, fecha_registro, almacen_origen, almacen_nombre, area_nombre, persona_solicita, estado_solicitud, estado, responsable_id',
    )
    .eq('consecutivo', consecutivo)
    .maybeSingle();
  if (errCab) {
    throw new Error(errCab.message);
  }
  if (!cab) {
    return null;
  }
  const cabecera = cab as Record<string, unknown>;

  const { data: lineasCrudas, error: errLineas } = await cliente
    .from('documento_linea')
    .select(
      'numero_linea, producto_codigo, lote, fecha_vencimiento, cantidad_solicitada, cantidad_recibida, regla_aplicada',
    )
    .eq('documento_consecutivo', consecutivo)
    .order('numero_linea');
  if (errLineas) {
    throw new Error(errLineas.message);
  }
  const lineas = (lineasCrudas ?? []) as Record<string, unknown>[];

  const codigos = [...new Set(lineas.map((l) => l.producto_codigo as string))];
  const productoPorCodigo = new Map<
    string,
    { descripcion: string; unidad_base_id: number }
  >();
  if (codigos.length > 0) {
    const { data: productos, error: errProd } = await cliente
      .from('producto')
      .select('codigo_interno, descripcion, unidad_base_id')
      .in('codigo_interno', codigos);
    if (errProd) {
      throw new Error(errProd.message);
    }
    for (const p of (productos ?? []) as Record<string, unknown>[]) {
      productoPorCodigo.set(p.codigo_interno as string, {
        descripcion: p.descripcion as string,
        unidad_base_id: Number(p.unidad_base_id),
      });
    }
  }

  const { data: unidades } = await cliente.from('unidad_medida').select('id, nombre');
  const nombrePorUnidad = new Map<number, string>();
  for (const u of (unidades ?? []) as { id: number; nombre: string }[]) {
    nombrePorUnidad.set(Number(u.id), u.nombre);
  }

  // =================================================================================
  // QUIEN ENTREGA LO RESUELVE LA BASE. CIERRE DE UN DEFECTO DEL NUMERAL 7, PASO 16.
  // =================================================================================
  // Hasta el Paso 15 esto era un select sobre la tabla `usuario` por el identificador de quien
  // grabo la salida. La politica de esa tabla es `id = auth.uid() or es_superadministrador()`, de
  // modo que un auxiliar que REIMPRIMIERA el acta de otro auxiliar del mismo almacen obtenia nulo:
  // el acta salia con la linea de firma «Entregado por» en blanco y con la linea de registro del
  // sistema diciendo «grabada por —». La misma acta, el mismo consecutivo, con firma o sin ella
  // segun quien le diera a imprimir.
  // Lo encontro la auditoria del Paso 16 al preguntar, dato por dato, lo que manda el numeral 7 de
  // CLAUDE.md: este dato, lo vera tambien el usuario que NO creo el dato del que depende.
  // La salida es la que ese numeral ordena: la base devuelve la respuesta ya calculada, acotada con
  // el mismo predicado con el que las politicas deciden quien ve el documento. Ver la migracion
  // 0043. Un error no se traga: un acta con la firma en blanco por un fallo silencioso es peor que
  // no imprimir.
  const { data: firmantesCrudos, error: errFirmantes } = await cliente.rpc(
    'firmantes_acta_entrega',
    { p_consecutivo: consecutivo },
  );
  if (errFirmantes) {
    throw new Error(errFirmantes.message);
  }
  const quienEntrega = ((firmantesCrudos ?? []) as Record<string, unknown>[]).find(
    (f) => f.rol_firmante === 'responsable_entrega',
  );
  const responsableNombre = (quienEntrega?.nombre as string | null) ?? null;
  const responsableCargo = (quienEntrega?.cargo as string | null) ?? null;

  const lineasResueltas: LineaActaEntrega[] = lineas.map((l) => {
    const cod = l.producto_codigo as string;
    const prod = productoPorCodigo.get(cod);
    const sol = Number(l.cantidad_solicitada ?? 0);
    const ent = Number(l.cantidad_recibida ?? 0);
    return {
      numero_linea: Number(l.numero_linea),
      producto_codigo: cod,
      descripcion: prod?.descripcion ?? cod,
      lote: (l.lote as string) ?? '',
      fecha_vencimiento: (l.fecha_vencimiento as string | null) ?? null,
      unidad_nombre: prod ? (nombrePorUnidad.get(prod.unidad_base_id) ?? '—') : '—',
      cantidad_solicitada: sol,
      cantidad_entregada: ent,
      saldo_pendiente: Math.max(sol - ent, 0),
      regla_aplicada: (l.regla_aplicada as ReglaAplicada | null) ?? null,
    };
  });

  return {
    consecutivo: cabecera.consecutivo as string,
    fecha_documento: cabecera.fecha_documento as string,
    fecha_registro: cabecera.fecha_registro as string,
    almacen_origen: cabecera.almacen_origen as string,
    almacen_nombre: (cabecera.almacen_nombre as string | null) ?? null,
    area_nombre: (cabecera.area_nombre as string | null) ?? null,
    persona_solicita: (cabecera.persona_solicita as string | null) ?? null,
    estado_solicitud: (cabecera.estado_solicitud as EstadoSolicitud | null) ?? null,
    estado: cabecera.estado as EstadoDocumento,
    responsable_nombre: responsableNombre,
    responsable_cargo: responsableCargo,
    lineas: lineasResueltas,
  };
}

// ===================================================================================
// Lotes disponibles para despacho
// ===================================================================================
export interface LoteDisponible {
  producto_codigo: string;
  lote: string;
  almacen_codigo: string;
  fecha_vencimiento: string | null;
  saldo: number;
}

export async function listarLotesDisponibles(
  almacenCodigo: string,
): Promise<LoteDisponible[]> {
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
    lote: f.lote as string,
    almacen_codigo: f.almacen_codigo as string,
    fecha_vencimiento: (f.fecha_vencimiento as string | null) ?? null,
    saldo: Number(f.saldo),
  }));
}

// ===================================================================================
// Lotes bloqueados
// ===================================================================================
export interface LoteBloqueado {
  producto_codigo: string;
  descripcion: string;
  lote: string;
  fecha_vencimiento: string | null;
  almacen_codigo: string;
  almacen_nombre: string | null;
  saldo: number;
  motivo: string;
}

export async function listarLotesBloqueados(
  almacenCodigo: string,
  // DIA DE CALENDARIO EN LA INSTITUCION (AAAA-MM-DD), no una marca de tiempo. Aqui estaba el
  // defecto que P42 describe: esta funcion recibia la hora del servidor y la convertia a dia con
  // `toISOString`, que la lee en el calendario de Greenwich. Colombia esta cinco horas al oeste, de
  // modo que entre las siete de la noche y la medianoche la fecha de Greenwich ya era la de manana
  // y un lote que vence manana se listaba como VENCIDO y no se ofrecia para despacho. Ahora el dia
  // llega resuelto por diaInstitucional (src/dominio/hoyInstitucional.ts), que es el unico lugar de
  // la interfaz donde se calcula hoy y que usa los mismos dos insumos que `hoy_institucional()` en
  // la base. Nulo mientras no se sepa: en ese caso no se declara vencido ningun lote, porque
  // bloquear sin saber le niega al operario una operacion que quizas si puede hacer, y la barrera
  // real sigue siendo la base.
  hoy: DiaIso | null,
): Promise<LoteBloqueado[]> {
  const bloqueados: LoteBloqueado[] = [];

  const { data: saldos, error: errSaldos } = await cliente
    .from('vw_saldo')
    .select('producto_codigo, lote, almacen_codigo, fecha_vencimiento, saldo')
    .eq('almacen_codigo', almacenCodigo)
    .gt('saldo', 0);
  if (errSaldos) throw new Error(errSaldos.message);

  const { data: almacenes } = await cliente
    .from('almacen')
    .select('codigo, nombre, tipo');
  const almacenMap = new Map<string, { nombre: string; tipo: string }>();
  for (const a of (almacenes ?? []) as {
    codigo: string;
    nombre: string;
    tipo: string;
  }[]) {
    almacenMap.set(a.codigo, { nombre: a.nombre, tipo: a.tipo });
  }

  const { data: productos } = await cliente
    .from('producto')
    .select('codigo_interno, descripcion');
  const descMap = new Map<string, string>();
  for (const p of (productos ?? []) as {
    codigo_interno: string;
    descripcion: string;
  }[]) {
    descMap.set(p.codigo_interno, p.descripcion);
  }

  // LOS BALDES BLOQUEADOS LOS DA LA BASE, NO UNA LECTURA DE LAS SOLICITUDES. Aqui habia una
  // consulta a solicitud_aprobacion filtrada por estado pendiente, y dejo de servir en el Paso 14:
  // la politica de esa tabla deja ver a cada usuario UNICAMENTE sus propias solicitudes, de modo que
  // el bloqueo producido por la solicitud de otra persona era invisible y la pantalla ofrecia el
  // lote como disponible. Ver src/api/bloqueos.ts.
  const bloqueadosPorTramite = await mapaBaldesBloqueados();

  const alm = almacenMap.get(almacenCodigo);

  for (const f of (saldos ?? []) as Record<string, unknown>[]) {
    const prodCodigo = f.producto_codigo as string;
    const lote = f.lote as string;
    const vence = (f.fecha_vencimiento as string | null) ?? null;
    const saldo = Number(f.saldo);
    const desc = descMap.get(prodCodigo) ?? prodCodigo;

    // Sin dia institucional no se afirma que un lote este vencido. La comparacion es entre dos
    // dias AAAA-MM-DD, donde el orden alfabetico y el cronologico coinciden.
    const esVencido = hoy != null && vence != null && vence <= hoy;
    const esCuarentena = alm?.tipo === 'cuarentena';
    const claveDelBalde = claveBalde(prodCodigo, lote, almacenCodigo);
    const tieneSolicitud = bloqueadosPorTramite.has(claveDelBalde);

    if (esVencido) {
      bloqueados.push({
        producto_codigo: prodCodigo,
        descripcion: desc,
        lote,
        fecha_vencimiento: vence,
        almacen_codigo: almacenCodigo,
        almacen_nombre: alm?.nombre ?? null,
        saldo,
        motivo: 'Vencido, bloqueo automático',
      });
    } else if (esCuarentena) {
      bloqueados.push({
        producto_codigo: prodCodigo,
        descripcion: desc,
        lote,
        fecha_vencimiento: vence,
        almacen_codigo: almacenCodigo,
        almacen_nombre: alm?.nombre ?? null,
        saldo,
        motivo: 'Retenido en cuarentena, no permite salida a consumo',
      });
    } else if (tieneSolicitud) {
      bloqueados.push({
        producto_codigo: prodCodigo,
        descripcion: desc,
        lote,
        fecha_vencimiento: vence,
        almacen_codigo: almacenCodigo,
        almacen_nombre: alm?.nombre ?? null,
        saldo,
        // El motivo nombra el tipo de tramite que bloquea, tal como lo devolvio la base.
        motivo: motivoDelBloqueo(bloqueadosPorTramite.get(claveDelBalde) ?? null),
      });
    }
  }

  // Lotes retenidos en cuarentena de los productos involucrados en este almacen.
  // El almacen de cuarentena es distinto al de origen, pero el operario debe ver que
  // ciertos lotes del producto existen en cuarentena y no son despachables.
  const cuarentenaCodes: string[] = [];
  for (const [codigo, info] of almacenMap) {
    if (info.tipo === 'cuarentena') cuarentenaCodes.push(codigo);
  }

  if (cuarentenaCodes.length > 0) {
    const productosOrigen = new Set<string>();
    for (const f of (saldos ?? []) as Record<string, unknown>[]) {
      productosOrigen.add(f.producto_codigo as string);
    }

    if (productosOrigen.size > 0) {
      const { data: saldosCuarentena, error: errCuar } = await cliente
        .from('vw_saldo')
        .select('producto_codigo, lote, almacen_codigo, fecha_vencimiento, saldo')
        .in('almacen_codigo', cuarentenaCodes)
        .in('producto_codigo', [...productosOrigen])
        .gt('saldo', 0);
      if (errCuar) throw new Error(errCuar.message);

      for (const f of (saldosCuarentena ?? []) as Record<string, unknown>[]) {
        const almCuar = almacenMap.get(f.almacen_codigo as string);
        bloqueados.push({
          producto_codigo: f.producto_codigo as string,
          descripcion:
            descMap.get(f.producto_codigo as string) ?? (f.producto_codigo as string),
          lote: f.lote as string,
          fecha_vencimiento: (f.fecha_vencimiento as string | null) ?? null,
          almacen_codigo: f.almacen_codigo as string,
          almacen_nombre: almCuar?.nombre ?? null,
          saldo: Number(f.saldo),
          motivo: 'Retenido en cuarentena, no permite salida a consumo',
        });
      }
    }
  }

  return bloqueados;
}

// ===================================================================================
// Grabado del acta
// ===================================================================================
export interface CabeceraSalida {
  almacen_origen: string;
  area_id: string;
  persona_solicita: string | null;
  fecha_solicitud: string | null;
  fecha_documento: string | null;
}

export interface LineaSalida {
  producto_codigo: string;
  lote: string;
  cantidad: number;
  cantidad_solicitada: number | null;
  justificacion_lote: string | null;
}

export async function registrarSalida(
  cabecera: CabeceraSalida,
  lineas: LineaSalida[],
): Promise<string> {
  const { data, error } = await cliente.rpc('registrar_salida', {
    p_cabecera: cabecera,
    p_lineas: lineas,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}
