-- Funciones, archivo 0007. registrar_salida.
--
-- Crea la solicitud de area, el acta de entrega con consecutivo propio, el detalle con lote
-- y cantidad, y los movimientos de salida a consumo en una sola transaccion. Impone las
-- reglas que protegen el inventario en una salida:
--   R3  no se despacha un lote vencido (vencimiento igual o anterior a hoy, reloj del servidor).
--   R6  por defecto sale el lote de vencimiento mas proximo; elegir otro exige justificacion.
--   R8  no se permite saldo negativo: se calcula el saldo del lote con bloqueo de transaccion
--       antes de insertar, y si la cantidad lo supera, falla sin dejar movimiento.
--   R12 cuarentena no despacha a consumo (codigo MDCUA desde el Paso 13; ver la nota en el cuerpo).
--   R13 un lote con una solicitud de baja o ajuste pendiente queda bloqueado para despacho.
--
-- Cabecera (p_cabecera):
--   almacen_origen   (obligatorio) codigo del almacen que despacha.
--   area_id          (obligatorio) uuid del area que recibe. Debe existir, estar activa y no
--                    operar como almacen (opera_como_almacen = false).
--   persona_solicita (opcional) nombre libre de quien solicito en el area.
--   fecha_solicitud  (opcional) fecha en que el area hizo la solicitud; por defecto now().
--   fecha_documento  (opcional) fecha del acta; por defecto hoy_institucional().
--
-- Linea (p_lineas[]): producto_codigo, lote, cantidad (unidad base, lo que se entrega),
--   cantidad_solicitada (lo que el area pidio para esta linea; si es null se toma cantidad),
--   justificacion_lote (texto obligatorio solo cuando el lote no es el propuesto FEFO).
--
-- Devuelve el consecutivo del acta de entrega.
--
-- La solicitud se crea en estado 'abierta', se actualiza a 'atendida' si toda linea se
-- entrego completa, o a 'parcial' si alguna quedo con saldo pendiente. El acta se vincula
-- a la solicitud mediante solicitud.acta_entrega_ref.

create or replace function public.registrar_salida(p_cabecera jsonb, p_lineas jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_consecutivo text;
  v_origen text;
  v_tipo_almacen tipo_almacen;
  v_area_id uuid;
  v_area_estado estado_activo;
  v_area_es_almacen boolean;
  v_solicitud_id bigint;
  v_linea jsonb;
  v_num int := 0;
  v_producto text;
  v_lote text;
  v_cantidad numeric;
  v_cantidad_sol numeric;
  v_vencimiento date;
  v_saldo numeric;
  v_propuesto text;
  v_justificacion text;
  v_regla text;
  v_ya_hay_producto boolean;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('salidas', 'crear');

  -- ── Almacen de origen ──────────────────────────────────────────────────────
  v_origen := p_cabecera ->> 'almacen_origen';
  if v_origen is null then
    raise exception 'Indique el almacen de origen de la salida.' using errcode = 'MDVAL';
  end if;

  -- R12. La cuarentena no despacha a consumo. Es el criterio de aceptacion 1 de la ficha M08 y la
  -- barrera vive AQUI, en la base, no en el recorte de la pantalla: una salida construida
  -- directamente contra la base con la clave publicable del navegador se rechaza igual.
  --
  -- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). El codigo de este rechazo pasa de MDR12 a
  -- MDCUA por decision expresa del propietario (D11 de la orden de etapa). El motivo es que la
  -- pantalla necesita distinguir ESTE rechazo de los demas rechazos por tipo de almacen: cuando lo
  -- que esta bloqueado es una existencia retenida en cuarentena, el mensaje tiene que indicar las
  -- tres salidas que SI existen -liberacion aprobada, devolucion al proveedor y baja-, y ese texto
  -- no sirve para los otros casos de MDR12. MDR12 se conserva intacto para esos otros casos.
  v_tipo_almacen := public.tipo_de_almacen_activo(v_origen);
  if v_tipo_almacen = 'cuarentena' then
    raise exception 'El almacén % es de cuarentena y no despacha a consumo. Libere el lote con '
      'aprobación del responsable técnico, devuélvalo al proveedor o solicite su baja.', v_origen
      using errcode = 'MDCUA';
  end if;

  -- ── Area de destino ────────────────────────────────────────────────────────
  v_area_id := (p_cabecera ->> 'area_id')::uuid;
  if v_area_id is null then
    raise exception 'Indique el area que recibe la entrega.' using errcode = 'MDVAL';
  end if;
  select estado, opera_como_almacen into v_area_estado, v_area_es_almacen
    from area_servicio where id = v_area_id;
  if v_area_estado is null then
    raise exception 'El area indicada no existe.' using errcode = 'MDVAL';
  end if;
  if v_area_estado <> 'activo' then
    raise exception 'El area no esta activa. Solo se despacha a areas en estado activo.'
      using errcode = 'MDVAL';
  end if;
  if v_area_es_almacen then
    raise exception 'El area indicada opera como almacen. Use un traslado entre almacenes, '
      'no una salida a consumo.' using errcode = 'MDVAL';
  end if;

  -- ── Lineas ─────────────────────────────────────────────────────────────────
  if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
    raise exception 'La salida no tiene lineas. Agregue al menos un lote.' using errcode = 'MDVAL';
  end if;

  -- ── Solicitud de area (ficha M07) ──────────────────────────────────────────
  insert into solicitud (area_id, fecha_solicitud, persona_solicita, estado, creado_por)
  values (
    v_area_id,
    coalesce((p_cabecera ->> 'fecha_solicitud')::timestamptz, now()),
    nullif(btrim(p_cabecera ->> 'persona_solicita'), ''),
    'abierta',
    v_usuario
  ) returning id into v_solicitud_id;

  insert into solicitud_linea
    (solicitud_id, producto_codigo, cantidad_solicitada, cantidad_entregada, saldo_pendiente, creado_por)
  select v_solicitud_id,
         elem ->> 'producto_codigo',
         sum(coalesce((elem ->> 'cantidad_solicitada')::numeric, (elem ->> 'cantidad')::numeric)),
         0,
         sum(coalesce((elem ->> 'cantidad_solicitada')::numeric, (elem ->> 'cantidad')::numeric)),
         v_usuario
  from jsonb_array_elements(p_lineas) as elem
  group by elem ->> 'producto_codigo';

  -- ── Acta de entrega ────────────────────────────────────────────────────────
  v_consecutivo := public.siguiente_consecutivo('acta_entrega');
  insert into documento (
    consecutivo, tipo, fecha_documento, area_id, almacen_origen, estado, usuario_id, creado_por
  ) values (
    v_consecutivo, 'acta_entrega',
    coalesce((p_cabecera ->> 'fecha_documento')::date, public.hoy_institucional()),
    v_area_id, v_origen, 'cerrada', v_usuario, v_usuario
  );

  -- ── Lineas del acta ────────────────────────────────────────────────────────
  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_num := v_num + 1;
    v_producto := v_linea ->> 'producto_codigo';
    v_lote := nullif(btrim(v_linea ->> 'lote'), '');
    v_cantidad := (v_linea ->> 'cantidad')::numeric;
    v_cantidad_sol := coalesce((v_linea ->> 'cantidad_solicitada')::numeric, v_cantidad);
    v_justificacion := nullif(btrim(v_linea ->> 'justificacion_lote'), '');

    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'La linea % debe tener una cantidad positiva.', v_num using errcode = 'MDVAL';
    end if;

    if v_lote is null then
      raise exception 'La linea % no indica el lote a despachar.', v_num using errcode = 'MDVAL';
    end if;

    -- Bloqueo del balde para serializar salidas simultaneas del mismo lote (regla R8).
    perform public.bloquear_saldo(v_producto, v_lote, v_origen);

    -- R3. Lote vencido (vencimiento congelado del lote, evaluado contra HOY EN LA INSTITUCION). La
    -- fecha de hoy la resuelve hoy_institucional() con la zona horaria declarada en configuracion,
    -- no current_date con la zona de la sesion del servidor (asunto P27, migracion 0029): con el
    -- servidor en UTC, un lote que vence hoy quedaba bloqueado desde las siete de la noche de ayer.
    v_vencimiento := public.vencimiento_de_lote(v_producto, v_lote, v_origen);
    if v_vencimiento is not null and v_vencimiento <= public.hoy_institucional() then
      raise exception 'El lote % del producto % vencio el % y no puede despacharse. Solicite la '
        'baja correspondiente.', v_lote, v_producto, to_char(v_vencimiento, 'DD/MM/YYYY')
        using errcode = 'MDR03';
    end if;

    -- R13. Lote bloqueado por una solicitud pendiente.
    if public.lote_bloqueado_por_solicitud(v_producto, v_lote, v_origen) then
      raise exception 'El lote % del producto % tiene una solicitud pendiente y esta bloqueado '
        'para despacho.', v_lote, v_producto using errcode = 'MDBLQ';
    end if;

    -- R6. Primero en vencer, primero en salir. Si el lote elegido no es el propuesto, se exige
    -- justificacion escrita.
    v_propuesto := public.lote_propuesto_fefo(v_producto, v_origen);
    if v_propuesto is not null and v_propuesto is distinct from v_lote and v_justificacion is null then
      raise exception 'El lote propuesto por vencimiento mas proximo es %, no %. Para despachar '
        'otro lote registre la justificacion.', v_propuesto, v_lote using errcode = 'MDR06';
    end if;

    -- R8. Saldo suficiente. Se calcula con el bloqueo ya tomado.
    v_saldo := public.saldo_de(v_producto, v_lote, v_origen);
    if v_cantidad > v_saldo then
      raise exception 'El saldo disponible del lote % en el almacen % es de %. No es posible '
        'despachar %.', v_lote, v_origen, v_saldo, v_cantidad using errcode = 'MDR08';
    end if;

    -- Cantidad entregada no puede superar la solicitada. Cuando la interfaz envia null como
    -- cantidad_solicitada, v_cantidad_sol toma el valor de v_cantidad (linea 139), por lo que
    -- la comparacion nunca dispara sin una solicitud explicita.
    if v_cantidad > v_cantidad_sol then
      raise exception 'La cantidad entregada (%) supera la solicitada (%) para el lote % del '
        'producto %. Ajuste la entrega.', v_cantidad, v_cantidad_sol, v_lote, v_producto
        using errcode = 'MDEXC';
    end if;

    -- Regla aplicada: derivada, no capturada. El valor se calcula aqui porque depende del
    -- estado FEFO al instante del despacho y de si el producto ya tiene lineas en esta acta.
    v_ya_hay_producto := exists(
      select 1 from documento_linea
      where documento_consecutivo = v_consecutivo and producto_codigo = v_producto
    );
    if v_propuesto is not null and v_propuesto is distinct from v_lote then
      v_regla := 'excepcion';
    elsif v_ya_hay_producto then
      v_regla := 'siguiente_por_saldo';
    else
      v_regla := 'fefo';
    end if;

    insert into documento_linea (
      documento_consecutivo, numero_linea, producto_codigo, lote, fecha_vencimiento,
      cantidad_solicitada, cantidad_recibida, almacen_destino, observaciones,
      regla_aplicada, creado_por
    ) values (
      v_consecutivo, v_num, v_producto, v_lote, v_vencimiento,
      v_cantidad_sol, v_cantidad, v_origen, v_justificacion,
      v_regla, v_usuario
    );

    insert into movimiento_kardex (
      documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
      signo, cantidad, clase, usuario_id, creado_por
    ) values (
      v_consecutivo, v_producto, v_lote, v_vencimiento, v_origen,
      'salida', v_cantidad, 'salida_consumo', v_usuario, v_usuario
    );
  end loop;

  -- ── Actualizar entrega en solicitud_linea ──────────────────────────────────
  update solicitud_linea sl set
    cantidad_entregada = sub.entregada,
    saldo_pendiente    = sl.cantidad_solicitada - sub.entregada
  from (
    select elem ->> 'producto_codigo' as producto,
           sum((elem ->> 'cantidad')::numeric) as entregada
    from jsonb_array_elements(p_lineas) as elem
    group by elem ->> 'producto_codigo'
  ) sub
  where sl.solicitud_id = v_solicitud_id
    and sl.producto_codigo = sub.producto;

  -- Estado de la solicitud: atendida si todo se entrego, parcial si queda saldo.
  if exists (
    select 1 from solicitud_linea
    where solicitud_id = v_solicitud_id and saldo_pendiente > 0
  ) then
    update solicitud set estado = 'parcial', acta_entrega_ref = v_consecutivo
    where id = v_solicitud_id;
  else
    update solicitud set estado = 'atendida', acta_entrega_ref = v_consecutivo
    where id = v_solicitud_id;
  end if;

  perform public.registrar_bitacora(
    'registrar_salida', 'documento', v_consecutivo,
    jsonb_build_object(
      'lineas', v_num, 'almacen_origen', v_origen,
      'area_id', v_area_id, 'solicitud_id', v_solicitud_id));

  return v_consecutivo;
end;
$$;

grant execute on function public.registrar_salida(jsonb, jsonb) to authenticated;
