# M11. Tablero de indicadores y exportacion de datos

## Alcance
Cuatro bloques de indicadores sin valores monetarios, y descarga de la totalidad de los
datos para custodia de la institucion.

## Pantallas
`02_dashboard.html` y `22_respaldo.html`.

## Tablero
Se construye al final porque consume datos de todos los modulos anteriores.

Ningun indicador expresa valores monetarios, porque el inventario no se valoriza. Si
aparece una formula que requiera valor unitario, no se implementa y se informa.

Filtros por periodo, area, almacen y categoria, aplicados de forma consistente a los cuatro
bloques. Exportacion a Excel de cada bloque.

Bloque de alertas accionables, en una sola tabla ordenada por criticidad: lotes vencidos
con existencia, productos proximos a vencer ordenados por dias restantes con la
semaforizacion correspondiente, productos por debajo del stock minimo, existencias
retenidas en cuarentena, solicitudes de baja o de ajuste pendientes de aprobacion, y
solicitudes de area con saldo pendiente. Cada fila lleva una accion sugerida que enlaza con
la pantalla que resuelve esa alerta. Una alerta sin accion es ruido y no se muestra.

Bloque de existencias y composicion: referencias activas y unidades en stock, distribucion
por categoria, por almacen y por rango de vencimiento, e inventario inmovilizado definido
como ausencia de salidas durante los dias del parametro correspondiente.

Bloque de rotacion y consumo: consumo promedio por producto y periodo, cobertura en dias
calculada como saldo sobre consumo promedio diario, top de mayor y menor rotacion, consumo
por area y tendencia mensual. Cuando el historico sea inferior a tres meses, debe mostrarse
la advertencia de que el indicador no es confiable. Esa advertencia es obligatoria y se
implementa aunque haya datos suficientes en el entorno de prueba.

Bloque de desempeno del proceso: unidades dadas de baja por vencimiento o deterioro,
porcentaje de perdida sobre existencia promedio, nivel de servicio del almacen como
cantidad entregada sobre solicitada, tiempo entre orden de pedido y recepcion, cumplimiento
del proveedor en cantidad y oportunidad, y numero de actas con no conformidad discriminando
administrativa o tecnica.

El encabezado muestra la fecha de la ultima exportacion y alerta si transcurren mas dias de
los del parametro sin ninguna.

Las consultas se resuelven con agregacion en la base de datos. No se traen todos los
movimientos al navegador para sumarlos alli.

## Exportacion de datos
Dos capas de proteccion.

La primera es el respaldo automatico diario de la base de datos, administrado por el
proveedor del servicio en el plan de pago. Es la proteccion principal y no requiere
intervencion de ningun usuario. Su verificacion es parte de la puesta en marcha.

La segunda es un boton de exportacion, disponible para el superadministrador y el lider de
almacen, que descarga la totalidad de los datos en formato abierto y legible, con un
manifiesto que contiene fecha y hora, usuario y conteo de registros por tabla.

Queda descartado Excel como formato de ese archivo, aunque si se admite la exportacion a
Excel de consultas particulares como el kardex.

Debe existir el procedimiento inverso de carga del archivo en un despliegue vacio, probado
al menos una vez antes de poner el sistema en operacion real.

## Criterios de aceptacion
1. Ningun indicador devuelve un campo monetario. **CUMPLIDO en el Paso 17A.** Una prueba del banco
   revisa el nombre y el tipo de cada columna que devuelven las funciones del tablero.
2. Con menos de tres meses de historico, la seccion de rotacion muestra la advertencia. **CUMPLIDO en el
   Paso 17A.**
3. Cada alerta accionable enlaza con la pantalla que la resuelve. **CUMPLIDO en el Paso 17A**, y el
   propietario lo reviso en pantalla.
4. Los filtros aplican a los cuatro bloques. **CUMPLIDO en el Paso 17A**; cuando un filtro no aplica a un
   bloque, este lo dice con un aviso.
5. El archivo exportado se carga en un despliegue vacio y reproduce el conteo de registros. **CUMPLIDO
   en el Paso 17B, en desarrollo**: `interno.cargar_exportacion` y `npm run bd:cargar-exportacion`, con
   la ida y vuelta demostrada por la prueba M11-32 del banco y por el simulacro de restauracion que el
   propietario ejecuto el 27/11/2026: exporto 166 registros en 24 tablas con version de esquema 0046,
   reconstruyo la base con `bd:reiniciar` y `bd:aplicar-seguridad` sin `bd:usuarios-dev`, cargo el
   archivo con conteo esperado igual al cargado en las 24 tablas (CARGA EXITOSA), y las pruebas dieron
   241 de 241; las cinco cifras del tablero eran identicas antes y despues. **Reserva:** el simulacro se
   hizo en el mismo proyecto, donde las identidades de autenticacion seguian existiendo. Para un proyecto
   nuevo el criterio NO se da por cumplido hasta resolver el asunto P54 de `docs/13` (Paso 18).
6. El tablero alerta cuando transcurren mas dias de los del parametro sin exportacion. **CUMPLIDO en el
   Paso 17A** el encabezado y la alerta, con el parametro `dias_alerta_sin_exportar`, y **CUMPLIDO en
   el Paso 17B** su alimentacion: la fecha de la ultima exportacion la graba la exportacion total
   (`exportar_datos`), unica puerta de escritura en `exportacion`, y el simulacro comprobo que el
   historial la conserva. El encabezado enlaza a «Exportar datos» para quien tiene el permiso.

## Estado tras el Paso 17A

> NOTA DE IMPLEMENTACION. Seccion agregada por Claude el 2026-11-26; el texto de arriba es el contrato
> original y no se modifico.

**Cumplido en el Paso 17A: el tablero.** Los cuatro bloques con sus filtros, el bloque de alertas
accionables, el encabezado de respaldo y la exportacion a Excel por bloque, resueltos con nueve funciones
de lectura de la base (migraciones 0044 a 0046). Decisiones del paso: el nivel de servicio y el
cumplimiento del proveedor se miden en lineas; la existencia se desglosa por unidad base y no se suman
unidades distintas; el stock minimo se compara con la existencia disponible de toda la institucion, sin
cuarentena ni lotes vencidos, igual para todo usuario, y la alerta solo la ve quien tiene
`ordenes/crear`. Detalle en `docs/13_asuntos_pendientes.md`, seccion del Paso 17A.

**Pendiente expresamente para el Paso 17B:**
- La exportacion total de los datos en formato abierto, con el manifiesto de fecha y hora, usuario y
  conteo de registros por tabla (seccion «Exportacion de datos» de esta ficha).
- El historial de exportaciones, del que el encabezado del tablero toma la fecha de la ultima.
- El procedimiento inverso de carga del archivo, probado en un despliegue vacio antes de la operacion
  real (criterio 5).

## Estado tras el Paso 17B

> NOTA DE IMPLEMENTACION. Seccion agregada por Claude el 2026-11-27; el texto de arriba es el contrato
> original y no se modifico.

**Cumplido en el Paso 17B: la exportacion total, el historial y la carga inversa**, con 241 de 241
pruebas de base en verde en las tres corridas (actualizacion, reconstruccion y robustez con `bd:demo`) y
el simulacro de restauracion del 27/11/2026 descrito en el criterio 5. Los seis criterios de aceptacion
estan cumplidos en desarrollo. Queda abierto el asunto P54 -la carga inversa en un proyecto nuevo exige
recrear antes las identidades de autenticacion con su mismo identificador- que se resuelve en el Paso 18,
de prioridad alta y previo a la operacion real. Detalle en `docs/13_asuntos_pendientes.md`, seccion del
Paso 17B.
