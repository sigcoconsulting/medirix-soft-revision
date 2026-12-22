-- Migracion 0015. El logotipo institucional se guarda dentro de la base de datos (Paso 7, M02).
--
-- NOTA DE IMPLEMENTACION. 2026-10-20. Aprobada por el propietario (Paso 7, punto 1 y punto 3).
--
-- QUE CAMBIA. La migracion 0004 preveia guardar solo la RUTA de un archivo de logotipo
-- (ruta_logotipo en configuracion_institucion, ruta en logotipo_version), suponiendo un
-- almacenamiento de archivos aparte. Esta migracion cambia esa decision: el logotipo se guarda
-- COMPLETO dentro de la base, codificado en texto base64. En su lugar de la ruta, cada version
-- guarda su contenido, su tipo y su tamano, y la fila de configuracion apunta a la version vigente.
--
-- POR QUE DENTRO DE LA BASE Y NO EN UN ALMACEN DE ARCHIVOS APARTE. Tres razones, en orden de peso:
--   1. Coherencia del respaldo. El despliegue de cada institucion es su propia base (CLAUDE.md,
--      numeral 3). Si el logotipo vive en la base, un unico respaldo de la base restaura TODO el
--      estado del cliente -configuracion incluida- sin tener que sincronizar un segundo almacen
--      de archivos que podria quedar huerfano o desfasado.
--   2. Una sola barrera de seguridad. El acceso al logotipo queda gobernado por las MISMAS
--      politicas de fila que el resto de la configuracion (solo el superadministrador escribe;
--      cualquier usuario activo lee). No hay que administrar reglas de un almacen de objetos
--      distinto ni claves firmadas.
--   3. Exportacion integra (CLAUDE.md, numeral 23 del alcance; docs/16 exportacion de datos). La
--      exportacion de datos del cliente sale de la base. Con el logotipo adentro, el paquete
--      exportado es autosuficiente: lleva la imagen con la que se componen los documentos impresos,
--      sin referencias externas que se rompan al mover el archivo.
-- El volumen lo permite: un logotipo institucional pesa pocos kilobytes y hay una sola imagen
-- vigente con su historial corto. No se optimiza para una escala que no existe (CLAUDE.md, num. 3).
--
-- QUE ES BARRERA REAL Y QUE ES COMODIDAD (CLAUDE.md, numeral 4; Paso 7, punto 1). Esta tabla
-- distingue con cuidado las dos cosas, porque una validacion escrita solo en la interfaz es una
-- sugerencia que cualquiera elude con la clave publica del navegador:
--   BARRERAS, impuestas aqui en la base y por tanto ineludibles:
--     a) Quien escribe: solo el superadministrador, por la politica logotipo_insercion (0003).
--     b) Tamano: chk_logotipo_tamano acota el contenido para que nadie cargue un archivo enorme
--        que infle la base o el paquete de exportacion.
--     c) Formato declarado: chk_logotipo_mime admite unicamente PNG y SVG, los dos formatos con
--        los que se componen los documentos impresos (docs/07).
--     d) Firma del PNG: chk_logotipo_firma_png exige que un contenido declarado PNG empiece por la
--        firma real de un PNG, de modo que no se pueda hacer pasar cualquier texto por imagen PNG.
--   COMODIDADES, que viven SOLO en la interfaz (src/dominio/logotipo.ts) y se documentan como tales:
--     - Ancho minimo recomendado (para que el logo no se vea pixelado en el acta impresa).
--     - Preferencia de fondo transparente.
--   Estas dos ultimas son juicios sobre la apariencia que exigen decodificar e inspeccionar la
--   imagen en el navegador; no son reglas de integridad del dato y por eso NO se imponen en la base.
--   Si un operario las ignora, el sistema no se corrompe: solo se vera un logotipo de menor calidad.
--
-- POR QUE base64 EN TEXTO Y NO bytea BINARIO. El cliente del navegador consume la imagen como un
-- "data URL" (data:image/png;base64,....), que es exactamente texto base64 con un prefijo. Guardar
-- el base64 en una columna de texto evita convertir ida y vuelta entre binario y texto en cada
-- lectura, y permite escribir la firma del PNG como una comparacion de texto simple y verificable
-- (un PNG codificado en base64 SIEMPRE empieza por 'iVBORw0K', que son sus primeros bytes de firma).

-- 1. logotipo_version: de guardar una ruta a guardar el contenido.
--    Se elimina la columna ruta (ya no hay archivo externo) y se agregan el contenido y sus datos.
--    Las tablas estan vacias en este punto (ninguna semilla carga un logotipo), de modo que agregar
--    columnas "not null" no rompe filas existentes.
alter table logotipo_version drop column if exists ruta;

alter table logotipo_version
  add column if not exists contenido text not null,
  add column if not exists tipo_mime text not null,
  add column if not exists bytes int,
  add column if not exists ancho int,
  add column if not exists alto int,
  add column if not exists nombre_archivo text;

comment on column logotipo_version.contenido is
  'Imagen del logotipo codificada en base64, sin el prefijo data:. Barrera de tamano y formato por restriccion.';
comment on column logotipo_version.tipo_mime is 'Tipo de la imagen: image/png o image/svg+xml.';
comment on column logotipo_version.bytes is 'Tamano decodificado aproximado, informativo.';
comment on column logotipo_version.ancho is 'Ancho en pixeles declarado por la interfaz, informativo (comodidad, no barrera).';
comment on column logotipo_version.alto is 'Alto en pixeles declarado por la interfaz, informativo (comodidad, no barrera).';

-- BARRERA b) Tamano. 700000 caracteres de base64 equivalen a unos 512 KB de imagen decodificada
-- (base64 infla cerca de un tercio). Es holgado para un logotipo y a la vez impide cargar un
-- archivo desproporcionado. El limite inferior de 1 evita guardar una version vacia.
alter table logotipo_version
  add constraint chk_logotipo_tamano
  check (length(contenido) between 1 and 700000);

-- BARRERA c) Formato declarado. Solo PNG y SVG, los formatos de composicion de documentos (docs/07).
alter table logotipo_version
  add constraint chk_logotipo_mime
  check (tipo_mime in ('image/png', 'image/svg+xml'));

-- BARRERA d) Firma del PNG. Un PNG real, codificado en base64, siempre empieza por 'iVBORw0K'
-- (corresponde a los bytes de firma 89 50 4E 47 que abren todo archivo PNG). Asi un contenido que
-- se declare PNG no puede ser cualquier texto. El SVG es texto XML y no tiene una firma binaria
-- fija, de modo que para el no se exige prefijo: su barrera es el tipo mime y el tamano.
alter table logotipo_version
  add constraint chk_logotipo_firma_png
  check (tipo_mime <> 'image/png' or left(contenido, 8) = 'iVBORw0K');

-- 2. configuracion_institucion: de guardar una ruta a apuntar a la version vigente del logotipo.
alter table configuracion_institucion drop column if exists ruta_logotipo;

alter table configuracion_institucion
  add column if not exists logotipo_version_id bigint references logotipo_version (id);

comment on column configuracion_institucion.logotipo_version_id is
  'Version vigente del logotipo. Apunta a logotipo_version; el historial de versiones se conserva (regla R5, nada se borra).';
