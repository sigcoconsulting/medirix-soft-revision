-- Funciones, archivo 0008. registrar_traslado.
--
-- Escribe un traslado entre almacenes: por cada linea genera dos movimientos, una salida del
-- almacen de origen y una entrada al de destino, bajo un mismo documento, en una sola
-- transaccion. El saldo institucional total no cambia; se mueve de un almacen a otro.
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (traslados y cuarentena, M08). Esta funcion existia
-- desde el Paso 4 y se CORRIGE aqui, no se construye de cero. Dos cambios de fondo, los dos por
-- decision expresa del propietario al abrir el paso, y los dos anotados porque la conversacion que
-- los origino se borra al cerrar el paso:
--
--   1. YA NO SE PROHIBE TRASLADAR HACIA CUARENTENA, y la prohibicion anterior era un defecto. La
--      ficha docs/modulos/M08_traslados_cuarentena.md dice textualmente que "el producto llega a
--      cuarentena por dos vias: no conformidad tecnica en recepcion, o TRASLADO POSTERIOR por alerta
--      sanitaria o recall del proveedor". La version del Paso 4 cerraba esa segunda via, con lo cual
--      un lote sobre el que llegaba una alerta del Invima no tenia forma de retirarse del inventario
--      disponible: el sistema obligaba a dejarlo despachable. Es la decision D7 de la orden de etapa
--      y cierra ademas la mitad del asunto P23 que estaba diferida a este paso (el lote cuyo
--      registro sanitario perdio vigencia ahora se puede retener, con su motivo a la vista).
--
--   2. LA ASIMETRIA DE LA CUARENTENA QUEDA EXPLICITA. Entrar a cuarentena por traslado es legitimo;
--      SALIR de cuarentena por traslado ordinario no lo es, y se rechaza con el codigo nuevo MDCUA.
--      Las unicas salidas de cuarentena son la liberacion aprobada (liberar_cuarentena, que ejecuta
--      la decision del responsable tecnico), la devolucion al proveedor
--      (registrar_devolucion_proveedor) y la baja por aprobacion dual. No es una restriccion
--      arbitraria: si un traslado ordinario pudiera sacar de cuarentena, cualquier auxiliar
--      devolveria al almacen general un lote retenido y la retencion no significaria nada.
--
-- Reglas que impone, todas en la base y no en la pantalla (CLAUDE.md, numeral critico 4):
--   R3   no se traslada un lote vencido, SALVO hacia un almacen de cuarentena. La excepcion es la
--        decision D6 y tiene un motivo concreto: llevar un lote vencido a cuarentena no es
--        distribuirlo, es retirarlo del inventario disponible, que es precisamente lo que la regla
--        innegociable 3 persigue. Si tambien se prohibiera, el lote vencido quedaria atrapado en el
--        almacen general hasta que alguien tramitara su baja, despachable para cualquier descuido.
--        Hacia un almacen general o un subalmacen de area si es distribucion y se rechaza (MDR03).
--   R8   no se permite saldo negativo en el origen: el saldo se calcula con bloqueo del balde dentro
--        de la transaccion, antes de insertar.
--   R12  un traslado ordinario no sale de cuarentena (MDCUA).
--   R13  un lote con una solicitud de aprobacion pendiente queda bloqueado (MDBLQ). La comprobacion
--        es generica contra la tabla de aprobacion y no mira el tipo de solicitud (decision D8), de
--        modo que el Paso 14 la hereda sin tocarla.
--   R4   la marca temporal de los dos movimientos la fija el reloj de la base, no el cliente.
--
-- EL ORDEN DE LOS DOS MOVIMIENTOS ES SALIDA Y DESPUES ENTRADA, y no es indiferente (decision D12).
-- fecha_hora toma el reloj de la base al abrir la transaccion y es CONSTANTE durante toda ella, de
-- modo que los dos movimientos nacen con el MISMO instante y lo unico que los desempata es el id de
-- insercion. El orden estable del kardex es (fecha_hora, id), como fija la migracion 0013 y demuestra
-- la prueba M06-4: insertando primero la salida, el saldo acumulado del origen baja y luego sube el
-- del destino, que es el orden real del hecho. Insertar al reves mostraria en el kardex del destino
-- una entrada anterior a la salida que la origino.
--
-- Cabecera (p_cabecera):
--   almacen_origen   (obligatorio) codigo del almacen que entrega.
--   almacen_destino  (obligatorio) codigo del almacen que recibe; distinto del origen.
--   fecha_documento  (opcional) fecha del traslado; por defecto hoy_institucional().
--   justificacion    (opcional) motivo escrito del traslado, tal como lo captura la maqueta.
--   motivo_retencion (obligatorio SOLO si el destino es de tipo cuarentena) causa acotada de la
--                    retencion; valores en la migracion 0034. Se rechaza si el destino NO es
--                    cuarentena, porque entonces no hay retencion que motivar.
--                    SE RECIBE UNA SOLA VEZ EN LA CABECERA Y SE ESCRIBE EN TODAS LAS LINEAS. La
--                    columna vive en documento_linea, no en la cabecera (migracion 0034 explica por
--                    que), pero un traslado a cuarentena responde a UN hecho -una alerta, un recall,
--                    un registro que perdio vigencia- y preguntarlo lote por lote seria pedirle al
--                    operario que repita el mismo dato. El almacen de destino es uno solo para todo
--                    el documento, de modo que todas sus lineas comparten necesariamente el motivo.
-- Linea (p_lineas[]): producto_codigo, lote, cantidad (unidad base). Devuelve el consecutivo.

create or replace function public.registrar_traslado(p_cabecera jsonb, p_lineas jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_consecutivo text;
  v_origen text;
  v_destino text;
  v_tipo_origen tipo_almacen;
  v_tipo_destino tipo_almacen;
  v_motivo_retencion text;
  v_justificacion text;
  v_linea jsonb;
  v_num int := 0;
  v_producto text;
  v_lote text;
  v_cantidad numeric;
  v_vencimiento date;
  v_saldo numeric;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('traslados', 'crear');

  v_origen := p_cabecera ->> 'almacen_origen';
  v_destino := p_cabecera ->> 'almacen_destino';
  if v_origen is null or v_destino is null then
    raise exception 'Indique el almacén de origen y el de destino.' using errcode = 'MDVAL';
  end if;
  if v_origen = v_destino then
    raise exception 'El origen y el destino del traslado no pueden ser el mismo almacén. Elija un '
      'destino distinto.' using errcode = 'MDVAL';
  end if;

  -- Existencia Y estado activo de los dos almacenes, en un solo lugar (ver tipo_de_almacen_activo
  -- en funciones/0001). Un almacen dado de baja no admite movimientos.
  v_tipo_origen := public.tipo_de_almacen_activo(v_origen);
  v_tipo_destino := public.tipo_de_almacen_activo(v_destino);

  -- R12. Un traslado ordinario NO sale de cuarentena. Hacia cuarentena si entra (decision D7).
  if v_tipo_origen = 'cuarentena' then
    raise exception 'El almacén % es de cuarentena: de allí no se sale con un traslado ordinario. '
      'Libere el lote con aprobación del responsable técnico, devuélvalo al proveedor o solicite su '
      'baja.', v_origen using errcode = 'MDCUA';
  end if;

  -- Motivo acotado de la retencion. Obligatorio cuando el destino es cuarentena, prohibido cuando
  -- no lo es. Aqui se exige la PRESENCIA para dar un mensaje claro; la lista de valores la impone la
  -- restriccion ck_motivo_retencion_valores de documento_linea y la obligatoriedad la impone, de
  -- forma independiente de esta funcion, el disparador trg_validar_motivo_retencion_linea (migracion
  -- 0034). Que la comprobacion este en los dos sitios es deliberado: la funcion da el mensaje util,
  -- el disparador es la barrera que ninguna ruta de escritura puede eludir.
  v_motivo_retencion := nullif(btrim(p_cabecera ->> 'motivo_retencion'), '');
  if v_tipo_destino = 'cuarentena' then
    if v_motivo_retencion is null then
      raise exception 'El destino % es un almacén de cuarentena: indique el motivo de la retención '
        '(no conformidad técnica, alerta sanitaria, recall del proveedor, registro sanitario no '
        'vigente u otro).', v_destino using errcode = 'MDVAL';
    end if;
  elsif v_motivo_retencion is not null then
    raise exception 'El motivo de retención solo se registra cuando el destino es un almacén de '
      'cuarentena. El almacén % no lo es.', v_destino using errcode = 'MDVAL';
  end if;

  v_justificacion := nullif(btrim(p_cabecera ->> 'justificacion'), '');

  if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El traslado no tiene líneas. Agregue al menos un lote.' using errcode = 'MDVAL';
  end if;

  v_consecutivo := public.siguiente_consecutivo('traslado');
  insert into documento (
    consecutivo, tipo, fecha_documento, almacen_origen, almacen_destino,
    estado, justificacion, usuario_id, creado_por
  ) values (
    v_consecutivo, 'traslado',
    -- Si el operario no indica la fecha, es hoy EN LA INSTITUCION (asunto P27, migracion 0029).
    coalesce((p_cabecera ->> 'fecha_documento')::date, public.hoy_institucional()),
    v_origen, v_destino, 'cerrada', v_justificacion, v_usuario, v_usuario
  );

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_num := v_num + 1;
    v_producto := v_linea ->> 'producto_codigo';
    v_lote := nullif(btrim(v_linea ->> 'lote'), '');
    v_cantidad := (v_linea ->> 'cantidad')::numeric;

    if v_producto is null then
      raise exception 'La línea % no indica el producto a trasladar.', v_num using errcode = 'MDVAL';
    end if;
    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'La línea % debe tener una cantidad positiva.', v_num using errcode = 'MDVAL';
    end if;

    -- Bloqueo del balde para serializar movimientos simultaneos del mismo lote (regla R8).
    perform public.bloquear_saldo(v_producto, v_lote, v_origen);

    -- R3. El vencimiento se toma del kardex (dato congelado del lote), no de lo que envie el
    -- cliente, y se evalua contra HOY EN LA INSTITUCION, que resuelve hoy_institucional() con la
    -- zona declarada en configuracion y no current_date con la zona del servidor (asunto P27,
    -- migracion 0029). La excepcion del destino en cuarentena es la decision D6: retirar del
    -- inventario disponible un lote vencido no es distribuirlo.
    v_vencimiento := public.vencimiento_de_lote(v_producto, v_lote, v_origen);
    if v_vencimiento is not null
       and v_vencimiento <= public.hoy_institucional()
       and v_tipo_destino <> 'cuarentena' then
      raise exception 'El lote % del producto % venció el % y no puede trasladarse a un almacén que '
        'lo deje disponible. Trasládelo a cuarentena o solicite su baja.',
        v_lote, v_producto, to_char(v_vencimiento, 'DD/MM/YYYY')
        using errcode = 'MDR03';
    end if;

    -- R13. Lote bloqueado por una solicitud pendiente. Generica por tipo de solicitud (decision D8).
    if public.lote_bloqueado_por_solicitud(v_producto, v_lote, v_origen) then
      raise exception 'El lote % del producto % tiene una solicitud pendiente de decisión y está '
        'bloqueado. Espere la decisión o solicite su retiro.', v_lote, v_producto
        using errcode = 'MDBLQ';
    end if;

    -- R8. Saldo suficiente en el origen. Se calcula con el bloqueo ya tomado.
    v_saldo := public.saldo_de(v_producto, v_lote, v_origen);
    if v_cantidad > v_saldo then
      raise exception 'El saldo disponible del lote % en el almacén % es de %. No es posible '
        'trasladar %.', v_lote, v_origen, v_saldo, v_cantidad using errcode = 'MDR08';
    end if;

    -- El motivo acotado, preguntado una vez en la cabecera, se escribe en CADA linea, que es donde
    -- vive la columna (migracion 0034). Es nulo cuando el destino no es cuarentena.
    insert into documento_linea (
      documento_consecutivo, numero_linea, producto_codigo, lote, fecha_vencimiento,
      cantidad_solicitada, cantidad_recibida, almacen_destino, motivo_retencion, creado_por
    ) values (
      v_consecutivo, v_num, v_producto, v_lote, v_vencimiento,
      v_cantidad, v_cantidad, v_destino, v_motivo_retencion, v_usuario
    );

    -- Salida del origen y DESPUES entrada al destino, misma cantidad y mismo vencimiento congelado.
    -- El orden de insercion es el que desempata el kardex (decision D12; ver el encabezado).
    insert into movimiento_kardex (
      documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
      signo, cantidad, clase, usuario_id, creado_por
    ) values
      (v_consecutivo, v_producto, v_lote, v_vencimiento, v_origen,
       'salida', v_cantidad, 'traslado', v_usuario, v_usuario);
    insert into movimiento_kardex (
      documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
      signo, cantidad, clase, usuario_id, creado_por
    ) values
      (v_consecutivo, v_producto, v_lote, v_vencimiento, v_destino,
       'entrada', v_cantidad, 'traslado', v_usuario, v_usuario);
  end loop;

  perform public.registrar_bitacora(
    'registrar_traslado', 'documento', v_consecutivo,
    jsonb_build_object('lineas', v_num, 'origen', v_origen, 'destino', v_destino,
                       'motivo_retencion', v_motivo_retencion));

  return v_consecutivo;
end;
$$;

grant execute on function public.registrar_traslado(jsonb, jsonb) to authenticated;
