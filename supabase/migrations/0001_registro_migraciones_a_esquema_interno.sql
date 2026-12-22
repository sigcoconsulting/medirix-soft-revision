-- Migracion 0001. Retira el registro de migraciones del esquema expuesto por la API.
--
-- El esquema public es el unico que la interfaz de datos publica: cualquier persona con la
-- clave publica del navegador puede leer sus tablas por HTTP y, sin politicas de seguridad
-- a nivel de fila, tambien escribirlas. La tabla _migraciones_aplicadas es una tabla de
-- servicio que la aplicacion nunca consulta, de modo que no debe estar a la vista en ese
-- esquema. Se crea un esquema interno, que la API de datos no publica, y se traslada la
-- tabla a el. Los roles anonimo y autenticado no reciben ningun permiso sobre ese esquema.

create schema if not exists interno;

-- Un esquema recien creado no concede uso a los roles anonimo ni autenticado. La revocacion
-- es defensiva: deja la intencion escrita en la migracion y no depende de la configuracion
-- por omision del motor.
revoke all on schema interno from anon, authenticated;

do $$
begin
  -- Traslado idempotente: solo si la tabla sigue en el esquema expuesto.
  if to_regclass('public._migraciones_aplicadas') is not null then
    alter table public._migraciones_aplicadas set schema interno;
  end if;
  -- Blindaje de la tabla trasladada: ningun permiso para los roles de la API.
  if to_regclass('interno._migraciones_aplicadas') is not null then
    execute 'revoke all on interno._migraciones_aplicadas from anon, authenticated';
  end if;
end
$$;
