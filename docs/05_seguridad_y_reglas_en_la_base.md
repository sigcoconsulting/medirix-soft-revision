# Seguridad y reglas dentro de la base de datos

Este documento es el mas importante del paquete desde el punto de vista tecnico. Si se
implementa mal, el sistema parecera correcto y sera tan manipulable como la hoja de calculo
que viene a reemplazar.

## El problema que resuelve

No existe servidor de aplicacion propio. La interfaz es un sitio estatico que se ejecuta en
el navegador del usuario y se comunica directamente con la base de datos usando una clave
publica que esta escrita en el codigo de la pagina y que cualquiera puede leer.

En consecuencia, una regla de negocio escrita en el codigo de la interfaz no protege nada.
Cualquier persona con conocimientos basicos puede abrir las herramientas del navegador,
tomar esa clave y escribir directamente en la base de datos, saltandose la validacion de
saldo no negativo, el bloqueo de lotes vencidos, la matriz de campos obligatorios y la
prohibicion de borrar movimientos.

La solucion tiene tres piezas que se construyen juntas.

## Criterio de diseno. Que tablas viven en el esquema expuesto

La interfaz de datos publica un conjunto cerrado de esquemas de la base. Toda tabla que
viva en un esquema publicado es alcanzable por HTTP con la clave publica del navegador. De
ahi dos reglas que gobiernan la construccion de todos los modulos, incluido el esquema
completo del Paso 3:

1. Ninguna tabla permanece en un esquema expuesto sin una politica de seguridad a nivel de
   fila probada. Una tabla expuesta sin politica probada se considera no construida; es el
   numeral 4 de las reglas de la base aplicado a la ubicacion de la tabla.

2. Las tablas de servicio, es decir las que la aplicacion nunca consulta, como el registro
   de migraciones o cualquier bitacora interna de infraestructura, no viven en un esquema
   expuesto. Se alojan en el esquema `interno`, que la interfaz de datos no publica y sobre
   el cual los roles anonimo y autenticado no tienen ningun permiso. Proteger con una
   politica una tabla que no deberia estar a la vista es defender algo que sobra en ese
   lugar: la decision correcta es sacarla del esquema expuesto, no cubrirla con una politica.

El conjunto de esquemas expuestos es un ajuste del proyecto, no un dato de la base, y por
eso se verifica en cada despliegue nuevo. El procedimiento de comprobacion y el valor
esperado estan en `11_despliegue_y_operacion.md`.

## Pieza 1. Politicas de seguridad a nivel de fila

Toda tabla expuesta lleva seguridad a nivel de fila activada. Sin excepcion. Una tabla sin
politica queda inaccesible por defecto, lo cual es el comportamiento deseado: se prefiere
un error de permiso a una fuga de datos.

Las politicas se definen por operacion y por rol:

| Tabla | Lectura | Insercion, actualizacion y eliminacion |
|---|---|---|
| movimiento_kardex | Segun almacenes asignados al usuario | Prohibidas para todos los roles, sin excepcion |
| documento | Segun rol y almacenes | Prohibidas directamente. Solo por funcion |
| documento_linea | Igual que su documento | Prohibidas directamente. Solo por funcion |
| solicitud_aprobacion | El solicitante ve las suyas; el aprobador ve todas | Insercion solo por funcion. Actualizacion prohibida |
| producto, proveedor, almacen, area | Todos los usuarios activos | Solo rol con permiso de editar maestros |
| usuario, permiso | El propio perfil; el superadministrador ve todos | Solo superadministrador |
| bitacora | Solo superadministrador | Insercion solo por funcion. Actualizacion y eliminacion prohibidas |
| configuracion_institucion, parametro | Todos los usuarios activos | Solo superadministrador |

La eliminacion esta prohibida en todas las tablas del sistema, no solo en las de
movimiento. Ninguna operacion del producto borra datos.

El rol del usuario se obtiene de su perfil, que se consulta dentro de la propia politica.
Nunca se toma de un valor que envie el cliente.

## Pieza 2. Funciones de base de datos

Toda operacion que afecte el inventario se ejecuta invocando una funcion escrita dentro de
la base de datos. El navegador no escribe en el inventario: le pide a la base de datos que
lo haga, y la base de datos decide si procede.

Cada funcion sigue la misma estructura:

1. Identifica al usuario que la invoca a partir de la sesion, nunca de un parametro.
2. Verifica que ese usuario tenga el permiso correspondiente.
3. Valida las reglas de negocio aplicables.
4. Obtiene el consecutivo de la secuencia correspondiente.
5. Escribe cabecera, detalle y movimientos.
6. Escribe la bitacora.
7. Devuelve el consecutivo generado o un error con codigo y mensaje.

Si cualquier paso falla, la transaccion completa se revierte y no queda nada escrito.

Funciones minimas del MVP:

| Funcion | Que hace |
|---|---|
| `registrar_recepcion` | Graba el acta, sus lineas y los movimientos de entrada |
| `registrar_salida` | Crea el acta de entrega, su detalle y los movimientos de salida |
| `registrar_traslado` | Escribe los dos movimientos por linea, salida y entrada |
| `solicitar_baja_o_ajuste` | Crea la solicitud en estado pendiente |
| `decidir_solicitud` | Aprueba o rechaza, y al aprobar genera el movimiento |
| `liberar_cuarentena` | Traslada del almacen de cuarentena al general |
| `grabar_toma_inventario` | Cierra la toma y genera los ajustes que igualan la existencia |
| `anular_documento` | Crea el documento de anulacion y los movimientos de reversion |
| `crear_producto` y `actualizar_producto` | Validan la matriz de aplicabilidad |
| `siguiente_consecutivo` | Entrega el consecutivo formateado de un tipo de documento |

Las funciones se declaran con privilegios del propietario del esquema, de modo que puedan
escribir en tablas donde el usuario que las invoca no tiene permiso directo. Esa es
precisamente la razon por la que existen.

> NOTA DE IMPLEMENTACION (no forma parte del contrato original). Para decidir si un lote ya
> tuvo "movimiento posterior" (regla R16, que bloquea la anulacion de un documento),
> `anular_documento` compara por el identificador de insercion del movimiento (columna `id`,
> secuencia estrictamente creciente que refleja el orden real de grabado), no por la marca
> de tiempo `fecha_hora`. La marca de tiempo toma el reloj de la base al abrir la
> transaccion y permanece constante durante toda ella (regla innegociable 4): movimientos
> grabados en una misma operacion comparten `fecha_hora` y no serian distinguibles por ese
> campo, mientras que el `id` nunca empata.
>
> El mismo hallazgo rige el **orden del kardex**, que no es un asunto de presentacion sino el
> registro mismo: la regla innegociable 5 exige que el kardex sea reconstruible a cualquier
> fecha y un auditor que lo consulte dos veces debe ver siempre el mismo orden. Como dos
> movimientos nacidos en una misma transaccion comparten `fecha_hora`, el kardex se ordena por
> `(fecha_hora, id)`: fecha y hora primero y, ante empate, el `id`, que conserva el orden real
> de grabado. Para respaldarlo, el indice simple sobre `fecha_hora` de la migracion 0006 se
> reemplaza por uno compuesto `(fecha_hora, id)` en la migracion 0013. Los demas usos de
> `fecha_hora` (la columna con su valor por defecto en bitacora, movimiento y exportacion) son
> de auditoria, no de decision.

> NOTA DE IMPLEMENTACION (no forma parte del contrato original). 2026-10-18. Paso 4.
> **Criterio de diseno: toda funcion nace cerrada y se abre de forma explicita.** Es el numeral
> 4 del `CLAUDE.md` aplicado a las funciones, no solo a las tablas. Durante el Paso 4 se
> comprobo que la interfaz de datos de Supabase concede ejecucion por defecto a los roles
> `public`, `anon` y `authenticated` sobre toda funcion creada en un esquema expuesto. En
> consecuencia, la ausencia de un `grant` no protege una funcion: nace abierta y es invocable
> por HTTP con la clave publica del navegador, incluso sin sesion iniciada. Una funcion interna
> expuesta de este modo es tan grave como una tabla de movimientos sin politica: por ejemplo,
> `registrar_bitacora` abierta permitiria contaminar el registro probatorio con asientos a
> nombre de nadie, y `siguiente_consecutivo` abierta permitiria quemar numeros de acta y dejar
> huecos en la numeracion.
>
> Por eso el ultimo archivo de funciones (`supabase/funciones/9999_cerrar_ejecucion_funciones.sql`,
> renombrado de `0014` en el Paso 5; ver la nota siguiente) revoca la ejecucion de **todas** las
> funciones del esquema expuesto a `public`, `anon` y
> `authenticated`, y a continuacion reabre, una por una y con la razon escrita de cada una, solo
> las que son un punto de entrada legitimo: la comprobacion de conexion, los ayudantes que las
> politicas invocan, la validacion pura de la matriz de aplicabilidad y las funciones de negocio,
> que se autoprotegen identificando al usuario de la sesion y exigiendo su permiso antes de tocar
> dato alguno. La revocacion alcanza a `public` de forma deliberada: si solo alcanzara a `anon` y
> `authenticated`, el `grant` implicito a `public` sobreviviria y ambos roles seguirian heredando
> la ejecucion. Agregar una funcion al conjunto abierto queda asi como una decision visible;
> olvidarse de abrirla deja la funcion cerrada, que es el lado seguro del error. El orden esta
> garantizado porque ese archivo es el ultimo que aplica `bd-aplicar-seguridad`, despues de todas
> las definiciones. Las funciones de lectura (`saldo_de`, `vencimiento_de_lote`,
> `lote_propuesto_fefo`, `lote_bloqueado_por_solicitud`) quedan cerradas a la API: la interfaz
> obtiene saldo, lote y vencimiento por la vista `vw_saldo`, declarada con `security_invoker`, que
> respeta el filtro por almacen del usuario. La verificacion de este criterio no se hace leyendo el
> codigo sino consultando los privilegios reales de cada funcion en el catalogo de la base.

> NOTA DE IMPLEMENTACION (no forma parte del contrato original). 2026-10-19. Paso 5, seguridad y
> acceso. Tres hechos del Paso 5 tocan este documento y, donde haya conflicto con un texto anterior,
> **manda esta pieza**, por ser la posterior y la que refleja el codigo aplicado.
>
> Primero, el cierre de funciones se renombro de `0014` a `9999`. El Paso 5 agrego la funcion
> `registrar_ingreso` como `supabase/funciones/0015_registrar_ingreso.sql`; con el cierre numerado
> `0014` esa funcion se aplicaba **despues** del cierre y nacia abierta, justo el error que el cierre
> existe para evitar. El numero `9999` garantiza por orden alfabetico que el cierre sea el ultimo
> archivo de la carpeta, sin depender de que alguien lo recuerde al agregar la funcion `NNNN` de un
> modulo futuro. El verificador `scripts/_verificar-cierre-funciones.mjs` sigue siendo la red: falla
> si cualquier funcion quedara abierta de mas.
>
> Segundo, `registrar_ingreso` se suma a la lista de puntos de entrada reabiertos para
> `authenticated`. No recibe ningun parametro: sella `usuario.ultimo_ingreso` del usuario de la
> sesion (`auth.uid()`) con la hora del servidor, tras confirmar que existe y esta activo. Es el
> unico camino por el que un usuario corriente escribe su propia hora de ingreso, porque la politica
> de actualizacion de `usuario` reserva la escritura al superadministrador; la funcion, por ser
> `SECURITY DEFINER` y tocar solo la fila de `auth.uid()`, abre esa unica rendija sin ampliar la
> politica. Su fallo nunca bloquea el ingreso: la interfaz solo deja una advertencia en consola.
>
> Tercero, la migracion `0014_auditoria_cambios_admin.sql` instala una funcion de disparador
> (`interno.auditar_cambio_admin`) y seis disparadores que escriben en `bitacora` toda insercion,
> **actualizacion y eliminacion** sobre las tablas de administracion (`usuario`, `permiso`,
> `configuracion_institucion`, `parametro`). Se incluye el `DELETE` a proposito: aunque la
> eliminacion este prohibida por politica para los roles de la API, un cambio hecho con la clave
> privilegiada del servicio en una tarea administrativa tambien debe quedar registrado. El asiento
> lo escribe el disparador dentro de la misma transaccion, no la interfaz, de modo que ninguna
> escritura administrativa queda sin rastro probatorio.

## Pieza 3. Restricciones de verificacion

Las validaciones estructurales se expresan tambien como restricciones en las tablas, de
modo que ninguna ruta de ejecucion, ni siquiera una funcion mal escrita, pueda dejar un
registro invalido:

- Si el tipo de documento es recepcion, el numero de factura no puede ser nulo.
- Si la categoria del producto es medicamento, el principio activo, la forma farmaceutica
  y la concentracion no pueden ser nulos, y la marca, la clase de riesgo y la vida util
  deben ser nulas.
- Si la categoria es dispositivo medico, la marca, la clase de riesgo y la vida util no
  pueden ser nulas, y el principio activo, la forma farmaceutica y la concentracion deben
  ser nulos.
- Si la categoria es reactivo de diagnostico, la marca y la clase de riesgo no pueden ser
  nulas, y el principio activo, la forma farmaceutica, la concentracion, la vida util y la
  serie deben ser nulos.
- Si la categoria es insumo, la marca y la vida util no pueden ser nulas, y el principio
  activo, la forma farmaceutica, la concentracion, la clase de riesgo y la serie deben ser
  nulos.
- La unidad base, la presentacion comercial y el factor de conversion no pueden ser nulos
  en ninguna categoria, porque sin unidad base no hay saldo posible.
- La unidad de medida normativa no puede ser nula para medicamento ni para insumo, y debe
  ser nula para dispositivo medico y para reactivo de diagnostico.
- La cantidad de un movimiento es siempre positiva. El sentido lo da la columna de signo.
- El motivo de una solicitud de aprobacion tiene la longitud minima parametrizada.
- Solo puede existir un proveedor interno, mediante restriccion unica parcial.

> **NOTA DE IMPLEMENTACION. 2026-10-17. Paso 2, revision del paquete de contexto.**
> Tres vinetas de esta lista las redacto Claude Code sobre un texto original que solo decia
> "las reglas equivalentes para reactivo de diagnostico e insumo". La vineta de reactivo de
> diagnostico y la de insumo las dedujo Claude Code de la matriz de `04_matriz_aplicabilidad.md`;
> son una resolucion propia, no una instruccion del propietario. Las dos vinetas sobre la
> unidad base, la presentacion comercial, el factor de conversion y la unidad de medida
> normativa desarrollan una decision que el propietario aprobo expresamente: separar la
> unidad base, obligatoria en las cuatro categorias y usada para llevar el saldo del kardex,
> de la unidad de medida normativa, que es informativa y aplica solo a medicamento e insumo.
> Se marca para no confundir ninguna de ellas con el texto original del contrato.

## Como se prueba

Cada modulo se da por terminado solo cuando existe una prueba que demuestra que un intento
de violar sus reglas, invocando la base de datos directamente y sin pasar por la interfaz,
es rechazado.

El conjunto minimo de pruebas de seguridad:

1. Un intento de insertar directamente en movimiento_kardex con el rol de la aplicacion
   es rechazado.
2. Un intento de actualizar un movimiento existente es rechazado.
3. Un intento de eliminar un movimiento es rechazado, incluso con el rol de
   superadministrador.
4. Un auxiliar que invoca la funcion de decidir una solicitud recibe un error de permiso.
5. Un usuario autenticado de una institucion no puede leer datos de almacenes que no tiene
   asignados.
6. Un intento de insertar un documento de recepcion sin factura es rechazado por la
   restriccion de verificacion.
7. Un intento de crear un medicamento sin principio activo es rechazado.
8. Un intento de crear un segundo proveedor interno es rechazado.
9. Una llamada a la funcion de salida que dejaria saldo negativo falla y no deja ningun
   movimiento escrito.
10. Dos llamadas simultaneas a la funcion de recepcion obtienen consecutivos distintos.

## Lo que nunca se hace

No se expone la clave privilegiada del servicio en el codigo de la interfaz ni se guarda en
el repositorio. Esa clave solo se usa, si acaso, en tareas administrativas ejecutadas desde
el equipo del desarrollador.

No se confia en que la interfaz filtre los datos. Si una consulta devuelve mas de lo que el
usuario debe ver, el problema esta en la politica, no en la pantalla.

No se desactiva la seguridad a nivel de fila para resolver un problema de desarrollo. Si
una consulta no funciona, se corrige la politica.

No se acepta una funcion que reciba el identificador del usuario como parametro. El usuario
se obtiene siempre de la sesion.
