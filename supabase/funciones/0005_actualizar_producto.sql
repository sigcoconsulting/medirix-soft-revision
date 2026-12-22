-- Funciones, archivo 0005. actualizar_producto.
--
-- Actualiza un producto existente. Igual que crear_producto, recibe el registro completo como
-- objeto jsonb: la pantalla del maestro envia todos los campos del producto, no solo los
-- cambiados, de modo que el objeto representa el estado deseado completo. Verifica sesion y
-- permiso maestros/editar, valida la matriz de aplicabilidad para la categoria entregada y
-- reescribe las columnas mutables. El codigo interno es la clave: no se cambia. Las
-- restricciones de la tabla vuelven a validar el resultado. Devuelve el codigo actualizado.

create or replace function public.actualizar_producto(p_codigo text, p_datos jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_categoria categoria_producto;
  v_validacion jsonb;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('maestros', 'editar');

  if not exists (select 1 from producto where codigo_interno = p_codigo) then
    raise exception 'No existe el producto %.', p_codigo using errcode = 'MDVAL';
  end if;

  if not (p_datos ? 'categoria') or (p_datos ->> 'categoria') is null then
    raise exception 'Falta la categoria del producto.' using errcode = 'MDVAL';
  end if;
  v_categoria := (p_datos ->> 'categoria')::categoria_producto;

  v_validacion := public.validar_aplicabilidad(v_categoria, p_datos);
  if not (v_validacion ->> 'valido')::boolean then
    raise exception 'El producto no cumple la matriz de la categoria %. Faltan: %. Sobran: %.',
      v_categoria,
      coalesce(nullif(v_validacion ->> 'faltantes', '[]'), 'ninguno'),
      coalesce(nullif(v_validacion ->> 'no_aplicables_con_valor', '[]'), 'ninguno')
      using errcode = 'MDR01';
  end if;

  update producto set
    descripcion = p_datos ->> 'descripcion',
    categoria = v_categoria,
    principio_activo = p_datos ->> 'principio_activo',
    forma_farmaceutica = p_datos ->> 'forma_farmaceutica',
    concentracion = p_datos ->> 'concentracion',
    marca = p_datos ->> 'marca',
    serie = p_datos ->> 'serie',
    clase_riesgo = (p_datos ->> 'clase_riesgo')::clase_riesgo,
    clase_riesgo_reactivo = (p_datos ->> 'clase_riesgo_reactivo')::clase_riesgo_reactivo,
    vida_util = p_datos ->> 'vida_util',
    fabricante = p_datos ->> 'fabricante',
    unidad_base_id = (p_datos ->> 'unidad_base_id')::int,
    presentacion_comercial_id = (p_datos ->> 'presentacion_comercial_id')::int,
    factor_conversion = (p_datos ->> 'factor_conversion')::numeric,
    unidad_medida_normativa_id = (p_datos ->> 'unidad_medida_normativa_id')::int,
    permite_fraccionamiento = coalesce((p_datos ->> 'permite_fraccionamiento')::boolean, false),
    condicion_conservacion = (p_datos ->> 'condicion_conservacion')::condicion_conservacion,
    stock_minimo = coalesce((p_datos ->> 'stock_minimo')::numeric, 0),
    codigo_barras = p_datos ->> 'codigo_barras',
    condicion_control = p_datos ->> 'condicion_control',
    estado = coalesce((p_datos ->> 'estado')::estado_activo, 'activo')
  where codigo_interno = p_codigo;

  perform public.registrar_bitacora(
    'actualizar_producto', 'producto', p_codigo, jsonb_build_object('categoria', v_categoria));

  return p_codigo;
end;
$$;

grant execute on function public.actualizar_producto(text, jsonb) to authenticated;
