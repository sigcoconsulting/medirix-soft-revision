-- Migracion 0008. Aprobacion dual y solicitudes de area.
--
-- solicitud_aprobacion sostiene el tramite de dos pasos de bajas y ajustes (regla R13).
-- solicitud y solicitud_linea sostienen las solicitudes de las areas (regla R15). En el MVP
-- la solicitud la registra el lider de almacen dentro de la pantalla de salida, pero la
-- entidad existe desde ya para no rehacer el modelo cuando se habiliten las solicitudes en
-- linea.

-- ---------------------------------------------------------------------------------------
-- solicitud_aprobacion
-- ---------------------------------------------------------------------------------------
-- El bloqueo del lote mientras la solicitud esta pendiente se evalua consultando esta tabla,
-- no almacenando un indicador en otro lugar. cantidad lleva signo en el caso del ajuste.
-- documento_generado apunta al documento de baja o ajuste que se crea al aprobar.
--
-- El motivo tiene una longitud minima parametrizable (parametro longitud_minima_motivo). Una
-- restriccion de verificacion no puede leer la tabla parametro, de modo que aqui se fija el
-- piso del esquema en 120 caracteres, que coincide con el valor por defecto de la semilla. Si
-- el parametro se elevara por encima de 120, la exigencia mayor la impondra la funcion
-- solicitar_baja_o_ajuste del Paso 4; la base nunca aceptara menos de 120.
create table solicitud_aprobacion (
  consecutivo text primary key,
  tipo tipo_solicitud_aprobacion not null,
  producto_codigo text not null references producto (codigo_interno),
  lote text,
  almacen_codigo text not null references almacen (codigo),
  cantidad numeric not null,
  motivo text not null,
  solicitante_id uuid references usuario (id),
  fecha_solicitud timestamptz not null default now(),
  estado estado_solicitud_aprobacion not null default 'pendiente',
  decisor_id uuid references usuario (id),
  fecha_decision timestamptz,
  observacion_decision text,
  motivo_rechazo text,
  documento_generado text references documento (consecutivo),
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  constraint chk_solicitud_motivo_longitud_minima check (char_length(motivo) >= 120)
);

create index ix_solicitud_aprobacion_estado on solicitud_aprobacion (estado);
create index ix_solicitud_aprobacion_lote
  on solicitud_aprobacion (producto_codigo, lote, almacen_codigo);

-- ---------------------------------------------------------------------------------------
-- solicitud  (solicitud de area)
-- ---------------------------------------------------------------------------------------
create table solicitud (
  id bigserial primary key,
  area_id uuid not null references area_servicio (id),
  fecha_solicitud timestamptz not null default now(),
  persona_solicita text,
  estado estado_solicitud_area not null default 'abierta',
  acta_entrega_ref text references documento (consecutivo),
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);

-- ---------------------------------------------------------------------------------------
-- solicitud_linea
-- ---------------------------------------------------------------------------------------
-- Cantidades en unidad base. saldo_pendiente es el remanente por entregar de la linea.
create table solicitud_linea (
  id bigserial primary key,
  solicitud_id bigint not null references solicitud (id),
  producto_codigo text not null references producto (codigo_interno),
  cantidad_solicitada numeric not null,
  cantidad_entregada numeric not null default 0,
  saldo_pendiente numeric,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);

create index ix_solicitud_linea_solicitud on solicitud_linea (solicitud_id);
