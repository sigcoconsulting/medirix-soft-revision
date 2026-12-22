-- Funciones, archivo 0024. Exportacion total de los datos, su historial y la carga inversa (Paso 17B, M11).
--
-- NOTA DE IMPLEMENTACION. 2026-11-26. Paso 17B. Decisiones E1 a E5 del propietario.
--
-- QUE HAY AQUI. Cuatro funciones:
--   interno.tablas_exportacion()      la lista de tablas del archivo, EN ORDEN DE DEPENDENCIAS, con la
--                                     clave por la que se ordenan sus filas. Es la UNICA definicion del
--                                     contenido: la usan la exportacion, la carga y las pruebas.
--   public.exportar_datos()           la copia institucional completa, en un solo documento JSON.
--   public.historial_exportaciones()  el historial que muestra la pantalla de respaldo.
--   interno.cargar_exportacion(jsonb) el procedimiento inverso, solo para el script de terminal.
--
-- POR QUE EN LA CAPA DE FUNCIONES Y SIN MIGRACION NUEVA. El paso no cambia el esquema: la tabla
-- `exportacion` existe desde la migracion 0009 y el permiso `exportacion/ejecutar` existe en la matriz
-- desde la semilla 0002 (lider de almacen en verdadero, auxiliar en falso, superadministrador por la
-- fila comodin), de modo que todo despliegue ya lo tiene. No hay dato indispensable que una migracion
-- deba traer (restriccion 4) ni objeto persistente que crear. Las funciones viven aqui, reaplicables,
-- como las demas funciones de negocio.
--
-- QUE ENTRA EN EL ARCHIVO Y QUE NO (decision E2, criterio: si una base vacia lo necesita para operar
-- igual que la original). Entran TODAS las tablas del esquema public, que son todas datos de la
-- institucion -maestros, usuarios con sus permisos y almacenes, logotipo en base64, documentos, kardex,
-- solicitudes, tomas, el propio historial de exportaciones y la bitacora-, y de `interno` solo
-- `consecutivo_control`, sin el cual la numeracion de actas reiniciaria y chocaria con la ya emitida.
-- Quedan fuera, cada una con su razon:
--   interno._migraciones_aplicadas  registro de migraciones: lo escribe bd:migrar en el destino, y su
--                                   ultima entrada viaja en el manifiesto como version del esquema;
--   interno.sello_seguridad         lo graba bd:aplicar-seguridad del destino; copiarlo certificaria
--                                   una seguridad que el destino no aplico;
--   interno.siembra_completa        marca de que el destino se sembro; es del destino, no de los datos;
--   esquema auth                    contrasenas e identidades: nunca se exportan (decision E5);
--   vistas                          se derivan de las tablas;
--   secuencias                      no se copian: la carga las AJUSTA al maximo cargado, que es lo que
--                                   impide colisiones, y seq_producto se ajusta al mayor codigo PR-.
-- Una tabla nueva que se agregue al esquema public y no figure en la lista la delata la prueba
-- del banco (M11-36), que compara la lista con el catalogo real.
--
-- POR QUE LA EXPORTACION LEE TODO Y NO EL RECORTE DE LA RLS. Es la copia institucional: un lider de
-- almacen con un solo almacen asignado debe descargar la base entera, no su almacen. La funcion es
-- SECURITY DEFINER y propiedad de postgres, de modo que la seguridad de fila no la recorta; por eso el
-- permiso `exportacion/ejecutar` es la UNICA puerta, se exige en la primera linea y se prueba (M11-22 y M11-23).
--
-- POR QUE SE BLOQUEAN LAS TABLAS. La funcion lee cada tabla con una sentencia distinta y, en el nivel
-- de aislamiento por omision, cada sentencia ve lo confirmado hasta ese instante: sin bloqueo, un
-- despacho grabado a mitad de la exportacion podria quedar con su documento fuera y su movimiento
-- dentro, y el conteo del manifiesto no coincidiria con las filas, que es justo lo que la carga
-- verifica. `lock ... in share mode` deja leer a todos y hace ESPERAR a quien escriba hasta que la
-- exportacion termine, que a este volumen es una fraccion de segundo. Se usa `share row exclusive` y
-- no `share`: el primero se conflicta consigo mismo, de modo que dos exportaciones simultaneas se
-- ponen en fila; con `share` las dos obtendrian el bloqueo y luego se esperarian una a otra al
-- insertar su fila de historial (interbloqueo).

-- ---------------------------------------------------------------------------------------------------
-- interno.tablas_exportacion
-- ---------------------------------------------------------------------------------------------------
-- El orden respeta las llaves foraneas: toda tabla aparece despues de las que referencia. Las tres
-- referencias de una tabla a si misma (usuario.creado_por, documento.anula_consecutivo y
-- documento.orden_pedido_ref) no exigen orden de filas, porque la carga inserta cada tabla en UNA sola
-- sentencia y PostgreSQL verifica las llaves foraneas al terminar la sentencia.
create or replace function interno.tablas_exportacion()
returns table (orden int, esquema text, tabla text, orden_filas text)
language sql
immutable
set search_path = public
as $$
  values
    (1,  'public',  'usuario',                   'id'),
    (2,  'public',  'unidad_medida',             'id'),
    (3,  'public',  'parametro',                 'clave'),
    (4,  'public',  'permiso',                   'rol, modulo, accion'),
    (5,  'public',  'area_servicio',             'id'),
    (6,  'public',  'almacen',                   'codigo'),
    (7,  'public',  'usuario_almacen',           'usuario_id, almacen_codigo'),
    (8,  'public',  'proveedor',                 'id'),
    (9,  'public',  'producto',                  'codigo_interno'),
    (10, 'public',  'registro_sanitario',        'id'),
    (11, 'public',  'area_plantilla_item',       'id'),
    (12, 'public',  'logotipo_version',          'id'),
    (13, 'public',  'configuracion_institucion', 'id'),
    (14, 'public',  'documento',                 'consecutivo'),
    (15, 'public',  'documento_linea',           'id'),
    (16, 'public',  'movimiento_kardex',         'id'),
    (17, 'public',  'solicitud',                 'id'),
    (18, 'public',  'solicitud_linea',           'id'),
    (19, 'public',  'solicitud_aprobacion',      'consecutivo'),
    (20, 'public',  'toma_inventario',           'id'),
    (21, 'public',  'toma_inventario_linea',     'id'),
    (22, 'public',  'exportacion',               'id'),
    (23, 'public',  'bitacora',                  'id'),
    (24, 'interno', 'consecutivo_control',       'tipo')
$$;

revoke all on function interno.tablas_exportacion() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- public.exportar_datos
-- ---------------------------------------------------------------------------------------------------
-- En una sola transaccion: registra la exportacion en el historial con la hora del servidor y el
-- usuario, deja asiento en la bitacora y devuelve el documento. El conteo se calcula DESPUES de
-- registrar la exportacion y su asiento, de modo que el archivo incluye su propio registro y el
-- conteo del manifiesto coincide fila por fila con lo que trae.
--
-- `tamano_archivo` queda nulo a proposito: el tamano solo se conoce cuando el documento ya esta
-- armado, y escribirlo despues haria que la fila de la base difiriera de la copia que viaja en el
-- archivo, con lo cual la ida y vuelta dejaria de ser identica.
--
-- El manifiesto lleva `marca_archivo`, la fecha y hora de la INSTITUCION en el formato AAAAMMDD-HHMM:
-- el navegador arma con ella el nombre del archivo, de modo que el reloj del equipo no lo decide
-- (regla innegociable 4).
create or replace function public.exportar_datos()
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_ahora timestamptz := now();
  v_zona text;
  v_version text;
  v_id bigint;
  v_t record;
  v_n bigint;
  v_total bigint := 0;
  v_conteo jsonb := '{}'::jsonb;
  v_datos jsonb := '{}'::jsonb;
  v_filas jsonb;
  v_sigla text;
  v_razon text;
  v_u record;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('exportacion', 'ejecutar');

  v_zona := public.zona_horaria_institucional();
  select max(m.nombre) into v_version from interno._migraciones_aplicadas m;

  -- Instantanea coherente: nadie escribe en las tablas exportadas mientras se leen.
  execute (
    select 'lock table '
      || string_agg(format('%I.%I', x.esquema, x.tabla), ', ' order by x.orden)
      || ' in share row exclusive mode'
    from interno.tablas_exportacion() x
  );

  insert into exportacion (fecha_hora, usuario_id, creado_por)
  values (v_ahora, v_usuario, v_usuario)
  returning id into v_id;

  perform public.registrar_bitacora(
    'exportar_datos', 'exportacion', v_id::text,
    jsonb_build_object('version_esquema', v_version)
  );

  for v_t in select * from interno.tablas_exportacion() order by orden loop
    execute format('select count(*) from %I.%I', v_t.esquema, v_t.tabla) into v_n;
    v_conteo := v_conteo || jsonb_build_object(v_t.esquema || '.' || v_t.tabla, v_n);
    v_total := v_total + v_n;
  end loop;

  update exportacion set conteo_por_tabla = v_conteo where id = v_id;

  for v_t in select * from interno.tablas_exportacion() order by orden loop
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(t) order by %s), ''[]''::jsonb) from %I.%I t',
      v_t.orden_filas, v_t.esquema, v_t.tabla
    ) into v_filas;
    v_datos := v_datos || jsonb_build_object(v_t.esquema || '.' || v_t.tabla, v_filas);
  end loop;

  select coalesce(
           (select p.valor from parametro p where p.clave = 'sigla_institucional'),
           (select c.sigla_institucional from configuracion_institucion c order by c.id limit 1)
         ),
         (select c.razon_social from configuracion_institucion c order by c.id limit 1)
    into v_sigla, v_razon;

  select u.id, u.nombre_completo, u.correo, u.rol into v_u from usuario u where u.id = v_usuario;

  return jsonb_build_object(
    'manifiesto', jsonb_build_object(
      'formato', 'medirix-exportacion',
      'version_formato', 1,
      'exportacion_id', v_id,
      'fecha_hora', v_ahora,
      'zona_horaria', v_zona,
      'fecha_hora_institucional',
        to_char(v_ahora at time zone v_zona, 'YYYY-MM-DD"T"HH24:MI:SS'),
      'marca_archivo', to_char(v_ahora at time zone v_zona, 'YYYYMMDD-HH24MI'),
      'usuario', jsonb_build_object(
        'id', v_u.id, 'nombre_completo', v_u.nombre_completo,
        'correo', v_u.correo, 'rol', v_u.rol
      ),
      'institucion', jsonb_build_object('sigla', v_sigla, 'razon_social', v_razon),
      'version_esquema', v_version,
      'conteo_por_tabla', v_conteo,
      'total_registros', v_total
    ),
    'datos', v_datos
  );
end;
$$;

revoke all on function public.exportar_datos() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- public.historial_exportaciones
-- ---------------------------------------------------------------------------------------------------
-- POR QUE UNA FUNCION Y NO LA TABLA (numeral critico 7). La politica de lectura de `exportacion` deja
-- ver a cada usuario solo las suyas y al superadministrador todas. Si la pantalla leyera la tabla, un
-- lider de almacen veria un historial sin las exportaciones del superadministrador, y la tarjeta de
-- ultima exportacion diria una fecha distinta a la del encabezado del tablero, que si las ve todas.
-- La base devuelve aqui el historial institucional completo a quien tiene la facultad de exportar, y
-- solo los datos que la pantalla muestra: fecha, autor, conteo por tabla y su total.
create or replace function public.historial_exportaciones()
returns table (
  id bigint,
  fecha_hora timestamptz,
  usuario_id uuid,
  usuario_nombre text,
  total_registros bigint,
  conteo_por_tabla jsonb
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
begin
  perform public.usuario_de_sesion();
  perform public.exigir_permiso('exportacion', 'ejecutar');
  return query
    select e.id, e.fecha_hora, e.usuario_id, u.nombre_completo,
           (select coalesce(sum(c.value::bigint), 0)::bigint
              from jsonb_each_text(coalesce(e.conteo_por_tabla, '{}'::jsonb)) c),
           e.conteo_por_tabla
    from exportacion e
    left join usuario u on u.id = e.usuario_id
    order by e.fecha_hora desc, e.id desc;
end;
$$;

revoke all on function public.historial_exportaciones() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- interno.cargar_exportacion
-- ---------------------------------------------------------------------------------------------------
-- Carga el archivo exportado en un despliegue VACIO (criterio 5 de M11, decision E4). Vive en
-- `interno` y queda cerrada a anon y authenticated: la invoca solo el script de terminal
-- `npm run bd:cargar-exportacion`, conectado como dueno de la base. Una carga desde el navegador
-- quedo descartada por decision del propietario.
--
-- Todo ocurre en la transaccion de quien la invoca; cualquier rechazo la revierte entera y no deja
-- nada escrito. El orden de las comprobaciones es el de la decision E4, y TODAS las que pueden
-- rechazar ocurren antes de tocar una sola fila:
--   1. el archivo tiene manifiesto y datos, y trae exactamente las tablas de la lista;
--   2. la version de esquema del manifiesto es la ultima migracion aplicada en el destino;
--   3. las tablas operativas del destino estan vacias (si una tiene filas, se nombra);
--   4. cada usuario del archivo tiene identidad en auth.users del destino (decision E5: la carga no
--      crea identidades ni usa la clave de servicio; si falta alguna, se nombran);
-- y despues:
--   5. desactiva SOLO los disparadores de usuario (`disable trigger user`): las llaves foraneas, que
--      PostgreSQL implementa con disparadores internos, y las restricciones de verificacion siguen
--      activas. Se desactivan porque los de auditoria escribirian en la bitacora un asiento por cada
--      fila cargada -la bitacora dejaria de ser la original- y los de validacion juzgarian con la regla
--      de hoy filas que se grabaron validas en su momento;
--   6. vacia las tablas de la lista, que en un destino recien reiniciado solo tienen lo que puso la
--      siembra (maestros de prueba, permisos, parametros, usuarios de desarrollo);
--   7. inserta en orden de dependencias conservando los identificadores (`overriding system value`
--      para las columnas de identidad, y sin escribir las columnas generadas, que se recalculan);
--   8. ajusta las secuencias y las identidades al maximo cargado, y seq_producto al mayor codigo PR-;
--   9. reactiva los disparadores y compara el conteo final de cada tabla con el manifiesto: si una
--      sola difiere, aborta todo.
-- Devuelve, tabla por tabla, el conteo esperado y el cargado, para el informe del script.
create or replace function interno.cargar_exportacion(p_archivo jsonb)
returns table (tabla text, esperado bigint, cargado bigint)
language plpgsql
volatile
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_manifiesto jsonb := p_archivo -> 'manifiesto';
  v_datos jsonb := p_archivo -> 'datos';
  v_conteo jsonb;
  v_version_archivo text;
  v_version_destino text;
  v_t record;
  v_clave text;
  v_n bigint;
  v_lista text;
  v_cols text;
  v_sec record;
  v_max bigint;
  v_inicio bigint;
  v_difieren text := null;
  v_resultado jsonb := '[]'::jsonb;
begin
  -- 1. Forma del archivo.
  if p_archivo is null or jsonb_typeof(v_manifiesto) is distinct from 'object'
     or jsonb_typeof(v_datos) is distinct from 'object' then
    raise exception 'El archivo no es una exportacion de MEDIRIX Soft: le falta el manifiesto o los datos.'
      using errcode = 'MDVAL';
  end if;
  v_conteo := v_manifiesto -> 'conteo_por_tabla';
  if jsonb_typeof(v_conteo) is distinct from 'object' then
    raise exception 'El manifiesto no trae el conteo de registros por tabla.' using errcode = 'MDVAL';
  end if;

  select string_agg(x.esquema || '.' || x.tabla, ', ' order by x.orden) into v_lista
  from interno.tablas_exportacion() x
  where jsonb_typeof(v_datos -> (x.esquema || '.' || x.tabla)) is distinct from 'array'
     or jsonb_typeof(v_conteo -> (x.esquema || '.' || x.tabla)) is distinct from 'number';
  if v_lista is not null then
    raise exception 'El archivo no trae los datos o el conteo de estas tablas: %.', v_lista
      using errcode = 'MDVAL';
  end if;

  select string_agg(k, ', ' order by k) into v_lista
  from jsonb_object_keys(v_datos) k
  where k not in (select x.esquema || '.' || x.tabla from interno.tablas_exportacion() x);
  if v_lista is not null then
    raise exception 'El archivo trae tablas que este despliegue no conoce: %.', v_lista
      using errcode = 'MDVAL';
  end if;

  -- 2. Version del esquema.
  v_version_archivo := v_manifiesto ->> 'version_esquema';
  select max(m.nombre) into v_version_destino from interno._migraciones_aplicadas m;
  if v_version_archivo is null or v_version_archivo is distinct from v_version_destino then
    raise exception 'La version de esquema del archivo (%) no coincide con la del destino (%). Lleve el destino a la misma version con bd:migrar antes de cargar.',
      coalesce(v_version_archivo, 'sin version'), coalesce(v_version_destino, 'sin migraciones')
      using errcode = 'MDVAL';
  end if;

  -- 3. Tablas operativas vacias.
  v_lista := null;
  for v_t in
    select o.t from unnest(array[
      'documento', 'documento_linea', 'movimiento_kardex', 'solicitud', 'solicitud_linea',
      'solicitud_aprobacion', 'toma_inventario', 'toma_inventario_linea'
    ]) with ordinality as o(t, n) order by o.n
  loop
    execute format('select count(*) from public.%I', v_t.t) into v_n;
    if v_n > 0 then
      v_lista := concat_ws(', ', v_lista, format('%s (%s filas)', v_t.t, v_n));
    end if;
  end loop;
  if v_lista is not null then
    raise exception 'El destino no esta vacio: estas tablas operativas tienen filas: %. La carga solo procede en un despliegue sin operacion.',
      v_lista using errcode = 'MDVAL';
  end if;

  -- 4. Identidades de autenticacion.
  select string_agg(coalesce(u ->> 'correo', u ->> 'id'), ', ' order by u ->> 'correo') into v_lista
  from jsonb_array_elements(v_datos -> 'public.usuario') u
  where not exists (select 1 from auth.users a where a.id::text = u ->> 'id');
  if v_lista is not null then
    raise exception 'Estos usuarios del archivo no tienen identidad de autenticacion en el destino: %. Recreelas como indica docs/11 antes de cargar.',
      v_lista using errcode = 'MDVAL';
  end if;

  -- 5. Disparadores de usuario fuera, solo en las tablas que se cargan.
  for v_t in select * from interno.tablas_exportacion() order by orden loop
    execute format('alter table %I.%I disable trigger user', v_t.esquema, v_t.tabla);
  end loop;

  -- 6. Vaciado de lo que puso la siembra. Una sola sentencia para todas, de modo que las llaves
  --    foraneas entre ellas no exigen orden.
  execute (
    select 'truncate table ' || string_agg(format('%I.%I', x.esquema, x.tabla), ', ' order by x.orden)
    from interno.tablas_exportacion() x
  );

  -- 7. Insercion en orden de dependencias, una sentencia por tabla.
  for v_t in select * from interno.tablas_exportacion() order by orden loop
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_attribute a
    where a.attrelid = format('%I.%I', v_t.esquema, v_t.tabla)::regclass
      and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
    execute format(
      'insert into %I.%I (%s) overriding system value select %s from jsonb_populate_recordset(null::%I.%I, $1)',
      v_t.esquema, v_t.tabla, v_cols, v_cols, v_t.esquema, v_t.tabla
    ) using v_datos -> (v_t.esquema || '.' || v_t.tabla);
  end loop;

  -- 8. Secuencias e identidades al maximo cargado.
  for v_sec in
    select x.esquema, x.tabla, a.attname::text as columna,
           pg_get_serial_sequence(format('%I.%I', x.esquema, x.tabla), a.attname) as secuencia
    from interno.tablas_exportacion() x
    join pg_attribute a on a.attrelid = format('%I.%I', x.esquema, x.tabla)::regclass
    where a.attnum > 0 and not a.attisdropped
      and pg_get_serial_sequence(format('%I.%I', x.esquema, x.tabla), a.attname) is not null
  loop
    execute format('select max(%I)::bigint from %I.%I', v_sec.columna, v_sec.esquema, v_sec.tabla)
      into v_max;
    if v_max is null then
      perform setval(v_sec.secuencia, 1, false);
    else
      perform setval(v_sec.secuencia, v_max, true);
    end if;
  end loop;

  -- seq_producto numera los codigos PR-000000 de crear_producto. Si el archivo trae codigos por
  -- encima del inicio de la secuencia, el siguiente es el mayor mas uno; si no, la secuencia queda en
  -- su inicio, que ya esta por encima de todo codigo cargado.
  select max(substring(p.codigo_interno from '^PR-([0-9]+)$')::bigint) into v_max from producto p;
  select s.seqstart into v_inicio from pg_sequence s where s.seqrelid = 'public.seq_producto'::regclass;
  if v_max is not null and v_max >= v_inicio then
    perform setval('public.seq_producto', v_max, true);
  else
    perform setval('public.seq_producto', v_inicio, false);
  end if;

  -- 9. Disparadores de vuelta y conteo final contra el manifiesto.
  for v_t in select * from interno.tablas_exportacion() order by orden loop
    execute format('alter table %I.%I enable trigger user', v_t.esquema, v_t.tabla);
  end loop;

  for v_t in select * from interno.tablas_exportacion() order by orden loop
    v_clave := v_t.esquema || '.' || v_t.tabla;
    execute format('select count(*) from %I.%I', v_t.esquema, v_t.tabla) into v_n;
    if v_n <> (v_conteo ->> v_clave)::bigint then
      v_difieren := concat_ws('; ', v_difieren,
        format('%s: esperado %s, cargado %s', v_clave, v_conteo ->> v_clave, v_n));
    end if;
    v_resultado := v_resultado || jsonb_build_array(
      jsonb_build_object('tabla', v_clave, 'esperado', (v_conteo ->> v_clave)::bigint, 'cargado', v_n));
  end loop;

  if v_difieren is not null then
    raise exception 'La carga no reproduce el conteo del manifiesto y se revirtio entera: %.', v_difieren
      using errcode = 'MDVAL';
  end if;

  return query
    select r ->> 'tabla', (r ->> 'esperado')::bigint, (r ->> 'cargado')::bigint
    from jsonb_array_elements(v_resultado) r;
end;
$$;

revoke all on function interno.cargar_exportacion(jsonb) from public, anon, authenticated;
