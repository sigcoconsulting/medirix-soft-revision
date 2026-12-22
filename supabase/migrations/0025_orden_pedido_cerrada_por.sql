-- Migracion 0025. Autor del cierre manual de la orden de pedido (Paso 9, modulo M04).
--
-- NOTA DE IMPLEMENTACION. 2026-10-28. Paso 9 (ordenes de pedido, M04). Propuesta por Claude; se
-- construye sobre una decision expresa del propietario. No forma parte del contrato original; se
-- deja anotada aqui de forma autosuficiente porque la conversacion que la origino se borra al cerrar
-- el paso.
--
-- QUE RESUELVE. El cierre manual de una orden con saldo pendiente es un hecho auditable (regla R14):
-- la migracion 0022 ya guarda la bandera cierre_manual y la justificacion escrita, y la funcion
-- cerrar_orden_pedido (funciones/0018) deja ademas asiento en bitacora. Pero el documento impreso
-- -el soporte que revisa el auditor- debe decir tambien QUIEN cerro la orden, dato que hasta ahora
-- solo quedaba en la bitacora y no se podia leer junto a la orden. Se agrega la columna cerrada_por
-- a documento y se expone en la vista vw_orden_pedido para que el documento la muestre.
--
-- COLUMNA NULA Y ACOTADA. cerrada_por es nula mientras la orden no se cierre a mano; referencia a
-- usuario y, con el mismo criterio de las columnas de cierre de la migracion 0022, solo admite dato
-- en una orden de pedido. No se exige su presencia en toda orden ya cerrada, para no invalidar
-- cierres grabados antes de esta migracion; la funcion la escribe siempre de aqui en adelante.
--
-- LA ESCRITURA SIGUE CERRADA A LA API. documento no concede escritura directa (politicas/0002, solo
-- select): cerrada_por solo la enciende la funcion cerrar_orden_pedido, con el usuario de la sesion.

alter table documento
  add column cerrada_por uuid references usuario (id);

-- cerrada_por solo puede traer dato en una orden de pedido (mismo criterio que la migracion 0022).
alter table documento
  add constraint chk_documento_cerrada_por_solo_orden
    check (cerrada_por is null or tipo = 'orden_pedido');

-- Se reescribe vw_orden_pedido para exponer cerrada_por junto al resto del estado de la orden. La
-- definicion es la misma de la migracion 0023 con esa unica columna adicional, intercalada despues
-- de justificacion_cierre; nada mas cambia.
--
-- POR QUE DROP Y NO "CREATE OR REPLACE". PostgreSQL solo permite que "create or replace view"
-- agregue columnas AL FINAL de la lista: no admite intercalar una columna nueva en medio ni cambiar
-- el orden (falla con 42P16, "cannot change name of view column"). Como cerrada_por va junto a las
-- demas columnas de cierre -no al final-, la vista se elimina y se vuelve a crear. Al recrearla se
-- CONSERVA security_invoker = true: sin esa clausula la vista correria con los permisos de su dueno
-- y dejaria de respetar la RLS de documento con la identidad del consultante. Se usa "drop view"
-- sin cascade a proposito: si algun objeto llegara a depender de la vista, el drop debe fallar y
-- avisar, no arrastrar en silencio esa dependencia. Al final se vuelve a conceder el select.
drop view if exists vw_orden_pedido;

create view vw_orden_pedido
with (security_invoker = true) as
with solicitado_orden as (
  select
    dl.documento_consecutivo as orden,
    dl.producto_codigo,
    sum(dl.cantidad_solicitada) as solicitado
  from documento_linea dl
  join documento d on d.consecutivo = dl.documento_consecutivo
  where d.tipo = 'orden_pedido'
  group by dl.documento_consecutivo, dl.producto_codigo
),
recibido_orden as (
  select
    r.orden_pedido_ref as orden,
    rl.producto_codigo,
    sum(rl.cantidad_recibida) as recibido
  from documento r
  join documento_linea rl on rl.documento_consecutivo = r.consecutivo
  where r.tipo = 'recepcion'
    and r.orden_pedido_ref is not null
    and r.estado <> 'anulada'
  group by r.orden_pedido_ref, rl.producto_codigo
),
cotejo as (
  select
    s.orden,
    s.solicitado,
    coalesce(re.recibido, 0) as recibido
  from solicitado_orden s
  left join recibido_orden re
    on re.orden = s.orden and re.producto_codigo = s.producto_codigo
),
agregado as (
  select
    orden,
    sum(solicitado) as total_solicitado,
    sum(recibido) as total_recibido,
    sum(greatest(solicitado - recibido, 0)) as total_pendiente,
    bool_and(recibido >= solicitado) as todas_completas
  from cotejo
  group by orden
)
select
  d.consecutivo,
  d.fecha_documento,
  d.proveedor_id,
  d.usuario_id as responsable_id,
  d.cierre_manual,
  d.justificacion_cierre,
  d.cerrada_por,
  (select count(*) from documento_linea dl2 where dl2.documento_consecutivo = d.consecutivo)
    as numero_lineas,
  coalesce(a.total_solicitado, 0) as total_solicitado,
  coalesce(a.total_recibido, 0) as total_recibido,
  coalesce(a.total_pendiente, 0) as total_pendiente,
  case
    when d.estado = 'anulada' then 'anulada'
    when d.cierre_manual then 'cerrada'
    when coalesce(a.total_recibido, 0) = 0 then 'abierta'
    when coalesce(a.todas_completas, false) then 'cerrada'
    else 'parcial'
  end as estado_derivado
from documento d
left join agregado a on a.orden = d.consecutivo
where d.tipo = 'orden_pedido';

grant select on vw_orden_pedido to authenticated;
