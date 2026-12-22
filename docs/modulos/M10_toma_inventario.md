# M10. Toma de inventario fisico

## Alcance
Arqueo por almacen con generacion automatica de los ajustes que igualan la existencia real.

## Pantalla
`13_toma_inventario.html`.

## Comportamiento
Crea una toma por almacen y congela una fotografia del saldo teorico al iniciarla. Esa
fotografia se almacena en las lineas de la toma y no cambia aunque haya movimientos
posteriores, porque es la base contra la cual se compara el conteo.

Captura del conteo fisico producto por producto y lote por lote, con calculo automatico de
la diferencia y clasificacion de cada linea en sin diferencia, faltante, sobrante o
pendiente de conteo.

Debe advertir cuando existan movimientos registrados en ese almacen durante la toma,
indicando que documentos ingresaron y permitiendo revisarlos antes de grabar, para evitar
ajustes sobre una base desactualizada.

Permite imprimir una hoja de conteo para el trabajo en piso.

Al grabar, en una sola transaccion: cierra la toma, le asigna consecutivo propio y genera
los movimientos de ajuste que igualan la existencia real al conteo fisico. Las lineas sin
diferencia no generan ningun movimiento. Estos ajustes no requieren aprobacion dual.

> NOTA DE IMPLEMENTACION. 2026-10-19 (anotacion de Claude, aprobada por el propietario; no
> forma parte del contrato original). Separacion de facultades pendiente para cuando se
> construya este modulo. Hoy la matriz de permisos (`supabase/semillas/0002_permisos.sql`)
> tiene una sola accion para este modulo, `toma_inventario/crear`, concedida al auxiliar y al
> lider de almacen. Pero este modulo hace dos cosas de peso distinto: capturar el conteo
> fisico, que es trabajo de piso del auxiliar, y grabar (cerrar) la toma, que en una sola
> transaccion genera los movimientos de ajuste que modifican el inventario sin aprobacion dual.
> Dejar ambas bajo una misma accion significa que quien captura es tambien quien ajusta. Al
> construir el modulo hay que separar dos acciones: `crear` (capturar el conteo, auxiliar) y
> una accion de cierre, por ejemplo `cerrar` (grabar la toma y disparar los ajustes, facultad
> del lider de almacen). La funcion de base que cierra la toma debe verificar esa accion de
> cierre, no `crear`. Razon: aprobar o avalar un ajuste al inventario y capturar el conteo son
> responsabilidades distintas, y el numeral 19 asigna al lider la aprobacion de la toma fisica,
> no su ejecucion.

## Criterios de aceptacion
1. El saldo teorico queda congelado al iniciar y no cambia aunque se registren movimientos.
2. Si hay movimientos durante la toma, la pantalla lo advierte antes de permitir grabar.
3. Al grabar, el saldo del sistema queda exactamente igual al conteo fisico registrado.
4. Las lineas sin diferencia no generan movimiento alguno.
5. Los ajustes generados aparecen en el kardex identificados como provenientes de la toma.

---

## Divergencias entre esta ficha y lo construido

> NOTA DE IMPLEMENTACION. 2026-11-20, Paso 15. Esta seccion la agrega Claude al cerrar el modulo y no
> forma parte de la ficha original. Registra en que se aparto lo construido de lo escrito arriba, con
> la razon de cada caso. Las decisiones de fondo las ratifico el propietario y quedan en
> `docs/13_asuntos_pendientes.md`, seccion del Paso 15.

**Tres estados y no dos.** La ficha describe el ciclo como iniciar y grabar. Se agrego **cancelada**,
con motivo obligatorio y sin longitud minima. La razon es la regla innegociable 5: nada se borra. Una
toma que se abandona -el almacen se ocupo, el conteo no se termino- tiene que quedar visible con su
justificacion, porque un auditor que pregunte por que no hay arqueo de marzo tiene derecho a
encontrar la respuesta escrita. Sin motivo minimo porque una cancelacion no es una baja y exigir
ciento veinte caracteres solo produce relleno. Lo demuestra M10-14.

**Una toma cancelada no consume numeracion.** No estaba en la ficha y es consecuencia del punto
anterior: el consecutivo de la serie TI- se toma al GRABAR y no al iniciar, de modo que una toma
abierta no tiene documento y una cancelada no deja hueco en la serie. Lo demuestra M10-18.

**El criterio 2 se cumple en la base y no solo en la pantalla.** La ficha dice que «la pantalla lo
advierte antes de permitir grabar». Eso es el numeral 5 del CLAUDE.md -comodidad- y no una barrera: la
pantalla avisa, pero quien impide grabar es la base, con el codigo **MDTOM** y una marca de agua POR
LINEA. La diferencia importa porque la deteccion por cabecera no alcanza: un movimiento ocurrido
ENTRE la fotografia y el conteo de una linea no invalida ese conteo -el operario conto despues-,
mientras uno ocurrido DESPUES del conteo si. Se compara por identificador de movimiento y no por
marca de tiempo. MDTOM es codigo nuevo de este paso y no un MDVAL mas, porque el mensaje tiene que
poder decir «vuelva al estante y recuente» y no «corrija el dato».

**El criterio 3 se mide contra el saldo vigente y no contra la fotografia.** La ficha dice que el
saldo queda igual al conteo, y asi es; lo que la ficha no dice es contra que se calcula el ajuste. Se
calcula como conteo menos saldo VIGENTE al grabar, que es la unica forma de que el saldo final sea
exactamente el conteo si algo se movio durante la toma. De ahi se desprende que la diferencia que el
operario firma -medida contra la fotografia, como pide el criterio 1- y el ajuste que la base escribe
pueden no coincidir, y la pantalla lo advierte linea por linea sin impedir el grabado.

**Cinco rechazos al grabar y no uno.** La ficha solo anticipa el de los movimientos durante la toma.
Se rechaza tambien: con lineas pendientes de conteo (el cero es un conteo valido y distinto de
pendiente), con toma sin lineas, con un balde bloqueado por una solicitud de aprobacion pendiente
(MDBLQ, para que el ajuste del conteo y la decision de la solicitud no se pisen sobre la misma
existencia) y con un sobrante sobre un balde sin historia viva en el kardex o sin fecha de
vencimiento (porque un lote que nunca entro naceria sin fecha y quedaria fuera del bloqueo automatico
por vencimiento, regla innegociable 3).

**Dos acciones de permiso y no una.** Cierra el asunto P6. `toma_inventario/crear` captura -registrar
el conteo y agregar una linea- y `toma_inventario/cerrar` decide -iniciar, cancelar y grabar-, porque
grabar genera ajustes que modifican el inventario sin aprobacion dual. No se exige que quien cuenta y
quien graba sean personas distintas: el soporte es la hoja de conteo firmada.

**Sin aprobacion dual, y la ficha no lo decia.** Los ajustes de la toma no crean solicitud y no pasan
por la bandeja de aprobaciones. La excepcion a la regla R13 se sostiene en el soporte documental: la
toma queda como documento con consecutivo propio, responsable, fecha y detalle de diferencias, y en el
kardex sus movimientos se distinguen de un ajuste aprobado por el TIPO del documento, no por la clase.
Lo demuestra M10-7.

**La hoja de conteo es ciega.** No estaba en la ficha. No imprime el saldo del sistema, para que el
conteo sea una medicion independiente y no una lista de verificacion. Imprime N/A -y no una raya- en
el vencimiento del insumo, porque esa categoria no lleva fecha por su naturaleza y una raya se leeria
como dato faltante.

## Evidencia de los cinco criterios de aceptacion

| Criterio | Evidencia |
|---|---|
| 1. El saldo teorico queda congelado al iniciar y no cambia | M10-1 (banco), y el recorrido manual del almacen 01 con nueve referencias |
| 2. Los movimientos durante la toma se advierten antes de grabar | M10-2 (MDTOM nombra la linea y el documento, y tras recontar se graba), mas el aviso y la marca «Exige reconteo» en pantalla |
| 3. Al grabar, el saldo queda exactamente igual al conteo | M10-3, M10-4 y M10-5 (faltante, sobrante y conteo cero) |
| 4. Las lineas sin diferencia no generan movimiento | M10-6 (dos lineas, una sin diferencia: un solo movimiento y una sola linea de detalle) |
| 5. Los ajustes aparecen en el kardex identificados como de la toma | M10-7 (dos movimientos de clase ajuste con tipo de documento distinto, y la toma alcanzable desde el documento) |

Los criterios 3, 4 y 5 NO se recorrieron en pantalla, por decision del propietario: quedan
demostrados por las pruebas del banco en las tres corridas. Se dice de frente porque una prueba de
base y un recorrido en pantalla no demuestran lo mismo.
