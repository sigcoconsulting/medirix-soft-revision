-- Migracion 0027. Vista del acta de recepcion y fecha de entrega esperada en la vista de la
-- orden de pedido (Paso 10, modulo M05).
--
-- NOTA DE IMPLEMENTACION. 2026-11-02. Paso 10 (recepcion, M05). Propuesta por Claude; se construye
-- sobre decisiones expresas del propietario tomadas al abrir el paso. No forma parte del contrato
-- original; se deja anotada aqui de forma autosuficiente porque la conversacion que la origino se
-- borra al cerrar el paso.
--
-- QUE RESUELVE vw_recepcion. El listado de actas (pantalla 04 de la maqueta) necesita, por cada
-- acta, cuatro datos que NO estan en la cabecera: cuantas lineas tiene, cuanto se solicito y cuanto
-- se recibio en total, y que tipo de no conformidad quedo registrada. Los cuatro son agregados del
-- detalle. El contrato del modulo M11 exige que las consultas se resuelvan con agregacion EN LA
-- BASE y que no se traigan todos los movimientos al navegador para sumarlos alli; el mismo criterio
-- se aplica aqui, donde el listado podria tener cientos de lineas detras de cada fila.
--
-- LA NO CONFORMIDAD ES DERIVADA, NO ALMACENADA. No existe ni debe existir una columna que la
-- guarde: se desprende de las marcas de verificacion de las lineas, por el mismo principio de la
-- regla innegociable 7 que prohibe guardar un saldo. El orden de precedencia es deliberado: si
-- alguna linea fallo la verificacion TECNICA, el acta es de no conformidad tecnica aunque ademas
-- haya fallado la administrativa, porque la tecnica es la que manda mercancia a cuarentena y la que
-- el lider biomedico debe atender primero. 'sin_diligenciar' cubre el acta cuyas lineas no traen
-- las dos marcas; no deberia ocurrir por la pantalla, y si aparece es senal de un dato incompleto
-- que conviene ver, no esconder.
--
-- POR QUE NO TRAE LA MITAD DE OPORTUNIDAD. dias_desde_orden (dias entre la fecha de la orden y la
-- fecha del acta) se expone porque el listado lo promedia. La comparacion contra la fecha de
-- entrega esperada -la mitad de OPORTUNIDAD del indicador de cumplimiento del proveedor- NO se
-- construye aqui: es del modulo M11, Paso 15. El Paso 10 muestra unicamente la mitad de CANTIDAD,
-- que sale de total_solicitado y total_recibido, y su pie de indicador lo nombra asi.
--
-- POR QUE security_invoker. Igual que vw_saldo y vw_orden_pedido: la vista debe respetar la RLS de
-- documento, documento_linea y proveedor con la identidad de QUIEN CONSULTA y no con la de su
-- dueno. Sin esa clausula, a traves de la vista se veria un acta de un almacen que las politicas
-- le niegan al usuario. Queda inscrita en la lista blanca del verificador de vistas
-- (scripts/_verificar-vistas.mjs), que comprueba contra el catalogo real que la clausula sigue
-- puesta, y su grant se repite en politicas/0002 porque el "revoke all on all tables" de ese
-- archivo tambien alcanza a las vistas.

-- ---------------------------------------------------------------------------------------
-- vw_orden_pedido: se agrega fecha_entrega_esperada.
-- ---------------------------------------------------------------------------------------
-- La definicion es la misma de la migracion 0025 con esa unica columna adicional, intercalada
-- junto a fecha_documento, que es donde pertenece por lectura. Se usa DROP y CREATE, no "create or
-- replace view": PostgreSQL solo permite que el replace agregue columnas AL FINAL de la lista y
-- falla con 42P16 al intercalar una en medio. Al recrearla se CONSERVA security_invoker = true y se
-- vuelve a conceder el select. El drop va sin cascade a proposito: si algo dependiera de la vista,
-- debe fallar y avisar, no arrastrar la dependencia en silencio.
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
  d.fecha_entrega_esperada,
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

-- ---------------------------------------------------------------------------------------
-- vw_recepcion: una fila por acta, con sus agregados de detalle.
-- ---------------------------------------------------------------------------------------
create view vw_recepcion
with (security_invoker = true) as
with detalle as (
  select
    dl.documento_consecutivo as acta,
    count(*) as numero_lineas,
    coalesce(sum(dl.cantidad_solicitada), 0) as total_solicitado,
    coalesce(sum(dl.cantidad_recibida), 0) as total_recibido,
    count(*) filter (where dl.cumple_tecnica is false) as lineas_no_conformes_tecnica,
    count(*) filter (where dl.cumple_administrativa is false) as lineas_no_conformes_admin,
    count(*) filter (where dl.cumple_tecnica is null or dl.cumple_administrativa is null)
      as lineas_sin_verificar
  from documento_linea dl
  group by dl.documento_consecutivo
)
select
  d.consecutivo,
  d.fecha_documento,
  d.fecha_registro,
  d.proveedor_id,
  p.razon_social as proveedor_razon_social,
  d.numero_factura,
  d.numero_remision,
  d.fecha_remision,
  d.orden_pedido_ref,
  d.almacen_destino,
  d.estado,
  d.usuario_id as responsable_id,
  coalesce(t.numero_lineas, 0) as numero_lineas,
  coalesce(t.total_solicitado, 0) as total_solicitado,
  coalesce(t.total_recibido, 0) as total_recibido,
  coalesce(t.lineas_no_conformes_tecnica, 0) as lineas_no_conformes_tecnica,
  coalesce(t.lineas_no_conformes_admin, 0) as lineas_no_conformes_admin,
  case
    when coalesce(t.lineas_no_conformes_tecnica, 0) > 0 then 'tecnica'
    when coalesce(t.lineas_no_conformes_admin, 0) > 0 then 'administrativa'
    when coalesce(t.lineas_sin_verificar, 0) > 0 then 'sin_diligenciar'
    else 'ninguna'
  end as no_conformidad,
  case
    when o.consecutivo is null then null
    else (d.fecha_documento - o.fecha_documento)
  end as dias_desde_orden
from documento d
left join detalle t on t.acta = d.consecutivo
left join proveedor p on p.id = d.proveedor_id
left join documento o on o.consecutivo = d.orden_pedido_ref
where d.tipo = 'recepcion';

grant select on vw_recepcion to authenticated;
