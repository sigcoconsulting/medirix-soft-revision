# M07. Salidas y acta de entrega

## Alcance
Entrega de producto a un area que no funciona como almacen. Descarga definitivamente la
existencia y genera el acta de entrega.

## Pantalla
`10_salida.html`.

## Distincion obligatoria
El traslado mueve existencias entre almacenes del sistema y conserva el control por lote.
La salida a consumo entrega el producto a un area, descarga definitivamente la existencia y
genera el acta. No comparten documento.

## Comportamiento
En el MVP la solicitud del area la registra el lider de almacen dentro de esta pantalla,
indicando area solicitante, fecha de solicitud y persona que solicita. La solicitud existe
como entidad propia del modelo para que en la version siguiente pueda crearla el area sin
rehacer el diseno.

El sistema carga la plantilla de items habituales del area cuando exista, despliega los
lotes disponibles con fecha de vencimiento y saldo por almacen, y propone por defecto el de
vencimiento mas proximo.

Si el operario elige un lote distinto al propuesto, exige justificacion registrada.

Bloquea de manera absoluta los lotes vencidos, los ubicados en cuarentena y los que tienen
una solicitud de baja o de ajuste en estado pendiente. Estos lotes no son seleccionables
bajo ninguna circunstancia.

No permite despachar cantidad superior al saldo disponible.

Permite entrega fraccionada respecto de la presentacion comercial. La columna de regla
aplicada indica que criterio se aplico en cada linea.

Si la existencia es insuficiente, registra lo entregado, calcula la diferencia y deja la
solicitud en estado parcial.

## Seccion de lotes bloqueados
La pantalla lista los lotes no seleccionables con producto, lote, vencimiento, almacen,
saldo y motivo del bloqueo. Existe para que el operario entienda por que un lote que sabe
que existe no aparece disponible, en lugar de pensar que el sistema fallo.

## Transaccion al confirmar
Funcion de base de datos que crea el acta de entrega con consecutivo propio, escribe el
detalle con lote y cantidad, registra los movimientos de salida y actualiza el estado de la
solicitud. La verificacion de saldo no negativo se hace dentro de la transaccion, con
bloqueo de fila.

## Criterios de aceptacion
1. Un lote vencido no aparece como seleccionable bajo ninguna circunstancia.
2. Un lote con solicitud de baja pendiente tampoco.
3. Un lote en cuarentena tampoco.
4. Cambiar el lote propuesto por otro de vencimiento posterior exige justificacion.
5. Despachar mas que el saldo es rechazado.
6. Dos salidas simultaneas del mismo lote no producen saldo negativo.
7. Una entrega parcial deja la solicitud en parcial con el saldo correcto.
