-- Funciones, archivo 0003. validar_aplicabilidad.
--
-- ARCHIVO GENERADO. No editar a mano. Se genera desde src/dominio/aplicabilidad.matriz.json con
-- `npm run generar:aplicabilidad`. El verificador scripts/_aplicabilidad-sql.mjs (cableado en
-- bd-migrar, bd-aplicar-seguridad y bd-probar-sql) falla de forma ruidosa si este archivo no
-- coincide con lo que ese JSON genera. Cualquier cambio a la matriz se hace en el JSON.
--
-- Materializa en la base la matriz de aplicabilidad de docs/04_matriz_aplicabilidad.md para los
-- campos del maestro de producto condicionados por la categoria. Es el equivalente de la
-- funcion de dominio validarAplicabilidad del front: recibe la categoria y un objeto de valores
-- y devuelve si es valido, que campos obligatorios faltan y que campos que no aplican llegaron
-- con valor. Un campo que no aplica y que trae dato indica un error de integracion que debe
-- rechazarse, no ignorarse.
--
-- Esta funcion da un mensaje preciso (que campo falta o sobra). La barrera dura es la
-- restriccion chk_producto_aplicabilidad de la tabla, que rechaza igual cualquier ruta de
-- escritura; esta funcion existe para explicar el rechazo antes de llegar a la restriccion.
-- La correspondencia de tipo de las unidades (base, comercial, normativa) no se valida aqui:
-- la impone de forma declarativa la clave foranea compuesta de la migracion 0012.
--
-- Es una funcion pura, sin efectos ni lectura de tablas, de modo que la interfaz puede
-- invocarla para validar en linea. Se concede ejecucion a authenticated.

create or replace function public.validar_aplicabilidad(
  p_categoria categoria_producto, p_valores jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_obligatorios text[];
  v_no_aplica text[];
  v_faltantes text[] := '{}';
  v_sobrantes text[] := '{}';
  v_campo text;
begin
  -- Campos obligatorios y campos que no aplican por categoria. Los opcionales (la serie del
  -- dispositivo, obligatoria solo cuando el dispositivo tiene numero de serie rastreable) no
  -- figuran ni en obligatorios ni en no_aplica. Generado desde la matriz.
  case p_categoria
    when 'medicamento' then
      v_obligatorios := array['principio_activo', 'forma_farmaceutica', 'concentracion', 'unidad_medida_normativa_id'];
      v_no_aplica := array['marca', 'serie', 'clase_riesgo', 'clase_riesgo_reactivo', 'vida_util'];
    when 'dispositivo_medico' then
      v_obligatorios := array['marca', 'clase_riesgo', 'vida_util'];
      v_no_aplica := array['principio_activo', 'forma_farmaceutica', 'concentracion', 'clase_riesgo_reactivo', 'unidad_medida_normativa_id'];
    when 'reactivo_diagnostico' then
      v_obligatorios := array['marca', 'clase_riesgo_reactivo'];
      v_no_aplica := array['principio_activo', 'forma_farmaceutica', 'concentracion', 'serie', 'clase_riesgo', 'vida_util', 'unidad_medida_normativa_id'];
    when 'insumo' then
      v_obligatorios := array['marca', 'vida_util', 'unidad_medida_normativa_id'];
      v_no_aplica := array['principio_activo', 'forma_farmaceutica', 'concentracion', 'serie', 'clase_riesgo', 'clase_riesgo_reactivo'];
  end case;

  -- Falta un obligatorio si la llave no viene, o viene nula, o viene como cadena vacia.
  foreach v_campo in array v_obligatorios loop
    if not (p_valores ? v_campo)
       or nullif(btrim(coalesce(p_valores ->> v_campo, '')), '') is null then
      v_faltantes := v_faltantes || v_campo;
    end if;
  end loop;

  -- Sobra un no_aplica si viene con un valor distinto de nulo o vacio.
  foreach v_campo in array v_no_aplica loop
    if (p_valores ? v_campo)
       and nullif(btrim(coalesce(p_valores ->> v_campo, '')), '') is not null then
      v_sobrantes := v_sobrantes || v_campo;
    end if;
  end loop;

  return jsonb_build_object(
    'valido', (array_length(v_faltantes, 1) is null and array_length(v_sobrantes, 1) is null),
    'faltantes', to_jsonb(v_faltantes),
    'no_aplicables_con_valor', to_jsonb(v_sobrantes)
  );
end;
$$;

grant execute on function public.validar_aplicabilidad(categoria_producto, jsonb) to authenticated;
