-- Migracion 0017. La numeracion deja de venir de una secuencia y pasa a un contador dentro de la
-- fila de control, que es transaccional y no deja huecos (Paso 4, asunto P16).
--
-- NOTA DE IMPLEMENTACION. 2026-10-20. Aprobada por el propietario (asunto P16, "Adopta el contador").
--
-- EL PROBLEMA QUE RESUELVE. Hasta ahora cada consecutivo lo entregaba una secuencia de PostgreSQL
-- (migracion 0010) con nextval(). Las secuencias NO son transaccionales por diseno: el numero que
-- entrega nextval() no se devuelve si la transaccion se revierte. Una recepcion que falla a mitad y
-- se revierte deja, por tanto, un numero quemado para siempre, y la serie de actas queda con huecos
-- (se vio: los intentos de prueba consumieron 22, 23, 29, 30, 31 y la secuencia quedo en 32 sin que
-- existiera ni una sola acta grabada). Eso contradice el criterio de numeracion consecutiva unica
-- que exige la trazabilidad (CLAUDE.md, numeral 5; regla R5) y, en recepcion, llegaba a sellar la
-- sigla institucional sin que existiera ningun documento (ver mas abajo).
--
-- LA SOLUCION. El numero pasa a vivir en una columna de interno.consecutivo_control, que
-- siguiente_consecutivo (migracion de funciones 0002) ya bloquea con "select ... for update" dentro
-- de la misma transaccion del grabado. Incrementar esa columna es, a diferencia de nextval(), un
-- efecto TRANSACCIONAL: si la transaccion se revierte, el incremento se deshace y el numero vuelve a
-- estar disponible para la proxima emision. No se agrega costo de concurrencia: el bloqueo for update
-- ya se tomaba hoy y ya serializaba a dos recepciones simultaneas durante toda su transaccion.
--
-- QUE HACE ESTA MIGRACION, EN ORDEN.
--   1. Agrega la columna ultimo_numero a interno.consecutivo_control (ultimo numero entregado del
--      ano guardado en esa misma fila; arranca en cero).
--   2. La inicializa desde el consecutivo mas alto que EXISTE de verdad en la base, por tipo y por
--      ano -no desde el valor de la secuencia, que incluye numeros quemados-, tomando el ano mas
--      reciente con documentos de cada tipo y, dentro de el, el numero mayor. Un tipo sin documentos
--      queda en cero (su fila se creara sola al emitir el primero). Asi el contador refleja lo
--      realmente emitido y descarta los huecos heredados de la secuencia.
--   3. Redefine el sello de la sigla (interno.proteger_sigla_institucional, antes en la migracion
--      0016) para que pregunte a la TABLA DE DOCUMENTOS si existe alguna acta de recepcion, en vez
--      de mirar la secuencia. Esto corrige el defecto descrito y resuelve el borde del reinicio
--      anual (decision 1 del propietario).
--   4. Elimina las secuencias de consecutivos que quedan sin uso (decision 2), para no dejar objetos
--      inertes que confundan. seq_producto (migracion 0005) NO se toca: sirve a otra cosa.
--
-- IMPLICACION VISIBLE PARA EL PROPIETARIO. Tras aplicar esto, la pestana de consecutivos mostrara
-- el "ultimo" y el "proximo" calculados sobre los documentos realmente grabados, no sobre la
-- secuencia. Si en recepcion no hay actas grabadas (porque los intentos previos se revirtieron), el
-- proximo volvera a 000001 y la sigla dejara de estar sellada: es el comportamiento correcto, porque
-- antes el "proximo 000033" y el sello reflejaban numeros quemados, no documentos existentes.

-- 1. Columna contador. ultimo_numero es el ultimo numero entregado para el ano guardado en la fila.
alter table interno.consecutivo_control
  add column if not exists ultimo_numero bigint not null default 0;

-- 2. Inicializacion desde los documentos realmente emitidos. Las ocho clases de documento viven en
-- la tabla documento (su columna tipo coincide con el tipo logico); las dos solicitudes
-- (solicitud_baja, solicitud_ajuste) viven en solicitud_aprobacion y se distinguen por el prefijo
-- del consecutivo. En todos los formatos el numero es el tercer segmento separado por guion; el ano
-- es el primer segmento en recepcion (AAAA-SIGLA-NNNNNN) y el segundo en los demas (PREF-AAAA-NNNNNN).
-- Solo se consideran consecutivos con la forma numerica esperada, para no tropezar con cadenas
-- atipicas que pudieran haberse insertado por fuera de siguiente_consecutivo.
with crudo as (
  select
    d.tipo::text as tipo,
    case when d.tipo = 'recepcion'
         then split_part(d.consecutivo, '-', 1)
         else split_part(d.consecutivo, '-', 2) end as anio_txt,
    split_part(d.consecutivo, '-', 3) as num_txt
  from documento d
  union all
  select
    case when sa.consecutivo like 'SB-%' then 'solicitud_baja'
         when sa.consecutivo like 'SA-%' then 'solicitud_ajuste' end as tipo,
    split_part(sa.consecutivo, '-', 2) as anio_txt,
    split_part(sa.consecutivo, '-', 3) as num_txt
  from solicitud_aprobacion sa
  where sa.consecutivo like 'SB-%' or sa.consecutivo like 'SA-%'
),
valido as (
  select tipo, anio_txt::int as anio, num_txt::bigint as numero
  from crudo
  where tipo is not null
    and anio_txt ~ '^[0-9]{4}$'
    and num_txt ~ '^[0-9]+$'
),
anio_mas_reciente as (
  select tipo, max(anio) as anio from valido group by tipo
),
mejor as (
  select v.tipo, v.anio, max(v.numero) as ultimo
  from valido v
  join anio_mas_reciente a on a.tipo = v.tipo and a.anio = v.anio
  group by v.tipo, v.anio
)
insert into interno.consecutivo_control (tipo, anio, ultimo_numero)
select tipo, anio, ultimo from mejor
on conflict (tipo) do update
  set anio = excluded.anio,
      ultimo_numero = excluded.ultimo_numero;

-- 3. El sello de la sigla pregunta a la tabla de documentos, no a la numeracion. Reemplaza el cuerpo
-- definido en la migracion 0016 (que consultaba la secuencia seq_recepcion). El resto del contrato
-- se conserva: solo interviene sobre la clave de la sigla cuando cambia de verdad, deja pasar los
-- cambios sin sesion (via excepcional de docs/11), y vive en el esquema interno fuera de la API. El
-- trigger trg_proteger_sigla_institucional, creado en 0016, sigue vigente y apunta a esta funcion.
create or replace function interno.proteger_sigla_institucional()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recepcion_emitida boolean;
begin
  -- Solo interviene sobre la clave de la sigla y solo cuando su valor cambia de verdad.
  if new.clave <> 'sigla_institucional' or new.valor is not distinct from old.valor then
    return new;
  end if;

  -- Cambios sin sesion (clave privilegiada del backend, semillas, migraciones) son la via
  -- excepcional documentada en docs/11 y no se bloquean: no tienen autor de sesion.
  if auth.uid() is null then
    return new;
  end if;

  -- Ya hubo al menos una acta de recepcion si existe un documento de ese tipo. Se consulta la tabla
  -- de documentos -la fuente de verdad de lo realmente emitido- y no la numeracion, porque un numero
  -- quemado por un intento revertido NO es una acta: antes, mirar la secuencia sellaba la sigla sin
  -- que existiera ningun documento. Consultar documento tambien cubre el borde del reinicio anual: el
  -- contador puede estar en cero este ano y aun asi existir actas de anos anteriores que la sigla no
  -- debe contradecir.
  select exists (select 1 from documento where tipo = 'recepcion')
    into v_recepcion_emitida;

  if v_recepcion_emitida then
    raise exception
      'No es posible cambiar la sigla institucional: ya existen actas de recepcion emitidas con la sigla actual y cambiarla partiria la numeracion consecutiva. El cambio excepcional se realiza segun el procedimiento del manual de despliegue (docs/11).'
      using errcode = 'MDSIG';
  end if;

  return new;
end;
$$;

revoke all on function interno.proteger_sigla_institucional() from public, anon, authenticated;

-- 4. Las secuencias de consecutivos quedan sin uso: ni siguiente_consecutivo ni consecutivos_estado
-- las consultan ya. Se eliminan para no dejar objetos muertos. seq_producto (migracion 0005) no esta
-- aqui a proposito: sigue sirviendo para el codigo interno de producto.
drop sequence if exists
  seq_recepcion,
  seq_orden_pedido,
  seq_acta_entrega,
  seq_traslado,
  seq_solicitud_baja,
  seq_solicitud_ajuste,
  seq_baja,
  seq_ajuste,
  seq_toma_inventario,
  seq_anulacion;
