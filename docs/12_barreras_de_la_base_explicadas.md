# Las barreras de la base de datos explicadas en lenguaje llano

> NOTA DE IMPLEMENTACION (no forma parte del contrato original). Este documento lo redacto
> Claude Code como apoyo para el propietario. Traduce a lenguaje comprensible lo que ya esta
> escrito de forma tecnica en `05_seguridad_y_reglas_en_la_base.md`, en la matriz de permisos
> de la semilla `0002_permisos.sql` y en las reglas innegociables del `CLAUDE.md`. No introduce
> ninguna regla nueva: solo explica, politica por politica, que protege cada barrera y que
> ocurriria si no existiera. Su proposito es que el propietario pueda responder por el sistema
> ante una auditoria de habilitacion sin tener que leer codigo.

## Por que hace falta este documento

El sistema no tiene un servidor propio que se interponga entre el usuario y los datos. La
pagina web se ejecuta en el navegador de cada persona y habla directamente con la base de
datos usando una clave publica que cualquiera puede leer en el codigo de la pagina. Esto
significa que una regla escrita solo en la pantalla no protege nada: quien tenga un
conocimiento basico puede tomar esa clave y escribir en la base saltandose la pantalla.

Por eso todas las reglas que importan viven dentro de la base de datos, no en la pantalla.
La base es la unica que decide si una operacion procede. Las barreras son de tres clases:

- **Politicas de acceso por fila.** Deciden que filas puede leer o escribir cada usuario.
- **Funciones de la base.** Son el unico camino para escribir movimientos de inventario.
  El navegador no escribe el inventario: le pide a la base que lo haga, y la base valida.
- **Restricciones de verificacion.** Reglas grabadas en la propia estructura de las tablas
  que rechazan un dato invalido venga por donde venga, incluso por una funcion mal escrita.

A continuacion se explica cada barrera agrupada por lo que protege.

## El perimetro del kardex: el libro de movimientos

El kardex (`movimiento_kardex`) es el libro donde queda registrado cada entrada y cada
salida de inventario. Es el corazon del sistema y la pieza que una auditoria mira primero.

**Que protege.** Nadie, ningun rol, puede insertar, modificar ni borrar un movimiento por
escritura directa. La unica forma de que nazca un movimiento es invocando una funcion de la
base, que antes valida todas las reglas. La lectura, ademas, esta filtrada: cada usuario solo
ve los movimientos de los almacenes que tiene asignados.

**Que pasaria si no existiera.** Si se pudiera escribir directo en el kardex, el sistema
seria tan manipulable como la hoja de calculo que viene a reemplazar: cualquiera podria
inventar una entrada, inflar una existencia, borrar una salida incomoda o cuadrar el
inventario a mano sin dejar rastro. El inventario dejaria de ser auditable. Si la lectura no
estuviera filtrada, un auxiliar de un almacen podria ver el movimiento de almacenes que no le
competen.

## Los documentos: actas, salidas, traslados

Las tablas `documento` y `documento_linea` guardan las actas de recepcion, las salidas, los
traslados, las tomas de inventario y las anulaciones, con su detalle por lote.

**Que protege.** Igual que el kardex, no admiten escritura directa: se crean solo a traves de
las funciones, que les asignan consecutivo, graban cabecera y detalle y escriben los
movimientos correspondientes, todo en una sola operacion que o se completa entera o no deja
nada. Un documento cerrado no se puede modificar ni borrar desde la aplicacion.

**Que pasaria si no existiera.** Se podrian fabricar actas sin su movimiento, o movimientos
sin su acta, y la historia dejaria de cuadrar. Un documento cerrado editable permitiria
cambiar despues lo que ya se firmo, que es justo lo que una habilitacion no admite: lo
registrado se corrige por anulacion o por ajuste, nunca se reescribe.

## Las solicitudes y la aprobacion dual

La tabla `solicitud_aprobacion` sostiene el tramite de dos pasos de las bajas y los ajustes:
una persona solicita y otra distinta decide.

**Que protege.** La solicitud se crea solo por funcion. El solicitante ve las suyas; el
aprobador ve todas. Solo el responsable tecnico y el superadministrador pueden decidir; un
auxiliar que intente aprobar recibe un error de permiso. Mientras la solicitud esta
pendiente, el lote queda bloqueado para despacho.

**Que pasaria si no existiera.** La baja y el ajuste son las unicas operaciones que cambian
el saldo sin un hecho fisico documentado por un tercero. Sin la separacion entre quien pide y
quien aprueba, una sola persona podria dar de baja mercancia a voluntad: seria la funcion de
cuadrar el inventario a mano, la que hace inauditable una hoja de calculo. Sin el bloqueo del
lote, un producto propuesto para baja por deterioro podria entregarse a un area en el
intervalo.

## La bitacora: el registro de quien hizo que

La tabla `bitacora` guarda, por cada operacion, quien la hizo y cuando, con la hora del
servidor.

**Que protege.** Solo el superadministrador la lee. Se escribe unicamente por funcion, y el
usuario que queda registrado lo toma la base de la sesion, nunca de un dato que envie el
cliente. No se puede modificar ni borrar.

**Que pasaria si no existiera.** Sin bitacora no habria forma de reconstruir quien hizo cada
movimiento. Si el usuario se tomara de un dato enviado por la pantalla en vez de la sesion,
cualquiera podria firmar una operacion con el nombre de otro. Si la bitacora fuera editable,
el registro de responsabilidad dejaria de valer como evidencia.

> NOTA DE IMPLEMENTACION (no forma parte del contrato original). 2026-10-19. Paso 5. A las tablas
> de administracion (`usuario`, `permiso`, `configuracion_institucion`, `parametro`) se les anadio,
> en la migracion `0014_auditoria_cambios_admin.sql`, un disparador que escribe en la bitacora toda
> insercion, actualizacion y **eliminacion**. Estas tablas no se tocan por funcion de negocio, a
> diferencia del inventario, de modo que sin disparador un cambio de permisos o de parametros no
> dejaria rastro. El `DELETE` se incluye por completitud, aunque ninguna politica concede
> eliminacion a los roles de la pantalla: desde el navegador no se borra ninguna fila.
>
> Hay un limite honesto que conviene conocer de cara a una auditoria, y que esta documentado en la
> propia migracion: el disparador **exige un autor** y lo toma de la sesion (`auth.uid()`). Un
> cambio hecho con la clave privilegiada del servicio **fuera de una sesion** -semillas, migraciones
> o una tarea administrativa directa- **no deja asiento**: el disparador, al no encontrar autor, no
> escribe nada. No se registra como evento anonimo; simplemente no se registra. El rastro cubre lo
> que hace una persona con la sesion iniciada, que es el caso a vigilar; una intervencion con la
> llave maestra queda, por definicion, fuera de su alcance. Por eso toda operacion ordinaria del
> sistema, que siempre ocurre con sesion, si queda auditada con nombre.

## Los maestros: productos, proveedores, almacenes, areas

Las tablas `producto`, `proveedor`, `almacen` y `area` son los catalogos del sistema.

**Que protege.** Todos los usuarios activos pueden consultarlos, porque se necesitan para
operar. Solo quien tiene el permiso de editar maestros puede crearlos o modificarlos. Al
crear o actualizar un producto, la funcion valida la matriz de aplicabilidad: cada categoria
exige sus campos y prohibe los que no le corresponden.

**Que pasaria si no existiera.** Si cualquiera pudiera editar los maestros, se podrian
alterar catalogos de los que dependen todas las operaciones. Sin la validacion de la matriz,
entrarian al inventario productos a medio describir, por ejemplo un medicamento sin principio
activo o un insumo con datos que no le aplican, lo que rompe la trazabilidad que exige la
norma.

## Los usuarios y los permisos

Las tablas `usuario` y `permiso` definen quien entra y que puede hacer.

**Que protege.** Cada usuario ve su propio perfil; el superadministrador ve a todos. Solo el
superadministrador puede crear usuarios o cambiar permisos. El rol de una persona lo lee la
base de su perfil, dentro de la propia politica, nunca de un dato que mande la pantalla.

**Que pasaria si no existiera.** Si un usuario pudiera editar su propio permiso, se otorgaria
a si mismo la capacidad de aprobar, anular o editar maestros, y toda la separacion de
funciones se vendria abajo. Si el rol se tomara de la pantalla, bastaria con editar la
peticion para actuar como superadministrador.

## La configuracion y los parametros

Las tablas `configuracion_institucion` y `parametro` guardan los datos de la institucion y
los valores ajustables, como el plazo de anulacion o la longitud minima de un motivo.

**Que protege.** Todos los usuarios activos los consultan; solo el superadministrador los
modifica.

**Que pasaria si no existiera.** Si cualquiera pudiera cambiar un parametro, podria, por
ejemplo, ampliar el plazo de anulacion para deshacer operaciones antiguas, o reducir la
exigencia de un motivo escrito. Los limites del sistema dejarian de ser estables.

## Las restricciones de verificacion: la barrera que no depende de nadie

Ademas de las politicas y las funciones, varias reglas estan grabadas en la estructura misma
de las tablas. Rechazan un dato invalido aunque la operacion venga por una funcion mal
escrita o por un camino imprevisto.

**Que protegen, con ejemplos.** Una recepcion sin numero de factura es rechazada. Un
medicamento sin principio activo es rechazado. Un segundo proveedor interno es rechazado. Una
cantidad de movimiento que no sea positiva es rechazada.

**Que pasaria si no existieran.** Las funciones ya validan estas reglas, pero una funcion es
codigo que alguien escribe y puede equivocarse. La restriccion en la tabla es la ultima red:
garantiza que, pase lo que pase en las capas de arriba, la base nunca guarde un registro que
viole la regla.

## Las funciones nacen cerradas: nadie entra por una puerta que no se abrio

Hay una barrera que no protege una tabla sino las propias funciones de la base. Conviene
explicarla porque es justo lo que una auditoria pregunta: si el navegador le pide a la base
que haga las cosas, quien puede pedirselas.

**Que protege.** Las funciones de la base son de dos clases. Unas son la puerta de entrada
legitima: registrar una recepcion, una salida, un traslado, solicitar o decidir una baja.
Otras son piezas internas que solo deberian usar esas puertas por dentro, nunca una persona
desde fuera: la que escribe la bitacora, la que entrega el siguiente numero de acta, las que
calculan saldos. La base esta configurada de modo que toda funcion nace cerrada: de entrada
nadie puede invocarla. Despues se abre, una por una y dejando constancia del motivo, solo el
grupo de puertas legitimas. Las piezas internas se quedan cerradas. Una funcion de negocio,
aunque este abierta, primero identifica al usuario y comprueba su permiso antes de hacer nada.

**Que pasaria si no existiera.** La herramienta sobre la que se construye el sistema tiene una
costumbre peligrosa: cualquier funcion recien creada queda abierta a todo el mundo salvo que
se la cierre a proposito. Si no se corrigiera, cualquiera con la clave publica de la pagina
podria llamar directamente a esas piezas internas, incluso sin haber iniciado sesion. Podria
pedirle a la base que escribiera en la bitacora un asiento a nombre de nadie, y entonces el
registro de quien hizo que dejaria de valer como evidencia, que es el dano mas grave posible.
O podria pedir numeros de acta una y otra vez sin crear ningun documento, dejando huecos en la
numeracion consecutiva. Cerrar todo por defecto y abrir solo lo necesario es la misma idea del
inventario: la regla vive en la base, y una puerta que no se abrio explicitamente permanece
cerrada.

## El sello de seguridad: la garantia de que las barreras estan completas

Todas las barreras anteriores se aplican a la base con un procedimiento, y luego se comprueban con
un banco de pruebas. Queda una pregunta honesta que una auditoria hace con razon: cuando alguien dice
que las pruebas pasaron, como sabemos que pasaron contra la base bien protegida, y no contra una a
medio proteger. El sello de seguridad responde esa pregunta.

**Que garantiza.** Que las pruebas nunca se corren contra una seguridad incompleta o desactualizada.
El procedimiento que aplica las barreras calcula una especie de huella digital del conjunto completo
de reglas de seguridad -una cifra unica que cambia si cambia cualquier regla, aunque sea una coma- y
solo la graba en la base cuando ha terminado de aplicar TODO sin un solo error. El banco de pruebas,
antes de correr la primera prueba, vuelve a calcular esa huella a partir del codigo y exige que
coincida con la grabada. Si no coincide, o si no hay huella, el banco se niega a correr.

**Por que existe.** Porque un resultado en verde solo vale si sabemos contra que se obtuvo. En una
ocasion, la aplicacion de las barreras se detuvo a mitad de camino por un tropiezo tecnico, pero el
banco de pruebas corrio igual y dio todo en verde: un verde que no significaba nada, porque la base
estaba a medio proteger. Ese es el peligro que el sello elimina. El sello hace que "seguridad a
medias" nunca pueda confundirse con "seguridad aplicada": la huella se borra al empezar y solo
vuelve a existir si el procedimiento llega hasta el final sin error.

**Que pasa si la seguridad no se aplico completa.** La base se queda sin huella, y el banco de
pruebas se detiene antes de la primera prueba con un aviso claro: no prueba nada y pide volver a
aplicar la seguridad hasta que termine sin error. Lo mismo ocurre si alguien cambia una regla de
seguridad en el codigo pero olvida reaplicarla: la huella del codigo deja de coincidir con la
grabada, y el banco vuelve a negarse. Dicho de otro modo, es imposible presentar como evidencia unas
pruebas corridas sobre una base cuya proteccion no corresponde, exactamente, al codigo revisado.

## El hilo comun

Todas estas barreras responden a un mismo principio: la regla vive en la base de datos, no en
la pantalla. La pantalla repite las validaciones para avisarle al operario de inmediato, por
comodidad, pero esa repeticion nunca es la barrera real. La barrera real es la base, y por eso
cada una de estas reglas tiene una prueba que demuestra que un intento de violarla hablando
directamente con la base, sin pasar por la pantalla, es rechazado. Esas pruebas son la
evidencia que respalda este documento y estan en `scripts/bd-probar-sql.mjs`, descritas en
`10_plan_de_pruebas.md`.
