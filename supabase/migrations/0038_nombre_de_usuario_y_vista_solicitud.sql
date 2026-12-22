-- Migracion 0038. nombre_de_usuario y la vista vw_solicitud_aprobacion: la bandeja de aprobaciones
-- y el historial de solicitudes (Paso 14, modulo M09).
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Propuesta por Claude sobre las
-- decisiones D1, D10 y D11 de la orden de etapa. Se deja anotada aqui de forma autosuficiente porque
-- la conversacion que la origino se borra al cerrar el paso.
--
-- POR QUE LA FUNCION NACE EN UNA MIGRACION Y NO EN supabase/funciones. Porque la vista de mas abajo
-- la invoca, y una vista es esquema persistente que nace en la capa de migraciones. La capa de
-- funciones se aplica DESPUES de todas las migraciones (bd:aplicar-seguridad corre tras bd:migrar),
-- de modo que una vista que dependiera de una funcion de esa capa fallaria al construir una base
-- desde cero: es la invariante de arquitectura de CLAUDE.md. El precedente bien hecho es la
-- migracion 0029, que define ahi mismo hoy_institucional y fecha_institucional porque las
-- migraciones posteriores y varias vistas las usan. Su grant, en cambio, SI vive en la capa
-- reaplicable (supabase/funciones/9999), junto con el de todas las demas, y se declara ademas en
-- scripts/_verificar-cierre-funciones.mjs: son los dos lugares del asunto P5.
--
-- =======================================================================================
-- 1. nombre_de_usuario
-- =======================================================================================
-- QUE PROBLEMA RESUELVE, CON PRECISION. La politica usuario_lectura (supabase/politicas/0003) deja
-- ver UNICAMENTE la propia fila de usuario y, al superadministrador, todas. Es una decision correcta
-- para la tabla usuario, que lleva el correo, el rol, el estado y la fecha de ultimo ingreso. Pero
-- tiene una consecuencia que el modulo de aprobaciones no puede aceptar: el responsable tecnico, que
-- NO es superadministrador, veria su bandeja con la columna "Solicitada por" vacia en todas las
-- filas. Ese es justamente el dato con el que decide -quien pide retirar existencia del inventario-
-- y el que la maqueta 06_aprobaciones.html pone en la tabla. Lo mismo ocurre con "Decidida por" en
-- el historial del solicitante, que es la mitad probatoria del tramite: una aprobacion sin
-- responsable visible no sirve ante un auditor.
--
-- QUE REVELA Y QUE NO. Devuelve EXCLUSIVAMENTE el nombre para mostrar de un usuario. No devuelve el
-- correo, ni el rol, ni el estado, ni el ultimo ingreso, ni ningun otro dato del perfil, y no admite
-- buscar por nombre ni enumerar usuarios: hay que traer el identificador, que solo se obtiene de una
-- fila que la RLS ya dejo ver. En la practica, quien ve una solicitud puede ver el nombre de quien
-- la firmo, que es lo que cualquier documento del sistema ya hace en papel.
--
-- NO SE AMPLIO LA POLITICA DE usuario, Y ES DELIBERADO. La salida facil habria sido dejar que todo
-- usuario activo leyera la tabla usuario: habria resuelto esto y habria abierto de paso el correo y
-- el rol de toda la plantilla, que es mucho mas de lo que hace falta. Se prefiere la via estrecha.
--
-- DECISION DE CLAUDE SUJETA A REVISION DEL PROPIETARIO. La orden de etapa no previo este caso. La
-- alternativa mas estrecha todavia -resolver el nombre solo para los usuarios que figuran en una
-- solicitud visible para quien consulta- es construible, cuesta un rodeo notable en la vista y no se
-- tomo: si el propietario la prefiere, el cambio queda acotado a esta funcion. Queda anotado en
-- docs/13.
create or replace function public.nombre_de_usuario(p_id uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select u.nombre_completo from usuario u where u.id = p_id;
$$;

comment on function public.nombre_de_usuario(uuid) is
  'Nombre para mostrar de un usuario, y nada mas. Existe para que quien ve una solicitud pueda ver '
  'quien la firmo sin abrir la tabla usuario, cuya politica reserva correo, rol y estado.';

-- =======================================================================================
-- 2. vw_solicitud_aprobacion
-- =======================================================================================
-- QUE RESUELVE. La bandeja de la maqueta 06_aprobaciones.html y el historial "Mis solicitudes" de la
-- maqueta 19_bajas_ajustes.html necesitan, por cada solicitud, datos que no estan en
-- solicitud_aprobacion: la descripcion del producto, su unidad base, el nombre del almacen, el saldo
-- actual del balde, el vencimiento del lote, el nombre de quien solicita y el de quien decidio, y el
-- tiempo que la solicitud lleva esperando. Resolverlos en el navegador obligaria a varias consultas
-- mas por pantalla y, lo que importa de verdad, a calcular el tiempo de espera con el RELOJ DEL
-- EQUIPO DEL OPERARIO, que es justo lo que la regla innegociable 4 y la decision D10 prohiben.
--
-- ESTA VISTA NO ALMACENA NADA. No crea tabla, ni columna de saldo, ni cache, ni bandera de estado.
-- El saldo del balde lo TOMA de vw_saldo y no vuelve a sumar el kardex, por la misma razon que
-- vw_cuarentena: el saldo ya esta escrito dos veces (vw_saldo y vw_kardex) y lo que impide que esas
-- dos cuentas se separen es la prueba M06-3; agregar aqui una tercera suma multiplicaria el riesgo
-- (regla innegociable 7, asunto P29).
--
-- EL TIEMPO EN ESPERA SE CALCULA AQUI, EN MINUTOS, Y NO EN LA PANTALLA. La columna minutos_espera es
-- la diferencia entre el reloj de la BASE y la marca de registro de la solicitud, resuelta en un
-- solo lugar. La pantalla la reparte en dias y horas para mostrarla, que es formato y no calculo. Si
-- cada pantalla restara fechas por su cuenta, el equipo de un operario con el reloj corrido
-- mostraria "en espera: 3 dias" sobre una solicitud de esta manana. Se expone en MINUTOS y no en
-- dias enteros por un motivo concreto: la maqueta muestra "3 horas" para una solicitud reciente, y
-- una cuenta en dias mostraria "0" durante toda la primera jornada, que es precisamente cuando el
-- aprobador mira la bandeja.
--
-- POR QUE security_invoker. Igual que todas las vistas del sistema: respeta la RLS de
-- solicitud_aprobacion con la identidad de QUIEN CONSULTA, de modo que el recorte de quien ve que NO
-- lo hace esta vista, lo hace la politica: cada usuario ve sus propias solicitudes y quien tiene
-- solicitudes/decidir las ve todas. Queda inscrita en la lista blanca de
-- scripts/_verificar-vistas.mjs y su grant se repite en supabase/politicas/0002, porque el
-- "revoke all on all tables" de ese archivo tambien alcanza a las vistas (asunto P5).
--
-- LO QUE NO TRAE. Ningun dato de valor: el inventario no se valoriza (regla innegociable 9). Ninguna
-- columna de semaforo: esa escala vive una sola vez, en src/dominio/semaforo.ts. Y ninguna columna
-- que diga si el lote esta bloqueado: el bloqueo se deduce de que exista una solicitud pendiente
-- sobre el balde, que es lo que esta misma tabla ya dice.
create view vw_solicitud_aprobacion
with (security_invoker = true) as
select
  s.consecutivo,
  s.tipo,
  s.estado,
  s.producto_codigo,
  p.descripcion as producto_descripcion,
  p.categoria,
  um.nombre as unidad_base,
  s.lote,
  s.almacen_codigo,
  a.nombre as almacen_nombre,
  a.tipo as almacen_tipo,
  -- La cantidad se expone SIEMPRE en magnitud positiva y el sentido viaja aparte. Las solicitudes
  -- anteriores a la migracion 0036 guardaban el sentido en el signo de esta columna; el valor
  -- absoluto y la columna sentido, que esa migracion relleno con el mismo criterio, las dejan
  -- legibles igual que las nuevas.
  abs(s.cantidad) as cantidad,
  -- Sentido del movimiento que producira la aprobacion. En el ajuste lo declara la persona
  -- (migracion 0036); en la baja siempre es salida; en la liberacion de cuarentena no aplica,
  -- porque su efecto es un traslado y no un ajuste.
  case
    when s.tipo = 'ajuste' then s.sentido
    when s.tipo in ('baja_vencimiento', 'baja_deterioro') then 'salida'
    else null
  end as sentido_efectivo,
  s.motivo,
  s.solicitante_id,
  public.nombre_de_usuario(s.solicitante_id) as solicitante_nombre,
  s.fecha_solicitud,
  s.decisor_id,
  public.nombre_de_usuario(s.decisor_id) as decisor_nombre,
  s.fecha_decision,
  s.observacion_decision,
  s.motivo_rechazo,
  s.documento_generado,
  -- Saldo vigente del balde, TOMADO de vw_saldo (no se vuelve a sumar el kardex). Llega nulo cuando
  -- el balde no tiene saldo o cuando la RLS del kardex se lo oculta a quien consulta; la pantalla
  -- distingue ese caso y nunca lo muestra como cero.
  sal.saldo as saldo_actual,
  sal.fecha_vencimiento,
  -- Minutos que la solicitud lleva esperando decision, con el reloj de la BASE. Para una solicitud
  -- ya decidida se mide hasta la decision, que es lo que un auditor quiere saber (cuanto tardo), y
  -- no hasta hoy, que creceria para siempre.
  (extract(epoch from (coalesce(s.fecha_decision, now()) - s.fecha_solicitud)) / 60)::bigint
    as minutos_espera
from solicitud_aprobacion s
join producto p on p.codigo_interno = s.producto_codigo
join unidad_medida um on um.id = p.unidad_base_id
join almacen a on a.codigo = s.almacen_codigo
-- El saldo se cruza por LATERAL con limite, y no con un left join corriente, por la misma razon por
-- la que vw_cuarentena lo hace: vw_saldo agrupa ademas por fecha_vencimiento, de modo que un balde
-- con dos vencimientos -que la regla de "un lote, un vencimiento" impide hoy, pero que la vista no
-- puede dar por supuesto- produciria dos filas y DUPLICARIA la solicitud en la bandeja. Se toma la
-- de vencimiento mas proximo, que es la que manda para la regla de vencimiento.
left join lateral (
  select v.saldo, v.fecha_vencimiento
  from vw_saldo v
  where v.producto_codigo = s.producto_codigo
    and v.lote is not distinct from s.lote
    and v.almacen_codigo = s.almacen_codigo
  order by v.fecha_vencimiento asc nulls last
  limit 1
) sal on true;

grant select on vw_solicitud_aprobacion to authenticated;
