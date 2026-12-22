// Verificador de la invariante del Paso 4: "toda funcion del esquema public nace cerrada y solo
// se abre de forma explicita". El cierre real lo impone supabase/funciones/9999 al aplicarse
// -el archivo se llamo 0014 hace tiempo y el nombre viejo sobrevivio en este comentario y en el
// aviso de bd:migrar hasta el 2026-11-21, haciendo perder el tiempo a quien lo siguio-;
// este modulo es el guardian que DETECTA si alguna funcion quedo abierta de mas, venga por donde
// venga el cambio. Lo ejecutan bd-migrar (una migracion puede crear o reemplazar funciones y
// dejarlas abiertas por omision), bd-aplicar-seguridad (autoverificacion al terminar) y
// bd-probar-sql (malla de confirmacion antes de comitear). Al estar cableado en los runners, la
// regla no depende de que nadie la recuerde: se impone sola.
//
// Vigila la SOBREexposicion (que nada este abierto mas alla de lo autorizado), que es el riesgo
// de seguridad. La subexposicion (una funcion autorizada que quedo cerrada por error) la detectan
// las pruebas funcionales, no este verificador.

// Lista blanca: las unicas funciones que PUEDEN estar abiertas, y a que roles de la API. DEBE
// COINCIDIR con los "grant execute" de supabase/funciones/9999_cerrar_ejecucion_funciones.sql.
// Si divergen, este verificador falla de forma ruidosa y obliga a corregir la lista; por eso la
// duplicacion no es un "acuerdese", sino una condicion que se comprueba sola.
export const FUNCIONES_ABIERTAS_AUTORIZADAS = [
  { nombre: 'hora_servidor', anon: true, auth: true }, // comprobacion de conexion, unica con anon
  { nombre: 'perfil_rol', anon: false, auth: true }, // ayudante de las politicas de fila
  { nombre: 'perfil_activo', anon: false, auth: true }, // ayudante de las politicas de fila
  { nombre: 'es_superadministrador', anon: false, auth: true }, // ayudante de las politicas de fila
  { nombre: 'tiene_permiso', anon: false, auth: true }, // ayudante de las politicas de fila
  { nombre: 'almacen_asignado', anon: false, auth: true }, // ayudante de las politicas de fila
  { nombre: 'validar_aplicabilidad', anon: false, auth: true }, // validacion pura para la interfaz
  { nombre: 'crear_producto', anon: false, auth: true }, // funcion de negocio
  { nombre: 'actualizar_producto', anon: false, auth: true }, // funcion de negocio
  { nombre: 'registrar_recepcion', anon: false, auth: true }, // funcion de negocio
  { nombre: 'registrar_salida', anon: false, auth: true }, // funcion de negocio
  { nombre: 'registrar_traslado', anon: false, auth: true }, // funcion de negocio
  // liberar_cuarentena NO figura aqui desde el Paso 13: al cerrar el asunto P38 el propietario
  // ratifico que la liberacion tiene UNA sola via -la solicitud y su decision- y la funcion quedo
  // cerrada a la API. Solo la invoca decidir_solicitud, como propietaria. Si apareciera abierta, este
  // verificador debe fallar: seria la via directa reabierta sin que nadie lo decidiera.
  { nombre: 'solicitar_baja_o_ajuste', anon: false, auth: true }, // funcion de negocio
  { nombre: 'decidir_solicitud', anon: false, auth: true }, // funcion de negocio
  { nombre: 'grabar_toma_inventario', anon: false, auth: true }, // funcion de negocio
  { nombre: 'anular_documento', anon: false, auth: true }, // funcion de negocio
  { nombre: 'registrar_ingreso', anon: false, auth: true }, // sella la hora de ingreso del propio usuario (Paso 5)
  { nombre: 'consecutivos_estado', anon: false, auth: true }, // estado de la numeracion, solo lectura (Paso 7)
  { nombre: 'crear_orden_pedido', anon: false, auth: true }, // funcion de negocio (Paso 9, M04)
  { nombre: 'cerrar_orden_pedido', anon: false, auth: true }, // funcion de negocio (Paso 9, M04)
  { nombre: 'saldo_a_fecha', anon: false, auth: true }, // saldo a fecha de corte, solo lectura (Paso 11, M06)
  { nombre: 'fecha_institucional', anon: false, auth: true }, // marca de tiempo a fecha en la zona de la institucion (P27)
  { nombre: 'hoy_institucional', anon: false, auth: true }, // fecha de hoy en la institucion (P27)
  { nombre: 'solicitar_liberacion_cuarentena', anon: false, auth: true }, // paso 1 de la liberacion de cuarentena (Paso 13, M08)
  { nombre: 'registrar_devolucion_proveedor', anon: false, auth: true }, // devolucion al proveedor desde cuarentena (Paso 13, M08)
  { nombre: 'nombre_de_usuario', anon: false, auth: true }, // nombre para mostrar, lo invoca vw_solicitud_aprobacion (Paso 14, M09)
  // La variante por lote de la anterior (Paso 17A, migracion 0044, asunto P48). Devuelve lo mismo
  // -nombre y cargo, nada mas- para el mismo universo de usuarios, en una sola respuesta: la
  // alternativa era una llamada por fila desde un listado de doscientas filas. No amplia nada de lo
  // que la funcion de una en una ya concedia.
  { nombre: 'nombres_de_usuario', anon: false, auth: true }, // la misma, por lote, para los listados (Paso 17A, P48)
  { nombre: 'baldes_bloqueados_por_solicitud', anon: false, auth: true }, // lotes que una pantalla no debe ofrecer (Paso 14, M09)
  { nombre: 'iniciar_toma_inventario', anon: false, auth: true }, // abre la toma fisica (Paso 15, M10)
  { nombre: 'agregar_linea_toma', anon: false, auth: true }, // linea que la fotografia no tenia (Paso 15, M10)
  { nombre: 'registrar_conteo_toma', anon: false, auth: true }, // conteo de una linea (Paso 15, M10)
  { nombre: 'cancelar_toma_inventario', anon: false, auth: true }, // detiene la toma (Paso 15, M10)
  { nombre: 'linea_toma_desactualizada', anon: false, auth: true }, // la invoca vw_toma_inventario_linea (Paso 15, M10)
  // Las tres de los firmantes de los documentos impresos (Paso 16, migracion 0043). Se abren a
  // authenticated y a nadie mas. Existen por el numeral 7 del contrato: la politica de lectura de
  // `usuario` deja ver a cada uno solo su propia fila, de modo que las tres pantallas que imprimen
  // nombres de personas los perdian cuando imprimia el auxiliar y los mostraban cuando imprimia el
  // administrador. Devuelven la respuesta ya calculada y acotan lo que entregan con el predicado de
  // la politica documento_lectura, copiado una sola vez en interno.documento_para_impresion: sin
  // sesion MDSES, documento ajeno MDPER. Su ayudante de `interno` no se abre a nadie.
  // ESTAS TRES LINEAS FALTABAN Y ESO DETUVO LA CORRIDA DE ACTUALIZACION DEL 2026-11-21: el grant
  // estaba escrito en supabase/funciones/9999 y la autorizacion no estaba aqui, de modo que el
  // verificador de catalogo las denuncio como abiertas de mas y bd:aplicar-seguridad no grabo el
  // sello, con lo cual bd:probar-sql se nego a correr. Lo vigila desde hoy el guardian estatico de
  // scripts/_verificar-funciones-migraciones.mjs, que compara los dos sitios sin tocar la base.
  { nombre: 'firmantes_acta_recepcion', anon: false, auth: true }, // firmantes del acta de recepcion impresa (Paso 16)
  { nombre: 'firmantes_acta_entrega', anon: false, auth: true }, // firmante del acta de entrega impresa (Paso 16)
  { nombre: 'firmantes_orden_pedido', anon: false, auth: true }, // firmantes de la orden de pedido impresa (Paso 16)
  // Las nueve del tablero de indicadores (Paso 17A, M11, migracion 0045). Son de SOLO LECTURA y
  // devuelven unicamente agregados -ni un movimiento, ni una fila de kardex-, por la decision T1 de
  // la orden de etapa y el numeral critico 4 del contrato. Son `security definer` porque dos de las
  // alertas no se pueden calcular con la identidad del consultante: la de solicitudes pendientes
  // vive en una tabla cuya politica deja ver a cada usuario solo las suyas, y la aprobacion dual
  // exige que decida OTRO (numeral 7, precedente baldes_bloqueados_por_solicitud). A cambio imponen
  // ellas mismas el alcance por almacen con interno.almacenes_tablero, que se apoya en
  // almacen_asignado: el mismo predicado de las politicas. Sus SEIS ayudantes de `interno`
  // -parametros_tablero, sumar_meses_a_dia, franja_vencimiento, almacenes_tablero, consumo_tablero y
  // existencia_tablero- NO figuran aqui a proposito: no son puntos de entrada y la interfaz de datos
  // no publica ese esquema. Si alguno apareciera abierto, este verificador debe fallar.
  { nombre: 'tablero_encabezado', anon: false, auth: true }, // ultima exportacion y su alerta (Paso 17A, M11)
  { nombre: 'tablero_historico', anon: false, auth: true }, // advertencia de historico insuficiente, R19 (Paso 17A)
  { nombre: 'tablero_alertas', anon: false, auth: true }, // alertas accionables ordenadas por criticidad (Paso 17A)
  { nombre: 'tablero_existencias', anon: false, auth: true }, // existencias y composicion (Paso 17A)
  { nombre: 'tablero_inmovilizado', anon: false, auth: true }, // inventario inmovilizado (Paso 17A)
  { nombre: 'tablero_rotacion', anon: false, auth: true }, // rotacion, consumo y cobertura (Paso 17A)
  { nombre: 'tablero_consumo_por_area', anon: false, auth: true }, // consumo por area (Paso 17A)
  { nombre: 'tablero_tendencia_consumo', anon: false, auth: true }, // tendencia mensual del consumo (Paso 17A)
  { nombre: 'tablero_desempeno', anon: false, auth: true }, // desempeno del proceso (Paso 17A)
  // Exportacion total (Paso 17B, M11). interno.cargar_exportacion e interno.tablas_exportacion NO
  // figuran aqui a proposito: la carga inversa solo la invoca el script de terminal como dueno.
  { nombre: 'exportar_datos', anon: false, auth: true }, // copia institucional completa (Paso 17B)
  { nombre: 'historial_exportaciones', anon: false, auth: true }, // historial de exportaciones (Paso 17B)
  { nombre: 'cambio_contrasena_pendiente', anon: false, auth: true }, // marca de cambio de contrasena del propio usuario (orden 18B)
  { nombre: 'confirmar_cambio_contrasena', anon: false, auth: true }, // borra la marca si la contrasena cambio (orden 18B)
  // exigir_toma_operable NO figura aqui a proposito: es la guardia interna del modulo M10 y no exige
  // ningun permiso, porque cada punto de entrada exige el suyo (crear o cerrar) antes de llamarla.
  // Si apareciera abierta, este verificador debe fallar: seria tomar el bloqueo de cualquier toma
  // sin facultad alguna. Lo mismo valen interno.balde_con_historia_viva, interno.marca_kardex_balde
  // e interno.linea_toma_desactualizada, que viven en el esquema interno y no estan expuestas.
  // consecutivo_solicitud_pendiente NO figura aqui a proposito: es el ayudante interno que dice CUAL
  // solicitud bloquea un balde (Paso 14) y, como lote_bloqueado_por_solicitud, es una lectura
  // SECURITY DEFINER que salta el filtro por almacen. La interfaz obtiene ese dato por
  // vw_solicitud_aprobacion y por vw_cuarentena, que son security_invoker y SI respetan el filtro.
  // ejecutar_liberacion_cuarentena NO figura aqui a proposito: es el nucleo interno de la liberacion
  // y escribe los movimientos SIN exigir permiso, porque de eso responden sus puntos de entrada. Si
  // algun dia apareciera abierta, este verificador debe fallar: seria una liberacion de cuarentena
  // invocable sin la aprobacion de nadie.
  // tipo_de_almacen_activo tampoco figura: es un ayudante interno de validacion (Paso 13).
  // zona_horaria_institucional NO figura aqui a proposito: lee la tabla parametro y queda cerrada a
  // la API. Si algun dia apareciera abierta, este verificador debe fallar.
];

function clausulaValues() {
  return FUNCIONES_ABIERTAS_AUTORIZADAS.map(
    (f) => `('${f.nombre}', ${f.anon}, ${f.auth})`,
  ).join(',\n    ');
}

// Devuelve las funciones del esquema public que estan abiertas a un rol de la API mas alla de lo
// autorizado. Una lista vacia significa que la invariante se cumple.
export async function funcionesAbiertasDeMas(cliente) {
  const sql = `
    with autorizadas(nombre, anon_ok, auth_ok) as (
      values
        ${clausulaValues()}
    ),
    estado as (
      select p.proname as nombre,
             pg_get_function_identity_arguments(p.oid) as args,
             has_function_privilege('anon', p.oid, 'EXECUTE') as anon_real,
             has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_real
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
    )
    select e.nombre, e.args, e.anon_real, e.auth_real,
           coalesce(a.anon_ok, false) as anon_autorizado,
           coalesce(a.auth_ok, false) as auth_autorizado
    from estado e
    left join autorizadas a on a.nombre = e.nombre
    where (e.anon_real and not coalesce(a.anon_ok, false))
       or (e.auth_real and not coalesce(a.auth_ok, false))
    order by e.nombre;`;
  const r = await cliente.query(sql);
  return r.rows;
}

// Describe cada violacion en una linea legible para los mensajes de error de los runners.
export function describirViolaciones(filas) {
  return filas
    .map((f) => {
      const abiertaA = [f.anon_real ? 'anon' : null, f.auth_real ? 'authenticated' : null]
        .filter(Boolean)
        .join(' y ');
      return `  - ${f.nombre}(${f.args}) esta abierta a ${abiertaA} sin estar autorizada para ese alcance`;
    })
    .join('\n');
}
