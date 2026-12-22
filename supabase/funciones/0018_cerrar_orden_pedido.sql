-- Funciones, archivo 0018. cerrar_orden_pedido (Paso 9, modulo M04).
--
-- NOTA DE IMPLEMENTACION. 2026-10-27. Paso 9 (ordenes de pedido, M04). Propuesta por Claude; se
-- construye sobre una decision expresa del propietario. No forma parte del contrato original.
--
-- Cierra manualmente una orden de pedido que aun tiene saldo pendiente (regla R14). Es una
-- decision humana, no derivable de los datos, de modo que se graba: enciende la bandera
-- cierre_manual y guarda la justificacion escrita en documento. A partir de ese momento la vista
-- vw_orden_pedido reporta la orden como cerrada.
--
-- POR QUE UNA FUNCION Y NO UNA ESCRITURA DIRECTA. documento no concede escritura a la API
-- (politicas/0002, solo select). El cierre pasa por esta funcion para que la barrera real valide
-- el permiso, exija la justificacion con su longitud minima y deje asiento en bitacora. Es
-- condicion expresa del propietario.
--
-- UNA ORDEN CERRADA NO SE REABRE. La funcion rechaza cerrar una orden ya anulada o ya cerrada
-- manualmente, y ninguna funcion apaga la bandera; como la escritura directa esta cerrada por RLS,
-- no hay camino para reabrir una orden cerrada.
--
-- Datos (p_datos): justificacion (obligatoria). El piso de 120 caracteres lo impone la restriccion
-- chk_documento_cierre_exige_justificacion de la tabla; aqui se aplica ademas el valor parametrico
-- longitud_minima_motivo, que puede ser mayor, para dar un mensaje claro antes de la restriccion.
-- Permiso requerido: ordenes/crear (cerrar una orden es facultad de quien la emite). Devuelve el
-- consecutivo de la orden cerrada.

create or replace function public.cerrar_orden_pedido(p_consecutivo text, p_datos jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_tipo tipo_documento;
  v_estado estado_documento;
  v_cierre_manual boolean;
  v_justificacion text;
  v_minimo int;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('ordenes', 'crear');

  select tipo, estado, cierre_manual
    into v_tipo, v_estado, v_cierre_manual
    from documento where consecutivo = p_consecutivo;
  if v_tipo is null then
    raise exception 'La orden % no existe.', p_consecutivo using errcode = 'MDVAL';
  end if;
  if v_tipo <> 'orden_pedido' then
    raise exception 'El documento % no es una orden de pedido.', p_consecutivo using errcode = 'MDVAL';
  end if;
  if v_estado = 'anulada' then
    raise exception 'La orden % esta anulada; no puede cerrarse.', p_consecutivo using errcode = 'MDVAL';
  end if;
  if v_cierre_manual then
    raise exception 'La orden % ya fue cerrada; una orden cerrada no se reabre ni se vuelve a '
      'cerrar.', p_consecutivo using errcode = 'MDVAL';
  end if;

  -- Justificacion obligatoria con la longitud minima parametrica (al menos 120 por el piso de la
  -- restriccion de la tabla).
  v_justificacion := nullif(btrim(p_datos ->> 'justificacion'), '');
  select coalesce((valor)::int, 120) into v_minimo
    from parametro where clave = 'longitud_minima_motivo';
  v_minimo := coalesce(v_minimo, 120);
  if v_justificacion is null or char_length(v_justificacion) < v_minimo then
    raise exception 'El cierre manual de una orden con saldo pendiente exige una justificacion '
      'escrita de al menos % caracteres. Amplie la justificacion.', v_minimo using errcode = 'MDR13';
  end if;

  -- Ademas de la bandera y la justificacion, se graba QUIEN cierra (migracion 0025), dato que el
  -- documento impreso debe mostrar junto a la justificacion como soporte auditable (regla R14).
  update documento
    set cierre_manual = true, justificacion_cierre = v_justificacion, cerrada_por = v_usuario
    where consecutivo = p_consecutivo;

  perform public.registrar_bitacora(
    'cerrar_orden_pedido', 'documento', p_consecutivo,
    jsonb_build_object('justificacion', v_justificacion));

  return p_consecutivo;
end;
$$;

grant execute on function public.cerrar_orden_pedido(text, jsonb) to authenticated;
