-- Migracion 0035. Vistas de cuarentena: vw_cuarentena y vw_cuarentena_liberacion
-- (Paso 13, modulo M08).
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (traslados y cuarentena, M08). Propuesta por Claude
-- sobre decisiones expresas del propietario tomadas al abrir el paso (D1 y D10 de la orden de etapa).
-- Se deja anotada aqui de forma autosuficiente porque la conversacion que la origino se borra al
-- cerrar el paso.
--
-- ESTAS VISTAS NO ALMACENAN NADA. No crean tabla, ni columna de saldo, ni cache, ni bandera de
-- estado. La regla innegociable 7 prohibe que el saldo exista como campo editable, y la decision D1
-- extiende el mismo criterio a la cuarentena: LA CUARENTENA NO ES UN ESTADO ALMACENADO. La existencia
-- retenida es, por definicion, la existencia cuyo almacen es de tipo cuarentena; no hay bandera que
-- marcar ni desmarcar, y por tanto no hay bandera que pueda quedar desincronizada del saldo real.
--
-- NO SE ESCRIBE UNA TERCERA EXPRESION DEL SALDO, Y ESO ES LO PRINCIPAL DE ESTE ARCHIVO. El asunto
-- P29 de docs/13 documenta que el saldo ya esta ESCRITO dos veces -vw_saldo lo agrega por balde y
-- vw_kardex lo acumula movimiento a movimiento- y que lo que impide que esas dos cuentas se separen
-- es la prueba M06-3 del banco. Agregar aqui una tercera suma sobre movimiento_kardex multiplicaria
-- ese riesgo por tres. Por eso vw_cuarentena TOMA el saldo de vw_saldo y no vuelve a sumar nada: la
-- cantidad retenida que muestra la pantalla es, literalmente, la misma fila de vw_saldo que ve el
-- kardex. De movimiento_kardex (a traves de vw_kardex) solo lee una MARCA TEMPORAL -el instante en
-- que el lote entro a la cuarentena-, que no es un saldo y no existe en ninguna otra parte.
--
-- POR QUE EL INSTANTE DE INGRESO SE LEE DE vw_kardex Y NO DE movimiento_kardex. vw_kardex ya resuelve
-- dos cosas que harian falta repetir aqui: trae el estado de la cabecera (para descartar lo anulado)
-- y respeta la RLS de movimiento_kardex y de documento con la identidad de quien consulta. Leerla
-- cuesta una vista mas en el plan y ahorra duplicar la decision de que movimiento cuenta.
--
-- POR QUE security_invoker. Igual que vw_saldo, vw_kardex y las demas vistas del sistema: sin esa
-- clausula la vista correria con los privilegios de su dueno y a traves de ella se verian
-- existencias de almacenes que las politicas le niegan al usuario. Queda inscrita en la lista blanca
-- de scripts/_verificar-vistas.mjs, que comprueba contra el catalogo real que la clausula sigue
-- puesta, y su grant se repite en supabase/politicas/0002 porque el "revoke all on all tables" de
-- ese archivo tambien alcanza a las vistas (asunto P5).
--
-- LO QUE NO TRAEN. Ningun dato de valor: el inventario no se valoriza (regla innegociable 9). Y
-- ninguna columna que diga en que color del semaforo cae el lote: eso lo decide la escala unica de
-- src/dominio/semaforo.ts a partir de fecha_vencimiento y de los umbrales de la tabla parametro.
-- Duplicar la escala en SQL crearia una segunda fuente de verdad del semaforo.

-- =======================================================================================
-- vw_cuarentena. Existencias retenidas, una fila por balde (producto, lote, almacen).
-- =======================================================================================
-- COMO SE DETERMINA EL INSTANTE DE INGRESO, Y POR QUE EL PRIMERO Y NO EL ULTIMO. La permanencia en
-- cuarentena se cuenta "desde el instante de la entrada del lote al almacen de cuarentena". Si un
-- mismo balde recibio varias entradas -por ejemplo, una recepcion no conforme y despues un traslado
-- por alerta sanitaria del mismo lote-, la retencion empezo en la PRIMERA: es la fecha que le
-- interesa a quien vigila cuanto tiempo lleva inmovilizada una existencia, y la que un auditor
-- compara contra el plazo de decision. Tomar la ultima haria que cada nueva entrada "rejuveneciera"
-- un lote retenido desde hace meses, que es justo lo contrario de lo que el indicador debe advertir.
-- El desempate es (fecha_hora, id), el mismo orden estable del kardex que fija la migracion 0013:
-- fecha_hora es constante dentro de una transaccion (regla innegociable 4), de modo que dos
-- movimientos del mismo instante solo los separa el id de insercion.
--
-- SE DESCARTA LO ANULADO. Un movimiento cuya cabecera quedo anulada no es un ingreso a cuarentena:
-- es un hecho deshecho. Se excluye por documento_estado, con el mismo criterio con que
-- vencimiento_de_lote dejo de mirar los documentos anulados (ver su encabezado en
-- supabase/funciones/0001_apoyo_dominio.sql).
--
-- LOS DIAS DE PERMANENCIA SE CUENTAN CON EL CALENDARIO DE LA INSTITUCION. hoy_institucional() y
-- fecha_institucional() resuelven el dia con la zona horaria declarada en la tabla parametro y no
-- con la de la sesion del servidor (asunto P27, migracion 0029). No es un detalle: con el servidor
-- en UTC, un lote que ingreso a las ocho de la noche hora de Colombia figuraria como ingresado al
-- dia siguiente y el indicador restaria un dia de permanencia a toda la cuarentena.
--
-- solicitud_pendiente NO ES ESTADO ALMACENADO: es el consecutivo de la solicitud de aprobacion que
-- hoy esta pendiente sobre el balde, leido en vivo de solicitud_aprobacion, que es la misma consulta
-- que hace la funcion lote_bloqueado_por_solicitud para imponer el bloqueo. Sirve para que la
-- pantalla no ofrezca una accion que la base va a rechazar. Advertencia deliberada: la RLS de
-- solicitud_aprobacion solo deja ver las solicitudes propias y, a quien tiene el permiso de decidir,
-- todas; un usuario que no vea la solicitud recibira nulo aqui y la base rechazara la operacion con
-- MDBLQ. La pantalla es comodidad, la barrera es la base (CLAUDE.md, numeral critico 4).
-- El "drop view if exists" hace la migracion reaplicable. Sin el, una ejecucion que se detuviera
-- entre las dos vistas dejaria la primera creada y la reejecucion fallaria con 42P07. Al recrearla se
-- CONSERVAN la clausula security_invoker y los grant del final, como exige el numeral 2 de las
-- restricciones del motor de CLAUDE.md.
drop view if exists vw_cuarentena;
create view vw_cuarentena
with (security_invoker = true) as
with ingreso as (
  select distinct on (k.producto_codigo, k.lote, k.almacen_codigo)
    k.producto_codigo,
    k.lote,
    k.almacen_codigo,
    k.fecha_hora as fecha_ingreso,
    k.documento_consecutivo as documento_origen,
    k.clase as clase_ingreso
  from vw_kardex k
  join almacen a on a.codigo = k.almacen_codigo
  where a.tipo = 'cuarentena'
    and k.signo = 'entrada'
    and k.documento_estado is distinct from 'anulada'
  order by
    k.producto_codigo, k.lote, k.almacen_codigo, k.fecha_hora, k.id
)
select
  s.producto_codigo,
  p.descripcion as producto_descripcion,
  p.categoria,
  ub.nombre as unidad_base,
  s.lote,
  s.fecha_vencimiento,
  s.almacen_codigo,
  a.nombre as almacen_nombre,
  -- La cantidad retenida es el saldo de vw_saldo, no una suma nueva (decision D1, asunto P29).
  s.saldo as cantidad,
  i.documento_origen,
  d.tipo as documento_origen_tipo,
  i.clase_ingreso,
  i.fecha_ingreso,
  -- El motivo acotado lo declara LA LINEA del documento que ordeno la retencion (migracion 0034),
  -- no su cabecera: una recepcion puede llevar unas lineas al general y otras a cuarentena.
  ln.motivo_retencion,
  -- Texto con el que la persona explico el caso concreto. En la recepcion no conforme es el campo de
  -- observaciones de la linea, que registrar_recepcion exige con el codigo MDR11; en el traslado a
  -- cuarentena es la justificacion de la cabecera. Se expone resuelto en una sola columna para que
  -- la pantalla no tenga que saber de que tipo de documento vino el lote.
  coalesce(ln.observaciones, d.justificacion) as justificacion_retencion,
  -- Dias cumplidos en cuarentena, en el calendario de la institucion. Nulo si no se pudo ubicar el
  -- movimiento de ingreso (balde visible por saldo cuya cabecera la RLS le oculta al consultante).
  case
    when i.fecha_ingreso is null then null
    else (public.hoy_institucional() - public.fecha_institucional(i.fecha_ingreso))
  end as dias_permanencia,
  sa.consecutivo as solicitud_pendiente
from vw_saldo s
join almacen a on a.codigo = s.almacen_codigo and a.tipo = 'cuarentena'
join producto p on p.codigo_interno = s.producto_codigo
join unidad_medida ub on ub.id = p.unidad_base_id
left join ingreso i
  on i.producto_codigo = s.producto_codigo
 and i.lote is not distinct from s.lote
 and i.almacen_codigo = s.almacen_codigo
left join documento d on d.consecutivo = i.documento_origen
-- La linea del documento de ingreso que corresponde a ESTE balde. Se empareja por documento,
-- producto, lote y almacen de destino, porque movimiento_kardex no guarda una referencia a la linea
-- que lo origino; se toma la de numero mas bajo si por cualquier motivo hubiera mas de una, que es
-- la primera que declaro la retencion.
left join lateral (
  select dl.motivo_retencion, dl.observaciones
  from documento_linea dl
  where dl.documento_consecutivo = i.documento_origen
    and dl.producto_codigo = s.producto_codigo
    and dl.lote is not distinct from s.lote
    and dl.almacen_destino = s.almacen_codigo
  order by dl.numero_linea
  limit 1
) ln on true
-- La solicitud pendiente se toma con LATERAL y "limit 1", y no con un left join corriente, para que
-- la vista no pueda MULTIPLICAR filas por su cuenta. Hoy es imposible que un balde tenga dos
-- solicitudes pendientes -tanto solicitar_liberacion_cuarentena como solicitar_baja_o_ajuste
-- rechazan la segunda con MDBLQ-, pero esa garantia vive en las funciones y no en la vista. Si
-- alguna vez se relajara, un left join corriente duplicaria la fila del balde y los indicadores de
-- la pantalla contarian DOS VECES la misma existencia retenida: una vista que depende de una regla
-- ajena para no mentir es una vista fragil, y aqui se protege sola.
left join lateral (
  select sa.consecutivo
  from solicitud_aprobacion sa
  where sa.producto_codigo = s.producto_codigo
    and sa.lote is not distinct from s.lote
    and sa.almacen_codigo = s.almacen_codigo
    and sa.estado = 'pendiente'
  order by sa.fecha_solicitud, sa.consecutivo
  limit 1
) sa on true
where s.saldo > 0;

-- =======================================================================================
-- vw_cuarentena_liberacion. Liberaciones ya ejecutadas, una fila por linea liberada.
-- =======================================================================================
-- QUE CUENTA COMO LIBERACION, Y POR QUE SE DEFINE POR EL HECHO Y NO POR EL TRAMITE. Una liberacion
-- es un documento de traslado cuyo almacen de ORIGEN es de tipo cuarentena y cuyo destino no lo es.
-- Se define asi, sobre el hecho grabado en el kardex y no sobre la solicitud que lo autorizo, por
-- una razon concreta: el indicador "liberados en el mes" tiene que contar lo que REALMENTE salio de
-- cuarentena, con independencia del camino por el que se autorizo. Si contara solicitudes aprobadas,
-- una liberacion ejecutada por otra via quedaria fuera del indicador y la pantalla mentiria.
--
-- NO SE CONFUNDE CON UN TRASLADO ORDINARIO NI CON UNA DEVOLUCION. Un traslado ordinario no puede
-- salir de cuarentena: lo rechaza registrar_traslado con el codigo MDCUA, de modo que el unico
-- documento de tipo traslado con origen en cuarentena que puede existir es una liberacion. La
-- devolucion al proveedor lleva su propio tipo de documento ('devolucion', migracion 0033) y por eso
-- no entra en esta vista. Y se descarta lo anulado, que es un hecho deshecho.
--
-- EL MES ES EL DE LA INSTITUCION Y SE CUENTA SOBRE fecha_registro, NO SOBRE fecha_documento
-- (decision D10). fecha_documento es la unica marca que el cliente puede escribir y puede ser
-- anterior a hoy; fecha_registro la fija el servidor con now() y no es editable (regla innegociable
-- 4). La pregunta "cuantos lotes se liberaron este mes" es sobre CUANDO SE DECIDIO la liberacion, y
-- esa decision ocurre en el instante del grabado. Ese instante se lee con el calendario de la
-- institucion: con el servidor en UTC, una liberacion grabada el 30 de noviembre a las ocho de la
-- noche hora de Colombia caeria en diciembre y el indicador de noviembre perderia una liberacion.
-- La columna del_mes_actual deja la comparacion resuelta en la base, con la misma zona, para que la
-- pantalla no la repita con el calendario del equipo del operario.
-- "drop view if exists" por el mismo motivo que en vw_cuarentena: hace la migracion reaplicable.
drop view if exists vw_cuarentena_liberacion;
create view vw_cuarentena_liberacion
with (security_invoker = true) as
select
  d.consecutivo as documento,
  d.fecha_documento,
  d.fecha_registro,
  d.almacen_origen,
  ao.nombre as almacen_origen_nombre,
  d.almacen_destino,
  ad.nombre as almacen_destino_nombre,
  l.numero_linea,
  l.producto_codigo,
  p.descripcion as producto_descripcion,
  l.lote,
  l.fecha_vencimiento,
  l.cantidad_recibida as cantidad,
  d.usuario_id as responsable_id,
  to_char(public.fecha_institucional(d.fecha_registro), 'YYYY-MM') as mes_institucional,
  (
    to_char(public.fecha_institucional(d.fecha_registro), 'YYYY-MM')
    = to_char(public.hoy_institucional(), 'YYYY-MM')
  ) as del_mes_actual
from documento d
join documento_linea l on l.documento_consecutivo = d.consecutivo
join almacen ao on ao.codigo = d.almacen_origen and ao.tipo = 'cuarentena'
join almacen ad on ad.codigo = d.almacen_destino and ad.tipo <> 'cuarentena'
join producto p on p.codigo_interno = l.producto_codigo
where d.tipo = 'traslado'
  and d.estado <> 'anulada';

-- Privilegio de lectura. Se concede aqui y se REPITE en supabase/politicas/0002, porque el
-- "revoke all on all tables in schema public" de ese archivo tambien alcanza a las vistas y lo
-- borraria en cada bd:aplicar-seguridad (asunto P5, igual que vw_saldo y vw_kardex).
grant select on vw_cuarentena to authenticated;
grant select on vw_cuarentena_liberacion to authenticated;
