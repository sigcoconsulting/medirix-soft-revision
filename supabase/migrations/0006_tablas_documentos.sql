-- Migracion 0006. Documentos y movimientos: documento, documento_linea, movimiento_kardex.
--
-- documento es la cabecera de todo hecho del inventario. documento_linea es su detalle, una
-- fila por lote. movimiento_kardex es el nucleo del sistema: el libro de entradas y salidas
-- que nunca se edita ni se borra. El saldo no se almacena; se calcula sobre esta tabla en la
-- vista de la migracion 0007.
--
-- fecha_documento es la unica marca temporal que el cliente puede escribir, porque representa
-- la fecha del hecho y puede ser anterior a hoy. Todas las demas marcas temporales
-- (fecha_registro, fecha_hora) las fija el servidor con now() y no son editables.
--
-- EL VALOR POR OMISION DE fecha_documento YA NO ES current_date. La migracion 0029 lo cambia a
-- hoy_institucional(), que resuelve el dia con la zona horaria declarada en configuracion y no con
-- la de la sesion del servidor (asunto P27 de docs/13). Aqui se conserva current_date porque una
-- migracion aplicada no se reescribe, y porque los ayudantes de zona horaria no existen todavia en
-- este punto de la cadena; la correccion llega en la 0029 con un alter column.

-- ---------------------------------------------------------------------------------------
-- documento
-- ---------------------------------------------------------------------------------------
-- orden_pedido_ref es una autorreferencia: un acta de recepcion puede apuntar a la orden de
-- pedido que la origino. La obligatoriedad de numero_factura en recepcion y de justificacion
-- en anulacion se imponen con restricciones de verificacion.
create table documento (
  consecutivo text primary key,
  tipo tipo_documento not null,
  fecha_documento date not null default current_date,
  fecha_registro timestamptz not null default now(),
  proveedor_id uuid references proveedor (id),
  area_id uuid references area_servicio (id),
  almacen_origen text references almacen (codigo),
  almacen_destino text references almacen (codigo),
  numero_factura text,
  numero_remision text,
  orden_pedido_ref text references documento (consecutivo),
  estado estado_documento not null default 'borrador',
  justificacion text,
  usuario_id uuid references usuario (id),
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  -- Si el tipo es recepcion, el numero de factura no puede ser nulo (regla R2).
  constraint chk_documento_recepcion_factura
    check (tipo <> 'recepcion' or numero_factura is not null),
  -- Si el tipo es anulacion, la justificacion es obligatoria (regla R16).
  constraint chk_documento_anulacion_justificacion
    check (tipo <> 'anulacion' or justificacion is not null)
);

create index ix_documento_tipo on documento (tipo);
create index ix_documento_fecha_registro on documento (fecha_registro);

-- ---------------------------------------------------------------------------------------
-- documento_linea
-- ---------------------------------------------------------------------------------------
-- El detalle es por lote, no por producto. Las cantidades se guardan en unidad base.
-- cumple_administrativa y cumple_tecnica solo aplican a recepcion; almacen_destino de la
-- linea sera general o cuarentena segun cumple_tecnica (regla R11), decision que toma la
-- funcion de recepcion del Paso 4.
create table documento_linea (
  id bigserial primary key,
  documento_consecutivo text not null references documento (consecutivo),
  numero_linea int not null,
  producto_codigo text not null references producto (codigo_interno),
  lote text,
  fecha_fabricacion date,
  fecha_vencimiento date,
  registro_sanitario_id int references registro_sanitario (id),
  cantidad_solicitada numeric,
  cantidad_recibida numeric,
  cumple_administrativa boolean,
  cumple_tecnica boolean,
  almacen_destino text references almacen (codigo),
  observaciones text,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  unique (documento_consecutivo, numero_linea)
);

create index ix_documento_linea_documento on documento_linea (documento_consecutivo);
create index ix_documento_linea_producto on documento_linea (producto_codigo);

-- ---------------------------------------------------------------------------------------
-- movimiento_kardex
-- ---------------------------------------------------------------------------------------
-- Nucleo del sistema. Ninguna fila se borra ni se edita jamas (regla R5); esa inmutabilidad
-- se garantizara con politicas en el Paso 4. El sentido del movimiento lo da la columna
-- signo; la cantidad es siempre positiva y en unidad base. fecha_vencimiento se copia al
-- momento del movimiento para dejar el dato congelado en el historico.
create table movimiento_kardex (
  id bigserial primary key,
  documento_consecutivo text not null references documento (consecutivo),
  producto_codigo text not null references producto (codigo_interno),
  lote text,
  fecha_vencimiento date,
  registro_sanitario_id int references registro_sanitario (id),
  almacen_codigo text not null references almacen (codigo),
  signo signo_movimiento not null,
  cantidad numeric not null,
  clase clase_movimiento not null,
  fecha_hora timestamptz not null default now(),
  usuario_id uuid references usuario (id),
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  -- La cantidad es siempre positiva. El sentido lo da el signo, no el valor (regla R8/R4).
  constraint chk_movimiento_cantidad_positiva check (cantidad > 0)
);

-- Indice conjunto para calcular saldos por producto, lote y almacen, e indice por fecha_hora
-- para reconstruir el kardex a una fecha dada.
create index ix_movimiento_producto_lote_almacen
  on movimiento_kardex (producto_codigo, lote, almacen_codigo);
create index ix_movimiento_fecha_hora on movimiento_kardex (fecha_hora);
