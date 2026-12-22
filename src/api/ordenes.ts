import { cliente } from './cliente';
import { mapaNombresSolos } from './nombresUsuario';
import type { Categoria } from '../dominio/aplicabilidad';
import type { Proveedor } from './maestros';

// Lecturas y escrituras del modulo de ordenes de pedido (Paso 9, M04). Como toda tabla de
// movimiento, documento y documento_linea estan cerradas a escritura directa (politicas de la
// base): no se insertan desde aqui. La orden se graba invocando la funcion crear_orden_pedido y se
// cierra con cerrar_orden_pedido, ambas en la base, que validan sesion, permiso (ordenes/crear),
// obtienen el consecutivo transaccional y escriben cabecera y lineas en una sola transaccion
// (CLAUDE.md, numeral critico 4). El inventario no se valoriza: ninguna estructura de este archivo
// transporta valor unitario ni total (regla innegociable 9). El estado operativo (abierta, parcial,
// cerrada) NO se lee de una columna: lo deriva la vista vw_orden_pedido comparando lo solicitado
// contra lo recibido (regla innegociable 7). Esta capa solo refleja lo que la base autoriza.

export type EstadoOrden = 'abierta' | 'parcial' | 'cerrada' | 'anulada';

// Fila de la lista de ordenes, tal como la entrega la vista derivadora. Los nombres de proveedor y
// de responsable se resuelven aparte porque la vista solo guarda sus identificadores; cada nombre
// se trae bajo las politicas de su tabla, de modo que un responsable que la RLS no deja ver queda
// en nulo y la pantalla muestra un guion, sin inventar un dato.
export interface OrdenListado {
  consecutivo: string;
  fecha_documento: string;
  proveedor_id: string | null;
  proveedor_razon_social: string | null;
  responsable_id: string | null;
  responsable_nombre: string | null;
  numero_lineas: number;
  total_solicitado: number;
  total_recibido: number;
  total_pendiente: number;
  cierre_manual: boolean;
  justificacion_cierre: string | null;
  estado_derivado: EstadoOrden;
}

export async function listarOrdenes(): Promise<OrdenListado[]> {
  const { data, error } = await cliente
    .from('vw_orden_pedido')
    .select(
      'consecutivo, fecha_documento, proveedor_id, responsable_id, numero_lineas, total_solicitado, total_recibido, total_pendiente, cierre_manual, justificacion_cierre, estado_derivado',
    )
    .order('consecutivo', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  const filas = (data ?? []) as Record<string, unknown>[];

  // Nombres de proveedor y de responsable, en dos consultas acotadas por sus politicas. El volumen
  // es pequeno (CLAUDE.md, numeral 3), de modo que resolverlos en el cliente no introduce
  // complejidad injustificada.
  const { data: proveedores } = await cliente
    .from('proveedor')
    .select('id, razon_social');
  const razonPorProveedor = new Map<string, string>();
  for (const p of (proveedores ?? []) as { id: string; razon_social: string }[]) {
    razonPorProveedor.set(p.id, p.razon_social);
  }
  // EL NOMBRE DEL RESPONSABLE LO RESUELVE LA BASE, NO LA TABLA `usuario` (asunto P48, numeral 7
  // del contrato). La politica de lectura de `usuario` deja ver a cada identidad solo su propia
  // fila, de modo que el mapa que se armaba leyendo la tabla traia UN nombre -el de quien mira- y
  // este listado imprimia un guion en todo documento ajeno. Ver src/api/nombresUsuario.ts.
  const nombrePorUsuario = await mapaNombresSolos(
    filas.map((f) => f.responsable_id as string | null),
  );

  return filas.map((f) => {
    const provId = (f.proveedor_id as string | null) ?? null;
    const respId = (f.responsable_id as string | null) ?? null;
    return {
      consecutivo: f.consecutivo as string,
      fecha_documento: f.fecha_documento as string,
      proveedor_id: provId,
      proveedor_razon_social: provId ? (razonPorProveedor.get(provId) ?? null) : null,
      responsable_id: respId,
      responsable_nombre: respId ? (nombrePorUsuario.get(respId) ?? null) : null,
      numero_lineas: Number(f.numero_lineas ?? 0),
      total_solicitado: Number(f.total_solicitado ?? 0),
      total_recibido: Number(f.total_recibido ?? 0),
      total_pendiente: Number(f.total_pendiente ?? 0),
      cierre_manual: Boolean(f.cierre_manual),
      justificacion_cierre: (f.justificacion_cierre as string | null) ?? null,
      estado_derivado: f.estado_derivado as EstadoOrden,
    };
  });
}

// Linea de una orden, resuelta con los atributos del producto que el documento impreso y la vista
// de detalle muestran. La cantidad solicitada es el unico dato que vive en la linea; la
// descripcion, la categoria y la presentacion se derivan del maestro de producto al presentarla.
export interface LineaOrdenDetalle {
  numero_linea: number;
  producto_codigo: string;
  descripcion: string;
  categoria: Categoria;
  presentacion: string | null;
  cantidad_solicitada: number;
}

// Detalle completo de una orden, para verla en pantalla y para componer el documento impreso. El
// proveedor viaja con sus datos de contacto del maestro (direccion, ciudad, telefono, correo) que
// la orden impresa dirige al envio externo; se lee de la tabla proveedor -no de la vista de
// seleccionables- para que una orden ya emitida a un proveedor despues suspendido conserve sus
// datos en la reimpresion.
export interface OrdenDetalle {
  consecutivo: string;
  fecha_documento: string;
  // Fecha en que quien emitio la orden espera recibirla (columna de la migracion 0026). Opcional:
  // no toda orden se emite con fecha comprometida. Se expone para que el dato capturado sea
  // visible en la ficha; el indicador de cumplimiento del proveedor que lo consumira es del Paso 15.
  fecha_entrega_esperada: string | null;
  estado_derivado: EstadoOrden;
  cierre_manual: boolean;
  justificacion_cierre: string | null;
  total_solicitado: number;
  total_pendiente: number;
  proveedor: Proveedor | null;
  responsable_nombre: string | null;
  // Nombre de quien cerro manualmente la orden (migracion 0025). Nulo si la orden no se cerro a
  // mano o si la RLS no deja ver ese usuario; el documento solo lo muestra cuando el cierre es
  // manual, como soporte auditable del cierre (regla R14).
  cerrada_por_nombre: string | null;
  lineas: LineaOrdenDetalle[];
}

export async function obtenerOrden(consecutivo: string): Promise<OrdenDetalle | null> {
  const { data: cab, error: errCab } = await cliente
    .from('vw_orden_pedido')
    .select(
      'consecutivo, fecha_documento, fecha_entrega_esperada, proveedor_id, responsable_id, cierre_manual, justificacion_cierre, cerrada_por, total_solicitado, total_pendiente, estado_derivado',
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
    .select('numero_linea, producto_codigo, cantidad_solicitada')
    .eq('documento_consecutivo', consecutivo)
    .order('numero_linea');
  if (errLineas) {
    throw new Error(errLineas.message);
  }
  const lineas = (lineasCrudas ?? []) as {
    numero_linea: number;
    producto_codigo: string;
    cantidad_solicitada: number | null;
  }[];

  // Atributos de los productos de las lineas: descripcion, categoria y presentacion comercial.
  const codigos = [...new Set(lineas.map((l) => l.producto_codigo))];
  const productoPorCodigo = new Map<
    string,
    { descripcion: string; categoria: Categoria; presentacion_comercial_id: number }
  >();
  if (codigos.length > 0) {
    const { data: productos, error: errProd } = await cliente
      .from('producto')
      .select('codigo_interno, descripcion, categoria, presentacion_comercial_id')
      .in('codigo_interno', codigos);
    if (errProd) {
      throw new Error(errProd.message);
    }
    for (const p of (productos ?? []) as Record<string, unknown>[]) {
      productoPorCodigo.set(p.codigo_interno as string, {
        descripcion: p.descripcion as string,
        categoria: p.categoria as Categoria,
        presentacion_comercial_id: Number(p.presentacion_comercial_id),
      });
    }
  }
  const { data: unidades } = await cliente.from('unidad_medida').select('id, nombre');
  const nombrePorUnidad = new Map<number, string>();
  for (const u of (unidades ?? []) as { id: number; nombre: string }[]) {
    nombrePorUnidad.set(Number(u.id), u.nombre);
  }

  const provId = (cabecera.proveedor_id as string | null) ?? null;
  let proveedor: Proveedor | null = null;
  if (provId) {
    const { data: prov } = await cliente
      .from('proveedor')
      .select(
        'id, razon_social, tipo_identificacion, numero_identificacion, digito_verificacion, direccion, ciudad, telefono, correo, estado_vigencia, es_interno',
      )
      .eq('id', provId)
      .maybeSingle();
    proveedor = (prov as Proveedor | null) ?? null;
  }

  // =================================================================================
  // QUIEN AUTORIZA Y QUIEN CERRO LOS RESUELVE LA BASE. CIERRE DE UN DEFECTO DEL NUMERAL 7.
  // =================================================================================
  // Paso 16. Hasta aqui eran dos selects sobre la tabla `usuario`, uno por el responsable de la
  // orden y otro por quien la cerro a mano. La politica de esa tabla es
  // `id = auth.uid() or es_superadministrador()`, de modo que los dos devolvian nulo para
  // cualquiera que no fuera el propio autor o el administrador, y la orden impresa salia con un
  // guion donde debe ir el nombre de quien AUTORIZA EL PEDIDO, que es la firma que la orden existe
  // para soportar.
  //
  // ES EL CASO DE MAYOR ALCANCE DE LOS TRES QUE SE CERRARON EN ESTE PASO, y conviene entender por
  // que: una orden de pedido NO PERTENECE A NINGUN ALMACEN, de modo que su politica de lectura la
  // hace visible a cualquier usuario activo. Cualquiera podia abrirla y reimprimirla, y toda
  // reimpresion que no hiciera su autor salia sin esa firma. En el acta de recepcion el defecto
  // estaba acotado a los auxiliares del almacen; aqui no estaba acotado a nada.
  // Lo encontro la auditoria del Paso 16. La salida es la del numeral 7 de CLAUDE.md: la base
  // devuelve la respuesta ya calculada. Ver la migracion 0043.
  const { data: firmantesCrudos, error: errFirmantes } = await cliente.rpc(
    'firmantes_orden_pedido',
    { p_consecutivo: consecutivo },
  );
  if (errFirmantes) {
    throw new Error(errFirmantes.message);
  }
  const firmantes = (firmantesCrudos ?? []) as Record<string, unknown>[];
  const porRol = (rol: string) => firmantes.find((f) => f.rol_firmante === rol);
  const responsableNombre =
    (porRol('responsable_orden')?.nombre as string | null) ?? null;
  const cerradaPorNombre = (porRol('cerrada_por')?.nombre as string | null) ?? null;

  return {
    consecutivo: cabecera.consecutivo as string,
    fecha_documento: cabecera.fecha_documento as string,
    fecha_entrega_esperada: (cabecera.fecha_entrega_esperada as string | null) ?? null,
    estado_derivado: cabecera.estado_derivado as EstadoOrden,
    cierre_manual: Boolean(cabecera.cierre_manual),
    justificacion_cierre: (cabecera.justificacion_cierre as string | null) ?? null,
    total_solicitado: Number(cabecera.total_solicitado ?? 0),
    total_pendiente: Number(cabecera.total_pendiente ?? 0),
    proveedor,
    responsable_nombre: responsableNombre,
    cerrada_por_nombre: cerradaPorNombre,
    lineas: lineas.map((l) => {
      const p = productoPorCodigo.get(l.producto_codigo);
      return {
        numero_linea: l.numero_linea,
        producto_codigo: l.producto_codigo,
        descripcion: p?.descripcion ?? l.producto_codigo,
        categoria: (p?.categoria ?? 'insumo') as Categoria,
        presentacion: p
          ? (nombrePorUnidad.get(p.presentacion_comercial_id) ?? null)
          : null,
        cantidad_solicitada: Number(l.cantidad_solicitada ?? 0),
      };
    }),
  };
}

// Linea que arma el formulario de nueva orden. producto_codigo y cantidad_solicitada son lo unico
// que viaja a la base; los demas campos son apoyo visual al capturar (existencia y stock minimo, que
// la maqueta muestra por linea al cargar los productos bajo minimo).
export interface LineaNueva {
  producto_codigo: string;
  descripcion: string;
  categoria: Categoria;
  presentacion: string | null;
  existencia: number;
  stock_minimo: number;
  cantidad_solicitada: string;
}

// Graba la orden invocando la funcion de la base. Devuelve el consecutivo asignado. Un fallo de
// validacion llega como error con su codigo (MDVAL, MDPER, MDSES); la pantalla muestra el mensaje.
//
// fechaEntregaEsperada es OPCIONAL (columna de la migracion 0026, Paso 10): la fecha en que quien
// emite la orden espera recibirla. Una orden sin ella se graba igual que antes. No se le impone
// ninguna regla adicional: el campo solo acumula historia hasta que el Paso 15 defina como se lee.
export async function crearOrden(
  proveedorId: string,
  fechaDocumento: string | null,
  lineas: { producto_codigo: string; cantidad_solicitada: number }[],
  fechaEntregaEsperada: string | null = null,
): Promise<string> {
  const { data, error } = await cliente.rpc('crear_orden_pedido', {
    p_cabecera: {
      proveedor_id: proveedorId,
      fecha_documento: fechaDocumento,
      fecha_entrega_esperada: fechaEntregaEsperada,
    },
    p_lineas: lineas,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}

// Cierra manualmente una orden con saldo pendiente. Exige justificacion escrita; la base rechaza
// una vacia o demasiado corta (codigo MDR13, umbral parametrico longitud_minima_motivo). Una orden
// ya cerrada no se reabre (la funcion lo rechaza con MDVAL).
export async function cerrarOrden(
  consecutivo: string,
  justificacion: string,
): Promise<string> {
  const { data, error } = await cliente.rpc('cerrar_orden_pedido', {
    p_consecutivo: consecutivo,
    p_datos: { justificacion },
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}
