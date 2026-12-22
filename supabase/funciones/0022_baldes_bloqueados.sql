-- Funciones, archivo 0022. baldes_bloqueados_por_solicitud.
--
-- Devuelve los baldes (producto, lote, almacen) que hoy estan bloqueados por una solicitud de
-- aprobacion pendiente, acotados a los almacenes que el usuario de la sesion tiene asignados, y SIN
-- revelar nada del tramite salvo su tipo.
--
-- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 14 (bajas y ajustes, M09). Instruccion expresa del
-- propietario, nacida de un defecto que encontro en el recorrido manual y confirmo dos veces.
--
-- =======================================================================================
-- EL DEFECTO QUE CORRIGE
-- =======================================================================================
-- El numeral 17 de CLAUDE.md exige que un lote en tramite no se ofrezca para una operacion que el
-- bloqueo impide, y que figure entre los lotes bloqueados con su motivo. Las pantallas lo cumplian
-- leyendo solicitud_aprobacion -o la vista vw_solicitud_aprobacion- y quedandose con las pendientes.
-- Eso funcionaba hasta este paso. Desde este paso NO, y la causa es una barrera que el propio paso
-- reforzo: la politica de lectura de esa tabla deja ver a cada usuario UNICAMENTE sus propias
-- solicitudes, y todas solo a quien tiene solicitudes/decidir. Lo demuestra la prueba M09-21.
--
-- El efecto medido en el recorrido: con una solicitud de baja pendiente sobre un lote, creada por el
-- lider, el lider veia el lote oculto y listado como tramite en curso, y el AUXILIAR lo veia
-- ofrecido como disponible y ausente de la seccion de bloqueados. Lo mismo con una solicitud creada
-- por el superadministrador vista por el lider. La barrera real nunca fallo -la base rechazaba al
-- grabar con MDBLQ- pero la pantalla ofrecia una operacion que iba a ser rechazada, que es
-- exactamente lo que el numeral 17 prohibe.
--
-- =======================================================================================
-- POR QUE UNA FUNCION Y NO ABRIR LA LECTURA DE LAS SOLICITUDES
-- =======================================================================================
-- Abrir solicitud_aprobacion a todos resolveria el sintoma y expondria el MOTIVO ESCRITO y el
-- SOLICITANTE de cada tramite, que es informacion del tramite y no del inventario: un auxiliar no
-- tiene por que leer por que el responsable tecnico propuso dar de baja un lote. Esta funcion
-- devuelve lo MINIMO que la pantalla necesita para no ofrecer lo que la base va a rechazar: el
-- balde y el tipo de tramite. No devuelve motivo, ni solicitante, ni cantidad, ni fechas, ni el
-- consecutivo de la solicitud. La politica de la tabla queda intacta y M09-21 sigue en verde.
--
-- SE APOYA EN EL MISMO PREDICADO QUE IMPONE EL BLOQUEO, y eso es lo que impide una segunda
-- definicion de "lote bloqueado". La tabla aporta unicamente el UNIVERSO de baldes candidatos; quien
-- decide si cada uno esta bloqueado es lote_bloqueado_por_solicitud (funciones/0001), la misma
-- funcion que consultan registrar_salida, registrar_traslado, registrar_devolucion_proveedor,
-- solicitar_liberacion_cuarentena y solicitar_baja_o_ajuste para rechazar con MDBLQ. Si ese
-- predicado cambiara, esta funcion lo sigue sin tocarse. Lo que NO se hace es filtrar aqui por
-- estado 'pendiente' y dar eso por equivalente al bloqueo: seria la segunda definicion.
--
-- EL TIPO DE TRAMITE SI SE TOMA DE LA SOLICITUD PENDIENTE, con un cruce lateral acotado a una fila.
-- Hace falta porque un balde puede tener solicitudes YA DECIDIDAS sobre el, y el tipo que la
-- pantalla debe nombrar es el de la que bloquea hoy, no el de una rechazada el mes pasado. Si por
-- cualquier motivo no hubiera ninguna pendiente, el tipo llega nulo y la pantalla dice "trámite en
-- curso" sin calificarlo, antes que afirmar un tipo equivocado.
--
-- =======================================================================================
-- EL RECORTE POR ALMACEN, Y POR QUE ES EL CORRECTO
-- =======================================================================================
-- Se filtra con almacen_asignado (politicas/0001), que es la MISMA funcion con la que las politicas
-- de documento y de movimiento_kardex deciden que ve cada usuario, y que devuelve verdadero para el
-- superadministrador. De modo que esta funcion no ensancha lo que un usuario alcanza a ver: un
-- auxiliar asignado solo al almacen 01 no se entera de los bloqueos del 02, igual que no se entera
-- de sus existencias. Sin ese recorte, una funcion SECURITY DEFINER se convertiria en un censo de la
-- actividad de almacenes ajenos, aunque solo dijera el lote.
--
-- ES SECURITY DEFINER a proposito: tiene que leer solicitud_aprobacion por encima de la politica que
-- la recorta, que es justamente el punto. Lo que la hace segura no es la politica de la tabla sino
-- las dos condiciones de su cuerpo -el almacen asignado y el predicado del bloqueo- y el hecho de
-- que no proyecta ninguna columna sensible.
--
-- VIVE EN LA CAPA REAPLICABLE Y NO EN UNA MIGRACION, que es lo que el propietario pidio preferir:
-- ninguna migracion ni vista depende de ella, de modo que no hay razon para que nazca en el esquema
-- persistente. Al vivir aqui, el cierre general de 9999 la alcanza y su apertura a authenticated
-- queda declarada en los dos lugares que exige el asunto P5: el grant de 9999 y la lista blanca de
-- scripts/_verificar-cierre-funciones.mjs. Y por lo mismo NO le aplica la restriccion 9 del motor,
-- que rige para las funciones creadas en migraciones.

create or replace function public.baldes_bloqueados_por_solicitud()
returns table (
  producto_codigo text,
  lote text,
  almacen_codigo text,
  tipo_tramite text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    b.producto_codigo,
    b.lote,
    b.almacen_codigo,
    p.tipo::text as tipo_tramite
  from (
    -- Universo de baldes candidatos: los que aparecen en la tabla de solicitudes y estan en un
    -- almacen que el usuario tiene asignado. Quien decide si estan BLOQUEADOS es el predicado.
    select distinct s.producto_codigo, s.lote, s.almacen_codigo
    from solicitud_aprobacion s
    where public.almacen_asignado(s.almacen_codigo)
      and public.lote_bloqueado_por_solicitud(
            s.producto_codigo, s.lote, s.almacen_codigo)
  ) b
  -- El tipo de la solicitud que bloquea HOY, no el de una ya decidida sobre el mismo balde.
  left join lateral (
    select sa.tipo
    from solicitud_aprobacion sa
    where sa.producto_codigo = b.producto_codigo
      and sa.lote is not distinct from b.lote
      and sa.almacen_codigo = b.almacen_codigo
      and sa.estado = 'pendiente'
    order by sa.fecha_solicitud, sa.consecutivo
    limit 1
  ) p on true;
$$;

comment on function public.baldes_bloqueados_por_solicitud() is
  'Baldes bloqueados hoy por una solicitud de aprobacion pendiente, acotados a los almacenes '
  'asignados al usuario de la sesion. Devuelve el balde y el tipo de tramite, y nada mas: ni motivo, '
  'ni solicitante, ni cantidad. Existe para que las pantallas no ofrezcan una operacion que la base '
  'va a rechazar con MDBLQ sin tener que abrir la lectura de las solicitudes.';

grant execute on function public.baldes_bloqueados_por_solicitud() to authenticated;
