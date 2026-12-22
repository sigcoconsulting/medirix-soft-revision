-- Migracion 0009. Toma de inventario fisico y registro de exportaciones.
--
-- toma_inventario y su detalle sostienen el conteo fisico (regla R18 y modulo de toma). Al
-- cerrarse, la funcion grabar_toma_inventario del Paso 4 generara los movimientos de ajuste
-- que igualan la existencia; esos movimientos nacen de un documento de tipo toma_inventario.
-- exportacion deja constancia de cada descarga total de datos.

-- ---------------------------------------------------------------------------------------
-- toma_inventario
-- ---------------------------------------------------------------------------------------
create table toma_inventario (
  consecutivo text primary key,
  almacen_codigo text not null references almacen (codigo),
  fecha_inicio timestamptz not null default now(),
  fecha_cierre timestamptz,
  responsable_id uuid references usuario (id),
  estado estado_toma not null default 'en_conteo',
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);

-- ---------------------------------------------------------------------------------------
-- toma_inventario_linea
-- ---------------------------------------------------------------------------------------
-- saldo_teorico se congela al iniciar la toma; conteo_fisico lo ingresa el operario; la
-- diferencia es el ajuste que igualara la existencia al cerrar. Cantidades en unidad base.
create table toma_inventario_linea (
  id bigserial primary key,
  toma_consecutivo text not null references toma_inventario (consecutivo),
  producto_codigo text not null references producto (codigo_interno),
  lote text,
  saldo_teorico numeric not null default 0,
  conteo_fisico numeric,
  diferencia numeric,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);

create index ix_toma_linea_toma on toma_inventario_linea (toma_consecutivo);

-- ---------------------------------------------------------------------------------------
-- exportacion
-- ---------------------------------------------------------------------------------------
-- conteo_por_tabla guarda, por cada tabla, cuantos registros se exportaron, en formato jsonb.
create table exportacion (
  id bigserial primary key,
  fecha_hora timestamptz not null default now(),
  usuario_id uuid references usuario (id),
  tamano_archivo bigint,
  conteo_por_tabla jsonb,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);
