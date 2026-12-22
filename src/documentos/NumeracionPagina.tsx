// =================================================================================================
// NUMERACION DE PAGINA CON EL IDENTIFICADOR DEL DOCUMENTO EN LA CAJA DE MARGEN
// =================================================================================================
// 2026-11-21, Paso 16. Decision del propietario: se acepta que el acta de recepcion ocupe dos o mas
// hojas a partir de la sexta linea y NO se toca el espacio de la rubrica, con la condicion de que
// una hoja de firmas no pueda quedar suelta e inidentificable. De ahi que cada hoja lleve el
// consecutivo del documento junto a «Pagina X de Y». Una segunda hoja que solo dice «Pagina 2 de 2»
// no se puede devolver a su expediente si se cae de la carpeta; con el consecutivo impreso, si.
//
// POR QUE LA REGLA SE GENERA AQUI Y NO VIVE EN LA HOJA DE ESTILOS. Los contadores `page` y `pages`
// solo existen dentro de una regla @page, y una caja de margen NO ES UN ELEMENTO DEL ARBOL: no
// hereda nada del documento, no se puede alcanzar con un selector y no puede leer un atributo ni una
// variable del contenido. La medicion del Paso 16 lo dejo por escrito junto a @page orden en
// src/estilos/impresion.css: un elemento `position: fixed` con los mismos contadores imprime «0 de
// 0» en todas las hojas. De modo que el consecutivo solo puede entrar al pie de la hoja de UNA
// manera: generando la regla @page con ese consecutivo DENTRO en el momento de componer el
// documento, que es lo que hace esta pieza. Se midio reimprimiendo a PDF y leyendo el texto de cada
// hoja con scripts/inspeccionar-pdf-impresion.mjs; la evidencia esta en el informe del paso.
//
// LA REGLA GENERADA PISA SOLO `content`. El tamano, la familia, el color y el margen de la caja
// siguen viviendo en la hoja de impresion, uno por documento, y se aplican por cascada de
// propiedades: dos reglas @page del mismo nombre no se sustituyen, se combinan propiedad por
// propiedad y gana la ultima declarada. Repetir aqui la familia o el tamano seria una segunda
// definicion del mismo formato en dos sitios, que es justo lo que este proyecto evita.
//
// SE EMITE CON dangerouslySetInnerHTML Y ESO NO ES UN DESCUIDO. Un <style> es un elemento de texto
// crudo en HTML, pero React escapa los hijos de texto al serializar en el servidor: `renderToStatic
// Markup` convertiria cada apostrofo de la regla en `&#x27;`, y el navegador leeria esa secuencia
// LITERAL dentro del <style>, con lo cual la regla quedaria invalida y el pie saldria sin numerar.
// En el navegador, en cambio, React asigna el texto por el DOM y no se escapa nada: el defecto
// aparece SOLO en el camino de los PDF del banco, que es el camino con el que se verifica. Pasar el
// CSS por innerHTML da el mismo resultado en los dos caminos. Lo que entra ahi esta saneado abajo.

// Los tres documentos que pueden ocupar varias hojas y por tanto se numeran (docs/07). El acta de
// entrega NO esta: es una sola media carta y la decision del Paso 12 de no numerarla sigue vigente.
export const PAGINAS_NUMERADAS = ['orden', 'acta', 'conteo'] as const;

export type PaginaNumerada = (typeof PAGINAS_NUMERADAS)[number];

// Longitud maxima del identificador en la caja de margen. Un rotulo mas largo que esto empujaria el
// «Pagina X de Y» fuera de la caja inferior derecha y el numero se perderia, que es peor que no
// llevar identificador. Los consecutivos del sistema -«AR-2026-LV-000042»- ocupan menos de la mitad.
export const LARGO_MAXIMO_IDENTIFICADOR = 40;

// Caracteres admitidos en el identificador. Es una lista BLANCA y no una lista de prohibidos a
// proposito: lo que se arma con esto es texto CSS que se inyecta en el documento, de modo que un
// apostrofo, una llave o un punto y coma no son un dato invalido sino una via para romper la regla o
// para escribir otra. Los consecutivos y los nombres de almacen que este sistema produce caben todos
// aqui; cualquier otra cosa se reemplaza por un espacio, que no cambia el sentido de un codigo.
const CARACTERES_ADMITIDOS = /[^0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñ .\-_/#°º]/g;

export function identificadorParaCajaDeMargen(valor: string | null | undefined): string {
  if (valor === null || valor === undefined) {
    return '';
  }
  return valor
    .replace(CARACTERES_ADMITIDOS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LARGO_MAXIMO_IDENTIFICADOR)
    .trim();
}

// Arma la regla @page que pisa el contenido de la caja inferior derecha. Sin identificador utilizable
// devuelve la numeracion sola: es exactamente lo que ya hace la hoja de estilos, de modo que el
// documento nunca queda sin numerar por un dato ausente.
export function reglaNumeracionPagina(
  pagina: PaginaNumerada,
  identificador: string | null | undefined,
): string {
  // El nombre de la pagina lo garantiza el tipo, pero se depura igual: es lo unico de esta cadena
  // que no va dentro de comillas, y una pagina con nombre invalido descartaria la regla entera.
  const nombre = String(pagina).replace(/[^a-z]/g, '');
  const id = identificadorParaCajaDeMargen(identificador);
  const prefijo = id === '' ? '' : `${id} · `;
  return (
    `@media print{@page ${nombre}{@bottom-right{` +
    `content:'${prefijo}Página ' counter(page) ' de ' counter(pages);}}}`
  );
}

export default function NumeracionPagina({
  pagina,
  identificador,
}: {
  pagina: PaginaNumerada;
  identificador: string | null | undefined;
}) {
  return (
    <style
      data-numeracion={pagina}
      dangerouslySetInnerHTML={{ __html: reglaNumeracionPagina(pagina, identificador) }}
    />
  );
}
