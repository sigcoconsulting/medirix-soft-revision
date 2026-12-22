-- Migracion 0018. Auditoria automatica de las tablas de maestros (Paso 8, modulo M03).
--
-- NOTA DE IMPLEMENTACION. 2026-10-27. Paso 8 (maestros, M03). Propuesta por Claude para cerrar
-- una brecha del numeral critico 4 del CLAUDE.md; sujeta a revision del propietario. No forma
-- parte del contrato original: es una decision de implementacion que se deja anotada aqui de
-- forma autosuficiente porque la conversacion que la origino se borra al cerrar el paso.
--
-- QUE RESUELVE. La migracion 0014 puso un rastro de auditoria sobre las tablas de administracion
-- (usuario, permiso, usuario_almacen, parametro, configuracion y logotipo), pero dejo fuera las
-- tablas de maestros, que en el Paso 8 empiezan a editarse por escritura directa desde la
-- pantalla (unidad_medida, proveedor, area_servicio, almacen, registro_sanitario y
-- area_plantilla_item). Sin un asiento en bitacora, un alta o un cambio en esas tablas quedaria
-- sin huella de quien lo hizo. Esta migracion extiende la MISMA funcion de trigger de la 0014 y
-- le cuelga triggers a esas seis tablas, de modo que toda alta o cambio con sesion iniciada deja
-- su fila en bitacora con el autor y los valores antes y despues.
--
-- POR QUE producto NO lleva trigger. El maestro de producto no se escribe directamente: se crea y
-- se actualiza por las funciones crear_producto y actualizar_producto (archivos de funciones 0004
-- y 0005), que ya registran su propio asiento en bitacora de forma explicita. Colgarle ademas un
-- trigger duplicaria el rastro de cada operacion de producto. Las lineas de registro_sanitario SI
-- llevan trigger porque en modo edicion se insertan por escritura directa (el codigo del producto
-- ya existe), ademas de las que crea crear_producto dentro de su transaccion; en ambos casos la
-- sesion esta iniciada y el asiento es el que corresponde.
--
-- IDENTIFICADOR LEGIBLE DEL RENGLON. La funcion de la 0014 arma el entidad_id a partir de la clave
-- de cada tabla y, por omision, usa la columna id. Eso sirve para proveedor, area_servicio,
-- unidad_medida, registro_sanitario y area_plantilla_item, cuya clave es id. almacen es la
-- excepcion: su clave es el codigo de dos digitos y no tiene columna id, de modo que se agrega un
-- caso explicito para el. Se vuelve a crear la funcion completa (create or replace) para no dejar
-- la definicion partida entre dos migraciones.
--
-- SELLO DE SEGURIDAD. Esta funcion vive en el esquema interno y se aplica como migracion, no como
-- parte de la capa de politicas ni de funciones de public; por lo tanto no entra en la huella de
-- seguridad y no exige reaplicar el sello por si sola. Aun asi, el Paso 8 modifica tambien una
-- funcion de public (crear_producto), de modo que el sello debe reaplicarse de todas formas.

create or replace function interno.auditar_cambio_admin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rec jsonb;
  v_entidad_id text;
  v_accion text;
begin
  -- Sin autor no hay asiento: semillas, migraciones y el backend privilegiado escriben sin sesion.
  if auth.uid() is null then
    return null;
  end if;

  -- Ignorar el sello de hora de ingreso: actualizacion de usuario que solo cambia ultimo_ingreso.
  if tg_op = 'UPDATE' and tg_table_name = 'usuario'
     and (to_jsonb(new) - 'ultimo_ingreso') = (to_jsonb(old) - 'ultimo_ingreso') then
    return null;
  end if;

  if tg_op = 'DELETE' then
    v_rec := to_jsonb(old);
  else
    v_rec := to_jsonb(new);
  end if;

  -- Identificador legible del renglon segun la clave de cada tabla.
  v_entidad_id := case tg_table_name
    when 'permiso' then (v_rec->>'rol') || '/' || (v_rec->>'modulo') || '/' || (v_rec->>'accion')
    when 'usuario_almacen' then (v_rec->>'usuario_id') || '/' || (v_rec->>'almacen_codigo')
    when 'parametro' then v_rec->>'clave'
    when 'almacen' then v_rec->>'codigo'
    else v_rec->>'id'
  end;

  v_accion := case tg_op
    when 'INSERT' then 'crear'
    when 'UPDATE' then 'actualizar'
    when 'DELETE' then 'eliminar'
  end;

  insert into public.bitacora (usuario_id, accion, entidad, entidad_id, detalle, creado_por)
  values (
    auth.uid(),
    v_accion,
    tg_table_name,
    v_entidad_id,
    case tg_op
      when 'UPDATE' then jsonb_build_object('antes', to_jsonb(old), 'despues', to_jsonb(new))
      when 'DELETE' then jsonb_build_object('antes', to_jsonb(old))
      else jsonb_build_object('despues', to_jsonb(new))
    end,
    auth.uid()
  );

  return null;
end;
$$;

revoke all on function interno.auditar_cambio_admin() from public, anon, authenticated;

-- Un trigger AFTER por tabla de maestros, para insercion, actualizacion y eliminacion, fila por
-- fila. Se crean de forma idempotente: se eliminan si existen y se vuelven a crear, para que la
-- migracion pueda reaplicarse sobre una base ya migrada sin error.
drop trigger if exists trg_auditar_unidad_medida on unidad_medida;
create trigger trg_auditar_unidad_medida
  after insert or update or delete on unidad_medida
  for each row execute function interno.auditar_cambio_admin();

drop trigger if exists trg_auditar_proveedor on proveedor;
create trigger trg_auditar_proveedor
  after insert or update or delete on proveedor
  for each row execute function interno.auditar_cambio_admin();

drop trigger if exists trg_auditar_area_servicio on area_servicio;
create trigger trg_auditar_area_servicio
  after insert or update or delete on area_servicio
  for each row execute function interno.auditar_cambio_admin();

drop trigger if exists trg_auditar_almacen on almacen;
create trigger trg_auditar_almacen
  after insert or update or delete on almacen
  for each row execute function interno.auditar_cambio_admin();

drop trigger if exists trg_auditar_registro_sanitario on registro_sanitario;
create trigger trg_auditar_registro_sanitario
  after insert or update or delete on registro_sanitario
  for each row execute function interno.auditar_cambio_admin();

drop trigger if exists trg_auditar_area_plantilla_item on area_plantilla_item;
create trigger trg_auditar_area_plantilla_item
  after insert or update or delete on area_plantilla_item
  for each row execute function interno.auditar_cambio_admin();
