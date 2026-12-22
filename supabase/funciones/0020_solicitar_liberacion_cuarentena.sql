-- Funciones, archivo 0020. solicitar_liberacion_cuarentena.
--
-- Primer paso del tramite de liberacion de cuarentena. Quien ve un lote retenido y considera que
-- debe volver al inventario disponible registra una solicitud con su motivo escrito. La solicitud
-- nace en estado pendiente y NO afecta el inventario: no escribe ningun movimiento en el kardex. El
-- efecto sobre la existencia ocurre solo cuando quien tiene la facultad de aprobar la aprueba, en
-- decidir_solicitud, que entonces ejecuta el traslado de la cuarentena al almacen general.
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (traslados y cuarentena, M08). Construida sobre la
-- decision D3 de la orden de etapa. Se deja anotada aqui de forma autosuficiente porque la
-- conversacion que la origino se borra al cerrar el paso.
--
-- POR QUE REUTILIZA LA TABLA DE APROBACION Y NO CREA UNA BANDEJA PROPIA. La ficha
-- docs/modulos/M08_traslados_cuarentena.md dice que la liberacion "exige aprobacion del responsable
-- tecnico por el mismo mecanismo de la bandeja de pendientes". Ese mecanismo es
-- solicitud_aprobacion, la tabla de la migracion 0008, que ya sostiene el tramite de dos pasos de
-- bajas y ajustes. Se le agrego un valor al enumerado de tipos (migracion 0033) y nada mas. La
-- alternativa -una segunda tabla de pendientes para cuarentena- habria duplicado el tramite, el
-- bloqueo del lote y la bandeja, y habria dejado al Paso 14 eligiendo cual de las dos extender.
--
-- EL NUCLEO ES GENERICO POR TIPO DE SOLICITUD, y de eso responde sobre todo el paso 2
-- (decidir_solicitud): la decision, el registro del decisor, la marca temporal del servidor, el
-- archivado y la imposibilidad de volver a decidir son identicos para una baja, un ajuste y una
-- liberacion. Lo unico propio de cada tipo es QUE ESCRIBE AL APROBAR. El bloqueo del lote mientras
-- la solicitud esta pendiente tambien es generico: lo deduce lote_bloqueado_por_solicitud
-- consultando la tabla sin mirar el tipo (decision D8), de modo que registrar_salida,
-- registrar_traslado y liberar_cuarentena lo respetan solos y el Paso 14 lo hereda sin tocarlo.
--
-- POR QUE SE RECHAZA AQUI LO QUE EL APROBADOR VOLVERA A COMPROBAR. Esta funcion comprueba que el
-- almacen sea de cuarentena, que el lote no este vencido y que el saldo alcance, y todo eso lo
-- vuelve a comprobar la ejecucion al aprobar. No es redundancia inutil: una solicitud que nace
-- imposible de aprobar bloquea el lote y le hace perder el viaje a quien la decide. Es mejor
-- rechazarla al crearla, con el motivo a la vista de quien la escribe.
--
-- Permiso requerido: solicitudes/crear O BIEN solicitudes/decidir. Cualquiera de los dos basta.
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). La disyuncion responde a una instruccion expresa
-- del propietario al cerrar el asunto P38: el responsable tecnico debe poder crear la solicitud y
-- decidirla el mismo, porque la regla exige SU aprobacion y no una aprobacion de dos personas
-- distintas. El problema es que en la matriz por defecto el responsable tecnico NO tiene
-- solicitudes/crear -y no conviene darselo, porque esa misma accion habilita solicitar_baja_o_ajuste
-- y le permitiria crear y aprobar una BAJA el mismo, rompiendo la aprobacion dual que la regla R13 si
-- exige para las bajas-. Tampoco se creo una accion nueva en la matriz, que habria sido una fila mas
-- que mantener. Se resolvio con la disyuncion: quien puede APROBAR una liberacion puede,
-- evidentemente, proponerla. El efecto queda acotado a esta funcion y no toca el tramite de bajas.
--
-- En consecuencia: la crean el auxiliar y el lider de almacen (por solicitudes/crear) y el
-- responsable tecnico y el superadministrador (por solicitudes/decidir). El lider biomedico, que no
-- tiene ninguna de las dos, no la crea.
--
-- Datos (p_datos): producto_codigo, lote, almacen_codigo (de cuarentena), cantidad, motivo.
-- Devuelve el consecutivo de la solicitud (serie SL-).

create or replace function public.solicitar_liberacion_cuarentena(p_datos jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_consecutivo text;
  v_producto text;
  v_lote text;
  v_almacen text;
  v_tipo_almacen tipo_almacen;
  v_cantidad numeric;
  v_motivo text;
  v_minimo int;
  v_vencimiento date;
  v_saldo numeric;
begin
  v_usuario := public.usuario_de_sesion();
  -- Basta cualquiera de las dos facultades (ver el encabezado). No se usa exigir_permiso porque ese
  -- ayudante comprueba UNA accion; aqui la condicion es una disyuncion y el mensaje debe nombrar las
  -- dos. El codigo de rechazo es el mismo MDPER, que es el que la interfaz ya sabe leer.
  if not (
    public.tiene_permiso('solicitudes', 'crear')
    or public.tiene_permiso('solicitudes', 'decidir')
  ) then
    raise exception 'No tiene permiso para solicitar la liberación de un lote retenido. Se requiere '
      'la facultad de crear solicitudes o la de decidirlas. Solicite autorización.'
      using errcode = 'MDPER';
  end if;

  v_producto := p_datos ->> 'producto_codigo';
  v_lote := nullif(btrim(p_datos ->> 'lote'), '');
  v_almacen := p_datos ->> 'almacen_codigo';
  v_cantidad := (p_datos ->> 'cantidad')::numeric;
  v_motivo := nullif(btrim(p_datos ->> 'motivo'), '');

  if v_producto is null or v_almacen is null then
    raise exception 'Indique el producto y el almacén de cuarentena de la solicitud.'
      using errcode = 'MDVAL';
  end if;
  if not exists (select 1 from producto where codigo_interno = v_producto) then
    raise exception 'El producto % no existe.', v_producto using errcode = 'MDVAL';
  end if;

  -- El origen de una liberacion es, por definicion, un almacen de cuarentena. Se conserva MDR12,
  -- que es el codigo de la regla del tipo de almacen; MDCUA nombra la operacion PROHIBIDA sobre
  -- existencias retenidas y esto es lo contrario, una solicitud mal dirigida.
  v_tipo_almacen := public.tipo_de_almacen_activo(v_almacen);
  if v_tipo_almacen <> 'cuarentena' then
    raise exception 'La liberación solo se solicita sobre existencias retenidas en un almacén de '
      'cuarentena. El almacén % no es de cuarentena.', v_almacen using errcode = 'MDR12';
  end if;

  if v_cantidad is null or v_cantidad <= 0 then
    raise exception 'La cantidad a liberar debe ser positiva.' using errcode = 'MDVAL';
  end if;

  -- El motivo debe alcanzar la longitud minima PARAMETRIZADA. El umbral no se cablea aqui
  -- (CLAUDE.md, numeral 8): se lee de la tabla parametro, igual que lo hace
  -- solicitar_baja_o_ajuste, y la base impone un piso de 120 por la restriccion
  -- chk_solicitud_motivo_longitud_minima de la migracion 0008. Se da un mensaje claro antes de
  -- chocar con esa restriccion.
  select coalesce((valor)::int, 120) into v_minimo
    from parametro where clave = 'longitud_minima_motivo';
  v_minimo := coalesce(v_minimo, 120);
  if v_motivo is null or char_length(v_motivo) < v_minimo then
    raise exception 'El motivo debe explicar por qué el lote puede volver al inventario disponible, '
      'con al menos % caracteres. Amplíe la justificación.', v_minimo using errcode = 'MDR13';
  end if;

  perform public.bloquear_saldo(v_producto, v_lote, v_almacen);

  -- No se admite una segunda solicitud pendiente sobre el mismo balde: ya esta bloqueado. La
  -- comprobacion es generica por tipo (decision D8), de modo que una baja en tramite tambien impide
  -- solicitar la liberacion del mismo lote: dos tramites simultaneos podrian decidir cosas
  -- contradictorias sobre la misma existencia.
  if public.lote_bloqueado_por_solicitud(v_producto, v_lote, v_almacen) then
    raise exception 'El lote % del producto % ya tiene una solicitud pendiente de decisión en el '
      'almacén %. Espere esa decisión.', v_lote, v_producto, v_almacen using errcode = 'MDBLQ';
  end if;

  -- R3. Un lote vencido no se libera, porque liberarlo lo dejaria disponible para despacho. De
  -- cuarentena un lote vencido se devuelve al proveedor o se da de baja. Se evalua contra HOY EN LA
  -- INSTITUCION (asunto P27, migracion 0029).
  v_vencimiento := public.vencimiento_de_lote(v_producto, v_lote, v_almacen);
  if v_vencimiento is not null and v_vencimiento <= public.hoy_institucional() then
    raise exception 'El lote % del producto % venció el % y no puede liberarse: quedaría disponible '
      'para despacho. Devuélvalo al proveedor o solicite su baja.',
      v_lote, v_producto, to_char(v_vencimiento, 'DD/MM/YYYY') using errcode = 'MDR03';
  end if;

  -- R8. La cantidad solicitada no puede superar lo retenido.
  v_saldo := public.saldo_de(v_producto, v_lote, v_almacen);
  if v_cantidad > v_saldo then
    raise exception 'El saldo retenido del lote % en el almacén % es de %. No es posible solicitar '
      'la liberación de %.', v_lote, v_almacen, v_saldo, v_cantidad using errcode = 'MDR08';
  end if;

  v_consecutivo := public.siguiente_consecutivo('solicitud_liberacion');

  insert into solicitud_aprobacion (
    consecutivo, tipo, producto_codigo, lote, almacen_codigo, cantidad, motivo,
    solicitante_id, estado, creado_por
  ) values (
    v_consecutivo, 'liberacion_cuarentena', v_producto, v_lote, v_almacen, v_cantidad, v_motivo,
    v_usuario, 'pendiente', v_usuario
  );

  perform public.registrar_bitacora(
    'solicitar_liberacion_cuarentena', 'solicitud_aprobacion', v_consecutivo,
    jsonb_build_object('producto', v_producto, 'lote', v_lote,
                       'almacen', v_almacen, 'cantidad', v_cantidad));

  return v_consecutivo;
end;
$$;

grant execute on function public.solicitar_liberacion_cuarentena(jsonb) to authenticated;
