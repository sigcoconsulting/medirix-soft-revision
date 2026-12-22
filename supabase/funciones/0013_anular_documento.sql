-- Funciones, archivo 0013. anular_documento.
--
-- Anula un documento ya cerrado (regla R16). No borra nada (regla R5): genera un documento nuevo
-- de tipo anulacion, con consecutivo propio, y por cada movimiento del documento original escribe
-- un movimiento de reversion de signo contrario y misma cantidad, de modo que el saldo vuelve al
-- estado previo. El documento original queda marcado como anulado, pero sus movimientos siguen
-- visibles en el kardex junto a los de reversion: la historia completa permanece.
--
-- Reglas R16:
--   * Solo procede sobre un documento en estado cerrada.
--   * La justificacion es obligatoria (ademas la exige una restriccion de la tabla).
--   * Solo dentro del plazo de anulacion parametrizado (parametro plazo_anulacion_dias, 30 por
--     defecto), contado en dias calendario desde el registro del documento.
--   * No procede si alguno de los lotes involucrados tuvo un movimiento posterior en el mismo
--     balde (producto, lote, almacen): en ese caso la correccion se hace por ajuste con
--     aprobacion, no por anulacion, porque revertir pisaria operaciones mas recientes.
--
-- Permiso requerido: documentos/anular (por la semilla, solo el superadministrador lo tiene).
--
-- p_consecutivo: documento a anular. p_datos: justificacion (texto obligatorio). Devuelve el
-- consecutivo del documento de anulacion.
--
-- =======================================================================================
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Tres cambios. Se dejan
-- anotados de forma autosuficiente porque la conversacion que los origino se borra al cerrar el paso.
--
-- 1. EL VINCULO CON EL DOCUMENTO ANULADO ES AHORA UNA COLUMNA Y NO UNA FRASE (decision D7 de la
--    orden de etapa, del PROPIETARIO; cierra el asunto P28 de docs/13). Antes, la referencia al
--    documento anulado se escribia como prefijo de la justificacion ('Anula el documento X. ' || lo
--    que escribio la persona). De ahi tres consecuencias: nadie podia consultar "que documento anulo
--    a este" sin leer texto libre; un cambio de redaccion de ese prefijo rompia en silencio a quien
--    lo interpretara; y la pantalla no podia ofrecer el salto del movimiento de reversion al
--    documento original. Ahora el vinculo va en documento.anula_consecutivo, con clave foranea
--    (migracion 0037), y LA JUSTIFICACION VUELVE A SER SOLO LO QUE ESCRIBIO LA PERSONA. Las
--    anulaciones anteriores conservan su prefijo -un registro grabado no se reescribe, regla
--    innegociable 5- y la migracion 0037 les relleno la columna leyendola de la bitacora.
--
-- 2. ESTA FUNCION ES GENERICA POR TIPO DE DOCUMENTO, Y SE VERIFICO QUE LO SEA (decision D6). No
--    mira el tipo del documento en ninguna parte: recorre los movimientos que el documento dejo en
--    el kardex y escribe uno de signo contrario por cada uno. De ahi que revierta por igual una
--    recepcion (una entrada), un acta de entrega (una salida), un traslado (DOS movimientos, una
--    salida del origen y una entrada al destino, que se invierten los dos), una devolucion al
--    proveedor, una baja y un ajuste en cualquiera de sus dos sentidos. No hizo falta generalizar
--    nada: hizo falta demostrarlo, y lo demuestra una prueba del banco por cada tipo.
--
-- 2-bis. DOS RECHAZOS NUEVOS QUE LA AUDITORIA DE ESTE PASO HIZO FALTA AGREGAR: no se anula una
--    ANULACION (porque la segunda reversion devolveria la existencia sin su fecha de vencimiento y
--    eludiria el bloqueo de la regla innegociable 3) y no se anula un documento que no escribio
--    MOVIMIENTOS (porque no habria nada que revertir y quedaria un documento de anulacion vacio en
--    el historico). Los dos estan explicados a fondo en el cuerpo de la funcion. Y la funcion toma
--    ahora el bloqueo del balde (bloquear_saldo) antes de comprobar el movimiento posterior, que es
--    lo que impide que una salida concurrente deje el saldo negativo.
--
-- 3. LOS TRES RECHAZOS NOMBRAN EL OBSTACULO Y LA SALIDA (decision D9). Un mensaje que dice "no se
--    puede anular" obliga al operario a adivinar por que y que hacer. Ahora el rechazo por
--    movimiento posterior nombra el LOTE y el DOCUMENTO posterior concretos que lo impiden y remite
--    a la solicitud de ajuste con aprobacion dual; el rechazo por plazo dice cuantos dias han pasado
--    y cual es el plazo parametrizado, de modo que se vea que el plazo es configurable y no una
--    cifra del codigo; y el rechazo de un documento ya anulado lo dice con esas palabras. Los textos
--    los compone LA BASE y viajan dentro del error, para que la pantalla no tenga que adivinarlos ni
--    reconstruirlos a partir del codigo.
-- =======================================================================================

create or replace function public.anular_documento(p_consecutivo text, p_datos jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_doc documento%rowtype;
  v_justificacion text;
  v_plazo int;
  v_anulacion text;
  v_mov movimiento_kardex%rowtype;
  v_linea documento_linea%rowtype;
  v_dias int;
  v_obstaculo record;
  v_balde record;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('documentos', 'anular');

  v_justificacion := nullif(btrim(p_datos ->> 'justificacion'), '');
  if v_justificacion is null then
    raise exception 'La anulacion exige una justificacion escrita. Explique por que se anula el '
      'documento.' using errcode = 'MDVAL';
  end if;

  select * into v_doc from documento where consecutivo = p_consecutivo for update;
  if not found then
    raise exception 'No existe el documento %.', p_consecutivo using errcode = 'MDVAL';
  end if;

  -- R16. Solo un documento cerrado se anula. Un documento ya anulado, en borrador o de otro
  -- estado no procede.
  -- El documento ya anulado se nombra aparte, porque es el caso que de verdad ocurre y merece su
  -- propio mensaje: decirle "solo se anula un documento cerrado" a quien intenta anular algo que ya
  -- esta anulado no le dice nada (decision D9).
  if v_doc.estado = 'anulada' then
    raise exception 'El documento % ya está anulado: su anulación ya revirtió los movimientos y '
      'sigue visible en el kardex. No hay nada que deshacer.', p_consecutivo
      using errcode = 'MDR16';
  end if;
  if v_doc.estado <> 'cerrada' then
    raise exception 'El documento % esta en estado % y no se puede anular. Solo se anula un '
      'documento cerrado.', p_consecutivo, v_doc.estado using errcode = 'MDR16';
  end if;

  -- -------------------------------------------------------------------------------------
  -- NO SE ANULA UNA ANULACION, NI UN DOCUMENTO QUE NO MOVIO EXISTENCIA
  -- -------------------------------------------------------------------------------------
  -- NOTA DE IMPLEMENTACION. 2026-11-17. Paso 14 (M09). Hallazgo de la auditoria de barreras de este
  -- mismo paso. Propuesta por Claude; sujeta a revision del propietario.
  --
  -- POR QUE ANULAR UNA ANULACION ERA UN AGUJERO, Y NO UNA RAREZA. El documento de anulacion nace en
  -- estado `cerrada`, de modo que cumplia todas las condiciones para ser anulado a su vez. El efecto
  -- no era "deshacer el deshacer": era corromper el vencimiento del lote. La segunda anulacion
  -- reinserta movimientos con la cantidad del original, pero vencimiento_de_lote (funciones/0001)
  -- descarta a proposito los movimientos de documentos ANULADOS y los de clase `reversion`, que son
  -- justamente los unicos que quedarian en pie. Resultado: existencia de vuelta en vw_saldo con
  -- vencimiento NULO, y un lote sin fecha de vencimiento queda fuera del bloqueo por vencimiento
  -- (registrar_salida exige `v_vencimiento is not null`). Es decir: se podria despachar producto
  -- vencido, que es exactamente lo que la regla innegociable 3 prohibe. Se rechaza de plano, y el
  -- mensaje dice por donde SI se corrige.
  --
  -- POR QUE TAMBIEN SE RECHAZA UN DOCUMENTO SIN MOVIMIENTOS. La regla R16 y la orden de etapa hablan
  -- de anular un documento "que haya escrito movimientos": la anulacion es la REVERSION de un hecho
  -- del inventario. Una orden de pedido cerrada no movio existencia, y anularla produciria un
  -- documento de anulacion vacio -consecutivo consumido, cero reversiones- que no deshace nada y
  -- sugiere en el historico que algo se revirtio. La orden de pedido tiene su propio cierre manual
  -- con justificacion (cerrar_orden_pedido), que es la via que corresponde.
  if v_doc.tipo = 'anulacion' then
    raise exception 'El documento % es una anulación y una anulación no se anula: deshacerla '
      'devolvería la existencia al inventario sin su fecha de vencimiento, que es un dato que ya no '
      'se puede recuperar. Si la anulación fue un error, registre el hecho de nuevo por la vía que '
      'corresponda (una recepción si entró mercancía, o una solicitud de ajuste con aprobación '
      'dual).', p_consecutivo using errcode = 'MDR16';
  end if;
  if not exists (
    select 1 from movimiento_kardex where documento_consecutivo = p_consecutivo
  ) then
    raise exception 'El documento % no escribió ningún movimiento en el kardex, de modo que no hay '
      'nada que revertir. La anulación es la reversión de un hecho del inventario.', p_consecutivo
      using errcode = 'MDR16';
  end if;

  -- R16. Plazo de anulacion en dias calendario desde el registro. El dia del registro y el dia de
  -- hoy se resuelven los dos EN LA ZONA DE LA INSTITUCION (asunto P27, migracion 0029): con la
  -- sesion del servidor en UTC, un documento grabado despues de las siete de la noche hora de
  -- Colombia se contaba como del dia siguiente y podia quedar fuera de plazo un dia antes de lo
  -- debido. fecha_institucional sustituye al truncamiento `::date` y hoy_institucional a current_date.
  select coalesce((valor)::int, 30) into v_plazo from parametro where clave = 'plazo_anulacion_dias';
  v_plazo := coalesce(v_plazo, 30);
  -- Los dias transcurridos se cuentan en el calendario de la institucion, con las dos fechas
  -- resueltas en la misma zona, y se nombran en el mensaje junto al plazo parametrizado: asi el
  -- operario ve que el plazo es configuracion y no una cifra del codigo (decision D9).
  v_dias := public.hoy_institucional() - public.fecha_institucional(v_doc.fecha_registro);
  if public.fecha_institucional(v_doc.fecha_registro)
       < (public.hoy_institucional() - make_interval(days => v_plazo)) then
    raise exception 'El documento % se registró hace % días y el plazo de anulación es de % días '
      'calendario, de modo que ya no puede anularse. La corrección se hace con una solicitud de '
      'ajuste con aprobación dual. El plazo lo ajusta el superadministrador en la configuración.',
      p_consecutivo, v_dias, v_plazo using errcode = 'MDR16';
  end if;

  -- R16. Ningun lote involucrado puede tener movimiento posterior en su balde. "Posterior" se
  -- mide por el id del movimiento (secuencia estrictamente creciente que refleja el orden real de
  -- insercion), no por la marca temporal: fecha_hora toma now(), que es constante dentro de una
  -- misma transaccion y por tanto empata entre movimientos nacidos juntos. El id nunca empata, de
  -- modo que la deteccion del movimiento posterior es exacta aunque dos movimientos compartan
  -- marca de tiempo. Se compara contra el ultimo id del documento original en cada balde.
  --
  -- -------------------------------------------------------------------------------------
  -- BLOQUEO DE LOS BALDES QUE EL DOCUMENTO TOCO
  -- -------------------------------------------------------------------------------------
  -- NOTA DE IMPLEMENTACION. 2026-11-17. Paso 14 (M09). Hallazgo de la auditoria de barreras de este
  -- mismo paso. Propuesta por Claude; sujeta a revision del propietario.
  --
  -- POR QUE HACE FALTA. La comprobacion de "movimiento posterior" y la escritura de las reversiones
  -- son dos momentos distintos, y entre ellos otra transaccion puede escribir en el mismo balde. El
  -- `for update` de mas arriba bloquea la fila del DOCUMENTO, que no es lo que hay que serializar:
  -- registrar_salida, registrar_traslado, registrar_devolucion_proveedor y decidir_solicitud se
  -- serializan todas con bloquear_saldo sobre el balde, y esta funcion era la unica que escribia en
  -- el kardex sin tomar ese bloqueo. El caso concreto: se comprueba que la recepcion no tiene
  -- movimiento posterior, una salida concurrente despacha el lote, y la reversion de la recepcion
  -- entra despues dejando el saldo NEGATIVO, contra la regla innegociable 8.
  --
  -- Con cincuenta movimientos mensuales la probabilidad es remota, y eso no cambia nada: el numeral
  -- critico 4 pide la barrera, no la improbabilidad. Se toman los bloqueos de TODOS los baldes del
  -- documento, en un orden estable por producto, lote y almacen, para que dos anulaciones
  -- simultaneas que compartan baldes no puedan quedar trabadas una contra otra.
  -- Se recorre con un bucle y no con un `perform ... from (...)` porque el orden importa y solo el
  -- bucle lo garantiza: el ORDER BY de una subconsulta no obliga al orden en que la consulta externa
  -- evalua la funcion.
  for v_balde in
    select distinct producto_codigo, lote, almacen_codigo
    from movimiento_kardex
    where documento_consecutivo = p_consecutivo
    order by producto_codigo, lote, almacen_codigo
  loop
    perform public.bloquear_saldo(
      v_balde.producto_codigo, v_balde.lote, v_balde.almacen_codigo);
  end loop;

  -- EL MENSAJE NOMBRA EL OBSTACULO CONCRETO (decision D9). En lugar de afirmar que "hay lotes con
  -- movimiento posterior", se trae el PRIMER movimiento posterior que lo impide -su lote, su
  -- almacen y el documento del que nacio- y se nombra en el rechazo. Es la diferencia entre un
  -- mensaje que obliga a buscar y uno sobre el que se puede actuar: con el lote y el documento a la
  -- vista, quien recibe el rechazo sabe de inmediato que ocurrio despues y por que revertir pisaria
  -- una operacion mas reciente. Se toma el de id mas bajo, que es el primero que ocurrio.
  select k.lote, k.almacen_codigo, k.producto_codigo, k.documento_consecutivo, d2.tipo as doc_tipo
    into v_obstaculo
  from movimiento_kardex k
  join (
    select producto_codigo, lote, almacen_codigo, max(id) as ultimo_id
    from movimiento_kardex
    where documento_consecutivo = p_consecutivo
    group by producto_codigo, lote, almacen_codigo
  ) o
    on k.producto_codigo = o.producto_codigo
   and k.lote is not distinct from o.lote
   and k.almacen_codigo = o.almacen_codigo
  left join documento d2 on d2.consecutivo = k.documento_consecutivo
  where k.documento_consecutivo <> p_consecutivo
    and k.id > o.ultimo_id
  order by k.id
  limit 1;

  if found then
    raise exception 'El documento % no se puede anular: el lote % del producto % en el almacén % '
      'tuvo un movimiento posterior, registrado por el documento %. Revertir ahora pisaría esa '
      'operación más reciente. La corrección se hace con una solicitud de ajuste con aprobación '
      'dual, que deja los dos hechos visibles en el kardex.',
      p_consecutivo, coalesce(v_obstaculo.lote, 'sin lote'), v_obstaculo.producto_codigo,
      v_obstaculo.almacen_codigo, v_obstaculo.documento_consecutivo using errcode = 'MDR16';
  end if;

  -- Cabecera de la anulacion. Hereda los almacenes del original para conservar la visibilidad, y el
  -- vinculo con el documento anulado va en anula_consecutivo (migracion 0037), no dentro del texto:
  -- la justificacion es ahora SOLO lo que escribio la persona (decision D7, asunto P28).
  v_anulacion := public.siguiente_consecutivo('anulacion');
  insert into documento (
    consecutivo, tipo, fecha_documento, almacen_origen, almacen_destino,
    estado, justificacion, anula_consecutivo, usuario_id, creado_por
  ) values (
    v_anulacion, 'anulacion', public.hoy_institucional(),
    v_doc.almacen_origen, v_doc.almacen_destino,
    'cerrada', v_justificacion, p_consecutivo,
    v_usuario, v_usuario
  );

  -- Detalle: se copian las lineas del documento original al de anulacion, para dejar constancia
  -- de que se revirtio.
  for v_linea in
    select * from documento_linea where documento_consecutivo = p_consecutivo order by numero_linea
  loop
    -- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). La copia incluye ahora motivo_retencion
    -- (columna agregada por la migracion 0034). Si no se copiara, la constancia de la anulacion de
    -- una recepcion no conforme perderia la causa por la que el lote habia sido retenido, que es
    -- justamente el dato que un auditor busca al revisar por que se deshizo esa entrada. El
    -- disparador trg_validar_motivo_retencion_linea admite el motivo en una linea de anulacion
    -- precisamente para que esta copia sea posible, y no lo exige, porque la anulacion hereda la
    -- causa del documento original y no declara una nueva.
    insert into documento_linea (
      documento_consecutivo, numero_linea, producto_codigo, lote, fecha_fabricacion,
      fecha_vencimiento, registro_sanitario_id, cantidad_solicitada, cantidad_recibida,
      almacen_destino, observaciones, motivo_retencion, creado_por
    ) values (
      v_anulacion, v_linea.numero_linea, v_linea.producto_codigo, v_linea.lote,
      v_linea.fecha_fabricacion, v_linea.fecha_vencimiento, v_linea.registro_sanitario_id,
      v_linea.cantidad_solicitada, v_linea.cantidad_recibida, v_linea.almacen_destino,
      'Reversion por anulacion', v_linea.motivo_retencion, v_usuario
    );
  end loop;

  -- Reversion en el kardex: por cada movimiento del original, uno de signo contrario, misma
  -- cantidad y mismo balde, bajo clase reversion.
  for v_mov in
    select * from movimiento_kardex where documento_consecutivo = p_consecutivo order by id
  loop
    insert into movimiento_kardex (
      documento_consecutivo, producto_codigo, lote, fecha_vencimiento, registro_sanitario_id,
      almacen_codigo, signo, cantidad, clase, usuario_id, creado_por
    ) values (
      v_anulacion, v_mov.producto_codigo, v_mov.lote, v_mov.fecha_vencimiento,
      v_mov.registro_sanitario_id, v_mov.almacen_codigo,
      case when v_mov.signo = 'entrada' then 'salida'::signo_movimiento
           else 'entrada'::signo_movimiento end,
      v_mov.cantidad, 'reversion', v_usuario, v_usuario
    );
  end loop;

  -- El documento original queda anulado. No se borra ni se tocan sus movimientos.
  update documento set estado = 'anulada' where consecutivo = p_consecutivo;

  perform public.registrar_bitacora(
    'anular_documento', 'documento', v_anulacion,
    jsonb_build_object('anula', p_consecutivo, 'justificacion', v_justificacion));

  return v_anulacion;
end;
$$;

grant execute on function public.anular_documento(text, jsonb) to authenticated;
