-- Migracion 0000. Comprobacion de conexion de extremo a extremo.
-- Expone el reloj de la base de datos para que la interfaz confirme la conexion sin
-- usar el reloj del navegador. Es infraestructura de andamiaje, no una regla de negocio.
-- Las funciones del dominio llegan en el Paso 3.

create or replace function public.hora_servidor()
returns timestamptz
language sql
stable
as $$
  select now();
$$;

-- La clave publica anonima debe poder invocarla para la pantalla de comprobacion.
grant execute on function public.hora_servidor() to anon, authenticated;
