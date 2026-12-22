# Vision y alcance

## Que es MEDIRIX Soft

Plataforma web comercializable de gestion de medicamentos, dispositivos medicos, insumos y
reactivos de diagnostico in vitro para IPS colombianas. Cada institucion cliente recibe un
despliegue independiente, con su propia base de datos y su propia direccion web.

La identidad del producto es MEDIRIX Soft. La identidad de la institucion cliente se carga
desde configuracion y aparece unicamente en los documentos impresos.

El primer cliente es IPS Ejemplo Salud, que opera como caso piloto y no
como marca del producto. Nada en el codigo puede estar atado a ese cliente.

## Problema que resuelve

La institucion gestiona hoy su inventario en hojas de Excel. Esa practica genera tres
riesgos que el Sistema Unico de Habilitacion sanciona: el saldo es editable y por tanto no
auditable, el control de vencimientos depende de la memoria del operario, y la evidencia
documental de recepcion tecnica se diligencia a mano y se archiva sin trazabilidad.

MEDIRIX Soft reemplaza esa practica por un registro de movimientos inalterable del cual el
saldo se deriva, un bloqueo automatico de lotes vencidos y un acta de recepcion impresa a
partir de datos grabados y trazables.

## Quien lo usa

| Rol | Que hace | Que no puede hacer |
|---|---|---|
| Auxiliar de almacen | Registra recepciones, salidas y traslados. Solicita bajas y ajustes | Modificar maestros, aprobar, anular |
| Lider de almacen | Todo lo del auxiliar, mas maestros, tomas de inventario y exportacion | Aprobar bajas, anular documentos cerrados |
| Responsable tecnico | Aprueba bajas y ajustes, libera producto de cuarentena | Registrar movimientos operativos |
| Lider biomedico | Firma fisicamente las actas que incluyen tecnologia biomedica | Operar el almacen |
| Superadministrador | Crea usuarios, asigna permisos, aprueba, anula | - |

Ninguno de estos usuarios tiene formacion tecnica en sistemas. La interfaz debe ser
operable por personal de almacen sin capacitacion extensa.

## Alcance del MVP

Trece modulos: esquema y reglas en la base de datos, seguridad y acceso, configuracion
institucional, sistema de diseno, maestros, ordenes de pedido, recepcion tecnica y
administrativa, kardex, salidas y acta de entrega, traslados y cuarentena, bajas y ajustes
con aprobacion dual, toma de inventario fisico, y tablero de indicadores con exportacion
de datos.

## Fuera del alcance del MVP

Quedan diferidos y no se construyen ahora, pero el modelo de datos debe admitirlos sin
rehacerse:

- Cadena de frio con registro de lecturas de temperatura y humedad. Se retiro porque
  ninguno de los clientes previstos maneja productos refrigerados por ahora. Se conserva
  la condicion de conservacion como atributo informativo del producto, que la norma exige
  ver en el maestro. Advertencia comercial: una IPS que maneje vacunas o reactivos
  refrigerados recibira una observacion en visita de habilitacion por la ausencia de ese
  registro, de modo que el producto no debe ofrecerse a ese perfil de cliente todavia.
- Firma electronica con token, bandeja de firmas y codigo de verificacion del documento.
  Se reemplazo por firma fisica sobre el acta impresa, que es la practica que la
  institucion ya tiene establecida.
- Libro de medicamentos de control especial.
- Solicitudes en linea por parte de las areas. La solicitud ya existe como entidad del
  modelo; en el MVP la registra el lider de almacen dentro de la pantalla de salida.
- Tecnovigilancia y carros de paro.
- Lectura de codigo de barras. El modelo reserva el campo correspondiente.
- Valorizacion economica del inventario. Decision de producto, no limitacion tecnica.

## Volumen esperado

Doscientas referencias de producto y cincuenta movimientos mensuales por cliente. Ese dato
gobierna las decisiones de arquitectura. No se optimiza para una escala que no existe.
