# M05. Recepcion tecnica y administrativa

## Alcance
Registro del ingreso de mercancia con verificacion administrativa y tecnica en el mismo
acto, generando el acta que se imprime y se firma fisicamente.

## Pantallas
`04_recepcion_listado.html` y `05_recepcion.html`.

## Diseno de la pantalla, decision tomada
No se replica la tabla ancha de veinticuatro columnas del formato en Excel. Esa estructura
obliga al auxiliar a desplazarse horizontalmente sobre columnas que en su mayoria no
aplican a la linea que diligencia.

La pantalla usa una grilla compacta de once columnas con los datos de control, y una ficha
lateral de la linea seleccionada donde se capturan los campos de la categoria. El acta
impresa si conserva el formato amplio, porque alli el auditor necesita ver todas las
columnas en una pagina.

## Comportamiento
Consecutivo generado por la funcion de base de datos al grabar. Factura obligatoria. Ocho
filas por defecto con control para agregar filas. Una misma referencia con varios lotes se
registra en filas separadas: la linea de detalle es por lote y no por producto.

Los campos Cumple Administrativa y Cumple Tecnica son de tipo Si o No.

El producto que no cumple la verificacion tecnica ingresa al almacen de cuarentena y no al
almacen general, quedando bloqueado para consumo.

Se permite registrar recepciones con fecha anterior a la actual, sin cierre de periodo,
distinguiendo siempre fecha del documento y fecha de registro.

El registro sanitario seleccionado se guarda a nivel de lote en el movimiento, no solo a
nivel de producto.

## Estados y afectacion del inventario
Tres estados: borrador, cerrada y anulada.

Al grabar, el acta pasa a cerrada y el inventario se afecta de inmediato, porque la
mercancia ya esta fisicamente en el almacen. Los lotes quedan disponibles para despacho.

No existe estado intermedio de pendiente de aprobacion tecnica. El MVP no tiene circuito de
firma electronica.

## Validacion formal
Se materializa mediante firma fisica. El documento impreso incluye un bloque de firmas con
el nombre y el cargo del auxiliar que registro, del responsable tecnico y, cuando el acta
incluya tecnologia biomedica, del lider biomedico, tomados del maestro de usuarios, con el
espacio en blanco para la rubrica manuscrita.

La inclusion de tecnologia biomedica se determina por la categoria y la clase de riesgo de
las lineas, no por una marca manual.

## Avisos que la pantalla debe mostrar
Cuando la cantidad recibida es menor a la solicitada: advertencia con el faltante, el
numero de la orden de pedido y la indicacion de que la orden permanece abierta.

Cuando una linea no cumple la verificacion tecnica: alerta de error con el almacen de
cuarentena de destino y exigencia de registrar el motivo en observaciones.

Antes de grabar: aviso de que el inventario queda afectado de inmediato y de que debe
imprimirse el acta para gestionar las firmas.

## Criterios de aceptacion
1. Grabar sin numero de factura es rechazado por la base de datos.
2. Una linea con cumple tecnica en No genera el movimiento en el almacen de cuarentena.
3. Al grabar, los lotes quedan disponibles para despacho de inmediato.
4. Dos usuarios que graban simultaneamente obtienen consecutivos distintos.
5. Una recepcion con fecha del documento anterior a hoy conserva la fecha de registro del
   servidor.
6. Si falla la escritura de una linea no queda escrita la cabecera.
7. El acta impresa muestra los tres bloques de firma con nombre y cargo, y espacio en
   blanco para la rubrica.
