-- Migracion 0032. Agrega la columna regla_aplicada a documento_linea.
--
-- Cuando una salida a consumo se graba, la funcion registrar_salida deriva automaticamente
-- que regla de despacho se aplico en cada linea:
--   'fefo'                 El lote coincide con el propuesto por vencimiento mas proximo.
--   'siguiente_por_saldo'  Continuacion del siguiente lote porque el saldo del primero no
--                          cubria la solicitud completa del producto.
--   'excepcion'            El operario eligio un lote distinto al propuesto y registro la
--                          justificacion (regla R6).
--
-- La columna es nullable porque solo aplica a actas de entrega: las lineas de recepcion y
-- otros tipos de documento la dejan en null.

alter table documento_linea
  add column if not exists regla_aplicada text;

alter table documento_linea
  add constraint ck_regla_aplicada
  check (regla_aplicada is null or regla_aplicada in ('fefo', 'siguiente_por_saldo', 'excepcion'));
