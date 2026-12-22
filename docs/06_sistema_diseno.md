# Sistema de diseno de la interfaz

Los valores de esta seccion no se negocian ni se aproximan. Se copian literalmente desde
`diseno/tokens.css` al proyecto.

## Paleta aprobada

| Token | Valor | Uso |
|---|---|---|
| azul-ejecutivo | 172B4D | Estructura la navegacion lateral y encabezados de documento |
| azul-institucional | 247BA0 | Accion principal, estado activo, foco de campo |
| verde-azulado | 36A6A0 | Elementos graficos y superficies |
| gris-grafito | 454F5B | Encabezados de tabla y texto secundario |
| gris-claro | F4F6F8 | Fondo de trabajo |
| verde-suave | E9F3DB | Superficie de apoyo |
| blanco | FFFFFF | Superficies |
| naranja-acento | E2711D | Propuesta sujeta a aprobacion, uso puntual en marca |

Proporcion de referencia: cerca del sesenta por ciento en blanco y grises claros, doce
por ciento en azul ejecutivo, diez por ciento en azul institucional y seis por ciento en
verde azulado.

El verde azulado y el naranja no alcanzan relacion de contraste de 4,5 a 1, por lo que se
reservan para elementos graficos, superficies y texto grande, nunca para texto pequeno.

## Paleta semantica

| Estado | Valor |
|---|---|
| exito | 2E7D32 |
| advertencia | B26A00 |
| error | C0362C |
| informacion | 247BA0 |

## Semaforizacion de vencimientos

verde 2E7D32, amarillo B26A00, rojo C0362C y negro en gris grafito oscurecido 2B3138.
No se emplea naranja ni ningun otro color en esta escala. El estado nunca se comunica
solo con color: siempre se acompana de texto e icono.

## Tipografia

Principal Inter, complementaria IBM Plex Sans, sustitutos Segoe UI, Roboto, Helvetica y
Arial. Titulos y subtitulos en SemiBold y Bold, cuerpo en Regular, botones, etiquetas y
encabezados de tabla en Medium o SemiBold.

Tamanos de referencia: 40, 30 y 24 pixeles para titulos, 18 para cuerpo y 14 para
etiquetas, con interlineado cercano a 1,3.

Las fuentes se empaquetan localmente en el proyecto. No se cargan desde Google Fonts ni
desde ningun CDN, porque la aplicacion opera sin internet.

Cifras tabulares obligatorias en tablas de inventario mediante
`font-variant-numeric: tabular-nums`.

La jerarquia se construye con tamano y peso, nunca con color.

## Tablas

Sin relleno alterno de filas. Encabezados en gris grafito con texto blanco. Bordes
inferiores de fila delgados. Las columnas numericas se alinean a la derecha.

## Iconografia

Lineal, trazo constante de dos unidades sobre reticula de veinticuatro, terminaciones
redondeadas, sin mezclar iconos de relleno y de linea.

Categorias: frasco etiquetado para medicamentos, equipo con lectura para dispositivos,
caja de empaque para insumos, tubo o matraz para reactivos. El hexagono del simbolo de
marca no se usa como icono de categoria.

No se autorizan degradados, texturas fotograficas ni formas ajenas al sistema, ni
deformar, rotar, recolorear o alterar la jerarquia entre MEDIRIX y Soft.

Los archivos maestros estan en `diseno/marca/`, con SVG para produccion y PNG para
visualizacion, incluidos los favicons.

## Estructura de pantalla

Barra lateral fija de 250 pixeles con el logotipo en negativo, agrupada en Operacion,
Control y Administracion. Barra superior de 62 pixeles con migas de pan, buscador,
almacen activo, hora del servidor y usuario.

El area de contenido abre con titulo, descripcion breve y acciones principales a la
derecha. Debajo, tarjetas blancas con borde de un pixel y radio de 7 pixeles.

La hora del servidor es visible de forma permanente en la barra superior, porque toda
marca temporal del sistema proviene del reloj de la base de datos y no del equipo del
usuario.

## Mensajes

Breves y accionables: explican que ocurrio y que hacer. Los botones usan verbos en
infinitivo. Cuatro niveles visuales segun la paleta semantica.

Ejemplo correcto: "El lote CF-33125 vencio el 21/11/2026 y no puede despacharse.
Registre la baja correspondiente."

Ejemplo incorrecto: "Error de validacion."

## Accesibilidad

Todo estado se comunica con texto e icono ademas del color. Los formularios marcan los
campos obligatorios con asterisco y describen el error debajo del campo. El foco de
teclado es visible. Las tablas largas conservan el encabezado al desplazar.

---

## NOTA DE IMPLEMENTACION (Paso 6, biblioteca de componentes)

Lo que sigue no es parte del contrato de diseno original, sino el registro de como se
construyo la biblioteca de componentes en codigo. Se deja aqui para que quede trazable.

### Dependencias externas de comportamiento

La regla de no cargar nada desde un CDN se mantiene sin excepcion: todo se empaqueta con
la aplicacion. Dentro de ese limite, se acepto una unica libreria de comportamiento,
Radix UI, y solo en dos componentes donde reescribir a mano el comportamiento accesible
es fragil y propenso a error:

- La ventana modal (`@radix-ui/react-dialog`): atrapar el foco dentro de la ventana,
  cerrar con Escape, devolver el foco al control que la abrio, marcar el fondo como inerte
  y anunciar titulo y descripcion a los lectores de pantalla.
- Las pestanas (`@radix-ui/react-tabs`): navegacion con flechas del teclado, roles aria y
  asociacion entre cada pestana y su panel.

En ambos casos la apariencia es cien por ciento propia, con las clases y los tokens de
este sistema; de la libreria no se usa ningun estilo, solo el comportamiento. El resto de
la biblioteca -botones, tarjetas, avisos, chips, tabla, indicadores, pasos y campos- es
CSS propio sobre los tokens, sin dependencias.

El campo de seleccion usa el elemento nativo `<select>` del navegador a proposito: su
menu desplegable ya es accesible y conocido por el operario, y no justifica una
dependencia.

La mencion de shadcn/ui en `docs/01` describe el enfoque (copiar el codigo al proyecto y
reescribirlo con los tokens, no consumir una libreria de estilos). En la practica, los
componentes se escribieron directamente contra los tokens; shadcn/ui no quedo como
dependencia del proyecto.

### Tipografia empaquetada

El sistema exige empaquetar las fuentes localmente y no cargar ninguna desde un CDN. La
tipografia principal, Inter, cumple esa regla: sus cuatro pesos (400, 500, 600 y 700) se
sirven desde archivos `.woff2` del propio proyecto (`src/estilos/fonts/`), declarados con
`@font-face` en `src/estilos/fuentes.css`. El empaquetado de produccion los incluye como
activos; no interviene ningun servicio externo.

La pila de familias es `'Inter', 'IBM Plex Sans', 'Segoe UI', Roboto, Helvetica, Arial,
sans-serif` (token `--fuente` en `tokens.css`). IBM Plex Sans, descrita arriba como
tipografia complementaria, figura solo como nombre de sustituto dentro de esa pila: no se
empaqueta con `@font-face`, de modo que si el equipo no la tiene instalada el navegador
pasa al siguiente sustituto. Esto es deliberado y no infringe la regla del CDN, porque
IBM Plex Sans no se carga desde ninguna parte; es apenas un nombre en la cadena de
respaldo por detras de Inter, que si esta empaquetada.

### Catalogo de componentes (solo desarrollo)

Existe una pantalla interna, `/catalogo`, que reune cada componente en todos sus estados
para contrastarlos con la maqueta. Su ruta se registra unicamente cuando la aplicacion
corre en modo desarrollo (`import.meta.env.DEV`) y su codigo se carga de forma diferida,
por lo que el empaquetado de produccion no la incluye. Esa pantalla contiene, ademas, una
tabla marcada para impresion que sirve para verificar en la vista previa del navegador que
el documento impreso sale en negro, sin relleno alterno de filas, con bordes finos y
encabezado gris (ver `docs/07` y la hoja `src/estilos/impresion.css`).
