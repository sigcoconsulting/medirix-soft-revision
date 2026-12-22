-- Migracion 0014. Auditoria automatica de las tablas de administracion (Paso 5, modulo M01).
--
-- NOTA DE IMPLEMENTACION. 2026-10-19. Aprobada por el propietario.
--
-- QUE RESUELVE. Las tablas de movimiento del inventario se escriben solo por funciones de
-- negocio, y cada una deja su asiento en bitacora de forma explicita (regla 5 del CLAUDE.md). Las
-- tablas de administracion -usuario, permiso, usuario_almacen, parametro, configuracion y el
-- historial de logotipo- son distintas: las edita el superadministrador por escritura directa,
-- autorizada por las politicas de fila, sin pasar por ninguna funcion que pudiera registrar el
-- hecho. Sin un rastro, un cambio de rol, un permiso concedido o un parametro de seguridad
-- alterado quedarian sin huella. Estos triggers ponen esa huella: toda alta, cambio o baja en
-- esas tablas deja una fila en bitacora con el autor, la operacion y los valores antes y despues.
--
-- POR QUE EN EL ESQUEMA interno Y NO EN public. La funcion del trigger vive en interno, no en
-- public, por dos razones. Primera, de seguridad: interno no se expone a la API de datos (anon y
-- authenticated no tienen USAGE), de modo que nadie puede invocarla por HTTP; solo la disparan los
-- triggers, que corren con el privilegio del dueno. Segunda, de orquestacion: bd-migrar ejecuta el
-- verificador de cierre de funciones al terminar de migrar, ANTES de que bd-aplicar-seguridad
-- aplique el cierre 9999. Una funcion creada en public nace abierta a la API y haria fallar ese
-- verificador a mitad de camino. En interno el problema no existe.
--
-- SECURITY DEFINER, propiedad de postgres. Escribe en public.bitacora saltando la ausencia de
-- politica de insercion sobre esa tabla (bitacora solo tiene politica de lectura, para el
-- superadministrador). Es autosuficiente: inserta directo, no depende de que las funciones de
-- public esten aplicadas, asi que funciona desde la primera migracion.
--
-- SIN SESION NO SE AUDITA. Si auth.uid() es nulo -semillas, arranque del sistema, cambios hechos
-- con la clave privilegiada del backend- el trigger no escribe nada. La bitacora exige un autor y
-- esos cambios no lo tienen. Es una limitacion conocida y deliberada: queda documentada en
-- docs/12. El rastro cubre lo que hace una persona con sesion iniciada, que es el caso a vigilar.
--
-- EL SELLO DE ULTIMO INGRESO NO SE AUDITA. public.registrar_ingreso actualiza usuario.ultimo_ingreso
-- en cada inicio de sesion. Auditar esa sola columna llenaria la bitacora de ruido sin valor. El
-- trigger detecta cuando una actualizacion de usuario toca UNICAMENTE ultimo_ingreso y la ignora;
-- cualquier otro cambio de la fila de usuario si se registra.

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

-- Un trigger AFTER por tabla, para insercion, actualizacion y eliminacion, fila por fila.
create trigger trg_auditar_usuario
  after insert or update or delete on usuario
  for each row execute function interno.auditar_cambio_admin();

create trigger trg_auditar_permiso
  after insert or update or delete on permiso
  for each row execute function interno.auditar_cambio_admin();

create trigger trg_auditar_usuario_almacen
  after insert or update or delete on usuario_almacen
  for each row execute function interno.auditar_cambio_admin();

create trigger trg_auditar_parametro
  after insert or update or delete on parametro
  for each row execute function interno.auditar_cambio_admin();

create trigger trg_auditar_configuracion_institucion
  after insert or update or delete on configuracion_institucion
  for each row execute function interno.auditar_cambio_admin();

create trigger trg_auditar_logotipo_version
  after insert or update or delete on logotipo_version
  for each row execute function interno.auditar_cambio_admin();
