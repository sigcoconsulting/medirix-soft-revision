# Modelo de datos

Nombres de tablas y columnas en espanol, sin tildes, en minusculas con guion bajo. Toda
tabla lleva `creado_en` y `creado_por`. Ninguna tabla de movimiento admite borrado fisico.

El tipo `timestamptz` se usa en todas las marcas temporales y su valor proviene de `now()`
de PostgreSQL, nunca del cliente.

---

## 1. Seguridad

### usuario
Perfil de la aplicacion, enlazado al usuario de autenticacion del servicio.

| Columna | Tipo | Notas |
|---|---|---|
| id | uuid PK | Corresponde al identificador del servicio de autenticacion |
| correo | text unico | Identificador de acceso |
| nombre_completo | text | |
| cargo | text | Se imprime en el bloque de firmas del acta |
| rol | enum | auxiliar_almacen, lider_almacen, responsable_tecnico, lider_biomedico, superadministrador |
| estado | enum | activo, inactivo |
| ultimo_ingreso | timestamptz | |

El sistema no almacena contrasenas. La autenticacion la provee el servicio de base de
datos.

### usuario_almacen
Asignacion de almacenes al usuario. PK compuesta de `usuario_id` y `almacen_codigo`.

### permiso
Rol, modulo, accion y permitido. Se carga por semilla y lo edita el superadministrador.
Las politicas de seguridad consultan esta tabla.

### bitacora
| Columna | Tipo | Notas |
|---|---|---|
| id | bigserial PK | |
| usuario_id | uuid FK | |
| accion | text | |
| entidad | text | nombre de la tabla afectada |
| entidad_id | text | |
| detalle | jsonb | valores relevantes, nunca credenciales |
| fecha_hora | timestamptz | del servidor |

---

## 2. Configuracion

### configuracion_institucion
Fila unica. Razon social, tipo y numero de identificacion, direccion, ciudad, telefono,
correo, ruta del logotipo vigente y sigla institucional para consecutivos.

### logotipo_version
Historial de versiones del logotipo cargado, con fecha, usuario y ruta del archivo.

### parametro
Pares clave y valor tipados: umbral de semaforo verde en meses, umbral amarillo en meses,
dias de anticipacion de alerta, plazo maximo de anulacion en dias, dias sin salidas para
inventario inmovilizado, minutos de bloqueo de sesion, dias sin exportar antes de alertar,
sigla institucional, longitud minima del motivo de solicitud.

> NOTA DE IMPLEMENTACION (no forma parte de la enumeracion original). 2026-11-03. Paso 11, kardex.
> Se agrego la clave `zona_horaria`, con valor `America/Bogota` en la semilla. No es un umbral de
> operacion como los anteriores: es el dato con el que la base decide que dia de calendario es "hoy",
> y de el dependen el bloqueo por vencimiento, la propuesta del lote que sale primero, el plazo de
> anulacion, la fecha con que nace cada documento y el corte del kardex a una fecha pasada. Vive aqui,
> y no como ajuste del servidor de base de datos, para que viaje con el despliegue del cliente y quede
> a la vista y auditable en la pantalla de configuracion. La base comprueba el nombre contra la lista
> estandar de zonas del motor al guardarlo y rechaza con el codigo `MDZON` lo que no reconoce; si la
> clave falta, las funciones que calculan la fecha fallan en lugar de suponer una zona. El porque
> completo esta en `docs/13_asuntos_pendientes.md`, asunto P27.

---

## 3. Maestros

### almacen
| Columna | Tipo | Notas |
|---|---|---|
| codigo | text PK | patron de dos digitos |
| nombre | text | |
| tipo | enum | general, subalmacen_area, cuarentena |
| responsable_id | uuid FK usuario | |
| area_id | uuid FK nulo | solo para subalmacen_area |
| estado | enum | activo, inactivo |

No existe el tipo refrigerado. El registro de temperatura queda fuera del MVP.

### proveedor
Obligatorios: razon social, tipo y numero de identificacion con digito de verificacion,
direccion, ciudad, telefono, correo electronico, estado de vigencia.
No hay campos opcionales de texto libre. El proveedor solo almacena los datos listados arriba.

> NOTA DE IMPLEMENTACION. 2026-10-27. Paso 8, maestros. Se eliminaron del esquema las tres
> columnas opcionales que esta ficha describia antes (tipos de producto que provee, codigo CIIU
> y observaciones), mediante la migracion `0020_eliminar_columnas_proveedor_no_usadas.sql`.
> Ninguna ficha aprobada las justificaba y una columna de texto libre en el maestro de
> proveedores es, en la practica, una invitacion a escribir ahi el nombre y el telefono del
> vendedor, justamente el dato personal que esta seccion evita de forma deliberada por la Ley
> 1581 de 2012. No se reintroducen sin ficha aprobada y evaluacion de esa ley.

`estado_vigencia` enum: en_evaluacion, aprobado, suspendido, inactivo. Solo los aprobados
aparecen en selectores.
`es_interno` boolean: identifica al proveedor que representa a la propia IPS, destinado
exclusivamente a la carga del inventario inicial. Debe existir exactamente uno y una
restriccion unica parcial lo garantiza.

Quedan expresamente excluidos del modelo el representante legal, los contactos
autorizados, los acuerdos comerciales, descuentos, cupos de credito y plazos de pago. Esa
exclusion es deliberada y reduce la exposicion frente a la Ley 1581 de 2012. No se agregan
esos campos aunque un cliente los solicite, sin consultarlo previamente.

### area_servicio
Nombre, tipo de servicio, responsable autorizado para solicitar, ubicacion, estado de
vigencia y `opera_como_almacen` boolean. No se entregan areas precargadas.

### area_plantilla_item
Plantilla de items habituales del area. Relacion de area con producto y cantidad sugerida.

### unidad_medida
Id, tipo enum base, comercial o normativa, nombre y activo. El tipo `base` corresponde a las
unidades en que se cuenta y se lleva el saldo, por ejemplo unidad, vial, tableta o caja. El
tipo `comercial` corresponde a la presentacion en que se compra. El tipo `normativa`
corresponde a las unidades de medida descriptivas que exige el Estandar de Medicamentos, por
ejemplo mililitro o miligramo. Las listas iniciales se cargan por semilla y se administran
desde la interfaz. No se cablean en el codigo.

### producto
| Columna | Tipo | Notas |
|---|---|---|
| codigo_interno | text PK | autogenerado, patron PR-000000 |
| descripcion | text | |
| categoria | enum | medicamento, dispositivo_medico, reactivo_diagnostico, insumo |
| principio_activo | text nulo | solo medicamento |
| forma_farmaceutica | text nulo | solo medicamento |
| concentracion | text nulo | solo medicamento |
| marca | text nulo | no aplica a medicamento |
| serie | text nulo | solo dispositivo medico, cuando aplique |
| clase_riesgo | enum nulo | I, IIa, IIb, III. Solo dispositivo medico |
| clase_riesgo_reactivo | enum nulo | I, II, III (Decreto 3770 de 2004). Solo reactivo de diagnostico in vitro |
| vida_util | text nulo | solo dispositivo medico e insumo |
| fabricante | text | |
| unidad_base_id | int FK | Obligatorio en las cuatro categorias. Unidad operativa en que se cuenta y se lleva el saldo del kardex |
| presentacion_comercial_id | int FK | |
| factor_conversion | numeric | unidades base por presentacion comercial |
| unidad_medida_normativa_id | int FK nulo | Solo medicamento e insumo, segun la matriz. Dato normativo descriptivo, por ejemplo mL o mg. No interviene en el conteo ni en el saldo |
| permite_fraccionamiento | boolean | |
| condicion_conservacion | enum | ambiente_menor_25, refrigerado_2_8, congelado |
| stock_minimo | numeric | |
| codigo_barras | text nulo | reservado, no se usa en el MVP |
| condicion_control | enum nulo | reservado para control especial |
| estado | enum | activo, inactivo |

Restricciones de verificacion imponen la matriz de `04_matriz_aplicabilidad.md` segun la
categoria.

> NOTA DE IMPLEMENTACION. 2026-10-18. Paso 3. Clase de riesgo separada por tipo de producto.
> Los dispositivos medicos y los reactivos de diagnostico in vitro se rigen por decretos
> distintos y sus escalas de clasificacion de riesgo no coinciden. Por eso existen dos
> enumerados separados: `clase_riesgo` (I, IIa, IIb, III) solo para dispositivo medico, y
> `clase_riesgo_reactivo` solo para reactivo de diagnostico in vitro. La matriz de aplicabilidad
> exige a cada categoria su escala y prohibe la de la otra. Introducido en la migracion 0011.
>
> NOTA DE IMPLEMENTACION. 2026-10-27. Paso 9 (cierre de P1). El enumerado del reactivo nacio con un
> unico valor provisional, `pendiente_definicion`, a la espera de la escala real. El propietario la
> confirmo: el articulo 3 del Decreto 3770 de 2004 fija tres categorias, `I` (bajo riesgo), `II`
> (mediano riesgo) y `III` (alto riesgo); el Decreto 581 de 2017 no la modifico. La migracion 0021
> reemplazo el marcador por esas tres categorias y se niega a correr si algun producto conserva el
> valor provisional. Cuando un estuche contiene varios reactivos se clasifica segun el de mayor
> riesgo.

> NOTA DE IMPLEMENTACION. 2026-10-18. Paso 3. Correspondencia de tipo de unidad en la tabla.
> La regla de que `unidad_base_id` referencie una unidad de tipo base, `presentacion_comercial_id`
> una de tipo comercial y `unidad_medida_normativa_id` una de tipo normativa se impone de forma
> declarativa en la propia tabla, no en las funciones del Paso 4, para que ninguna ruta de
> escritura directa pueda guardar una unidad mal tipificada (lo que corromperia el saldo del
> kardex). La tecnica es una clave foranea compuesta: `unidad_medida` lleva una restriccion
> unica sobre el par `(id, tipo)` y `producto` lleva tres columnas generadas constantes con el
> tipo esperado de cada referencia, atadas por clave foranea compuesta a ese par. Introducido en
> la migracion 0012.

### registro_sanitario
Relacion de uno a muchos con producto. Id, producto_codigo FK, numero, titular,
fecha_expedicion, fecha_vencimiento, estado enum vigente, vencido, na_rs.

---

## 4. Documentos y movimientos

### documento
| Columna | Tipo | Notas |
|---|---|---|
| consecutivo | text PK | estructura segun tipo |
| tipo | enum | recepcion, orden_pedido, acta_entrega, traslado, ajuste, baja, toma_inventario, anulacion |
| fecha_documento | date | puede ser anterior a la actual |
| fecha_registro | timestamptz | del servidor, no editable |
| proveedor_id | uuid FK nulo | |
| area_id | uuid FK nulo | |
| almacen_origen | text FK nulo | |
| almacen_destino | text FK nulo | |
| numero_factura | text nulo | obligatorio si tipo es recepcion |
| numero_remision | text nulo | |
| orden_pedido_ref | text FK nulo | |
| estado | enum | borrador, cerrada, anulada, abierta, parcial |
| justificacion | text nulo | obligatoria en anulacion |
| usuario_id | uuid FK | |

Restriccion: si `tipo` es recepcion, `numero_factura` no puede ser nulo.

El acta de recepcion tiene tres estados: borrador, cerrada y anulada. No existe estado
intermedio de pendiente de aprobacion tecnica, porque no hay circuito de firma.

### documento_linea
La linea de detalle es por lote, no por producto.

| Columna | Tipo | Notas |
|---|---|---|
| id | bigserial PK | |
| documento_consecutivo | text FK | |
| numero_linea | int | |
| producto_codigo | text FK | |
| lote | text nulo | |
| fecha_fabricacion | date nulo | |
| fecha_vencimiento | date nulo | |
| registro_sanitario_id | int FK nulo | cual registro ampara este lote |
| cantidad_solicitada | numeric | en unidad base |
| cantidad_recibida | numeric | en unidad base |
| cumple_administrativa | boolean nulo | solo recepcion |
| cumple_tecnica | boolean nulo | solo recepcion |
| almacen_destino | text FK | general o cuarentena segun cumple_tecnica |
| observaciones | text nulo | |

### movimiento_kardex
Nucleo del sistema. Ninguna fila se borra ni se edita jamas.

| Columna | Tipo | Notas |
|---|---|---|
| id | bigserial PK | |
| documento_consecutivo | text FK | origen del movimiento |
| producto_codigo | text FK | |
| lote | text nulo | |
| fecha_vencimiento | date nulo | copiada al momento del movimiento |
| registro_sanitario_id | int FK nulo | |
| almacen_codigo | text FK | |
| signo | enum | entrada, salida |
| cantidad | numeric | siempre positiva, en unidad base |
| clase | enum | recepcion, apertura, salida_consumo, traslado, ajuste, baja, devolucion, reversion |
| fecha_hora | timestamptz | del servidor |
| usuario_id | uuid FK | |

Indices sobre (producto_codigo, lote, almacen_codigo) y sobre fecha_hora.

El saldo no es una tabla. Se expone como vista `vw_saldo`:

```sql
CREATE VIEW vw_saldo AS
SELECT producto_codigo, lote, almacen_codigo, fecha_vencimiento,
       SUM(CASE WHEN signo = 'entrada' THEN cantidad ELSE -cantidad END) AS saldo
FROM movimiento_kardex
GROUP BY producto_codigo, lote, almacen_codigo, fecha_vencimiento
HAVING SUM(CASE WHEN signo = 'entrada' THEN cantidad ELSE -cantidad END) <> 0;
```

El saldo a una fecha dada se obtiene filtrando `fecha_hora <= fecha`.

> NOTA DE IMPLEMENTACION. 2026-10-18. Paso 3. Decision de diseno aprobada por el propietario.
> La vista `vw_saldo` se declara con la opcion `security_invoker = true`. Sin ella, la vista
> evaluaria los permisos con los del rol que la creo y no con los de quien consulta, de modo que
> un usuario podria ver saldos de almacenes que no le corresponden una vez existan las politicas
> de seguridad del Paso 4. Con `security_invoker` la vista respeta las politicas de cada
> consultante. Es la unica desviacion respecto de la definicion literal de arriba y va a favor de
> la seguridad. Introducida en la migracion 0007.

---

## 5. Aprobacion dual

### solicitud_aprobacion
Entidad nueva que sostiene el tramite de bajas y ajustes.

| Columna | Tipo | Notas |
|---|---|---|
| consecutivo | text PK | SB o SA segun el tipo |
| tipo | enum | baja_vencimiento, baja_deterioro, ajuste |
| producto_codigo | text FK | |
| lote | text nulo | |
| almacen_codigo | text FK | |
| cantidad | numeric | con signo en el caso del ajuste |
| motivo | text | obligatorio, con longitud minima parametrizable |
| solicitante_id | uuid FK | |
| fecha_solicitud | timestamptz | del servidor |
| estado | enum | pendiente, aprobada, rechazada |
| decisor_id | uuid FK nulo | |
| fecha_decision | timestamptz nulo | |
| observacion_decision | text nulo | |
| motivo_rechazo | text nulo | |
| documento_generado | text FK nulo | el documento de baja o ajuste que se creo al aprobar |

Mientras una solicitud esta en estado pendiente, el lote queda bloqueado para despacho.
Ese bloqueo se evalua consultando esta tabla, no almacenando un indicador en otro lugar.

---

## 6. Solicitudes de area

### solicitud
Existe siempre como entidad, aunque en el MVP la registre el lider de almacen dentro de la
pantalla de salida. Campos: id, area_id, fecha_solicitud, persona_solicita, estado enum
abierta, parcial, atendida, cerrada, acta_entrega_ref.

### solicitud_linea
Producto, cantidad solicitada, cantidad entregada, saldo pendiente.

---

## 7. Toma de inventario

### toma_inventario
Identificador propio, almacen, nombre opcional del arqueo, fecha de inicio, fecha de cierre,
responsable, y estado enum en_conteo, cerrada, cancelada. Lleva ademas la MARCA DE AGUA DEL KARDEX al
iniciar -el identificador maximo de movimiento_kardex en ese instante-, el consecutivo del documento
de la serie TI- que nacio al grabar, quien grabo, y la cancelacion con su fecha, su responsable y su
motivo obligatorio.

Un almacen no puede tener dos tomas abiertas a la vez, y lo impone un indice unico parcial sobre las
que estan en conteo; una toma cancelada o cerrada no estorba a la siguiente. Una toma cerrada exige
documento y una abierta exige no tenerlo, por restriccion de verificacion.

### toma_inventario_linea
Producto, lote, fecha de vencimiento CONGELADA al tomar la fotografia, saldo teorico congelado al
iniciar, conteo fisico, diferencia y ajuste aplicado que el grabado deja escritos, quien conto y
cuando, y la marca de agua del kardex POR LINEA, tomada al registrar el conteo de esa linea y no al
iniciar la toma.

LAS DOS MARCAS DE AGUA SON DISTINTAS Y HACEN FALTA LAS DOS. La de la cabecera sirve para listar los
movimientos posteriores al inicio, que es lo que la pantalla muestra como aviso. La de cada linea es
la que decide si ESA linea quedo desactualizada: entre que el operario la conto y el momento de
grabar, alguien pudo despachar, recibir o trasladar de ese balde, y entonces su conteo dejo de
corresponder al estante. El grabado lo rechaza con el codigo MDTOM nombrando cada linea y cada
documento que la movio. Se compara por IDENTIFICADOR de movimiento y no por marca de tiempo, por la
misma razon que la anulacion: la marca es constante dentro de una transaccion y dos movimientos
nacidos juntos empatan.

Un balde no puede aparecer dos veces en la misma toma, y lo impone un indice unico que trata el lote
nulo como cadena vacia. Las cantidades llevan la comprobacion de finitud que exige la restriccion 10
del motor, de modo que ni NaN ni los infinitos pueden entrar al conteo ni al saldo teorico.

NOTA DE IMPLEMENTACION. 2026-11-20, Paso 15. Las dos tablas nacieron en la migracion 0009 con una
clave primaria de CONSECUTIVO de texto y sin ciclo de vida. La migracion 0041 las transformo:
identidad por identificador propio, el estado cancelada que agrego la 0040, y las columnas de arriba.
El consecutivo de texto se retiro porque una toma abierta todavia no tiene documento y una cancelada
no debe consumir numeracion de la serie TI-, cosa que la prueba M10-18 demuestra.

---

## 8. Exportacion

### exportacion
Fecha y hora, usuario, tamano del archivo, conteo de registros por tabla en jsonb.

---

## 9. Relaciones reservadas para modulos diferidos

Documentar en el esquema, sin construir la funcionalidad:

- `producto.condicion_control`, previsto para medicamentos de control especial.
- `producto.codigo_barras`, previsto para lectura por codigo.
- `area_servicio.opera_como_almacen`, previsto para solicitudes en linea.
- La condicion de conservacion del producto ya existe y habilita el modulo de cadena de
  frio cuando se construya, que requerira anadir el tipo de almacen refrigerado y la tabla
  de lecturas.
