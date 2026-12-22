-- Politicas, archivo 0003. Politicas de seguridad a nivel de fila, tabla por tabla.
--
-- Este archivo materializa la Pieza 1 de docs/05_seguridad_y_reglas_en_la_base.md. El archivo
-- 0002 ya activo la RLS y repartio los privilegios; aqui se decide, para cada privilegio
-- concedido, QUE filas puede tocar el rol authenticated y bajo que condicion.
--
-- Dos ideas que gobiernan todo el archivo:
--
--   1. Una tabla con RLS activada y sin politica para una operacion queda cerrada para esa
--      operacion. No hace falta escribir una politica que diga "prohibido": la ausencia de
--      politica YA prohibe. Por eso movimiento_kardex, documento, documento_linea,
--      solicitud_aprobacion y bitacora solo llevan politica de lectura: su escritura queda
--      denegada para todos los roles de la API sin escribir una sola linea mas. Solo las
--      funciones del Paso 4, que son propiedad de postgres y eluden la RLS, pueden escribirlas.
--
--   2. El rol del usuario NUNCA se toma de un valor que envie el cliente. Se consulta dentro
--      de la politica por medio de las funciones de apoyo del archivo 0001, que leen el perfil
--      a partir de auth.uid(), es decir del usuario de la sesion y no de un parametro.
--
-- La ELIMINACION no recibe politica en NINGUNA tabla. Ninguna fila se borra jamas (regla R5).
--
-- Cada politica se reescribe de forma idempotente: primero se elimina si ya existe y luego se
-- crea. Asi el archivo puede volver a aplicarse sin error sobre una base ya configurada.
--
-- Todas las politicas se limitan al rol authenticated. El rol anon no tiene ningun privilegio
-- sobre estas tablas (archivo 0002), de modo que nunca llega a evaluarse una politica para el.

-- =======================================================================================
-- SEGURIDAD: usuario, permiso
-- =======================================================================================
-- Lectura: cada quien ve su propio perfil; el superadministrador ve todos. Escritura: solo el
-- superadministrador. Nadie mas puede crear ni modificar usuarios ni alterar la matriz de
-- permisos. No hay politica de eliminacion.

drop policy if exists usuario_lectura on usuario;
create policy usuario_lectura on usuario
  for select to authenticated
  using (id = auth.uid() or public.es_superadministrador());

drop policy if exists usuario_insercion on usuario;
create policy usuario_insercion on usuario
  for insert to authenticated
  with check (public.es_superadministrador());

drop policy if exists usuario_actualizacion on usuario;
create policy usuario_actualizacion on usuario
  for update to authenticated
  using (public.es_superadministrador())
  with check (public.es_superadministrador());

-- permiso: el usuario ve las filas de su propio rol; el superadministrador ve todas.
drop policy if exists permiso_lectura on permiso;
create policy permiso_lectura on permiso
  for select to authenticated
  using (rol = public.perfil_rol() or public.es_superadministrador());

drop policy if exists permiso_insercion on permiso;
create policy permiso_insercion on permiso
  for insert to authenticated
  with check (public.es_superadministrador());

drop policy if exists permiso_actualizacion on permiso;
create policy permiso_actualizacion on permiso
  for update to authenticated
  using (public.es_superadministrador())
  with check (public.es_superadministrador());

-- usuario_almacen: la asignacion de almacenes a cada usuario es administracion de accesos, de
-- la misma familia que usuario y permiso. Cada quien ve sus propias asignaciones; el
-- superadministrador las ve todas y es el unico que las crea o modifica.
drop policy if exists usuario_almacen_lectura on usuario_almacen;
create policy usuario_almacen_lectura on usuario_almacen
  for select to authenticated
  using (usuario_id = auth.uid() or public.es_superadministrador());

drop policy if exists usuario_almacen_insercion on usuario_almacen;
create policy usuario_almacen_insercion on usuario_almacen
  for insert to authenticated
  with check (public.es_superadministrador());

drop policy if exists usuario_almacen_actualizacion on usuario_almacen;
create policy usuario_almacen_actualizacion on usuario_almacen
  for update to authenticated
  using (public.es_superadministrador())
  with check (public.es_superadministrador());

-- =======================================================================================
-- BITACORA
-- =======================================================================================
-- Registro permanente de acciones. Solo el superadministrador lo lee. La insercion es
-- exclusiva de las funciones (no hay politica de insercion). Sin actualizacion ni eliminacion.
drop policy if exists bitacora_lectura on bitacora;
create policy bitacora_lectura on bitacora
  for select to authenticated
  using (public.es_superadministrador());

-- =======================================================================================
-- CONFIGURACION: configuracion_institucion, logotipo_version, parametro
-- =======================================================================================
-- Lectura: cualquier usuario activo, porque la interfaz necesita la razon social, la sigla,
-- los umbrales de semaforo y los plazos para funcionar. Escritura: solo el superadministrador.

drop policy if exists configuracion_lectura on configuracion_institucion;
create policy configuracion_lectura on configuracion_institucion
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists configuracion_insercion on configuracion_institucion;
create policy configuracion_insercion on configuracion_institucion
  for insert to authenticated
  with check (public.es_superadministrador());

drop policy if exists configuracion_actualizacion on configuracion_institucion;
create policy configuracion_actualizacion on configuracion_institucion
  for update to authenticated
  using (public.es_superadministrador())
  with check (public.es_superadministrador());

drop policy if exists logotipo_lectura on logotipo_version;
create policy logotipo_lectura on logotipo_version
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists logotipo_insercion on logotipo_version;
create policy logotipo_insercion on logotipo_version
  for insert to authenticated
  with check (public.es_superadministrador());

drop policy if exists parametro_lectura on parametro;
create policy parametro_lectura on parametro
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists parametro_insercion on parametro;
create policy parametro_insercion on parametro
  for insert to authenticated
  with check (public.es_superadministrador());

drop policy if exists parametro_actualizacion on parametro;
create policy parametro_actualizacion on parametro
  for update to authenticated
  using (public.es_superadministrador())
  with check (public.es_superadministrador());

-- =======================================================================================
-- MAESTROS: unidad_medida, proveedor, area_servicio, almacen, producto,
--           registro_sanitario, area_plantilla_item
-- =======================================================================================
-- Lectura: cualquier usuario activo. Los maestros son el catalogo comun del que dependen todas
-- las pantallas. Escritura: solo el rol con el permiso maestros/editar (lider de almacen y
-- superadministrador por la semilla de permisos). No hay eliminacion.
--
-- El patron se repite identico para las siete tablas; se escribe tabla por tabla para que la
-- intencion quede explicita y para poder ajustar una sin tocar las demas.

-- unidad_medida
drop policy if exists unidad_medida_lectura on unidad_medida;
create policy unidad_medida_lectura on unidad_medida
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists unidad_medida_insercion on unidad_medida;
create policy unidad_medida_insercion on unidad_medida
  for insert to authenticated
  with check (public.tiene_permiso('maestros', 'editar'));

drop policy if exists unidad_medida_actualizacion on unidad_medida;
create policy unidad_medida_actualizacion on unidad_medida
  for update to authenticated
  using (public.tiene_permiso('maestros', 'editar'))
  with check (public.tiene_permiso('maestros', 'editar'));

-- proveedor
drop policy if exists proveedor_lectura on proveedor;
create policy proveedor_lectura on proveedor
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists proveedor_insercion on proveedor;
create policy proveedor_insercion on proveedor
  for insert to authenticated
  with check (public.tiene_permiso('maestros', 'editar'));

drop policy if exists proveedor_actualizacion on proveedor;
create policy proveedor_actualizacion on proveedor
  for update to authenticated
  using (public.tiene_permiso('maestros', 'editar'))
  with check (public.tiene_permiso('maestros', 'editar'));

-- area_servicio
drop policy if exists area_servicio_lectura on area_servicio;
create policy area_servicio_lectura on area_servicio
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists area_servicio_insercion on area_servicio;
create policy area_servicio_insercion on area_servicio
  for insert to authenticated
  with check (public.tiene_permiso('maestros', 'editar'));

drop policy if exists area_servicio_actualizacion on area_servicio;
create policy area_servicio_actualizacion on area_servicio
  for update to authenticated
  using (public.tiene_permiso('maestros', 'editar'))
  with check (public.tiene_permiso('maestros', 'editar'));

-- almacen
drop policy if exists almacen_lectura on almacen;
create policy almacen_lectura on almacen
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists almacen_insercion on almacen;
create policy almacen_insercion on almacen
  for insert to authenticated
  with check (public.tiene_permiso('maestros', 'editar'));

drop policy if exists almacen_actualizacion on almacen;
create policy almacen_actualizacion on almacen
  for update to authenticated
  using (public.tiene_permiso('maestros', 'editar'))
  with check (public.tiene_permiso('maestros', 'editar'));

-- producto
drop policy if exists producto_lectura on producto;
create policy producto_lectura on producto
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists producto_insercion on producto;
create policy producto_insercion on producto
  for insert to authenticated
  with check (public.tiene_permiso('maestros', 'editar'));

drop policy if exists producto_actualizacion on producto;
create policy producto_actualizacion on producto
  for update to authenticated
  using (public.tiene_permiso('maestros', 'editar'))
  with check (public.tiene_permiso('maestros', 'editar'));

-- registro_sanitario
drop policy if exists registro_sanitario_lectura on registro_sanitario;
create policy registro_sanitario_lectura on registro_sanitario
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists registro_sanitario_insercion on registro_sanitario;
create policy registro_sanitario_insercion on registro_sanitario
  for insert to authenticated
  with check (public.tiene_permiso('maestros', 'editar'));

drop policy if exists registro_sanitario_actualizacion on registro_sanitario;
create policy registro_sanitario_actualizacion on registro_sanitario
  for update to authenticated
  using (public.tiene_permiso('maestros', 'editar'))
  with check (public.tiene_permiso('maestros', 'editar'));

-- area_plantilla_item
drop policy if exists area_plantilla_item_lectura on area_plantilla_item;
create policy area_plantilla_item_lectura on area_plantilla_item
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists area_plantilla_item_insercion on area_plantilla_item;
create policy area_plantilla_item_insercion on area_plantilla_item
  for insert to authenticated
  with check (public.tiene_permiso('maestros', 'editar'));

drop policy if exists area_plantilla_item_actualizacion on area_plantilla_item;
create policy area_plantilla_item_actualizacion on area_plantilla_item
  for update to authenticated
  using (public.tiene_permiso('maestros', 'editar'))
  with check (public.tiene_permiso('maestros', 'editar'));

-- =======================================================================================
-- MOVIMIENTO_KARDEX  (numeral critico 4)
-- =======================================================================================
-- Solo lectura, y filtrada por los almacenes asignados al usuario: cada quien ve el saldo y
-- los movimientos de sus almacenes y de ningun otro. almacen_codigo nunca es nulo en esta
-- tabla, de modo que almacen_asignado se evalua siempre sobre un codigo real. No hay politica
-- de insercion, actualizacion ni eliminacion: la escritura queda cerrada para todos los roles,
-- sin excepcion, y solo las funciones del Paso 4 escriben aqui. Esta es la barrera central del
-- sistema: el libro de entradas y salidas es inmutable para la API (reglas R5 y R7).
drop policy if exists movimiento_kardex_lectura on movimiento_kardex;
create policy movimiento_kardex_lectura on movimiento_kardex
  for select to authenticated
  using (public.almacen_asignado(almacen_codigo));

-- =======================================================================================
-- DOCUMENTO y DOCUMENTO_LINEA
-- =======================================================================================
-- Lectura segun almacenes del usuario. Un documento puede tener almacen de origen, de destino,
-- ambos o ninguno. Es visible si el usuario tiene asignado el almacen de origen o el de
-- destino, o si es superadministrador. Un documento sin ningun almacen (por ejemplo una orden
-- de pedido) es visible para cualquier usuario activo, porque no pertenece a un almacen
-- concreto. El guardado contra nulos es deliberado: almacen_asignado(nulo) devuelve verdadero
-- para un usuario activo, asi que no se invoca sobre una columna de almacen que este en nulo;
-- de lo contrario una recepcion, que no tiene almacen de origen, se filtraria a todos. Sin
-- politicas de escritura: documento y su detalle solo los escriben las funciones.
drop policy if exists documento_lectura on documento;
create policy documento_lectura on documento
  for select to authenticated
  using (
    public.es_superadministrador()
    or (almacen_origen is null and almacen_destino is null and public.perfil_activo())
    or (almacen_origen is not null and public.almacen_asignado(almacen_origen))
    or (almacen_destino is not null and public.almacen_asignado(almacen_destino))
  );

-- documento_linea hereda la visibilidad de su documento: una linea se ve si y solo si su
-- documento se ve. La subconsulta se evalua bajo la RLS de documento, de modo que solo
-- encuentra la cabecera si esta es visible para el usuario; no se repite aqui la logica de
-- almacenes, se delega en la politica de documento.
drop policy if exists documento_linea_lectura on documento_linea;
create policy documento_linea_lectura on documento_linea
  for select to authenticated
  using (
    exists (
      select 1 from documento d
      where d.consecutivo = documento_linea.documento_consecutivo
    )
  );

-- =======================================================================================
-- SOLICITUD_APROBACION  (aprobacion dual, regla R13)
-- =======================================================================================
-- Lectura: el solicitante ve las suyas; quien puede decidir (responsable tecnico y
-- superadministrador, por el permiso solicitudes/decidir) ve todas, porque necesita leer el
-- motivo para aprobar o rechazar. Sin politicas de escritura: la solicitud la crea la funcion
-- solicitar_baja_o_ajuste y la decide la funcion decidir_solicitud; la actualizacion directa
-- queda prohibida.
drop policy if exists solicitud_aprobacion_lectura on solicitud_aprobacion;
create policy solicitud_aprobacion_lectura on solicitud_aprobacion
  for select to authenticated
  using (
    solicitante_id = auth.uid()
    or public.tiene_permiso('solicitudes', 'decidir')
  );

-- =======================================================================================
-- SOLICITUD y SOLICITUD_LINEA  (solicitudes de area, regla R15)
-- =======================================================================================
-- Solo lectura para cualquier usuario activo. La escritura corresponde al modulo de salidas a
-- traves de funcion; no se habilita escritura directa. Estas entidades existen desde ya para
-- no rehacer el modelo cuando se habiliten las solicitudes en linea de las areas (modulo
-- diferido), pero en el MVP no reciben escritura directa de la API.
drop policy if exists solicitud_lectura on solicitud;
create policy solicitud_lectura on solicitud
  for select to authenticated
  using (public.perfil_activo());

drop policy if exists solicitud_linea_lectura on solicitud_linea;
create policy solicitud_linea_lectura on solicitud_linea
  for select to authenticated
  using (public.perfil_activo());

-- =======================================================================================
-- TOMA_INVENTARIO y TOMA_INVENTARIO_LINEA  (toma de inventario fisico)
-- =======================================================================================
-- SOLO LECTURA, Y FILTRADA POR ALMACEN. Desde el Paso 15 (modulo M10) estas dos tablas se
-- comportan como las de movimiento: ninguna escritura directa para ningun rol de la API, y toda
-- operacion -iniciar, agregar una linea, registrar el conteo, cancelar y grabar- pasa por una
-- funcion de la base que valida las reglas (numeral critico 4).
--
-- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10). Antes habia tres politicas de escritura: una de
-- insercion en la cabecera y dos (insercion y actualizacion) en las lineas, porque la apertura y la
-- captura no tocan el kardex. Se retiran. El motivo no es simetria: una escritura directa podia
-- escribir un conteo SIN la marca de agua del kardex -y entonces el rechazo por movimiento durante
-- la toma (MDTOM) se queda sin con que compararse-, inventar la fotografia de saldo teorico contra la
-- que se firma la hoja de conteo, o agregar una linea de un lote que nunca existio, que naceria sin
-- fecha de vencimiento y fuera del bloqueo de la regla innegociable 3. El privilegio tampoco esta
-- concedido en el archivo 0002, de modo que la barrera es doble: sin privilegio no se llega a evaluar
-- ninguna politica, y sin politica no habria filas que tocar.
--
-- La AUSENCIA de politica ya prohibe: no hace falta escribir una que diga «prohibido». Es la misma
-- forma en que quedan cerradas movimiento_kardex, documento, documento_linea y solicitud_aprobacion.
-- La prueba M10-16 del banco lo demuestra para las cuatro operaciones y para cada rol.
drop policy if exists toma_inventario_lectura on toma_inventario;
create policy toma_inventario_lectura on toma_inventario
  for select to authenticated
  using (public.almacen_asignado(almacen_codigo));

-- Las politicas de escritura que existian hasta el Paso 14 se eliminan de forma explicita, y no
-- basta con dejar de crearlas: este archivo se REAPLICA sobre bases que ya las tienen, y una
-- politica que nadie elimina sobrevive para siempre. Sin estos tres drop, la base de un cliente que
-- ya opera conservaria la escritura directa aunque el repositorio se viera correcto.
drop policy if exists toma_inventario_insercion on toma_inventario;
drop policy if exists toma_inventario_linea_insercion on toma_inventario_linea;
drop policy if exists toma_inventario_linea_actualizacion on toma_inventario_linea;

-- Una linea se ve si y solo si su toma se ve. La subconsulta se evalua bajo la RLS de
-- toma_inventario, de modo que solo encuentra la cabecera si esta es visible para el usuario; no se
-- repite aqui el filtro por almacen, se delega en la politica de la cabecera. Es el mismo patron de
-- documento_linea.
drop policy if exists toma_inventario_linea_lectura on toma_inventario_linea;
create policy toma_inventario_linea_lectura on toma_inventario_linea
  for select to authenticated
  using (
    exists (
      select 1 from toma_inventario t
      where t.id = toma_inventario_linea.toma_id
    )
  );

-- =======================================================================================
-- EXPORTACION
-- =======================================================================================
-- Registro de cada descarga de datos. Lo inserta quien tiene el permiso exportacion/ejecutar,
-- y solo puede registrarse a si mismo como autor de la descarga. Lectura: el superadministrador
-- ve todas; cada quien ve las suyas. Sin actualizacion ni eliminacion: es un rastro de
-- auditoria que no se modifica.
drop policy if exists exportacion_lectura on exportacion;
create policy exportacion_lectura on exportacion
  for select to authenticated
  using (public.es_superadministrador() or usuario_id = auth.uid());

-- NOTA DE IMPLEMENTACION. 2026-11-26. Paso 17B. SE RETIRA LA INSERCION DIRECTA. Desde este paso la
-- fila de historial la escribe UNICAMENTE public.exportar_datos, en la misma transaccion que arma el
-- archivo. Con la insercion directa abierta, quien tuviera el permiso podia registrar una
-- «exportacion» sin descargar nada y apagar la alerta de respaldo del tablero, que es justo lo que
-- ese registro existe para vigilar. Se conserva el drop para que una base que ya tenia la politica
-- la pierda al reaplicar esta capa; la tabla queda sin politica de insercion, cerrada a la API.
-- Lo demuestra la prueba M11-34 del banco.
drop policy if exists exportacion_insercion on exportacion;
