-- Migracion 0049. Indices de las llaves foraneas sin indice (orden 18B, parte 3).
--
-- QUE RESUELVE. Los asesores de rendimiento de Supabase reportaron en la orden 18A sesenta y dos
-- llaves foraneas sin indice. La lista de esta migracion se tomo del catalogo de la base de
-- desarrollo el 2026-11-28, con la migracion 0047 aplicada, mediante una lectura de diagnostico:
-- toda restriccion de tipo llave foranea de los esquemas public e interno cuya lista de columnas no
-- es el prefijo de ningun indice de su tabla. Son 62 y todas estan en public.
--
-- POR QUE SE CREAN, AUN SIN VOLUMEN QUE LO EXIJA. Un indice sobre la columna que referencia sirve
-- en dos casos: al consultar las filas hijas de un padre (por ejemplo los movimientos de un
-- documento, movimiento_kardex.documento_consecutivo, que el kardex y la anulacion recorren) y al
-- verificar la llave cuando se modifica o se intenta borrar la fila padre, que sin indice obliga a
-- recorrer la tabla hija completa. La mayoria de estas columnas son de auditoria (creado_por) y
-- solo le sirven al segundo caso, que en este sistema casi no ocurre porque ningun registro se
-- borra; su costo es una escritura de indice mas por fila, despreciable con cincuenta movimientos
-- mensuales. Se crean todas por instruccion expresa de la orden 18B. Los indices que la medicion de
-- bd:medir-rendimiento demuestre necesarios por tiempo de respuesta irian en una migracion aparte,
-- con su medicion antes y despues en docs/13.
--
-- Las tres llaves compuestas de producto (unidad de medida mas el tipo esperado) llevan indice
-- compuesto en el mismo orden de la llave, que es el que la verificacion necesita.
--
-- Nombres con el prefijo ix_fk_ para no chocar con los indices que ya existen. Es idempotente
-- (if not exists) y no crea funciones.

-- almacen
create index if not exists ix_fk_almacen_area_id on almacen (area_id);
create index if not exists ix_fk_almacen_creado_por on almacen (creado_por);
create index if not exists ix_fk_almacen_responsable_id on almacen (responsable_id);

-- area_plantilla_item
create index if not exists ix_fk_area_plantilla_item_creado_por on area_plantilla_item (creado_por);
create index if not exists ix_fk_area_plantilla_item_producto_codigo on area_plantilla_item (producto_codigo);

-- area_servicio
create index if not exists ix_fk_area_servicio_creado_por on area_servicio (creado_por);
create index if not exists ix_fk_area_servicio_responsable_id on area_servicio (responsable_id);

-- bitacora
create index if not exists ix_fk_bitacora_creado_por on bitacora (creado_por);
create index if not exists ix_fk_bitacora_usuario_id on bitacora (usuario_id);

-- configuracion_institucion
create index if not exists ix_fk_configuracion_institucion_creado_por on configuracion_institucion (creado_por);
create index if not exists ix_fk_configuracion_institucion_firmante_lider_biomedico_id on configuracion_institucion (firmante_lider_biomedico_id);
create index if not exists ix_fk_configuracion_institucion_firmante_responsable_tecnico_id on configuracion_institucion (firmante_responsable_tecnico_id);
create index if not exists ix_fk_configuracion_institucion_logotipo_version_id on configuracion_institucion (logotipo_version_id);

-- documento
create index if not exists ix_fk_documento_almacen_destino on documento (almacen_destino);
create index if not exists ix_fk_documento_almacen_origen on documento (almacen_origen);
create index if not exists ix_fk_documento_area_id on documento (area_id);
create index if not exists ix_fk_documento_cerrada_por on documento (cerrada_por);
create index if not exists ix_fk_documento_creado_por on documento (creado_por);
create index if not exists ix_fk_documento_orden_pedido_ref on documento (orden_pedido_ref);
create index if not exists ix_fk_documento_proveedor_id on documento (proveedor_id);
create index if not exists ix_fk_documento_usuario_id on documento (usuario_id);

-- documento_linea
create index if not exists ix_fk_documento_linea_almacen_destino on documento_linea (almacen_destino);
create index if not exists ix_fk_documento_linea_creado_por on documento_linea (creado_por);
create index if not exists ix_fk_documento_linea_registro_sanitario_id on documento_linea (registro_sanitario_id);

-- exportacion
create index if not exists ix_fk_exportacion_creado_por on exportacion (creado_por);
create index if not exists ix_fk_exportacion_usuario_id on exportacion (usuario_id);

-- logotipo_version
create index if not exists ix_fk_logotipo_version_cargado_por on logotipo_version (cargado_por);
create index if not exists ix_fk_logotipo_version_creado_por on logotipo_version (creado_por);

-- movimiento_kardex
create index if not exists ix_fk_movimiento_kardex_almacen_codigo on movimiento_kardex (almacen_codigo);
create index if not exists ix_fk_movimiento_kardex_creado_por on movimiento_kardex (creado_por);
create index if not exists ix_fk_movimiento_kardex_documento_consecutivo on movimiento_kardex (documento_consecutivo);
create index if not exists ix_fk_movimiento_kardex_registro_sanitario_id on movimiento_kardex (registro_sanitario_id);
create index if not exists ix_fk_movimiento_kardex_usuario_id on movimiento_kardex (usuario_id);

-- parametro
create index if not exists ix_fk_parametro_creado_por on parametro (creado_por);

-- permiso
create index if not exists ix_fk_permiso_creado_por on permiso (creado_por);

-- producto
create index if not exists ix_fk_producto_creado_por on producto (creado_por);
create index if not exists ix_fk_producto_presentacion_comercial on producto (presentacion_comercial_id, tipo_unidad_comercial_esperado);
create index if not exists ix_fk_producto_unidad_base on producto (unidad_base_id, tipo_unidad_base_esperado);
create index if not exists ix_fk_producto_unidad_normativa on producto (unidad_medida_normativa_id, tipo_unidad_normativa_esperado);

-- proveedor
create index if not exists ix_fk_proveedor_creado_por on proveedor (creado_por);

-- registro_sanitario
create index if not exists ix_fk_registro_sanitario_creado_por on registro_sanitario (creado_por);

-- solicitud
create index if not exists ix_fk_solicitud_acta_entrega_ref on solicitud (acta_entrega_ref);
create index if not exists ix_fk_solicitud_area_id on solicitud (area_id);
create index if not exists ix_fk_solicitud_creado_por on solicitud (creado_por);

-- solicitud_aprobacion
create index if not exists ix_fk_solicitud_aprobacion_almacen_codigo on solicitud_aprobacion (almacen_codigo);
create index if not exists ix_fk_solicitud_aprobacion_creado_por on solicitud_aprobacion (creado_por);
create index if not exists ix_fk_solicitud_aprobacion_decisor_id on solicitud_aprobacion (decisor_id);
create index if not exists ix_fk_solicitud_aprobacion_documento_generado on solicitud_aprobacion (documento_generado);
create index if not exists ix_fk_solicitud_aprobacion_solicitante_id on solicitud_aprobacion (solicitante_id);

-- solicitud_linea
create index if not exists ix_fk_solicitud_linea_creado_por on solicitud_linea (creado_por);
create index if not exists ix_fk_solicitud_linea_producto_codigo on solicitud_linea (producto_codigo);

-- toma_inventario
create index if not exists ix_fk_toma_inventario_cancelada_por on toma_inventario (cancelada_por);
create index if not exists ix_fk_toma_inventario_creado_por on toma_inventario (creado_por);
create index if not exists ix_fk_toma_inventario_grabada_por on toma_inventario (grabada_por);
create index if not exists ix_fk_toma_inventario_responsable_id on toma_inventario (responsable_id);

-- toma_inventario_linea
create index if not exists ix_fk_toma_inventario_linea_contado_por on toma_inventario_linea (contado_por);
create index if not exists ix_fk_toma_inventario_linea_creado_por on toma_inventario_linea (creado_por);
create index if not exists ix_fk_toma_inventario_linea_producto_codigo on toma_inventario_linea (producto_codigo);

-- unidad_medida
create index if not exists ix_fk_unidad_medida_creado_por on unidad_medida (creado_por);

-- usuario
create index if not exists ix_fk_usuario_creado_por on usuario (creado_por);

-- usuario_almacen
create index if not exists ix_fk_usuario_almacen_almacen_codigo on usuario_almacen (almacen_codigo);
create index if not exists ix_fk_usuario_almacen_creado_por on usuario_almacen (creado_por);
