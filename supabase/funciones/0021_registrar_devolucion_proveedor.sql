-- Funciones, archivo 0021. registrar_devolucion_proveedor.
--
-- Devuelve al proveedor existencia retenida en un almacen de cuarentena. Genera un documento propio
-- de tipo 'devolucion' con consecutivo de serie propia (DV-) y, por cada linea, un movimiento de
-- SALIDA de clase 'devolucion'. Es, junto con la liberacion aprobada y la baja, una de las tres
-- unicas salidas legitimas de un almacen de cuarentena (regla R12).
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (traslados y cuarentena, M08). Construida sobre la
-- decision D5 de la orden de etapa. Se deja anotada aqui de forma autosuficiente porque la
-- conversacion que la origino se borra al cerrar el paso.
--
-- EL PUNTO MAS IMPORTANTE DE ESTE ARCHIVO: LA BARRERA DEL PROVEEDOR APROBADO NO SE APLICA AQUI, Y NO
-- ES UN OLVIDO. La funcion registrar_recepcion rechaza recibir mercancia de un proveedor que no este
-- en estado 'aprobado' (codigo MDP24, asunto P24 de docs/13). Esa barrera NO se extiende a la
-- devolucion, y la razon es que extenderla produciria exactamente el dano que pretende evitar: a un
-- proveedor se le devuelve mercancia PRECISAMENTE cuando algo salio mal con el, y lo primero que
-- hace la institucion ante un incumplimiento es suspenderlo en el maestro. Si la devolucion exigiera
-- proveedor aprobado, el acto de suspender al proveedor dejaria su mercancia no conforme atrapada en
-- la cuarentena para siempre, sin poder devolverla ni al origen ni a ninguna parte. La barrera de
-- entrada y la de salida tienen propositos opuestos: una protege el inventario de lo que entra, la
-- otra permite deshacerse de lo que no debio entrar.
--
-- EL LOTE VENCIDO SI SE PUEDE DEVOLVER. No se comprueba la regla R3. Es deliberado y es la decision
-- D6: la regla innegociable 3 bloquea la "dispensacion, distribucion o administracion" de un lote
-- vencido, y una devolucion al proveedor no es ninguna de las tres: es sacarlo del inventario, que
-- es lo que la regla persigue. Si tambien se prohibiera, el producto vencido quedaria atrapado en la
-- cuarentena sin ninguna salida posible, que es peor en todo sentido.
--
-- Reglas que impone, todas en la base y no en la pantalla (CLAUDE.md, numeral critico 4):
--   R12  el origen DEBE ser un almacen de tipo cuarentena (MDR12). Una devolucion al proveedor
--        desde el almacen general no es una devolucion: es una baja, y la baja tiene su propio
--        tramite de aprobacion dual. Permitirla aqui abriria una via para retirar existencia del
--        inventario general sin pasar por esa aprobacion.
--   R8   no se permite saldo negativo: el saldo se calcula con bloqueo del balde dentro de la
--        transaccion, antes de insertar.
--   R13  un lote con una solicitud de aprobacion pendiente queda bloqueado (MDBLQ), generico por
--        tipo de solicitud (decision D8): no se devuelve al proveedor un lote cuya liberacion o
--        cuya baja esta pendiente de decision.
--   R4   la marca temporal del movimiento la fija el reloj de la base, no el cliente.
--
-- LA JUSTIFICACION ESCRITA ES OBLIGATORIA y su longitud minima es la PARAMETRIZADA
-- (parametro longitud_minima_motivo), la misma que exige el tramite de aprobacion. El umbral no se
-- cablea (CLAUDE.md, numeral 8). Devolver mercancia a un proveedor es un hecho que la institucion
-- tendra que sustentar ante el proveedor y ante un auditor, de modo que la exigencia de escribirlo
-- con detalle es la misma que para una baja.
--
-- Permiso requerido: cuarentena/devolver (responsable tecnico; el superadministrador por la fila
-- comodin). Se niega al auxiliar y al lider de almacen (migracion 0034 explica por que).
--
-- Cabecera (p_cabecera): almacen_origen (cuarentena), proveedor_id, justificacion, fecha_documento.
-- Linea (p_lineas[]): producto_codigo, lote, cantidad (unidad base). Devuelve el consecutivo.

create or replace function public.registrar_devolucion_proveedor(p_cabecera jsonb, p_lineas jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_consecutivo text;
  v_origen text;
  v_tipo_origen tipo_almacen;
  v_proveedor uuid;
  v_proveedor_estado estado_vigencia_proveedor;
  v_justificacion text;
  v_minimo int;
  v_linea jsonb;
  v_num int := 0;
  v_producto text;
  v_lote text;
  v_cantidad numeric;
  v_vencimiento date;
  v_saldo numeric;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('cuarentena', 'devolver');

  v_origen := p_cabecera ->> 'almacen_origen';
  if v_origen is null then
    raise exception 'Indique el almacén de cuarentena desde el que se devuelve.'
      using errcode = 'MDVAL';
  end if;

  -- R12. La devolucion se origina UNICAMENTE en un almacen de tipo cuarentena.
  v_tipo_origen := public.tipo_de_almacen_activo(v_origen);
  if v_tipo_origen <> 'cuarentena' then
    raise exception 'La devolución al proveedor solo se origina en un almacén de cuarentena. El '
      'almacén % no es de cuarentena: para retirar existencia del inventario general use el trámite '
      'de baja.', v_origen using errcode = 'MDR12';
  end if;

  -- Proveedor del maestro. Debe existir; su estado de vigencia NO se exige (ver el encabezado).
  v_proveedor := (p_cabecera ->> 'proveedor_id')::uuid;
  if v_proveedor is null then
    raise exception 'Indique el proveedor al que se devuelve la mercancía.' using errcode = 'MDVAL';
  end if;
  select estado_vigencia into v_proveedor_estado from proveedor where id = v_proveedor;
  if v_proveedor_estado is null then
    raise exception 'El proveedor indicado no existe.' using errcode = 'MDVAL';
  end if;

  -- Justificacion escrita obligatoria, con la longitud minima parametrizada.
  v_justificacion := nullif(btrim(p_cabecera ->> 'justificacion'), '');
  select coalesce((valor)::int, 120) into v_minimo
    from parametro where clave = 'longitud_minima_motivo';
  v_minimo := coalesce(v_minimo, 120);
  if v_justificacion is null or char_length(v_justificacion) < v_minimo then
    raise exception 'La devolución exige justificación escrita de al menos % caracteres: explique '
      'qué se devuelve, por qué y con qué soporte. Amplíe la justificación.', v_minimo
      using errcode = 'MDR13';
  end if;

  if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
    raise exception 'La devolución no tiene líneas. Agregue al menos un lote.'
      using errcode = 'MDVAL';
  end if;

  v_consecutivo := public.siguiente_consecutivo('devolucion');
  insert into documento (
    consecutivo, tipo, fecha_documento, proveedor_id, almacen_origen,
    estado, justificacion, usuario_id, creado_por
  ) values (
    v_consecutivo, 'devolucion',
    -- Por defecto, hoy EN LA INSTITUCION (asunto P27, migracion 0029).
    coalesce((p_cabecera ->> 'fecha_documento')::date, public.hoy_institucional()),
    v_proveedor, v_origen, 'cerrada', v_justificacion, v_usuario, v_usuario
  );
  -- almacen_destino queda NULO a proposito: la mercancia sale de la institucion y no entra a ningun
  -- almacen. La politica de lectura de documento la hace visible a quien tenga asignado el almacen
  -- de origen, que es la cuarentena, y eso es lo correcto.

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_num := v_num + 1;
    v_producto := v_linea ->> 'producto_codigo';
    v_lote := nullif(btrim(v_linea ->> 'lote'), '');
    v_cantidad := (v_linea ->> 'cantidad')::numeric;

    if v_producto is null then
      raise exception 'La línea % no indica el producto a devolver.', v_num using errcode = 'MDVAL';
    end if;
    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'La línea % debe tener una cantidad positiva.', v_num using errcode = 'MDVAL';
    end if;

    perform public.bloquear_saldo(v_producto, v_lote, v_origen);

    -- El vencimiento se copia al movimiento para dejar el dato congelado en el historico, pero NO
    -- bloquea la devolucion (ver el encabezado): un lote vencido en cuarentena se puede devolver.
    v_vencimiento := public.vencimiento_de_lote(v_producto, v_lote, v_origen);

    -- R13. Lote bloqueado por una solicitud pendiente de decision, generica por tipo (decision D8).
    if public.lote_bloqueado_por_solicitud(v_producto, v_lote, v_origen) then
      raise exception 'El lote % del producto % tiene una solicitud pendiente de decisión y está '
        'bloqueado. Decida esa solicitud antes de devolver el lote.', v_lote, v_producto
        using errcode = 'MDBLQ';
    end if;

    -- R8. Saldo suficiente en la cuarentena, con el bloqueo ya tomado.
    v_saldo := public.saldo_de(v_producto, v_lote, v_origen);
    if v_cantidad > v_saldo then
      raise exception 'El saldo retenido del lote % en el almacén % es de %. No es posible devolver '
        '%.', v_lote, v_origen, v_saldo, v_cantidad using errcode = 'MDR08';
    end if;

    -- almacen_destino de la LINEA es el almacen afectado, que aqui es la cuarentena de la que sale
    -- la mercancia. Es el mismo criterio con que registrar_salida escribe el almacen que despacha.
    insert into documento_linea (
      documento_consecutivo, numero_linea, producto_codigo, lote, fecha_vencimiento,
      cantidad_solicitada, cantidad_recibida, almacen_destino, observaciones, creado_por
    ) values (
      v_consecutivo, v_num, v_producto, v_lote, v_vencimiento,
      v_cantidad, v_cantidad, v_origen, v_justificacion, v_usuario
    );

    insert into movimiento_kardex (
      documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
      signo, cantidad, clase, usuario_id, creado_por
    ) values (
      v_consecutivo, v_producto, v_lote, v_vencimiento, v_origen,
      'salida', v_cantidad, 'devolucion', v_usuario, v_usuario
    );
  end loop;

  perform public.registrar_bitacora(
    'registrar_devolucion_proveedor', 'documento', v_consecutivo,
    jsonb_build_object('lineas', v_num, 'origen', v_origen, 'proveedor', v_proveedor,
                       'estado_vigencia_proveedor', v_proveedor_estado));

  return v_consecutivo;
end;
$$;

grant execute on function public.registrar_devolucion_proveedor(jsonb, jsonb) to authenticated;
