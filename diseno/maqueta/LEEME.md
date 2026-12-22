# Maqueta aprobada, version 2

Abra `index.html` en cualquier navegador para recorrer el conjunto completo.

Esta version corresponde al alcance de la version 5 de las instrucciones del proyecto: sin
firma electronica con token, sin bandeja de firmas y sin cadena de frio, y con el tramite
de aprobacion dual para bajas y ajustes.

## Correspondencia entre pantalla y modulo

| Archivo | Modulo |
|---|---|
| 01_login.html | M01 Seguridad y acceso |
| 02_dashboard.html | M11 Tablero de indicadores |
| 03_ordenes_pedido.html | M04 Ordenes de pedido |
| 04_recepcion_listado.html | M05 Recepcion |
| 05_recepcion.html | M05 Recepcion |
| 06_aprobaciones.html | M09 Bajas y ajustes, bandeja del aprobador |
| 07_aprobar_baja.html | M09 Bajas y ajustes, decision sobre una solicitud |
| 09_kardex.html | M06 Kardex |
| 10_salida.html | M07 Salidas y acta de entrega |
| 11_traslados.html | M08 Traslados |
| 12_cuarentena.html | M08 Cuarentena |
| 13_toma_inventario.html | M10 Toma de inventario |
| 15_maestro_productos.html | M03 Maestros |
| 16_ficha_producto.html | M03 Maestros |
| 17_maestro_almacenes.html | M03 Maestros |
| 18_maestro_proveedores.html | M03 Maestros |
| 19_bajas_ajustes.html | M09 Bajas y ajustes, solicitud del auxiliar |
| 20_usuarios.html | M01 Seguridad y acceso |
| 21_configuracion.html | M02 Configuracion |
| 22_respaldo.html | M11 Exportacion de datos |
| 23_acta_recepcion_pdf.html | Documento impreso |
| 24_acta_entrega_pdf.html | Documento impreso |

## Laminas de arquitectura

| Archivo | Contenido |
|---|---|
| A1_arquitectura_despliegue.html | Arquitectura web con despliegue por cliente |
| A2_mapa_modulos.html | Mapa de modulos y orden de construccion |
| A3_modelo_datos.html | Entidades nucleo y relaciones |
| A4_ciclo_acta.html | Ciclo de la recepcion y tramite de aprobacion dual |
| A5_matriz_aplicabilidad.html | Matriz de campos por categoria |
| A6_sistema_diseno.html | Sistema de diseno de la interfaz |

## Como usarla

Para implementar una pantalla, abra el HTML correspondiente y reproduzca su estructura, sus
columnas, sus textos de aviso y sus estados visuales. Los estilos estan en `app.css` y sus
variables corresponden a `diseno/tokens.css`.

El archivo `app.css` no se copia al proyecto: sirve de referencia. El proyecto construye su
propia biblioteca de componentes a partir de los tokens y de Tailwind.

## Rotulos de la maqueta frente a la documentacion vigente

> **NOTA DE IMPLEMENTACION. 2026-10-17. Paso 2, revision del paquete de contexto.**
> Esta seccion la redacto Claude Code; no estaba en el paquete original. En una version
> anterior afirmaba que la maqueta conservaba dos rotulos superados por la version vigente:
> una validacion de la condicion de conservacion contra el tipo de almacen en traslados, y
> un estado de circuito de firma en el listado de recepciones. Tras revisar los archivos la
> afirmacion resulto inexacta y por eso se corrige aqui.
>
> En `11_traslados.html` no existe ninguna validacion de conservacion contra el tipo de
> almacen. La unica restriccion que muestra esa pantalla es que una linea con origen en el
> almacen de cuarentena no puede trasladarse, lo cual es comportamiento vigente del modulo de
> cuarentena, no un rotulo superado.
>
> En `04_recepcion_listado.html` no existe ningun estado de circuito de firma. La columna
> Estado solo muestra borrador, cerrada y anulada, que son exactamente los tres estados del
> acta en `02_modelo_de_datos.md`. En `05_recepcion.html` el unico texto sobre firmas pide
> gestionar las firmas del responsable tecnico y del lider biomedico sobre el documento
> fisico impreso, que coincide con la firma fisica prevista en la version vigente y no con un
> circuito de firma electronica.
>
> Conclusion: no se detectaron rotulos superados en la maqueta. La afirmacion anterior era un
> error de Claude Code, no un residuo de la maqueta.

Ante cualquier conflicto entre la maqueta y los documentos, mandan los documentos.
