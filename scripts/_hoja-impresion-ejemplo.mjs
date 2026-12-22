// Transformacion UNICA de la hoja de impresion para los archivos de ejemplo. Paso 16.
//
// POR QUE ES UN MODULO APARTE Y DIMINUTO. La usan dos piezas que no pueden importarse entre si:
//   - scripts/generar-documentos-ejemplo.mjs, que escribe los ejemplos y corre con vite-node porque
//     importa los componentes en TSX.
//   - scripts/verificar-estilos-impresion.mjs, que comprueba que lo incrustado en los ejemplos no ha
//     divergido de la hoja de produccion, y corre con node a secas dentro de `npm run verificar`.
// Si el guardian importara al generador, arrastraria consigo los componentes en TSX y node no podria
// resolverlos. Y si cada uno escribiera la transformacion por su cuenta, habria DOS definiciones de
// la misma regla y el guardian podria dar verde comparando contra una transformacion distinta de la
// que de verdad se escribio. De ahi este archivo: una sola definicion, importable por los dos.
//
// QUE HACE, Y POR QUE. Ensancha el medio de la hoja de impresion de `print` a `screen, print`, para
// que el archivo de ejemplo muestre el maquetado del papel al abrirlo en el navegador y lo conserve
// al imprimirlo, porque `print` sigue en la lista. Es la unica diferencia entre lo que se incrusta
// en un ejemplo y la hoja de produccion.

export function hojaDeImpresionParaEjemplo(css) {
  return css.replace('@media print {', '@media screen, print {');
}
