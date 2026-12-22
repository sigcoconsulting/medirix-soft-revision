-- Funciones, archivo 0002. siguiente_consecutivo.
--
-- Entrega el consecutivo formateado del tipo de documento pedido. El numero proviene de un CONTADOR
-- guardado en la fila de control del tipo (interno.consecutivo_control.ultimo_numero), no de una
-- secuencia de PostgreSQL.
--
-- NOTA DE IMPLEMENTACION. 2026-10-20. Aprobada por el propietario (asunto P16, "Adopta el contador").
-- POR QUE UN CONTADOR Y NO UNA SECUENCIA. Una secuencia (nextval) no es transaccional: el numero que
-- entrega NO se devuelve si la transaccion se revierte, de modo que una recepcion fallida dejaba un
-- numero quemado y la serie con huecos, contra la trazabilidad (CLAUDE.md, numeral 5; regla R5). El
-- contador vive en la fila de control, que ya se bloquea con "for update", y se incrementa dentro de
-- la misma transaccion del grabado: si esta se revierte, el incremento se deshace y el numero vuelve
-- a estar disponible. Asi la numeracion es consecutiva y sin huecos. La migracion 0017 agrego la
-- columna, la inicializo desde los documentos realmente emitidos y elimino las secuencias en desuso.
--
-- SEGURO ANTE LA CONCURRENCIA. El "for update" serializa a dos emisores simultaneos del mismo tipo:
-- el segundo espera a que el primero termine su transaccion y lee el contador ya incrementado, de
-- modo que veinte llamadas concurrentes obtienen veinte numeros distintos y consecutivos (criterio
-- M02.2). No se agrego costo: ese bloqueo ya se tomaba antes.
--
-- REINICIO ANUAL. Antes de incrementar, la funcion compara el ano guardado en la fila con el ano en
-- curso; si cambio, pone el contador en cero y actualiza el ano, de modo que el primer consecutivo
-- del nuevo ano es el uno (criterio M02.3). El "for update" garantiza que, si dos transacciones
-- cruzan el cambio de ano a la vez, solo una lo reinicie.
--
-- EL ANO ES EL DE LA INSTITUCION, NO EL DEL SERVIDOR (asunto P27, migracion 0029). Antes se tomaba
-- con extract(year from now()), que usa la zona de la sesion del servidor: con esa sesion en UTC, la
-- serie habria rodado al ano nuevo a las siete de la noche del 31 de diciembre hora de Colombia, y
-- cinco horas de documentos habrian salido numerados con el ano siguiente. Como el ano forma parte
-- del identificador del acta (AAAA-SIGLA-000000), eso parte la numeracion consecutiva, que es
-- exactamente lo que la migracion 0016 evita por el lado de la sigla.
--
-- EL TIPO DE SERIE NO ES EL TIPO DE DOCUMENTO NI EL TIPO DE SOLICITUD, y conviene tener la
-- correspondencia escrita porque nada en la base la ata: interno.consecutivo_control.tipo es texto
-- libre (migracion 0010). Para los documentos, el nombre de la serie coincide con el valor del
-- enumerado tipo_documento (recepcion, orden_pedido, acta_entrega, traslado, devolucion, baja,
-- ajuste, toma_inventario, anulacion). Para las SOLICITUDES no coincide, porque el enumerado
-- tipo_solicitud_aprobacion describe la clase de tramite y la serie describe la numeracion:
--   baja_vencimiento y baja_deterioro -> serie 'solicitud_baja'       (SB-)
--   ajuste                            -> serie 'solicitud_ajuste'     (SA-)
--   liberacion_cuarentena             -> serie 'solicitud_liberacion' (SL-)
-- El desdoblamiento es anterior a este paso -las dos clases de baja comparten una sola serie- y por
-- eso se conserva; lo que se agrega es dejarlo dicho. Asunto P36 de docs/13.
--
-- No se concede ejecucion a la API. La funcion avanza el contador (tiene efecto), de modo que
-- permitir invocarla desde el cliente dejaria agotar o adelantar la numeracion por fuera de las
-- funciones de grabado. Solo las funciones de negocio la invocan, como propietarias.

create or replace function public.siguiente_consecutivo(p_tipo text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_anio int := extract(year from public.hoy_institucional())::int;
  v_anio_guardado int;
  v_prefijo text;
  v_sigla text;
  v_numero bigint;
begin
  -- Un tipo desconocido es un error de programacion. La lista es la misma que atiende el contador.
  if p_tipo not in (
    'recepcion', 'orden_pedido', 'acta_entrega', 'traslado', 'devolucion', 'solicitud_baja',
    'solicitud_ajuste', 'solicitud_liberacion', 'baja', 'ajuste', 'toma_inventario', 'anulacion'
  ) then
    raise exception 'Tipo de consecutivo desconocido: %.', p_tipo using errcode = 'MDVAL';
  end if;

  -- Bloqueo del control del ano para este tipo. Se crea la fila si aun no existe.
  insert into interno.consecutivo_control (tipo, anio, ultimo_numero)
    values (p_tipo, v_anio, 0)
    on conflict (tipo) do nothing;
  select anio into v_anio_guardado
    from interno.consecutivo_control
    where tipo = p_tipo
    for update;

  -- Reinicio anual: al detectar cambio de ano, el contador vuelve a cero antes de entregar el uno.
  if v_anio_guardado is distinct from v_anio then
    update interno.consecutivo_control
      set anio = v_anio, ultimo_numero = 0
      where tipo = p_tipo;
  end if;

  -- Incremento transaccional del contador: este es el numero que se entrega. Si la transaccion se
  -- revierte, este incremento se deshace y el numero queda disponible para la proxima emision.
  update interno.consecutivo_control
    set ultimo_numero = ultimo_numero + 1
    where tipo = p_tipo
    returning ultimo_numero into v_numero;

  -- La recepcion lleva la sigla institucional parametrizada: AAAA-SIGLA-000000.
  if p_tipo = 'recepcion' then
    select valor into v_sigla from parametro where clave = 'sigla_institucional';
    v_sigla := coalesce(v_sigla, 'LV');
    return v_anio::text || '-' || v_sigla || '-' || lpad(v_numero::text, 6, '0');
  end if;

  -- Los demas tipos llevan un prefijo de dos letras: PREFIJO-AAAA-000000.
  v_prefijo := case p_tipo
    when 'orden_pedido'     then 'OP'
    when 'acta_entrega'     then 'AE'
    when 'traslado'         then 'TR'
    when 'solicitud_baja'   then 'SB'
    when 'solicitud_ajuste' then 'SA'
    -- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). Dos series nuevas, las dos PROPIAS, por
    -- decision expresa del propietario.
    --
    -- DV, devolucion al proveedor. La maqueta aprobada dibuja la devolucion con un numero de la
    -- serie del traslado (TR-2026-000049), pero eso es un ejemplo de maquetacion y no una decision
    -- de diseno. Como la devolucion es un valor propio del enumerado de tipo de documento
    -- (migracion 0033) y los consecutivos se llevan POR TIPO DE DOCUMENTO, reusar el contador del
    -- traslado obligaria a un caso especial dentro de esta funcion -un tipo de documento que pide
    -- el numero de otro-, lo cual es peor que agregar una fila al censo de series.
    --
    -- SL, solicitud de liberacion de cuarentena. No comparte la serie de las solicitudes de baja:
    -- son tramites distintos -uno saca existencia del inventario, el otro la devuelve al inventario
    -- disponible- y compartir contador dejaria huecos aparentes en ambas series ante cualquier
    -- auditoria.
    when 'devolucion'           then 'DV'
    when 'solicitud_liberacion' then 'SL'
    when 'baja'             then 'BJ'
    when 'ajuste'           then 'AJ'
    when 'toma_inventario'  then 'TI'
    when 'anulacion'        then 'AN'
  end;
  return v_prefijo || '-' || v_anio::text || '-' || lpad(v_numero::text, 6, '0');
end;
$$;
