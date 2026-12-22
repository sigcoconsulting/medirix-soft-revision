-- Funciones, archivo 0006. registrar_recepcion.
--
-- Graba el acta de recepcion, sus lineas y los movimientos de entrada en una sola transaccion
-- (Pieza 2 de docs/05). Si cualquier paso falla, no queda nada escrito. Recibe la cabecera y el
-- arreglo de lineas como jsonb.
--
-- Cabecera (p_cabecera): proveedor_id, numero_factura (obligatorio, regla R2), numero_remision,
-- fecha_remision (opcional), almacen_destino (almacen general al que entra la mercancia conforme),
-- fecha_documento (opcional, puede ser anterior a hoy, regla R20), orden_pedido_ref (opcional,
-- regla R14), es_apertura (opcional; si es verdadero el movimiento se marca con clase apertura,
-- regla R18).
--
-- Linea (cada elemento de p_lineas): producto_codigo, lote, fecha_fabricacion,
-- fecha_vencimiento, registro_sanitario_id, cantidad_solicitada, cantidad_recibida (en unidad
-- base), cumple_administrativa, cumple_tecnica, observaciones.
--
-- Reglas que impone: R2 factura obligatoria; P24 proveedor no aprobado se rechaza; R1 campos de
-- linea segun categoria (lote siempre, vencimiento salvo insumo -donde ademas NO se admite-,
-- registro sanitario salvo insumo); R10 el acta nace cerrada y los lotes quedan disponibles de
-- inmediato; R11 la linea que no cumple la verificacion tecnica entra a cuarentena y no al
-- general, y exige el motivo escrito en observaciones; R4 la marca temporal y el responsable los
-- fija el servidor. Devuelve el consecutivo.
--
-- NOTA DE IMPLEMENTACION. 2026-11-02. Paso 10 (recepcion, M05). Tres cambios sobre la version del
-- Paso 4, todos por decision expresa del propietario. Se anotan aqui de forma autosuficiente
-- porque la conversacion que los origino se borra al cerrar el paso.
--
--   1. ESTA FUNCION YA NO ESCRIBE EL ESTADO DE LA ORDEN DE PEDIDO (asunto P18 de docs/13). Antes,
--      al terminar, marcaba la orden referenciada como 'parcial' o 'cerrada'. Desde la migracion
--      0023 ese estado NO se almacena: lo deriva la vista vw_orden_pedido comparando lo solicitado
--      con lo recibido. Mantener la escritura dejaba dos fuentes del mismo dato, que es justo lo
--      que prohibe la regla innegociable 7. Se retiro la escritura y con ella el acumulador de
--      faltante, que no tenia otro uso. El faltante lo sigue viendo el operario: la pantalla lo
--      advierte nombrando la orden, y la orden permanece abierta porque la vista la deriva asi.
--
--   2. REGISTRO SANITARIO POR LOTE RECIBIDO. La matriz de aplicabilidad
--      (src/dominio/aplicabilidad.matriz.json) lo declara obligatorio para medicamento, dispositivo
--      medico y reactivo de diagnostico, y opcional para insumo. Hasta el Paso 8 esa obligatoriedad
--      se exigia solo al CREAR el producto; aqui se exige ademas al RECIBIR, porque el registro que
--      ampara un lote concreto es el dato que pide el soporte de la recepcion, y porque un producto
--      puede tener varios registros a lo largo del tiempo. Se exige tambien que el registro elegido
--      PERTENEZCA al producto de la linea: sin esa comprobacion se podria amparar un lote con el
--      registro de otro producto.
--
--   3. UN AMPARO NO VIGENTE SE DEJA CONSTANCIADO, NO SE BLOQUEA. Si el registro elegido esta
--      vencido -por estado o porque su fecha de vencimiento es anterior a la fecha del acta-, la
--      funcion NO rechaza la recepcion: lo anota en la bitacora, linea por linea, y deja que el
--      acta se grabe. Es instruccion expresa del propietario: el tratamiento normativo de recibir
--      un lote amparado por un registro no vigente es una regla que el debe confirmar antes de
--      convertirla en barrera, y no se inventa aqui. Queda anotado como pendiente en docs/13 a su
--      nombre. La pantalla advierte el hecho de forma visible al operario.
--
--   4. EL MOTIVO DE LA NO CONFORMIDAD TECNICA ES OBLIGATORIO (codigo MDR11). La maqueta de la
--      pantalla lo pide con una alerta cuando el operario marca "cumple tecnica = no", pero una
--      alerta de pantalla no es una barrera: quien hablara con la base directamente la saltaria. La
--      obligacion vive por tanto en esta funcion. El motivo no es papeleo: el lote queda en
--      cuarentena y es el responsable tecnico quien decide despues si se libera o se devuelve al
--      proveedor, decision que no puede tomar sin saber que se observo al recibirlo.
--
-- NOTA DE IMPLEMENTACION. 2026-11-03. UN LOTE, UNA SOLA FECHA DE VENCIMIENTO (codigo MDLOT).
-- Decision expresa del propietario al cerrar el Paso 11; cierra el asunto P30 de docs/13. Sus
-- palabras: "un lote lo define el fabricante con un solo vencimiento: que un mismo producto y un
-- mismo numero de lote lleguen con dos fechas de vencimiento distintas no es un caso legitimo, es
-- un error de digitacion". Claude habia propuesto diferirlo a M08 o M09 y tratarlo como cambio de
-- modelo -sacar fecha_vencimiento de cada movimiento-; el propietario rechazo las dos cosas: ni se
-- difiere ni se cambia el modelo, se impone como validacion en esta funcion, que es el UNICO punto
-- por el que un vencimiento entra al kardex.
--
-- QUE GRIETA CIERRA, CON PRECISION. vw_kardex (migracion 0028) agrupa por producto, lote y almacen,
-- sin el vencimiento; vw_saldo agrupa por producto, lote, almacen Y vencimiento. Mientras un lote
-- lleve una sola fecha las dos vistas coinciden; si llevara dos, el kardex mostraria un saldo
-- acumulado y la pantalla de saldos mostraria DOS filas del mismo lote que suman ese total, y el
-- semaforo de vencimiento tendria dos respuestas para el mismo lote. Con esta validacion las dos
-- vistas no pueden separarse, y no por convenio sino porque el dato divergente no entra.
--
-- POR QUE LA COMPARACION IGNORA LO ANULADO. Instruccion expresa del propietario: "ten en cuenta los
-- movimientos anulados al comparar, porque un lote corregido por anulacion dejo su movimiento
-- original a la vista y no debe bloquear la correccion". Una anulacion no borra nada (regla
-- innegociable 5): deja el movimiento original en el kardex y le agrega su inverso con clase
-- reversion, y marca el documento original como 'anulada'. De modo que, tras corregir una fecha mal
-- digitada por la via legitima, el kardex contiene para siempre la fecha equivocada. Si la
-- comparacion la mirara, el operario no podria volver a recibir ese lote con la fecha correcta: la
-- barrera que existe para impedir el error lo dejaria preso de el. Por eso se excluyen los
-- movimientos de documentos anulados y los movimientos de clase reversion (que son los que la
-- anulacion agrega, y viven en un documento propio que no esta anulado).
--
-- TAMBIEN ATRAPA EL ERROR DENTRO DE LA MISMA ACTA. La comprobacion se hace linea por linea contra el
-- kardex, y las lineas ya recorridas de esta misma acta ya estan insertadas en el kardex dentro de
-- la transaccion en curso. De modo que dos lineas de un mismo acta con el mismo lote y fechas
-- distintas se rechazan igual, sin codigo adicional.

create or replace function public.registrar_recepcion(p_cabecera jsonb, p_lineas jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_consecutivo text;
  v_fecha_documento date;
  v_almacen_destino text;
  v_cuarentena text;
  v_es_apertura boolean := coalesce((p_cabecera ->> 'es_apertura')::boolean, false);
  v_clase clase_movimiento;
  v_linea jsonb;
  v_num int := 0;
  v_producto text;
  v_categoria categoria_producto;
  v_lote text;
  v_vencimiento date;
  v_venc_registrado date;
  v_cantidad numeric;
  v_cumple_tecnica boolean;
  v_cumple_admin boolean;
  v_observaciones text;
  v_destino_linea text;
  v_motivo_linea text;
  v_registro int;
  v_rs record;
  v_amparos_no_vigentes jsonb := '[]'::jsonb;
  v_proveedor_id uuid;
  v_estado_vigencia_prov estado_vigencia_proveedor;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('recepcion', 'crear');

  -- R2. Factura obligatoria. Se verifica antes para dar un mensaje claro; la restriccion de la
  -- tabla la exige igual.
  if nullif(btrim(p_cabecera ->> 'numero_factura'), '') is null then
    raise exception 'Toda recepcion exige numero de factura. Registre la factura para continuar.'
      using errcode = 'MDR02';
  end if;

  -- P24. El proveedor, si se indica, debe existir y estar aprobado. La pantalla ofrece solo los
  -- aprobados (vista vw_proveedor_seleccionable), pero eso es comodidad, no barrera: una recepcion
  -- construida directamente contra la base con un proveedor suspendido se rechaza aqui.
  v_proveedor_id := (p_cabecera ->> 'proveedor_id')::uuid;
  if v_proveedor_id is not null then
    select estado_vigencia into v_estado_vigencia_prov
      from proveedor where id = v_proveedor_id;
    if v_estado_vigencia_prov is null then
      raise exception 'El proveedor indicado no existe.' using errcode = 'MDVAL';
    end if;
    if v_estado_vigencia_prov <> 'aprobado' then
      raise exception 'Solo se puede recibir de un proveedor aprobado. El proveedor esta en '
        'estado %. Si la recepcion es urgente, apruebe primero al proveedor.',
        v_estado_vigencia_prov using errcode = 'MDP24';
    end if;
  end if;

  v_almacen_destino := p_cabecera ->> 'almacen_destino';
  if v_almacen_destino is null then
    raise exception 'Indique el almacen de destino de la recepcion.' using errcode = 'MDVAL';
  end if;

  if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
    raise exception 'La recepcion no tiene lineas. Agregue al menos un lote.' using errcode = 'MDVAL';
  end if;

  v_clase := case when v_es_apertura then 'apertura'::clase_movimiento
                  else 'recepcion'::clase_movimiento end;
  -- Si el operario no indica la fecha del acta, es hoy EN LA INSTITUCION, resuelto con la zona
  -- horaria declarada en configuracion y no con la de la sesion del servidor (asunto P27, migracion
  -- 0029). Importa mas aqui que en otros documentos: el acta se compara con la factura, y una acta
  -- grabada de noche fechada al dia siguiente le deja al auditor una discrepancia inexplicable.
  v_fecha_documento := coalesce((p_cabecera ->> 'fecha_documento')::date, public.hoy_institucional());

  -- Cabecera del documento. El acta nace cerrada (regla R10): la mercancia ya esta fisicamente.
  v_consecutivo := public.siguiente_consecutivo('recepcion');
  insert into documento (
    consecutivo, tipo, fecha_documento, proveedor_id, almacen_destino,
    numero_factura, numero_remision, fecha_remision, orden_pedido_ref,
    estado, usuario_id, creado_por
  ) values (
    v_consecutivo, 'recepcion',
    v_fecha_documento,
    (p_cabecera ->> 'proveedor_id')::uuid,
    v_almacen_destino,
    p_cabecera ->> 'numero_factura',
    p_cabecera ->> 'numero_remision',
    (p_cabecera ->> 'fecha_remision')::date,
    nullif(btrim(p_cabecera ->> 'orden_pedido_ref'), ''),
    'cerrada', v_usuario, v_usuario
  );

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_num := v_num + 1;
    v_producto := v_linea ->> 'producto_codigo';
    v_lote := nullif(btrim(v_linea ->> 'lote'), '');
    v_vencimiento := (v_linea ->> 'fecha_vencimiento')::date;
    v_cantidad := (v_linea ->> 'cantidad_recibida')::numeric;
    v_cumple_tecnica := (v_linea ->> 'cumple_tecnica')::boolean;
    v_observaciones := v_linea ->> 'observaciones';
    v_registro := (v_linea ->> 'registro_sanitario_id')::int;
    v_cumple_admin := (v_linea ->> 'cumple_administrativa')::boolean;

    -- =============================================================================================
    -- LAS DOS MARCAS DE VERIFICACION SON OBLIGATORIAS. 2026-11-25, Paso 17A, asunto P49.
    -- =============================================================================================
    -- La ficha M05 lo dice sin matices: «Los campos Cumple Administrativa y Cumple Tecnica son de
    -- tipo Si o No». Esta funcion no lo comprobaba: escribia el valor convertido tal cual, de modo
    -- que una clave AUSENTE o nula entraba como nulo y el acta impresa salia con «Sin dato» en la
    -- columna de la verificacion. Lo encontro el propietario imprimiendo el acta de la demostracion,
    -- cuyo guion -scripts/bd-demo.mjs- enviaba cumple_tecnica y nunca cumple_administrativa.
    -- NO RESPONDER Y RESPONDER QUE NO SON HECHOS DISTINTOS, y por eso la correccion no es rellenar
    -- el dato ausente con `false`: eso afirmaria una no conformidad que nadie declaro, desviaria el
    -- lote a cuarentena por la regla R11 y exigiria un motivo escrito que no existe. Se rechaza la
    -- operacion y se pide el dato, que es lo unico que puede dar quien recibe la mercancia.
    -- LA BARRERA ESTA ADEMAS EN LA TABLA, en el disparador
    -- interno.validar_verificacion_linea_recepcion (migracion 0044), para que ninguna ruta de
    -- escritura futura pueda eludir la regla: esta comprobacion existe para dar un mensaje util al
    -- operario, no para ser la unica barrera (numeral 4 del contrato).
    if v_cumple_admin is null or v_cumple_tecnica is null then
      raise exception 'La linea % (producto %) debe declarar la verificacion administrativa y la '
        'tecnica, cada una como Si o No. Falta: %.',
        v_num, v_producto,
        concat_ws(' y ',
          case when v_cumple_admin is null then 'la administrativa' end,
          case when v_cumple_tecnica is null then 'la tecnica' end)
        using errcode = 'MDVAL';
    end if;

    select categoria into v_categoria from producto where codigo_interno = v_producto;
    if v_categoria is null then
      raise exception 'La linea % referencia un producto inexistente: %.', v_num, v_producto
        using errcode = 'MDVAL';
    end if;

    -- R1 a nivel de linea. El lote es obligatorio en toda categoria; la fecha de vencimiento lo
    -- es en todas salvo insumo, donde la matriz la declara NO APLICA y por tanto tampoco se
    -- admite con valor. La cantidad recibida debe ser positiva.
    if v_lote is null then
      raise exception 'La linea % no tiene lote. El lote es obligatorio.', v_num
        using errcode = 'MDR01';
    end if;
    if v_categoria <> 'insumo' and v_vencimiento is null then
      raise exception 'La linea % (producto %) exige fecha de vencimiento para su categoria.',
        v_num, v_producto using errcode = 'MDR01';
    end if;
    if v_categoria = 'insumo' and v_vencimiento is not null then
      raise exception 'La linea % (producto %) es un insumo: la fecha de vencimiento no aplica a '
        'su categoria.', v_num, v_producto using errcode = 'MDR01';
    end if;
    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'La linea % debe tener una cantidad recibida positiva.', v_num
        using errcode = 'MDVAL';
    end if;

    -- UN LOTE, UNA SOLA FECHA DE VENCIMIENTO (asunto P30, codigo MDLOT; ver la nota de la
    -- cabecera). Si este producto y este numero de lote ya existen en el kardex con OTRA fecha, la
    -- recepcion se rechaza nombrando la fecha ya registrada, para que el operario distinga entre
    -- haberse equivocado al escribirla y haber recibido un lote realmente distinto. Se excluye lo
    -- anulado -el documento marcado 'anulada' y los movimientos de clase reversion- para no dejar
    -- preso al operario de una fecha que ya corrigio por la via legitima. `is distinct from` y no
    -- `<>` porque un insumo lleva vencimiento nulo por regla R1 y nulo <> nulo no es verdadero:
    -- con `<>` la comparacion se evaluaria a nulo y la guarda no haria nada.
    select k.fecha_vencimiento
      into v_venc_registrado
      from movimiento_kardex k
      join documento d on d.consecutivo = k.documento_consecutivo
     where k.producto_codigo = v_producto
       and k.lote = v_lote
       and k.clase <> 'reversion'
       and d.estado <> 'anulada'
       and k.fecha_vencimiento is distinct from v_vencimiento
     order by k.id
     limit 1;
    if found then
      raise exception 'El lote % del producto % ya figura en el kardex con fecha de vencimiento %, '
        'y la linea % la trae como %. Un lote tiene una sola fecha de vencimiento: verifique si se '
        'escribio mal o si el proveedor entrego un lote distinto, que debe recibirse con su propio '
        'numero de lote.',
        v_lote, v_producto,
        coalesce(v_venc_registrado::text, 'sin fecha'), v_num,
        coalesce(v_vencimiento::text, 'sin fecha')
        using errcode = 'MDLOT';
    end if;

    -- Registro sanitario del lote recibido. Obligatorio salvo para insumo, conforme a la matriz
    -- de aplicabilidad. Cuando viene, debe pertenecer al producto de la linea.
    if v_registro is null then
      if v_categoria <> 'insumo' then
        raise exception 'La linea % (producto %) exige el registro sanitario que ampara el lote.',
          v_num, v_producto using errcode = 'MDR01';
      end if;
    else
      select id, producto_codigo, numero, estado, fecha_vencimiento
        into v_rs
        from registro_sanitario
       where id = v_registro;
      if v_rs.id is null then
        raise exception 'La linea % referencia un registro sanitario inexistente.', v_num
          using errcode = 'MDVAL';
      end if;
      if v_rs.producto_codigo <> v_producto then
        raise exception 'La linea % usa un registro sanitario que no pertenece al producto %.',
          v_num, v_producto using errcode = 'MDVAL';
      end if;
      -- Amparo no vigente: se deja constancia y se continua (ver nota 3 de la cabecera).
      if v_rs.estado = 'vencido'
         or (v_rs.fecha_vencimiento is not null and v_rs.fecha_vencimiento < v_fecha_documento) then
        v_amparos_no_vigentes := v_amparos_no_vigentes || jsonb_build_object(
          'linea', v_num, 'producto', v_producto, 'lote', v_lote,
          'registro_sanitario_id', v_rs.id, 'numero', v_rs.numero,
          'estado', v_rs.estado, 'vence', v_rs.fecha_vencimiento);
      end if;
    end if;

    -- R11. Si no cumple la verificacion tecnica, la linea va al almacen de cuarentena; si
    -- cumple, al almacen de destino de la cabecera.
    if v_cumple_tecnica is false then
      -- El motivo de la no conformidad es obligatorio. La maqueta lo exige con una alerta en la
      -- pantalla, pero esa alerta es comodidad (numeral 4 del CLAUDE.md): la barrera real vive
      -- aqui. Un lote enviado a cuarentena sin constancia escrita de por que deja al responsable
      -- tecnico sin el dato con el que debe decidir si se libera o se devuelve al proveedor.
      if nullif(btrim(v_observaciones), '') is null then
        raise exception 'La linea % (producto %, lote %) no cumple la verificacion tecnica: '
          'escriba en observaciones el motivo de la no conformidad.',
          v_num, v_producto, v_lote using errcode = 'MDR11';
      end if;
      if v_cuarentena is null then
        select codigo into v_cuarentena from almacen
          where tipo = 'cuarentena' and estado = 'activo' order by codigo limit 1;
      end if;
      if v_cuarentena is null then
        raise exception 'La linea % no cumple la verificacion tecnica pero no hay almacen de '
          'cuarentena configurado.', v_num using errcode = 'MDVAL';
      end if;
      v_destino_linea := v_cuarentena;
    else
      v_destino_linea := v_almacen_destino;
    end if;

    -- Motivo acotado de la retencion, DERIVADO y no capturado (ver la nota del insert de la linea).
    -- El caso 'otro' cubre un borde que de otro modo quedaria sin motivo y la base rechazaria: que
    -- el acta declare como almacen de destino un almacen que es DE POR SI de cuarentena, con lo cual
    -- la linea entra a cuarentena sin que haya habido incumplimiento tecnico. No se prohibe ese
    -- camino -no es tarea de este paso cerrar una via de recepcion que hoy existe- pero tampoco se
    -- deja sin declarar: el motivo concreto lo explica el campo de observaciones.
    if v_cumple_tecnica is false then
      v_motivo_linea := 'no_conformidad_tecnica';
    elsif exists (
      select 1 from almacen where codigo = v_destino_linea and tipo = 'cuarentena'
    ) then
      v_motivo_linea := 'otro';
    else
      v_motivo_linea := null;
    end if;

    -- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). La linea que se enruta a cuarentena declara
    -- ademas el MOTIVO ACOTADO de la retencion (columna motivo_retencion, migracion 0034), que en
    -- este camino es siempre 'no_conformidad_tecnica': es la causa por la que esta funcion la enruto.
    -- No es un dato que el cliente envie y no se le pregunta al operario: la funcion lo DERIVA de la
    -- decision que acaba de tomar, igual que deriva regla_aplicada en la salida. Asi la pantalla de
    -- cuarentena muestra el motivo de TODO lo retenido -lo que llego por recepcion no conforme y lo
    -- que llego por traslado- sin interpretar texto libre. El motivo escrito de la no conformidad
    -- sigue viviendo en observaciones, que esta funcion ya exige mas arriba con el codigo MDR11.
    -- El disparador trg_validar_motivo_retencion_linea de la migracion 0034 rechazaria esta linea si
    -- entrara a cuarentena sin motivo, de modo que la obligacion no depende de esta funcion.
    insert into documento_linea (
      documento_consecutivo, numero_linea, producto_codigo, lote, fecha_fabricacion,
      fecha_vencimiento, registro_sanitario_id, cantidad_solicitada, cantidad_recibida,
      cumple_administrativa, cumple_tecnica, almacen_destino, observaciones,
      motivo_retencion, creado_por
    ) values (
      v_consecutivo, v_num, v_producto, v_lote,
      (v_linea ->> 'fecha_fabricacion')::date, v_vencimiento,
      v_registro,
      (v_linea ->> 'cantidad_solicitada')::numeric, v_cantidad,
      v_cumple_admin, v_cumple_tecnica,
      v_destino_linea, v_observaciones,
      v_motivo_linea,
      v_usuario
    );

    insert into movimiento_kardex (
      documento_consecutivo, producto_codigo, lote, fecha_vencimiento, registro_sanitario_id,
      almacen_codigo, signo, cantidad, clase, usuario_id, creado_por
    ) values (
      v_consecutivo, v_producto, v_lote, v_vencimiento,
      v_registro,
      v_destino_linea, 'entrada', v_cantidad, v_clase, v_usuario, v_usuario
    );
  end loop;

  perform public.registrar_bitacora(
    'registrar_recepcion', 'documento', v_consecutivo,
    jsonb_build_object('lineas', v_num, 'almacen_destino', v_almacen_destino,
                       'apertura', v_es_apertura,
                       'amparos_no_vigentes', v_amparos_no_vigentes));

  return v_consecutivo;
end;
$$;

grant execute on function public.registrar_recepcion(jsonb, jsonb) to authenticated;
