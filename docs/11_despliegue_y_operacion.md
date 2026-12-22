# Despliegue y operacion

## Entorno de desarrollo

Requisitos en el equipo del desarrollador: Node.js 20 LTS, Git, un editor de codigo y la
herramienta de linea de comandos del proveedor de base de datos.

La base de datos de desarrollo puede ser un proyecto gratuito del proveedor o una instancia
local levantada con esa herramienta. Las migraciones se aplican desde la carpeta
`supabase/migrations`. Las semillas cargan unidades de medida, matriz de permisos,
parametros, el proveedor interno y un conjunto de datos ficticios de prueba.

Scripts de npm obligatorios:

| Script | Que hace |
|---|---|
| `npm run dev` | Levanta la interfaz en modo desarrollo |
| `npm run bd:migrar` | Aplica migraciones pendientes |
| `npm run bd:semilla` | Carga datos iniciales y de prueba |
| `npm run bd:reiniciar` | Borra, recrea, migra y siembra. Con `--minimo`, solo la siembra indispensable (orden 18B) |
| `npm run bd:aplicar-seguridad` | Aplica politicas y funciones, y verifica el cierre de funciones |
| `npm run bd:probar-sql` | Ejecuta el banco de pruebas SQL de seguridad y reglas |
| `npm run bd:usuarios-dev` | Solo desarrollo: aprovisiona los cinco perfiles de prueba y designa los firmantes |
| `npm run bd:volumen` | Solo desarrollo: historico sintetico de 2.000 referencias y 60.000 movimientos (orden 18B) |
| `npm run bd:medir-rendimiento` | Solo lectura: mide el tablero, el kardex, los saldos y la exportacion con la identidad del lider |
| `npm run probar` | Ejecuta las pruebas de interfaz y las pruebas SQL |
| `npm run verificar` | Tipos, formato y pruebas en una sola orden |
| `npm run construir` | Compila para produccion |

## Usuarios de prueba (desarrollo)

> NOTA DE IMPLEMENTACION. Seccion agregada por Claude en la orden 18B (asunto P51).

`npm run bd:usuarios-dev -- --confirmar` aprovisiona un perfil por rol. Las cuentas de acceso se crean
antes, a mano, en el panel de Supabase (Authentication, Users, Add user, con Auto Confirm), con la
contrasena que el propietario elija: el guion no toca contrasenas ni la clave de servicio.

| Correo | Rol | Almacenes |
|---|---|---|
| super@medirix.dev | superadministrador | todos los activos, sin asignacion |
| lider@medirix.dev | lider_almacen | 01 y 02 |
| aux@medirix.dev | auxiliar_almacen | 01 |
| tecnico@medirix.dev | responsable_tecnico | 01, 02 y 03; firmante del acta como responsable tecnico |
| biomedico@medirix.dev | lider_biomedico | 01; firmante del acta como lider biomedico |

La designacion de firmantes se escribe solo si existe la configuracion institucional, que trae la
siembra completa. Sobre una siembra minima no hay almacenes ni configuracion: el guion asigna los
almacenes que existan y avisa del resto.

Todo perfil nuevo nace con la marca de cambio obligatorio de contrasena (migracion 0048). El guion la
retira en los perfiles de desarrollo para que cada reinicio no obligue a cambiarlas; con
`--exigir-cambio-contrasena` la deja puesta, para recorrer el primer ingreso. Usa
`interno.fijar_cambio_contrasena`, de modo que se corre DESPUES de `bd:aplicar-seguridad`.

## Siembra minima y siembra completa (orden 18B)

Las semillas de la raiz de `supabase/semillas` (unidades de medida, permisos, parametros y proveedor
interno) son lo indispensable para operar. Las de `supabase/semillas/prueba` son datos ficticios de
desarrollo. `bd:reiniciar -- --confirmar --minimo` siembra solo las primeras, que es la siembra de la
aceptacion y de la produccion; sin `--minimo` siembra las dos, como siempre. La marca
`interno.siembra_completa` registra el alcance, y `bd:probar-sql` se niega sobre una base minima.

## Prueba de volumen (orden 18B)

`bd:volumen -- --confirmar` llena la base de DESARROLLO con un historico sintetico, invocando las
funciones de negocio con la identidad del lider, y despues redistribuye las marcas temporales en diez
anos. Solo se quita con `bd:reiniciar`. `bd:medir-rendimiento` es de solo lectura: cada medicion se
revierte. Criterio: cada consulta bajo un segundo y la exportacion total bajo quince, con su tamano.

## Variables de entorno

| Variable | Proposito |
|---|---|
| `VITE_URL_BASE_DATOS` | Direccion del proyecto de base de datos |
| `VITE_CLAVE_PUBLICA` | Clave publica del proyecto. Es visible en el navegador por diseno |

Ninguna otra variable se expone a la interfaz. La clave privilegiada del servicio no se
guarda en el repositorio ni se usa desde el navegador.

> NOTA DE IMPLEMENTACION. 2026-11-27. Orden 18A. `VITE_CLAVE_PUBLICA` lleva la clave que el panel
> de Supabase llama **Publishable key** (empieza por `sb_publishable_`), o en proyectos antiguos la
> clave `anon`. Nunca la **Secret key** (`sb_secret_`) ni la `service_role`. `VITE_URL_BASE_DATOS`
> tiene ademas un segundo uso desde la orden 18A: al construir el sitio, `vite.config.ts` la lee para
> escribir `dist/_headers`, de modo que la politica de seguridad de contenido autoriza exactamente la
> base a la que apunta ese despliegue. Si falta o no es una direccion `https://<proyecto>.supabase.co`
> sin ruta, la construccion se detiene nombrando la variable.

## Despliegue de un cliente nuevo

Cada institucion recibe un despliegue independiente. El procedimiento es:

1. Crear un proyecto de base de datos nuevo para esa institucion, en plan de pago.
2. Aplicar las migraciones y las semillas minimas, sin los datos de prueba (las de la raiz de
   `supabase/semillas`; nunca las de `supabase/semillas/prueba`).
3. Crear el sitio en la plataforma de publicacion, conectado al mismo repositorio, con las
   variables de entorno que apuntan al proyecto de base de datos de ese cliente.
4. Asignar el subdominio correspondiente.
5. Crear el superadministrador inicial y entregar sus credenciales por canal seguro, con
   cambio obligatorio en el primer ingreso.
6. Verificar que el respaldo automatico de la base de datos este activo.
7. Verificar el conjunto de esquemas expuestos de la interfaz de datos, como se describe en
   la seccion siguiente.

El codigo es el mismo para todos los clientes. Lo unico que cambia son las variables de
entorno y el contenido de la base.

## Publicacion en Cloudflare Pages: sitio de pruebas `medirix-pruebas` (orden 18A)

> NOTA DE IMPLEMENTACION. 2026-11-27. Orden 18A. Esta seccion la escribio Claude para el propietario
> y describe la configuracion que el repositorio ya trae; los nombres de botones del panel de
> Cloudflare pueden variar ligeramente con el tiempo.

El sitio de pruebas es la aplicacion publicada en internet, con su propia direccion, pero conectada
al proyecto de DESARROLLO de la base de datos (`SU-REF-DE-PROYECTO`). Sirve para el recorrido de
aceptacion de la orden 19 sin instalar nada en los equipos de la institucion. No contiene ni debe
contener datos reales: todo lo que se registre en el va a la base de desarrollo. La base de
produccion de la primera institucion se crea en la orden 20 y tendra su propio sitio.

### Lo que el repositorio ya trae, para que Cloudflare no requiera ajustes manuales

El repositorio declara todo lo que Cloudflare necesita para construir el sitio por si solo. El
comando de construccion es `npm run build`, que comprueba los tipos y empaqueta la aplicacion en la
carpeta `dist`. La version de Node queda fijada en el archivo `.node-version` de la raiz (24.21.0, la
misma con la que corren las pruebas), que Cloudflare lee automaticamente. Las rutas internas de la
aplicacion (por ejemplo `/kardex` o `/configuracion`) funcionan al recargar la pagina porque la
carpeta publicada no contiene un archivo `404.html`: en ese caso Cloudflare Pages trata el sitio como
aplicacion de una sola pagina y responde a cualquier ruta desconocida con la aplicacion, en lugar de
un error 404. Por eso no se debe agregar nunca un `404.html` a `public/`. Por ultimo, la construccion
escribe el archivo `dist/_headers` con los encabezados de seguridad, generado a partir de la
direccion de la base (ver la seccion siguiente).

### Paso a paso para conectar el repositorio

1. **Subir el repositorio a GitHub como repositorio privado.** Hoy el repositorio solo existe en el
   equipo del propietario, con una sola rama llamada `main`. Se crea un repositorio PRIVADO vacio
   en GitHub y se sube la rama; los comandos exactos los entrega el arquitecto. Cloudflare publica la
   rama que se declare como rama de produccion en el paso 4, de modo que esa rama debe ser la que
   efectivamente se suba.
2. **Crear el proyecto en Cloudflare.** En el panel de Cloudflare (dash.cloudflare.com), menu
   **Workers y Pages** (Workers & Pages), boton **Crear** (Create). Se elige la pestana **Pages** y la
   opcion **Importar un repositorio de Git existente** (Connect to Git / Import an existing Git
   repository). Cloudflare pide autorizar su aplicacion en GitHub: se autoriza SOLO para el
   repositorio de MEDIRIX Soft, no para toda la cuenta.
3. **Elegir el repositorio** de MEDIRIX Soft en la lista y continuar.
4. **Valores de construccion.** Se escriben exactamente estos:
   - Nombre del proyecto: `medirix-pruebas`. Define la direccion del sitio:
     `https://medirix-pruebas.pages.dev` (si el nombre estuviera tomado, Cloudflare agrega un sufijo).
   - Rama de produccion: la rama subida en el paso 1 (`main`).
   - Plantilla de marco de trabajo (Framework preset): **Ninguno** (None).
   - Comando de construccion (Build command): `npm run build`
   - Carpeta de salida (Build output directory): `dist`
   - Directorio raiz (Root directory): se deja vacio.
5. **Variables de entorno.** En la misma pantalla, seccion **Variables de entorno** (Environment
   variables), se agregan dos, como texto (no hace falta marcarlas como secreto, porque ambas son
   publicas por diseno y quedan dentro del sitio):
   - `VITE_URL_BASE_DATOS` = `https://SU-REF-DE-PROYECTO.supabase.co`
   - `VITE_CLAVE_PUBLICA` = la **Publishable key** del proyecto de desarrollo, que se copia del
     panel de Supabase en **Project Settings > API Keys**.
   NUNCA se declara aqui la Secret key ni la `service_role`: con ella cualquiera que abriera el sitio
   podria saltarse todas las reglas de la base. Ningun codigo del sitio la lee.
6. **Guardar e implementar** (Save and Deploy). La primera construccion tarda pocos minutos. Si
   termina en rojo, se copia el registro de construccion y se trae tal cual; un mensaje que nombre
   `VITE_URL_BASE_DATOS` significa que la variable falta o esta mal escrita.

### Despliegue automatico

Desde ese momento, cada vez que se sube un commit a la rama de produccion, Cloudflare construye y
publica la version nueva sin intervencion. Los commits de otras ramas producen sitios de vista previa
con otra direccion, que no reemplazan el sitio de pruebas. Las variables de entorno se leen AL
CONSTRUIR: si se cambia una variable en el panel, el sitio no cambia hasta la siguiente construccion,
que se fuerza desde **Implementaciones** (Deployments) con **Reintentar implementacion** (Retry
deployment) sobre la ultima.

### Encabezados de seguridad del sitio

Cada respuesta del sitio lleva estos encabezados, que el repositorio genera al construir:
`Strict-Transport-Security` (el navegador solo acepta HTTPS durante un ano), una politica de
seguridad de contenido, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
`Permissions-Policy` que niega camara, microfono, ubicacion, pagos y demas permisos que la aplicacion
no usa, `X-Frame-Options: DENY` y `Cross-Origin-Opener-Policy: same-origin`.

La politica de seguridad de contenido le dice al navegador de donde puede cargar cada cosa: scripts,
fuentes y estilos solo del propio sitio; imagenes del propio sitio y en formato `data:` (asi se pinta
el logotipo institucional, que vive en la base); conexiones solo al propio sitio y a la base de ese
despliegue, por `https` y `wss`; y nadie puede incrustar la aplicacion dentro de otra pagina. La unica
concesion es `'unsafe-inline'` para los estilos, que la necesitan la numeracion de pagina de los
cuatro documentos impresos y el bloqueo de desplazamiento de las ventanas emergentes; los scripts
siguen cerrados. El detalle de cada directiva esta en `src/publicacion/encabezadosSeguridad.ts`.

Como la direccion de la base sale de `VITE_URL_BASE_DATOS`, el mismo repositorio sirve a cualquier
institucion: el sitio de cada una autoriza solo su propia base. Para comprobarlo despues de publicar,
basta abrir el sitio, pulsar F12, pestana **Red** (Network), recargar, elegir la primera peticion y
leer sus encabezados de respuesta.

## Configuracion del servicio de autenticacion en el panel de Supabase (orden 18A)

> NOTA DE IMPLEMENTACION. 2026-11-27. Orden 18A. Los valores de longitud y combinacion de la
> contrasena los fijo el propietario en la orden; los de vigencia de sesion son recomendacion de
> Claude, sujeta a su decision.

La aplicacion no guarda contrasenas: las administra el servicio de autenticacion de Supabase, de modo
que estas exigencias se configuran en su panel y no en el codigo. Se fijan en CADA proyecto (el de
desarrollo ahora; el de produccion de cada institucion cuando se cree), en **Authentication**:

- **Registro abierto desactivado.** En **Sign In / Providers**, se apaga **Allow new users to sign
  up**. La aplicacion no tiene pantalla de registro ni lo necesita: las cuentas las crea el
  superadministrador desde el panel (**Authentication > Users > Add user**) o con el procedimiento de
  la orden 18B. Con el registro abierto, cualquiera que conociera la direccion de la base podria
  crearse una cuenta con la clave publica. Esa cuenta no veria ningun dato, porque toda politica de
  la base exige una fila activa en la tabla `usuario` (lo demuestra la prueba de banco M18-02), pero
  no hay razon para permitirla.
- **Contrasena de diez caracteres o mas con combinacion de tipos.** En **Sign In / Providers >
  Email**: **Minimum password length** en `10`, y en **Password requirements** la opcion que exige
  minusculas, mayusculas, digitos y simbolos.
- **Proteccion contra contrasenas filtradas.** En la misma pantalla, **Prevent use of leaked
  passwords**, que rechaza contrasenas que figuran en filtraciones conocidas. Solo existe en el plan
  de pago: en el proyecto de desarrollo, si esta en plan gratuito, no aparece; en produccion se activa
  obligatoriamente. El asesor de seguridad de Supabase la reporta hoy como desactivada.
- **Vigencia de la sesion.** En **Sessions** (plan de pago), se recomienda limitar la sesion a una
  jornada (**Time-box user sessions**: 12 horas) y cerrarla tras una hora sin uso (**Inactivity
  timeout**: 1 hora), porque los equipos del almacen suelen ser compartidos. La duracion del token de
  acceso se deja en su valor por omision de una hora.
- **Direccion del sitio.** En **URL Configuration**, **Site URL** con la direccion del sitio
  publicado (`https://medirix-pruebas.pages.dev` para el de pruebas), para que cualquier correo del
  servicio de autenticacion lleve a la aplicacion y no a una direccion local.

## Esquemas expuestos de la interfaz de datos

La interfaz de datos del proyecto publica por HTTP solo las tablas que viven en un conjunto
cerrado de esquemas. Ese conjunto no es un dato de la base, sino un ajuste del proyecto, y
por eso debe verificarse en cada despliegue nuevo. Si alguien agregara por error el esquema
`interno` a esa lista, las tablas de servicio que hoy estan fuera del alcance de la clave
publica volverian a quedar expuestas, y el aislamiento descrito en
`05_seguridad_y_reglas_en_la_base.md` quedaria anulado sin que nadie lo note.

Donde se consulta y se ajusta en el panel del proveedor: en la configuracion del proyecto,
seccion de la interfaz de datos (API), campo de esquemas expuestos. En la nomenclatura
actual del panel de Supabase, la ruta es Project Settings, luego API, y el campo se titula
Exposed schemas, acompanado del campo Extra search path.

Valor esperado y unico admitido: `public, graphql_public`. El esquema `interno` no debe
aparecer nunca en esa lista. La verificacion tambien puede hacerse sin panel, pidiendo a la
interfaz de datos un esquema que no deba estar expuesto: una peticion de lectura con la
cabecera de perfil `Accept-Profile: interno` debe ser rechazada con el error `PGRST106` y el
mensaje "Only the following schemas are exposed: public, graphql_public", que confirma de
paso cual es el conjunto real en vigor.

## Actualizaciones

Una mejora se publica subiendo los cambios al repositorio, lo que despliega
automaticamente en todos los sitios conectados. Las migraciones de base de datos se aplican
por cliente, de forma deliberada y verificando antes que exista respaldo reciente.

Con dos o tres clientes el procedimiento es trivial. A partir de diez conviene automatizarlo.

## Proteccion de la informacion

Dos capas. La primera es el respaldo automatico diario de la base de datos, administrado
por el proveedor en el plan de pago. Es la proteccion principal y no requiere intervencion
de ningun usuario.

La segunda es el boton de exportacion dentro de la aplicacion, que descarga la totalidad de
los datos en formato abierto para que la institucion conserve su propia copia donde decida.
Es la garantia de que la informacion es suya y de que puede migrarla.

Debe existir y probarse al menos una vez el procedimiento inverso de carga de ese archivo
en un despliegue vacio, antes de poner el sistema en operacion real. Una copia que nunca se
ha restaurado no es una copia.

### Carga inversa de una exportacion (Paso 17B)

> NOTA DE IMPLEMENTACION. Seccion agregada por Claude el 2026-11-26, Paso 17B. No forma parte del
> contrato original.

La exportacion la arma la funcion `public.exportar_datos`, que exige el permiso
`exportacion/ejecutar`. El archivo es un JSON con un manifiesto al inicio -fecha y hora del
servidor con su zona, usuario, sigla y razon social, ultima migracion aplicada como version del
esquema y conteo de registros por tabla- y los datos de todas las tablas del esquema `public` mas
`interno.consecutivo_control`. No contiene contrasenas ni nada del esquema de autenticacion. La
lista exacta de tablas y la razon de cada exclusion estan en el encabezado de
`supabase/funciones/0024_exportacion.sql`.

La carga la hace el comando de terminal

    npm run bd:cargar-exportacion -- --archivo RUTA --confirmar --informe RUTA

que opera sobre el proyecto de `supabase/conexion.json`, pide la contrasena como los demas
guiones `bd`, y entrega el archivo a la funcion cerrada `interno.cargar_exportacion` en una sola
transaccion. Imprime, tabla por tabla, el conteo esperado y el cargado, y termina con
`RESULTADO: CARGA EXITOSA` o `RESULTADO: CARGA FALLIDA`. Si falla, no queda nada escrito.

Lo que la base destino necesita ANTES de la carga, en este orden:

1. Las migraciones aplicadas hasta la MISMA version que trae el manifiesto. Si difieren, la carga
   se niega nombrando las dos versiones.
2. Las semillas aplicadas (marca de siembra) y la seguridad aplicada con `bd:aplicar-seguridad`:
   la funcion de carga vive en la capa de funciones y no existe hasta que esa capa se aplica.
3. Ninguna fila en las tablas operativas: documentos, lineas, kardex, solicitudes y tomas. Si una
   tiene filas, la carga se niega nombrandola. Los maestros, permisos, parametros y usuarios que
   haya puesto la siembra se reemplazan por los del archivo.
4. Una identidad de autenticacion para CADA usuario del archivo, con el MISMO identificador, porque
   la tabla `usuario` tiene llave foranea a `auth.users(id)`. La carga no crea identidades ni usa la
   clave de servicio: si falta alguna, se detiene nombrandolas.

**Simulacro en el proyecto de desarrollo.** `bd:reiniciar` solo borra y recrea los esquemas
`public` e `interno`; el esquema de autenticacion queda intacto, de modo que las identidades de los
usuarios del archivo siguen existiendo con su mismo identificador. NO hace falta correr
`bd:usuarios-dev` despues de reiniciar: los usuarios, sus permisos y sus almacenes los trae el
archivo, y lo que `bd:usuarios-dev` escribiera en `usuario` la carga lo reemplazaria.

**ADVERTENCIA: `bd:reiniciar` BORRA LA BASE DE DATOS COMPLETA.** Es necesario en el simulacro porque
la carga exige una base sin filas operativas y no hay otra forma de vaciarla. Es destructivo y NUNCA
se ejecuta contra la base de un cliente en operacion: destruiria su inventario. El procedimiento
siguiente solo es valido sobre una base de desarrollo o sobre una base recien creada.

La secuencia exacta del simulacro del 27/11/2026, que se corre un comando a la vez y solo se pasa al
siguiente si el anterior termino en verde:

    npm run bd:reiniciar -- --confirmar
    npm run bd:aplicar-seguridad
    npm run bd:cargar-exportacion -- --archivo RUTA --confirmar
    npm run bd:probar-sql

Sin `bd:usuarios-dev` en ningun punto. Resultado del simulacro: carga exitosa con el conteo esperado
igual al cargado en las 24 tablas, y 241 de 241 pruebas de base en verde.

**Proyecto nuevo (un cliente que cambia de proyecto o restaura en otro).** ANTES de la secuencia
anterior deben existir en el proyecto las identidades de autenticacion de todos los usuarios del
archivo, cada una con su mismo identificador; sin ellas la carga se detiene nombrandolas (asunto P54).
Las identidades NO viajan en el archivo, y en un proyecto nuevo no existen. Recrearlas con el mismo identificador es
un procedimiento que todavia NO esta verificado y es el asunto P54 de `docs/13`, de prioridad alta,
que se resuelve en el despliegue del primer cliente y antes de la operacion real. Las vias que se
deben evaluar, ninguna probada aun en este proyecto, son tres: crear cada identidad desde el panel o
la interfaz administrativa del proveedor conservando su identificador, si esa interfaz lo admite;
trasladar las filas de identidad entre proyectos con el mecanismo de migracion que el proveedor
documente; o reasignar en el archivo, antes de cargarlo, los identificadores viejos a los de las
identidades nuevas. En cualquiera de las tres, las contrasenas no se recuperan: cada usuario define
una nueva en su primer ingreso.

## Puesta en marcha con el cliente

1. Cargar la identidad institucional y el logotipo.
2. Crear los almacenes segun la realidad fisica de la sede.
3. Crear las areas o servicios.
4. Crear los usuarios y asignar permisos.
5. Crear el maestro de proveedores, incluido el proveedor interno.
6. Crear el maestro de productos.
7. Cargar el inventario inicial con el proveedor interno y la orden numero cero.
8. Verificar el respaldo automatico y realizar la primera exportacion manual.
9. Capacitar al personal de almacen sobre recepcion, salida, solicitud de baja y toma de
   inventario.

> NOTA DE IMPLEMENTACION (no forma parte del contrato original). 2026-10-19. Paso 5, seguridad y
> acceso. Esta nota detalla el paso 4 de la puesta en marcha ("Crear los usuarios y asignar
> permisos") y la pantalla de usuarios de la aplicacion, que remite expresamente a este documento.
>
> **El alta de un usuario es un procedimiento de dos pasos que realiza el administrador del
> despliegue, no la aplicacion.** MEDIRIX Soft no implementa mecanismo propio de credenciales ni
> guarda contrasenas en ninguna tabla: la autenticacion la provee el servicio de base de datos
> (Supabase Auth). En consecuencia, la aplicacion **no crea cuentas de acceso**; el boton "Crear
> usuario" de la pantalla de usuarios, visible solo para el superadministrador, abre un cuadro
> explicativo que describe este mismo procedimiento. Los dos pasos son:
>
> 1. Crear la cuenta de acceso en el servicio de autenticacion del despliegue, con el correo
>    institucional de la persona. De ahi sale el identificador unico del usuario.
> 2. Registrar el perfil de la aplicacion (nombre, cargo, rol y almacenes asignados) en la tabla
>    `usuario`, enlazado a esa cuenta por su identificador. El perfil y la matriz de permisos solo
>    los escribe el superadministrador, porque la politica de `usuario` y `permiso` reserva la
>    escritura a ese rol.
>
> El identificador de inicio de sesion es el correo institucional; no hay nombre de usuario
> separado. La correspondencia del paso 5 de despliegue ("Crear el superadministrador inicial y
> entregar sus credenciales... con cambio obligatorio en el primer ingreso") se gestiona igualmente
> en el servicio de autenticacion, no en la aplicacion.
>
> **Parametros de seguridad.** El unico parametro de seguridad del MVP es el bloqueo de sesion por
> inactividad, guardado en la tabla `parametro` con la clave `minutos_bloqueo_sesion` (por defecto
> 15). Cambiar ese valor ajusta el tiempo sin tocar el codigo: la interfaz lo lee y la cuenta de
> inactividad se arma con ese numero. **Limitacion deliberada del MVP:** no existe politica de
> contrasenas gestionada por la aplicacion (longitud minima, caducidad, reuso), porque las
> contrasenas viven integramente en el servicio de autenticacion; por eso la tarjeta de parametros
> de seguridad de la pantalla de usuarios muestra solo el bloqueo por inactividad y una advertencia
> de que el sistema no almacena contrasenas. Cualquier exigencia sobre la robustez de las
> contrasenas se configura en el servicio de autenticacion del despliegue.
>
> **Bitacora de auditoria.** La pantalla de usuarios muestra la bitacora de auditoria solo al
> superadministrador, en coherencia con la politica de lectura de `bitacora` descrita en
> `05_seguridad_y_reglas_en_la_base.md`. Los asientos los escriben los disparadores de la migracion
> `0014_auditoria_cambios_admin.sql`, no la interfaz.

> NOTA DE IMPLEMENTACION (no forma parte del contrato original). 2026-10-20. Paso 7, configuracion
> institucional. Procedimiento excepcional para cambiar la sigla institucional despues de que ya se
> emitieron actas de recepcion.
>
> **Por que la sigla se sella.** La sigla institucional forma parte del consecutivo del acta de
> recepcion (formato `AAAA-SIGLA-NNNNNN`). Una vez que la institucion emitio e imprimio su primera
> acta, cambiar la sigla produciria documentos nuevos con una sigla distinta a la de los documentos
> ya archivados, rompiendo la continuidad de la numeracion que la trazabilidad exige. Por eso la
> pantalla de configuracion permite fijar la sigla **solo mientras no exista ningun acta emitida**, y
> la barrera real es el disparador `interno.proteger_sigla_institucional` (definido en la migracion
> `0016_proteger_sigla_institucional.sql` y redefinido en la `0017_consecutivos_por_contador.sql`):
> si ya existe al menos una acta de recepcion en la tabla de documentos y alguien con sesion intenta
> cambiar el parametro `sigla_institucional`, la base rechaza la escritura con el codigo `MDSIG`. La
> interfaz traduce ese codigo a un mensaje que explica que la sigla quedo sellada y remite a este
> documento. (NOTA DE IMPLEMENTACION, 2026-10-20: antes el sello miraba la secuencia `seq_recepcion`;
> desde la migracion 0017 pregunta a la tabla de documentos, de modo que un numero quemado por un
> intento revertido ya no sella la sigla sin que exista acta.)
>
> **Cuando este cambio es legitimo.** Solo en situaciones ajenas a la operacion diaria: un error de
> captura de la sigla advertido despues de haber emitido actas de prueba, una reestructuracion de la
> institucion que cambia su sigla oficial, o la migracion de un historico. No es una operacion de la
> aplicacion y por decision de producto no se expone en ninguna pantalla.
>
> **Como se hace, paso a paso.** Lo ejecuta el administrador del despliegue con acceso directo a la
> base de datos (no por la aplicacion), porque el disparador deja pasar el cambio unicamente cuando
> `auth.uid()` es nulo, es decir, cuando quien escribe no es un usuario de la aplicacion sino el
> operador de la base. El procedimiento es:
>
> 1. Verificar con la institucion que el cambio es deliberado y dejar constancia escrita de la razon.
> 2. Confirmar que existe un respaldo reciente de la base de datos antes de tocar nada.
> 3. Decidir que hacer con las actas ya emitidas con la sigla anterior. Si deben conservar su sigla
>    original, no se tocan: la sigla solo afecta a los documentos futuros. El cambio no reescribe
>    documentos pasados.
> 4. Desde el editor de SQL del panel del proveedor, con el rol privilegiado del servicio (no la clave
>    publica), actualizar el parametro: `update parametro set valor = 'NUEVA_SIGLA' where clave = 'sigla_institucional';`. Como esa sesion no tiene `auth.uid()`, el disparador la deja pasar.
> 5. Reflejar el mismo valor en la columna heredada de la tabla de configuracion para que no queden en
>    desacuerdo: `update configuracion_institucion set sigla_institucional = 'NUEVA_SIGLA' where id = 1;`.
> 6. Verificar en la pestana de consecutivos de la pantalla de configuracion que el proximo numero de
>    recepcion muestra la nueva sigla.
>
> Este cambio no queda registrado en la bitacora de auditoria de la aplicacion precisamente porque no
> lo hace un usuario de la aplicacion; su rastro es la constancia escrita del paso 1 y el historial de
> accesos del panel del proveedor.

> NOTA DE IMPLEMENTACION (no forma parte del contrato original). 2026-11-09. Asunto P32.
> Lo que dice `bd:migrar` la PRIMERA vez que un cliente recibe esta version, y por que no es un aviso
> de problema.
>
> **Que vera.** Un mensaje del tipo "Se registro la huella de treinta y una migraciones ya aplicadas
> como linea de base", seguido de la advertencia de que esa primera vez no puede detectar nada.
> Aparece una sola vez por despliegue y no vuelve a aparecer.
>
> **Que esta ocurriendo.** Desde esta version el registro de migraciones aplicadas guarda, ademas del
> nombre de cada migracion, un resumen SHA-256 de su contenido, y en cada corrida compara ese resumen
> con el archivo del repositorio. El motivo es que una migracion ya aplicada NO se vuelve a ejecutar
> nunca: si alguien corrigiera su texto, la correccion no llegaria a ninguna base que ya la tuviera
> aplicada, y el repositorio se veria correcto mientras la base dice otra cosa. Esa divergencia era
> invisible y ahora DETIENE la orden, nombrando el archivo y recordando que lo que corresponde es
> crear una migracion nueva, no editar la existente. En un despliegue que ya existia, las migraciones
> aplicadas antes de este cambio no tienen resumen guardado, de modo que la primera corrida adopta el
> contenido actual como punto de partida.
>
> **Por que adoptarlo no esconde nada.** No se puede saber si alguna de esas migraciones fue editada
> en el pasado. Pero si se sabe algo que vale como garantia: la reconstruccion desde base vacia,
> obligatoria en el cierre de cada modulo, ha demostrado repetidamente que ESOS archivos producen una
> base correcta. Adoptarlos como linea de base sella un conjunto ya probado. De ahi en adelante
> cualquier cambio en una migracion aplicada se detecta.
>
> **Que hacer si en vez de ese mensaje la orden se detiene nombrando un archivo.** No reaplique nada
> ni intente forzar la migracion. Devuelva ese archivo al contenido con que se aplico y ponga la
> correccion en una migracion nueva e idempotente, como hizo la migracion 0030 con lo que la 0029 no
> traia. La regla completa es el numeral 5 de las restricciones del motor de CLAUDE.md.

> NOTA DE IMPLEMENTACION (no forma parte del contrato original). 2026-11-03. Paso 11, kardex.
> La zona horaria de la institucion se declara en la configuracion, no en el servidor de la base.
>
> **Que confirmar en cada despliegue nuevo.** Que el parametro `zona_horaria` de la tabla `parametro`
> corresponde a la zona donde opera la institucion. La semilla lo deja en `America/Bogota`, que es lo
> correcto para cualquier cliente colombiano, de modo que en la practica es una confirmacion y no un
> cambio; se mira en la pestana de operacion de la pantalla de configuracion, donde el
> superadministrador tambien puede corregirlo. El valor debe ser un nombre de la lista estandar de
> zonas (`America/Bogota`, no `-05:00` ni `COT`): la base comprueba el nombre contra la lista del
> motor al guardarlo y rechaza con el codigo `MDZON` lo que no reconoce.
>
> **Por que esta aqui y no en el panel del proveedor de la base.** Porque de ese parametro depende que
> dia es "hoy" para el sistema, y de "hoy" dependen el bloqueo por vencimiento (regla innegociable 3),
> la propuesta del lote que debe salir primero, el plazo para anular un documento, la fecha con que
> nace cada documento y el corte del kardex a una fecha pasada. En un proyecto de base recien creado
> la zona del servidor es UTC, cinco horas adelante de Colombia: un lote que vence hoy quedaria
> bloqueado desde las siete de la noche de ayer. Fijar la zona con `alter database ... set timezone`
> corregiria el sintoma, pero ese ajuste no viaja con el despliegue, no se ve en ninguna pantalla y no
> queda auditado; si alguien restaura la base en otro proyecto, se pierde en silencio. Como parametro,
> viaja con el cliente, queda a la vista y su cambio queda en la bitacora. **No se debe, por lo tanto,
> "arreglar" este asunto cambiando la zona del servidor:** las funciones de la base no leen la zona del
> servidor para nada que dependa del calendario, de modo que ese cambio no tendria efecto sobre las
> reglas y solo introduciria una segunda definicion del dia.
>
> **Si el parametro falta.** La base no supone una zona: las funciones que calculan la fecha fallan con
> el codigo `MDZON` y la pantalla lo explica. Es deliberado. Suponer una zona dejaria operando un
> despliegue mal configurado sin que nadie lo notara, que es precisamente el defecto que esta decision
> corrige.

## Entorno de pruebas separado

Desde el momento en que el almacen empiece a registrar movimientos reales, no podra
probarse ninguna correccion contra esos datos. Debe existir un segundo despliegue de
pruebas, con datos ficticios, donde se verifique cada cambio antes de publicarlo al
despliegue de produccion del cliente.

## Costos

Para desarrollo y demostracion, las capas gratuitas bastan. Para operacion real con un
cliente que paga, la base de datos debe estar en plan de pago, con un costo aproximado de
veinticinco dolares mensuales por despliegue. Ese costo se repercute en el precio del
servicio.

Antes del primer cliente que pague deben verificarse los terminos vigentes de la plataforma
de publicacion, porque algunas prohiben el uso comercial en sus planes gratuitos.
