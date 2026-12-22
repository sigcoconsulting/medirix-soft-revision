-- Funciones, archivo 0025. Cambio obligatorio de contrasena en el primer ingreso (orden 18B).
--
-- NOTA DE IMPLEMENTACION. 2026-11-28. Orden 18B, parte 1. Decision de Claude que espera revision
-- del propietario: la base GUARDA la marca y comprueba el cambio, pero no impide operar a quien la
-- tiene; lo impide la aplicacion. Ver "Lo que esto no hace", al final de este encabezado.
--
-- LA MARCA vive en usuario.debe_cambiar_contrasena (migracion 0048). La contrasena NO la cambia la
-- base: la cambia el servicio de autenticacion (auth.updateUser en el navegador), que es el unico
-- que sabe de contrasenas. Lo que la base hace es negarse a BORRAR la marca mientras la contrasena
-- no haya cambiado de verdad, y la manera de saberlo sin ver la contrasena es comparar huellas:
--
--   1. cambio_contrasena_pendiente(). La aplicacion la invoca al cargar la sesion. Si el usuario
--      tiene la marca, toma la huella sha256 del resumen de contrasena que auth.users tiene en ese
--      instante -el de la contrasena con la que acaba de entrar- y la guarda en
--      interno.huella_contrasena_pendiente, si no habia una. Devuelve la marca.
--   2. El usuario cambia su contrasena con el servicio de autenticacion.
--   3. confirmar_cambio_contrasena(). Calcula la huella del resumen ACTUAL. Si es igual a la
--      guardada, la contrasena no cambio y se niega con MDVAL; si es distinta, borra la marca y la
--      huella. Sin huella guardada tambien se niega: no hay contra que comparar.
--
-- Las dos son SECURITY DEFINER porque leen auth.users, que la API no alcanza, y escriben una
-- columna que la API no puede escribir (la migracion 0048 la deja fuera de los grants de columna).
-- No reciben parametros: operan siempre sobre auth.uid(), de modo que nadie puede consultar ni
-- borrar la marca de otro. usuario_de_sesion() es su primera linea (MDSES).
--
-- interno.fijar_cambio_contrasena(usuario, exigir) es la via del DUENO de la base: la usa
-- bd:usuarios-dev para dejar los perfiles de desarrollo sin la marca (o con ella, si se pide), y la
-- usara el mecanismo de alta de usuarios cuando el propietario lo decida. No se abre a la API.
--
-- LO QUE ESTO NO HACE. Ninguna funcion de negocio consulta la marca: una persona que no ha cambiado
-- su contrasena y que llamara a la API directamente, sin pasar por la aplicacion, podria operar. Se
-- dejo asi porque la contrasena inicial solo la conoce quien creo la cuenta, que en este sistema es
-- el superadministrador o el propietario, y ambos ya tienen facultades mayores. Hacer de la marca una
-- barrera de la base es posible -usuario_de_sesion() la consultaria- y queda como decision del
-- propietario (asunto P56 de docs/13).

create or replace function public.cambio_contrasena_pendiente()
returns boolean
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id uuid := public.usuario_de_sesion();
  v_marca boolean;
begin
  select u.debe_cambiar_contrasena into v_marca from usuario u where u.id = v_id;
  if v_marca then
    insert into interno.huella_contrasena_pendiente (usuario_id, huella)
    select v_id, encode(sha256(convert_to(coalesce(a.encrypted_password, ''), 'UTF8')), 'hex')
      from auth.users a
     where a.id = v_id
    on conflict (usuario_id) do nothing;
  end if;
  return coalesce(v_marca, false);
end;
$$;

create or replace function public.confirmar_cambio_contrasena()
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_id uuid := public.usuario_de_sesion();
  v_marca boolean;
  v_guardada text;
  v_actual text;
begin
  select u.debe_cambiar_contrasena into v_marca from usuario u where u.id = v_id for update;
  if not v_marca then
    return; -- nada pendiente: idempotente
  end if;

  select h.huella into v_guardada
    from interno.huella_contrasena_pendiente h
   where h.usuario_id = v_id;
  if v_guardada is null then
    raise exception 'No hay un cambio de contrasena en curso. Cierre la sesion, vuelva a ingresar '
      'y cambie la contrasena desde la pantalla que se le presenta.' using errcode = 'MDVAL';
  end if;

  select encode(sha256(convert_to(coalesce(a.encrypted_password, ''), 'UTF8')), 'hex')
    into v_actual
    from auth.users a
   where a.id = v_id;
  if v_actual is not distinct from v_guardada then
    raise exception 'La contrasena no ha cambiado. Escriba una contrasena nueva, distinta de la '
      'inicial.' using errcode = 'MDVAL';
  end if;

  update usuario set debe_cambiar_contrasena = false where id = v_id;
  delete from interno.huella_contrasena_pendiente where usuario_id = v_id;
end;
$$;

create or replace function interno.fijar_cambio_contrasena(p_usuario uuid, p_exigir boolean)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if p_usuario is null or p_exigir is null then
    raise exception 'Indique el usuario y si se exige el cambio.' using errcode = 'MDVAL';
  end if;
  update usuario set debe_cambiar_contrasena = p_exigir where id = p_usuario;
  if not found then
    raise exception 'No existe el perfil de usuario %.', p_usuario using errcode = 'MDVAL';
  end if;
  -- La huella vieja nunca sirve: si se exige de nuevo, se toma en el siguiente ingreso.
  delete from interno.huella_contrasena_pendiente where usuario_id = p_usuario;
end;
$$;

revoke all on function interno.fijar_cambio_contrasena(uuid, boolean)
  from public, anon, authenticated;
