-- Funciones, archivo 0012. grabar_toma_inventario.
--
-- Cierre de una toma de inventario fisico (modulo M10, numeral 19 y regla R18). Es la unica de las
-- cinco funciones del modulo que toca el kardex: en una sola transaccion cierra la toma, crea un
-- documento propio de tipo toma_inventario con su consecutivo de la serie TI- y genera los
-- movimientos de ajuste que igualan la existencia del sistema al conteo fisico. Las otras cuatro
-- -iniciar, agregar una linea, registrar el conteo y cancelar- viven en el archivo 0023.
--
-- =======================================================================================
-- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (toma de inventario fisico, M10). Esta funcion existia
-- desde el Paso 4 y se REESCRIBE para el ciclo de vida que las decisiones D1 a D6 de la orden de
-- etapa -que son del PROPIETARIO- establecen. Se deja anotado de forma autosuficiente porque la
-- conversacion que lo origino se borra al cerrar el paso.
--
-- QUE CAMBIA RESPECTO DE LA VERSION DEL PASO 4, Y POR QUE:
--
--   1. RECIBE EL IDENTIFICADOR INTERNO DE LA TOMA (bigint) Y NO UN CONSECUTIVO (text). Una toma
--      abierta ya no tiene consecutivo: la serie TI- se asigna aqui, al grabar (decision D1). Como
--      el tipo del parametro cambia, `create or replace` no basta -crearia una SEGUNDA funcion
--      sobrecargada y dejaria la vieja viva, invocable y abierta a la API-, de modo que el archivo
--      empieza eliminando la firma anterior. Es la cara menos conocida de la restriccion 1 del motor
--      anotada en CLAUDE.md: no cambiar el tipo de retorno, pero tampoco el de los argumentos.
--
--   2. EXIGE toma_inventario/cerrar Y NO toma_inventario/crear. Es el asunto P6 y la decision D5:
--      capturar el conteo es trabajo de piso del auxiliar; grabar genera los ajustes que modifican
--      el inventario SIN aprobacion dual, y el numeral 19 asigna al lider la aprobacion de la toma
--      fisica, no su ejecucion.
--
--   3. EL AJUSTE SE CALCULA CONTRA EL SALDO VIGENTE, NO CONTRA LA FOTOGRAFIA (decision D3). La
--      version anterior hacia `conteo - saldo_teorico`, y con eso el saldo final NO queda igual al
--      conteo si hubo cualquier movimiento durante la toma: queda igual al conteo mas el movimiento.
--      Ahora el ajuste es `conteo - saldo_de(balde)` en el instante de grabar, que es lo unico que
--      cumple el criterio 3 de la ficha ("el saldo del sistema queda exactamente igual al conteo").
--      La diferencia contra la fotografia se guarda igual, porque es la cifra que el operario vio y
--      firmo; cuando no hubo movimiento las dos coinciden, y guardar ambas permite demostrarlo.
--
--   4. RECHAZA LO QUE ANTES DEJABA PASAR EN SILENCIO. La version anterior OMITIA las lineas sin
--      conteo y grababa el resto, de modo que una toma a medio contar producia un documento que
--      parecia completo. Ahora hay cuatro rechazos, y cada uno existe por un motivo distinto:
--      lineas pendientes (MDVAL), balde con tramite de aprobacion pendiente (MDBLQ), linea
--      desactualizada por un movimiento durante la toma (MDTOM, codigo nuevo de este paso) y toma
--      sin ninguna linea (MDVAL).
--
-- EL ORDEN DE LOS RECHAZOS NO ES CASUAL: todos ocurren ANTES de pedir el consecutivo. Con el
-- contador transaccional del Paso 7 (asunto P16) un rechazo posterior tambien devolveria el numero
-- al revertirse la transaccion, de modo que no habria hueco en la serie; validar antes es, aun asi,
-- lo que hace que la funcion no tenga que confiar en esa garantia.
--
-- ESTOS AJUSTES NO PASAN POR APROBACION DUAL (decision D6, regla R13 "Excepcion"). El conteo fisico
-- firmado es el soporte documental y la toma queda registrada como documento con consecutivo propio,
-- responsable, fecha y detalle de diferencias, que es lo que el numeral 19 exige. Por eso aqui no
-- hay ni solicitud ni MDDUA. Lo demuestra la prueba M09-11, que comprueba que no se crea ninguna
-- solicitud, y lo distingue en el kardex el TIPO del documento: toma_inventario y no ajuste.
--
-- SOBRE EL RECHAZO POR TRAMITE PENDIENTE, UNA OBSERVACION PARA EL PROPIETARIO. La decision D4 dice
-- "si algun balde de la toma tiene una solicitud de baja, ajuste o liberacion pendiente", y asi esta
-- implementado: cualquier balde de la toma, tenga o no diferencia. Conviene saber lo que eso implica
-- en la practica, porque no se ve leyendo la regla: la fotografia abarca TODOS los baldes del
-- almacen, de modo que UNA sola solicitud pendiente sobre cualquier lote impide grabar la toma
-- completa, incluso si la linea de ese lote se conto sin diferencia y no iba a generar movimiento
-- alguno. La razon que la decision da -que el ajuste de la toma y la decision posterior de la
-- solicitud se pisarian- solo se cumple en las lineas que SI generan ajuste. Se implementa la regla
-- literal porque es la decision del propietario y es la direccion segura, y queda anotado en
-- docs/13 que la alternativa mas estrecha -restringir el rechazo a las lineas con diferencia- esta
-- disponible si el propietario la prefiere al operar.
-- =======================================================================================
--
-- p_toma: identificador interno de la toma a cerrar. Devuelve el consecutivo del documento emitido.

-- La firma anterior, con el consecutivo de la toma como texto, se elimina. Sin este drop quedarian
-- DOS funciones con el mismo nombre: la nueva y la vieja, que seguiria abierta a la API con su grant
-- del archivo 9999 y escribiria contra columnas que la migracion 0041 ya elimino.
drop function if exists public.grabar_toma_inventario(text);

create or replace function public.grabar_toma_inventario(p_toma bigint)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_toma toma_inventario%rowtype;
  v_doc text;
  v_num int := 0;
  v_linea toma_inventario_linea%rowtype;
  v_pendientes int;
  v_total int;
  v_bloqueo record;
  v_balde record;
  v_desactualizadas text;
  v_dif_fotografia numeric;
  v_ajuste numeric;
  v_signo signo_movimiento;
  v_magnitud numeric;
  v_vencimiento date;
  v_saldo numeric;
  v_ajustes int := 0;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('toma_inventario', 'cerrar');

  -- Existe, esta en conteo, el almacen es de los suyos, y la fila queda bloqueada para que dos
  -- cierres simultaneos no la procesen dos veces (funciones/0023).
  v_toma := public.exigir_toma_operable(p_toma);

  -- -------------------------------------------------------------------------------------
  -- RECHAZO 1. Una toma sin lineas no produce documento
  -- -------------------------------------------------------------------------------------
  -- Ocurre cuando se inicia la toma de un almacen sin existencia alguna. Grabarla emitiria un
  -- documento de la serie TI- con cero movimientos, que en el historico sugiere que se conto algo.
  select count(*) into v_total from toma_inventario_linea where toma_id = p_toma;
  if v_total = 0 then
    raise exception 'La toma % no tiene ninguna línea, de modo que no hay nada que grabar. El '
      'almacén % no tenía existencia al iniciarla; si ahora la tiene, cancele esta toma e inicie '
      'otra para que la fotografía incluya esos lotes.', p_toma, v_toma.almacen_codigo
      using errcode = 'MDVAL';
  end if;

  -- -------------------------------------------------------------------------------------
  -- RECHAZO 2. No se graba con lineas pendientes de conteo (decision D4)
  -- -------------------------------------------------------------------------------------
  -- La version del Paso 4 las omitia y grababa el resto. Eso es lo peligroso: el documento resultante
  -- declara un arqueo del almacen cuando en realidad se contaron unos estantes y no otros, y las
  -- lineas omitidas no dejan ni rastro de que faltaban. Un conteo a medias no es un arqueo.
  -- El mensaje dice CUANTAS son, que es lo que el operario necesita para decidir si sigue contando.
  -- Recuerdese que CERO es un conteo valido: lo pendiente es lo que esta en nulo, no lo que esta en
  -- cero.
  select count(*) into v_pendientes
    from toma_inventario_linea
   where toma_id = p_toma and conteo_fisico is null;
  if v_pendientes > 0 then
    raise exception 'La toma % tiene % línea(s) pendientes de conteo de % en total, de modo que no '
      'se puede grabar. Registre el conteo de todas las líneas: si un estante está vacío, registre '
      'cero, que es un conteo válido y distinto de "pendiente de conteo".',
      p_toma, v_pendientes, v_total using errcode = 'MDVAL';
  end if;

  -- -------------------------------------------------------------------------------------
  -- EL BLOQUEO DE TODOS LOS BALDES, ANTES DE COMPROBAR CUALQUIER COSA SOBRE ELLOS
  -- -------------------------------------------------------------------------------------
  -- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. Lo agrego la auditoria de barreras del paso, que
  -- encontro que MDTOM y MDBLQ se comprobaban SIN el bloqueo del balde tomado: el bloqueo se tomaba
  -- despues, dentro del bucle que escribe los ajustes.
  --
  -- EL HUECO, CON EL CASO CONCRETO. Entre la comprobacion de MDTOM y el momento de escribir, otra
  -- transaccion confirma una salida sobre el balde X. MDTOM no la vio -no existia cuando se
  -- comprobo- y el ajuste se calcula despues contra el saldo ya disminuido. El saldo final no queda
  -- negativo y queda igual al conteo, de modo que la regla innegociable 8 no se rompe; lo que se
  -- rompe es la garantia de la decision D3: se grabo sobre un conteo que MDTOM debia haber
  -- rechazado, y si la caja ya habia salido del estante antes de contarla, el ajuste la cuenta dos
  -- veces. Lo mismo vale para MDBLQ: una solicitud creada en esa ventana queda pendiente sobre un
  -- balde que la toma acaba de ajustar, y las dos decisiones se pisan, que es justo lo que ese
  -- rechazo existe para evitar.
  --
  -- POR QUE SE TOMAN TODOS Y EN ESTE ORDEN. Se recorren las lineas ordenadas por producto, lote y
  -- almacen -el MISMO orden que usa anular_documento- para que dos operaciones que compartan baldes
  -- no se traben una contra otra. Se recorre con un bucle y no con un «perform ... from (...)»
  -- porque el orden importa y solo el bucle lo garantiza: el ORDER BY de una subconsulta no obliga
  -- al orden en que la consulta externa evalua la funcion. El bloqueo es de transaccion y se
  -- conserva hasta el final, de modo que a partir de aqui nada se mueve en estos baldes.
  for v_balde in
    select distinct l.producto_codigo, l.lote, v_toma.almacen_codigo as almacen_codigo
    from toma_inventario_linea l
    where l.toma_id = p_toma
    order by l.producto_codigo, l.lote, 3
  loop
    perform public.bloquear_saldo(
      v_balde.producto_codigo, v_balde.lote, v_balde.almacen_codigo);
  end loop;

  -- -------------------------------------------------------------------------------------
  -- RECHAZO 3. Ningun balde de la toma puede tener un tramite pendiente (decision D4)
  -- -------------------------------------------------------------------------------------
  -- POR QUE. El ajuste de la toma y la decision posterior de la solicitud se pisarian: la toma
  -- dejaria el saldo igual al conteo y, acto seguido, la aprobacion de la baja restaria otra vez
  -- sobre ese mismo saldo, de modo que el inventario quedaria por debajo de lo que el operario
  -- conto, sin que ningun documento lo explique.
  --
  -- SE DECIDE CON EL MISMO PREDICADO QUE IMPONE EL BLOQUEO en el resto del sistema
  -- (lote_bloqueado_por_solicitud, funciones/0001), y se NOMBRA la solicitud con su hermana
  -- consecutivo_solicitud_pendiente, de modo que el operario sepa cual es y a quien pedirle que la
  -- decida. La pantalla lo anticipa con baldes_bloqueados_por_solicitud (funciones/0022) y NO
  -- leyendo la tabla de solicitudes, porque esa politica deja ver a cada usuario solo las suyas y el
  -- bloqueo de otra persona seria invisible: es el defecto que costo dos hallazgos del Paso 14
  -- (numeral 17 del CLAUDE.md).
  select l.producto_codigo, l.lote,
         public.consecutivo_solicitud_pendiente(
           l.producto_codigo, l.lote, v_toma.almacen_codigo) as solicitud
    into v_bloqueo
    from toma_inventario_linea l
   where l.toma_id = p_toma
     and public.lote_bloqueado_por_solicitud(
           l.producto_codigo, l.lote, v_toma.almacen_codigo)
   order by l.id
   limit 1;
  if found then
    raise exception 'El lote % del producto % tiene la solicitud % pendiente de decisión, de modo '
      'que la toma % no se puede grabar: el ajuste del conteo y la decisión de esa solicitud se '
      'pisarían sobre la misma existencia. Pida al responsable técnico que la apruebe o la rechace, '
      'y vuelva a grabar la toma.',
      coalesce(v_bloqueo.lote, 'sin lote'), v_bloqueo.producto_codigo,
      coalesce(v_bloqueo.solicitud, 'en trámite'), p_toma using errcode = 'MDBLQ';
  end if;

  -- -------------------------------------------------------------------------------------
  -- RECHAZO 4. MDTOM: movimiento ocurrido durante la toma (decision D3)
  -- -------------------------------------------------------------------------------------
  -- ESTA ES LA BARRERA PROPIA DEL MODULO Y EL CODIGO NUEVO DE ESTE PASO. Una linea cuyo balde tuvo
  -- un movimiento con id mayor que el guardado al capturar ya no es verdadera: entre el conteo y el
  -- grabado alguien despacho, recibio o traslado de ese lote. Grabar sobre ella ajustaria a una
  -- cifra que el operario conto cuando el estante tenia otra cosa.
  --
  -- NO SE "CORRIGE" SUMANDO EL MOVIMIENTO, Y CONVIENE DECIR POR QUE. Seria tentador: si entraron 10
  -- unidades despues del conteo, sumarlas al conteo y seguir. Es falso. El conteo fisico es una
  -- AFIRMACION SOBRE EL ESTANTE en un instante; si el movimiento que entro era una salida que ya
  -- habia ocurrido fisicamente cuando se conto -el caso normal: primero se saca la caja, despues se
  -- registra la salida-, sumarla contaria dos veces lo mismo. La base no puede saber cual de los dos
  -- casos es, y por eso no adivina: devuelve la linea al operario para que la recuente.
  --
  -- EL MENSAJE NOMBRA CADA LINEA Y CADA DOCUMENTO QUE LA MOVIO, como exige la decision D3. Un mensaje
  -- que dijera solo "hubo movimientos" obligaria al operario a recorrer el kardex entero buscando
  -- cuales. Se usa el MISMO predicado que la vista usa para marcar la linea en pantalla
  -- (interno.linea_toma_desactualizada, migracion 0042), de modo que lo que la pantalla marca y lo
  -- que la base rechaza no pueden discrepar.
  select string_agg(d.texto, '; ' order by d.id)
    into v_desactualizadas
    from (
      select
        l.id,
        'el lote ' || coalesce(l.lote, 'sin lote') || ' del producto ' || l.producto_codigo
          || ', movido por ' || coalesce(docs.lista, 'un movimiento posterior') as texto
      from toma_inventario_linea l
      left join lateral (
        select string_agg(distinct k.documento_consecutivo, ', ') as lista
        from movimiento_kardex k
        where k.producto_codigo = l.producto_codigo
          and k.lote is not distinct from l.lote
          and k.almacen_codigo = v_toma.almacen_codigo
          and k.id > l.marca_kardex_linea
      ) docs on true
      where l.toma_id = p_toma
        and public.linea_toma_desactualizada(
              l.conteo_fisico, l.marca_kardex_linea,
              l.producto_codigo, l.lote, v_toma.almacen_codigo)
    ) d;
  if v_desactualizadas is not null then
    raise exception 'La toma % no se puede grabar porque hubo movimientos después del conteo: %. '
      'Vuelva a contar esas líneas y grabe de nuevo: su conteo ya no corresponde a lo que hay en el '
      'estante.', p_toma, v_desactualizadas using errcode = 'MDTOM';
  end if;

  -- -------------------------------------------------------------------------------------
  -- EL DOCUMENTO DE LA TOMA
  -- -------------------------------------------------------------------------------------
  -- Consecutivo de la serie TI- (TI-AAAA-NNNNNN), tomado aqui y solo aqui. El almacen de la toma se
  -- deja como origen y destino para que el documento sea visible a quien tiene asignado ese almacen,
  -- sin importar si los ajustes suman o restan. La fecha del documento es hoy EN LA INSTITUCION
  -- (asunto P27, migracion 0029), nunca la del servidor leida con su propio calendario.
  v_doc := public.siguiente_consecutivo('toma_inventario');
  insert into documento (
    consecutivo, tipo, fecha_documento, almacen_origen, almacen_destino,
    estado, justificacion, usuario_id, creado_por
  ) values (
    v_doc, 'toma_inventario', public.hoy_institucional(),
    v_toma.almacen_codigo, v_toma.almacen_codigo,
    'cerrada',
    'Ajuste por toma de inventario fisico ' || p_toma
      || coalesce(' (' || v_toma.nombre || ')', ''),
    v_usuario, v_usuario
  );

  for v_linea in
    select * from toma_inventario_linea
    where toma_id = p_toma
    order by id
  loop
    -- El bloqueo de este balde ya esta tomado desde antes de los rechazos (ver la nota de arriba), de
    -- modo que el saldo que se lee aqui no puede cambiar entre esta lectura y la escritura del
    -- ajuste. Se vuelve a pedir igual, y no es redundancia inutil: pg_advisory_xact_lock sobre una
    -- llave que la transaccion ya tiene es inmediato, y dejarlo escrito aqui mantiene la funcion
    -- correcta si alguien reordenara el bloque de arriba.
    perform public.bloquear_saldo(
      v_linea.producto_codigo, v_linea.lote, v_toma.almacen_codigo);

    v_saldo := public.saldo_de(v_linea.producto_codigo, v_linea.lote, v_toma.almacen_codigo);

    -- Dos cifras distintas y las dos se guardan. La DIFERENCIA se mide contra la fotografia y es lo
    -- que el operario vio y firmo en la hoja de conteo. El AJUSTE se mide contra el saldo vigente y
    -- es lo que de verdad se aplica, que es lo unico que deja el saldo exactamente igual al conteo.
    v_dif_fotografia := v_linea.conteo_fisico - coalesce(v_linea.saldo_teorico, 0);
    v_ajuste := v_linea.conteo_fisico - v_saldo;

    update toma_inventario_linea
       set diferencia = v_dif_fotografia,
           ajuste_aplicado = v_ajuste
     where id = v_linea.id;

    -- LAS LINEAS SIN DIFERENCIA NO GENERAN MOVIMIENTO (criterio 4 de la ficha M10). Escribir un
    -- movimiento de cero unidades, o un par entrada-salida que se anulan, llenaria el kardex de
    -- filas que no dicen nada y haria ilegible el libro que un auditor revisa.
    if v_ajuste = 0 then
      continue;
    end if;

    v_signo := case when v_ajuste > 0 then 'entrada' else 'salida' end;
    v_magnitud := abs(v_ajuste);

    -- UN AJUSTE DE ENTRADA EXIGE QUE EL BALDE TENGA HISTORIA VIVA. Es la condicion que el Paso 14
    -- fijo para el ajuste de entrada (pruebas M09-27 y M09-29) y se comprueba con el MISMO predicado
    -- (interno.balde_con_historia_viva, migracion 0041). Si todos los movimientos del balde
    -- pertenecen a documentos anulados, vencimiento_de_lote devuelve NULO y la entrada crearia
    -- existencia sin fecha de vencimiento, que queda fuera del bloqueo de la regla innegociable 3:
    -- producto vencido despachable para siempre. Se comprueba AQUI y no solo al agregar la linea,
    -- porque entre una cosa y otra el documento que sostenia el balde puede haberse anulado.
    if v_signo = 'entrada'
       and not interno.balde_con_historia_viva(
             v_linea.producto_codigo, v_linea.lote, v_toma.almacen_codigo) then
      raise exception 'El lote % del producto % no tiene movimientos vigentes en el kardex del '
        'almacén %, de modo que el sobrante contado no se puede ingresar por ajuste: nacería sin '
        'fecha de vencimiento y quedaría fuera del bloqueo automático por vencimiento. Ingréselo por '
        'recepción, que exige factura y fecha de vencimiento.',
        coalesce(v_linea.lote, 'sin lote'), v_linea.producto_codigo, v_toma.almacen_codigo
        using errcode = 'MDVAL';
    end if;

    -- El vencimiento del movimiento se RECALCULA con vencimiento_de_lote y no se copia de la
    -- fotografia, porque es el dato con el que la base juzga el bloqueo por vencimiento y tiene que
    -- ser el vigente: si entre la fotografia y el grabado una anulacion corrigio una fecha mal
    -- digitada, la vigente es la corregida. La fotografia conserva la suya como dato historico de la
    -- linea, que es lo que la hoja de conteo imprimio.
    v_vencimiento := public.vencimiento_de_lote(
      v_linea.producto_codigo, v_linea.lote, v_toma.almacen_codigo);

    -- Y UNA ENTRADA SOBRE UN LOTE IDENTIFICADO EXIGE QUE ESE VENCIMIENTO EXISTA.
    --
    -- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. Lo agrego la auditoria de barreras del paso. La
    -- comprobacion de historia viva de arriba no basta por si sola: un balde cuyos movimientos vivos
    -- tengan todos fecha_vencimiento NULA -una apertura de inventario mal cargada, un ajuste
    -- anterior sin fecha- pasa el predicado y vencimiento_de_lote devuelve NULO. La entrada
    -- escribiria entonces existencia sin fecha de vencimiento, y un lote sin fecha queda FUERA del
    -- bloqueo de la regla innegociable 3, que solo alcanza al lote con fecha conocida: producto
    -- despachable para siempre. Es el mismo agujero que la historia viva cierra, por otra puerta.
    --
    -- SE EXIGE SOLO CUANDO EL LOTE NO ES NULO, y la distincion es la de la matriz de aplicabilidad:
    -- el insumo no lleva lote ni fecha de vencimiento por su categoria, y exigirsela rechazaria el
    -- sobrante legitimo de una gasa. Lo que no se admite es un lote IDENTIFICADO sin fecha.
    if v_signo = 'entrada' and v_linea.lote is not null and v_vencimiento is null then
      raise exception 'El lote % del producto % no tiene fecha de vencimiento vigente en el kardex '
        'del almacén %, de modo que el sobrante contado no se puede ingresar por ajuste: entraría '
        'sin fecha de vencimiento y quedaría fuera del bloqueo automático. Revise el lote en el '
        'kardex e ingréselo por recepción, que exige la fecha.',
        v_linea.lote, v_linea.producto_codigo, v_toma.almacen_codigo using errcode = 'MDVAL';
    end if;

    -- R8. UN FALTANTE NO PUEDE DEJAR EL SALDO NEGATIVO. Con el ajuste calculado como
    -- `conteo - saldo` y un conteo que nunca es negativo, la magnitud de una salida es como maximo
    -- el saldo, de modo que este rechazo es matematicamente inalcanzable hoy. Se conserva igual, y
    -- no es adorno: es la barrera que sostiene la regla innegociable 8 si manana alguien cambia la
    -- forma de calcular el ajuste. Una barrera que solo existe mientras la aritmetica de otra linea
    -- no cambie no es una barrera.
    if v_signo = 'salida' and v_magnitud > v_saldo then
      raise exception 'El ajuste del lote % en el almacén % restaría % sobre un saldo de %, que '
        'quedaría negativo.', v_linea.lote, v_toma.almacen_codigo, v_magnitud, v_saldo
        using errcode = 'MDR08';
    end if;

    v_num := v_num + 1;
    insert into documento_linea (
      documento_consecutivo, numero_linea, producto_codigo, lote, fecha_vencimiento,
      cantidad_solicitada, cantidad_recibida, almacen_destino, observaciones, creado_por
    ) values (
      v_doc, v_num, v_linea.producto_codigo, v_linea.lote, v_vencimiento,
      v_magnitud, v_magnitud, v_toma.almacen_codigo,
      -- El detalle de la linea deja por escrito las tres cifras del arqueo, que es lo que el numeral
      -- 19 exige que conste en el documento: contra que se comparo, que se conto y que se aplico.
      'Saldo teorico ' || coalesce(v_linea.saldo_teorico, 0)
        || ', conteo ' || v_linea.conteo_fisico
        || ', ajuste ' || v_ajuste,
      v_usuario
    );

    insert into movimiento_kardex (
      documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
      signo, cantidad, clase, usuario_id, creado_por
    ) values (
      v_doc, v_linea.producto_codigo, v_linea.lote, v_vencimiento, v_toma.almacen_codigo,
      v_signo, v_magnitud, 'ajuste', v_usuario, v_usuario
    );
    v_ajustes := v_ajustes + 1;
  end loop;

  -- Cierre de la toma. Lo hace la funcion como propietaria: la API no tiene privilegio ni politica
  -- de actualizacion sobre esta tabla (politicas/0002 y 0003), precisamente para que nadie pueda
  -- marcarla cerrada por fuera de aqui y saltarse la generacion de los ajustes.
  update toma_inventario
     set estado = 'cerrada',
         fecha_cierre = now(),
         documento_consecutivo = v_doc,
         grabada_por = v_usuario
   where id = p_toma;

  perform public.registrar_bitacora(
    'grabar_toma_inventario', 'documento', v_doc,
    jsonb_build_object(
      'toma', p_toma, 'almacen', v_toma.almacen_codigo,
      'lineas', v_total, 'ajustes', v_ajustes));

  return v_doc;
end;
$$;

grant execute on function public.grabar_toma_inventario(bigint) to authenticated;
