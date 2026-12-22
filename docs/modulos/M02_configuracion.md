# M02. Configuracion institucional

## Alcance
Identidad del cliente para etiqueta blanca, semaforizacion, consecutivos y parametros de
operacion.

## Pantalla
`21_configuracion.html`.

## Identidad y etiqueta blanca
La interfaz conserva la identidad MEDIRIX Soft. La identidad del cliente, logotipo, razon
social, identificacion y datos de contacto, se carga desde configuracion, se imprime en
encabezados de actas y reportes, se valida en formato y resolucion y conserva historial de
versiones.

Formato admitido para el logotipo: PNG o SVG con fondo transparente, ancho minimo de 400
pixeles. Si el archivo no cumple, el mensaje debe decir que requisito incumple.

Habilitar un despliegue nuevo para otro cliente no debe requerir modificar codigo fuente.

La codificacion documental del tipo MDM-FO se omite en el MVP y el pie de pagina queda
preparado para parametrizarla despues.

## Consecutivos

| Documento | Estructura | Reinicio |
|---|---|---|
| Acta de recepcion | AAAA-SIGLA-000000 | 1 de enero |
| Orden de pedido | OP-AAAA-000000 | 1 de enero |
| Acta de entrega | AE-AAAA-000000 | 1 de enero |
| Traslado | TR-AAAA-000000 | 1 de enero |
| Solicitud de baja | SB-AAAA-000000 | 1 de enero |
| Solicitud de ajuste | SA-AAAA-000000 | 1 de enero |
| Baja ejecutada | BJ-AAAA-000000 | 1 de enero |
| Ajuste ejecutado | AJ-AAAA-000000 | 1 de enero |
| Toma de inventario | TI-AAAA-000000 | 1 de enero |
| Anulacion | AN-AAAA-000000 | 1 de enero |

SIGLA es la sigla institucional parametrizada. Seis digitos con relleno de ceros. El
consecutivo lo entrega la funcion `siguiente_consecutivo` dentro de la transaccion de
grabado, usando una secuencia de PostgreSQL.

## Parametros ajustables sin tocar codigo
Umbral de semaforo verde en meses, umbral amarillo en meses, dias de anticipacion de
alerta, plazo maximo de anulacion en dias, dias sin salidas para inventario inmovilizado,
minutos de bloqueo de sesion, dias sin exportar antes de alertar, sigla institucional,
longitud minima del motivo de solicitud.

## Criterios de aceptacion
1. Cambiar el umbral de semaforo amarillo modifica el comportamiento sin reiniciar.
2. Veinte llamadas simultaneas obtienen consecutivos distintos.
3. El primer documento del ano siguiente reinicia en 000001.
4. Un logotipo de 300 pixeles de ancho es rechazado con el mensaje correcto.
