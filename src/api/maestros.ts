import { cliente } from './cliente';
import type { Categoria } from '../dominio/aplicabilidad';

// Lecturas y escrituras del modulo de maestros (Paso 8, M03): unidades de medida, proveedores,
// areas o servicios, almacenes, productos y registros sanitarios. Toda la seguridad real vive en
// la base. Las lecturas pasan por las politicas _lectura (cualquier usuario activo las ve); las
// escrituras directas pasan por las politicas _insercion y _actualizacion, que exigen el permiso
// maestros/editar, de modo que si un rol sin ese permiso -por ejemplo el auxiliar de almacen-
// llamara a estas funciones, la base rechazaria la operacion con el codigo 42501. El producto es
// la excepcion: no se escribe por tabla directa sino por las funciones crear_producto y
// actualizar_producto, que ademas validan la matriz de aplicabilidad y graban su bitacora. Esta
// capa no decide quien escribe ni filtra filas: solo refleja lo que la base autoriza.

// ===================================================================================
// Unidades de medida
// ===================================================================================
export type TipoUnidad = 'base' | 'comercial' | 'normativa';

export interface UnidadMedida {
  id: number;
  tipo: TipoUnidad;
  nombre: string;
  activo: boolean;
}

export async function listarUnidades(): Promise<UnidadMedida[]> {
  const { data, error } = await cliente
    .from('unidad_medida')
    .select('id, tipo, nombre, activo')
    .order('tipo')
    .order('nombre');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as UnidadMedida[];
}

// Alta de una unidad. La unicidad es por par (tipo, nombre): la base rechaza un duplicado con el
// codigo 23505. La obligatoriedad de que la escritura la haga alguien con permiso la impone la
// politica unidad_medida_insercion.
export async function crearUnidad(datos: {
  tipo: TipoUnidad;
  nombre: string;
}): Promise<void> {
  const { error } = await cliente
    .from('unidad_medida')
    .insert({ tipo: datos.tipo, nombre: datos.nombre.trim() });
  if (error) {
    throw new Error(error.message);
  }
}

// Las unidades no se borran (regla R5): se dan de baja apagando activo. Una unidad inactiva deja
// de ofrecerse para nuevos productos pero sigue amparando a los que ya la referencian.
export async function actualizarUnidad(
  id: number,
  datos: { nombre: string; activo: boolean },
): Promise<void> {
  const { error } = await cliente
    .from('unidad_medida')
    .update({ nombre: datos.nombre.trim(), activo: datos.activo })
    .eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}

// ===================================================================================
// Proveedores
// ===================================================================================
export type EstadoVigenciaProveedor =
  'en_evaluacion' | 'aprobado' | 'suspendido' | 'inactivo';

// Solo datos comerciales. Se excluyen a proposito representante legal, contactos, acuerdos
// comerciales, descuentos, cupos y plazos, para reducir la exposicion frente a la Ley 1581 de
// 2012 (ver migracion 0005): esos campos no existen en la tabla y no deben agregarse.
export interface Proveedor {
  id: string;
  razon_social: string;
  tipo_identificacion: string;
  numero_identificacion: string;
  digito_verificacion: string | null;
  direccion: string | null;
  ciudad: string | null;
  telefono: string | null;
  correo: string | null;
  estado_vigencia: EstadoVigenciaProveedor;
  es_interno: boolean;
}

export type DatosProveedor = Omit<Proveedor, 'id'>;

export async function listarProveedores(): Promise<Proveedor[]> {
  const { data, error } = await cliente
    .from('proveedor')
    .select(
      'id, razon_social, tipo_identificacion, numero_identificacion, digito_verificacion, direccion, ciudad, telefono, correo, estado_vigencia, es_interno',
    )
    .order('razon_social');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as Proveedor[];
}

// Subconjunto de proveedores que pueden ofrecerse en los selectores de otras pantallas (por
// ejemplo la recepcion del modulo M05): solo los aprobados. El recorte lo hace la vista
// vw_proveedor_seleccionable en el servidor (migracion 0019), no una condicion del navegador, de
// modo que no es una sugerencia eludible. La barrera dura que ademas RECHACE recibir de un
// proveedor no aprobado esta en registrar_recepcion (MDP24, Paso 12).
export interface ProveedorSeleccionable {
  id: string;
  razon_social: string;
  tipo_identificacion: string;
  numero_identificacion: string;
  digito_verificacion: string | null;
  es_interno: boolean;
}

export async function listarProveedoresSeleccionables(): Promise<
  ProveedorSeleccionable[]
> {
  const { data, error } = await cliente
    .from('vw_proveedor_seleccionable')
    .select(
      'id, razon_social, tipo_identificacion, numero_identificacion, digito_verificacion, es_interno',
    )
    .order('razon_social');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as ProveedorSeleccionable[];
}

export async function crearProveedor(datos: DatosProveedor): Promise<void> {
  const { error } = await cliente.from('proveedor').insert(datos);
  if (error) {
    throw new Error(error.message);
  }
}

// Actualiza un proveedor. El ciclo de vida del estado de vigencia (en evaluacion, aprobado,
// suspendido, inactivo) se corrige por actualizacion directa; nada se borra (regla R5). Un unico
// proveedor puede ser interno: el indice unico parcial ux_proveedor_interno_unico rechaza un
// segundo con el codigo 23505.
export async function actualizarProveedor(
  id: string,
  datos: Partial<DatosProveedor>,
): Promise<void> {
  const { error } = await cliente.from('proveedor').update(datos).eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}

// ===================================================================================
// Areas o servicios
// ===================================================================================
export type EstadoActivo = 'activo' | 'inactivo';

export interface AreaServicio {
  id: string;
  nombre: string;
  tipo_servicio: string | null;
  responsable_id: string | null;
  ubicacion: string | null;
  estado: EstadoActivo;
  opera_como_almacen: boolean;
}

export type DatosArea = Omit<AreaServicio, 'id'>;

export async function listarAreas(): Promise<AreaServicio[]> {
  const { data, error } = await cliente
    .from('area_servicio')
    .select(
      'id, nombre, tipo_servicio, responsable_id, ubicacion, estado, opera_como_almacen',
    )
    .order('nombre');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as AreaServicio[];
}

export async function crearArea(datos: DatosArea): Promise<void> {
  const { error } = await cliente.from('area_servicio').insert(datos);
  if (error) {
    throw new Error(error.message);
  }
}

export async function actualizarArea(
  id: string,
  datos: Partial<DatosArea>,
): Promise<void> {
  const { error } = await cliente.from('area_servicio').update(datos).eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}

// Plantilla de items habituales de un area, con cantidad sugerida en unidad base. Alimenta el
// modulo diferido de solicitudes en linea de las areas; en el MVP solo se administra aqui.
export interface PlantillaItem {
  id: number;
  area_id: string;
  producto_codigo: string;
  cantidad_sugerida: number;
}

export async function listarPlantilla(areaId: string): Promise<PlantillaItem[]> {
  const { data, error } = await cliente
    .from('area_plantilla_item')
    .select('id, area_id, producto_codigo, cantidad_sugerida')
    .eq('area_id', areaId)
    .order('producto_codigo');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as PlantillaItem[];
}

// Agrega un item a la plantilla. La unicidad es por par (area_id, producto_codigo): la base
// rechaza repetir el mismo producto en la misma area con el codigo 23505.
export async function agregarPlantillaItem(datos: {
  area_id: string;
  producto_codigo: string;
  cantidad_sugerida: number;
}): Promise<void> {
  const { error } = await cliente.from('area_plantilla_item').insert(datos);
  if (error) {
    throw new Error(error.message);
  }
}

export async function actualizarPlantillaItem(
  id: number,
  cantidadSugerida: number,
): Promise<void> {
  const { error } = await cliente
    .from('area_plantilla_item')
    .update({ cantidad_sugerida: cantidadSugerida })
    .eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}

// ===================================================================================
// Almacenes
// ===================================================================================
// El tipo refrigerado no existe: el enum tipo_almacen solo contempla estos tres. La base rechaza
// cualquier otro con el codigo 22P02 (valor de enum invalido). El codigo es la clave: dos digitos,
// impuesto por la restriccion chk_almacen_codigo_dos_digitos (codigo 23514 si no cumple).
export type TipoAlmacen = 'general' | 'subalmacen_area' | 'cuarentena';

export interface Almacen {
  codigo: string;
  nombre: string;
  tipo: TipoAlmacen;
  responsable_id: string | null;
  area_id: string | null;
  estado: EstadoActivo;
}

export async function listarAlmacenes(): Promise<Almacen[]> {
  const { data, error } = await cliente
    .from('almacen')
    .select('codigo, nombre, tipo, responsable_id, area_id, estado')
    .order('codigo');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as Almacen[];
}

export async function crearAlmacen(datos: Almacen): Promise<void> {
  const { error } = await cliente.from('almacen').insert(datos);
  if (error) {
    throw new Error(error.message);
  }
}

// Los almacenes no se borran (regla R5): se dan de baja apagando el estado. El codigo es la clave
// y no se cambia.
export async function actualizarAlmacen(
  codigo: string,
  datos: Partial<Omit<Almacen, 'codigo'>>,
): Promise<void> {
  const { error } = await cliente.from('almacen').update(datos).eq('codigo', codigo);
  if (error) {
    throw new Error(error.message);
  }
}

// ===================================================================================
// Productos y registros sanitarios
// ===================================================================================
// Fila de la lista de productos, con los nombres de unidad resueltos por relacion de clave
// foranea y la existencia agregada de vw_saldo. La existencia es informativa: el saldo real lo
// calcula el kardex (regla R7) y en M03 aun no hay movimientos, de modo que empieza en cero.
export interface ProductoListado {
  codigo_interno: string;
  descripcion: string;
  categoria: Categoria;
  marca: string | null;
  presentacion: string | null;
  unidad_base: string | null;
  condicion_conservacion: string;
  stock_minimo: number;
  existencia: number;
  estado: EstadoActivo;
}

// Registro completo del maestro, tal como lo recibe y lo devuelve la ficha del producto. Los
// campos condicionados por categoria son nullable; su obligatoriedad o prohibicion las imponen la
// restriccion chk_producto_aplicabilidad y la funcion validar_aplicabilidad.
export interface ProductoDetalle {
  codigo_interno: string;
  descripcion: string;
  categoria: Categoria;
  principio_activo: string | null;
  forma_farmaceutica: string | null;
  concentracion: string | null;
  marca: string | null;
  serie: string | null;
  clase_riesgo: string | null;
  clase_riesgo_reactivo: string | null;
  vida_util: string | null;
  fabricante: string;
  unidad_base_id: number;
  presentacion_comercial_id: number;
  factor_conversion: number;
  unidad_medida_normativa_id: number | null;
  permite_fraccionamiento: boolean;
  condicion_conservacion: string;
  stock_minimo: number;
  codigo_barras: string | null;
  condicion_control: string | null;
  estado: EstadoActivo;
}

export interface RegistroSanitario {
  id: number;
  producto_codigo: string;
  numero: string;
  titular: string | null;
  fecha_expedicion: string | null;
  fecha_vencimiento: string | null;
  estado: 'vigente' | 'vencido' | 'na_rs';
}

// Datos de un registro sanitario tal como los arma la ficha. En el alta de un producto nuevo
// viajan dentro de crear_producto (ver crearProducto); en edicion se insertan por esta via.
export interface DatosRegistro {
  numero: string;
  titular: string | null;
  fecha_expedicion: string | null;
  fecha_vencimiento: string | null;
  estado: 'vigente' | 'vencido' | 'na_rs';
}

// Lista de productos para la pantalla. Resuelve el nombre de la unidad base y de la presentacion
// comercial, y suma la existencia por producto desde vw_saldo (que respeta las politicas por
// almacen). El volumen esperado es pequeno (doscientas referencias), de modo que agregar y cruzar
// en el cliente no introduce complejidad injustificada.
//
// POR QUE NO SE USA EL EMBEBIDO DE RELACION DE POSTGREST. Seria natural pedir el nombre de la
// unidad con un embebido (base:unidad_base_id(nombre)), pero producto tiene TRES claves foraneas
// compuestas contra unidad_medida (base, comercial y normativa, migracion 0012). Con mas de una
// clave foranea hacia la misma tabla el embebido se vuelve ambiguo y PostgREST devuelve error, no
// filas. Ese error era la causa de que la pantalla de productos se quedara "Cargando..." sin fin.
// Por eso aqui se traen las columnas planas de id y se cruzan contra un solo listado de unidades,
// que es inequivoco y ademas una sola consulta mas.
export async function listarProductos(): Promise<ProductoListado[]> {
  const { data, error } = await cliente
    .from('producto')
    .select(
      'codigo_interno, descripcion, categoria, marca, condicion_conservacion, stock_minimo, estado, unidad_base_id, presentacion_comercial_id',
    )
    .order('codigo_interno');
  if (error) {
    throw new Error(error.message);
  }

  // Nombres de unidad por id, en una sola consulta. Cubre tanto la unidad base como la presentacion
  // comercial, porque ambas son filas de unidad_medida.
  const { data: unidades, error: errUnidades } = await cliente
    .from('unidad_medida')
    .select('id, nombre');
  if (errUnidades) {
    throw new Error(errUnidades.message);
  }
  const nombrePorUnidad = new Map<number, string>();
  for (const u of (unidades ?? []) as { id: number; nombre: string }[]) {
    nombrePorUnidad.set(Number(u.id), u.nombre);
  }

  const { data: saldos, error: errSaldo } = await cliente
    .from('vw_saldo')
    .select('producto_codigo, saldo');
  if (errSaldo) {
    throw new Error(errSaldo.message);
  }
  const existenciaPorProducto = new Map<string, number>();
  for (const s of (saldos ?? []) as { producto_codigo: string; saldo: number }[]) {
    existenciaPorProducto.set(
      s.producto_codigo,
      (existenciaPorProducto.get(s.producto_codigo) ?? 0) + Number(s.saldo),
    );
  }

  return ((data ?? []) as Record<string, unknown>[]).map((p) => ({
    codigo_interno: p.codigo_interno as string,
    descripcion: p.descripcion as string,
    categoria: p.categoria as Categoria,
    marca: (p.marca as string | null) ?? null,
    presentacion: nombrePorUnidad.get(Number(p.presentacion_comercial_id)) ?? null,
    unidad_base: nombrePorUnidad.get(Number(p.unidad_base_id)) ?? null,
    condicion_conservacion: p.condicion_conservacion as string,
    stock_minimo: Number(p.stock_minimo ?? 0),
    existencia: existenciaPorProducto.get(p.codigo_interno as string) ?? 0,
    estado: p.estado as EstadoActivo,
  }));
}

// Registro completo de un producto, para abrir su ficha en edicion.
export async function obtenerProducto(codigo: string): Promise<ProductoDetalle | null> {
  const { data, error } = await cliente
    .from('producto')
    .select(
      'codigo_interno, descripcion, categoria, principio_activo, forma_farmaceutica, concentracion, marca, serie, clase_riesgo, clase_riesgo_reactivo, vida_util, fabricante, unidad_base_id, presentacion_comercial_id, factor_conversion, unidad_medida_normativa_id, permite_fraccionamiento, condicion_conservacion, stock_minimo, codigo_barras, condicion_control, estado',
    )
    .eq('codigo_interno', codigo)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return (data as ProductoDetalle | null) ?? null;
}

// Crea un producto. No escribe la tabla directamente: invoca la funcion crear_producto, que
// verifica sesion y permiso, valida la matriz de aplicabilidad (mensaje MDR01 si no cumple),
// autogenera el codigo PR-000000, exige al menos un registro sanitario para medicamento,
// dispositivo medico y reactivo de diagnostico, e inserta producto y registros en una sola
// transaccion. Los registros viajan dentro de p_datos->'registros'. Devuelve el codigo creado.
export async function crearProducto(
  datos: Record<string, unknown>,
  registros: DatosRegistro[],
): Promise<string> {
  const { data, error } = await cliente.rpc('crear_producto', {
    p_datos: { ...datos, registros },
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}

// Actualiza un producto existente por su codigo. Invoca actualizar_producto, que revalida la
// matriz. Los registros sanitarios no viajan aqui: en edicion se agregan con agregarRegistro y su
// estado se corrige con cambiarEstadoRegistro, porque el codigo del producto ya existe.
export async function actualizarProducto(
  codigo: string,
  datos: Record<string, unknown>,
): Promise<string> {
  const { data, error } = await cliente.rpc('actualizar_producto', {
    p_codigo: codigo,
    p_datos: datos,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as string;
}

// Vista consolidada de todos los registros sanitarios con la descripcion de su producto, para la
// pestana de registros sanitarios. Resuelve la descripcion por relacion de clave foranea. El
// volumen es pequeno (doscientas referencias), de modo que traerlos todos no introduce complejidad
// injustificada. La lectura la acota la politica registro_sanitario_lectura.
export interface RegistroConProducto extends RegistroSanitario {
  producto_descripcion: string | null;
}

export async function listarTodosRegistros(): Promise<RegistroConProducto[]> {
  const { data, error } = await cliente
    .from('registro_sanitario')
    .select(
      'id, producto_codigo, numero, titular, fecha_expedicion, fecha_vencimiento, estado, producto:producto_codigo(descripcion)',
    )
    .order('producto_codigo')
    .order('id');
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as number,
    producto_codigo: r.producto_codigo as string,
    numero: r.numero as string,
    titular: (r.titular as string | null) ?? null,
    fecha_expedicion: (r.fecha_expedicion as string | null) ?? null,
    fecha_vencimiento: (r.fecha_vencimiento as string | null) ?? null,
    estado: r.estado as RegistroSanitario['estado'],
    producto_descripcion:
      (r.producto as { descripcion: string } | null)?.descripcion ?? null,
  }));
}

export async function listarRegistros(
  productoCodigo: string,
): Promise<RegistroSanitario[]> {
  const { data, error } = await cliente
    .from('registro_sanitario')
    .select(
      'id, producto_codigo, numero, titular, fecha_expedicion, fecha_vencimiento, estado',
    )
    .eq('producto_codigo', productoCodigo)
    .order('id');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as RegistroSanitario[];
}

// Agrega un registro sanitario a un producto que ya existe (modo edicion). Un producto puede
// amparar varios registros vigentes a la vez (criterio 5 de M03): no hay restriccion que lo
// impida y es deliberado. La escritura pasa por la politica registro_sanitario_insercion y el
// trigger de auditoria deja el asiento en bitacora.
export async function agregarRegistro(
  productoCodigo: string,
  datos: DatosRegistro,
): Promise<void> {
  const { error } = await cliente
    .from('registro_sanitario')
    .insert({ producto_codigo: productoCodigo, ...datos });
  if (error) {
    throw new Error(error.message);
  }
}

// Corrige el estado de un registro sanitario (vigente, vencido, na_rs). Nada se borra (regla R5):
// un registro que deja de estar vigente se marca, no se elimina.
export async function cambiarEstadoRegistro(
  id: number,
  estado: 'vigente' | 'vencido' | 'na_rs',
): Promise<void> {
  const { error } = await cliente
    .from('registro_sanitario')
    .update({ estado })
    .eq('id', id);
  if (error) {
    throw new Error(error.message);
  }
}
