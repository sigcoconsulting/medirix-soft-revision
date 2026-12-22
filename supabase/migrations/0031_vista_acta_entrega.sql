-- Migracion 0031. Vista vw_acta_entrega.
--
-- QUE RESUELVE vw_acta_entrega. El listado de actas de entrega (pantalla 10 de la maqueta) necesita,
-- por cada acta, el almacen de origen, el area de destino, la persona que solicito, el estado de la
-- solicitud asociada (abierta, parcial, atendida, cerrada), el total de lineas, lo solicitado y lo
-- entregado. Todo eso vive en tres tablas (documento, solicitud, documento_linea) y agregarlo en cada
-- consulta de la interfaz duplicaria logica. Esta vista lo resuelve en un solo lugar.
--
-- POR QUE security_invoker. Igual que vw_saldo, vw_recepcion y vw_kardex: la vista debe respetar la
-- RLS de las tablas base con la identidad de quien consulta, no la de quien la creo.

create view vw_acta_entrega
with (security_invoker = true) as
with detalle as (
  select
    dl.documento_consecutivo as acta,
    count(*)                                   as numero_lineas,
    coalesce(sum(dl.cantidad_solicitada), 0)   as total_solicitado,
    coalesce(sum(dl.cantidad_recibida), 0)     as total_entregado
  from documento_linea dl
    join documento dd on dd.consecutivo = dl.documento_consecutivo
  where dd.tipo = 'acta_entrega'
  group by dl.documento_consecutivo
)
select
  d.consecutivo,
  d.fecha_documento,
  d.fecha_registro,
  d.almacen_origen,
  a.nombre                   as almacen_nombre,
  d.area_id,
  ar.nombre                  as area_nombre,
  s.persona_solicita,
  s.fecha_solicitud,
  s.estado                   as estado_solicitud,
  d.estado,
  d.usuario_id               as responsable_id,
  coalesce(t.numero_lineas, 0)     as numero_lineas,
  coalesce(t.total_solicitado, 0)  as total_solicitado,
  coalesce(t.total_entregado, 0)   as total_entregado
from documento d
left join detalle t on t.acta = d.consecutivo
left join almacen a on a.codigo = d.almacen_origen
left join area_servicio ar on ar.id = d.area_id
left join solicitud s on s.acta_entrega_ref = d.consecutivo
where d.tipo = 'acta_entrega';

grant select on vw_acta_entrega to authenticated;
