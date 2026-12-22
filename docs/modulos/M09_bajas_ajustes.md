# M09. Bajas y ajustes con aprobacion dual

## Alcance
Correcciones del inventario sujetas a un tramite de dos pasos que reemplaza el circuito de
firma electronica.

## Pantallas
`19_bajas_ajustes.html` para solicitar, `06_aprobaciones.html` y `07_aprobar_baja.html`
para decidir.

## Por que existe este tramite
La baja y el ajuste son las unicas operaciones que modifican el saldo sin un hecho fisico
documentado por un tercero. Sin control serian la funcion de cuadrar el inventario a mano,
que es precisamente lo que hace inauditable la hoja de calculo que este sistema reemplaza.

## Paso 1. Solicitud
El auxiliar de almacen registra la solicitud indicando tipo, producto, lote, almacen,
cantidad y un motivo escrito obligatorio en texto libre, con longitud minima parametrizable.
Ese texto es lo que el aprobador leera para decidir, de modo que la interfaz debe indicarlo
expresamente debajo del campo.

La solicitud obtiene consecutivo propio, SB para bajas y SA para ajustes, y queda en estado
pendiente. El inventario no se afecta.

Mientras la solicitud esta pendiente, el lote involucrado queda bloqueado para despacho,
porque un producto que se propone dar de baja por deterioro no debe poder entregarse a un
area en el intervalo. Ese bloqueo se evalua consultando la tabla de solicitudes, no
almacenando un indicador en otro lugar.

## Paso 2. Decision
Unicamente el responsable tecnico y el superadministrador pueden aprobar o rechazar, desde
la bandeja de pendientes, que muestra el motivo escrito por el solicitante junto al detalle
de la solicitud y al estado del lote.

Al aprobar, la funcion de base de datos genera el documento de baja o de ajuste con su
consecutivo, escribe el movimiento correspondiente en el kardex y libera el bloqueo del
lote.

Al rechazar, se registra el motivo del rechazo, el lote se libera sin afectar la existencia
y la solicitud queda archivada y visible en el historico.

Toda solicitud, aprobada o rechazada, queda registrada de forma permanente con su motivo,
su decision, el usuario que decidio y la marca temporal del servidor.

## Excepcion
Los ajustes originados en una toma de inventario no requieren esta aprobacion, porque el
conteo fisico es el soporte documental y la toma queda registrada como documento con
consecutivo propio, responsable, fecha y detalle de diferencias.

## Anulacion de documentos
La anulacion de un documento cerrado la ejecuta unicamente el superadministrador, con
justificacion obligatoria, y procede solo mientras ningun lote involucrado haya tenido
movimiento posterior. Si ya hubo movimientos, la anulacion queda bloqueada y el mensaje
debe explicar por que y que hacer en su lugar.

El plazo maximo es de treinta dias calendario, parametrizable.

La anulacion no borra nada: genera un documento de anulacion con consecutivo propio y los
movimientos de reversion correspondientes.

> NOTA DE IMPLEMENTACION (no forma parte del contrato original). El criterio "movimiento
> posterior" que bloquea la anulacion se mide por el identificador de insercion del
> movimiento (la columna `id`, una secuencia estrictamente creciente que refleja el orden
> real en que se grabaron las filas), no por su marca de tiempo. La marca de tiempo toma el
> reloj de la base al abrir la transaccion y es constante durante toda ella: dos movimientos
> grabados en una misma operacion comparten marca de tiempo y no podrian distinguirse por
> ese campo. El `id`, en cambio, nunca empata. Asi la deteccion de un movimiento posterior
> en el mismo balde (producto, lote, almacen) es exacta aun cuando varios movimientos
> compartan el mismo instante. La funcion compara contra el ultimo `id` que el documento
> original dejo en cada balde.

## Criterios de aceptacion
1. Una solicitud sin motivo, o con motivo mas corto que el minimo parametrizado, es
   rechazada.
2. Una solicitud pendiente bloquea el lote para despacho.
3. Un auxiliar que intenta aprobar recibe error de permiso.
4. Aprobar genera el movimiento y libera el bloqueo.
5. Rechazar libera el bloqueo sin afectar el saldo.
6. Un ajuste de toma de inventario no requiere aprobacion.
7. Anular un documento cuyo lote ya tuvo salida posterior es rechazado con un mensaje que
   explica la alternativa.
8. Despues de anular, los movimientos originales siguen existiendo junto a los de
   reversion.

## NOTA DE IMPLEMENTACION. 2026-11-18. Lo construido en el Paso 14 y en que divergio de esta ficha

Esta seccion la escribio Claude al cerrar el paso y no forma parte del contrato original de la
ficha. Deja constancia de lo construido y, sobre todo, de donde el sistema construido NO dice lo
mismo que esta ficha, para que nadie tenga que deducirlo leyendo el codigo. Cada divergencia indica
de quien fue la decision.

**Divergencia 1. El bloqueo del lote se evalua consultando la tabla de solicitudes, pero la PANTALLA
no puede consultarla, y esa distincion es la que mas costo del paso.** Esta ficha dice que el bloqueo
«se evalua consultando la tabla de solicitudes, no almacenando un indicador en otro lugar», y eso
sigue siendo exacto DENTRO de la base: lo responde la funcion `lote_bloqueado_por_solicitud`, que
mira las solicitudes pendientes en el instante de grabar, y no hay bandera, columna ni cache de
bloqueo en ninguna parte. Lo que no se puede hacer es que la pantalla haga esa misma consulta: la
politica de lectura de `solicitud_aprobacion` deja ver a cada usuario UNICAMENTE sus propias
solicitudes, y a todas solo a quien tiene la facultad de decidir. De modo que una pantalla que
dedujera el bloqueo leyendo esa tabla advertiria del tramite propio y seria ciega al ajeno, que es
justo el caso peligroso. El propietario lo encontro dos veces en el recorrido manual: un lote con
baja pendiente de otra persona se ofrecia como disponible en salidas y no figuraba entre los lotes
bloqueados. La correccion -decision propuesta por Claude y ratificada por el propietario- es una
funcion de solo lectura, `baldes_bloqueados_por_solicitud`, que devuelve CUATRO columnas y ninguna
mas -producto, lote, almacen y tipo de tramite-, acotada a los almacenes asignados del usuario de la
sesion y apoyada en el mismo predicado que usa la base al grabar, de modo que no hay una segunda
definicion de la regla. La lectura de las solicitudes NO se abrio: el motivo escrito y el solicitante
siguen reservados, y eso lo demuestran las pruebas M09-21 y M09-31.

**Divergencia 2. El bloqueo no es solo «para despacho».** Esta ficha nombra el despacho porque es el
caso que motiva la regla. Lo construido bloquea cinco operaciones, porque todas moverian la
existencia que la solicitud propone mover: la salida a consumo, el traslado ordinario, la liberacion
de cuarentena, la devolucion al proveedor y una SEGUNDA solicitud sobre el mismo balde. Todas se
rechazan con `MDBLQ`, nombrando la solicitud en tramite para que el operario sepa a quien preguntar.
Lo demuestran M09-2 y M09-3.

**Divergencia 3. La aprobacion dual alcanza tambien al RECHAZO, con una consecuencia que conviene
leer antes de usar el modulo. Decision propuesta por Claude y ratificada por el propietario.** El
codigo `MDDUA` impide que quien creo una solicitud la DECIDA, y decidir incluye rechazar. La
consecuencia practica, dicha sin rodeos: **quien solicita una baja o un ajuste no puede retirar su
propia solicitud.** Si se equivoco, tiene que pedirle a otra persona con la facultad de decidir que
la rechace. Se decidio asi porque la via contraria -permitir el autorechazo- abriria una puerta real:
el solicitante podria crear una solicitud, ver que el aprobador la va a negar y retirarla antes, de
modo que el intento no quedaria en ninguna parte y el historico dejaria de ser el registro completo
de lo que se intento hacer con el inventario. `MDDUA` es, ademas, un codigo distinto de `MDPER` a
proposito: dice que el usuario SI tiene la facultad pero que esta solicitud en concreto la creo el
mismo, de modo que la pantalla puede decir «pida al responsable tecnico que la revise» en lugar de
«no tiene permiso», que seria falso. La liberacion de cuarentena queda exenta, por tipo de solicitud
y no por rol, por la decision tomada en el Paso 13.

**Divergencia 4. El responsable tecnico NO puede crear solicitudes de baja ni de ajuste.** No es un
olvido de permisos: es la contrapartida de la exencion de la liberacion. Si tuviera
`solicitudes/crear` podria crear y aprobar una baja el mismo, y la aprobacion dual que la regla R13
exige para las bajas se podria eludir. Lo demuestra M09-24.

**Divergencia 5. El sentido del ajuste es un DATO con restriccion de tabla, no una convencion de
signo. Decision propuesta por Claude y ratificada por el propietario.** Un ajuste puede sumar o
restar, y el signo de la cantidad no basta para expresarlo: una cantidad negativa en una columna que
el resto del sistema trata como magnitud es una invitacion a que una funcion nueva la interprete al
reves. La solicitud lleva por eso una columna `sentido` con valores acotados (`entrada` o `salida`),
y dos restricciones de verificacion la imponen: el sentido es obligatorio y acotado cuando el tipo es
`ajuste`, y debe ser nulo en una baja, que solo resta. Lo demuestra M09-22 contra la restriccion,
escribiendo como dueno de la tabla.

**Divergencia 6. La baja por vencimiento exige que el lote este vencido. Decision propuesta por
Claude y ratificada por el propietario.** Esta ficha no lo pide. Se agrego porque un documento de
baja por vencimiento sobre un lote vigente afirma por escrito un hecho que no ocurrio, y ese
documento es el que lee un auditor. La base lo rechaza con `MDVAL` comparando el vencimiento del lote
contra `hoy_institucional()`, es decir contra la fecha de la institucion y no la del equipo cliente,
y la pantalla deja de ofrecer ese tipo cuando el lote elegido no esta vencido. La baja por deterioro
sobre ese mismo lote vigente si procede, que es la via correcta. Lo demuestra M09-30 con control
positivo.

**Divergencia 7. El enlace de la anulacion es una columna, no una frase.** Cierra el asunto P28.
Hasta este paso, la anulacion nombraba el documento anulado dentro del texto de la justificacion.
Ahora `documento.anula_consecutivo` es una columna con llave foranea al documento original, indice
parcial y una restriccion que la admite SOLO en documentos de tipo anulacion. El kardex y la pantalla
la leen como dato, y la migracion 0037 relleno los documentos historicos a partir de la bitacora.

**Divergencia 8. La anulacion rechaza tres casos mas que los que enumera esta ficha.** No se anula
una anulacion -porque devolveria existencia sin la fecha de vencimiento que la amparaba-, ni un
documento que no dejo movimientos, ni un documento ya anulado, ni se anula sin justificacion. Los
cuatro se rechazan con `MDR16` o `MDVAL` segun corresponda, y lo demuestra M09-28.

**Precision sobre el bloqueo del saldo al anular.** `anular_documento` toma el bloqueo de saldo balde
por balde antes de escribir la reversion, igual que el resto de las funciones que mueven inventario.
Sin eso, dos anulaciones simultaneas sobre el mismo lote podrian dejar saldo negativo, que la regla
innegociable 8 prohibe sin excepcion.

**Precision sobre los consecutivos.** Se cumplen como pide esta ficha: `SB-` para las dos bajas y
`SA-` para los ajustes, cada serie con su propio contador transaccional, de modo que una transaccion
revertida no deja hueco en la numeracion.
