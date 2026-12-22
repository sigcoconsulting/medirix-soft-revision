import { cliente } from './cliente';
import { mapaNombresSolos } from './nombresUsuario';
import type { Categoria } from '../dominio/aplicabilidad';
import type { Proveedor } from './maestros';

// Lecturas y escritura del modulo de recepcion tecnica y administrativa (Paso 10, M05).
//
// ESTA CAPA NO ESCRIBE EN NINGUNA TABLA. documento, documento_linea y movimiento_kardex estan
// cerradas a escritura directa por las politicas de la base: el acta se graba invocando la funcion
// registrar_recepcion, que verifica sesion y permiso (recepcion/crear), exige la factura (regla
// innegociable 2), valida los campos de linea segun la categoria, decide el almacen de destino de
// cada linea -cuarentena cuando la verificacion tecnica falla-, obtiene el consecutivo
// transaccional y escribe cabecera, lineas y movimientos en una sola transaccion (CLAUDE.md,
// numeral critico 4). Si esta capa intentara insertar una fila, la base la rechazaria con 42501.
//
// EL ESTADO Y LA NO CONFORMIDAD SON DERIVADOS. Ninguna columna guarda si el acta tuvo no
// conformidad tecnica o administrativa: lo desprende la vista vw_recepcion de las marcas de
// verificacion de las lineas, por el mismo principio de la regla innegociable 7 que prohibe
// almacenar un saldo. Lo mismo vale para el estado de la orden de pedido referenciada, que deriva
// vw_orden_pedido: al recibir parcialmente, la orden queda en 'parcial' sin que nadie lo escriba.
//
// El inventario no se valoriza: ninguna estructura de este archivo transporta valor unitario ni
// total (regla innegociable 9).

export type EstadoRecepcion = 'borrador' | 'cerrada' | 'anulada';

// Tipo de no conformidad del acta, tal como la deriva vw_recepcion. La precedencia es deliberada:
// si alguna linea fallo la verificacion tecnica, el acta es de no conformidad tecnica aunque
// ademas haya fallado la administrativa, porque la tecnica es la que manda mercancia a cuarentena.
// 'sin_diligenciar' cubre el acta cuyas lineas no traen las dos marcas; la pantalla de captura no
// lo produce, y si aparece es senal de un dato incompleto que conviene ver, no esconder.
export type NoConformidad = 'tecnica' | 'administrativa' | 'sin_diligenciar' | 'ninguna';

// ===================================================================================
// Listado de actas
// ===================================================================================
// Fila del listado (pantalla 04 de la maqueta). La razon social del proveedor ya viene resuelta
// por la vista; el nombre del responsable se resuelve aparte, bajo las politicas de la tabla
// usuario, de modo que un responsable que la RLS no deja ver queda en nulo y la pantalla muestra
// un guion, sin inventar un dato.
export interface RecepcionListado {
  consecutivo: string;
  fecha_documento: string;
  fecha_registro: string;
  proveedor_id: string | null;
  proveedor_razon_social: string | null;
  numero_factura: string | null;
  numero_remision: string | null;
  fecha_remision: string | null;
  orden_pedido_ref: string | null;
  almacen_destino: string | null;
  estado: EstadoRecepcion;
  responsable_id: string | null;
  responsable_nombre: string | null;
  numero_lineas: number;
  total_solicitado: number;
  total_recibido: number;
  lineas_no_conformes_tecnica: number;
  lineas_no_conformes_admin: number;
  no_conformidad: NoConformidad;
  // Dias entre la fecha de la orden referenciada y la fecha del acta. Nulo cuando el acta no se
  // enlazo con ninguna orden. El listado lo promedia en el indicador de tiempo de pedido a
  // recepcion. NO es la comparacion contra la fecha de entrega esperada: esa mitad del indicador
  // de cumplimiento del proveedor es del Paso 15 (M11).
  dias_desde_orden: number | null;
}

export async function listarRecepciones(): Promise<RecepcionListado[]> {
  const { data, error } = await cliente
    .from('vw_recepcion')
    .select(
      'consecutivo, fecha_documento, fecha_registro, proveedor_id, proveedor_razon_social, numero_factura, numero_remision, fecha_remision, orden_pedido_ref, almacen_destino, estado, responsable_id, numero_lineas, total_solicitado, total_recibido, lineas_no_conformes_tecnica, lineas_no_conformes_admin, no_conformidad, dias_desde_orden',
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
    const respId = (f.responsable_id as string | null) ?? null;
    const dias = f.dias_desde_orden;
    return {
      consecutivo: f.consecutivo as string,
      fecha_documento: f.fecha_documento as string,
      fecha_registro: f.fecha_registro as string,
      proveedor_id: (f.proveedor_id as string | null) ?? null,
      proveedor_razon_social: (f.proveedor_razon_social as string | null) ?? null,
      numero_factura: (f.numero_factura as string | null) ?? null,
      numero_remision: (f.numero_remision as string | null) ?? null,
      fecha_remision: (f.fecha_remision as string | null) ?? null,
      orden_pedido_ref: (f.orden_pedido_ref as string | null) ?? null,
      almacen_destino: (f.almacen_destino as string | null) ?? null,
      estado: f.estado as EstadoRecepcion,
      responsable_id: respId,
      responsable_nombre: respId ? (nombrePorUsuario.get(respId) ?? null) : null,
      numero_lineas: Number(f.numero_lineas ?? 0),
      total_solicitado: Number(f.total_solicitado ?? 0),
      total_recibido: Number(f.total_recibido ?? 0),
      lineas_no_conformes_tecnica: Number(f.lineas_no_conformes_tecnica ?? 0),
      lineas_no_conformes_admin: Number(f.lineas_no_conformes_admin ?? 0),
      no_conformidad: f.no_conformidad as NoConformidad,
      dias_desde_orden: dias === null || dias === undefined ? null : Number(dias),
    };
  });
}

// ===================================================================================
// Detalle de un acta
// ===================================================================================
// Linea del acta tal como se graba, con los atributos del producto resueltos del maestro para
// mostrarla y para imprimirla. La recepcion no crea ni edita productos: categoria, descripcion,
// presentacion y clase de riesgo se leen, nunca se escriben desde aqui.
//
// clase_riesgo y categoria viajan porque el acta impresa decide con ellas si incluye el bloque de
// firma del lider biomedico: la inclusion de tecnologia biomedica se determina por la categoria y
// la clase de riesgo de las lineas, no por una marca manual (docs/07 y criterio 7 de M05).
export interface LineaRecepcionDetalle {
  numero_linea: number;
  producto_codigo: string;
  descripcion: string;
  categoria: Categoria;
  presentacion: string | null;
  unidad_base: string | null;
  clase_riesgo: string | null;
  // Marca y fabricante viajan porque el acta impresa los lleva como columnas propias (docs/07).
  // La matriz de aplicabilidad exige el fabricante en las cuatro categorias y la marca en todas
  // menos medicamento, donde no aplica; el documento imprime N/A en ese caso, nunca un blanco.
  marca: string | null;
  fabricante: string | null;
  lote: string | null;
  fecha_fabricacion: string | null;
  fecha_vencimiento: string | null;
  registro_sanitario_id: number | null;
  registro_sanitario_numero: string | null;
  registro_sanitario_estado: 'vigente' | 'vencido' | 'na_rs' | null;
  registro_sanitario_vence: string | null;
  cantidad_solicitada: number | null;
  cantidad_recibida: number;
  cumple_administrativa: boolean | null;
  cumple_tecnica: boolean | null;
  // Almacen que decidio la funcion de la base, no la pantalla: el de la cabecera cuando la linea
  // cumple, el de cuarentena cuando la verificacion tecnica falla (regla R11).
  almacen_destino: string | null;
  almacen_destino_nombre: string | null;
  observaciones: string | null;
  // Condicion de conservacion del producto, del maestro. Decide si las columnas de temperatura y
  // hora del acta salen con casilla en blanco o con N/A (decision D2 del Paso 16).
  condicion_conservacion: string | null;
}

// Firmante de un bloque de firma del acta impresa, con su nombre y cargo del maestro de usuarios.
// No es una firma electronica: el acta se imprime y se rubrica a mano (decision deliberada del
// alcance, CLAUDE.md numeral 7). El cargo puede venir vacio en el maestro; el documento lo deja en
// blanco antes que inventarlo.
//
// `designado` dice si hay una persona detras de ese bloque. Es false en dos casos distintos que al
// papel le dan lo mismo -no hay designacion, o el designado se inactivo- y en los dos el documento
// imprime la linea de nombre EN BLANCO para diligenciar a mano. Lo usa tambien la pantalla para
// advertir antes de imprimir.
export interface FirmanteActa {
  rol: 'auxiliar_registro' | 'responsable_tecnico' | 'lider_biomedico';
  nombre: string;
  cargo: string | null;
  designado: boolean;
}

export interface RecepcionDetalle {
  consecutivo: string;
  fecha_documento: string;
  // Marca temporal que fijo el reloj de la base al grabar (regla innegociable 4). Nunca la hora
  // del equipo del operario. El acta impresa la muestra junto al usuario que la grabo.
  fecha_registro: string;
  numero_factura: string | null;
  numero_remision: string | null;
  fecha_remision: string | null;
  orden_pedido_ref: string | null;
  almacen_destino: string | null;
  almacen_destino_nombre: string | null;
  estado: EstadoRecepcion;
  no_conformidad: NoConformidad;
  total_solicitado: number;
  total_recibido: number;
  proveedor: Proveedor | null;
  responsable_nombre: string | null;
  responsable_cargo: string | null;
  lineas: LineaRecepcionDetalle[];
  // Los TRES firmantes del acta impresa, resueltos por la base y siempre en este orden: auxiliar
  // que registro, responsable tecnico designado, lider biomedico designado. Son siempre tres,
  // aunque falte una designacion: en ese caso el firmante llega con `designado` en false y el
  // documento imprime el recuadro con el nombre en blanco, porque el papel debe poder firmarse
  // igual y un nombre supuesto en un acta firmada seria una falsedad.
  firmantes: FirmanteActa[];
}

export async function obtenerRecepcion(
  consecutivo: string,
): Promise<RecepcionDetalle | null> {
  const { data: cab, error: errCab } = await cliente
    .from('vw_recepcion')
    .select(
      'consecutivo, fecha_documento, fecha_registro, proveedor_id, numero_factura, numero_remision, fecha_remision, orden_pedido_ref, almacen_destino, estado, responsable_id, total_solicitado, total_recibido, no_conformidad',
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
      'numero_linea, producto_codigo, lote, fecha_fabricacion, fecha_vencimiento, registro_sanitario_id, cantidad_solicitada, cantidad_recibida, cumple_administrativa, cumple_tecnica, almacen_destino, observaciones',
    )
    .eq('documento_consecutivo', consecutivo)
    .order('numero_linea');
  if (errLineas) {
    throw new Error(errLineas.message);
  }
  const lineas = (lineasCrudas ?? []) as Record<string, unknown>[];

  // Atributos de los productos de las lineas. Se traen las columnas planas de unidad y se cruzan
  // contra un solo listado de unidad_medida: producto tiene tres claves foraneas hacia esa tabla
  // (base, comercial y normativa), y con mas de una el embebido de relacion de PostgREST se
  // vuelve ambiguo y devuelve error en lugar de filas (misma razon que en api/maestros.ts).
  const codigos = [...new Set(lineas.map((l) => l.producto_codigo as string))];
  const productoPorCodigo = new Map<
    string,
    {
      descripcion: string;
      categoria: Categoria;
      clase_riesgo: string | null;
      marca: string | null;
      fabricante: string | null;
      condicion_conservacion: string | null;
      unidad_base_id: number;
      presentacion_comercial_id: number;
    }
  >();
  if (codigos.length > 0) {
    const { data: productos, error: errProd } = await cliente
      .from('producto')
      .select(
        'codigo_interno, descripcion, categoria, clase_riesgo, clase_riesgo_reactivo, marca, fabricante, condicion_conservacion, unidad_base_id, presentacion_comercial_id',
      )
      .in('codigo_interno', codigos);
    if (errProd) {
      throw new Error(errProd.message);
    }
    for (const p of (productos ?? []) as Record<string, unknown>[]) {
      productoPorCodigo.set(p.codigo_interno as string, {
        descripcion: p.descripcion as string,
        categoria: p.categoria as Categoria,
        // Dispositivo medico y reactivo de diagnostico guardan su clasificacion en columnas
        // distintas (la matriz de aplicabilidad lo exige asi); el acta solo necesita saber cual
        // aplica, de modo que se consolida en un unico dato para imprimir.
        clase_riesgo:
          ((p.clase_riesgo as string | null) ??
            (p.clase_riesgo_reactivo as string | null)) ||
          null,
        marca: (p.marca as string | null) ?? null,
        fabricante: (p.fabricante as string | null) ?? null,
        // Condicion de conservacion del maestro de productos. El acta decide con ella si las
        // columnas de temperatura y hora salen con una casilla en blanco para anotar a mano
        // -productos refrigerados o congelados- o con N/A -ambiente controlado- por la decision D2
        // del Paso 16. El acta NO deduce la condicion de nada: la trae el maestro.
        condicion_conservacion: (p.condicion_conservacion as string | null) ?? null,
        unidad_base_id: Number(p.unidad_base_id),
        presentacion_comercial_id: Number(p.presentacion_comercial_id),
      });
    }
  }

  const { data: unidades } = await cliente.from('unidad_medida').select('id, nombre');
  const nombrePorUnidad = new Map<number, string>();
  for (const u of (unidades ?? []) as { id: number; nombre: string }[]) {
    nombrePorUnidad.set(Number(u.id), u.nombre);
  }

  // Numero y vigencia del registro sanitario que ampara cada lote. Se lee del maestro por su
  // identificador: el acta impresa muestra el numero, y la pantalla de detalle advierte si el
  // amparo no estaba vigente a la fecha del acta (hecho que la funcion deja constanciado en la
  // bitacora y no bloquea, por instruccion expresa del propietario).
  const idsRegistro = [
    ...new Set(
      lineas
        .map((l) => l.registro_sanitario_id as number | null)
        .filter((id): id is number => id !== null && id !== undefined),
    ),
  ];
  const registroPorId = new Map<
    number,
    {
      numero: string;
      estado: 'vigente' | 'vencido' | 'na_rs';
      fecha_vencimiento: string | null;
    }
  >();
  if (idsRegistro.length > 0) {
    const { data: registros } = await cliente
      .from('registro_sanitario')
      .select('id, numero, estado, fecha_vencimiento')
      .in('id', idsRegistro);
    for (const r of (registros ?? []) as Record<string, unknown>[]) {
      registroPorId.set(Number(r.id), {
        numero: r.numero as string,
        estado: r.estado as 'vigente' | 'vencido' | 'na_rs',
        fecha_vencimiento: (r.fecha_vencimiento as string | null) ?? null,
      });
    }
  }

  const { data: almacenes } = await cliente.from('almacen').select('codigo, nombre');
  const nombrePorAlmacen = new Map<string, string>();
  for (const a of (almacenes ?? []) as { codigo: string; nombre: string }[]) {
    nombrePorAlmacen.set(a.codigo, a.nombre);
  }

  // Proveedor con sus datos de contacto, leidos de la tabla y no de vw_proveedor_seleccionable:
  // un acta ya grabada a un proveedor despues suspendido debe conservar sus datos al reimprimirse.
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
  // LOS FIRMANTES LOS RESUELVE LA BASE, NO ESTA CAPA. CIERRE DE UN DEFECTO DEL NUMERAL 7.
  // =================================================================================
  // Paso 16. Hasta el Paso 15 esto eran dos consultas a la tabla `usuario`: una por el
  // identificador de quien registro, y otra por rol para traer al responsable tecnico y al lider
  // biomedico. Las dos estaban mal por la misma razon, y el defecto no se veia en ninguna prueba.
  //
  // LA POLITICA DE LECTURA DE `usuario` ES `id = auth.uid() or es_superadministrador()`. Un auxiliar
  // de almacen no puede leer la fila de NADIE MAS. De modo que la consulta por rol devolvia cero
  // filas con la identidad del auxiliar que acababa de hacer la recepcion, y las dos filas con la
  // del superadministrador: la MISMA acta salia con los nombres de sus firmantes o sin ellos segun
  // quien le diera a imprimir. Y la consulta por identificador fallaba igual en cuanto un auxiliar
  // reimprimia el acta de otro: el bloque de metadatos y la linea de registro del sistema salian
  // sin el nombre del responsable del registro.
  // Es el defecto que describe el numeral 7 de CLAUDE.md, en su forma mas limpia: la pantalla
  // derivaba lo que imprime de una tabla que la seguridad de fila le recorta, de modo que el aviso
  // -aqui, el nombre- aparecia cuando el dato era propio y desaparecia cuando era ajeno.
  //
  // LA SALIDA NO FUE ABRIR LA LECTURA DE `usuario`, sino pedirle a la base la respuesta ya
  // calculada: `firmantes_acta_recepcion` devuelve los TRES firmantes del acta, con nombre, cargo y
  // si hay designado, acotada con la misma funcion de alcance que usan las politicas
  // (almacen_asignado). El porque completo esta en el encabezado de la migracion 0043.
  //
  // UN ERROR AQUI NO SE TRAGA. Si la funcion falla -sin sesion, acta de otro almacen, funcion sin
  // permiso de ejecucion- se levanta la excepcion en lugar de seguir con una lista vacia: un acta
  // impresa con tres bloques de firma en blanco por un fallo silencioso es peor que no imprimir.
  const { data: firmantesCrudos, error: errFirmantes } = await cliente.rpc(
    'firmantes_acta_recepcion',
    { p_consecutivo: consecutivo },
  );
  if (errFirmantes) {
    throw new Error(errFirmantes.message);
  }
  const firmantes: FirmanteActa[] = (
    (firmantesCrudos ?? []) as Record<string, unknown>[]
  ).map((f) => ({
    rol: f.rol_firmante as FirmanteActa['rol'],
    nombre: (f.nombre as string | null) ?? '',
    cargo: (f.cargo as string | null) ?? null,
    designado: Boolean(f.designado),
  }));

  // El nombre y el cargo de quien registro salen de la MISMA respuesta, para que el bloque de
  // metadatos, la linea de registro del sistema y el primer bloque de firma no puedan discrepar
  // entre si ni volver a depender de la tabla recortada.
  const auxiliar = firmantes.find((f) => f.rol === 'auxiliar_registro') ?? null;
  const responsableNombre = auxiliar && auxiliar.nombre !== '' ? auxiliar.nombre : null;
  const responsableCargo = auxiliar?.cargo ?? null;

  return {
    consecutivo: cabecera.consecutivo as string,
    fecha_documento: cabecera.fecha_documento as string,
    fecha_registro: cabecera.fecha_registro as string,
    numero_factura: (cabecera.numero_factura as string | null) ?? null,
    numero_remision: (cabecera.numero_remision as string | null) ?? null,
    fecha_remision: (cabecera.fecha_remision as string | null) ?? null,
    orden_pedido_ref: (cabecera.orden_pedido_ref as string | null) ?? null,
    almacen_destino: (cabecera.almacen_destino as string | null) ?? null,
    almacen_destino_nombre: cabecera.almacen_destino
      ? (nombrePorAlmacen.get(cabecera.almacen_destino as string) ?? null)
      : null,
    estado: cabecera.estado as EstadoRecepcion,
    no_conformidad: cabecera.no_conformidad as NoConformidad,
    total_solicitado: Number(cabecera.total_solicitado ?? 0),
    total_recibido: Number(cabecera.total_recibido ?? 0),
    proveedor,
    responsable_nombre: responsableNombre,
    responsable_cargo: responsableCargo,
    firmantes,
    lineas: lineas.map((l) => {
      const codigo = l.producto_codigo as string;
      const p = productoPorCodigo.get(codigo);
      const rsId = (l.registro_sanitario_id as number | null) ?? null;
      const rs = rsId !== null ? registroPorId.get(Number(rsId)) : undefined;
      const destino = (l.almacen_destino as string | null) ?? null;
      return {
        numero_linea: Number(l.numero_linea),
        producto_codigo: codigo,
        descripcion: p?.descripcion ?? codigo,
        categoria: (p?.categoria ?? 'insumo') as Categoria,
        presentacion: p
          ? (nombrePorUnidad.get(p.presentacion_comercial_id) ?? null)
          : null,
        unidad_base: p ? (nombrePorUnidad.get(p.unidad_base_id) ?? null) : null,
        clase_riesgo: p?.clase_riesgo ?? null,
        marca: p?.marca ?? null,
        fabricante: p?.fabricante ?? null,
        condicion_conservacion: p?.condicion_conservacion ?? null,
        lote: (l.lote as string | null) ?? null,
        fecha_fabricacion: (l.fecha_fabricacion as string | null) ?? null,
        fecha_vencimiento: (l.fecha_vencimiento as string | null) ?? null,
        registro_sanitario_id: rsId === null ? null : Number(rsId),
        registro_sanitario_numero: rs?.numero ?? null,
        registro_sanitario_estado: rs?.estado ?? null,
        registro_sanitario_vence: rs?.fecha_vencimiento ?? null,
        cantidad_solicitada:
          l.cantidad_solicitada === null || l.cantidad_solicitada === undefined
            ? null
            : Number(l.cantidad_solicitada),
        cantidad_recibida: Number(l.cantidad_recibida ?? 0),
        cumple_administrativa:
          l.cumple_administrativa === null || l.cumple_administrativa === undefined
            ? null
            : Boolean(l.cumple_administrativa),
        cumple_tecnica:
          l.cumple_tecnica === null || l.cumple_tecnica === undefined
            ? null
            : Boolean(l.cumple_tecnica),
        almacen_destino: destino,
        almacen_destino_nombre: destino ? (nombrePorAlmacen.get(destino) ?? null) : null,
        observaciones: (l.observaciones as string | null) ?? null,
      };
    }),
  };
}

// ===================================================================================
// Enlace con la orden de pedido
// ===================================================================================
// Orden que todavia admite recepcion: abierta o parcialmente recibida. El estado lo deriva
// vw_orden_pedido; aqui solo se filtra por el estado derivado. Una orden cerrada -completa o
// cerrada a mano- no se ofrece, y una anulada tampoco.
export interface OrdenRecibible {
  consecutivo: string;
  fecha_documento: string;
  fecha_entrega_esperada: string | null;
  proveedor_id: string | null;
  total_solicitado: number;
  total_pendiente: number;
  estado_derivado: 'abierta' | 'parcial';
}

export async function listarOrdenesRecibibles(): Promise<OrdenRecibible[]> {
  const { data, error } = await cliente
    .from('vw_orden_pedido')
    .select(
      'consecutivo, fecha_documento, fecha_entrega_esperada, proveedor_id, total_solicitado, total_pendiente, estado_derivado',
    )
    .in('estado_derivado', ['abierta', 'parcial'])
    .order('consecutivo', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as Record<string, unknown>[]).map((f) => ({
    consecutivo: f.consecutivo as string,
    fecha_documento: f.fecha_documento as string,
    fecha_entrega_esperada: (f.fecha_entrega_esperada as string | null) ?? null,
    proveedor_id: (f.proveedor_id as string | null) ?? null,
    total_solicitado: Number(f.total_solicitado ?? 0),
    total_pendiente: Number(f.total_pendiente ?? 0),
    estado_derivado: f.estado_derivado as 'abierta' | 'parcial',
  }));
}

// Linea de una orden lista para cargarse en la captura, con lo que aun falta por recibir. El
// pendiente se calcula aqui con el mismo criterio de vw_orden_pedido -solicitado por producto
// menos recibido por producto en las actas no anuladas que referencian la orden-, porque la vista
// solo expone el agregado del documento y la pantalla necesita el desglose por producto.
export interface LineaOrdenParaRecibir {
  producto_codigo: string;
  descripcion: string;
  categoria: Categoria;
  presentacion: string | null;
  unidad_base: string | null;
  cantidad_solicitada: number;
  cantidad_recibida: number;
  cantidad_pendiente: number;
}

export async function lineasParaRecibir(
  ordenConsecutivo: string,
): Promise<LineaOrdenParaRecibir[]> {
  const { data: lineasCrudas, error } = await cliente
    .from('documento_linea')
    .select('producto_codigo, cantidad_solicitada')
    .eq('documento_consecutivo', ordenConsecutivo)
    .order('numero_linea');
  if (error) {
    throw new Error(error.message);
  }
  const lineas = (lineasCrudas ?? []) as {
    producto_codigo: string;
    cantidad_solicitada: number | null;
  }[];
  if (lineas.length === 0) {
    return [];
  }

  const solicitadoPorProducto = new Map<string, number>();
  for (const l of lineas) {
    solicitadoPorProducto.set(
      l.producto_codigo,
      (solicitadoPorProducto.get(l.producto_codigo) ?? 0) +
        Number(l.cantidad_solicitada ?? 0),
    );
  }

  // Actas no anuladas que referencian esta orden, y lo recibido en ellas por producto.
  const { data: actas } = await cliente
    .from('vw_recepcion')
    .select('consecutivo, estado')
    .eq('orden_pedido_ref', ordenConsecutivo);
  const consecutivosActa = ((actas ?? []) as { consecutivo: string; estado: string }[])
    .filter((a) => a.estado !== 'anulada')
    .map((a) => a.consecutivo);

  const recibidoPorProducto = new Map<string, number>();
  if (consecutivosActa.length > 0) {
    const { data: recibidas } = await cliente
      .from('documento_linea')
      .select('producto_codigo, cantidad_recibida')
      .in('documento_consecutivo', consecutivosActa);
    for (const r of (recibidas ?? []) as {
      producto_codigo: string;
      cantidad_recibida: number | null;
    }[]) {
      recibidoPorProducto.set(
        r.producto_codigo,
        (recibidoPorProducto.get(r.producto_codigo) ?? 0) +
          Number(r.cantidad_recibida ?? 0),
      );
    }
  }

  const codigos = [...solicitadoPorProducto.keys()];
  const { data: productos, error: errProd } = await cliente
    .from('producto')
    .select(
      'codigo_interno, descripcion, categoria, unidad_base_id, presentacion_comercial_id',
    )
    .in('codigo_interno', codigos);
  if (errProd) {
    throw new Error(errProd.message);
  }
  const productoPorCodigo = new Map<string, Record<string, unknown>>();
  for (const p of (productos ?? []) as Record<string, unknown>[]) {
    productoPorCodigo.set(p.codigo_interno as string, p);
  }

  const { data: unidades } = await cliente.from('unidad_medida').select('id, nombre');
  const nombrePorUnidad = new Map<number, string>();
  for (const u of (unidades ?? []) as { id: number; nombre: string }[]) {
    nombrePorUnidad.set(Number(u.id), u.nombre);
  }

  return codigos.map((codigo) => {
    const p = productoPorCodigo.get(codigo);
    const solicitada = solicitadoPorProducto.get(codigo) ?? 0;
    const recibida = recibidoPorProducto.get(codigo) ?? 0;
    return {
      producto_codigo: codigo,
      descripcion: (p?.descripcion as string | undefined) ?? codigo,
      categoria: ((p?.categoria as Categoria | undefined) ?? 'insumo') as Categoria,
      presentacion: p
        ? (nombrePorUnidad.get(Number(p.presentacion_comercial_id)) ?? null)
        : null,
      unidad_base: p ? (nombrePorUnidad.get(Number(p.unidad_base_id)) ?? null) : null,
      cantidad_solicitada: solicitada,
      cantidad_recibida: recibida,
      cantidad_pendiente: Math.max(solicitada - recibida, 0),
    };
  });
}

// ===================================================================================
// Grabado del acta
// ===================================================================================
// Cabecera que viaja a registrar_recepcion. Los nombres de campo son los que la funcion lee del
// jsonb: cambiarlos aqui rompe el grabado sin que el compilador lo note, de modo que esta
// estructura es el contrato y no debe renombrarse por estilo.
//
// fecha_documento admite una fecha anterior a hoy (regla R20: la mercancia pudo llegar antes de
// que alguien la registrara). La fecha de REGISTRO no viaja: la fija el reloj de la base (regla
// innegociable 4). almacen_destino es el almacen general al que entra la mercancia conforme; la
// funcion desvia por su cuenta a cuarentena las lineas que no cumplen la verificacion tecnica, de
// modo que la pantalla no decide ese destino.
export interface CabeceraRecepcion {
  proveedor_id: string;
  numero_factura: string;
  numero_remision: string | null;
  fecha_remision: string | null;
  almacen_destino: string;
  fecha_documento: string | null;
  orden_pedido_ref: string | null;
}

// Linea que viaja a registrar_recepcion. cantidad_recibida va en unidad base. observaciones es
// obligatoria cuando cumple_tecnica es falso: la base lo exige con el codigo MDR11 y la pantalla
// lo repite solo por comodidad del operario.
export interface LineaRecepcion {
  producto_codigo: string;
  lote: string;
  fecha_fabricacion: string | null;
  fecha_vencimiento: string | null;
  registro_sanitario_id: number | null;
  cantidad_solicitada: number | null;
  cantidad_recibida: number;
  cumple_administrativa: boolean;
  cumple_tecnica: boolean;
  observaciones: string | null;
}

// Graba el acta invocando la funcion de la base y devuelve el consecutivo asignado. Es la UNICA
// escritura del modulo. Un fallo de validacion llega como error con su codigo (MDR02 factura,
// MDR01 campos de linea segun categoria, MDR11 motivo de la no conformidad tecnica, MDLOT el lote
// ya figura en el kardex con otra fecha de vencimiento, MDVAL, MDPER, MDSES) y la pantalla muestra
// el mensaje tal como lo redacto la base. El de MDLOT nombra la fecha ya registrada, de modo que el
// operario sabe si se equivoco al escribirla o si el proveedor le entrego un lote distinto.
export async function registrarRecepcion(
  cabecera: CabeceraRecepcion,
  lineas: LineaRecepcion[],
): Promise<string> {
  const { data, error } = await cliente.rpc('registrar_recepcion', {
    p_cabecera: cabecera,
    p_lineas: lineas,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}
