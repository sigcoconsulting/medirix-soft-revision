-- Migracion 0011. Clasificacion de riesgo propia para reactivos de diagnostico in vitro.
--
-- NOTA DE IMPLEMENTACION. 2026-10-18. Paso 3. Correccion aprobada por el propietario tras la
-- verificacion del esquema. Los dispositivos medicos y los reactivos de diagnostico in vitro
-- se rigen por decretos distintos y sus escalas de clasificacion de riesgo no coinciden, de
-- modo que clasificar un reactivo con la escala de dispositivos (I, IIa, IIb, III) no describe
-- nada real y un auditor lo detectaria. Se crea un enumerado propio para la clase de riesgo de
-- reactivos, separado del de dispositivos, y la matriz de aplicabilidad pasa a exigir a cada
-- categoria el suyo: dispositivo_medico usa clase_riesgo; reactivo_diagnostico usa
-- clase_riesgo_reactivo; medicamento e insumo no usan ninguna.
--
-- El enumerado nace con un unico valor provisional, 'pendiente_definicion'. Las categorias
-- reales de clasificacion de los reactivos de diagnostico in vitro las confirma el propietario;
-- hasta esa confirmacion el valor provisional permite que el modelo quede cerrado y coherente.

create type clase_riesgo_reactivo as enum ('pendiente_definicion');

comment on type clase_riesgo_reactivo is
  'Clase de riesgo de reactivos de diagnostico in vitro. Escala propia, distinta de la de '
  'dispositivos. Valor provisional pendiente de que el propietario confirme las categorias '
  'reales. NOTA DE IMPLEMENTACION del Paso 3.';

-- Nueva columna. Nullable en la estructura; la obligatoriedad por categoria la impone la matriz.
alter table producto add column clase_riesgo_reactivo clase_riesgo_reactivo;

comment on column producto.clase_riesgo_reactivo is
  'Clase de riesgo propia del reactivo de diagnostico in vitro. Solo aplica a esa categoria.';

-- El orden de los tres pasos siguientes es critico. La restriccion vieja de la migracion 0005
-- exige clase_riesgo no nula a los reactivos; por eso debe retirarse ANTES de ajustar los datos.
-- Si se intentara liberar clase_riesgo con la restriccion vieja todavia en vigor, la propia
-- correccion chocaria con ella. Primero se retira la restriccion vieja, luego se ajustan los
-- datos y solo entonces se instala la restriccion nueva, que ya valida contra las filas ajustadas.
alter table producto drop constraint chk_producto_aplicabilidad;

-- Migracion de datos defensiva. No depende de ninguna fila de ejemplo concreta: actualiza por
-- categoria cualquier reactivo que exista. En un despliegue nuevo no hay reactivos cargados en
-- este punto y la sentencia no toca ninguna fila, de modo que el esquema no queda atado a los
-- datos de prueba; la semilla corregida es la unica responsable del dato correcto. Cuando si hay
-- reactivos cargados con la escala de dispositivos, los pasa al valor provisional del enumerado
-- propio y libera clase_riesgo, que no les corresponde.
update producto
  set clase_riesgo_reactivo = 'pendiente_definicion', clase_riesgo = null
  where categoria = 'reactivo_diagnostico';

-- Se reescribe la matriz de aplicabilidad para que cada categoria use su propia escala de
-- riesgo. Es la misma matriz de la migracion 0005 con dos cambios: reactivo_diagnostico exige
-- clase_riesgo_reactivo no nula y clase_riesgo nula; y las demas categorias exigen ademas que
-- clase_riesgo_reactivo quede nula.
alter table producto add constraint chk_producto_aplicabilidad check (
  case categoria
    when 'medicamento' then
      principio_activo is not null
      and forma_farmaceutica is not null
      and concentracion is not null
      and marca is null
      and clase_riesgo is null
      and clase_riesgo_reactivo is null
      and vida_util is null
      and serie is null
      and unidad_medida_normativa_id is not null
    when 'dispositivo_medico' then
      marca is not null
      and clase_riesgo is not null
      and clase_riesgo_reactivo is null
      and vida_util is not null
      and principio_activo is null
      and forma_farmaceutica is null
      and concentracion is null
      and unidad_medida_normativa_id is null
    when 'reactivo_diagnostico' then
      marca is not null
      and clase_riesgo_reactivo is not null
      and clase_riesgo is null
      and principio_activo is null
      and forma_farmaceutica is null
      and concentracion is null
      and vida_util is null
      and serie is null
      and unidad_medida_normativa_id is null
    when 'insumo' then
      marca is not null
      and vida_util is not null
      and principio_activo is null
      and forma_farmaceutica is null
      and concentracion is null
      and clase_riesgo is null
      and clase_riesgo_reactivo is null
      and serie is null
      and unidad_medida_normativa_id is not null
  end
);
