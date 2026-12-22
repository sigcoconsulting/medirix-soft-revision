-- Politicas, archivo 0001. Funciones de apoyo que consultan el perfil del usuario.
--
-- Por que existen. Las politicas de seguridad a nivel de fila necesitan conocer el rol del
-- usuario, sus permisos y los almacenes que tiene asignados. Esa informacion vive en las
-- tablas usuario, permiso y usuario_almacen, que tambien llevaran RLS activada. Si una
-- politica sobre la tabla usuario consultara la propia tabla usuario, se produciria una
-- recursion infinita. Para evitarlo, estas funciones se declaran SECURITY DEFINER: corren con
-- los privilegios de su propietario (postgres, dueno de las tablas) y por eso eluden la RLS al
-- leer, de modo que no hay recursion y el rol nunca se toma de un valor que envie el cliente,
-- sino siempre de la sesion por medio de auth.uid().
--
-- search_path se fija de forma explicita en cada funcion para que una ruta de busqueda
-- manipulada por el invocante no pueda desviar a que tablas apuntan. auth.uid() se referencia
-- con su esquema completo por la misma razon.

-- Rol del usuario de la sesion, o nulo si no hay sesion o el perfil no existe.
create or replace function public.perfil_rol()
returns rol_usuario
language sql
stable
security definer
set search_path = public
as $$
  select u.rol from usuario u where u.id = auth.uid();
$$;

comment on function public.perfil_rol() is
  'Rol del usuario de la sesion, leido de su perfil. Lo usan las politicas de RLS. SECURITY '
  'DEFINER para no recursar sobre la propia tabla usuario.';

-- Verdadero solo si el usuario de la sesion existe y esta activo. Un usuario inactivo no ve
-- ni escribe nada: las politicas de lectura de maestros y configuracion se apoyan en esto.
create or replace function public.perfil_activo()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from usuario u where u.id = auth.uid() and u.estado = 'activo'
  );
$$;

comment on function public.perfil_activo() is
  'Verdadero si el usuario de la sesion existe y esta activo. Base de las politicas de lectura.';

-- Verdadero si el usuario de la sesion es superadministrador y esta activo.
create or replace function public.es_superadministrador()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from usuario u
    where u.id = auth.uid() and u.estado = 'activo' and u.rol = 'superadministrador'
  );
$$;

comment on function public.es_superadministrador() is
  'Verdadero si el usuario de la sesion es superadministrador activo.';

-- Verdadero si el rol del usuario de la sesion tiene permitido (modulo, accion) en la matriz
-- de permisos. El superadministrador siempre pasa por la fila comodin (todos, todas). Un
-- usuario inactivo nunca pasa.
create or replace function public.tiene_permiso(p_modulo text, p_accion text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from usuario u
    join permiso p on p.rol = u.rol
    where u.id = auth.uid()
      and u.estado = 'activo'
      and p.permitido
      and (
        (p.modulo = p_modulo and p.accion = p_accion)
        or (p.modulo = 'todos' and p.accion = 'todas')
      )
  );
$$;

comment on function public.tiene_permiso(text, text) is
  'Verdadero si el rol del usuario de la sesion tiene permitida la accion en el modulo. El '
  'superadministrador pasa por la fila comodin (todos, todas).';

-- Verdadero si el usuario de la sesion puede ver el almacen indicado: lo tiene asignado o es
-- superadministrador. Un codigo nulo (documento sin almacen, por ejemplo una orden de pedido)
-- se considera visible para cualquier usuario activo, porque no pertenece a ningun almacen.
create or replace function public.almacen_asignado(p_codigo text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    case
      when p_codigo is null then public.perfil_activo()
      when public.es_superadministrador() then true
      else exists (
        select 1 from usuario_almacen ua
        where ua.usuario_id = auth.uid() and ua.almacen_codigo = p_codigo
      )
    end;
$$;

comment on function public.almacen_asignado(text) is
  'Verdadero si el usuario de la sesion tiene asignado el almacen, o es superadministrador. '
  'La politica de lectura del kardex filtra por esta funcion (numeral critico 4).';

-- Estas funciones de apoyo las invocan las politicas, que corren en el contexto del rol
-- authenticated. Se concede ejecucion a ese rol. No se concede a anon: la aplicacion exige
-- sesion iniciada para cualquier dato del dominio.
grant execute on function public.perfil_rol() to authenticated;
grant execute on function public.perfil_activo() to authenticated;
grant execute on function public.es_superadministrador() to authenticated;
grant execute on function public.tiene_permiso(text, text) to authenticated;
grant execute on function public.almacen_asignado(text) to authenticated;
