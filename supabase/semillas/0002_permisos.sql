-- Semilla 0002. Matriz de permisos por defecto. Semilla minima de produccion.
-- Fuente: datos/permisos_por_defecto.csv. La edita despues el superadministrador.
-- Idempotente: si la fila ya existe se actualiza el valor permitido.
--
-- NOTA DE IMPLEMENTACION. 2026-10-19. Criterio general que rige esta matriz y toda ampliacion
-- futura (aprobado por el propietario):
--   - Los permisos de CONSULTAR siguen a los documentos en que el rol participa o que firma.
--     Un rol que ve los movimientos en el kardex debe poder ver los documentos que los
--     generaron: negarle la pantalla no le oculta ningun dato (ya lo ve en el kardex) y solo
--     deja una incoherencia que alguien "corregiria" despues sin saber por que existia.
--   - Los permisos de CREAR siguen a quien ejecuta la operacion.
--   - Estos son valores POR DEFECTO de la semilla, no reglas inmutables. Cada institucion los
--     ajusta desde la matriz editable (pantalla Usuarios y permisos). La barrera real son las
--     politicas de la base, no esta semilla.
--
-- Ausencias deliberadas (NO son olvidos; quien las encuentre debe leer la razon antes de
-- "completarlas"):
--   - auxiliar_almacen exportacion/ejecutar=false: la exportacion la reserva M11 al
--     superadministrador y al lider de almacen.
--   - solicitudes/decidir solo en responsable_tecnico (y superadmin): la aprobacion dual la
--     cierra el responsable tecnico; auxiliar y lider solo crean la solicitud (R13, M09).
--   - documentos/anular solo superadmin: la anulacion de documentos cerrados es su facultad
--     (R16, M09).
--   - recepcion/crear, salidas/crear, traslados/crear en false (o ausentes) para
--     responsable_tecnico y lider_biomedico: no registran movimientos operativos; consultan y
--     firman, no capturan (docs/00).
--   - lider_biomedico sin solicitudes/crear: no origina bajas ni ajustes del inventario general.
--
-- RESUELTO. NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (toma de inventario fisico, M10). Cierra el
-- asunto P6. Aqui habia un PENDIENTE que decia que toma_inventario tenia una sola accion, 'crear',
-- y que quien captura era tambien quien ajusta. Queda separado por la decision D5 de la orden de
-- etapa, que es del propietario:
--   toma_inventario/crear  -> capturar el conteo y agregar lineas. Auxiliar y lider de almacen.
--   toma_inventario/cerrar -> iniciar, cancelar y GRABAR la toma. Lider de almacen y superadmin.
-- La razon de fondo es la del numeral 19: al grabar la toma se generan los ajustes que modifican el
-- inventario SIN aprobacion dual, porque el conteo fisico firmado es el soporte; el numeral asigna
-- al lider la aprobacion de la toma fisica, no su ejecucion. Las funciones de la base que inician,
-- cancelan y graban exigen 'cerrar' y no 'crear' (supabase/funciones/0012 y 0023).
--
-- La fila del auxiliar va en FALSO de forma explicita y no ausente, por el mismo criterio que
-- solicitudes/decidir y cuarentena/devolver: una fila en falso deja la decision escrita y visible en
-- la matriz editable, y una ausencia se lee como un olvido que alguien "completaria" mas adelante.
-- El superadministrador no necesita fila: pasa por la fila comodin (todos, todas).
--
-- ESTAS DOS FILAS VIAJAN TAMBIEN EN LA MIGRACION 0041, y no es redundancia. Es la restriccion 4 del
-- motor: las semillas corren UNICAMENTE al construir una base desde cero, de modo que un permiso que
-- viviera solo aqui nunca llegaria a la base de un cliente que ya opera y el lider se quedaria sin
-- poder cerrar ninguna toma mientras el repositorio se ve correcto. Es el defecto que costo 61
-- pruebas en rojo el 2026-11-09. La semilla conserva su trabajo distinto: fijar el conjunto inicial
-- de un despliegue nuevo, y por eso aqui el insert si lleva 'do update' mientras la migracion lleva
-- 'do nothing' para no pisar lo que la institucion haya ajustado.

-- NOTA DE IMPLEMENTACION. 2026-10-27. Paso 9 (M04). Resolucion del pendiente P8: el auxiliar de
-- almacen pasa a tener ordenes/crear en verdadero (antes estaba en falso). Razon: por el criterio
-- "los permisos de CREAR siguen a quien ejecuta la operacion", la orden de pedido es trabajo
-- rutinario de piso que ejecuta el auxiliar (la maqueta M04 muestra a la auxiliar como responsable
-- de la orden) y no afecta el inventario; el lider de almacen conserva ademas ordenes/crear. Los
-- cuatro roles operativos mantienen ordenes/consultar.
-- NOTA DE IMPLEMENTACION. 2026-11-02. Paso 10 (recepcion, M05). Se reviso esta matriz contra la
-- ficha docs/modulos/M05_recepcion.md y NO hay nada que cambiar: las cuatro filas que el modulo
-- necesita ya estan y ya dicen lo correcto. recepcion/crear esta en verdadero para auxiliar_almacen
-- y lider_almacen, que son quienes reciben fisicamente la mercancia, y en falso para
-- responsable_tecnico y lider_biomedico, que firman el acta impresa pero no la capturan;
-- recepcion/consultar esta en verdadero para los cuatro roles operativos, por el criterio de que la
-- consulta sigue a los documentos en que el rol participa o que firma. La decision se deja escrita
-- aqui para que el siguiente que lea el archivo no vuelva a abrir la pregunta.
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (traslados y cuarentena, M08). Se agrega la accion
-- cuarentena/devolver, que no existia: la devolucion al proveedor es una de las tres salidas
-- legitimas de un almacen de cuarentena (regla R12) y hasta ahora ningun rol tenia facultad para
-- ejecutarla. Se concede al responsable tecnico -el superadministrador la tiene por la fila comodin-
-- y se niega de forma explicita a los otros tres roles, por decision D5 de la orden de etapa, que
-- nombra unicamente al responsable tecnico y al superadministrador. La razon de fondo es la misma
-- que sostiene cuarentena/liberar: decidir el destino de un producto no conforme no es captura de
-- piso, es una decision tecnica. Las filas en falso dejan esa decision escrita y visible en la
-- matriz editable, como ya hacen las de solicitudes/decidir.
--
-- ESTA FILA VIAJA TAMBIEN EN LA MIGRACION 0034, y no es redundancia. Las semillas corren UNICAMENTE
-- al construir una base desde cero: en un despliegue que ya opera no se ejecutan, de modo que un
-- permiso que viviera solo aqui nunca llegaria a la base del cliente y la devolucion quedaria sin
-- poder ejecutarse por nadie (CLAUDE.md, restricciones del motor, numeral 4; es el defecto que
-- costo 61 pruebas en rojo el 2026-11-09). La semilla conserva su trabajo distinto: fijar el
-- conjunto inicial de un despliegue nuevo.
--
-- La accion cuarentena/liberar ya existia desde la semilla original y no se toca: la tienen el
-- responsable tecnico y el lider biomedico. Desde este paso, ademas, cualquier rol con
-- solicitudes/crear puede SOLICITAR la liberacion, que es el tramite normal; el permiso de liberar
-- habilita el camino directo de quien tiene la facultad de aprobar.
insert into permiso (rol, modulo, accion, permitido) values
  ('auxiliar_almacen', 'ordenes', 'crear', true),
  ('auxiliar_almacen', 'ordenes', 'consultar', true),
  ('auxiliar_almacen', 'recepcion', 'crear', true),
  ('auxiliar_almacen', 'recepcion', 'consultar', true),
  ('auxiliar_almacen', 'salidas', 'crear', true),
  ('auxiliar_almacen', 'salidas', 'consultar', true),
  ('auxiliar_almacen', 'traslados', 'crear', true),
  ('auxiliar_almacen', 'traslados', 'consultar', true),
  ('auxiliar_almacen', 'kardex', 'consultar', true),
  ('auxiliar_almacen', 'solicitudes', 'crear', true),
  ('auxiliar_almacen', 'solicitudes', 'decidir', false),
  ('auxiliar_almacen', 'cuarentena', 'devolver', false),
  ('auxiliar_almacen', 'maestros', 'consultar', true),
  ('auxiliar_almacen', 'maestros', 'editar', false),
  ('auxiliar_almacen', 'toma_inventario', 'crear', true),
  ('auxiliar_almacen', 'toma_inventario', 'cerrar', false),
  ('auxiliar_almacen', 'documentos', 'anular', false),
  ('auxiliar_almacen', 'exportacion', 'ejecutar', false),
  ('lider_almacen', 'ordenes', 'crear', true),
  ('lider_almacen', 'ordenes', 'consultar', true),
  ('lider_almacen', 'recepcion', 'crear', true),
  ('lider_almacen', 'recepcion', 'consultar', true),
  ('lider_almacen', 'salidas', 'crear', true),
  ('lider_almacen', 'salidas', 'consultar', true),
  ('lider_almacen', 'traslados', 'crear', true),
  ('lider_almacen', 'traslados', 'consultar', true),
  ('lider_almacen', 'kardex', 'consultar', true),
  ('lider_almacen', 'solicitudes', 'crear', true),
  ('lider_almacen', 'solicitudes', 'decidir', false),
  ('lider_almacen', 'cuarentena', 'devolver', false),
  ('lider_almacen', 'maestros', 'consultar', true),
  ('lider_almacen', 'maestros', 'editar', true),
  ('lider_almacen', 'toma_inventario', 'crear', true),
  ('lider_almacen', 'toma_inventario', 'cerrar', true),
  ('lider_almacen', 'exportacion', 'ejecutar', true),
  ('lider_almacen', 'documentos', 'anular', false),
  ('responsable_tecnico', 'ordenes', 'consultar', true),
  ('responsable_tecnico', 'recepcion', 'crear', false),
  ('responsable_tecnico', 'recepcion', 'consultar', true),
  ('responsable_tecnico', 'salidas', 'consultar', true),
  ('responsable_tecnico', 'traslados', 'consultar', true),
  ('responsable_tecnico', 'kardex', 'consultar', true),
  ('responsable_tecnico', 'solicitudes', 'decidir', true),
  ('responsable_tecnico', 'cuarentena', 'liberar', true),
  ('responsable_tecnico', 'cuarentena', 'devolver', true),
  ('responsable_tecnico', 'maestros', 'consultar', true),
  ('responsable_tecnico', 'maestros', 'editar', false),
  ('lider_biomedico', 'ordenes', 'consultar', true),
  ('lider_biomedico', 'recepcion', 'crear', false),
  ('lider_biomedico', 'recepcion', 'consultar', true),
  ('lider_biomedico', 'salidas', 'consultar', true),
  ('lider_biomedico', 'traslados', 'consultar', true),
  ('lider_biomedico', 'kardex', 'consultar', true),
  ('lider_biomedico', 'solicitudes', 'decidir', false),
  ('lider_biomedico', 'cuarentena', 'liberar', true),
  ('lider_biomedico', 'cuarentena', 'devolver', false),
  ('lider_biomedico', 'maestros', 'consultar', true),
  ('superadministrador', 'todos', 'todas', true)
on conflict (rol, modulo, accion) do update set permitido = excluded.permitido;
