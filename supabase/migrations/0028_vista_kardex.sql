-- Migracion 0028. Vista del kardex con saldo acumulado (Paso 11, modulo M06).
--
-- NOTA DE IMPLEMENTACION. 2026-11-02. Paso 11 (kardex, M06). Propuesta por Claude; se construye
-- sobre decisiones expresas del propietario tomadas al abrir el paso. No forma parte del contrato
-- original; se deja anotada aqui de forma autosuficiente porque la conversacion que la origino se
-- borra al cerrar el paso.
--
-- ESTA VISTA NO ALMACENA NADA. No crea tabla, ni columna de saldo, ni cache. El kardex escribe cero
-- filas: solo lee y presenta. La regla innegociable 7 prohibe que el saldo exista como campo
-- editable, y un saldo "materializado por rendimiento" es exactamente lo que esa regla prohibe. Con
-- doscientas referencias y cincuenta movimientos mensuales (CLAUDE.md, numeral 3) no hay ningun
-- problema de rendimiento que lo justificara.
--
-- QUE RESUELVE. La pantalla del kardex necesita, por cada movimiento, el SALDO ACUMULADO hasta ese
-- movimiento inclusive. Ese acumulado se calcula AQUI, en la base, con una funcion de ventana, y no
-- en el navegador. El motivo no es de rendimiento: es de correccion. Si la pantalla sumara por su
-- cuenta existirian DOS definiciones del saldo -la de la base y la de la interfaz- que pueden
-- separarse con el tiempo sin que nadie lo note. Ese es el defecto que se elimino a lo largo de los
-- modulos anteriores (el estado derivado de la orden, la no conformidad del acta) y no se
-- reintroduce aqui. El saldo tiene una sola definicion: la suma de los movimientos.
--
-- EL ORDEN ES (fecha_hora, id), NO fecha_hora A SECAS. Esto cierra el asunto P2 de
-- docs/13_asuntos_pendientes.md. fecha_hora toma el reloj de la base al abrir la transaccion y es
-- CONSTANTE durante toda ella (regla innegociable 4): los dos movimientos de un traslado, o la
-- entrada y su reversion en una anulacion, nacen con el mismo instante. Ordenar solo por fecha_hora
-- dejaria su orden relativo indefinido, y acumular al reves los dos movimientos de un traslado
-- mostraria un saldo negativo transitorio que nunca ocurrio. El id de insercion, estrictamente
-- creciente, nunca empata y desempata ese caso conservando el orden real de grabado. Es el mismo
-- orden que respalda el indice compuesto de la migracion 0013, creado precisamente para esto.
--
-- POR QUE EL ACUMULADO SE CALCULA SOBRE movimiento_kardex SOLA, ANTES DE CRUZAR CON documento. El
-- acumulado se obtiene en el bloque `acumulado`, que lee UNICAMENTE movimiento_kardex. Solo despues
-- se agregan los atributos de la cabecera. No es un gusto de estilo: si el cruce con documento
-- ocurriera antes de la ventana, las filas cuya cabecera la RLS de documento le oculta al usuario
-- quedarian FUERA de la suma y el acumulado saldria mal para ese usuario. El caso no es teorico: en
-- una recepcion con no conformidad tecnica el movimiento va al almacen de cuarentena mientras la
-- cabecera declara el almacen de destino general, de modo que un usuario asignado solo a cuarentena
-- ve el movimiento y no necesariamente la cabecera. Calculando el acumulado sobre la tabla sola, el
-- conjunto que suma la ventana es EXACTAMENTE el mismo que agrega vw_saldo -misma tabla, misma RLS,
-- misma identidad-, y de ahi que las dos cuentas no puedan separarse.
--
-- Por el mismo motivo el cruce con documento es LEFT JOIN y no JOIN: la clave foranea garantiza que
-- la cabecera existe, pero no que el usuario pueda verla. Con LEFT JOIN el movimiento se sigue
-- viendo y sus columnas de cabecera llegan nulas, que es la verdad ("no tiene permitido ver ese
-- documento"); con JOIN la fila desapareceria y el saldo de la pantalla dejaria de cuadrar.
--
-- COMO SOBREVIVE EL FILTRO POR RANGO DE FECHAS. La pantalla filtra la vista por fecha_hora para
-- mostrar un periodo. Ese filtro NO puede alterar el acumulado: la primera fila visible debe traer
-- ya sumado todo lo anterior, que es justamente lo que un auditor necesita ver. Y no lo altera, por
-- semantica de SQL y no por suerte del planificador: una condicion externa solo puede empujarse
-- dentro de una subconsulta con funciones de ventana cuando menciona columnas del PARTITION BY,
-- porque en cualquier otro caso cambiaria el resultado; PostgreSQL tiene prohibido hacerlo.
-- fecha_hora no esta en el PARTITION BY, de modo que el filtro de fechas se aplica DESPUES de
-- calcular la ventana: oculta filas sin tocar la cuenta. Los filtros por producto, lote y almacen
-- SI mencionan columnas del PARTITION BY y por tanto si se empujan, que es lo deseable: recortan la
-- consulta y, al ser el corte por particiones completas, no afectan el acumulado de la que queda.
-- La prueba M06-4 del banco deja esto demostrado contra la base, no asumido.
--
-- POR QUE security_invoker. Igual que vw_saldo, vw_orden_pedido y vw_recepcion: la vista debe
-- respetar la RLS de movimiento_kardex y de documento con la identidad de QUIEN CONSULTA y no con la
-- de su dueno. Sin esa clausula, a traves de la vista se verian movimientos de un almacen que las
-- politicas le niegan al usuario. Queda inscrita en la lista blanca del verificador de vistas
-- (scripts/_verificar-vistas.mjs), que comprueba contra el catalogo real que la clausula sigue
-- puesta, y su grant se repite en politicas/0002 porque el "revoke all on all tables" de ese archivo
-- tambien alcanza a las vistas.
--
-- LO QUE NO TRAE. Ningun dato de valor: el inventario no se valoriza (regla innegociable 9). Y
-- ninguna columna que diga si el lote esta vencido o en que color del semaforo cae: eso lo decide la
-- escala unica de src/dominio/semaforo.ts a partir de fecha_vencimiento y de los umbrales de la
-- tabla parametro. Duplicar la escala en SQL crearia una segunda fuente de verdad del semaforo.

create view vw_kardex
with (security_invoker = true) as
with acumulado as (
  select
    m.id,
    m.documento_consecutivo,
    m.producto_codigo,
    m.lote,
    m.fecha_vencimiento,
    m.registro_sanitario_id,
    m.almacen_codigo,
    m.signo,
    m.cantidad,
    m.clase,
    m.fecha_hora,
    m.usuario_id,
    -- Saldo acumulado del balde (producto, lote, almacen) hasta este movimiento inclusive. La
    -- expresion que suma es la MISMA de vw_saldo (entrada en positivo, salida en negativo); lo unico
    -- que cambia es que aqui se acumula en el orden del kardex en lugar de agregarse de una vez. El
    -- marco se declara explicito aunque coincida con el de omision: deja escrito que el acumulado va
    -- desde el primer movimiento del balde hasta el actual, sin asomarse a los posteriores.
    sum(case when m.signo = 'entrada' then m.cantidad else -m.cantidad end) over (
      partition by m.producto_codigo, m.lote, m.almacen_codigo
      order by m.fecha_hora, m.id
      rows between unbounded preceding and current row
    ) as saldo_acumulado
  from movimiento_kardex m
)
select
  a.id,
  a.fecha_hora,
  a.documento_consecutivo,
  d.tipo as documento_tipo,
  d.estado as documento_estado,
  d.fecha_documento,
  d.numero_factura,
  d.numero_remision,
  d.justificacion,
  d.orden_pedido_ref,
  d.proveedor_id,
  d.area_id,
  d.almacen_origen,
  d.almacen_destino,
  a.producto_codigo,
  a.lote,
  a.fecha_vencimiento,
  a.registro_sanitario_id,
  a.almacen_codigo,
  a.signo,
  a.clase,
  a.cantidad,
  -- Entrada y salida como dos columnas separadas, que es como se leen las dos columnas del kardex en
  -- papel y en la maqueta. No es informacion nueva: es la misma cantidad repartida segun el signo.
  case when a.signo = 'entrada' then a.cantidad else 0 end as entrada,
  case when a.signo = 'salida' then a.cantidad else 0 end as salida,
  a.saldo_acumulado,
  a.usuario_id
from acumulado a
left join documento d on d.consecutivo = a.documento_consecutivo;

grant select on vw_kardex to authenticated;
