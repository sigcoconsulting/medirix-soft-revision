-- Migracion 0048. Cambio obligatorio de contrasena en el primer ingreso (orden 18B, parte 1).
--
-- QUE RESUELVE. La cuenta de acceso de una persona nueva nace con una contrasena que fijo otra
-- persona -quien creo la cuenta-, de modo que esa contrasena no identifica a su titular hasta que
-- el la cambie. Esta migracion pone en la BASE la marca que exige ese cambio, y la capa de funciones
-- (supabase/funciones/0025) trae las dos unicas vias que la leen y la borran.
--
-- TRES PIEZAS:
--   1. usuario.debe_cambiar_contrasena. Se agrega primero con valor por omision FALSO, para que las
--      personas que YA operan en un despliegue existente no queden obligadas a cambiar de golpe una
--      contrasena que ya es suya; despues se cambia el valor por omision a VERDADERO, de modo que
--      todo perfil creado desde aqui en adelante, por cualquier via, nace obligado.
--   2. interno.huella_contrasena_pendiente. Guarda, por usuario, la huella (sha256) del resumen de
--      contrasena que auth.users tenia cuando se detecto la marca. Es la prueba de que la contrasena
--      CAMBIO DE VERDAD: la funcion que borra la marca compara la huella actual con esta y se niega
--      si son iguales. Vive en `interno`, que la API no alcanza, porque aun siendo una huella de un
--      resumen no tiene por que verla nadie. La tabla NO se exporta: tras una restauracion la huella
--      se vuelve a tomar en el siguiente ingreso.
--   3. Cierre de escritura directa sobre usuario. El grant de tabla `insert, update` que daba la capa
--      de politicas alcanzaria tambien a la columna nueva, y la marca la escribe SOLO una funcion. Un
--      privilegio de columna no se puede revocar mientras exista el de tabla, de modo que aqui se
--      revoca el de tabla y `supabase/politicas/0002` lo repone columna por columna, sin la marca.
--      Entre esta migracion y `bd:aplicar-seguridad` la tabla queda de solo lectura para la API, que
--      es el lado seguro (mismo criterio del numeral 11 de las restricciones del motor).
--
-- No crea funciones, de modo que no le aplica el cierre del numeral 9. Es idempotente.

alter table usuario
  add column if not exists debe_cambiar_contrasena boolean not null default false;

alter table usuario
  alter column debe_cambiar_contrasena set default true;

comment on column usuario.debe_cambiar_contrasena is
  'Verdadero mientras la persona no haya cambiado la contrasena con la que se creo su cuenta. La '
  'aplicacion no la deja operar hasta que la cambie. Solo la escriben funciones: la borra '
  'public.confirmar_cambio_contrasena() tras comprobar que la contrasena cambio, y la fija '
  'interno.fijar_cambio_contrasena(). Nace verdadera en todo perfil nuevo (migracion 0048).';

-- SIN llave foranea a usuario, a proposito: la carga inversa (interno.cargar_exportacion) vacia
-- usuario con un TRUNCATE sin cascade, que PostgreSQL rechaza si una tabla que no esta en la lista la
-- referencia. Las funciones borran la huella por usuario, y ningun usuario se borra nunca.
create table if not exists interno.huella_contrasena_pendiente (
  usuario_id uuid primary key,
  huella text not null,
  tomada_en timestamptz not null default now()
);

comment on table interno.huella_contrasena_pendiente is
  'Huella sha256 del resumen de contrasena de auth.users tomada cuando se detecto la marca '
  'debe_cambiar_contrasena. Sirve para comprobar que la contrasena cambio antes de borrar la marca. '
  'Fuera del alcance de la API y fuera de la exportacion (migracion 0048).';

revoke all on interno.huella_contrasena_pendiente from public, anon, authenticated;

revoke insert, update on usuario from authenticated;
