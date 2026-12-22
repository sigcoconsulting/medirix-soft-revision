-- Semilla 0005. DATOS FICTICIOS DE PRUEBA. No es semilla de produccion.
--
-- Carga areas, almacenes y productos de ejemplo para desarrollo y demostracion. En el
-- despliegue de un cliente real este archivo NO se ejecuta: la puesta en marcha aplica solo
-- las semillas minimas (0001 a 0004) y luego carga los datos reales desde la interfaz, como
-- indica docs/11_despliegue_y_operacion.md.
--
-- Fuentes: datos/almacenes_ejemplo.csv y datos/productos_ejemplo.csv.
--
-- NOTAS DE IMPLEMENTACION. 2026-10-17. Paso 3. Tres ajustes sobre los CSV de ejemplo, que
-- son anteriores a decisiones ya incorporadas al esquema:
--   1. El area "Laboratorio clínico" se crea aqui porque el almacen 02 la referencia como
--      subalmacen de area y el esquema exige que exista. Es dato de prueba.
--   2. A los productos de categoria medicamento e insumo se les asigna una unidad de medida
--      normativa (mg, g o unidad), que el CSV no trae porque es anterior a la separacion de
--      unidades aprobada por el propietario. El esquema la exige no nula para esas categorias.
--   3. El reactivo de diagnostico de ejemplo se carga con su escala de riesgo propia. La
--      migracion 0011 separo la clasificacion de riesgo de los reactivos de la de dispositivos
--      (decretos distintos, escalas que no coinciden): el reactivo usa clase_riesgo_reactivo, no
--      clase_riesgo. La migracion 0021 reemplazo el valor provisional por las tres categorias
--      reales del articulo 3 del Decreto 3770 de 2004 (I, II, III). El valor 'II' que lleva el
--      reactivo de ejemplo es ILUSTRATIVO, para que la semilla quede coherente; no es una
--      determinacion normativa sobre esa tirilla concreta.

-- Area de prueba para el subalmacen 02.
insert into area_servicio (nombre, tipo_servicio, estado)
select 'Laboratorio clínico', 'laboratorio', 'activo'
where not exists (select 1 from area_servicio where nombre = 'Laboratorio clínico');

-- Almacenes de ejemplo. responsable_id queda nulo: los usuarios se crean en la puesta en
-- marcha, enlazados a Supabase Auth.
insert into almacen (codigo, nombre, tipo, area_id, estado) values
  ('01', 'Almacén central', 'general', null, 'activo'),
  ('03', 'Cuarentena', 'cuarentena', null, 'activo')
on conflict (codigo) do nothing;

insert into almacen (codigo, nombre, tipo, area_id, estado)
select '02', 'Almacén laboratorio', 'subalmacen_area',
       (select id from area_servicio where nombre = 'Laboratorio clínico' limit 1), 'activo'
on conflict (codigo) do nothing;

-- Productos de ejemplo. Las unidades se resuelven por nombre y tipo. Las cantidades y el
-- factor de conversion van en los terminos del CSV. codigo_interno respeta el patron PR-000000.
insert into producto (
  codigo_interno, descripcion, categoria, principio_activo, forma_farmaceutica, concentracion,
  marca, serie, clase_riesgo, clase_riesgo_reactivo, vida_util, fabricante,
  unidad_base_id, presentacion_comercial_id, factor_conversion, unidad_medida_normativa_id,
  condicion_conservacion, stock_minimo
)
values
  (
    'PR-000088', 'Acetaminofén 500 mg tableta', 'medicamento', 'Acetaminofén', 'Tableta', '500 mg',
    null, null, null, null, null, 'Lab. Genfar S.A.',
    (select id from unidad_medida where tipo = 'base' and nombre = 'tableta'),
    (select id from unidad_medida where tipo = 'comercial' and nombre = 'caja'),
    100,
    (select id from unidad_medida where tipo = 'normativa' and nombre = 'miligramo'),
    'ambiente_menor_25', 400
  ),
  (
    'PR-000118', 'Cefazolina 1 g polvo para inyección', 'medicamento', 'Cefazolina sódica', 'Polvo para inyección', '1 g',
    null, null, null, null, null, 'Lab. Sandoz',
    (select id from unidad_medida where tipo = 'base' and nombre = 'vial'),
    (select id from unidad_medida where tipo = 'comercial' and nombre = 'caja'),
    50,
    (select id from unidad_medida where tipo = 'normativa' and nombre = 'gramo'),
    'ambiente_menor_25', 150
  ),
  (
    'PR-000212', 'Equipo de venoclisis macrogoteo', 'dispositivo_medico', null, null, null,
    'Bioline', null, 'IIa', null, '5 años', 'Bioline Colombia S.A.S.',
    (select id from unidad_medida where tipo = 'base' and nombre = 'unidad'),
    (select id from unidad_medida where tipo = 'comercial' and nombre = 'caja'),
    100,
    null,
    'ambiente_menor_25', 200
  ),
  (
    'PR-000347', 'Tirilla de glucometría', 'reactivo_diagnostico', null, null, null,
    'AccuLab', null, null, 'II', null, 'AccuLab Diagnostics',
    (select id from unidad_medida where tipo = 'base' and nombre = 'tubo'),
    (select id from unidad_medida where tipo = 'comercial' and nombre = 'caja'),
    50,
    null,
    'refrigerado_2_8', 15
  ),
  (
    'PR-000401', 'Gasa estéril 10 x 10 cm', 'insumo', null, null, null,
    'Medigasa', null, null, null, '3 años', 'Medigasa Ltda.',
    (select id from unidad_medida where tipo = 'base' and nombre = 'unidad'),
    (select id from unidad_medida where tipo = 'comercial' and nombre = 'paquete'),
    100,
    (select id from unidad_medida where tipo = 'normativa' and nombre = 'unidad'),
    'ambiente_menor_25', 120
  ),
  (
    'PR-000509', 'Lector de glucometría portátil', 'dispositivo_medico', null, null, null,
    'AccuLab', null, 'IIa', null, '8 años', 'AccuLab Diagnostics',
    (select id from unidad_medida where tipo = 'base' and nombre = 'unidad'),
    (select id from unidad_medida where tipo = 'comercial' and nombre = 'unidad'),
    1,
    null,
    'ambiente_menor_25', 2
  )
on conflict (codigo_interno) do nothing;

-- Registros sanitarios ficticios de los productos de ejemplo.
--
-- NOTA DE IMPLEMENTACION. 2026-11-02. Paso 10 (recepcion, M05). Se cargan por instruccion expresa
-- del propietario. Hasta ahora esta semilla insertaba los productos directamente en la tabla, sin
-- pasar por crear_producto, de modo que ningun producto de ejemplo tenia registro sanitario. Desde
-- el Paso 10 la funcion registrar_recepcion exige que cada lote recibido declare el registro que lo
-- ampara (obligatorio salvo para insumo), asi que sin estas filas no se podria registrar ni una
-- recepcion de demostracion.
--
-- Los numeros son INVENTADOS. El prefijo "INVIMA" y la forma del consecutivo imitan el formato real
-- para que la pantalla se vea como se vera en operacion, pero ninguno corresponde a un registro
-- expedido: son datos de prueba, igual que los proveedores Alfa, Beta, Gamma y Delta.
--
-- Dos elecciones deliberadas, para que la pantalla se pueda probar entera sin inventar datos a mano:
--   1. La tirilla de glucometria (PR-000347) lleva DOS registros, uno vencido y uno vigente. Asi se
--      puede comprobar que al elegir el vencido la pantalla advierte de forma visible y la base deja
--      constancia del hecho en la bitacora, sin bloquear el grabado. El tratamiento normativo de ese
--      caso esta pendiente de definicion por el propietario (docs/13).
--   2. La gasa (PR-000401), unico insumo del juego, NO lleva registro. La matriz declara el registro
--      opcional para insumo, y dejarla sin ninguno es lo que permite comprobar esa rama.
-- Idempotente por numero de registro.
insert into registro_sanitario (
  producto_codigo, numero, titular, fecha_expedicion, fecha_vencimiento, estado
)
select
  v.producto_codigo, v.numero, v.titular,
  v.fecha_expedicion::date, v.fecha_vencimiento::date,
  v.estado::estado_registro_sanitario
from (values
  ('PR-000088', 'INVIMA 2019M-0012345', 'Lab. Genfar S.A.',
   '2019-03-11', '2029-03-11', 'vigente'),
  ('PR-000118', 'INVIMA 2020M-0017788', 'Lab. Sandoz',
   '2020-06-02', '2030-06-02', 'vigente'),
  ('PR-000212', 'INVIMA 2019DM-0004521', 'Bioline Colombia S.A.S.',
   '2019-07-14', '2029-07-14', 'vigente'),
  ('PR-000347', 'INVIMA 2018RD-0009087', 'AccuLab Diagnostics',
   '2018-02-20', '2023-02-20', 'vencido'),
  ('PR-000347', 'INVIMA 2023RD-0021144', 'AccuLab Diagnostics',
   '2023-05-30', '2033-05-30', 'vigente'),
  ('PR-000509', 'INVIMA 2021DM-0008899', 'AccuLab Diagnostics',
   '2021-09-01', '2031-09-01', 'vigente')
) as v(producto_codigo, numero, titular, fecha_expedicion, fecha_vencimiento, estado)
where not exists (
  select 1 from registro_sanitario r where r.numero = v.numero
);

-- Proveedores ficticios de prueba. NO son proveedores reales: los nombres se eligieron
-- deliberadamente inventados -Alfa, Beta, Gamma, Delta, con adjetivos como "ficticia" o
-- "hipotetica"- para que nadie los confunda con proveedores de la institucion. Se reparten entre
-- los estados del ciclo de vida del proveedor (docs/03, numeral 11) para comprobar a simple vista
-- que el selector de ordenes ofrece SOLO los aprobados y vigentes: dos aprobados (Alfa y Beta), uno
-- en evaluacion (Gamma) y uno suspendido (Delta). Solo se cargan los datos de contacto que la orden
-- de pedido arrastra al documento impreso a traves de vw_proveedor_seleccionable (migraciones 0019 y
-- 0024). NO se escriben tipos_producto, codigo_ciiu ni observaciones: la migracion 0020 las elimino
-- de proveedor por habeas data (Ley 1581 de 2012) y ya no existen en la tabla. Idempotente por
-- numero de identificacion. Como el resto de 0005, este bloque NO se ejecuta en el despliegue real.
insert into proveedor (
  razon_social, tipo_identificacion, numero_identificacion, digito_verificacion,
  direccion, ciudad, telefono, correo, estado_vigencia
)
select
  v.razon_social, v.tipo_identificacion, v.numero_identificacion, v.digito_verificacion,
  v.direccion, v.ciudad, v.telefono, v.correo,
  v.estado_vigencia::estado_vigencia_proveedor
from (values
  ('Distribuidora Ficticia Alfa S.A.S.', 'NIT', '900100001', '7',
   'Calle Falsa 123', 'Bogotá D.C.', '601 555 0101', 'contacto@alfa-ficticia.example', 'aprobado'),
  ('Suministros de Ensayo Beta Ltda.', 'NIT', '900100002', '3',
   'Carrera Inventada 45-67', 'Medellín', '604 555 0202', 'ventas@beta-ensayo.example', 'aprobado'),
  ('Comercializadora Imaginaria Gamma S.A.', 'NIT', '900100003', '9',
   'Avenida Simulada 89', 'Cali', '602 555 0303', 'info@gamma-imaginaria.example', 'en_evaluacion'),
  ('Dotaciones Hipotéticas Delta S.A.S.', 'NIT', '900100004', '1',
   'Diagonal Ejemplo 10-20', 'Barranquilla', '605 555 0404', 'servicio@delta-hipotetica.example', 'suspendido')
) as v(razon_social, tipo_identificacion, numero_identificacion, digito_verificacion,
       direccion, ciudad, telefono, correo, estado_vigencia)
where not exists (
  select 1 from proveedor p where p.numero_identificacion = v.numero_identificacion
);

-- Identidad institucional ficticia de prueba. NO es la institucion real: los valores se eligieron
-- deliberadamente falsos -"IPS Ficticia de Pruebas", NIT 900999999, "Ciudad Demostracion"- para que
-- nadie los confunda con los datos verdaderos de la IPS. Su unico proposito es que, despues de cada
-- reconstruccion de la base de desarrollo, los documentos impresos (la orden de pedido y los que
-- vengan despues) salgan con el encabezado institucional completo sin tener que configurarlo a mano
-- en cada reinicio. En el despliegue de un cliente real este archivo NO se ejecuta: la tabla nace
-- vacia y la identidad verdadera se captura desde Configuracion -> Identidad institucional, como
-- indica docs/11. La sigla se fija en 'LV' para mantenerla en espejo con el parametro
-- sigla_institucional que carga la semilla 0003. Idempotente por la fila unica id = 1.
insert into configuracion_institucion (
  id, razon_social, tipo_identificacion, numero_identificacion,
  direccion, ciudad, telefono, correo, sigla_institucional
)
values (
  1, 'IPS Ficticia de Pruebas MEDIRIX S.A.S.', 'NIT', '900999999',
  'Calle Ejemplo 00-00', 'Ciudad Demostración', '600 000 0000',
  'contacto@ips-ficticia.example', 'LV'
)
on conflict (id) do nothing;
