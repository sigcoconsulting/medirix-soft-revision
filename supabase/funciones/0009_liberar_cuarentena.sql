-- Funciones, archivo 0009. liberar_cuarentena.
--
-- Mueve uno o varios lotes desde un almacen de cuarentena hacia un almacen general. Es la unica
-- salida legitima de cuarentena hacia el inventario disponible (reglas R11 y R12): un traslado
-- ordinario no puede sacar de cuarentena (lo rechaza registrar_traslado con MDCUA), pero la
-- liberacion si, porque representa la decision del responsable tecnico de que el producto retenido
-- ya cumple y puede consumirse. Por cada linea escribe una salida de la cuarentena y una entrada al
-- general, bajo un mismo documento, en una sola transaccion. El saldo global no cambia.
--
-- ESTA FUNCION ESTA CERRADA A LA API. NO SE PUEDE INVOCAR DESDE EL NAVEGADOR.
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (traslados y cuarentena, M08). Decision propuesta por
-- Claude y RATIFICADA por el propietario al cerrar el asunto P38. Se deja anotada aqui de forma
-- autosuficiente porque la conversacion que la origino se borra al cerrar el paso.
--
-- LA LIBERACION TIENE UNA SOLA VIA, Y ESTA FUNCION NO ES ESA VIA: ES SU EJECUTOR. El tramite
-- completo, y el unico que existe, es de dos pasos:
--
--   paso 1. solicitar_liberacion_cuarentena (funciones/0020) crea la solicitud con su motivo
--           escrito, NO toca el inventario y deja el lote bloqueado mientras se decide.
--   paso 2. decidir_solicitud (funciones/0011) aprueba o rechaza. Al APROBAR, y solo entonces,
--           invoca esta funcion, que es la que escribe el documento y los dos movimientos.
--
-- POR QUE SE CERRO LA VIA DIRECTA. Hasta este paso esta funcion estaba abierta a la API y un rol con
-- el permiso cuarentena/liberar podia liberar en un solo paso, sin solicitud y sin motivo escrito. La
-- ficha docs/modulos/M08_traslados_cuarentena.md exige que la liberacion ocurra "por el mismo
-- mecanismo de la bandeja de pendientes", y dos puertas donde la ficha describe una dejaban dos
-- consecuencias indeseables: una liberacion sin motivo escrito que nadie puede auditar, y un
-- indicador de "liberados en el mes" que no podia afirmar que lo contado tuviera aprobacion
-- registrada, porque por la via directa no quedaba ninguna solicitud. Cerrada la via directa, las
-- dos cosas se arreglan solas: toda liberacion nace de una solicitud con motivo y toda liberacion
-- tiene una decision registrada con su decisor y su marca temporal.
--
-- COMO SE CIERRA, Y POR QUE NO HACE FALTA UNA MIGRACION PARA ELLO. Esta funcion no nace en una
-- migracion: vive en supabase/funciones, que es la capa REAPLICABLE, y su exposicion a la API no la
-- decide este archivo sino funciones/9999_cerrar_ejecucion_funciones.sql, que en cada
-- bd:aplicar-seguridad revoca la ejecucion de TODAS las funciones del esquema public a public, anon
-- y authenticated y despues reabre, una por una, solo los puntos de entrada legitimos. Basta, por
-- tanto, con RETIRAR su grant de ese archivo y de la lista blanca del verificador: en la proxima
-- aplicacion de seguridad queda cerrada. No se edita ninguna migracion aplicada y no hace falta una
-- nueva. Por eso tampoco lleva "grant execute" al final, a diferencia de las demas funciones de
-- negocio.
--
-- SE CONSERVA SU VERIFICACION INTERNA DE PERMISO, COMO DEFENSA EN PROFUNDIDAD. Aunque solo la pueda
-- invocar decidir_solicitud -que a su vez ya exigio solicitudes/decidir-, esta funcion sigue
-- exigiendo cuarentena/liberar. La consecuencia practica, que conviene tener presente al editar la
-- matriz de permisos: quien decide una liberacion necesita LAS DOS facultades. En la matriz por
-- defecto eso se cumple (el responsable tecnico tiene las dos, y el superadministrador por la fila
-- comodin), pero si alguna vez se concede solicitudes/decidir a un rol sin cuarentena/liberar, ese
-- rol podra rechazar una liberacion y no aprobarla, y la base responderia MDPER al aprobar. Es
-- deliberado: una liberacion mueve producto retenido al inventario disponible y que haga falta la
-- facultad explicita de liberarlo es la clase de redundancia que conviene conservar.
--
-- NO COMPRUEBA EL BLOQUEO POR SOLICITUD PENDIENTE, y eso es necesario y no un descuido: por la unica
-- via que existe, la solicitud que se esta aprobando es precisamente la que mantiene el lote
-- bloqueado. decidir_solicitud la marca como decidida ANTES de llamar aqui, de modo que el bloqueo ya
-- esta levantado cuando el movimiento se escribe; y si hubiera OTRA solicitud pendiente sobre el
-- mismo balde, solicitar_liberacion_cuarentena no habria permitido crear la segunda.
--
-- Reglas que impone: R12 el origen debe ser de tipo cuarentena y el destino de tipo general. R3 no se
-- libera un lote vencido -de cuarentena un lote vencido se devuelve al proveedor o se da de baja, no
-- se devuelve al inventario disponible-. R8 no se permite saldo negativo en la cuarentena. R4 la
-- marca temporal y el usuario responsable los fija el servidor.
--
-- Cabecera (p_cabecera): almacen_origen (cuarentena), almacen_destino (general), fecha_documento.
-- Linea (p_lineas[]): producto_codigo, lote, cantidad (unidad base). Devuelve el consecutivo.

-- La version anterior de este archivo repartia el trabajo entre un nucleo interno
-- (ejecutar_liberacion_cuarentena) y esta funcion como punto de entrada abierto. Cerrada la via
-- directa, ese reparto quedo sin objeto: hay un solo invocador y un solo escritor, de modo que la
-- indireccion solo agregaba una funcion mas que mantener. Se elimina de forma explicita para que no
-- quede inerte en una base donde una aplicacion anterior la hubiera creado.
drop function if exists public.ejecutar_liberacion_cuarentena(uuid, text, text, jsonb, date);

create or replace function public.liberar_cuarentena(p_cabecera jsonb, p_lineas jsonb)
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
  v_linea jsonb;
  v_num int := 0;
  v_producto text;
  v_lote text;
  v_cantidad numeric;
  v_vencimiento date;
  v_saldo numeric;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('cuarentena', 'liberar');

  v_origen := p_cabecera ->> 'almacen_origen';
  v_destino := p_cabecera ->> 'almacen_destino';
  if v_origen is null or v_destino is null then
    raise exception 'Indique el almacén de cuarentena de origen y el almacén general de destino.'
      using errcode = 'MDVAL';
  end if;
  if v_origen = v_destino then
    raise exception 'El origen y el destino de la liberación no pueden ser el mismo almacén.'
      using errcode = 'MDVAL';
  end if;

  v_tipo_origen := public.tipo_de_almacen_activo(v_origen);
  v_tipo_destino := public.tipo_de_almacen_activo(v_destino);

  -- R12. El origen debe ser cuarentena y el destino general. La liberacion solo saca de cuarentena
  -- hacia el inventario disponible, no entre otros tipos de almacen. Se conserva MDR12 -y no el
  -- codigo nuevo MDCUA- a proposito: MDCUA nombra la operacion PROHIBIDA sobre existencias
  -- retenidas, y esto es lo contrario, una liberacion mal dirigida.
  if v_tipo_origen <> 'cuarentena' then
    raise exception 'La liberación solo sale de un almacén de cuarentena. El almacén % no es de '
      'cuarentena.', v_origen using errcode = 'MDR12';
  end if;
  if v_tipo_destino <> 'general' then
    raise exception 'La liberación solo entra a un almacén general: el producto liberado queda '
      'disponible para despacho. El almacén % no es general.', v_destino using errcode = 'MDR12';
  end if;

  if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
    raise exception 'La liberación no tiene líneas. Agregue al menos un lote.'
      using errcode = 'MDVAL';
  end if;

  v_consecutivo := public.siguiente_consecutivo('traslado');
  insert into documento (
    consecutivo, tipo, fecha_documento, almacen_origen, almacen_destino,
    estado, usuario_id, creado_por
  ) values (
    v_consecutivo, 'traslado',
    -- Por defecto, hoy EN LA INSTITUCION (asunto P27, migracion 0029).
    coalesce((p_cabecera ->> 'fecha_documento')::date, public.hoy_institucional()),
    v_origen, v_destino, 'cerrada', v_usuario, v_usuario
  );

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_num := v_num + 1;
    v_producto := v_linea ->> 'producto_codigo';
    v_lote := nullif(btrim(v_linea ->> 'lote'), '');
    v_cantidad := (v_linea ->> 'cantidad')::numeric;

    if v_producto is null then
      raise exception 'La línea % no indica el producto a liberar.', v_num using errcode = 'MDVAL';
    end if;
    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'La línea % debe tener una cantidad positiva.', v_num using errcode = 'MDVAL';
    end if;

    perform public.bloquear_saldo(v_producto, v_lote, v_origen);

    -- R3. Un lote vencido no se libera: de cuarentena se da de baja o se devuelve al proveedor. Se
    -- evalua con el vencimiento congelado del lote contra HOY EN LA INSTITUCION, que resuelve
    -- hoy_institucional() con la zona declarada en configuracion y no current_date con la zona de la
    -- sesion del servidor (asunto P27, migracion 0029).
    v_vencimiento := public.vencimiento_de_lote(v_producto, v_lote, v_origen);
    if v_vencimiento is not null and v_vencimiento <= public.hoy_institucional() then
      raise exception 'El lote % del producto % venció el % y no puede liberarse: quedaría '
        'disponible para despacho. Devuélvalo al proveedor o solicite su baja.',
        v_lote, v_producto, to_char(v_vencimiento, 'DD/MM/YYYY')
        using errcode = 'MDR03';
    end if;

    -- R8. Saldo suficiente en la cuarentena, con el bloqueo ya tomado.
    v_saldo := public.saldo_de(v_producto, v_lote, v_origen);
    if v_cantidad > v_saldo then
      raise exception 'El saldo disponible del lote % en el almacén % es de %. No es posible '
        'liberar %.', v_lote, v_origen, v_saldo, v_cantidad using errcode = 'MDR08';
    end if;

    insert into documento_linea (
      documento_consecutivo, numero_linea, producto_codigo, lote, fecha_vencimiento,
      cantidad_solicitada, cantidad_recibida, almacen_destino, creado_por
    ) values (
      v_consecutivo, v_num, v_producto, v_lote, v_vencimiento,
      v_cantidad, v_cantidad, v_destino, v_usuario
    );

    -- Salida de la cuarentena y DESPUES entrada al general (decision D12, igual que el traslado).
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
    'liberar_cuarentena', 'documento', v_consecutivo,
    jsonb_build_object('lineas', v_num, 'origen', v_origen, 'destino', v_destino));

  return v_consecutivo;
end;
$$;

-- SIN "grant execute" A PROPOSITO. Ver el encabezado: la liberacion tiene una sola via, el tramite de
-- solicitud y aprobacion, y esta funcion solo la invoca decidir_solicitud, que es propiedad de
-- postgres y por tanto la ejecuta con el privilegio del dueno. Si algun dia apareciera abierta a la
-- API, el verificador scripts/_verificar-cierre-funciones.mjs debe fallar.
