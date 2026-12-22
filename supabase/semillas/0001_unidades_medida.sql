-- Semilla 0001. Unidades de medida. Semilla minima de produccion.
--
-- Carga tres conjuntos en la tabla unidad_medida:
--   base       de datos/unidades_base.csv
--   comercial  de datos/presentaciones_comerciales.csv
--   normativa  conjunto minimo (mg, g, mL, unidad)
--
-- NOTA DE IMPLEMENTACION. 2026-10-17. Paso 3. El conjunto normativa no existe como CSV en
-- datos/. Los CSV de unidades son anteriores a la separacion entre unidad base y unidad de
-- medida normativa que aprobo el propietario (ver docs/04 y docs/05). Como el esquema exige
-- una unidad normativa no nula para medicamento e insumo, aqui se siembra un conjunto minimo
-- de unidades normativas para que esos productos puedan existir. Se deja marcado por no
-- provenir de un CSV del paquete.

insert into unidad_medida (tipo, nombre, activo) values
  ('base', 'unidad', true),
  ('base', 'tableta', true),
  ('base', 'cápsula', true),
  ('base', 'ampolla', true),
  ('base', 'vial', true),
  ('base', 'frasco', true),
  ('base', 'tubo', true),
  ('base', 'sobre', true),
  ('base', 'par', true),
  ('base', 'mililitro', true),
  ('base', 'litro', true),
  ('base', 'gramo', true),
  ('base', 'miligramo', true),
  ('base', 'metro', true),
  ('base', 'rollo', true),
  ('comercial', 'unidad', true),
  ('comercial', 'caja', true),
  ('comercial', 'bolsa', true),
  ('comercial', 'paquete', true),
  ('comercial', 'frasco', true),
  ('comercial', 'tubo', true),
  ('comercial', 'blíster', true),
  ('comercial', 'kit', true),
  ('comercial', 'galón', true),
  ('comercial', 'botella', true),
  ('normativa', 'miligramo', true),
  ('normativa', 'gramo', true),
  ('normativa', 'mililitro', true),
  ('normativa', 'unidad', true)
on conflict (tipo, nombre) do nothing;
