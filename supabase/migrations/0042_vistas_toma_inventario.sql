-- Migracion 0042. Lo que la pantalla de la toma LEE: el predicado de «linea desactualizada» y las
-- tres vistas del modulo (Paso 15, modulo M10).
--
-- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (toma de inventario fisico, M10). Se construye sobre
-- las decisiones D3 y D4 de la orden de etapa, que son del PROPIETARIO, y sobre el numeral 17 de
-- CLAUDE.md. Se deja anotada aqui de forma autosuficiente porque la conversacion que la origino se
-- borra al cerrar el paso.
--
-- =======================================================================================
-- POR QUE LA PANTALLA NO CALCULA NADA DE ESTO POR SU CUENTA
-- =======================================================================================
-- El numeral 17 es la leccion que costo dos hallazgos del Paso 14: una pantalla no puede DEDUCIR una
-- regla a partir de un dato que la seguridad a nivel de fila le oculta al usuario que la mira, y la
-- salida no es abrir la lectura, es pedirle a la BASE la respuesta ya calculada, con el MISMO
-- predicado que la base usa al grabar, para que no existan dos definiciones de la regla.
--
-- En este modulo hay tres cosas que la pantalla necesita saber antes de ofrecer el boton de grabar,
-- y las tres se resuelven aqui o en una funcion de la base, nunca en el navegador:
--
--   1. QUE LINEAS ESTAN DESACTUALIZADAS. Es la decision D3: una linea cuyo balde tuvo un movimiento
--      con id mayor que el guardado al registrar el conteo ya no es verdadera, y la base rechaza el
--      grabado con MDTOM. La pantalla tiene que marcar esas lineas ANTES, para que el operario
--      recuente en lugar de perder el trabajo al grabar. El predicado vive en
--      interno.linea_toma_desactualizada y lo invocan LA VISTA Y LA FUNCION DE GRABADO, de modo que
--      la marca de la pantalla y el rechazo de la base no pueden discrepar.
--
--   2. QUE DOCUMENTOS ENTRARON DESPUES DE LA FOTOGRAFIA. Es el criterio 2 de la ficha M10 y lo pide
--      la maqueta aprobada, que dibuja el aviso nombrando el acta que ingreso unidades. La vista
--      vw_toma_movimiento_posterior los lista con su tipo y su fecha, para que la pantalla ofrezca
--      el enlace al kardex.
--
--   3. QUE BALDES ESTAN BLOQUEADOS POR UNA SOLICITUD PENDIENTE. Eso NO se resuelve aqui a proposito:
--      lo responde public.baldes_bloqueados_por_solicitud (supabase/funciones/0022), que es la pieza
--      que el Paso 14 construyo justamente para esto y que la decision D4 manda usar. Una vista de
--      este modulo que leyera solicitud_aprobacion reproduciria el defecto del Paso 14: la politica
--      de esa tabla deja ver a cada usuario UNICAMENTE sus propias solicitudes, de modo que el
--      bloqueo creado por otra persona seria invisible y la pantalla ofreceria grabar una toma que la
--      base va a rechazar con MDBLQ. Por eso ninguna de las tres vistas de abajo menciona esa tabla.
--
-- POR QUE LAS TRES VISTAS NACEN EN UNA MIGRACION. Una vista es esquema persistente y todo esquema
-- persistente nace en una migracion (CLAUDE.md, cierre de modulo). Y los dos ayudantes nacen aqui
-- tambien porque las vistas los invocan: una vista creada en una migracion no puede depender de un
-- objeto de la capa de funciones, que se aplica despues.
--
-- NINGUNA DE LAS TRES ALMACENA NADA. El saldo vigente lo TOMAN de vw_saldo y no vuelven a sumar el
-- kardex (regla innegociable 7, asunto P29), y la clasificacion de cada linea se calcula al leer.
-- Ninguna trae dato de valor (regla innegociable 9).

-- =======================================================================================
-- 1. Los dos ayudantes del movimiento durante la toma
-- =======================================================================================
-- marca_kardex_balde: id maximo de movimiento_kardex de un balde, o cero si no tiene ninguno. Es la
-- misma cifra que registrar_conteo_toma guarda en la linea al momento de capturar.
--
-- ES EL ID Y NO LA MARCA DE TIEMPO, y la razon es la misma que da la anulacion para medir asi el
-- «movimiento posterior»: fecha_hora toma now(), que es CONSTANTE durante toda una transaccion
-- (regla innegociable 4), de modo que dos movimientos nacidos juntos -los dos de un traslado, la
-- entrada y su reversion- empatan y su orden relativo queda indefinido. El id de insercion es
-- estrictamente creciente y nunca empata.
--
-- NO DESCARTA LOS MOVIMIENTOS DE DOCUMENTOS ANULADOS, y eso es deliberado: aqui no se pregunta
-- «cuanto hay» sino «paso algo en este balde despues de que lo contaron», y una anulacion ocurrida
-- durante la toma ES algo que paso y que cambia el saldo. Es la diferencia con
-- interno.balde_con_historia_viva (migracion 0041), que si los descarta porque responde otra
-- pregunta.
create or replace function interno.marca_kardex_balde(
  p_producto text, p_lote text, p_almacen text
)
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(max(k.id), 0)
  from movimiento_kardex k
  where k.producto_codigo = p_producto
    and k.lote is not distinct from p_lote
    and k.almacen_codigo = p_almacen;
$$;

revoke all on function interno.marca_kardex_balde(text, text, text)
  from public, anon, authenticated;

comment on function interno.marca_kardex_balde(text, text, text) is
  'Id maximo de movimiento_kardex de un balde, o cero. Lo guarda registrar_conteo_toma al capturar y '
  'lo vuelve a consultar el grabado para detectar el movimiento ocurrido durante la toma (MDTOM).';

-- linea_toma_desactualizada: UNA SOLA DEFINICION de la regla que la pantalla marca y que la base
-- rechaza. Una linea sin conteo no esta desactualizada: esta PENDIENTE, que es otra cosa y tiene su
-- propio rechazo (MDVAL). Una linea contada cuya marca sea nula seria una linea sin rastro de
-- captura, que la restriccion ck_toma_linea_contada_con_rastro de la migracion 0041 impide; si pese
-- a todo existiera, se trata como desactualizada, que es el lado seguro.
--
-- =======================================================================================
-- POR QUE ESTA FUNCION VIVE EN `public` Y NO EN `interno`, QUE ES DONDE ESTABA
-- =======================================================================================
-- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. Nacio en `interno` y la auditoria del paso lo delato
-- como defecto BLOQUEANTE, encontrado por dos auditores de forma independiente. La razon es una
-- regla de PostgreSQL que no se ve leyendo el SQL: en una vista, los privilegios sobre las TABLAS
-- se resuelven segun el dueno de la vista (o segun quien consulta, con security_invoker), pero las
-- FUNCIONES que la vista invoca se tratan como si se hubieran llamado directamente desde la
-- consulta. De modo que quien consulta la vista necesita EXECUTE sobre ellas y USAGE sobre su
-- esquema. Y `authenticated` no tiene ninguno de los dos sobre `interno`: la migracion 0001 revoca
-- el esquema completo y esta misma migracion revocaba la funcion.
--
-- EL EFECTO MEDIDO HABRIA SIDO: toda consulta de la API a vw_toma_inventario_linea -y por arrastre a
-- vw_toma_inventario, que lee de ella- fallando con 42501, es decir la pantalla de la toma SIN
-- cabecera y SIN detalle para todos los usuarios. No era un agujero de seguridad: la barrera MDTOM
-- corre dentro de grabar_toma_inventario, que es SECURITY DEFINER y nunca dejo de funcionar. Era
-- algo peor de diagnosticar: el modulo entero inservible con todas las barreras en verde.
--
-- Y POR QUE LAS PRUEBAS NO LO VEIAN, que es la parte que hay que recordar: la prueba que lee la
-- vista la consultaba DESPUES de comoPostgres(), es decir como superusuario, que tiene todos los
-- privilegios. Es el numeral 7 de la seccion 4 de CLAUDE.md en su forma mas pura: un defecto que
-- solo aparece con la identidad real del operario. Se agrego la prueba M10-19, que lee las dos
-- vistas con comoUsuario y por tanto con los privilegios de la API.
--
-- LO QUE SE EXPONE A LA API ES UN BOOLEANO Y NADA MAS. La funcion recibe el balde y la marca que la
-- pantalla ya tiene delante y responde SI o NO. Su ayudante interno.marca_kardex_balde -que si
-- devuelve una cifra del kardex de cualquier balde- se queda en `interno` y NO se abre: esta funcion
-- es SECURITY DEFINER, de modo que lo invoca con los privilegios de su dueno y quien consulta no
-- necesita alcanzarlo. Es el mismo reparto que `nombre_de_usuario` (migracion 0038), que una vista
-- invoca y que devuelve unicamente el nombre para mostrar.
--
-- RESTRICCION 9 DEL MOTOR: al ser una funcion de `public` creada en una migracion, se revoca y se
-- concede AQUI MISMO, porque bd:migrar comprueba el cierre antes de que exista la capa de funciones.
-- Su apertura queda declarada en los dos lugares del asunto P5: el grant de
-- supabase/funciones/9999 y la lista blanca de scripts/_verificar-cierre-funciones.mjs.
create or replace function public.linea_toma_desactualizada(
  p_conteo numeric, p_marca_linea bigint, p_producto text, p_lote text, p_almacen text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_conteo is null then false
    when p_marca_linea is null then true
    else interno.marca_kardex_balde(p_producto, p_lote, p_almacen) > p_marca_linea
  end;
$$;

revoke all on function public.linea_toma_desactualizada(numeric, bigint, text, text, text)
  from public, anon, authenticated;
grant execute on function public.linea_toma_desactualizada(numeric, bigint, text, text, text)
  to authenticated;

comment on function public.linea_toma_desactualizada(numeric, bigint, text, text, text) is
  'Verdadero si el balde de una linea contada tuvo un movimiento posterior a su captura, de modo que '
  'su conteo ya no es verdadero. La invocan vw_toma_inventario_linea -para que la pantalla marque la '
  'linea- y grabar_toma_inventario -para rechazar con MDTOM-, de modo que no hay dos definiciones. '
  'Vive en public porque una vista la invoca y quien consulta una vista necesita poder ejecutar sus '
  'funciones; devuelve un booleano y nada mas.';

-- =======================================================================================
-- 2. vw_toma_inventario_linea. El detalle, con su clasificacion resuelta en la base
-- =======================================================================================
-- LA CLASIFICACION SE DECIDE AQUI Y NO EN EL NAVEGADOR (decision D4). Es la misma razon por la que
-- el estado derivado de la orden de pedido dejo de calcularse en la pantalla (asunto P18) y por la
-- que el acumulado del kardex se calcula en la base (migracion 0028): dos definiciones de la misma
-- clasificacion pueden separarse con el tiempo sin que nadie lo note, y la que un auditor lee en el
-- documento es la de la base.
--
-- EL CONTEO CERO ES UN CONTEO, Y DISTINGUIRLO DE «PENDIENTE» ES EL PUNTO DE ESTA COLUMNA. Son dos
-- hechos opuestos -«conte y no habia nada» frente a «todavia no lo he contado»- y se distinguen por
-- `conteo_fisico is null`, nunca por un cero. De ahi que el `case` pregunte primero por el nulo.
--
-- LA DIFERENCIA SE MIDE CONTRA LA FOTOGRAFIA, que es lo que el operario tiene delante y lo que firma
-- en la hoja de conteo. El ajuste que el grabado aplicara se calcula contra el saldo VIGENTE y
-- puede no coincidir si hubo movimiento durante la toma; cuando eso pasa, la columna
-- `desactualizada` lo dice y la linea exige reconteo.
-- El `drop ... if exists` sigue la forma de la migracion 0035 y hace idempotente la creacion: una
-- segunda aplicacion sobre una base que ya tiene la vista fallaria con 42P07. El orden de los drop
-- importa: vw_toma_inventario LEE de vw_toma_inventario_linea, de modo que la dependiente se suelta
-- primero. Sin `cascade`, para que un objeto que dependa de estas vistas y que nadie haya previsto
-- detenga la migracion en lugar de desaparecer en silencio.
drop view if exists vw_toma_movimiento_posterior;
drop view if exists vw_toma_inventario;
drop view if exists vw_toma_inventario_linea;

create view vw_toma_inventario_linea
with (security_invoker = true) as
select
  l.id,
  l.toma_id,
  t.almacen_codigo,
  t.estado as toma_estado,
  l.producto_codigo,
  p.descripcion as producto_descripcion,
  p.categoria,
  um.nombre as unidad_base,
  l.lote,
  l.fecha_vencimiento,
  l.saldo_teorico,
  l.conteo_fisico,
  l.diferencia,
  l.ajuste_aplicado,
  l.contado_por,
  public.nombre_de_usuario(l.contado_por) as contado_por_nombre,
  l.contado_en,
  l.marca_kardex_linea,
  -- Saldo vigente del balde, TOMADO de vw_saldo (no se vuelve a sumar el kardex). Se SUMA sobre las
  -- filas de la vista y no se toma una sola, porque vw_saldo agrupa ademas por fecha_vencimiento: un
  -- balde con dos vencimientos -que la regla de «un lote, un vencimiento» impide hoy, pero que esta
  -- vista no puede dar por supuesto- produciria dos filas y quedarse con una mostraria un saldo
  -- incompleto justo en el dato contra el que se calcula el ajuste. Llega nulo cuando el balde no
  -- tiene saldo; la pantalla no lo muestra como cero porque no es lo mismo.
  sal.saldo as saldo_actual,
  -- Diferencia contra la FOTOGRAFIA. Se recalcula al leer en lugar de leer la columna `diferencia`,
  -- que solo se rellena al grabar: antes de grabar esa columna esta nula y la pantalla necesita la
  -- cifra desde la primera captura.
  case
    when l.conteo_fisico is null then null
    else l.conteo_fisico - coalesce(l.saldo_teorico, 0)
  end as diferencia_calculada,
  case
    when l.conteo_fisico is null then 'pendiente'
    when l.conteo_fisico - coalesce(l.saldo_teorico, 0) = 0 then 'sin_diferencia'
    when l.conteo_fisico - coalesce(l.saldo_teorico, 0) < 0 then 'faltante'
    else 'sobrante'
  end as clasificacion,
  -- =====================================================================================
  -- EL AJUSTE QUE EL GRABADO VA A APLICAR DE VERDAD, QUE NO SIEMPRE ES LA DIFERENCIA
  -- =====================================================================================
  -- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. Estas dos columnas las agrego la auditoria del
  -- paso, que encontro un desajuste entre lo que la pantalla PREVISUALIZABA y lo que la base APLICA.
  --
  -- LA DIFERENCIA se mide contra la FOTOGRAFIA y es lo que el operario conto y firmo. EL AJUSTE se
  -- mide contra el SALDO VIGENTE, porque es lo unico que deja el saldo exactamente igual al conteo
  -- (decision D3, criterio 3 de la ficha M10). Las dos coinciden mientras nada se mueva, y por eso
  -- parecia que bastaba con una.
  --
  -- CUANDO SE SEPARAN, Y POR QUE IMPORTA. Un movimiento ocurrido ENTRE la fotografia y el conteo no
  -- deja la linea desactualizada -la marca de agua se guarda al contar, de modo que ese movimiento es
  -- ANTERIOR a la marca y MDTOM no lo ve, con razon: el conteo si es posterior al movimiento y por
  -- tanto verdadero- pero si cambia el saldo vigente. Caso medido: fotografia 100, entra una
  -- recepcion de 734, el operario cuenta 100 porque la mercancia no llego al estante. La pantalla
  -- mostraba «Sin diferencia» y «Unidades netas por ajustar: 0», y el grabado iba a escribir una
  -- SALIDA DE 734. El ajuste de la base es el correcto -el estante tiene 100 y el sistema debe
  -- decir 100-, lo que estaba mal era la pantalla: le ofrecia al lider aprobar un ajuste de 734
  -- unidades mostrandole un cero, en el unico modulo cuyos ajustes NO pasan por aprobacion dual.
  --
  -- SE RESUELVE EN LA BASE Y CON LA MISMA EXPRESION QUE USA EL GRABADO (`conteo - saldo vigente`),
  -- no en el navegador, para que no haya dos definiciones del ajuste. `ajuste_difiere` es la senal
  -- que la pantalla usa para advertir, y vale falso cuando las dos cifras coinciden, que es el caso
  -- normal.
  case
    when l.conteo_fisico is null then null
    else l.conteo_fisico - coalesce(sal.saldo, 0)
  end as ajuste_previsto,
  case
    when l.conteo_fisico is null then false
    else l.conteo_fisico - coalesce(sal.saldo, 0)
         <> l.conteo_fisico - coalesce(l.saldo_teorico, 0)
  end as ajuste_difiere,
  public.linea_toma_desactualizada(
    l.conteo_fisico, l.marca_kardex_linea, l.producto_codigo, l.lote, t.almacen_codigo
  ) as desactualizada
from toma_inventario_linea l
join toma_inventario t on t.id = l.toma_id
join producto p on p.codigo_interno = l.producto_codigo
join unidad_medida um on um.id = p.unidad_base_id
left join lateral (
  select sum(v.saldo) as saldo
  from vw_saldo v
  where v.producto_codigo = l.producto_codigo
    and v.lote is not distinct from l.lote
    and v.almacen_codigo = t.almacen_codigo
) sal on true;

grant select on vw_toma_inventario_linea to authenticated;

-- =======================================================================================
-- 3. vw_toma_inventario. La cabecera, con el resumen de diferencias
-- =======================================================================================
-- El resumen que la maqueta dibuja -referencias sin diferencia, con faltante, con sobrante,
-- pendientes de conteo y unidades netas por ajustar- se agrega AQUI y no en el navegador, por la
-- misma razon que la clasificacion. `lineas_desactualizadas` alimenta el aviso que la pantalla
-- muestra antes de ofrecer el grabado.
create view vw_toma_inventario
with (security_invoker = true) as
select
  t.id,
  t.almacen_codigo,
  a.nombre as almacen_nombre,
  a.tipo as almacen_tipo,
  t.nombre,
  t.estado,
  t.fecha_inicio,
  t.fecha_cierre,
  t.responsable_id,
  public.nombre_de_usuario(t.responsable_id) as responsable_nombre,
  t.grabada_por,
  public.nombre_de_usuario(t.grabada_por) as grabada_por_nombre,
  t.cancelada_en,
  t.cancelada_por,
  public.nombre_de_usuario(t.cancelada_por) as cancelada_por_nombre,
  t.motivo_cancelacion,
  t.marca_kardex,
  t.documento_consecutivo,
  coalesce(r.lineas_total, 0) as lineas_total,
  coalesce(r.lineas_pendientes, 0) as lineas_pendientes,
  coalesce(r.lineas_sin_diferencia, 0) as lineas_sin_diferencia,
  coalesce(r.lineas_faltante, 0) as lineas_faltante,
  coalesce(r.lineas_sobrante, 0) as lineas_sobrante,
  coalesce(r.lineas_desactualizadas, 0) as lineas_desactualizadas,
  coalesce(r.lineas_ajuste_distinto, 0) as lineas_ajuste_distinto,
  -- Unidades netas por ajustar: la suma de las diferencias de las lineas ya contadas. Puede ser
  -- negativa -mas faltante que sobrante- y es la cifra que la maqueta muestra en el resumen.
  coalesce(r.unidades_netas, 0) as unidades_netas,
  coalesce(r.unidades_ajuste, 0) as unidades_ajuste
from toma_inventario t
join almacen a on a.codigo = t.almacen_codigo
-- El resumen se agrega sobre la VISTA DE LINEAS y no sobre la tabla, de modo que la clasificacion
-- que cuenta este resumen es exactamente la que la pantalla muestra linea por linea. Si se agregara
-- sobre la tabla habria que repetir aqui el `case` de la clasificacion, que es la segunda definicion
-- que este archivo existe para no crear.
left join lateral (
  select
    count(*) as lineas_total,
    count(*) filter (where vl.clasificacion = 'pendiente') as lineas_pendientes,
    count(*) filter (where vl.clasificacion = 'sin_diferencia') as lineas_sin_diferencia,
    count(*) filter (where vl.clasificacion = 'faltante') as lineas_faltante,
    count(*) filter (where vl.clasificacion = 'sobrante') as lineas_sobrante,
    count(*) filter (where vl.desactualizada) as lineas_desactualizadas,
    -- Lineas cuyo ajuste real no coincide con la diferencia que el operario conto, por un movimiento
    -- ocurrido entre la fotografia y el conteo. Alimenta la advertencia que la pantalla muestra antes
    -- de ofrecer el grabado; el por que esta en la nota de ajuste_previsto, arriba.
    count(*) filter (where vl.ajuste_difiere) as lineas_ajuste_distinto,
    coalesce(sum(vl.diferencia_calculada), 0) as unidades_netas,
    -- Las unidades que el grabado va a mover de verdad. Es la cifra que el lider debe leer antes de
    -- grabar; `unidades_netas` es la que el operario conto. Coinciden mientras nada se mueva.
    coalesce(sum(vl.ajuste_previsto), 0) as unidades_ajuste
  from vw_toma_inventario_linea vl
  where vl.toma_id = t.id
) r on true;

grant select on vw_toma_inventario to authenticated;

-- =======================================================================================
-- 4. vw_toma_movimiento_posterior. Los documentos que entraron despues de la fotografia
-- =======================================================================================
-- Es el criterio 2 de la ficha M10: «si hay movimientos durante la toma, la pantalla lo advierte
-- antes de permitir grabar». La vista lista UN documento por fila, con cuantos movimientos dejo en
-- ese almacen y cual fue el primero, para que el aviso pueda decir lo que la maqueta dibuja y
-- ofrecer el enlace al kardex.
--
-- SE ACOTA A LAS TOMAS ABIERTAS: en una toma ya cerrada o cancelada el aviso no significa nada -no
-- hay nada que recontar- y la lista crecería para siempre a medida que el almacen opera.
--
-- RESPETA LA RLS DEL KARDEX Y DE documento con la identidad de quien consulta (security_invoker),
-- de modo que a traves de ella nadie ve movimientos de un almacen que no tiene asignado. Quien
-- opera una toma tiene asignado su almacen -lo exigen las funciones del modulo-, de modo que ve
-- todos los movimientos que le importan; el cruce con documento es LEFT JOIN por el mismo motivo
-- que en vw_kardex: la clave foranea garantiza que la cabecera existe, no que el usuario pueda
-- verla, y con JOIN la fila desapareceria y el aviso callaria un movimiento que si ocurrio.
create view vw_toma_movimiento_posterior
with (security_invoker = true) as
select
  t.id as toma_id,
  k.documento_consecutivo,
  d.tipo as documento_tipo,
  d.fecha_documento,
  count(*) as movimientos,
  min(k.id) as primer_movimiento,
  min(k.fecha_hora) as primera_fecha_hora
from toma_inventario t
join movimiento_kardex k
  on k.almacen_codigo = t.almacen_codigo
 and k.id > t.marca_kardex
left join documento d on d.consecutivo = k.documento_consecutivo
where t.estado = 'en_conteo'
group by t.id, k.documento_consecutivo, d.tipo, d.fecha_documento;

grant select on vw_toma_movimiento_posterior to authenticated;
