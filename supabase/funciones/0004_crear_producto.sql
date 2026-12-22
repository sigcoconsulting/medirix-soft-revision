-- Funciones, archivo 0004. crear_producto.
--
-- Crea un producto en el maestro. Recibe los datos como un objeto jsonb cuyas llaves son los
-- nombres de las columnas. Verifica la sesion y el permiso maestros/editar, valida la matriz de
-- aplicabilidad para dar un mensaje preciso, y luego inserta. La insercion vuelve a chocar con
-- las restricciones de la tabla (matriz, formato del codigo, factor positivo, tipo de unidad por
-- clave foranea compuesta), que son la barrera dura e inviolable; la validacion previa solo
-- adelanta un mensaje claro. Si no se entrega codigo_interno, se autogenera con la secuencia
-- seq_producto en el formato PR-000000. Devuelve el codigo del producto creado.
--
-- REGISTROS SANITARIOS (NOTA DE IMPLEMENTACION, 2026-10-27, Paso 8 / M03). El registro sanitario
-- INVIMA vive en la tabla aparte registro_sanitario, uno a muchos con producto, porque un producto
-- puede amparar varios registros a la vez (criterio 5 de la ficha M03). La matriz de aplicabilidad
-- lo declara obligatorio para medicamento, dispositivo medico y reactivo de diagnostico, y opcional
-- para insumo. Esa obligatoriedad no puede ser una restriccion de columna de producto porque el
-- dato no esta en producto; y el codigo del producto se autogenera aqui dentro, de modo que para un
-- producto nuevo los registros SOLO pueden crearse dentro de esta misma transaccion. Por eso
-- crear_producto recibe p_datos->'registros' (una lista de objetos con numero, titular,
-- fecha_expedicion, fecha_vencimiento y estado), exige al menos uno para las categorias que lo
-- requieren, e inserta cada uno apuntando al codigo recien creado. Si cualquier registro falla, la
-- transaccion entera se revierte y el producto no queda a medias. En modo edicion, en cambio, los
-- registros se agregan por escritura directa a registro_sanitario (el codigo ya existe) y su estado
-- se corrige por actualizacion directa; nada se borra (regla R5). Esta decision se propone por
-- necesidad tecnica; sujeta a revision del propietario.

create or replace function public.crear_producto(p_datos jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_categoria categoria_producto;
  v_codigo text;
  v_validacion jsonb;
  v_registros jsonb;
  v_registro jsonb;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('maestros', 'editar');

  if not (p_datos ? 'categoria') or (p_datos ->> 'categoria') is null then
    raise exception 'Falta la categoria del producto.' using errcode = 'MDVAL';
  end if;
  v_categoria := (p_datos ->> 'categoria')::categoria_producto;

  -- Validacion de la matriz, para un mensaje especifico antes de la restriccion de la tabla.
  v_validacion := public.validar_aplicabilidad(v_categoria, p_datos);
  if not (v_validacion ->> 'valido')::boolean then
    raise exception 'El producto no cumple la matriz de la categoria %. Faltan: %. Sobran: %.',
      v_categoria,
      coalesce(nullif(v_validacion ->> 'faltantes', '[]'), 'ninguno'),
      coalesce(nullif(v_validacion ->> 'no_aplicables_con_valor', '[]'), 'ninguno')
      using errcode = 'MDR01';
  end if;

  -- Registros sanitarios recibidos. Debe ser una lista; si no viene, se trata como lista vacia.
  v_registros := coalesce(p_datos -> 'registros', '[]'::jsonb);
  if jsonb_typeof(v_registros) <> 'array' then
    raise exception 'El campo registros debe ser una lista de registros sanitarios.'
      using errcode = 'MDVAL';
  end if;

  -- Obligatoriedad del registro sanitario segun la matriz (mecanismo tabla_aparte): medicamento,
  -- dispositivo medico y reactivo de diagnostico exigen al menos uno; insumo lo admite opcional.
  if v_categoria in ('medicamento', 'dispositivo_medico', 'reactivo_diagnostico')
     and jsonb_array_length(v_registros) = 0 then
    raise exception 'La categoria % exige al menos un registro sanitario INVIMA.', v_categoria
      using errcode = 'MDR01';
  end if;

  -- Codigo interno: el entregado, o uno nuevo de la secuencia con formato PR-000000.
  v_codigo := coalesce(
    nullif(btrim(p_datos ->> 'codigo_interno'), ''),
    'PR-' || lpad(nextval('seq_producto')::text, 6, '0')
  );

  insert into producto (
    codigo_interno, descripcion, categoria, principio_activo, forma_farmaceutica, concentracion,
    marca, serie, clase_riesgo, clase_riesgo_reactivo, vida_util, fabricante,
    unidad_base_id, presentacion_comercial_id, factor_conversion, unidad_medida_normativa_id,
    permite_fraccionamiento, condicion_conservacion, stock_minimo, codigo_barras,
    condicion_control, estado, creado_por
  ) values (
    v_codigo,
    p_datos ->> 'descripcion',
    v_categoria,
    p_datos ->> 'principio_activo',
    p_datos ->> 'forma_farmaceutica',
    p_datos ->> 'concentracion',
    p_datos ->> 'marca',
    p_datos ->> 'serie',
    (p_datos ->> 'clase_riesgo')::clase_riesgo,
    (p_datos ->> 'clase_riesgo_reactivo')::clase_riesgo_reactivo,
    p_datos ->> 'vida_util',
    p_datos ->> 'fabricante',
    (p_datos ->> 'unidad_base_id')::int,
    (p_datos ->> 'presentacion_comercial_id')::int,
    (p_datos ->> 'factor_conversion')::numeric,
    (p_datos ->> 'unidad_medida_normativa_id')::int,
    coalesce((p_datos ->> 'permite_fraccionamiento')::boolean, false),
    (p_datos ->> 'condicion_conservacion')::condicion_conservacion,
    coalesce((p_datos ->> 'stock_minimo')::numeric, 0),
    p_datos ->> 'codigo_barras',
    p_datos ->> 'condicion_control',
    coalesce((p_datos ->> 'estado')::estado_activo, 'activo'),
    v_usuario
  );

  -- Insercion de cada registro sanitario apuntando al codigo recien creado. El numero es
  -- obligatorio en cada registro; el estado usa su valor por omision (vigente) si no viene. La
  -- clave foranea producto_codigo ya esta satisfecha porque el producto se acaba de insertar.
  for v_registro in select * from jsonb_array_elements(v_registros)
  loop
    if nullif(btrim(v_registro ->> 'numero'), '') is null then
      raise exception 'Cada registro sanitario requiere un numero.' using errcode = 'MDVAL';
    end if;
    insert into registro_sanitario (
      producto_codigo, numero, titular, fecha_expedicion, fecha_vencimiento, estado, creado_por
    ) values (
      v_codigo,
      v_registro ->> 'numero',
      v_registro ->> 'titular',
      (v_registro ->> 'fecha_expedicion')::date,
      (v_registro ->> 'fecha_vencimiento')::date,
      coalesce((v_registro ->> 'estado')::estado_registro_sanitario, 'vigente'),
      v_usuario
    );
  end loop;

  perform public.registrar_bitacora(
    'crear_producto', 'producto', v_codigo, jsonb_build_object('categoria', v_categoria));

  return v_codigo;
end;
$$;

grant execute on function public.crear_producto(jsonb) to authenticated;
