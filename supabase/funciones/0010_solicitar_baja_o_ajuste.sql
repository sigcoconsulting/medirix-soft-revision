-- Funciones, archivo 0010. solicitar_baja_o_ajuste.
--
-- Primer paso del tramite de aprobacion dual de bajas y ajustes (regla R13). El auxiliar o el
-- lider de almacen registra una solicitud con producto, lote, almacen, cantidad y un motivo
-- escrito. La solicitud nace en estado pendiente y NO afecta el inventario: no escribe ningun
-- movimiento en el kardex. El efecto sobre la existencia ocurre solo cuando el responsable
-- tecnico la aprueba, en decidir_solicitud.
--
-- Mientras la solicitud esta pendiente, el lote queda bloqueado para despacho; ese bloqueo no se
-- almacena en ninguna bandera, se deduce consultando esta tabla (lote_bloqueado_por_solicitud),
-- de modo que registrar_salida, registrar_traslado, registrar_devolucion_proveedor y
-- solicitar_liberacion_cuarentena lo respetan solos. Para no acumular solicitudes pendientes
-- contradictorias sobre un mismo lote, se rechaza una nueva si ya hay otra pendiente sobre el
-- mismo balde.
--
-- Permiso requerido: solicitudes/crear.
--
-- Datos (p_datos): tipo (baja_vencimiento, baja_deterioro o ajuste), producto_codigo, lote,
-- almacen_codigo, cantidad, sentido (solo y obligatorio en el ajuste: entrada o salida) y motivo.
-- Devuelve el consecutivo de la solicitud (serie SB- para las bajas, SA- para los ajustes).
--
-- =======================================================================================
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Esta funcion existia desde el
-- Paso 4 y se AMPLIA aqui con tres barreras que no tenia. Se deja anotado de forma autosuficiente
-- porque la conversacion que lo origino se borra al cerrar el paso.
--
-- 1. EL SENTIDO DEL AJUSTE ES AHORA UN DATO ACOTADO Y NO EL SIGNO DE LA CANTIDAD (decision D2 de la
--    orden de etapa, decision de Claude sujeta a revision del propietario). Antes, un ajuste que
--    restaba se pedia mandando la cantidad en negativo: una convencion tacita que la pantalla tenia
--    que ensenarle al operario y que nada en la base imponia. Ahora la cantidad es SIEMPRE una
--    magnitud positiva y el sentido viaja en su propia columna, con los valores 'entrada' y
--    'salida' impuestos por la restriccion ck_solicitud_sentido_por_tipo (migracion 0036). La baja
--    no lleva sentido: siempre retira. Una solicitud de ajuste sin sentido se rechaza con MDVAL
--    nombrando los dos valores, en lugar de suponer uno.
--
--    CONSECUENCIA PARA QUIEN INVOQUE ESTA FUNCION: un ajuste con cantidad negativa ya NO significa
--    "restar"; se rechaza, porque admitirlo dejaria dos formas de decir lo mismo y la segunda
--    chocaria con el sentido declarado. Las solicitudes grabadas ANTES de la migracion 0036 siguen
--    siendo validas y se leen igual: esa migracion les relleno el sentido con el mismo criterio del
--    signo que entonces regia.
--
-- 2. EL SALDO SE VALIDA AL SOLICITAR, NO SOLO AL APROBAR (decision D5). Antes, esta funcion no
--    miraba el saldo: una baja de 500 unidades sobre un lote de 20 se admitia, bloqueaba el lote y
--    le hacia perder el viaje al aprobador, que era quien recibia el MDR08. Ahora se rechaza de
--    entrada. La validacion al aprobar NO se quita y no es redundante: entre la solicitud y la
--    decision pueden pasar dias, y el saldo pudo bajar por una anulacion o por otra via, de modo
--    que la unica comprobacion que de verdad protege el saldo es la del momento de escribir. Son
--    dos comprobaciones con dos propositos: esta evita la solicitud inutil, la otra es la barrera.
--
-- 3. EL ALMACEN DEBE ESTAR ACTIVO. Antes se comprobaba solo que el almacen EXISTIERA, de modo que se
--    podia solicitar la baja de existencia en un almacen dado de baja. Se centraliza en
--    tipo_de_almacen_activo, como ya hacen el traslado, la liberacion y la devolucion desde el
--    Paso 13.
--
-- 4. EL BALDE DEBE EXISTIR EN EL KARDEX, TAMBIEN EN EL AJUSTE DE ENTRADA. Es la correccion de un
--    agujero que encontro la auditoria de este paso y que se explica a fondo en el cuerpo de la
--    funcion: un ajuste de entrada sobre un lote que el sistema no ha visto nunca creaba inventario
--    sin vencimiento y sin registro sanitario, eludiendo las reglas innegociables 1 y 3.
--
-- QUE NO CAMBIA, Y CONVIENE DEJARLO ESCRITO. No se crea ninguna tabla, columna ni cache de saldo o
-- de bloqueo: el bloqueo del lote sigue siendo una consulta sobre esta misma tabla (regla
-- innegociable 7 y ficha M09). No se toca el inventario: esta funcion no escribe una sola fila en
-- movimiento_kardex. Y no hay ningun campo monetario (regla innegociable 9).
-- =======================================================================================

create or replace function public.solicitar_baja_o_ajuste(p_datos jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_consecutivo text;
  v_tipo tipo_solicitud_aprobacion;
  v_producto text;
  v_lote text;
  v_almacen text;
  v_tipo_almacen tipo_almacen;
  v_cantidad numeric;
  v_sentido text;
  v_motivo text;
  v_minimo int;
  v_saldo numeric;
  v_pendiente text;
  v_vencimiento date;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('solicitudes', 'crear');

  -- Tipo de solicitud. Un valor fuera del enumerado es un dato invalido.
  begin
    v_tipo := (p_datos ->> 'tipo')::tipo_solicitud_aprobacion;
  exception when others then
    raise exception 'Tipo de solicitud invalido. Use baja por vencimiento, baja por deterioro o '
      'ajuste.' using errcode = 'MDVAL';
  end;
  if v_tipo is null then
    raise exception 'Indique el tipo de solicitud.' using errcode = 'MDVAL';
  end if;
  -- La liberacion de cuarentena tiene su propia funcion, con sus propias validaciones (el almacen
  -- debe ser de cuarentena, el lote no puede estar vencido). Admitirla aqui crearia una segunda via
  -- de entrada al mismo tramite, con la mitad de las barreras.
  if v_tipo = 'liberacion_cuarentena' then
    raise exception 'La liberación de un lote retenido se solicita desde la pantalla de cuarentena, '
      'que verifica además que el almacén sea de cuarentena y que el lote no esté vencido.'
      using errcode = 'MDVAL';
  end if;

  v_producto := p_datos ->> 'producto_codigo';
  v_lote := nullif(btrim(p_datos ->> 'lote'), '');
  v_almacen := p_datos ->> 'almacen_codigo';
  -- La conversion va envuelta porque un dato que no sea un numero -y el cliente puede mandar
  -- cualquier cosa- la haria fallar con 22P02, un codigo de PostgreSQL que la pantalla no sabe leer
  -- y un mensaje en ingles sobre la sintaxis de numeric. Se traduce a MDVAL, que es el codigo del
  -- dato de entrada invalido.
  begin
    v_cantidad := (p_datos ->> 'cantidad')::numeric;
  exception when others then
    raise exception 'La cantidad de la solicitud no es un numero.' using errcode = 'MDVAL';
  end;
  v_sentido := nullif(btrim(p_datos ->> 'sentido'), '');
  v_motivo := btrim(p_datos ->> 'motivo');

  if v_producto is null or v_almacen is null then
    raise exception 'Indique el producto y el almacen de la solicitud.' using errcode = 'MDVAL';
  end if;
  if not exists (select 1 from producto where codigo_interno = v_producto) then
    raise exception 'El producto % no existe.', v_producto using errcode = 'MDVAL';
  end if;
  -- Existencia y ESTADO del almacen en una sola comprobacion (ver la nota 3 del encabezado).
  v_tipo_almacen := public.tipo_de_almacen_activo(v_almacen);

  -- -------------------------------------------------------------------------------------
  -- Cantidad y sentido
  -- -------------------------------------------------------------------------------------
  -- EL "no finito" SE COMPRUEBA APARTE Y ANTES, Y NO ES PARANOIA. El tipo numeric admite los valores
  -- 'NaN' e 'Infinity', y en su orden los dos son MAYORES que cualquier numero: `NaN <= 0` es FALSO,
  -- de modo que la comprobacion de positividad los deja pasar. Un ajuste de ENTRADA no se mide
  -- despues contra el saldo, con lo cual un NaN llegaba hasta el movimiento del kardex -donde
  -- satisface `cantidad > 0`, por la misma razon- y el saldo de ese balde quedaba en NaN PARA
  -- SIEMPRE, sin anulacion posible que lo repare. La restriccion ck_solicitud_cantidad_finita
  -- (migracion 0036) es la barrera; esto es el mensaje util que la precede. Para los infinitos se
  -- usa `abs(...) < 1e15` y no el literal 'Infinity', que numeric solo admite desde PostgreSQL 14.
  if v_cantidad is null or v_cantidad = 'NaN'::numeric or abs(v_cantidad) >= 1e15 then
    raise exception 'La cantidad de la solicitud no es un numero utilizable.'
      using errcode = 'MDVAL';
  end if;
  if v_cantidad <= 0 then
    raise exception 'La cantidad de la solicitud debe ser una cantidad positiva. El sentido del '
      'ajuste no se expresa con el signo: se declara aparte.' using errcode = 'MDVAL';
  end if;

  if v_tipo = 'ajuste' then
    if v_sentido is null then
      raise exception 'Indique el sentido del ajuste: entrada si se encontró existencia que el '
        'sistema no tenía, salida si falta existencia que el sistema sí tenía.'
        using errcode = 'MDVAL';
    end if;
    if v_sentido not in ('entrada', 'salida') then
      raise exception 'El sentido del ajuste debe ser entrada o salida. Se recibió "%".', v_sentido
        using errcode = 'MDVAL';
    end if;
  else
    -- Una baja siempre retira existencia. Declarar su sentido seria admitir que pudiera no hacerlo,
    -- y la restriccion de la base lo rechazaria de todos modos: se da el mensaje claro antes.
    if v_sentido is not null then
      raise exception 'Una baja siempre retira existencia del inventario: no lleva sentido. El '
        'sentido solo se declara en un ajuste.' using errcode = 'MDVAL';
    end if;
  end if;

  -- -------------------------------------------------------------------------------------
  -- R13. El motivo debe alcanzar la longitud minima PARAMETRIZADA
  -- -------------------------------------------------------------------------------------
  -- El umbral no se cablea (CLAUDE.md, numeral 8): se lee de la tabla parametro. La base impone
  -- ademas un piso de 120 por la restriccion chk_solicitud_motivo_longitud_minima de la migracion
  -- 0008; aqui se aplica el valor parametrico, que puede ser mayor, y se da un mensaje claro antes
  -- de chocar con esa restriccion.
  select coalesce((valor)::int, 120) into v_minimo from parametro where clave = 'longitud_minima_motivo';
  v_minimo := coalesce(v_minimo, 120);
  if v_motivo is null or char_length(v_motivo) < v_minimo then
    raise exception 'El motivo debe explicar la baja o el ajuste con al menos % caracteres. '
      'Amplie la justificacion: este texto es lo que leera quien aprueba para decidir.', v_minimo
      using errcode = 'MDR13';
  end if;

  -- -------------------------------------------------------------------------------------
  -- Un balde, una sola solicitud pendiente (decision D4)
  -- -------------------------------------------------------------------------------------
  -- Se toma el bloqueo del balde antes de mirar, para que dos solicitudes simultaneas sobre el
  -- mismo lote se serialicen: sin el, las dos podrian ver "no hay pendiente" y entrar las dos.
  perform public.bloquear_saldo(v_producto, v_lote, v_almacen);

  v_pendiente := public.consecutivo_solicitud_pendiente(v_producto, v_lote, v_almacen);
  if v_pendiente is not null then
    raise exception 'El lote % del producto % en el almacén % ya tiene la solicitud % pendiente de '
      'decisión. Espere esa decisión antes de registrar otra sobre el mismo lote.',
      coalesce(v_lote, 'sin lote'), v_producto, v_almacen, v_pendiente using errcode = 'MDBLQ';
  end if;

  -- -------------------------------------------------------------------------------------
  -- UN AJUSTE CORRIGE UNA EXISTENCIA QUE EL SISTEMA YA CONOCE. NO LA CREA.
  -- -------------------------------------------------------------------------------------
  -- NOTA DE IMPLEMENTACION. 2026-11-17. Paso 14 (M09). Hallazgo de la auditoria de barreras de este
  -- mismo paso. Propuesta por Claude; sujeta a revision del propietario.
  --
  -- EL AGUJERO QUE CIERRA. Un ajuste de ENTRADA no se mide contra el saldo, porque suma existencia
  -- que el sistema no tenia contada. Sin esta comprobacion, eso permitia pedir un ajuste de entrada
  -- sobre un lote que NUNCA estuvo en ese almacen, y la aprobacion lo creaba: un balde nuevo, con
  -- vencimiento NULO -porque vencimiento_de_lote no encuentra ningun movimiento de donde tomarlo- y
  -- sin registro sanitario. Dos reglas innegociables se eluden por ese camino. La 1, porque se
  -- ingresa inventario sin los campos obligatorios de la categoria, que es precisamente lo que la
  -- RECEPCION existe para exigir, con su factura y su registro sanitario. Y la 3, la grave: el
  -- bloqueo por vencimiento solo alcanza a un lote con fecha conocida (registrar_salida exige
  -- `v_vencimiento is not null`), de modo que un lote entrado por esta via quedaba despachable para
  -- siempre aunque estuviera vencido.
  --
  -- LA CONDICION ES "QUE EL BALDE TENGA MOVIMIENTOS VIVOS EN EL KARDEX", Y CADA PALABRA IMPORTA.
  -- Las alternativas se parecen y ninguna sirve:
  --   * "que tenga saldo" dejaria fuera el caso legitimo mas comun del ajuste de entrada, que es
  --     encontrar unidades de un lote cuyo saldo el sistema tiene en CERO;
  --   * "que tenga vencimiento" rechazaria los insumos, que por su categoria no llevan fecha de
  --     vencimiento y cuyos movimientos la tienen nula con toda legitimidad;
  --   * "que exista cualquier movimiento" -que fue la primera version de esta barrera- deja un
  --     hueco que la segunda ronda de auditoria encontro, y es el que obliga a la palabra VIVOS.
  --
  -- EL HUECO, PORQUE NO SE VE Y ES EL CASO QUE DE VERDAD OCURRE. Una recepcion se graba con un dato
  -- errado y se corrige por anulacion, que es lo que la regla innegociable 5 obliga a hacer. Ese
  -- balde queda entonces con saldo cero y con DOS movimientos en el kardex: la entrada original,
  -- cuyo documento esta ahora en estado anulada, y su reversion, de clase reversion. Los dos
  -- existen, de modo que un "exists" a secas los daba por buenos. Pero vencimiento_de_lote descarta
  -- a proposito exactamente esos dos -por eso lo hace: para que una fecha corregida por anulacion no
  -- vuelva a regir- y devuelve NULO. El ajuste de entrada aprobado escribia entonces un movimiento
  -- sin fecha de vencimiento, y un lote sin fecha queda fuera del bloqueo de la regla innegociable
  -- 3: producto vencido despachable. La condicion tiene que mirar lo MISMO que mira
  -- vencimiento_de_lote, y de ahi el filtro de clase y de estado del documento.
  --
  -- La comprobacion se repite al aprobar (decidir_solicitud), porque entre la solicitud y la
  -- decision puede pasar lo mismo que con el saldo: que el estado cambie. Y puede cambiar por esta
  -- via precisamente: que el documento que sostenia el balde se anule en el intervalo.
  -- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10). La condicion que sigue estaba escrita a mano
  -- aqui y otra vez en decidir_solicitud, y el Paso 15 la necesitaba una tercera vez para la toma de
  -- inventario. Tres copias de la misma regla pueden separarse sin que nadie lo note, que es lo que
  -- los asuntos P5, P29 y P36 describen. El predicado vive ahora en
  -- interno.balde_con_historia_viva (migracion 0041) y las tres la invocan. El cuerpo es
  -- EXACTAMENTE el que habia -misma consulta, mismos dos filtros- y toda la explicacion de por que
  -- cada palabra importa se conserva arriba, que es donde se escribio.
  if v_tipo = 'ajuste' and v_sentido = 'entrada' then
    if not interno.balde_con_historia_viva(v_producto, v_lote, v_almacen) then
      raise exception 'El lote % del producto % no existe en el kardex del almacén %, de modo que no '
        'hay existencia que corregir. Un ajuste de entrada corrige la cantidad de un lote que el '
        'sistema ya conoce; para ingresar un lote nuevo se usa la recepción, que exige factura, '
        'registro sanitario y fecha de vencimiento.',
        coalesce(v_lote, 'sin lote'), v_producto, v_almacen using errcode = 'MDVAL';
    end if;
  end if;

  -- -------------------------------------------------------------------------------------
  -- UNA BAJA POR VENCIMIENTO EXIGE QUE EL LOTE ESTE VENCIDO
  -- -------------------------------------------------------------------------------------
  -- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 14 (M09). Hallazgo del propietario en el recorrido
  -- manual del cierre. Propuesta por Claude; SUJETA A REVISION DEL PROPIETARIO.
  --
  -- QUE SE PODIA HACER ANTES. Pedir -y aprobar- una baja de tipo `baja_vencimiento` sobre un lote
  -- con mas de tres anos de vida util por delante. La base la aceptaba y el kardex quedaba con un
  -- documento de baja cuya causa declarada era el vencimiento de un lote que no estaba vencido. Es
  -- la misma clase de defecto que el asunto P35: un documento que AFIRMA un hecho que no ocurrio, y
  -- que un auditor lee como cierto porque el sistema lo grabo.
  --
  -- POR QUE SE RECHAZA Y NO SE CORRIGE SOLO. Se podria pensar en reclasificar en silencio la
  -- solicitud como `baja_deterioro`, y seria peor: cambiaria lo que la persona declaro. La causa de
  -- una baja la declara quien la pide y queda en su motivo escrito; lo que la base puede hacer es
  -- impedir que la causa declarada contradiga un dato que ella misma conoce.
  --
  -- SE JUZGA CONTRA hoy_institucional Y NO CONTRA current_date (asunto P27): con la sesion del
  -- servidor en UTC, un lote que vence hoy se consideraria vencido desde las siete de la noche de
  -- ayer hora de Colombia. Se usa `<=` porque un lote que vence HOY ya no es despachable, que es el
  -- mismo criterio de la regla innegociable 3 y el que usan registrar_salida y
  -- solicitar_liberacion_cuarentena.
  --
  -- UN LOTE SIN FECHA DE VENCIMIENTO TAMBIEN SE RECHAZA, y conviene decir por que: no es un olvido
  -- del dato, es que un producto que no caduca -un insumo- no puede darse de baja POR VENCIMIENTO.
  -- Para retirarlo esta la baja por deterioro, y el mensaje lo dice.
  --
  -- El codigo es MDVAL, el que ya usa el sistema para el dato de entrada incoherente, por decision
  -- expresa del propietario de no agregar codigos nuevos en este paso mas alla de MDDUA.
  if v_tipo = 'baja_vencimiento' then
    v_vencimiento := public.vencimiento_de_lote(v_producto, v_lote, v_almacen);
    if v_vencimiento is null then
      raise exception 'El lote % del producto % no tiene fecha de vencimiento, de modo que no puede '
        'darse de baja POR VENCIMIENTO. Si hay que retirarlo, use la baja por deterioro y explique la '
        'causa en el motivo.', coalesce(v_lote, 'sin lote'), v_producto using errcode = 'MDVAL';
    end if;
    if v_vencimiento > public.hoy_institucional() then
      raise exception 'El lote % del producto % vence el % y todavía no está vencido, de modo que no '
        'puede darse de baja POR VENCIMIENTO: el documento afirmaría un hecho que no ocurrió. Si hay '
        'que retirarlo por otra causa, use la baja por deterioro y explíquela en el motivo.',
        coalesce(v_lote, 'sin lote'), v_producto, to_char(v_vencimiento, 'DD/MM/YYYY')
        using errcode = 'MDVAL';
    end if;
  end if;

  -- -------------------------------------------------------------------------------------
  -- R8. El saldo debe alcanzar para lo que se propone retirar (decision D5)
  -- -------------------------------------------------------------------------------------
  -- Se evalua con el bloqueo ya tomado. Un ajuste de ENTRADA no se mide contra el saldo: suma
  -- existencia que el sistema no tenia registrada, y el balde puede incluso estar en cero. Lo que SI
  -- se le exige es que el balde exista en el kardex, justo arriba.
  if v_tipo in ('baja_vencimiento', 'baja_deterioro') or v_sentido = 'salida' then
    v_saldo := public.saldo_de(v_producto, v_lote, v_almacen);
    if v_saldo <= 0 then
      raise exception 'El lote % del producto % no tiene existencia en el almacén %: no hay nada '
        'que retirar.', coalesce(v_lote, 'sin lote'), v_producto, v_almacen using errcode = 'MDR08';
    end if;
    if v_cantidad > v_saldo then
      raise exception 'El saldo disponible del lote % en el almacén % es de %. No es posible '
        'solicitar el retiro de %.', coalesce(v_lote, 'sin lote'), v_almacen, v_saldo, v_cantidad
        using errcode = 'MDR08';
    end if;
  end if;

  v_consecutivo := public.siguiente_consecutivo(
    case when v_tipo = 'ajuste' then 'solicitud_ajuste' else 'solicitud_baja' end);

  insert into solicitud_aprobacion (
    consecutivo, tipo, producto_codigo, lote, almacen_codigo, cantidad, sentido, motivo,
    solicitante_id, estado, creado_por
  ) values (
    v_consecutivo, v_tipo, v_producto, v_lote, v_almacen, v_cantidad, v_sentido, v_motivo,
    v_usuario, 'pendiente', v_usuario
  );

  perform public.registrar_bitacora(
    'solicitar_baja_o_ajuste', 'solicitud_aprobacion', v_consecutivo,
    jsonb_build_object('tipo', v_tipo, 'producto', v_producto, 'lote', v_lote,
                       'almacen', v_almacen, 'almacen_tipo', v_tipo_almacen,
                       'cantidad', v_cantidad, 'sentido', v_sentido));

  return v_consecutivo;
end;
$$;

grant execute on function public.solicitar_baja_o_ajuste(jsonb) to authenticated;
