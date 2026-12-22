# M06. Kardex

## Alcance
Registro de almacenamiento por producto, lote y almacen. Es la fuente unica de verdad sobre
existencias.

## Pantalla
`09_kardex.html`.

## Comportamiento
El saldo se obtiene de la vista `vw_saldo`. No existe tabla ni columna de saldo, ni ningun
cache que pueda quedar desincronizado.

Consulta con filtros de producto, lote, almacen y rango de fechas. La reconstruccion del
saldo a una fecha pasada debe estar disponible en la interfaz, no solo en la base.

La cabecera muestra saldo calculado, vencimiento del lote con su semaforo, registro
sanitario que ampara el lote con su vigencia, y condicion de conservacion del producto.

La tabla de movimientos muestra fecha y hora, documento de origen, tipo de movimiento,
detalle, entrada, salida, saldo acumulado, almacen y usuario. El saldo acumulado se calcula
en orden cronologico.

La pantalla incluye un aviso que explica que el saldo no se almacena sino que se calcula, y
que ningun usuario puede editarlo directamente.

## Exportacion
Exportable a Excel, porque es evidencia en visita de habilitacion. El archivo lleva el
encabezado institucional tomado de configuracion.

## Criterios de aceptacion
1. El saldo mostrado coincide con la suma de al menos cincuenta movimientos generados.
2. Consultar el saldo a una fecha pasada devuelve el valor que tenia ese dia.
3. No existe ninguna funcion ni politica que permita editar o borrar un movimiento.
