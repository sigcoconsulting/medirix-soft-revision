# M04. Ordenes de pedido

## Alcance
Crear ordenes con consecutivo propio, imprimirlas para envio externo y enlazarlas con la
recepcion cuando llega la mercancia.

## Pantalla
`03_ordenes_pedido.html`.

## Comportamiento
Proveedor tomado del maestro, fecha, responsable y lineas con producto, descripcion y
cantidad solicitada.

Incluye la accion de cargar automaticamente los productos por debajo del stock minimo, que
es el caso de uso mas frecuente. La pantalla muestra, por cada linea cargada asi, la
existencia actual y el stock minimo.

La orden se imprime desde el navegador para que la persona la envie por correo de manera
externa. El sistema no envia correos.

## Estados
abierta, parcial y cerrada. El estado se deriva de la comparacion entre lo solicitado y lo
recibido a traves de las recepciones enlazadas, no se escribe a mano. Cerrar manualmente
una orden con saldo pendiente exige justificacion obligatoria.

## Criterios de aceptacion
1. El documento impreso incluye los datos del proveedor tomados del maestro.
2. Una orden sin lineas no se puede grabar.
3. Al recibir parcialmente, la orden pasa a parcial con el saldo correcto.
4. Cerrar manualmente con saldo pendiente sin justificacion es rechazado.
