# Documentos que emite el sistema

## Mecanismo

Los documentos no se generan como archivos en un servidor. Se componen en el navegador a
partir de los datos y se imprimen desde el con una hoja de estilos de impresion, de modo
que el usuario obtenga la impresion en papel o el archivo PDF segun lo necesite, usando el
dialogo de impresion de su propio navegador.

No se almacenan copias de los documentos. Se reconstruyen desde los datos cuando se
requieren, lo que mantiene la exportacion reducida a la informacion y evita consumir
almacenamiento.

Apunte de uso para el operario. El dialogo de impresion del navegador agrega por su cuenta,
fuera del documento, una franja con la fecha, la direccion de la pagina y el numero de hoja.
Esa franja no forma parte del documento de MEDIRIX Soft y no debe quedar en el papel que se
archiva. Para quitarla, en el cuadro de impresion de Chrome se abre "Mas configuraciones" y
se desmarca la casilla "Encabezados y pies de pagina". Hecho una vez, el navegador lo
recuerda. Este ajuste es del navegador, no del sistema: el sistema no puede suprimir esa
franja por el operario.

Las plantillas viven en `src/documentos/` y la hoja de estilos de impresion en
`src/estilos/impresion.css`. Las referencias visuales estan en
`diseno/maqueta/23_acta_recepcion_pdf.html` y `diseno/maqueta/24_acta_entrega_pdf.html`.

La hoja de estilos de impresion define el tamano y la orientacion de la pagina con la regla
`@page`, oculta la navegacion y los controles, y fuerza los colores a negro.

## Formato obligatorio de todos los documentos

Formato monocromatico. Una sola tinta negra para titulos, subtitulos y cuerpo. Bordes de
tabla negros del grosor mas delgado disponible. Filas de datos sin relleno. Relleno
permitido unicamente en la fila de encabezado y en escala de grises. Sin lineas divisorias
entre secciones ni reglas horizontales en encabezado y pie. Una sola familia tipografica y
jerarquia construida solo con tamano y negrita. Numeracion de pagina sin linea separadora.

## Acta de recepcion tecnica y administrativa

Tamano carta horizontal. Encabezado con logotipo institucional parametrizado, razon social,
identificacion y datos de contacto del cliente, titulo del documento, consecutivo, fecha
del documento, fecha de registro y estado.

Bloque de metadatos con proveedor, identificacion, factura, direccion, telefono, remision,
orden de pedido, almacen de ingreso y responsable del registro.

Tabla de detalle con una linea por lote y diecinueve columnas: numero, descripcion,
categoria abreviada, marca, lote, fecha de fabricacion, fecha de vencimiento, presentacion
comercial, registro sanitario, estado del registro, clase de riesgo, fabricante, cantidad
solicitada, cantidad recibida, temperatura, hora, cumple administrativa, cumple tecnica y
observaciones.

Las columnas que no aplican a la categoria del producto imprimen N/A, para que el auditor
distinga un campo no aplicable de uno omitido por descuido. Debajo de la tabla se imprime
la convencion de abreviaturas.

Recuadro de observaciones que indica faltantes contra la orden de pedido y lineas que no
cumplen la verificacion tecnica con su almacen de destino.

Bloque de firmas fisicas con un recuadro por responsable: titulo del rol, linea para la
rubrica manuscrita, nombre y cargo, y la leyenda Firma y fecha. SE IMPRIMEN SIEMPRE LOS TRES
BLOQUES -auxiliar que registro, responsable tecnico y lider biomedico-, decision del Paso 16
que DIVERGE de la version anterior de esta ficha: la inclusion del tercer bloque ya no se
deduce de la categoria ni de la clase de riesgo de las lineas, porque esa deduccion era
insegura (la clase de riesgo no distingue un equipo biomedico de un insumo del mismo riesgo).
El bloque del lider biomedico lleva ademas una casilla impresa en blanco "No aplica", para
marcar a mano cuando la recepcion no incluye equipos biomedicos. El nombre y el cargo de cada
responsable salen de una designacion explicita por rol que fija el superadministrador en
Configuracion institucional (migracion 0043); si un rol no tiene designado, o el designado
esta inactivo, el bloque sale con la linea de nombre en blanco y quien imprime recibe una
advertencia previa, no silenciosa.

Linea final con el registro del sistema: fecha, hora y usuario que grabo el acta, y la
indicacion de que el documento se imprime, se firma de puno y letra y se archiva en la
institucion. Las observaciones, los tres bloques de firma y esta linea de registro viajan
siempre juntos, sin partirse entre hojas: decision del propietario, Paso 16.

Pie con razon social, leyenda de uso interno, mencion de MEDIRIX Soft como generador y
numero de pagina, sin linea separadora. El acta puede ocupar mas de una hoja -diecinueve
columnas y varias lineas no siempre caben en una sola carta horizontal-, y en ese caso el
encabezado de la tabla se repite en cada hoja y el pie de cada una lleva, junto a
"Pagina X de Y", el consecutivo del acta, para que una hoja suelta se pueda devolver a su
expediente. Decision del propietario, Paso 16.

## Acta de entrega

Media carta horizontal: 8.5 por 5.5 pulgadas, es decir 215.9 por 139.7 milimetros exactos.
Reemplaza el formato MDM-FO-15.

La medida se declara en pulgadas y no en milimetros redondeados, porque una caja de pagina que no
corresponde al papel descuadra la maquetacion verificada. Decia «aproximadamente 216 por 140» y la
hoja de estilos lo declaraba asi, lo cual excede el papel real en 0.1 milimetros de ancho y 0.3 de
alto.

Esa medida redondeada NO era la causa de la hoja final en blanco, y conviene dejarlo escrito porque
se creyo que si, y despues se creyo que la causa eran dos contextos de pagina, y las dos
explicaciones resultaron falsas. La reimpresion del acta AE-2026-000001 lo desmintio: con la medida
corregida el acta sale en pagina de 612 por 396 puntos, exactamente media carta, y la segunda hoja
en blanco seguia apareciendo; y la hoja de conteo, en carta vertical y ocupando dos tercios de la
primera pagina, tambien la traia. Una tercera explicacion -una regla de altura de PANTALLA que
llega al papel, «html, body { height: 100% }», anulada en la hoja de impresion- se demostro en un
caso minimo contando paginas de PDF, pero el Paso 16 encontro que esa anulacion sola NO basto: el
propietario imprimiendo los cuatro documentos desde la aplicacion real volvio a ver una segunda
hoja en blanco, siempre en carta vertical por omision, con la anulacion ya aplicada. La hipotesis de
trabajo que queda, tambien sin confirmar reimprimiendo, es que el contenedor del portal de
impresion (`display: contents`) interactuaba con la pagina con nombre de forma distinta a lo
esperado; se cambio a `display: block` y se agrego `break-after: avoid` al pie de cada documento.
NINGUNA DE LAS DOS CORRECCIONES -la de la altura ni la del contenedor- ESTA CONFIRMADA REIMPRIMIENDO
DESDE LA APLICACION. Ver las restricciones de documentos impresos en CLAUDE.md, que cuentan los
diagnosticos y la leccion de metodo: un diagnostico de impresion se confirma imprimiendo desde la
aplicacion real, nunca desde el documento suelto ni por coherencia con el sintoma.

Encabezado institucional con logotipo parametrizado, consecutivo, fecha y hora. Bloque de
metadatos con area solicitante, persona que solicita, almacen de origen y responsable de la
entrega.

Tabla compacta con numero, descripcion, lote, vencimiento, unidad de medida, cantidad
solicitada, cantidad entregada y saldo pendiente.

Recuadro de observacion cuando la solicitud queda parcial.

Dos espacios de firma fisica, para quien recibe y para quien entrega. Se imprime, se firma
a mano y se archiva.

## Orden de pedido

Tamano carta vertical. Encabezado institucional, consecutivo, fecha, estado de la orden,
proveedor con datos tomados del maestro, responsable y tabla de lineas con producto,
descripcion, presentacion y cantidad solicitada. Espacio de firma de quien autoriza.

Cuando la orden se cerro de forma manual con saldo pendiente, el documento imprime ademas un
recuadro de cierre con las unidades que quedaban pendientes, la justificacion escrita completa
y el nombre de quien la cerro. Ese es el soporte auditable que exige la regla R14: el hecho del
cierre, su motivo y su responsable deben constar en el papel, no solo en la bitacora.

Mientras la institucion no haya cargado su identidad en Configuracion, el documento no imprime
rayas en el encabezado, que un auditor podria confundir con un error: declara de forma expresa
"Identidad institucional sin configurar", para que se entienda que el dato falta por cargar.

Una orden de muchas lineas puede ocupar varias hojas; el encabezado de la tabla se repite en cada
una y el total de unidades solicitadas se imprime una sola vez, al final. El pie de cada hoja lleva
"Pagina X de Y" junto con el consecutivo de la orden. Decision del propietario, Paso 16.

## Hoja de conteo de inventario fisico

Tamano carta vertical. Listado por almacen con producto, lote, vencimiento y una columna en
blanco para anotar el conteo a mano en piso. Es conteo ciego: no imprime el saldo que tiene el
sistema. Puede ocupar varias hojas -una fila por lote del almacen-; el encabezado de la tabla se
repite en cada una y el pie lleva "Pagina X de Y" junto con el numero de la toma.

## Reglas comunes

El logotipo y los datos institucionales provienen siempre de configuracion, nunca estan
cableados. El pie de pagina queda preparado para incorporar despues la codificacion
documental del tipo MDM-FO, que varia en cada cliente.
