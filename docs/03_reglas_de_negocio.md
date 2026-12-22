# Reglas de negocio

Cada regla indica donde se impone. "Base" significa restriccion de verificacion o politica
de seguridad en PostgreSQL. "Funcion" significa dentro de una funcion de base de datos.
"Interfaz" significa en el cliente, siempre como comodidad y nunca como unica barrera.

---

## R1. Campos obligatorios por categoria

Ningun producto ingresa al inventario sin la totalidad de campos obligatorios de su
categoria. Detalle en `04_matriz_aplicabilidad.md`.

Se impone en: base, mediante restricciones de verificacion en la tabla de productos;
funcion, al validar las lineas de una recepcion; interfaz, deshabilitando los campos no
aplicables con el rotulo NO APLICA.

Mensaje: "Falta el campo obligatorio Principio activo para la categoria Medicamento.
Complete el campo para continuar."

## R2. Factura obligatoria en recepcion

Toda recepcion exige factura, sin excepcion. No hay parametro que lo desactive.

Se impone en: base, mediante restriccion de verificacion; funcion; interfaz.

## R3. Bloqueo automatico por vencimiento

Si la fecha de vencimiento del lote es igual o anterior a la fecha actual del servidor, el
sistema bloquea la dispensacion, distribucion o administracion de ese lote.

El bloqueo se evalua contra la fecha del servidor en el momento de la operacion, no contra
un campo almacenado que podria quedar desactualizado.

Se impone en: funcion de salida y de traslado; interfaz, donde el lote aparece listado
como no seleccionable con su motivo.

Mensaje: "El lote CF-33125 vencio el 21/11/2026 y no puede despacharse. Solicite la baja
correspondiente."

> NOTA DE IMPLEMENTACION (precision de esta regla, no cambio de ella). 2026-11-03. Paso 11, kardex.
> "La fecha actual del servidor" se entiende como la fecha de calendario en la zona horaria DE LA
> INSTITUCION, calculada con la funcion `hoy_institucional()` sobre el reloj del servidor. El reloj
> sigue siendo el de la base, como exige R4: lo que se declara es con cual calendario se lee ese
> reloj. La precision es necesaria porque la zona del servidor de base de datos no es la de la
> institucion -en un proyecto recien creado es UTC, cinco horas adelante de Colombia-, de modo que
> leer el reloj con el calendario del servidor bloquearia el lote que vence hoy desde las siete de la
> noche de ayer, cinco horas antes de lo debido. La zona se declara como parametro de configuracion
> (`zona_horaria`), viaja con el despliegue del cliente y queda a la vista en la pantalla de
> configuracion. Lo mismo rige para R6 (el lote propuesto por vencimiento mas proximo) y para R16 (el
> plazo de anulacion), que tambien comparan contra "hoy". Detalle en `docs/13_asuntos_pendientes.md`,
> asunto P27.

## R4. Marca temporal y responsable

Todo movimiento registra fecha y hora tomadas del reloj de la base de datos y el usuario
responsable. La hora del equipo cliente no se usa para nada.

Se impone en: base, con valor por defecto `now()`; funcion, que ignora cualquier marca
temporal que llegue del cliente.

Distincion obligatoria: `fecha_documento` es la fecha del hecho y puede ser anterior a la
actual. `fecha_registro` es cuando se grabo y la fija el servidor.

## R5. Inmutabilidad del historico

Ningun registro grabado se borra. Las correcciones se hacen por anulacion o por ajuste,
quedando ambos registros visibles.

Se impone en: base, mediante politicas de seguridad que prohiben eliminar y actualizar
filas de movimiento_kardex para todos los roles, incluido el superadministrador.

## R6. Primero en vencer, primero en salir

Los despachos exigen por defecto la salida del lote con fecha de vencimiento mas proxima.
Se admite excepcion solo con justificacion registrada.

Se impone en: funcion, que exige el campo de justificacion cuando el lote elegido no es el
propuesto; interfaz, que preselecciona el lote correcto.

## R7. Saldo calculado, nunca almacenado

Ningun saldo se almacena como campo editable. Se calcula sumando movimientos por lote y
por almacen. El kardex es reconstruible a cualquier fecha.

Se impone en: modelo de datos. No existe columna de saldo en ninguna tabla.

## R8. Prohibicion de saldo negativo

No se permiten saldos negativos bajo ninguna operacion.

Se impone en: funcion, calculando el saldo vigente con bloqueo de fila dentro de la
transaccion, antes de insertar el movimiento de salida.

Mensaje: "El saldo disponible del lote TG-9902 en el almacen 01 es de 400 unidades. No es
posible despachar 450."

## R9. Inventario sin valorizacion

No se captura valor unitario ni se valoriza el inventario en montos economicos. Ningun
indicador del tablero es monetario.

## R10. Afectacion del inventario al grabar

El inventario se afecta en el momento de grabar la recepcion, que es cuando el acta pasa a
estado cerrada, porque la mercancia ya esta fisicamente en el almacen. Los lotes quedan
disponibles de inmediato.

No existe estado intermedio de pendiente de aprobacion tecnica, porque el MVP no tiene
circuito de firma electronica. La validacion formal se materializa mediante firma fisica
sobre el acta impresa.

## R11. No conformidad tecnica

El producto que no cumple la verificacion tecnica ingresa al almacen de cuarentena y no al
almacen general, quedando bloqueado para consumo hasta su liberacion, devolucion al
proveedor o baja.

Se impone en: funcion, al calcular `almacen_destino` de la linea en funcion de
`cumple_tecnica`.

## R12. Reglas por tipo de almacen

| Tipo | Permite |
|---|---|
| general | recepcion, salida a consumo, traslado, ajuste, baja |
| subalmacen_area | recibe por traslado, despacha a consumo del area |
| cuarentena | solo devolucion al proveedor o baja. No permite salida a consumo ni traslado ordinario |

Se impone en: funcion de salida y de traslado.

## R13. Aprobacion dual de bajas y ajustes

Las bajas y los ajustes requieren un tramite de dos pasos.

El auxiliar registra la solicitud con producto, lote, almacen, cantidad y un motivo escrito
obligatorio cuya longitud minima es parametrizable. La solicitud queda en estado pendiente
y no afecta el inventario.

Mientras la solicitud esta pendiente, el lote queda bloqueado para despacho.

Solo el responsable tecnico y el superadministrador pueden aprobar o rechazar, leyendo el
motivo escrito. Al aprobar se genera el movimiento y el lote se libera. Al rechazar se
registra el motivo del rechazo, el lote se libera y la solicitud queda archivada.

Toda solicitud, aprobada o rechazada, queda registrada de forma permanente.

Excepcion: los ajustes originados en una toma de inventario no requieren aprobacion
adicional, porque el conteo fisico es el soporte documental y la toma queda registrada
como documento con consecutivo propio.

Se impone en: funcion de solicitud, funcion de decision y politicas de seguridad que
restringen quien puede ejecutar la funcion de decision.

## R14. Cantidad recibida menor a la solicitada

Si la cantidad recibida es menor a la solicitada, el acta impresa incluye un recuadro de
observacion que indica el faltante y el numero de la orden de pedido, y la orden permanece
abierta con saldo pendiente hasta completarse o cerrarse manualmente con justificacion.

## R15. Entrega parcial

Si la existencia es insuficiente en una salida, se registra lo entregado, se calcula la
diferencia y la solicitud queda en estado parcial. Las entregas pueden ser fraccionadas
respecto de la presentacion comercial segun el factor de conversion del producto.

No se contemplan devoluciones de producto ya despachado a consumo. Si se contempla la
devolucion al proveedor, que se origina en cuarentena o en rechazo de recepcion.

## R16. Anulacion

La anulacion de un documento cerrado la ejecuta unicamente el superadministrador, con
justificacion obligatoria, y procede solo mientras ninguno de los lotes involucrados haya
tenido movimiento posterior. Si ya hubo movimientos, la anulacion queda bloqueada y la
correccion se hace por ajuste con aprobacion.

El plazo maximo para anular es de treinta dias calendario, parametrizable.

La anulacion no borra nada: genera un documento de anulacion con consecutivo propio y los
movimientos de reversion correspondientes.

## R17. Semaforizacion de vencimientos

Parametrizacion por defecto, ajustable desde configuracion sin tocar el codigo:

| Estado | Criterio | Color |
|---|---|---|
| verde | vencimiento superior a seis meses | 2E7D32 |
| amarillo | vencimiento entre tres y seis meses | B26A00 |
| rojo | vencimiento inferior a tres meses | C0362C |
| negro | producto vencido, ademas bloqueado | 2B3138 |
| sin vencimiento | categoria insumo, sin fecha | gris, no participa de la escala |

> **NOTA DE IMPLEMENTACION. 2026-10-17. Paso 2, revision del paquete de contexto.**
> Los dos parrafos siguientes los redacto Claude Code; no formaban parte del texto original
> del paquete. El propietario aprobo expresamente su contenido: que los limites de la escala
> pertenezcan al estado mas urgente, de modo que a los seis meses exactos el lote es amarillo
> y a los tres meses exactos es rojo, y que esta regla prevalezca sobre el texto del Paso 7
> de la guia de prompts, que asignaba el limite al estado menos urgente. Se marca para dejar
> constancia de que la precision de limites y la discrepancia con la guia se resolvieron en
> esta revision y no venian en el contrato original.

Precision de limites, para que cada vencimiento caiga en un unico estado. Sea `faltan` el
tiempo que resta hasta el vencimiento segun la fecha del servidor. Es verde si `faltan` es
mayor que el umbral verde; amarillo si es mayor que el umbral amarillo y menor o igual al
umbral verde; rojo si es mayor que cero y menor o igual al umbral amarillo; negro si el
lote ya vencio. Los limites pertenecen al estado mas urgente: a los seis meses exactos es
amarillo y a los tres meses exactos es rojo. Los umbrales son los parametros de
configuracion, no valores cableados.

Discrepancia con la guia de prompts. El Paso 7 de `MEDIRIX-Soft-Guia-de-prompts-MVP.pdf`
pide pruebas que demuestren que, literalmente, "exactamente a 6 meses cae en verde y a 3
meses en amarillo", es decir asigna el limite al estado menos urgente. La regla vigente,
fijada arriba y aprobada por el propietario, asigna el limite al estado mas urgente: a los
seis meses exactos amarillo y a los tres meses exactos rojo. Prevalece esta regla; la guia
quedo desactualizada en ese punto. El PDF de la guia no se edita porque es material de
referencia; esta nota deja constancia del conflicto para que la funcion `calcularSemaforo` y
sus pruebas se escriban segun esta regla y no segun el texto del Paso 7.

No se emplea naranja ni ningun otro color en esta escala. El estado nunca se comunica solo
con color: siempre se acompana de texto e icono.

## R18. Inventario inicial

Se carga producto por producto, como si fuera una recepcion, utilizando el proveedor
interno que representa a la propia IPS y la orden numero cero. El documento de apertura
queda identificado en el kardex mediante `clase = 'apertura'`.

Debe ofrecerse ademas una carga masiva desde plantilla de hoja de calculo que aplique
exactamente las mismas validaciones, rechace el archivo completo si una sola fila incumple
y genere el mismo documento de apertura.

## R19. Advertencia por historico insuficiente

Cuando el historico sea inferior a tres meses, el sistema debe advertir que el indicador de
rotacion no es confiable en lugar de mostrar cifras enganosas.

## R20. Recepcion con fecha anterior

Se permite registrar recepciones con fecha anterior a la actual, sin cierre de periodo que
lo bloquee, distinguiendo siempre fecha del documento y fecha de registro.

> NOTA DE IMPLEMENTACION (regla agregada por instruccion del propietario, no estaba en la
> enumeracion original). 2026-11-03. Paso 11, kardex. **Un lote, un vencimiento.** Un lote lo define
> el fabricante y lleva una sola fecha de vencimiento, impresa en el empaque. Por lo tanto, si el
> producto y el lote que trae una linea de recepcion ya figuran en el kardex con otra fecha de
> vencimiento, la recepcion se rechaza completa, con el codigo `MDLOT` y con un mensaje que nombra la
> fecha ya registrada y la que trae la linea, para que el operario sepa si se equivoco al escribir o
> si el proveedor le entrego un lote distinto; en ese segundo caso el lote distinto se recibe con su
> propio numero de lote. La comparacion ignora los movimientos de documentos anulados y los de
> reversion: corregir una fecha mal digitada se hace por anulacion (regla innegociable 5) y el error
> que se corrige no puede bloquear su propia correccion. Se impone en: funcion de recepcion;
> interfaz, que muestra el mensaje de la base tal como viene. Detalle en
> `docs/13_asuntos_pendientes.md`, asunto P30.
