-- Migracion 0005. Maestros: unidad_medida, proveedor, area_servicio, almacen,
-- usuario_almacen, producto, registro_sanitario y area_plantilla_item.
--
-- El orden interno respeta las dependencias de clave foranea: primero las tablas sin
-- dependencias, luego las que referencian a las anteriores.

-- ---------------------------------------------------------------------------------------
-- unidad_medida
-- ---------------------------------------------------------------------------------------
-- Tres tipos conviven en una sola tabla. El mismo nombre puede existir en dos tipos
-- distintos (por ejemplo "unidad" como base y como comercial), por eso la unicidad es por
-- par (tipo, nombre) y no por nombre solo.
create table unidad_medida (
  id int generated always as identity primary key,
  tipo tipo_unidad not null,
  nombre text not null,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  unique (tipo, nombre)
);

-- ---------------------------------------------------------------------------------------
-- proveedor
-- ---------------------------------------------------------------------------------------
-- Se excluyen deliberadamente representante legal, contactos, acuerdos comerciales,
-- descuentos, cupos y plazos, para reducir la exposicion frente a la Ley 1581 de 2012.
-- es_interno identifica al proveedor que representa a la propia IPS para el inventario
-- inicial; una restriccion unica parcial garantiza que exista a lo sumo uno.
create table proveedor (
  id uuid primary key default gen_random_uuid(),
  razon_social text not null,
  tipo_identificacion text not null,
  numero_identificacion text not null,
  digito_verificacion text,
  direccion text,
  ciudad text,
  telefono text,
  correo text,
  tipos_producto text,
  codigo_ciiu text,
  observaciones text,
  estado_vigencia estado_vigencia_proveedor not null default 'en_evaluacion',
  es_interno boolean not null default false,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);

-- Solo puede existir un proveedor con es_interno en verdadero. El indice unico parcial no
-- restringe a los proveedores externos, que pueden ser muchos con es_interno en falso.
create unique index ux_proveedor_interno_unico
  on proveedor (es_interno)
  where es_interno;

-- ---------------------------------------------------------------------------------------
-- area_servicio
-- ---------------------------------------------------------------------------------------
-- responsable_id es nullable: un area puede registrarse antes de designar a su responsable
-- autorizado. opera_como_almacen queda reservado para el modulo diferido de solicitudes en
-- linea de las areas; no se usa en el MVP.
create table area_servicio (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  tipo_servicio text,
  responsable_id uuid references usuario (id),
  ubicacion text,
  estado estado_activo not null default 'activo',
  opera_como_almacen boolean not null default false,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);

comment on column area_servicio.opera_como_almacen is
  'Reservado para el modulo diferido de solicitudes en linea de las areas. No se usa en el MVP.';

-- ---------------------------------------------------------------------------------------
-- almacen
-- ---------------------------------------------------------------------------------------
-- codigo es la clave: patron de dos digitos, impuesto por restriccion de verificacion.
-- responsable_id es nullable por la misma razon que en area_servicio. area_id solo aplica a
-- los subalmacenes de area. El tipo refrigerado no existe: el enum tipo_almacen no lo
-- contempla, de modo que la base rechaza cualquier intento de usarlo.
create table almacen (
  codigo text primary key,
  nombre text not null,
  tipo tipo_almacen not null,
  responsable_id uuid references usuario (id),
  area_id uuid references area_servicio (id),
  estado estado_activo not null default 'activo',
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  constraint chk_almacen_codigo_dos_digitos check (codigo ~ '^[0-9]{2}$')
);

-- ---------------------------------------------------------------------------------------
-- usuario_almacen
-- ---------------------------------------------------------------------------------------
-- Asignacion de almacenes a cada usuario. Clave compuesta. La politica de lectura del
-- kardex del Paso 4 se apoyara en esta tabla para limitar lo que cada usuario ve.
create table usuario_almacen (
  usuario_id uuid not null references usuario (id),
  almacen_codigo text not null references almacen (codigo),
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  primary key (usuario_id, almacen_codigo)
);

-- ---------------------------------------------------------------------------------------
-- producto
-- ---------------------------------------------------------------------------------------
-- codigo_interno es la clave, patron PR-000000. Los campos condicionados por categoria son
-- nullable en la estructura; la obligatoriedad y la prohibicion por categoria las imponen
-- las restricciones de verificacion de mas abajo, que materializan la matriz de
-- docs/04_matriz_aplicabilidad.md.
--
-- Tres unidades distintas:
--   unidad_base_id            obligatoria en las cuatro categorias. Es la unidad operativa
--                             en que se cuenta y se lleva el saldo del kardex (regla R7).
--   presentacion_comercial_id obligatoria en las cuatro categorias. Presentacion de compra.
--   unidad_medida_normativa_id dato normativo descriptivo (mL, mg). Solo medicamento e
--                             insumo, segun la matriz. No interviene en el conteo ni el saldo.
-- factor_conversion: unidades base por presentacion comercial. Es uno cuando ambas coinciden.
--
-- Las tres son claves foraneas simples a unidad_medida. La correspondencia de tipo (que la
-- base sea de tipo base, la comercial de tipo comercial y la normativa de tipo normativa) no
-- se puede imponer con una clave foranea simple ni con una restriccion de verificacion,
-- porque requeriria una subconsulta; se validara en las funciones crear_producto y
-- actualizar_producto del Paso 4.
create table producto (
  codigo_interno text primary key,
  descripcion text not null,
  categoria categoria_producto not null,
  principio_activo text,
  forma_farmaceutica text,
  concentracion text,
  marca text,
  serie text,
  clase_riesgo clase_riesgo,
  vida_util text,
  fabricante text not null,
  unidad_base_id int not null references unidad_medida (id),
  presentacion_comercial_id int not null references unidad_medida (id),
  factor_conversion numeric not null,
  unidad_medida_normativa_id int references unidad_medida (id),
  permite_fraccionamiento boolean not null default false,
  condicion_conservacion condicion_conservacion not null,
  stock_minimo numeric not null default 0,
  codigo_barras text,
  condicion_control text,
  estado estado_activo not null default 'activo',
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  constraint chk_producto_codigo_formato check (codigo_interno ~ '^PR-[0-9]{6}$'),
  constraint chk_producto_factor_positivo check (factor_conversion > 0),
  -- Matriz de aplicabilidad por categoria. Impone, en la propia base y para cualquier ruta
  -- de escritura, que campos deben venir y que campos deben quedar nulos segun la categoria.
  constraint chk_producto_aplicabilidad check (
    case categoria
      when 'medicamento' then
        principio_activo is not null
        and forma_farmaceutica is not null
        and concentracion is not null
        and marca is null
        and clase_riesgo is null
        and vida_util is null
        and serie is null
        and unidad_medida_normativa_id is not null
      when 'dispositivo_medico' then
        marca is not null
        and clase_riesgo is not null
        and vida_util is not null
        and principio_activo is null
        and forma_farmaceutica is null
        and concentracion is null
        and unidad_medida_normativa_id is null
      when 'reactivo_diagnostico' then
        marca is not null
        and clase_riesgo is not null
        and principio_activo is null
        and forma_farmaceutica is null
        and concentracion is null
        and vida_util is null
        and serie is null
        and unidad_medida_normativa_id is null
      when 'insumo' then
        marca is not null
        and vida_util is not null
        and principio_activo is null
        and forma_farmaceutica is null
        and concentracion is null
        and clase_riesgo is null
        and serie is null
        and unidad_medida_normativa_id is not null
    end
  )
);

comment on column producto.codigo_barras is
  'Reservado para lectura por codigo de barras. No se usa en el MVP.';
comment on column producto.condicion_control is
  'Reservado para medicamentos de control especial. No se usa en el MVP.';
comment on column producto.condicion_conservacion is
  'Atributo informativo. Habilita el modulo diferido de cadena de frio cuando se construya.';

-- Secuencia para autogenerar el codigo interno de producto cuando crear_producto no lo recibe.
-- Arranca por encima de los codigos de ejemplo sembrados (PR-000088 .. PR-000509) para no chocar
-- con ellos. Si el codigo se entrega de forma explicita, esta secuencia no se usa.
--
-- NOTA DE IMPLEMENTACION. 2026-10-28. La secuencia se crea AQUI, en la capa de migraciones, junto a
-- la tabla a la que sirve, y ya no en supabase/funciones/0001. Un objeto de esquema persistente
-- (secuencia) pertenece a una migracion, no a la capa reaplicable de funciones. Es el mismo arreglo
-- que llevo interno.consecutivo_control a la migracion 0010: la capa de funciones no debe crear
-- tablas ni secuencias de las que dependa el resto de la cadena.
create sequence seq_producto as bigint start with 1000 increment by 1 minvalue 1;
revoke all on sequence seq_producto from anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- registro_sanitario
-- ---------------------------------------------------------------------------------------
-- Relacion de uno a muchos con producto: un producto puede tener varios registros a lo
-- largo del tiempo. La obligatoriedad del registro segun la matriz no es una restriccion de
-- columna de producto, porque vive en tabla aparte; se impondra en las funciones del Paso 4.
create table registro_sanitario (
  id int generated always as identity primary key,
  producto_codigo text not null references producto (codigo_interno),
  numero text not null,
  titular text,
  fecha_expedicion date,
  fecha_vencimiento date,
  estado estado_registro_sanitario not null default 'vigente',
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);

create index ix_registro_sanitario_producto on registro_sanitario (producto_codigo);

-- ---------------------------------------------------------------------------------------
-- area_plantilla_item
-- ---------------------------------------------------------------------------------------
-- Plantilla de items habituales de un area, con cantidad sugerida en unidad base.
create table area_plantilla_item (
  id bigserial primary key,
  area_id uuid not null references area_servicio (id),
  producto_codigo text not null references producto (codigo_interno),
  cantidad_sugerida numeric not null default 0,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  unique (area_id, producto_codigo)
);
