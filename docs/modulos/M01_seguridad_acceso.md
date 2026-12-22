# M01. Seguridad y acceso

## Alcance
Autenticacion mediante el servicio de base de datos, gestion de usuarios, permisos por
modulo y accion aplicados en politicas de seguridad, y bitacora de auditoria.

## Pantallas
`01_login.html` y `20_usuarios.html` en `diseno/maqueta/`.

## Comportamiento
La autenticacion la provee el servicio de base de datos. El sistema no almacena
contrasenas ni implementa su propio mecanismo de credenciales. El identificador de acceso
es el correo electronico institucional.

Al autenticarse, la aplicacion carga el perfil del usuario, que contiene su rol, su cargo y
sus almacenes asignados. Ese perfil es el que consultan las politicas de seguridad.

La pantalla de ingreso muestra el estado de la conexion, la direccion del despliegue y la
fecha de la ultima exportacion de respaldo, porque es informacion operativa relevante antes
de entrar.

El superadministrador crea usuarios y asigna permisos. Los permisos son por modulo y por
accion. La verificacion ocurre en la base de datos, no en el cliente. En la interfaz los
controles sin permiso se ocultan, pero eso es comodidad, no seguridad.

La sesion se bloquea por inactividad segun el parametro configurable. Al reanudar se exige
autenticacion de nuevo.

## Matriz de permisos por defecto

| Accion | Auxiliar | Lider almacen | Resp. tecnico | Lider biomedico | Superadmin |
|---|---|---|---|---|---|
| Registrar recepciones y salidas | Si | Si | No | No | Si |
| Registrar traslados | Si | Si | No | No | Si |
| Solicitar bajas y ajustes | Si | Si | No | No | Si |
| Aprobar bajas y ajustes | No | No | Si | No | Si |
| Liberar de cuarentena | No | No | Si | Parcial | Si |
| Modificar maestros | No | Si | No | No | Si |
| Ejecutar toma de inventario | No | Si | No | No | Si |
| Anular documentos cerrados | No | No | No | No | Si |
| Exportar todos los datos | No | Si | No | No | Si |

Parcial significa que el lider biomedico solo actua sobre tecnologia biomedica.

> NOTA DE IMPLEMENTACION. 2026-10-19 (anotacion de Claude, aprobada por el propietario; no
> forma parte del contrato original). La tabla anterior resume las facultades de escritura por
> rol. La semilla `supabase/semillas/0002_permisos.sql` la desarrolla en el detalle que
> consume la matriz editable y el menu lateral: ademas de esas facultades, concede permisos de
> CONSULTAR sobre los documentos en que cada rol participa o que firma. El criterio que rige
> tanto la semilla como toda ampliacion futura es el siguiente:
>
> - Los permisos de **consultar** siguen a los documentos en que el rol participa o que firma.
>   Un rol que ve los movimientos en el kardex debe poder ver los documentos que los generaron:
>   negarle la pantalla no le oculta ningun dato y solo deja una incoherencia que alguien
>   "corregiria" despues sin saber por que existia.
> - Los permisos de **crear** siguen a quien ejecuta la operacion.
> - Son valores por defecto, no reglas inmutables. Cada institucion los ajusta desde la matriz
>   editable; la barrera real son las politicas de la base, no la semilla.
>
> Aplicaciones concretas de ese criterio en la semilla:
>
> - El **responsable tecnico** y el **lider biomedico** reciben `recepcion/consultar`,
>   `salidas/consultar`, `traslados/consultar` y `maestros/consultar`, aunque no registran
>   movimientos. Firman actas (el acta de recepcion lleva la firma del responsable tecnico, y
>   la del lider biomedico cuando incluye tecnologia biomedica) y deciden bajas y ajustes; para
>   eso deben poder ver los documentos y la ficha del producto (clasificacion de riesgo,
>   registro sanitario, fabricante, condicion de conservacion). No reciben ninguna accion de
>   `crear`.
> - El **lider de almacen** recibe las consultas que le faltaban (`kardex`, `recepcion`,
>   `salidas`, `traslados`, `maestros`) por coherencia con el auxiliar: hace todo lo de este y
>   mas.
> - El **auxiliar** recibe `traslados/consultar`, que faltaba pese a registrar traslados.
> - Se agrega el modulo **ordenes** (ordenes de pedido, numeral 14): `crear` solo para el lider
>   de almacen; `consultar` para auxiliar, lider de almacen, responsable tecnico y lider
>   biomedico, porque la recepcion se enlaza con la orden y el documento muestra su numero y el
>   faltante, de modo que quien consulta recepciones debe poder abrir la orden referenciada.
>
> Ausencias deliberadas (no son olvidos; antes de "completarlas" debe leerse su razon):
> `auxiliar/exportacion` cerrado (M11 reserva la exportacion al superadministrador y al lider
> de almacen); `solicitudes/decidir` solo en responsable tecnico y superadmin (R13, M09);
> `documentos/anular` solo superadmin (R16, M09); ninguna accion de `crear` para responsable
> tecnico ni lider biomedico (no capturan movimientos, docs/00); `lider_biomedico` sin
> `solicitudes/crear` (no origina bajas ni ajustes del inventario general).

## Bitacora
Registra usuario, accion, entidad afectada, identificador, detalle y marca temporal del
servidor. La escribe cada funcion de base de datos, no la interfaz.

## Criterios de aceptacion
1. El sistema no tiene ninguna tabla ni columna que almacene contrasenas.
2. Un auxiliar que invoca la funcion de aprobar una solicitud recibe error de permiso.
3. Un usuario no puede leer datos de almacenes que no tiene asignados.
4. Toda accion de escritura deja una fila en bitacora.
5. La sesion expira segun el parametro y no segun un valor cableado.
