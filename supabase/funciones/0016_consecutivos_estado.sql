-- Funciones, archivo 0016. consecutivos_estado. Lectura del estado de la numeracion (Paso 7, M02).
--
-- NOTA DE IMPLEMENTACION. 2026-10-20. Aprobada por el propietario (Paso 7, segundo asunto a resolver).
--
-- PARA QUE. La pestana de consecutivos de la pantalla de configuracion muestra, por cada tipo de
-- documento, el ultimo numero emitido este ano y como se veria el PROXIMO consecutivo. Es una
-- pantalla de SOLO LECTURA: informa, no numera.
--
-- POR QUE UNA FUNCION APARTE Y NO siguiente_consecutivo. siguiente_consecutivo tiene EFECTO:
-- avanza la numeracion (incrementa el contador de la fila de control). Abrirla a la interfaz dejaria
-- quemar numeros de acta sin crear el documento, y por eso esta deliberadamente cerrada a la API
-- (ver 9999). Esta funcion es su gemela inofensiva: LEE el estado del contador sin tocarlo, de modo
-- que mostrar el consecutivo en pantalla no consume numeracion. Replica el MISMO formato que
-- siguiente_consecutivo (migracion de funciones 0002) para que lo que se muestra coincida con lo
-- que luego se emitira: recepcion como AAAA-SIGLA-000000 y los demas como PREFIJO-AAAA-000000.
--
-- NOTA DE IMPLEMENTACION. 2026-10-20. Adopcion del contador (asunto P16). La numeracion dejo de
-- venir de secuencias de PostgreSQL y pasa a un contador transaccional en interno.consecutivo_control
-- (migracion 0017). Esta funcion, en consecuencia, ya NO lee la vista pg_sequences: lee la columna
-- ultimo_numero de la fila de control. Es, ademas, mas fiel: el contador refleja los documentos
-- realmente emitidos (no incluye numeros quemados por intentos revertidos), de modo que el "ultimo"
-- y el "proximo" que anuncia coinciden exactamente con lo grabado y con lo que entregara la proxima
-- emision. El reinicio anual se refleja como antes: si el ano de la fila difiere del ano en curso, el
-- proximo numero vuelve a uno.
--
-- COMO LEE EL ESTADO SIN AVANZAR. La columna ultimo_numero de interno.consecutivo_control guarda el
-- ultimo numero entregado del ano que esa misma fila tiene en anio. Si no existe fila para el tipo,
-- aun no se ha emitido nada y el proximo es uno. Si la fila existe pero su anio es de un ano anterior,
-- este ano todavia no se ha emitido nada (reinicio anual pendiente) y el proximo tambien es uno. Al
-- ser SECURITY DEFINER y propiedad de postgres puede leer el esquema interno, que no esta expuesto a
-- la API.
--
-- "Ultimo emitido este ano" se devuelve nulo cuando es cero, para que la interfaz distinga entre "aun
-- no hay ninguno este ano" y un numero real.
--
-- NACE CERRADA Y SE ABRE EN 9999. Como toda funcion del esquema public, nace sin ejecucion para la
-- API y se reabre de forma explicita a authenticated en 9999_cerrar_ejecucion_funciones.sql, con su
-- entrada correspondiente en el verificador scripts/_verificar-cierre-funciones.mjs. Se concede a
-- authenticated (no a anon): solo tiene sentido con sesion y la pantalla que la usa es del
-- superadministrador. No revela dato sensible, solo contadores de numeracion.

create or replace function public.consecutivos_estado()
returns table (
  tipo text,
  anio int,
  ultimo_numero bigint,
  proximo text,
  formato text
)
language sql
stable
security definer
set search_path = public
as $$
  -- El ano en curso es el de la institucion, no el de la sesion del servidor (asunto P27, migracion
  -- 0029). Tiene que ser el MISMO que usa siguiente_consecutivo: si esta vista mostrara el ano del
  -- servidor y la funcion asignara el de la institucion, la pantalla de configuracion anunciaria un
  -- "proximo" que no corresponde al numero que la base va a entregar.
  with va as (select extract(year from public.hoy_institucional())::int as anio),
  sg as (
    select coalesce(max(valor), 'LV') as sigla from parametro where clave = 'sigla_institucional'
  ),
  tipos(ord, tipo, prefijo) as (
    values
      (1,  'recepcion',        null),
      (2,  'orden_pedido',     'OP'),
      (3,  'acta_entrega',     'AE'),
      (4,  'traslado',         'TR'),
      -- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). Se agregan la devolucion al proveedor
      -- (DV) y la solicitud de liberacion de cuarentena (SL), porque esta lista DEBE coincidir con
      -- la de siguiente_consecutivo: si una numera un tipo que la otra no muestra, la pestana de
      -- consecutivos de la pantalla de configuracion oculta una serie que la base SI esta
      -- avanzando, y el propietario no tendria donde verla. La duplicacion de esta lista en dos
      -- archivos queda anotada como pendiente en docs/13 (asunto P36), con el mismo criterio de P5:
      -- lo que mantiene juntas las dos listas es la prueba P7-4 del banco, que cuenta las series.
      (5,  'devolucion',       'DV'),
      (6,  'solicitud_baja',   'SB'),
      (7,  'solicitud_ajuste', 'SA'),
      (8,  'solicitud_liberacion', 'SL'),
      (9,  'baja',             'BJ'),
      (10, 'ajuste',           'AJ'),
      (11, 'toma_inventario',  'TI'),
      (12, 'anulacion',        'AN')
  ),
  calc as (
    select
      t.ord,
      t.tipo,
      t.prefijo,
      sg.sigla,
      va.anio,
      -- Ultimo numero emitido ESTE ano: el del contador solo si su ano es el ano en curso; si la
      -- fila es de un ano anterior o no existe, este ano aun no se ha emitido nada (cero).
      case when cc.anio = va.anio then cc.ultimo_numero else 0 end as ultimo_del_anio,
      -- Proximo numero: el siguiente del contador si la fila es de este ano; en cualquier otro caso
      -- (fila de ano anterior -reinicio anual pendiente- o fila inexistente) vuelve a uno.
      case when cc.anio = va.anio then cc.ultimo_numero + 1 else 1 end as proximo_numero
    from tipos t
    cross join va
    cross join sg
    left join interno.consecutivo_control cc
      on cc.tipo = t.tipo
  )
  select
    c.tipo,
    c.anio,
    nullif(c.ultimo_del_anio, 0)::bigint as ultimo_numero,
    case
      when c.tipo = 'recepcion'
        then c.anio::text || '-' || c.sigla || '-' || lpad(c.proximo_numero::text, 6, '0')
      else c.prefijo || '-' || c.anio::text || '-' || lpad(c.proximo_numero::text, 6, '0')
    end as proximo,
    case
      when c.tipo = 'recepcion' then 'AAAA-' || c.sigla || '-NNNNNN'
      else c.prefijo || '-AAAA-NNNNNN'
    end as formato
  from calc c
  order by c.ord;
$$;
