-- Funciones, archivo 0017. crear_orden_pedido (Paso 9, modulo M04).
--
-- NOTA DE IMPLEMENTACION. 2026-10-27. Paso 9 (ordenes de pedido, M04). Propuesta por Claude; se
-- construye sobre una decision expresa del propietario. No forma parte del contrato original.
--
-- Graba la orden de pedido y sus lineas en una sola transaccion. Si cualquier paso falla, no queda
-- nada escrito y, como la numeracion es un contador transaccional (migracion 0017), un intento
-- fallido tampoco consume consecutivo: no se quema numero ni se abre hueco en la serie.
--
-- Cabecera (p_cabecera): proveedor_id (obligatorio, debe existir y estar aprobado), fecha_documento
-- (opcional, por omision hoy), fecha_entrega_esperada (opcional). El responsable es el usuario de la
-- sesion, tomado del servidor, no un dato del cliente (regla R4).
--
-- Linea (cada elemento de p_lineas): producto_codigo y cantidad_solicitada. La descripcion, la
-- categoria, la existencia actual y el stock minimo que la pantalla muestra NO se guardan en la
-- linea: se derivan del maestro de producto y del saldo al presentar la orden.
--
-- SIN DATO MONETARIO. El inventario no se valoriza (regla innegociable 9). La orden no acepta ni
-- almacena valor unitario, total ni ningun indicador de dinero; no existe tal columna en el
-- modelo, de modo que la prohibicion se cumple por construccion.
--
-- Reglas que impone: una orden sin lineas no se graba; la cantidad solicitada de cada linea debe
-- ser positiva; solo se puede ordenar a un proveedor aprobado y vigente (los demas ni siquiera
-- aparecen en el selector, vista vw_proveedor_seleccionable, pero la funcion lo vuelve a exigir
-- porque la pantalla es comodidad, no barrera). Permiso requerido: ordenes/crear.
--
-- NOTA DE IMPLEMENTACION. 2026-10-28. Dos barreras agregadas tras la revision del propietario de la
-- pantalla M04:
--   1. No se puede dirigir una orden de pedido al PROVEEDOR INTERNO (es_interno), que representa a la
--      propia IPS y existe solo para la carga del inventario inicial: pedirse mercancia a uno mismo no
--      tiene sentido. La pantalla lo excluye del selector, pero la barrera real vive aqui.
--   2. Una misma orden no puede traer dos lineas del MISMO producto. Un pedido con el producto repetido
--      no aporta nada y parte la cantidad esperada que luego la recepcion debe casar; la cantidad de un
--      producto se reune en una sola linea. La restriccion se impone en esta funcion, no como unica en
--      documento_linea, porque esa tabla la comparten otros documentos (p. ej. la recepcion, donde un
--      mismo producto en dos lotes distintos SI es legitimo); la regla es propia de la orden de pedido.
--
-- El estado se graba como 'abierta' y a partir de ahi NO se vuelve a escribir en esa columna: el
-- estado operativo (abierta, parcial, cerrada) lo deriva la vista vw_orden_pedido. Devuelve el
-- consecutivo de la orden creada.
--
-- NOTA DE IMPLEMENTACION. 2026-11-02. Paso 10 (recepcion, M05). Se agrega UN campo opcional a la
-- cabecera, fecha_entrega_esperada (columna de la migracion 0026): la fecha en que quien emite la
-- orden espera recibirla. Es el unico cambio del Paso 10 sobre esta funcion y sobre el modulo M04;
-- no se reorganizo nada mas, ni el documento impreso ni las reglas existentes.
--
-- POR QUE AQUI Y NO EN EL MAESTRO DE PROVEEDORES. El indicador de cumplimiento del proveedor del
-- tablero (modulo M11, Paso 15) necesita saber cuando se esperaba la entrega. La alternativa de
-- guardar un plazo pactado por proveedor quedo DESCARTADA por el propietario: el numeral 11 de
-- docs/02 excluye de forma deliberada los acuerdos comerciales del maestro de proveedores. La fecha
-- de entrega esperada, en cambio, es un dato propio de la orden que el comprador escribe: no
-- incorpora informacion de un tercero al modelo. Se agrega AHORA y no en el Paso 15 porque un
-- indicador historico no se construye hacia atras; si naciera alli, ninguna orden anterior la
-- traeria. Es OPCIONAL: no toda orden se emite con fecha comprometida, y una orden sin ella se
-- graba igual que antes. No se le impone ninguna regla adicional (ni relacion con fecha_documento):
-- el campo solo acumula historia hasta que el Paso 15 defina como se lee.

create or replace function public.crear_orden_pedido(p_cabecera jsonb, p_lineas jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_consecutivo text;
  v_proveedor uuid;
  v_estado_vigencia estado_vigencia_proveedor;
  v_es_interno boolean;
  v_linea jsonb;
  v_num int := 0;
  v_producto text;
  v_cantidad numeric;
  v_vistos text[] := '{}';
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('ordenes', 'crear');

  -- Proveedor: obligatorio, existente y aprobado.
  v_proveedor := nullif(btrim(p_cabecera ->> 'proveedor_id'), '')::uuid;
  if v_proveedor is null then
    raise exception 'Indique el proveedor de la orden.' using errcode = 'MDVAL';
  end if;
  select estado_vigencia, es_interno into v_estado_vigencia, v_es_interno
  from proveedor where id = v_proveedor;
  if v_estado_vigencia is null then
    raise exception 'El proveedor indicado no existe.' using errcode = 'MDVAL';
  end if;
  if v_es_interno then
    raise exception 'No se puede emitir una orden de pedido al proveedor interno (la propia IPS). '
      'Elija un proveedor externo.' using errcode = 'MDVAL';
  end if;
  if v_estado_vigencia <> 'aprobado' then
    raise exception 'Solo se puede ordenar a un proveedor aprobado y vigente. El proveedor esta '
      'en estado %.', v_estado_vigencia using errcode = 'MDVAL';
  end if;

  -- Una orden sin lineas no se graba.
  if p_lineas is null or jsonb_array_length(p_lineas) = 0 then
    raise exception 'La orden no tiene lineas. Agregue al menos un producto.' using errcode = 'MDVAL';
  end if;

  -- Cabecera. El estado nace 'abierta'; de aqui en adelante el estado operativo lo deriva la vista.
  v_consecutivo := public.siguiente_consecutivo('orden_pedido');
  insert into documento (
    consecutivo, tipo, fecha_documento, fecha_entrega_esperada, proveedor_id,
    estado, usuario_id, creado_por
  ) values (
    v_consecutivo, 'orden_pedido',
    coalesce((p_cabecera ->> 'fecha_documento')::date, public.hoy_institucional()),
    (p_cabecera ->> 'fecha_entrega_esperada')::date,
    v_proveedor, 'abierta', v_usuario, v_usuario
  );

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    v_num := v_num + 1;
    v_producto := nullif(btrim(v_linea ->> 'producto_codigo'), '');
    v_cantidad := (v_linea ->> 'cantidad_solicitada')::numeric;
    if v_producto is null
       or not exists (select 1 from producto where codigo_interno = v_producto) then
      raise exception 'La linea % referencia un producto inexistente: %.',
        v_num, coalesce(v_producto, '(vacio)') using errcode = 'MDVAL';
    end if;
    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'La linea % debe tener una cantidad solicitada positiva.', v_num
        using errcode = 'MDVAL';
    end if;
    if v_producto = any(v_vistos) then
      raise exception 'La linea % repite el producto %, que ya figura en otra linea de la orden. '
        'Reuna la cantidad en una sola linea.', v_num, v_producto using errcode = 'MDVAL';
    end if;
    v_vistos := array_append(v_vistos, v_producto);
    insert into documento_linea (
      documento_consecutivo, numero_linea, producto_codigo, cantidad_solicitada, creado_por
    ) values (
      v_consecutivo, v_num, v_producto, v_cantidad, v_usuario
    );
  end loop;

  perform public.registrar_bitacora(
    'crear_orden_pedido', 'documento', v_consecutivo,
    jsonb_build_object('proveedor', v_proveedor, 'lineas', v_num));

  return v_consecutivo;
end;
$$;

grant execute on function public.crear_orden_pedido(jsonb, jsonb) to authenticated;
