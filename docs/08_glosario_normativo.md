# Glosario normativo y de dominio

**Resolucion 3100 de 2019.** Norma colombiana que define los procedimientos y condiciones
de inscripcion de los prestadores de servicios de salud y de habilitacion de los servicios
de salud. Contiene el Estandar de Medicamentos, Dispositivos Medicos e Insumos, que exige
procesos documentados de seleccion, adquisicion, recepcion, almacenamiento, distribucion y
dispensacion, y la trazabilidad correspondiente.

**Estandar de Medicamentos, Dispositivos Medicos e Insumos.** Conjunto de criterios
verificables en visita de habilitacion sobre el manejo de estas tecnologias en la IPS. La
evidencia que este sistema produce, actas de recepcion firmadas, kardex reconstruible,
registro de temperatura y soportes de baja, responde a esos criterios.

**IPS.** Institucion Prestadora de Servicios de Salud.

**INVIMA.** Instituto Nacional de Vigilancia de Medicamentos y Alimentos. Autoridad
sanitaria que expide el registro sanitario o el permiso de comercializacion.

**Registro sanitario.** Autorizacion que expide el INVIMA para la fabricacion,
importacion y comercializacion de un producto. Tiene numero, titular, fecha de expedicion
y fecha de vencimiento. Un mismo producto puede tener varios registros vigentes de manera
simultanea, razon por la cual se modela como entidad independiente.

**Clasificacion de riesgo de dispositivos medicos.** Clases I, IIa, IIb y III, en orden
creciente de riesgo. Aplica a dispositivos medicos y a reactivos de diagnostico in vitro.
No aplica a medicamentos ni a insumos.

**Reactivo de diagnostico in vitro.** Producto destinado al examen de muestras procedentes
del cuerpo humano con fines de diagnostico.

**Insumo.** Elemento de uso en la atencion que no constituye medicamento ni dispositivo
medico en sentido estricto. En este sistema no maneja fecha de vencimiento ni clase de
riesgo, y su control de caducidad se apoya en la vida util declarada.

**Lote.** Cantidad definida de producto fabricada en un ciclo homogeneo. Es la unidad de
trazabilidad del sistema: toda existencia se controla por combinacion de producto, lote y
almacen.

**Cuarentena.** Estado y ubicacion fisica del producto retenido por no conformidad tecnica
o alerta sanitaria, bloqueado para consumo hasta su liberacion, devolucion o baja.

**Cadena de frio.** Conjunto de condiciones y controles que garantizan la conservacion de
productos termolabiles entre 2 y 8 grados centigrados. Su registro queda diferido en el
MVP, aunque la condicion de conservacion si se registra en el maestro de productos.

**Primero en vencer, primero en salir.** Criterio de despacho que prioriza el lote con
fecha de vencimiento mas proxima, para reducir perdida por caducidad.

**Kardex.** Registro cronologico de entradas y salidas por producto, lote y almacen, del
cual se deriva la existencia.

**Tecnovigilancia.** Conjunto de actividades de identificacion y evaluacion de eventos e
incidentes adversos asociados a dispositivos medicos. Diferida en el MVP.

**Medicamento de control especial.** Sujeto a fiscalizacion por el Fondo Nacional de
Estupefacientes. Exige libro oficial y recetario oficial. Diferido en el MVP.

**Ley 1581 de 2012.** Regimen general de proteccion de datos personales en Colombia. El
sistema reduce deliberadamente su exposicion: el maestro de proveedores almacena solo datos
comerciales de la empresa, que son informacion publica, y quedan excluidos el representante
legal y los contactos. Subsisten los datos de los usuarios del sistema y los nombres de
quien solicita y recibe en las actas. Como los datos se alojan fuera de la institucion, el
propietario del producto actua como encargado del tratamiento y la IPS como responsable, lo
que exige una clausula contractual entre ambos.

**MDM-FO.** Prefijo de la codificacion documental interna de la institucion piloto. Es
variable en cada cliente, por lo que se omite en el MVP y el pie de pagina queda
preparado para parametrizarla.
