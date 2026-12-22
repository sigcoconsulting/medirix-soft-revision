# M08. Traslados y cuarentena

## Alcance
Movimiento de existencias entre almacenes del sistema y gestion del producto retenido.

## Pantallas
`11_traslados.html` y `12_cuarentena.html`.

## Traslados
Mueven existencias entre almacenes conservando el control por lote. Generan dos movimientos
de kardex por linea, salida del almacen origen y entrada al almacen destino, ambos de clase
traslado y en la misma transaccion. El saldo institucional total no cambia.

Validan las reglas por tipo de almacen. Un traslado ordinario desde un almacen de
cuarentena esta prohibido.

Al haberse eliminado el almacen refrigerado, no existe validacion de compatibilidad entre
la condicion de conservacion del producto y el almacen de destino.

## Cuarentena
Pantalla con cuatro indicadores: referencias retenidas, unidades inmovilizadas, permanencia
promedio y liberados en el mes, todos calculados sobre datos reales.

Tabla de existencias retenidas con producto, categoria, lote, vencimiento, cantidad,
documento de origen, motivo de la retencion, dias de permanencia y las tres acciones
posibles.

El producto llega a cuarentena por dos vias: no conformidad tecnica en recepcion, o
traslado posterior por alerta sanitaria o recall del proveedor.

Destinos posibles: liberacion, que exige aprobacion del responsable tecnico por el mismo
mecanismo de la bandeja de pendientes; devolucion al proveedor, que genera movimiento de
salida de clase devolucion; y baja, que sigue el tramite de aprobacion dual.

Los almacenes de tipo cuarentena no permiten salida a consumo ni traslado ordinario.

## Criterios de aceptacion
1. Una salida a consumo desde cuarentena es rechazada.
2. Un traslado ordinario desde cuarentena hacia el almacen general es rechazado.
3. Liberar de cuarentena sin aprobacion del responsable tecnico es rechazado.
4. La liberacion aprobada mueve el producto al almacen general y lo deja despachable.
5. El traslado genera exactamente dos movimientos por linea y el saldo institucional total
   no cambia.

---

## NOTA DE IMPLEMENTACION. 2026-11-16. Lo construido en el Paso 13 y en que divergio de esta ficha

Anotada por Claude al cerrar el Paso 13, sobre decisiones expresas del propietario tomadas al abrir
el paso. No forma parte del contrato original de la ficha; la ficha de arriba se conserva tal como
estaba y esta seccion dice donde la construccion fue mas alla o se aparto de ella.

**Lo que se construyo.** Migraciones 0033 (valores nuevos de los enumerados `tipo_documento` y
`tipo_solicitud_aprobacion`), 0034 (columna `documento_linea.motivo_retencion`, su restriccion de
valores, el disparador que exige el motivo y el permiso `cuarentena/devolver`) y 0035 (vistas
`vw_cuarentena` y `vw_cuarentena_liberacion`). Funciones: `registrar_traslado` corregida,
`ejecutar_liberacion_cuarentena` (nucleo interno nuevo), `solicitar_liberacion_cuarentena`,
`registrar_devolucion_proveedor`, `decidir_solicitud` ampliada al tipo `liberacion_cuarentena`, y
`tipo_de_almacen_activo` como ayudante. Pantallas: `src/paginas/traslados/` y
`src/paginas/cuarentena/`.

**Divergencia 1. El traslado HACIA cuarentena se construyo, y la version anterior lo prohibia.** Esta
ficha dice que el producto llega a cuarentena por dos vias y que la segunda es un traslado posterior
por alerta sanitaria o recall. La funcion `registrar_traslado` escrita en el Paso 4 cerraba esa
segunda via: rechazaba cualquier traslado cuyo destino fuera un almacen de cuarentena. Era un defecto
-dejaba sin forma de retirar del inventario disponible un lote sobre el que llegaba una alerta- y se
corrigio. La ficha no cambia; lo que cambia es que ahora la ficha se cumple.

**Divergencia 2. Hay una tercera via de ingreso a cuarentena, implicita en esta ficha.** Al traslado
por alerta sanitaria y por recall se suma el traslado por REGISTRO SANITARIO NO VIGENTE, que es la
mitad del asunto P23 que estaba diferida a este modulo. Es uno de los cinco valores del motivo
acotado y no un caso especial de codigo.

**Divergencia 3. El motivo de la retencion es dato acotado y vive en la LINEA.** Esta ficha pide una
columna «Motivo de la retencion» en la tabla de cuarentena pero no dice de donde sale. Sale de
`documento_linea.motivo_retencion`, texto con restriccion de verificacion y cinco valores:
`no_conformidad_tecnica`, `alerta_sanitaria`, `recall_proveedor`, `registro_sanitario_no_vigente` y
`otro`. Esta en la linea y no en la cabecera porque una recepcion puede llevar unas lineas al almacen
general y otras a cuarentena. La justificacion escrita sigue siendo campo aparte y no la reemplaza.

**Divergencia 4. La liberacion es un tramite de dos pasos y tiene UNA SOLA VIA.** Esta ficha dice que
la liberacion «exige aprobacion del responsable tecnico por el mismo mecanismo de la bandeja de
pendientes», y asi se construyo: `solicitar_liberacion_cuarentena` crea la solicitud en
`solicitud_aprobacion` (la tabla de la migracion 0008, con el tipo nuevo `liberacion_cuarentena`) sin
tocar el inventario y dejando el lote bloqueado, y `decidir_solicitud` la aprueba o la rechaza; al
aprobar ejecuta el traslado y deja el lote despachable. La decision NO se toma en una bandeja
generica: se toma en una seccion de la propia pantalla de cuarentena, visible solo a quien tiene
`solicitudes/decidir`. La bandeja generica es del modulo M09.

La funcion `liberar_cuarentena`, que existia desde el Paso 4 y estaba abierta a la API, quedo CERRADA
a la API al cerrar el asunto P38: la via directa que permitia liberar en un solo paso, sin solicitud
y sin motivo escrito, ya no existe. Esa funcion sigue siendo la que escribe el documento y los dos
movimientos, pero solo la invoca `decidir_solicitud`, y conserva su propia verificacion del permiso
`cuarentena/liberar` como defensa en profundidad. Consecuencia practica al editar la matriz de
permisos: quien decide una liberacion necesita las dos facultades, `solicitudes/decidir` y
`cuarentena/liberar`. En la matriz por defecto el responsable tecnico tiene las dos.

**Quien solicita puede ser quien aprueba, y es correcto.** La regla exige la aprobacion DEL
RESPONSABLE TECNICO, no la de dos personas distintas: el responsable tecnico puede crear la solicitud
y decidirla el mismo. La aprobacion que si exige dos pasos de manos distintas es la de bajas y
ajustes (regla R13), que es otro tramite. Para que eso fuera posible sin romper aquella, la funcion
que crea la solicitud admite `solicitudes/crear` O BIEN `solicitudes/decidir`: no se le concedio al
responsable tecnico la accion `solicitudes/crear`, porque esa misma accion habilita
`solicitar_baja_o_ajuste` y le habria permitido crear y aprobar una BAJA el mismo. El encabezado de
`supabase/funciones/0020_solicitar_liberacion_cuarentena.sql` lo explica en detalle.

**Divergencia 5. El destino de la liberacion lo indica quien aprueba.** `solicitud_aprobacion` no
tiene columna de almacen destino y no se le agrego una. Quien solicita senala el lote retenido; quien
aprueba indica el almacen general al que vuelve, y la base valida que exista, este activo, sea de
tipo general y no sea otra cuarentena.

**Divergencia 6. La devolucion al proveedor lleva tipo de documento y serie de consecutivo propios.**
`documento.tipo = 'devolucion'` y consecutivo `DV-AAAA-NNNNNN`. La maqueta
`diseno/maqueta/11_traslados.html` dibuja la devolucion con un numero de la serie del traslado
(`TR-2026-000049`), pero eso es un ejemplo de maquetacion y no una decision de diseno: como los
consecutivos se llevan por tipo de documento, compartir el contador del traslado habria exigido un
caso especial dentro de `siguiente_consecutivo`. La cabecera de la devolucion deja `almacen_destino`
en nulo, que es la verdad: la mercancia sale de la institucion.

**Divergencia 7. La barrera de proveedor aprobado NO se aplica a la devolucion.** `registrar_recepcion`
rechaza recibir de un proveedor que no este aprobado (codigo MDP24, asunto P24). La devolucion no
hereda esa barrera, y es deliberado: a un proveedor se le devuelve mercancia precisamente cuando
quedo suspendido, de modo que heredarla dejaria la mercancia no conforme atrapada en la cuarentena
para siempre. El selector de proveedor de la pantalla ofrece, en consecuencia, todos los proveedores
del maestro con su estado de vigencia a la vista.

**Divergencia 8. El lote vencido se puede trasladar, pero solo a cuarentena.** Esta ficha no lo
menciona. Trasladar un lote vencido hacia un almacen general o un subalmacen de area es distribucion
y lo prohibe la regla innegociable 3 (codigo MDR03); hacia cuarentena si se admite, porque es
retirarlo del inventario disponible, que es lo que esa regla persigue. Un lote vencido que esta en
cuarentena se puede devolver al proveedor y se podra dar de baja, pero no liberar: liberarlo lo
dejaria despachable.

**Divergencia 9. La baja desde cuarentena NO se construyo.** La tabla muestra la accion, como pide
esta ficha, pero ACTIVA y no inactiva: al pulsarla abre un aviso que explica que el tramite de
aprobacion dual se habilita en el modulo de bajas y ajustes (M09, Paso 14) y cuales son, mientras
tanto, las dos salidas disponibles. Se eligio asi en lugar de un control apagado porque un boton
inactivo sin explicacion no le dice nada al operario, y la pregunta que se hace al ver un producto
retenido es precisamente por que no puede darlo de baja. No invoca ninguna funcion de la base.
Anotado como asunto P37.

**Divergencia 11. El motivo ESCRITO del traslado es opcional; el motivo ACOTADO de la retencion es
obligatorio. Decision del propietario, tomada al cerrar el paso.** La maqueta `11_traslados.html`
dibuja un unico campo «Motivo» con asterisco de obligatorio y como selector de valores. Lo construido
reparte esa casilla en dos datos distintos, con exigencias distintas:

El motivo ESCRITO de la cabecera (`documento.justificacion`) queda OPCIONAL y como texto libre para
los traslados ordinarios entre almacenes operativos. El razonamiento del propietario: un texto libre
obligatorio en cada reposicion rutinaria produce entradas sin contenido -«traslado», «reposicion»,
un punto- que no sirven a ningun auditor y que solo entrenan al operario a rellenar por rellenar.
Texto libre, y no selector, porque el numeral 8 prohibe cablear listas de valores en el codigo.

El motivo ACOTADO de la linea (`documento_linea.motivo_retencion`) es OBLIGATORIO cuando el almacen
de destino es de tipo cuarentena, y lo exige la base por dos caminos independientes:
`registrar_traslado` lo rechaza con `MDVAL` antes de escribir nada, y el disparador
`trg_validar_motivo_retencion_linea` (migracion 0034) lo rechaza tambien con `MDVAL` en la insercion,
de modo que ninguna ruta de escritura -ni una funcion nueva mal escrita- puede dejar existencia
retenida sin causa declarada. Lo demuestran, desde fuera de la interfaz, las pruebas M08-2 (por la
funcion) y M08-3 (por el disparador, escribiendo como `postgres`).

Es el mismo criterio con que se resolvio el asunto P34: el movimiento que importa para una auditoria
lleva su motivo como DATO ACOTADO, consultable y agrupable, y no como frase que alguien tendria que
interpretar. En la pantalla, en consecuencia, el campo de motivo escrito no se marca como
obligatorio y el selector de motivo acotado si, y solo aparece cuando el destino es cuarentena.

**Divergencia 10. La cuarentena no es un estado almacenado.** Esta ficha habla de «producto retenido»
sin decir donde vive esa condicion. No vive en ninguna parte: la existencia retenida ES la existencia
cuyo almacen es de tipo cuarentena, y la pantalla la lee de `vw_cuarentena`, que deriva de `vw_saldo`.
No hay tabla, columna, bandera ni cache de cuarentena, ni se vuelve a sumar el kardex para calcular
la cantidad retenida (regla innegociable 7).

**Precision sobre los cuatro indicadores.** Los cuatro se calculan sobre datos reales, como pide esta
ficha. Dos de ellos dependen de la fecha y ese calculo lo hace la BASE con la zona horaria declarada
en la tabla parametro, no el navegador: los dias de permanencia los entrega `vw_cuarentena` ya
calculados, y la pertenencia de cada liberacion al mes en curso la decide `vw_cuarentena_liberacion`.
La permanencia se cuenta desde la PRIMERA entrada del lote al almacen de cuarentena. El indicador de
liberados cuenta liberaciones realmente ejecutadas, por cualquier ruta, y no solicitudes aprobadas.
