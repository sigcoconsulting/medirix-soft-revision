# Convenciones de codigo

## Idioma
Nombres de tablas, columnas, funciones, variables, componentes y comentarios en espanol,
sin tildes en identificadores. Los mensajes al usuario si llevan tildes y puntuacion
correcta.

Tablas, columnas y funciones de base de datos en minusculas con guion bajo:
`movimiento_kardex`, `fecha_vencimiento`, `registrar_recepcion`.
Funciones y variables de TypeScript en camelCase: `calcularSemaforo`, `loteDespachable`.
Componentes React y tipos en PascalCase: `TablaKardex`, `LineaRecepcion`.
Constantes en mayusculas con guion bajo: `MATRIZ_APLICABILIDAD`.

La convencion de espanol aplica al vocabulario del dominio, es decir a tablas, columnas,
funciones, variables, componentes y comentarios. No aplica a las carpetas de infraestructura
cuyo nombre impone una herramienta externa. Por eso la carpeta de migraciones se llama
`supabase/migrations`, en ingles, porque es el nombre que exige la interfaz de linea de
comandos de Supabase para reconocerla y aplicarla. Esta excepcion es deliberada y no debe
revertirse a `migraciones` por coherencia aparente: renombrarla rompe la integracion con la
herramienta. El resto de carpetas bajo `supabase/`, que son organizacion propia del proyecto
y no las gestiona esa herramienta, conservan su nombre en espanol.

## Estructura
Una carpeta por modulo en `src/paginas/`. El nombre coincide con el del modulo en la
documentacion: `recepcion`, `kardex`, `salidas`, `aprobaciones`.

Una funcion de base de datos por operacion, en un archivo propio dentro de
`supabase/funciones/`, con el mismo nombre del archivo y de la funcion.

Las migraciones se numeran y nunca se editan una vez aplicadas. Una correccion es una
migracion nueva.

## Donde vive cada cosa
`supabase/funciones` contiene las reglas que protegen el inventario. Es la autoridad.

`src/dominio` contiene funciones puras que la interfaz usa para clasificar y mostrar, por
ejemplo el calculo del semaforo o la conversion de unidades. No contiene reglas que
protejan el inventario. Si una regla aparece en los dos lugares, la de la base manda y la
de la interfaz es solo presentacion.

`src/api` contiene el cliente tipado que invoca las funciones de base de datos. Ninguna
pagina escribe directamente contra una tabla.

## Errores
Las funciones de base de datos devuelven errores con codigo estable y mensaje en espanol,
breve y accionable, dirigido al operario de almacen.

El codigo se usa en las pruebas. El mensaje es el texto que ve el usuario y la interfaz lo
muestra tal cual, sin reescribirlo.

Ejemplo correcto: "El saldo disponible del lote TG-9902 en el almacen 01 es de 400
unidades. No es posible despachar 450."

Ejemplo incorrecto: "Error de validacion."

## Fechas y horas
Toda marca temporal proviene del reloj de la base de datos. Las funciones nunca aceptan una
marca temporal enviada por el cliente. Las funciones puras de `src/dominio` reciben la
fecha como parametro explicito, nunca llaman a `new Date()` internamente, para que las
pruebas sean deterministas.

Se distingue siempre `fecha_documento`, que es la fecha del hecho y puede ser pasada, de
`fecha_registro`, que la fija el servidor.

## Cantidades
Toda cantidad se almacena y se calcula en la unidad de medida base del producto. La
conversion a presentacion comercial ocurre solo en la capa de presentacion, usando el
factor de conversion del producto.

Las cantidades usan `numeric` en PostgreSQL. No se usan numeros de punto flotante para
cantidades.

## Parametrizacion
El codigo no contiene listas cableadas de unidades de medida, areas, almacenes,
proveedores, umbrales de semaforo ni plazos. Todo eso se lee de la tabla `parametro` o del
maestro correspondiente.

Si durante la implementacion aparece la tentacion de escribir un valor fijo, es senal de
que falta un parametro. Documentalo y agregalo.

## Pruebas
Cada regla innegociable de `03_reglas_de_negocio.md` tiene al menos una prueba que
demuestra que la regla se cumple y una que demuestra que se rechaza la violacion, invocando
la base de datos directamente.

El nombre de la prueba describe la regla en espanol: `rechaza despachar un lote vencido`.

## Herramienta de asistencia frente a la base de datos

> **NOTA DE IMPLEMENTACION. 2026-10-17. Paso 2, revision del paquete de contexto.**
> Esta seccion la redacto Claude Code; no estaba en el paquete original. Recoge una
> decision que el propietario tomo expresamente sobre como puede usar Claude Code el
> servidor de Supabase conectado a traves del Protocolo de Contexto de Modelo.

Existe un unico registro canonico de las migraciones: los archivos versionados de
`supabase/migrations` y la tabla `_migraciones_aplicadas` que lleva la cuenta de cuales se
han aplicado. Las migraciones se aplican siempre con el comando `npm run bd:migrar`, que
las ejecuta en orden y actualiza ese registro.

El servidor de Supabase conectado a Claude Code no aplica migraciones ni escribe datos
bajo ninguna circunstancia. Aplicar una migracion por fuera de `bd:migrar` crearia un
segundo origen de verdad que no quedaria anotado en `_migraciones_aplicadas`, y a partir de
ahi el estado real de la base y el registro del repositorio divergirian sin que nadie lo
note.

El servidor se usa solo para lectura y verificacion: comprobar que una politica de
seguridad a nivel de fila rechaza lo que debe rechazar, que una restriccion de verificacion
funciona, que tablas, funciones y columnas existen con la forma esperada, y leer el
resultado de una consulta de diagnostico. Estas operaciones no tocan el registro de
migraciones. Para reforzar la restriccion en la propia herramienta, el servidor se
configura apuntado a un solo proyecto con `project_ref` y en modo de solo lectura con
`read_only`, de modo que ni siquiera por error pueda escribir.

Esa restriccion la impone la configuracion del servidor, no el token. El token de acceso
personal de Supabase tiene alcance de toda la cuenta: si se filtra, sirve para todo, sin
importar que el servidor este configurado en solo lectura y apuntado a un solo proyecto.
Por lo tanto el token se trata con el mismo cuidado que la contrasena de la base de datos:
no se escribe en el repositorio, no se pega en un chat ni en un archivo versionado, y se
revoca de inmediato ante cualquier sospecha de exposicion.

> **NOTA DE IMPLEMENTACION. 2026-10-17. Paso 2, verificacion final del canal de asistencia.**
> Esta nota la redacto Claude Code para dejar constancia del resultado de la verificacion;
> no formaba parte del paquete de contexto original.

Se comprobo que el conector administrado de Supabase que tenia permiso de escritura fue
eliminado: sus herramientas ya no estan cargadas y un intento de invocarlas devuelve el
error "No such tool available". En su lugar quedo configurado el servidor local
`supabase-solo-lectura`, confinado al proyecto `SU-REF-DE-PROYECTO` y en modo de solo
lectura. Ese canal lee la estructura de la base con normalidad, pero rechaza toda escritura
con el error de PostgreSQL `25006: cannot execute INSERT in a read-only transaction`.

En consecuencia, no queda ningun canal con permiso de escritura hacia la base por fuera de
los scripts del repositorio. La unica via de escritura autorizada sigue siendo la de esos
scripts, ejecutados con `npm run bd:migrar`, que piden la contrasena de la base por teclado
y actualizan el registro de `_migraciones_aplicadas`.

## Lo que no se hace
No se instalan dependencias que requieran conexion a un servicio externo en tiempo de
ejecucion, mas alla de la propia base de datos.
No se cargan fuentes, iconos, hojas de estilo ni scripts desde ningun CDN.
No se envian datos a ningun servicio externo, ni siquiera telemetria de errores.
No se almacena la clave privilegiada del servicio en el repositorio ni en el codigo de la
interfaz.
No se desactiva la seguridad a nivel de fila para resolver un problema de desarrollo.
No se usa ninguna biblioteca de interfaz que imponga su propio sistema visual sin
reescribirla con los tokens de la marca.
