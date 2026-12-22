-- Funciones, archivo 0001. Apoyo del dominio para las funciones del Paso 4.
--
-- Aqui viven las piezas internas que repiten todas las funciones de negocio: identificar al
-- usuario de la sesion, exigir un permiso, escribir en la bitacora, calcular el saldo de un
-- lote con bloqueo, saber si un lote esta vencido o bloqueado por una solicitud pendiente, y
-- proponer el lote que debe salir primero. Ninguna de estas funciones recibe el identificador
-- del usuario como parametro: siempre lo toman de la sesion con auth.uid(). Todas se declaran
-- SECURITY DEFINER y son propiedad de postgres, de modo que pueden leer y escribir donde el
-- rol de la API no tiene permiso directo. Esa es la razon por la que existen (docs/05).
--
-- search_path se fija a public en cada funcion para que una ruta de busqueda manipulada por el
-- invocante no pueda desviar a que tablas apuntan. auth.uid() se referencia con su esquema.
--
-- Codigos de error estables que devuelven las funciones. El cliente los lee en error.code y no
-- dependen del idioma ni de la redaccion del mensaje:
--   MDSES  no hay sesion, o el usuario no existe o esta inactivo
--   MDPER  el usuario no tiene el permiso requerido
--   MDVAL  dato de entrada invalido o incoherente
--   MDR01  faltan campos obligatorios de la categoria (regla R1)
--   MDR02  recepcion sin factura (regla R2)
--   MDR03  lote vencido, no despachable (regla R3)
--   MDR06  se eligio un lote distinto al propuesto sin justificacion (regla R6)
--   MDR08  saldo insuficiente, la operacion dejaria saldo negativo (regla R8)
--   MDR12  operacion no permitida por el tipo de almacen (regla R12)
--   MDCUA  operacion prohibida sobre existencias que estan en un almacen de CUARENTENA: la salida a
--          consumo y el traslado ordinario desde cuarentena (regla R12, modulo M08). Se distingue de
--          MDR12 porque la pantalla de cuarentena tiene que decirle al operario por donde SI puede
--          mover ese producto -liberacion aprobada, devolucion al proveedor o baja- y ese mensaje no
--          sirve para los demas rechazos por tipo de almacen, que siguen usando MDR12
--   MDR13  motivo mas corto que el minimo, o solicitud en estado invalido (regla R13)
--   MDBLQ  lote bloqueado por una solicitud de baja o ajuste pendiente (regla R13)
--   MDDUA  aprobacion dual: quien decide una baja o un ajuste es el mismo que la solicito. Se
--          distingue de MDPER porque el usuario SI tiene la facultad de decidir: lo que falta no es
--          el permiso sino la segunda persona, y la pantalla tiene que decir eso y no "no tiene
--          permiso". La liberacion de cuarentena queda exenta por decision del Paso 13 (modulo M09)
--   MDR16  la anulacion no procede: fuera de plazo o con movimiento posterior (regla R16)
--   MDLOT  el lote ya existe en el kardex con otra fecha de vencimiento (un lote, un vencimiento)
--   MDZON  no esta declarada la zona horaria de la institucion, o se intento guardar una invalida
--   MDTOM  linea de toma de inventario desactualizada: el balde de esa linea tuvo un movimiento
--          DESPUES de registrarse el conteo, de modo que lo contado ya no corresponde a lo que hay
--          en el estante (modulo M10, decision D3 del Paso 15). Se distingue de MDVAL porque el dato
--          que el operario escribio no es invalido: era correcto y dejo de serlo, y lo que la
--          pantalla tiene que pedirle no es corregir una cifra sino volver a contar. El mensaje
--          nombra cada linea desactualizada y cada documento que la movio. La deteccion compara el
--          id del movimiento contra el guardado al capturar, nunca la marca de tiempo
-- Y estos seis, que el sistema devuelve desde pasos anteriores y faltaban en esta lista. La omision
-- se detecto en la auditoria del Paso 13, al escribir la tabla resumen de CLAUDE.md: el encabezado de
-- este archivo es la lista CANONICA, de modo que un codigo ausente aqui deja la tabla sin respaldo.
--   MDR01  (ya arriba) ademas cubre el campo prohibido por la categoria
--   MDR11  no conformidad tecnica sin motivo escrito (regla R11, registrar_recepcion)
--   MDEXC  la cantidad entregada supera la solicitada (registrar_salida)
--   MDSIG  cambio de la sigla institucional con actas de recepcion ya emitidas (migraciones 0016 y
--          0017, disparador interno.proteger_sigla_institucional)
--   MDP24  recepcion de un proveedor que no esta aprobado (asunto P24, registrar_recepcion)
--   MDPRV  dato de proveedor no admitido (migracion 0020, columnas retiradas por habeas data)
--   MDRRE  clase de riesgo de reactivo incoherente con la categoria (migracion 0021)

-- NOTA DE IMPLEMENTACION. 2026-10-28. Este archivo creaba antes dos objetos de esquema persistente:
-- la tabla interno.consecutivo_control y la secuencia seq_producto. Ambos se trasladaron a la capa de
-- migraciones, que es donde debe nacer todo esquema persistente: consecutivo_control a la migracion
-- 0010 (junto a la infraestructura de consecutivos) y seq_producto a la 0005 (junto a la tabla
-- producto a la que sirve). El motivo fue un defecto de construccion: la capa de funciones se aplica
-- DESPUES de todas las migraciones (bd:aplicar-seguridad corre tras bd:migrar), de modo que una
-- migracion no puede depender de un objeto creado aqui. La migracion 0017 hacia "alter table
-- interno.consecutivo_control" y fallaba sobre una base vacia. A partir de ahora la capa de funciones
-- contiene SOLO funciones y politicas reaplicables, nunca tablas ni secuencias. El esquema interno ya
-- existe cuando estas funciones se aplican, porque lo crean la migracion 0001 y el propio bd:migrar.

-- ---------------------------------------------------------------------------------------
-- usuario_de_sesion. Devuelve el identificador del usuario de la sesion y falla si no hay
-- sesion o si el usuario no existe o esta inactivo. Es la primera linea de toda funcion.
-- ---------------------------------------------------------------------------------------
create or replace function public.usuario_de_sesion()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_id uuid := auth.uid();
begin
  if v_id is null then
    raise exception 'No hay una sesion iniciada. Inicie sesion para continuar.'
      using errcode = 'MDSES';
  end if;
  if not exists (select 1 from usuario u where u.id = v_id and u.estado = 'activo') then
    raise exception 'Su usuario no existe o esta inactivo. Contacte al administrador.'
      using errcode = 'MDSES';
  end if;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- exigir_permiso. Falla con MDPER si el usuario de la sesion no tiene permitido (modulo,
-- accion) en la matriz de permisos. El superadministrador pasa por la fila comodin.
-- ---------------------------------------------------------------------------------------
create or replace function public.exigir_permiso(p_modulo text, p_accion text)
returns void
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.tiene_permiso(p_modulo, p_accion) then
    raise exception 'No tiene permiso para % en el modulo %. Solicite autorizacion.',
      p_accion, p_modulo
      using errcode = 'MDPER';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- registrar_bitacora. Escribe una fila en el registro permanente de acciones. La API no puede
-- escribir en bitacora (no hay politica de insercion); solo esta funcion, como propietaria.
-- ---------------------------------------------------------------------------------------
create or replace function public.registrar_bitacora(
  p_accion text, p_entidad text, p_entidad_id text, p_detalle jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into bitacora (usuario_id, accion, entidad, entidad_id, detalle, creado_por)
  values (auth.uid(), p_accion, p_entidad, p_entidad_id, p_detalle, auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------------------
-- bloquear_saldo. Toma un bloqueo de transaccion sobre el "balde" (producto, lote, almacen)
-- para que dos salidas simultaneas del mismo lote se serialicen y nunca produzcan saldo
-- negativo (regla R8). El bloqueo se libera solo al terminar la transaccion. No bloquea filas
-- del kardex (que son inmutables y se agregan), sino una llave logica calculada del balde.
-- ---------------------------------------------------------------------------------------
create or replace function public.bloquear_saldo(p_producto text, p_lote text, p_almacen text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(
    hashtextextended(p_producto || '|' || coalesce(p_lote, '') || '|' || p_almacen, 0)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------
-- saldo_de. Saldo vigente de un balde (producto, lote, almacen): entradas menos salidas. Es
-- el mismo calculo de vw_saldo pero para una sola combinacion. lote puede ser nulo y se
-- compara con "is not distinct from" para que nulo case con nulo.
-- ---------------------------------------------------------------------------------------
create or replace function public.saldo_de(p_producto text, p_lote text, p_almacen text)
returns numeric
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(case when signo = 'entrada' then cantidad else -cantidad end), 0)
  from movimiento_kardex
  where producto_codigo = p_producto
    and lote is not distinct from p_lote
    and almacen_codigo = p_almacen;
$$;

-- ---------------------------------------------------------------------------------------
-- vencimiento_de_lote. Fecha de vencimiento congelada de un lote en un almacen, tomada de sus
-- movimientos. Sirve para evaluar el bloqueo por vencimiento sin confiar en un dato del cliente.
--
-- NOTA DE IMPLEMENTACION. 2026-11-03. NO MIRA LO ANULADO, y eso es parte de la regla innegociable 3.
-- Antes tomaba el max(fecha_vencimiento) de TODOS los movimientos del balde. Desde que
-- registrar_recepcion impone un solo vencimiento por lote (asunto P30, codigo MDLOT) hay un unico
-- camino por el que un lote puede llevar dos fechas: que la primera se digitara mal y se corrigiera
-- por anulacion, que es el camino legitimo y el que la regla innegociable 5 obliga a usar. En ese
-- caso el movimiento equivocado queda en el kardex para siempre, y un max() que lo mirara devolveria
-- la fecha MAYOR de las dos. Si la equivocada era la mayor -escribir 2029 donde iba 2028, que es el
-- error de digitacion tipico- el lote quedaria amparado hasta 2029 y el bloqueo por vencimiento
-- permitiria despachar producto vencido, que es exactamente lo que la regla innegociable 3 prohibe.
-- Por eso se excluyen los movimientos de documentos anulados y los de clase reversion que la
-- anulacion agrega. Queda coherente con vw_saldo, que descarta el balde cuyo saldo neto es cero y
-- por tanto ya no muestra la fecha corregida por anulacion.
-- ---------------------------------------------------------------------------------------
create or replace function public.vencimiento_de_lote(p_producto text, p_lote text, p_almacen text)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select max(k.fecha_vencimiento)
  from movimiento_kardex k
  join documento d on d.consecutivo = k.documento_consecutivo
  where k.producto_codigo = p_producto
    and k.lote is not distinct from p_lote
    and k.almacen_codigo = p_almacen
    and k.clase <> 'reversion'
    and d.estado <> 'anulada';
$$;

-- ---------------------------------------------------------------------------------------
-- lote_bloqueado_por_solicitud. Verdadero si existe una solicitud de baja o ajuste pendiente
-- sobre el balde, que bloquea el despacho de ese lote mientras se decide (regla R13).
-- ---------------------------------------------------------------------------------------
create or replace function public.lote_bloqueado_por_solicitud(
  p_producto text, p_lote text, p_almacen text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from solicitud_aprobacion s
    where s.producto_codigo = p_producto
      and s.lote is not distinct from p_lote
      and s.almacen_codigo = p_almacen
      and s.estado = 'pendiente'
  );
$$;

-- ---------------------------------------------------------------------------------------
-- consecutivo_solicitud_pendiente. Consecutivo de la solicitud pendiente que bloquea un balde, o
-- nulo si no hay ninguna. Es la hermana de lote_bloqueado_por_solicitud: esa responde SI o NO, y
-- esta responde CUAL.
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Nace de la decision D4 de la
-- orden de etapa, que exige que el rechazo de una segunda solicitud sobre el mismo balde NOMBRE la
-- solicitud que ya esta en tramite. Un mensaje que dice "ya hay una solicitud pendiente" sin decir
-- cual obliga al operario a buscarla, y si la solicitud la creo otra persona puede no encontrarla.
--
-- QUIEN LA USA HOY, CON PRECISION: solo solicitar_baja_o_ajuste. solicitar_liberacion_cuarentena
-- (Paso 13) sigue usando lote_bloqueado_por_solicitud, que responde SI o NO, y su mensaje de rechazo
-- no nombra la solicitud. No se cambio esa funcion en este paso para no tocar una pieza ajena al
-- modulo por una mejora de redaccion; queda anotado en docs/13 como mejora disponible de una linea.
-- Conviene no afirmar aqui que la definicion del bloqueo esta en un solo sitio, porque no lo esta:
-- esta en dos funciones hermanas que hacen la misma consulta y devuelven cosas distintas.
--
-- Devuelve el de fecha de solicitud mas antigua si por cualquier motivo hubiera mas de una. Hoy es
-- imposible -las dos funciones de solicitud rechazan la segunda con MDBLQ-, pero la funcion no
-- depende de esa garantia para no mentir.
-- ---------------------------------------------------------------------------------------
create or replace function public.consecutivo_solicitud_pendiente(
  p_producto text, p_lote text, p_almacen text
)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select s.consecutivo
  from solicitud_aprobacion s
  where s.producto_codigo = p_producto
    and s.lote is not distinct from p_lote
    and s.almacen_codigo = p_almacen
    and s.estado = 'pendiente'
  order by s.fecha_solicitud, s.consecutivo
  limit 1;
$$;

-- ---------------------------------------------------------------------------------------
-- lote_propuesto_fefo. Lote que debe salir primero en un almacen: el de vencimiento mas
-- proximo entre los que tienen saldo positivo y no estan vencidos (regla R6, primero en
-- vencer primero en salir). Un lote sin fecha de vencimiento (insumo) va al final.
--
-- "No estan vencidos" se juzga contra hoy_institucional() y no contra current_date (asunto
-- P27, migracion 0029): con la zona del servidor en UTC, el lote que vence hoy quedaria
-- excluido de la propuesta desde las siete de la noche de ayer hora de Colombia.
-- ---------------------------------------------------------------------------------------
create or replace function public.lote_propuesto_fefo(p_producto text, p_almacen text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select s.lote
  from (
    select lote, fecha_vencimiento,
           sum(case when signo = 'entrada' then cantidad else -cantidad end) as saldo
    from movimiento_kardex
    where producto_codigo = p_producto and almacen_codigo = p_almacen
    group by lote, fecha_vencimiento
    having sum(case when signo = 'entrada' then cantidad else -cantidad end) > 0
  ) s
  where s.fecha_vencimiento is null or s.fecha_vencimiento > public.hoy_institucional()
  order by s.fecha_vencimiento asc nulls last
  limit 1;
$$;

-- ---------------------------------------------------------------------------------------
-- tipo_de_almacen_activo. Devuelve el tipo del almacen y falla con MDVAL si el almacen no existe
-- o esta inactivo. Centraliza una comprobacion que repiten el traslado, la liberacion y la
-- devolucion, y la hace completa: antes cada funcion comprobaba la EXISTENCIA leyendo el tipo, pero
-- no el ESTADO, de modo que se podia mover existencia hacia un almacen dado de baja.
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (traslados y cuarentena, M08). Propuesta por Claude;
-- sujeta a revision del propietario. La orden de etapa exige que el traslado valide "que el almacen
-- origen y el almacen destino existan, esten activos y sean distintos"; la comprobacion de estado no
-- existia y se agrega aqui, en un solo lugar, para que las tres funciones la hereden identica.
-- ---------------------------------------------------------------------------------------
create or replace function public.tipo_de_almacen_activo(p_codigo text)
returns tipo_almacen
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tipo tipo_almacen;
  v_estado estado_activo;
begin
  if p_codigo is null then
    raise exception 'Indique el almacén.' using errcode = 'MDVAL';
  end if;
  select tipo, estado into v_tipo, v_estado from almacen where codigo = p_codigo;
  if v_tipo is null then
    raise exception 'El almacén % no existe.', p_codigo using errcode = 'MDVAL';
  end if;
  if v_estado <> 'activo' then
    raise exception 'El almacén % está inactivo y no admite movimientos. Actívelo en el maestro de '
      'almacenes o elija otro.', p_codigo using errcode = 'MDVAL';
  end if;
  return v_tipo;
end;
$$;

-- Estas funciones de apoyo las invocan solo las funciones de negocio del Paso 4, que son
-- propiedad de postgres y por eso pueden llamarlas sin privilegio concedido. No se concede
-- ejecucion a anon ni a authenticated: ninguna es un punto de entrada de la API.
