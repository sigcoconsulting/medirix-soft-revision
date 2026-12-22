-- Migracion 0003. Tablas de seguridad: usuario, permiso y bitacora.
--
-- Son las primeras tablas de negocio porque casi todas las demas referencian a usuario
-- (responsable, solicitante, decisor, creado_por). Aqui solo se crean estructura,
-- restricciones e indices. Las politicas de seguridad a nivel de fila y las funciones son
-- el Paso 4; no se escriben en esta migracion.
--
-- Convencion de auditoria del paquete (docs/02): toda tabla lleva creado_en, marca temporal
-- del servidor, y creado_por, el usuario que inserto la fila. creado_por es nullable porque
-- las semillas y el arranque del sistema insertan filas sin un usuario de sesion.

-- El sistema no almacena contrasenas. La autenticacion la provee Supabase Auth y el perfil
-- de la aplicacion se enlaza con el usuario autenticado por el identificador compartido.
create table usuario (
  id uuid primary key references auth.users (id),
  correo text not null unique,
  nombre_completo text not null,
  cargo text,
  rol rol_usuario not null,
  estado estado_activo not null default 'activo',
  ultimo_ingreso timestamptz,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);

comment on table usuario is
  'Perfil de la aplicacion enlazado 1 a 1 con auth.users por el identificador. No guarda contrasenas.';

-- Matriz de permisos por rol, modulo y accion. La carga una semilla y la edita el
-- superadministrador. Las politicas de seguridad del Paso 4 consultan esta tabla para
-- decidir quien puede escribir en cada modulo.
create table permiso (
  rol rol_usuario not null,
  modulo text not null,
  accion text not null,
  permitido boolean not null,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  primary key (rol, modulo, accion)
);

-- Registro permanente de acciones. La escritura sera exclusiva de las funciones del Paso 4;
-- la lectura quedara restringida al superadministrador por politica. detalle guarda los
-- valores relevantes del hecho, nunca credenciales.
create table bitacora (
  id bigserial primary key,
  usuario_id uuid references usuario (id),
  accion text not null,
  entidad text not null,
  entidad_id text,
  detalle jsonb,
  fecha_hora timestamptz not null default now(),
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);
