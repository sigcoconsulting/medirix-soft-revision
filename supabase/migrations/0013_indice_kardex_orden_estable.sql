-- Migracion 0013. Orden estable del kardex: indice por (fecha_hora, id).
--
-- NOTA DE IMPLEMENTACION. 2026-10-18. Paso 4. Correccion aprobada por el propietario.
--
-- El orden en que aparecen los movimientos en el kardex no es un asunto de presentacion: es el
-- registro mismo. La regla innegociable 5 exige que el kardex sea reconstruible a cualquier
-- fecha, y un auditor que consulte dos veces debe ver siempre el mismo orden. La marca de
-- tiempo fecha_hora toma el reloj de la base al abrir la transaccion y es constante durante toda
-- ella (regla innegociable 4): dos o mas movimientos grabados en una misma operacion (por
-- ejemplo, los dos movimientos de un traslado, o la entrada y su reversion de una anulacion)
-- comparten el mismo instante y su orden relativo quedaria indefinido si solo se ordenara por
-- fecha_hora. El identificador de insercion id, estrictamente creciente, nunca empata y desempata
-- ese caso conservando el orden real de grabado.
--
-- Por eso el kardex se ordena por (fecha_hora, id): fecha y hora primero y, ante empate, el id.
-- El indice simple sobre fecha_hora de la migracion 0006 no respalda ese desempate; se reemplaza
-- por un indice compuesto sobre las dos columnas en ese mismo orden, que cubre tanto el
-- ordenamiento como las consultas de reconstruccion a una fecha de corte (filtro por fecha_hora).
-- El id, al ser el ultimo componente, no exige una columna extra costosa: ya es la clave primaria
-- de la tabla.

drop index if exists ix_movimiento_fecha_hora;
create index ix_movimiento_fecha_hora_id on movimiento_kardex (fecha_hora, id);
