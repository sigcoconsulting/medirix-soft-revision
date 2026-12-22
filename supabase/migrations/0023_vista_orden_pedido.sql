-- Migracion 0023. Vista del estado derivado de la orden de pedido (Paso 9, modulo M04).
--
-- NOTA DE IMPLEMENTACION. 2026-10-27. Paso 9 (ordenes de pedido, M04). Propuesta por Claude; se
-- construye sobre una decision expresa del propietario. No forma parte del contrato original.
--
-- QUE RESUELVE. El estado de una orden (abierta, parcial, cerrada) y su saldo pendiente NO se
-- almacenan como campos editables: se derivan de los datos, por la regla innegociable 7. Esta
-- vista es la fuente unica de ese estado para la interfaz. Compara, por producto, lo solicitado en
-- la orden contra lo recibido en las recepciones que la referencian (documento.orden_pedido_ref),
-- descartando las recepciones anuladas. De esa comparacion sale el estado:
--   abierta  no hay nada recibido todavia;
--   parcial  hay recibido pero no cubre todo lo solicitado;
--   cerrada  todo lo solicitado quedo recibido, O el responsable la cerro manualmente (regla R14);
--   anulada  la orden fue anulada.
-- El cierre manual (columnas cierre_manual y justificacion_cierre, migracion 0022) es la unica
-- parte del estado que si se almacena, porque es una decision humana no derivable de los datos.
--
-- POR QUE UNA VISTA Y security_invoker. Como no se guarda el estado, la interfaz no debe
-- recalcularlo en el navegador (seria logica eludible y repetida, numeral critico 4): lo entrega
-- la base. La vista se declara con security_invoker = true para que respete la RLS de documento
-- con la identidad de quien consulta y no con la del dueno de la vista; asi, a traves de la vista
-- nadie ve una orden que las politicas de documento le niegan. Queda inscrita en la lista blanca
-- del verificador de vistas (scripts/_verificar-vistas.mjs) y su grant en politicas/0002.
--
-- NOTA SOBRE LA RECEPCION. RESUELTA EN EL PASO 10 (2026-11-02). Cuando se escribio esta migracion,
-- la funcion registrar_recepcion todavia marcaba la orden referenciada como 'parcial' o 'cerrada',
-- escritura que quedaba redundante frente a esta vista y creaba dos fuentes del mismo dato. El Paso
-- 10 la retiro: registrar_recepcion (supabase/funciones/0006) ya no toca el estado de ninguna
-- orden, y esta vista es la unica fuente de ese estado. El asunto P18 de docs/13 queda cerrado.
--
-- ESTA DEFINICION DE LA VISTA QUEDA SUPERADA. La migracion 0025 la volvio a crear para agregar
-- cerrada_por, y la 0027 para agregar fecha_entrega_esperada; lo que queda en una base recien
-- construida es la definicion de la 0027. Esta se conserva intacta porque una migracion ya
-- aplicada no se reescribe: la cadena de migraciones es un historico, no un estado.

create or replace view vw_orden_pedido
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
