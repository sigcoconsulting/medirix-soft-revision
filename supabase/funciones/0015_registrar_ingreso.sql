-- Funciones, archivo 0015. Sello de la hora de ingreso del propio usuario (Paso 5).
--
-- NOTA DE IMPLEMENTACION. 2026-10-19. Paso 5, modulo M01 (Seguridad y acceso).
--
-- POR QUE EXISTE. La politica de actualizacion de la tabla usuario (supabase/politicas/0003)
-- reserva toda escritura al superadministrador. Un usuario corriente, por tanto, no puede
-- actualizar ninguna fila de usuario, ni la suya. Pero la regla 4 del CLAUDE.md exige que la
-- marca temporal del ultimo ingreso la ponga el reloj de la base, no el equipo cliente, y que
-- quede sellada al autenticarse. Esta funcion es el unico camino por el que un usuario corriente
-- sella su propia hora de ingreso: al ser SECURITY DEFINER y propiedad de postgres, corre con el
-- privilegio del dueno y pasa por encima de la politica, pero SOLO toca la fila de auth.uid().
--
-- SIN PARAMETROS, A PROPOSITO. No recibe identificador alguno del cliente. El usuario que sella
-- es siempre el de la sesion (auth.uid()), de modo que nadie puede sellar el ingreso de otro ni
-- aunque invoque la funcion directamente por HTTP. usuario_de_sesion() es la primera linea: falla
-- con MDSES si no hay sesion o si el usuario no existe o esta inactivo.
--
-- El trigger de auditoria (migration 0014) excluye a proposito las actualizaciones que solo tocan
-- ultimo_ingreso, para que cada inicio de sesion no inunde la bitacora con un asiento de cambio.
create or replace function public.registrar_ingreso()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := public.usuario_de_sesion();
begin
  update usuario set ultimo_ingreso = now() where id = v_id;
end;
$$;
