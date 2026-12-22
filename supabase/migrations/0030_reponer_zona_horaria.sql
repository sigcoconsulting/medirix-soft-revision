-- Migracion 0030. Repone el parametro zona_horaria en las bases donde la migracion 0029 ya quedo
-- registrada sin el. Cierra el defecto encontrado el 2026-11-09.
--
-- NOTA DE IMPLEMENTACION. 2026-11-09. POR QUE ESTE ARCHIVO EXISTE, Y POR QUE NO BASTABA CORREGIR
-- LA 0029. El ejecutor de migraciones (scripts/bd-migrar.mjs) lleva el registro de lo aplicado en
-- interno._migraciones_aplicadas IDENTIFICANDO CADA MIGRACION POR SU NOMBRE DE ARCHIVO, y no vuelve
-- a ejecutar una que ya figure alli. No guarda suma de verificacion del contenido. De ahi se sigue
-- algo que conviene tener muy presente: CORREGIR EL TEXTO DE UNA MIGRACION YA APLICADA NO REPARA
-- NINGUNA BASE QUE LA HAYA APLICADO. La correccion solo alcanza a las bases que todavia no existen.
-- Sobre una base existente, bd:migrar responde "sin migraciones pendientes" y el defecto sigue ahi,
-- con el agravante de que el repositorio ya se ve correcto y nadie lo busca.
--
-- Por eso la correccion del defecto del parametro zona_horaria son DOS archivos, no uno, y cada uno
-- responde a una pregunta distinta:
--   - la 0029 lleva ahora su propio insert, porque la regla es que una migracion traiga consigo el
--     dato sin el cual el sistema no funciona (CLAUDE.md, restricciones del motor). Eso cubre todo
--     despliegue NUEVO, que la aplicara ya corregida.
--   - esta 0030 cubre todo despliegue EXISTENTE que aplico la 0029 incompleta, que es el caso de la
--     base de desarrollo del propietario y el que habria sido el caso de un cliente en operacion.
--
-- Es idempotente y no pisa nada: `do nothing` deja intacta la zona que la institucion haya
-- declarado. Sobre una base recien construida no hace nada, porque la 0029 ya insertó la fila; su
-- unico efecto real es sobre las bases que quedaron sin ella. Un archivo que no hace nada en el
-- camino nuevo y repara el viejo es exactamente lo que debe ser una migracion de reparacion.
--
-- El trigger interno.validar_zona_horaria, creado en la 0029, esta vigente cuando esta migracion
-- corre, de modo que este valor pasa por la misma barrera que cualquier otra escritura.

insert into parametro (clave, valor, tipo, descripcion)
values (
  'zona_horaria',
  'America/Bogota',
  'texto',
  'Zona horaria de la institución; define qué día es hoy para las reglas de vencimiento, plazos y fechas de documento'
)
on conflict (clave) do nothing;
