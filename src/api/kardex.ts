import { cliente } from './cliente';
import { mapaNombresSolos } from './nombresUsuario';
import {
  registroSanitarioDeLaEntrada,
  vencimientoDeLaEntrada,
} from '../dominio/kardexLote';
import type { Categoria } from '../dominio/aplicabilidad';

// Lecturas del kardex (Paso 11, M06). ESTA CAPA NO TIENE NINGUNA FUNCION DE ESCRITURA, y no por
// olvido: el kardex graba cero filas. Los movimientos nacen de las funciones de negocio
// (registrar_recepcion, registrar_salida, registrar_traslado, anular_documento y las demas) y
// movimiento_kardex esta cerrada a escritura directa por sus politicas; si este archivo intentara
// insertar, actualizar o borrar una fila, la base lo rechazaria con 42501 (CLAUDE.md, numeral
// critico 4). El kardex solo lee y presenta.
//
// EL SALDO NO SE ALMACENA Y AQUI NO SE SUMA. No existe tabla, columna ni cache de saldo (regla
// innegociable 7). El saldo acumulado de cada movimiento lo calcula la vista vw_kardex con una
// funcion de ventana, en el orden (fecha_hora, id), y el saldo de una seleccion a una fecha de corte
// lo reconstruye la funcion saldo_a_fecha. Esta capa no vuelve a sumar movimientos por su cuenta:
// pide y transporta. El motivo no es de rendimiento sino de correccion: si la interfaz sumara,
// existirian dos definiciones del saldo -la de la base y la de la pantalla- que pueden separarse con
// el tiempo sin que nadie lo note. La prueba M06-3 del banco demuestra que no se separaron.
//
// El inventario no se valoriza: ninguna estructura de este archivo transporta valor unitario ni
// total (regla innegociable 9).

export type SignoMovimiento = 'entrada' | 'salida';

export type ClaseMovimiento =
  | 'recepcion'
  | 'apertura'
  | 'salida_consumo'
  | 'traslado'
  | 'ajuste'
  | 'baja'
  | 'devolucion'
  | 'reversion';

export type TipoDocumento =
  | 'recepcion'
  | 'orden_pedido'
  | 'acta_entrega'
  | 'traslado'
  | 'ajuste'
  | 'baja'
  | 'toma_inventario'
  | 'anulacion';

export type EstadoDocumento = 'borrador' | 'cerrada' | 'anulada' | 'abierta' | 'parcial';

// ===================================================================================
// Filtro de la consulta
// ===================================================================================
// El producto es obligatorio: el kardex es el registro de UN producto, y una consulta sin producto
// no es una pregunta formada. Lote y almacen nulos significan "sin filtrar", el mismo significado
// que tienen en saldo_a_fecha. Las dos fechas son ISO (AAAA-MM-DD) y delimitan dias completos.
export interface FiltroKardex {
  producto: string;
  lote: string | null;
  almacen: string | null;
  desde: string | null;
  hasta: string | null;
}

// Dia siguiente a una fecha ISO, para acotar el rango por arriba con un limite EXCLUSIVO. Sin esto
// la cota superior seria la medianoche del dia "hasta" y el filtro perderia todo lo grabado ese
// mismo dia, que es justo lo que el operario espera ver cuando escribe la fecha de hoy. Coincide con
// la convencion de saldo_a_fecha (fecha_hora::date <= corte, saldo al CIERRE del dia de corte).
function diaSiguiente(iso: string): string {
  const partes = iso.slice(0, 10).split('-');
  const d = new Date(
    Date.UTC(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]) + 1),
  );
  return d.toISOString().slice(0, 10);
}

// ===================================================================================
// Movimientos
// ===================================================================================
// Una fila del kardex. saldo_acumulado llega calculado por vw_kardex; entrada y salida son la misma
// cantidad repartida segun el signo, como las dos columnas del kardex en papel.
//
// Los campos de cabecera (tipo, estado, factura, remision, justificacion, proveedor, area, almacenes
// de origen y destino) pueden llegar nulos aunque el documento exista: vw_kardex cruza con documento
// por LEFT JOIN porque la RLS de documento puede ocultarle la cabecera a un usuario que SI ve el
// movimiento (el caso de la mercancia en cuarentena, ver el encabezado de la migracion 0028). Un
// nulo ahi significa "no tiene permitido ver ese documento", no "no existe".
export interface MovimientoKardex {
  id: number;
  fecha_hora: string;
  documento_consecutivo: string;
  documento_tipo: TipoDocumento | null;
  documento_estado: EstadoDocumento | null;
  fecha_documento: string | null;
  numero_factura: string | null;
  numero_remision: string | null;
  justificacion: string | null;
  orden_pedido_ref: string | null;
  // Documento que esta anulacion deshace. Llega poblado SOLO en los movimientos de un documento de
  // tipo anulacion y permite el salto de la fila de reversion al documento original (asunto P28,
  // migracion 0037). Nulo tambien cuando la RLS de documento oculta la cabecera a quien consulta.
  anula_consecutivo: string | null;
  proveedor_razon_social: string | null;
  area_nombre: string | null;
  almacen_origen: string | null;
  almacen_origen_nombre: string | null;
  almacen_destino: string | null;
  almacen_destino_nombre: string | null;
  producto_codigo: string;
  lote: string | null;
  fecha_vencimiento: string | null;
  registro_sanitario_id: number | null;
  almacen_codigo: string;
  almacen_nombre: string | null;
  signo: SignoMovimiento;
  clase: ClaseMovimiento;
  cantidad: number;
  entrada: number;
  salida: number;
  saldo_acumulado: number;
  usuario_id: string | null;
  usuario_nombre: string | null;
}

// Consulta el kardex de un producto. El orden es el del kardex, (fecha_hora, id) ascendente, que es
// el mismo en el que vw_kardex acumulo el saldo: pedirlo al reves dejaria una columna de saldo que no
// corresponde con el orden de las filas. La pantalla lo invierte para mostrar lo mas reciente arriba,
// y al invertirlo no recalcula nada.
//
// EL FILTRO DE FECHAS NO ALTERA EL SALDO ACUMULADO. La primera fila visible trae ya sumado todo lo
// anterior al rango, que es exactamente lo que un auditor necesita. No es suerte del planificador:
// una condicion externa solo puede empujarse dentro de una subconsulta con funciones de ventana
// cuando menciona columnas del PARTITION BY, y fecha_hora no esta en el de vw_kardex. La prueba
// M06-4 del banco lo deja demostrado contra la base.
export async function consultarKardex(filtro: FiltroKardex): Promise<MovimientoKardex[]> {
  let consulta = cliente
    .from('vw_kardex')
    .select(
      'id, fecha_hora, documento_consecutivo, documento_tipo, documento_estado, fecha_documento, numero_factura, numero_remision, justificacion, orden_pedido_ref, anula_consecutivo, proveedor_id, area_id, almacen_origen, almacen_destino, producto_codigo, lote, fecha_vencimiento, registro_sanitario_id, almacen_codigo, signo, clase, cantidad, entrada, salida, saldo_acumulado, usuario_id',
    )
    .eq('producto_codigo', filtro.producto);
  if (filtro.lote) {
    consulta = consulta.eq('lote', filtro.lote);
  }
  if (filtro.almacen) {
    consulta = consulta.eq('almacen_codigo', filtro.almacen);
  }
  if (filtro.desde) {
    consulta = consulta.gte('fecha_hora', filtro.desde);
  }
  if (filtro.hasta) {
    consulta = consulta.lt('fecha_hora', diaSiguiente(filtro.hasta));
  }
  const { data, error } = await consulta
    .order('fecha_hora', { ascending: true })
    .order('id', { ascending: true });
  if (error) {
    throw new Error(error.message);
  }
  const filas = (data ?? []) as Record<string, unknown>[];
  if (filas.length === 0) {
    return [];
  }

  // Nombres de los identificadores que trae la vista. El almacen, el proveedor y el area se
  // resuelven con una lectura plana cada uno, bajo las politicas de su tabla: lo que la RLS no deja
  // ver queda en nulo y la pantalla muestra un guion, sin inventar el dato.
  const [almacenes, proveedores, areas] = await Promise.all([
    cliente.from('almacen').select('codigo, nombre'),
    cliente.from('proveedor').select('id, razon_social'),
    cliente.from('area_servicio').select('id, nombre'),
  ]);
  const nombrePorAlmacen = new Map<string, string>();
  for (const a of (almacenes.data ?? []) as { codigo: string; nombre: string }[]) {
    nombrePorAlmacen.set(a.codigo, a.nombre);
  }
  // EL USUARIO ES EL CASO DISTINTO Y POR ESO NO ESTA EN ESA LISTA (asunto P48, numeral 7 del
  // contrato). La politica de lectura de `usuario` deja ver a cada identidad SOLO SU PROPIA FILA,
  // de modo que el `select id, nombre_completo` que habia aqui devolvia una sola fila y el kardex
  // imprimia un guion en todo movimiento que no fuera del usuario que estaba mirando. Un guion ahi
  // no es un dato ausente: es el responsable del movimiento, que la pantalla tiene que mostrar.
  // Ver src/api/nombresUsuario.ts.
  const nombrePorUsuario = await mapaNombresSolos(
    filas.map((f) => f.usuario_id as string | null),
  );
  const razonPorProveedor = new Map<string, string>();
  for (const p of (proveedores.data ?? []) as { id: string; razon_social: string }[]) {
    razonPorProveedor.set(p.id, p.razon_social);
  }
  const nombrePorArea = new Map<string, string>();
  for (const a of (areas.data ?? []) as { id: string; nombre: string }[]) {
    nombrePorArea.set(a.id, a.nombre);
  }

  function nombreAlmacen(codigo: string | null): string | null {
    return codigo ? (nombrePorAlmacen.get(codigo) ?? null) : null;
  }

  return filas.map((f) => {
    const provId = (f.proveedor_id as string | null) ?? null;
    const areaId = (f.area_id as string | null) ?? null;
    const usrId = (f.usuario_id as string | null) ?? null;
    const origen = (f.almacen_origen as string | null) ?? null;
    const destino = (f.almacen_destino as string | null) ?? null;
    const rsId = (f.registro_sanitario_id as number | null) ?? null;
    return {
      id: Number(f.id),
      fecha_hora: f.fecha_hora as string,
      documento_consecutivo: f.documento_consecutivo as string,
      documento_tipo: (f.documento_tipo as TipoDocumento | null) ?? null,
      documento_estado: (f.documento_estado as EstadoDocumento | null) ?? null,
      fecha_documento: (f.fecha_documento as string | null) ?? null,
      numero_factura: (f.numero_factura as string | null) ?? null,
      numero_remision: (f.numero_remision as string | null) ?? null,
      justificacion: (f.justificacion as string | null) ?? null,
      orden_pedido_ref: (f.orden_pedido_ref as string | null) ?? null,
      anula_consecutivo: (f.anula_consecutivo as string | null) ?? null,
      proveedor_razon_social: provId ? (razonPorProveedor.get(provId) ?? null) : null,
      area_nombre: areaId ? (nombrePorArea.get(areaId) ?? null) : null,
      almacen_origen: origen,
      almacen_origen_nombre: nombreAlmacen(origen),
      almacen_destino: destino,
      almacen_destino_nombre: nombreAlmacen(destino),
      producto_codigo: f.producto_codigo as string,
      lote: (f.lote as string | null) ?? null,
      fecha_vencimiento: (f.fecha_vencimiento as string | null) ?? null,
      registro_sanitario_id: rsId === null ? null : Number(rsId),
      almacen_codigo: f.almacen_codigo as string,
      almacen_nombre: nombreAlmacen(f.almacen_codigo as string),
      signo: f.signo as SignoMovimiento,
      clase: f.clase as ClaseMovimiento,
      cantidad: Number(f.cantidad ?? 0),
      entrada: Number(f.entrada ?? 0),
      salida: Number(f.salida ?? 0),
      saldo_acumulado: Number(f.saldo_acumulado ?? 0),
      usuario_id: usrId,
      usuario_nombre: usrId ? (nombrePorUsuario.get(usrId) ?? null) : null,
    };
  });
}

// ===================================================================================
// Saldo a una fecha de corte
// ===================================================================================
// LA RECONSTRUCCION LA CALCULA LA BASE. Esta funcion no suma: invoca saldo_a_fecha, que lee el saldo
// acumulado que ya calculo vw_kardex y devuelve un numero. Se eligio una FUNCION y no una vista
// porque una vista no recibe parametros y la fecha de corte la escoge el operario en la pantalla; la
// justificacion completa esta en el encabezado de supabase/funciones/0019_saldo_a_fecha.sql.
//
// Corre con la identidad de quien la invoca (security invoker), de modo que cada usuario reconstruye
// el saldo de sus almacenes y de ningun otro. Devuelve null cuando no hay producto: la pantalla lo
// lee como "no hay consulta" y muestra un guion, que no es lo mismo que un cero.
export async function saldoAFecha(
  producto: string | null,
  lote: string | null,
  almacen: string | null,
  fecha: string | null,
): Promise<number | null> {
  if (!producto) {
    return null;
  }
  const { data, error } = await cliente.rpc('saldo_a_fecha', {
    p_producto: producto,
    p_lote: lote,
    p_almacen: almacen,
    p_fecha: fecha,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data === null || data === undefined ? null : Number(data);
}

// ===================================================================================
// Cabecera de la consulta
// ===================================================================================
// Atributos del producto y del lote que la cabecera del kardex muestra junto al saldo. El semaforo NO
// viene de aqui: el estado del lote lo decide la escala unica de src/dominio/semaforo.ts a partir de
// la fecha de vencimiento y de los umbrales de la tabla parametro. Duplicar la escala -en SQL o en
// esta capa- crearia una segunda fuente de verdad del semaforo.
export interface CabeceraKardex {
  producto_codigo: string;
  descripcion: string;
  categoria: Categoria;
  unidad_base: string | null;
  condicion_conservacion: string;
  // Lote consultado, cuando la consulta se restringio a uno. Nulo cuando se piden todos los lotes.
  lote: string | null;
  // Vencimiento del lote, tomado de los movimientos de ese lote. Nulo cuando no se filtro por lote,
  // cuando el producto no lleva vencimiento, o cuando el lote todavia no tiene movimientos.
  fecha_vencimiento: string | null;
  // Registro sanitario que ampara el lote, tal como quedo grabado en sus movimientos. No es "el
  // registro vigente del producto": es el que amparaba esa mercancia cuando entro, que es el dato que
  // un auditor pide ver.
  registro_sanitario_numero: string | null;
  registro_sanitario_estado: 'vigente' | 'vencido' | 'na_rs' | null;
  registro_sanitario_vence: string | null;
}

// Arma la cabecera a partir del maestro del producto y de los movimientos ya consultados. Recibe los
// movimientos en lugar de volver a pedirlos: el vencimiento y el registro sanitario del lote estan en
// ellos, y una segunda consulta podria traer un lote que la RLS le oculta al usuario, con lo que la
// cabecera contradiria a la tabla que tiene debajo.
export async function obtenerCabeceraKardex(
  producto: string,
  lote: string | null,
  movimientos: MovimientoKardex[],
): Promise<CabeceraKardex | null> {
  const { data: prod, error } = await cliente
    .from('producto')
    .select(
      'codigo_interno, descripcion, categoria, condicion_conservacion, unidad_base_id',
    )
    .eq('codigo_interno', producto)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!prod) {
    return null;
  }
  const p = prod as Record<string, unknown>;

  const { data: unidades } = await cliente.from('unidad_medida').select('id, nombre');
  const nombrePorUnidad = new Map<number, string>();
  for (const u of (unidades ?? []) as { id: number; nombre: string }[]) {
    nombrePorUnidad.set(Number(u.id), u.nombre);
  }

  const delLote = lote ? movimientos.filter((m) => m.lote === lote) : [];

  // EL REGISTRO SANITARIO Y EL VENCIMIENTO SE TOMAN DE LA ENTRADA DEL LOTE, NO DE SU ULTIMO
  // MOVIMIENTO. El porque, con el diagnostico completo, esta en src/dominio/kardexLote.ts,
  // donde viven las dos funciones para poderlas probar sin tocar la base.
  const rsDeLaEntrada = registroSanitarioDeLaEntrada(delLote);
  const vencimientoDelLote = vencimientoDeLaEntrada(delLote);
  let rsNumero: string | null = null;
  let rsEstado: 'vigente' | 'vencido' | 'na_rs' | null = null;
  let rsVence: string | null = null;
  if (rsDeLaEntrada != null) {
    const { data: rs } = await cliente
      .from('registro_sanitario')
      .select('numero, estado, fecha_vencimiento')
      .eq('id', rsDeLaEntrada)
      .maybeSingle();
    const fila = rs as {
      numero: string;
      estado: 'vigente' | 'vencido' | 'na_rs';
      fecha_vencimiento: string | null;
    } | null;
    rsNumero = fila?.numero ?? null;
    rsEstado = fila?.estado ?? null;
    rsVence = fila?.fecha_vencimiento ?? null;
  }

  return {
    producto_codigo: p.codigo_interno as string,
    descripcion: p.descripcion as string,
    categoria: p.categoria as Categoria,
    unidad_base: nombrePorUnidad.get(Number(p.unidad_base_id)) ?? null,
    condicion_conservacion: p.condicion_conservacion as string,
    lote,
    // SIN RESPALDO AL ULTIMO MOVIMIENTO, Y ESO ES LO CORRECTO. Aqui habia un
    // `?? ultimo?.fecha_vencimiento`, y la auditoria de este paso mostro que reintroducia la segunda
    // via que la correccion queria cerrar: en un lote cuya recepcion se anulo, el ultimo movimiento
    // es la reversion anulatoria, que COPIA la fecha de la recepcion errada. La base
    // (vencimiento_de_lote) devuelve NULO en ese caso a proposito, y el bloqueo por vencimiento no
    // rige. Con el respaldo, la tarjeta mostraba una fecha que la base ignora, que es justo lo que
    // no puede pasar. Sin entrada viva con fecha, la cabecera no afirma ninguna.
    fecha_vencimiento: vencimientoDelLote,
    registro_sanitario_numero: rsNumero,
    registro_sanitario_estado: rsEstado,
    registro_sanitario_vence: rsVence,
  };
}

// ===================================================================================
// Lotes del producto, para el selector
// ===================================================================================
// Lotes que el producto tiene en el kardex, para ofrecerlos en el filtro. Se leen de vw_kardex y no
// de documento_linea para que el selector respete el mismo recorte por almacen que la tabla: un lote
// que vive solo en un almacen no asignado no se ofrece, porque consultarlo devolveria vacio.
export async function listarLotesDelProducto(producto: string): Promise<string[]> {
  const { data, error } = await cliente
    .from('vw_kardex')
    .select('lote')
    .eq('producto_codigo', producto);
  if (error) {
    throw new Error(error.message);
  }
  const lotes = new Set<string>();
  for (const f of (data ?? []) as { lote: string | null }[]) {
    if (f.lote) {
      lotes.add(f.lote);
    }
  }
  return [...lotes].sort();
}
