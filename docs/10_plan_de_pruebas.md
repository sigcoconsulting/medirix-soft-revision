# Plan de pruebas

## Principio
Cada regla innegociable tiene pruebas que demuestran dos cosas: que la operacion valida
funciona y que la operacion invalida se rechaza. La segunda importa mas, porque es la que
protege el inventario.

Como no hay servidor de aplicacion, las pruebas que importan se ejecutan contra la base de
datos directamente, simulando a un atacante que tiene la clave publica y se salta la
interfaz. Una prueba que solo ejercita la pantalla no demuestra nada.

## Pruebas de seguridad, las primeras que se escriben

| Prueba | Resultado esperado |
|---|---|
| Insertar directamente en movimiento_kardex con el rol de la aplicacion | Rechazado por politica |
| Actualizar un movimiento existente | Rechazado por politica |
| Eliminar un movimiento, incluso como superadministrador | Rechazado por politica |
| Un auxiliar invoca la funcion de decidir una solicitud | Error de permiso |
| Un usuario lee datos de un almacen que no tiene asignado | Devuelve vacio, no error de sistema |
| Insertar un documento de recepcion sin factura | Rechazado por restriccion |
| Crear un medicamento sin principio activo | Rechazado por restriccion |
| Crear un dispositivo con principio activo | Rechazado por restriccion |
| Crear un segundo proveedor interno | Rechazado por restriccion unica |
| Una funcion que recibe el identificador de usuario como parametro | No debe existir |

## Pruebas de reglas de negocio

| Regla | Prueba |
|---|---|
| R1 | Una recepcion con una linea de medicamento sin principio activo falla completa |
| R2 | Grabar recepcion sin factura falla y no deja filas |
| R3 | Despachar un lote vencido ayer falla |
| R3 | Despachar un lote que vence hoy falla |
| R3 | Despachar un lote que vence manana funciona |
| R4 | La fecha de registro proviene del servidor aunque el cliente envie otra |
| R5 | No existe ninguna funcion ni ruta que borre un movimiento |
| R6 | Entre tres lotes se propone el de vencimiento mas proximo |
| R6 | Elegir un lote distinto al propuesto sin justificacion falla |
| R7 | El saldo de la vista coincide con la suma de cincuenta movimientos generados |
| R7 | El saldo a una fecha pasada corresponde a los movimientos hasta esa fecha |
| R8 | Despachar mas que el saldo falla y no deja movimiento |
| R8 | Dos salidas simultaneas del mismo lote no producen saldo negativo |
| R10 | Grabar la recepcion deja los lotes disponibles de inmediato |
| R11 | Una linea con cumple tecnica en No queda en el almacen de cuarentena |
| R12 | Una salida a consumo desde cuarentena falla |
| R12 | Un traslado ordinario desde cuarentena hacia el general falla |
| R13 | Una solicitud pendiente bloquea el lote para despacho |
| R13 | Una solicitud sin motivo o con motivo mas corto que el minimo falla |
| R13 | Aprobar genera el movimiento y libera el bloqueo |
| R13 | Rechazar libera el bloqueo sin afectar el saldo |
| R13 | Un ajuste de toma de inventario no requiere aprobacion |
| R14 | Recibir menos de lo solicitado deja la orden en parcial con el saldo correcto |
| R15 | Una entrega parcial deja la solicitud en parcial con el saldo correcto |
| R16 | Anular con movimiento posterior falla |
| R16 | Anular pasados los dias del parametro falla |
| R16 | Anular genera reversion y conserva los movimientos originales |
| R17 | Un vencimiento a 7 meses es verde, a 4 amarillo, a 2 rojo, pasado negro |
| R17 | Un insumo sin fecha devuelve sin vencimiento, no negro |
| R18 | El documento de apertura queda identificado con clase apertura |

## Pruebas de concurrencia
Veinte llamadas simultaneas a la funcion de recepcion obtienen veinte consecutivos
distintos, sin duplicados.

## Pruebas de parametrizacion
Cambiar el umbral de semaforo amarillo de 3 a 4 meses modifica la clasificacion sin
reiniciar ni tocar codigo. Cambiar el plazo de anulacion modifica el limite. Cambiar la
longitud minima del motivo modifica la validacion.

## Pruebas de exportacion
Exportar, cargar el archivo en un despliegue vacio y comparar el conteo de registros por
tabla contra el manifiesto.

## Pruebas de interfaz
Se verifican manualmente contra la maqueta aprobada, pantalla por pantalla, con una lista
de comprobacion que cubre estructura de la barra lateral, contenido de la barra superior,
titulos, columnas de las tablas, textos de los avisos y estados visuales de los chips.

## Criterio de avance
No se inicia un modulo nuevo mientras el anterior tenga pruebas en rojo. Si una prueba
falla y la correccion es compleja, se detiene el avance y se informa, en lugar de
desactivar la prueba.
