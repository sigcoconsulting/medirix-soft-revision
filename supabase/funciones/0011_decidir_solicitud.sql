-- Funciones, archivo 0011. decidir_solicitud.
--
-- Segundo paso del tramite de aprobacion dual (regla R13). El responsable tecnico o el
-- superadministrador aprueba o rechaza una solicitud de baja o ajuste que esta pendiente. El
-- auxiliar y el lider de almacen no pueden decidir: la base rechaza la llamada por falta del
-- permiso solicitudes/decidir, con lo que la separacion de funciones queda impuesta en la base
-- y no solo en la interfaz.
--
-- Al aprobar se genera el documento de baja o ajuste con consecutivo propio y su movimiento en
-- el kardex, el lote se libera (deja de estar pendiente) y la solicitud queda archivada como
-- aprobada apuntando al documento generado. Al rechazar se exige el motivo del rechazo, el lote
-- se libera y la solicitud queda archivada como rechazada, sin tocar el inventario. En ningun
-- caso se borra la solicitud (regla R5).
--
-- Reglas: R8 al aprobar una baja o un ajuste que resta, el saldo debe alcanzar; se calcula con
-- bloqueo del balde dentro de la transaccion. El ajuste lleva signo: positivo suma (entrada),
-- negativo resta (salida). La baja siempre resta.
--
-- Permiso requerido: solicitudes/decidir.
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (traslados y cuarentena, M08). Esta funcion se AMPLIA
-- para decidir tambien las solicitudes de LIBERACION DE CUARENTENA (tipo liberacion_cuarentena,
-- agregado al enumerado por la migracion 0033), construida sobre la decision D3 de la orden de
-- etapa. Se deja anotado aqui de forma autosuficiente porque la conversacion que lo origino se borra
-- al cerrar el paso.
--
-- EL NUCLEO ES GENERICO Y ESO ES LO QUE SE PRESERVA. Todo lo que rodea a la decision -exigir el
-- permiso solicitudes/decidir, cargar la solicitud con bloqueo, rechazar una que ya fue decidida,
-- registrar al decisor y la marca temporal del SERVIDOR, exigir el motivo del rechazo, archivar sin
-- borrar nada (regla R5)- es identico para una baja, un ajuste y una liberacion, y se escribe UNA
-- sola vez. Lo unico propio de cada tipo es QUE SE ESCRIBE AL APROBAR, y eso se reparte en dos ramas
-- al final. El Paso 14 (bajas y ajustes) no tiene que tocar nada de esta estructura.
--
-- POR QUE LA LIBERACION MARCA LA SOLICITUD ANTES DE EJECUTAR EL MOVIMIENTO. Mientras la solicitud
-- esta pendiente, el lote esta BLOQUEADO para toda operacion (lo deduce
-- lote_bloqueado_por_solicitud, decision D8). Si la ejecucion ocurriera antes de archivar la
-- solicitud, la liberacion chocaria contra el bloqueo que ella misma produjo. Por eso la rama de
-- liberacion archiva primero y ejecuta despues, y por eso la funcion interna
-- ejecutar_liberacion_cuarentena no comprueba el bloqueo (su encabezado lo explica).
--
-- p_consecutivo: la solicitud a decidir. p_datos: aprobar (booleano), observacion_decision
-- (texto opcional al aprobar), motivo_rechazo (texto obligatorio al rechazar) y, SOLO para una
-- solicitud de liberacion de cuarentena, almacen_destino (el almacen general al que entra el
-- producto liberado; obligatorio, porque solicitud_aprobacion no tiene columna para el). Devuelve el
-- consecutivo del documento generado al aprobar, o el de la solicitud al rechazar.
--
-- =======================================================================================
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Dos cambios, y los dos
-- afectan UNICAMENTE a la rama de baja y ajuste. Se dejan anotados de forma autosuficiente porque la
-- conversacion que los origino se borra al cerrar el paso.
--
-- 1. LA APROBACION DUAL EXIGE DOS PERSONAS, Y AHORA LA BASE LO IMPONE (decision D3 de la orden de
--    etapa, decision de Claude sujeta a revision del propietario). Hasta hoy, quien tuviera el
--    permiso solicitudes/decidir podia decidir una solicitud que el mismo habia creado. El permiso
--    no basta: la regla R13 no pide "una aprobacion", pide la SEPARACION DE FUNCIONES entre quien
--    propone retirar existencia del inventario y quien lo autoriza. Una baja solicitada y aprobada
--    por la misma persona es el cuadre de inventario a mano que este tramite existe para impedir
--    (ficha M09, "Por que existe este tramite"). Se rechaza con el codigo nuevo MDDUA, que se
--    distingue de MDPER a proposito: el usuario SI tiene la facultad: lo que falta es la segunda
--    persona, y la pantalla tiene que poder decir eso y no "no tiene permiso".
--
--    ALCANZA TAMBIEN AL RECHAZO, y es deliberado. Rechazar la propia solicitud no toca el inventario
--    y podria parecer inofensivo, pero seria una via para retirar del tramite una solicitud ya
--    registrada sin que nadie mas la vea, y el tramite completo -incluida la decision de NO
--    proceder- es lo que queda como evidencia. Si el propietario prefiere permitir el autorrechazo,
--    el cambio es mover esta comprobacion dentro de la rama de aprobacion.
--
--    LA LIBERACION DE CUARENTENA QUEDA EXENTA, por la decision ya tomada en el Paso 13: el
--    responsable tecnico debe poder proponer y aprobar la liberacion el mismo, porque la regla exige
--    SU aprobacion y no la de dos personas distintas (ver el encabezado de
--    0020_solicitar_liberacion_cuarentena.sql). La exencion es por TIPO, no por rol, de modo que la
--    separacion de funciones de las bajas no se puede eludir pidiendo una liberacion.
--
-- 2. EL SENTIDO DEL AJUSTE SE LEE DE SU COLUMNA Y NO DEL SIGNO DE LA CANTIDAD (decision D2,
--    migracion 0036). La columna sentido es obligatoria en el ajuste y la restriccion
--    ck_solicitud_sentido_por_tipo lo garantiza, de modo que aqui no hay que suponer nada. La
--    migracion 0036 relleno el sentido de las solicitudes anteriores con el mismo criterio del signo
--    que entonces regia, de modo que una solicitud vieja produce exactamente el mismo movimiento que
--    producia antes. La magnitud se toma siempre en valor absoluto, que es lo que la restriccion
--    chk_movimiento_cantidad_positiva del kardex exige.
-- =======================================================================================

create or replace function public.decidir_solicitud(p_consecutivo text, p_datos jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_aprobar boolean;
  v_observacion text;
  v_motivo_rechazo text;
  v_sol solicitud_aprobacion%rowtype;
  v_doc text;
  v_destino text;
  v_tipo_destino tipo_almacen;
  v_tipo_doc tipo_documento;
  v_clase clase_movimiento;
  v_signo signo_movimiento;
  v_magnitud numeric;
  v_vencimiento date;
  v_saldo numeric;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('solicitudes', 'decidir');

  v_aprobar := (p_datos ->> 'aprobar')::boolean;
  v_observacion := nullif(btrim(p_datos ->> 'observacion_decision'), '');
  v_motivo_rechazo := nullif(btrim(p_datos ->> 'motivo_rechazo'), '');
  if v_aprobar is null then
    raise exception 'Indique si la solicitud se aprueba o se rechaza.' using errcode = 'MDVAL';
  end if;

  -- Se carga la solicitud con bloqueo para que dos decisiones simultaneas no la procesen dos
  -- veces. Debe existir y estar pendiente.
  select * into v_sol from solicitud_aprobacion where consecutivo = p_consecutivo for update;
  if not found then
    raise exception 'No existe la solicitud %.', p_consecutivo using errcode = 'MDVAL';
  end if;
  if v_sol.estado <> 'pendiente' then
    raise exception 'La solicitud % ya fue decidida y esta en estado %. No se puede volver a '
      'decidir.', p_consecutivo, v_sol.estado using errcode = 'MDR13';
  end if;

  -- -------------------------------------------------------------------------------------
  -- APROBACION DUAL: DOS PERSONAS (decision D3). Ver el punto 1 de la nota del encabezado.
  -- -------------------------------------------------------------------------------------
  -- La exencion de la liberacion de cuarentena es por TIPO y no por rol, de modo que la separacion
  -- de funciones de las bajas no se puede eludir pidiendo una liberacion.
  if v_sol.tipo <> 'liberacion_cuarentena' and v_sol.solicitante_id = v_usuario then
    raise exception 'La solicitud % la registró usted mismo y la aprobación dual exige que la '
      'decida otra persona con la facultad de decidir. Pida al responsable técnico o al '
      'superadministrador que la revise.', p_consecutivo using errcode = 'MDDUA';
  end if;

  -- -------------------------------------------------------------------------------------
  -- Rechazo. Exige motivo del rechazo. No toca el inventario; solo archiva la solicitud.
  -- -------------------------------------------------------------------------------------
  if not v_aprobar then
    if v_motivo_rechazo is null then
      raise exception 'Para rechazar la solicitud registre el motivo del rechazo.'
        using errcode = 'MDVAL';
    end if;
    update solicitud_aprobacion set
      estado = 'rechazada',
      decisor_id = v_usuario,
      fecha_decision = now(),
      motivo_rechazo = v_motivo_rechazo,
      observacion_decision = v_observacion
    where consecutivo = p_consecutivo;

    perform public.registrar_bitacora(
      'decidir_solicitud', 'solicitud_aprobacion', p_consecutivo,
      jsonb_build_object('decision', 'rechazada'));
    return p_consecutivo;
  end if;

  -- -------------------------------------------------------------------------------------
  -- Aprobacion de una LIBERACION DE CUARENTENA (Paso 13, M08).
  -- -------------------------------------------------------------------------------------
  -- Es el camino por el que la liberacion exige la aprobacion del responsable tecnico: la solicitud
  -- no toco el inventario y es ESTA aprobacion la que ejecuta el traslado de la cuarentena al
  -- almacen general, dejando el lote despachable.
  if v_sol.tipo = 'liberacion_cuarentena' then
    -- El almacen de destino lo aporta QUIEN DECIDE, porque solicitud_aprobacion no tiene columna
    -- para el: quien solicita senala el lote retenido, quien aprueba decide a que almacen general
    -- vuelve. Se valida aqui de forma explicita -que venga, que exista, que este activo, que sea de
    -- tipo general y que no sea otro almacen de cuarentena- para poder dar un mensaje util; la
    -- ejecucion lo vuelve a validar por su cuenta, de modo que la barrera no depende de esta rama.
    v_destino := nullif(btrim(p_datos ->> 'almacen_destino'), '');
    if v_destino is null then
      raise exception 'Para aprobar la liberación indique el almacén general al que entra el '
        'producto liberado.' using errcode = 'MDVAL';
    end if;
    v_tipo_destino := public.tipo_de_almacen_activo(v_destino);
    if v_tipo_destino = 'cuarentena' then
      raise exception 'El almacén % es de cuarentena: liberar hacia otra cuarentena no libera nada. '
        'Indique un almacén general.', v_destino using errcode = 'MDR12';
    end if;
    if v_tipo_destino <> 'general' then
      raise exception 'La liberación solo entra a un almacén general, que es donde el producto queda '
        'disponible para despacho. El almacén % no es general.', v_destino using errcode = 'MDR12';
    end if;

    -- Se archiva la solicitud ANTES de ejecutar, para levantar el bloqueo que ella misma impone
    -- sobre el lote (ver el encabezado). Si la ejecucion falla, toda la transaccion se revierte y la
    -- solicitud vuelve a quedar pendiente: no hay estado intermedio posible.
    update solicitud_aprobacion set
      estado = 'aprobada',
      decisor_id = v_usuario,
      fecha_decision = now(),
      observacion_decision = v_observacion
    where consecutivo = p_consecutivo;

    -- La escritura la hace liberar_cuarentena, que desde el cierre del asunto P38 es una funcion
    -- CERRADA a la API y solo invocable desde aqui. Conserva su propia verificacion del permiso
    -- cuarentena/liberar como defensa en profundidad, de modo que quien decide una liberacion
    -- necesita las dos facultades; su encabezado explica la consecuencia al editar la matriz.
    v_doc := public.liberar_cuarentena(
      jsonb_build_object(
        'almacen_origen', v_sol.almacen_codigo,
        'almacen_destino', v_destino),
      jsonb_build_array(jsonb_build_object(
        'producto_codigo', v_sol.producto_codigo,
        'lote', v_sol.lote,
        'cantidad', abs(v_sol.cantidad)))
    );

    update solicitud_aprobacion set documento_generado = v_doc
      where consecutivo = p_consecutivo;

    perform public.registrar_bitacora(
      'decidir_solicitud', 'solicitud_aprobacion', p_consecutivo,
      jsonb_build_object('decision', 'aprobada', 'tipo', 'liberacion_cuarentena',
                         'documento', v_doc, 'destino', v_destino));
    return v_doc;
  end if;

  -- -------------------------------------------------------------------------------------
  -- Aprobacion de una baja o un ajuste. Genera el documento y el movimiento que afecta la
  -- existencia.
  -- -------------------------------------------------------------------------------------
  -- Sentido y magnitud del movimiento. La baja siempre resta. El ajuste toma su direccion de la
  -- columna `sentido` de la solicitud (migracion 0036) y no del signo de la cantidad, que es como se
  -- expresaba antes. En el kardex la cantidad es SIEMPRE positiva, por la restriccion
  -- chk_movimiento_cantidad_positiva: el sentido lo lleva la columna signo.
  if v_sol.tipo in ('baja_vencimiento', 'baja_deterioro') then
    v_tipo_doc := 'baja';
    v_clase := 'baja';
    v_signo := 'salida';
    v_magnitud := abs(v_sol.cantidad);
  else
    v_tipo_doc := 'ajuste';
    v_clase := 'ajuste';
    -- El sentido se lee de SU COLUMNA (migracion 0036), no del signo de la cantidad. Ver el punto 2
    -- de la nota del encabezado. La restriccion ck_solicitud_sentido_por_tipo garantiza que en un
    -- ajuste la columna trae 'entrada' o 'salida' y nunca nulo, de modo que esta comprobacion no
    -- deberia disparar nunca: existe para que, si esa restriccion se retirara alguna vez, la funcion
    -- falle EN VOZ ALTA en lugar de adivinar un sentido o de escribir un movimiento sin signo.
    --
    -- EL "is null" VA APARTE Y NO ES REDUNDANTE. En la logica de tres valores de SQL,
    -- `null not in ('entrada','salida')` no vale verdadero: vale NULO, de modo que un `if` que solo
    -- preguntara por el "not in" NO entraria y la funcion seguiria con el signo en nulo hasta chocar
    -- contra la restriccion de no nulo del kardex, con un mensaje que no explica nada.
    if v_sol.sentido is null or v_sol.sentido not in ('entrada', 'salida') then
      raise exception 'La solicitud de ajuste % no declara un sentido válido ("%"). No se puede '
        'decidir sin saber si la corrección suma o resta existencia.',
        p_consecutivo, coalesce(v_sol.sentido, 'ninguno') using errcode = 'MDVAL';
    end if;
    v_signo := v_sol.sentido::signo_movimiento;
    v_magnitud := abs(v_sol.cantidad);
  end if;

  perform public.bloquear_saldo(v_sol.producto_codigo, v_sol.lote, v_sol.almacen_codigo);
  v_vencimiento := public.vencimiento_de_lote(
    v_sol.producto_codigo, v_sol.lote, v_sol.almacen_codigo);

  -- EL AJUSTE DE ENTRADA EXIGE QUE EL BALDE EXISTA EN EL KARDEX, Y SE VUELVE A EXIGIR AQUI. La
  -- solicitud ya lo comprobo, y se repite por la misma razon por la que se repite el saldo: entre la
  -- solicitud y la decision pueden pasar dias. El motivo de fondo esta explicado en
  -- 0010_solicitar_baja_o_ajuste.sql: aprobar una entrada sobre un lote que el sistema no ha visto
  -- nunca crearia inventario con vencimiento NULO y sin registro sanitario, y un lote sin fecha de
  -- vencimiento queda fuera del bloqueo de la regla innegociable 3. Esta es la barrera del momento
  -- de ESCRIBIR, que es la que de verdad protege.
  -- Los movimientos se cuentan VIVOS: se descartan los de clase reversion y los de documentos
  -- anulados, que es lo mismo que descarta vencimiento_de_lote. Un balde cuyos unicos movimientos
  -- vengan de una recepcion ANULADA no tiene fecha de vencimiento recuperable, y aprobar una entrada
  -- sobre el escribiria existencia sin fecha, fuera del bloqueo de la regla innegociable 3. El
  -- encabezado de 0010_solicitar_baja_o_ajuste.sql lo explica con el caso completo.
  -- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10). La misma condicion que comprueba
  -- solicitar_baja_o_ajuste, y por eso pasa a invocar el predicado comun
  -- interno.balde_con_historia_viva (migracion 0041) en lugar de repetir la consulta. El cuerpo es
  -- exactamente el que habia; lo que se elimina es la tercera copia que el Paso 15 iba a crear.
  if v_signo = 'entrada'
     and not interno.balde_con_historia_viva(
           v_sol.producto_codigo, v_sol.lote, v_sol.almacen_codigo) then
    raise exception 'El lote % del producto % no existe en el kardex del almacén %: no hay existencia '
      'que corregir. Un ajuste de entrada corrige la cantidad de un lote que el sistema ya conoce; '
      'para ingresar un lote nuevo se usa la recepción.',
      coalesce(v_sol.lote, 'sin lote'), v_sol.producto_codigo, v_sol.almacen_codigo
      using errcode = 'MDVAL';
  end if;

  -- R8. Si el movimiento resta, el saldo vigente debe alcanzar. Se calcula con el bloqueo tomado.
  if v_signo = 'salida' then
    v_saldo := public.saldo_de(v_sol.producto_codigo, v_sol.lote, v_sol.almacen_codigo);
    if v_magnitud > v_saldo then
      raise exception 'El saldo disponible del lote % en el almacen % es de %. No es posible '
        'retirar %.', v_sol.lote, v_sol.almacen_codigo, v_saldo, v_magnitud using errcode = 'MDR08';
    end if;
  end if;

  v_doc := public.siguiente_consecutivo(case when v_tipo_doc = 'baja' then 'baja' else 'ajuste' end);
  insert into documento (
    consecutivo, tipo, fecha_documento, almacen_origen, almacen_destino,
    estado, justificacion, usuario_id, creado_por
  ) values (
    -- La fecha del documento es hoy EN LA INSTITUCION (asunto P27, migracion 0029).
    v_doc, v_tipo_doc, public.hoy_institucional(),
    case when v_signo = 'salida' then v_sol.almacen_codigo end,
    case when v_signo = 'entrada' then v_sol.almacen_codigo end,
    'cerrada', v_sol.motivo, v_usuario, v_usuario
  );

  insert into documento_linea (
    documento_consecutivo, numero_linea, producto_codigo, lote, fecha_vencimiento,
    cantidad_solicitada, cantidad_recibida, almacen_destino, observaciones, creado_por
  ) values (
    v_doc, 1, v_sol.producto_codigo, v_sol.lote, v_vencimiento,
    v_magnitud, v_magnitud, v_sol.almacen_codigo, v_sol.motivo, v_usuario
  );

  insert into movimiento_kardex (
    documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
    signo, cantidad, clase, usuario_id, creado_por
  ) values (
    v_doc, v_sol.producto_codigo, v_sol.lote, v_vencimiento, v_sol.almacen_codigo,
    v_signo, v_magnitud, v_clase, v_usuario, v_usuario
  );

  update solicitud_aprobacion set
    estado = 'aprobada',
    decisor_id = v_usuario,
    fecha_decision = now(),
    observacion_decision = v_observacion,
    documento_generado = v_doc
  where consecutivo = p_consecutivo;

  perform public.registrar_bitacora(
    'decidir_solicitud', 'solicitud_aprobacion', p_consecutivo,
    jsonb_build_object('decision', 'aprobada', 'documento', v_doc, 'tipo', v_tipo_doc));

  return v_doc;
end;
$$;

grant execute on function public.decidir_solicitud(text, jsonb) to authenticated;
