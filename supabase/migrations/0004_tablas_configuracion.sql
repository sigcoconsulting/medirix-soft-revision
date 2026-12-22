-- Migracion 0004. Configuracion institucional y parametros.
--
-- configuracion_institucion es una fila unica. logotipo_version guarda su historial.
-- parametro sostiene todos los valores que el codigo no debe cablear: umbrales de semaforo,
-- plazos, longitudes minimas, sigla. El Paso 4 y la interfaz leen de aqui, nunca de
-- constantes en el codigo.

create table configuracion_institucion (
  id int primary key default 1,
  razon_social text not null,
  tipo_identificacion text not null,
  numero_identificacion text not null,
  direccion text,
  ciudad text,
  telefono text,
  correo text,
  ruta_logotipo text,
  sigla_institucional text not null,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id),
  -- Garantiza una sola fila de configuracion: la columna id solo admite el valor 1.
  constraint chk_configuracion_fila_unica check (id = 1)
);

create table logotipo_version (
  id bigserial primary key,
  ruta text not null,
  cargado_en timestamptz not null default now(),
  cargado_por uuid references usuario (id),
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);

-- Pares clave y valor tipados. El valor se guarda como texto y el campo tipo indica como
-- interpretarlo (entero, texto). La semilla de parametros_por_defecto.csv carga el conjunto
-- inicial, incluido longitud_minima_motivo, que tambien se refleja como valor por defecto en
-- la restriccion de solicitud_aprobacion.
create table parametro (
  clave text primary key,
  valor text not null,
  tipo text not null,
  descripcion text,
  creado_en timestamptz not null default now(),
  creado_por uuid references usuario (id)
);
