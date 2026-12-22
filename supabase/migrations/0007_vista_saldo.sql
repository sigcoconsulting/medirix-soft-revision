-- Migracion 0007. Vista vw_saldo.
--
-- El saldo no es una tabla ni una columna: se calcula sumando los movimientos del kardex
-- (regla R7). La consulta es exactamente la de la seccion 4 de docs/02_modelo_de_datos.md:
-- entradas menos salidas, agrupadas por producto, lote, almacen y vencimiento, descartando
-- las combinaciones cuyo saldo neto es cero. El saldo a una fecha dada se obtiene filtrando
-- movimiento_kardex por fecha_hora <= fecha antes de agrupar.
--
-- UNICA adicion respecto del texto del documento: la clausula security_invoker = true. Una
-- vista se ejecuta por defecto con los privilegios de quien la creo y saltaria las politicas
-- de seguridad a nivel de fila de movimiento_kardex, dejando ver saldos de almacenes no
-- asignados al usuario. Con security_invoker la vista respeta la politica de la tabla base.
-- Hoy, sin politicas (son el Paso 4), la clausula no cambia el resultado; se deja escrita
-- ahora para que el aislamiento por almacen funcione en cuanto existan las politicas y para
-- no depender de recordar anadirla despues. Se deja constancia de esta desviacion.
create view vw_saldo with (security_invoker = true) as
select producto_codigo, lote, almacen_codigo, fecha_vencimiento,
       sum(case when signo = 'entrada' then cantidad else -cantidad end) as saldo
from movimiento_kardex
group by producto_codigo, lote, almacen_codigo, fecha_vencimiento
having sum(case when signo = 'entrada' then cantidad else -cantidad end) <> 0;
