// MEDIRIX Soft. Guardian del TAMANO DE PAGINA de los documentos impresos.
//
// QUE VIGILA, Y QUE NO. Vigila que ninguna regla @page de src/estilos/impresion.css declare una caja
// de pagina cuya medida no corresponda EXACTAMENTE a un papel real. No vigila -ni puede- que un
// documento salga en una sola hoja: eso es una medicion de maquetacion, exige un motor que calcule
// cajas y jsdom no calcula ninguna (ver la restriccion 5 de documentos impresos en CLAUDE.md). Lo
// que vigila es la DECLARACION que ya nos costo una hoja.
//
// POR QUE EXISTE. 2026-11-20. Paso 15. El acta de entrega salia en dos paginas al imprimirla con
// Microsoft Print to PDF en media carta horizontal: la primera correcta y la segunda COMPLETAMENTE
// EN BLANCO. La causa no estaba en la maquetacion sino en una sola linea:
//
//     @page entrega { size: 216mm 140mm; margin: 8mm; }
//
// La media carta son 8.5 x 5.5 pulgadas, es decir 215.9 x 139.7 mm. Los milimetros redondeados
// declaran una caja de pagina MAS GRANDE que el papel: 0.1 mm mas ancha y 0.3 mm mas alta. El
// navegador pagina contra la caja declarada, el papel no la contiene y ese excedente -que no lleva
// una gota de tinta- se va a una segunda hoja. De ahi que la hoja sobrante salga en blanco y no con
// un trozo del documento, que es la senal que distingue este defecto de un desborde de contenido.
//
// LA REGLA QUE IMPONE. Un `size` es aceptable de dos maneras y de ninguna otra:
//   1. Con una PALABRA de papel normalizado -letter, legal, a4, a5...- con o sin orientacion. El
//      navegador la resuelve a la medida exacta del papel y no hay redondeo posible. Es lo que hacen
//      la orden de pedido, el acta de recepcion y la hoja de conteo.
//   2. Con dos medidas explicitas que coincidan, en cualquier orden, con uno de los papeles de la
//      tabla de abajo dentro de una tolerancia de 0.05 mm, que es menos que el error de cualquier
//      impresora y mas que el error de convertir pulgadas a milimetros.
// Una medida explicita que no coincida con ningun papel conocido se rechaza nombrando el papel mas
// parecido y la diferencia, porque el caso real fue exactamente ese: una medida a 0.3 mm del papel.
//
// NO BASTA CON QUE LA MEDIDA SEA MENOR QUE EL PAPEL. Declarar una caja mas pequena no produce la
// hoja en blanco, pero deja margenes que el disenador no puso y descuadra la maquetacion verificada
// frente a lo que docs/07 especifica. El guardian exige coincidencia, no «que quepa».

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  limpiarParaAnalisis,
  finDelBloque,
  sinBloquesAnidados,
} from './_css-analisis.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = join(AQUI, '..');

// ARCHIVOS VIGILADOS. No basta con la hoja de produccion, y la razon la encontro la auditoria del
// 2026-11-20: los ejemplos de docs/ejemplos/ llevan una copia a mano de los estilos del documento, y
// despues de corregir la hoja de produccion esos ejemplos conservaban la declaracion defectuosa
// «216mm 140mm». Son los archivos que el propietario ABRE E IMPRIME para revisar el papel a ojo, de
// modo que una divergencia ahi le muestra un papel que la aplicacion ya no produce. Todo archivo que
// declare una regla @page entra en esta lista.
const ARCHIVOS = [
  join('src', 'estilos', 'impresion.css'),
  join('docs', 'ejemplos', 'acta-entrega-completa.html'),
  join('docs', 'ejemplos', 'acta-entrega-parcial.html'),
  join('docs', 'ejemplos', 'orden-pedido-ejemplo.html'),
];

// Paginas con nombre que la hoja de produccion DEBE declarar. Sin esta lista, un archivo sin ninguna
// regla @page -porque alguien la borro o renombro- daria verde con cero reglas revisadas, que es el
// hueco (d) que la auditoria sondeo: un guardian que no encuentra nada no puede decir «todo bien».
const PAGINAS_EXIGIDAS = {
  [join('src', 'estilos', 'impresion.css')]: ['orden', 'acta', 'entrega', 'conteo'],
};

// Papeles admitidos, en milimetros y en su orientacion vertical. La comparacion prueba las dos
// orientaciones, de modo que no hace falta repetir cada papel en horizontal.
const PAPELES = [
  { nombre: 'letter (carta)', ancho: 215.9, alto: 279.4 },
  { nombre: 'half-letter (media carta)', ancho: 139.7, alto: 215.9 },
  { nombre: 'legal (oficio)', ancho: 215.9, alto: 355.6 },
  { nombre: 'A4', ancho: 210, alto: 297 },
  { nombre: 'A5', ancho: 148, alto: 210 },
];

// Palabras de papel normalizado que el navegador resuelve por su cuenta.
const PALABRAS_PAPEL = [
  'a3',
  'a4',
  'a5',
  'b4',
  'b5',
  'jis-b4',
  'jis-b5',
  'letter',
  'legal',
  'ledger',
];
const PALABRAS_ORIENTACION = ['portrait', 'landscape'];

const TOLERANCIA_MM = 0.05;

// Conversion a milimetros de las unidades absolutas que CSS admite en un `size`. Las unidades
// RELATIVAS (em, rem, %, vh) no se admiten: un tamano de papel que dependa de la tipografia o de la
// ventana no es un tamano de papel.
const A_MM = {
  mm: 1,
  cm: 10,
  in: 25.4,
  pt: 25.4 / 72,
  pc: 25.4 / 6,
  px: 25.4 / 96,
  q: 0.25,
};

// Descarta comentarios Y NEUTRALIZA EL CONTENIDO DE LAS CADENAS, conservando la longitud del texto.
// Lo segundo se agrego en el Paso 16: una llave dentro de una cadena -y la caja de margen de la
// numeracion de pagina lleva cadenas- desbalanceaba el conteo de llaves y hacia que una regla @page
// entera dejara de juzgarse. El porque completo esta en scripts/_css-analisis.mjs. El nombre se
// conserva porque es el que usa el resto de este guardian.
export function sinComentarios(css) {
  return limpiarParaAnalisis(css);
}

// Extrae las reglas @page con su nombre (si lo tiene) y su declaracion de size.
//
// TRES PRECISIONES QUE LA AUDITORIA DEL 2026-11-20 OBLIGO A HACER, y las tres eran falsos negativos
// del detector, no de la hoja:
//   1. `@page` se reconoce SIN DISTINGUIR MAYUSCULAS, porque CSS no las distingue en una regla «at».
//   2. El selector admite PSEUDOCLASES -`@page :first`, `@page entrega:first`, `:left`, `:right`,
//      `:blank`- que la primera version no reconocia, de modo que una regla asi no se detectaba
//      siquiera y el archivo pasaba con cero reglas.
//   3. Se lee la ULTIMA declaracion de `size` del cuerpo y no la primera, porque en CSS gana la
//      ultima. Con dos `size` en la misma regla, la primera version juzgaba la que NO se aplica.
// El `!important` se descarta antes de juzgar el valor: es valido en CSS y no cambia el papel.
//
// CUARTA PRECISION, 2026-11-20, PASO 16: EL CUERPO SE DELIMITA CONTANDO LLAVES Y NO CON `[^}]*`.
// Una regla @page puede contener BLOQUES ANIDADOS: las cajas de margen (@bottom-right, @top-center
// y las demas), que son el unico mecanismo con el que Chrome imprime «Pagina X de Y». Con el
// patron anterior, `[^}]*` se detenia en la PRIMERA llave de cierre, que es la de la caja de
// margen y no la de la regla, de modo que el cuerpo salia truncado y el barrido continuaba desde
// dentro de la propia regla. En la hoja de hoy la declaracion de `size` va antes de la caja de
// margen y el tamano se habria leido bien de casualidad; una hoja que declarara la caja primero
// habria dado una regla SIN size, y el guardian habria denunciado una falta inexistente o, peor,
// habria dejado de ver la regla entera. De modo que aqui se busca solo el ENCABEZADO con la
// expresion regular y el cuerpo se cierra contando llaves. Los bloques anidados se retiran del
// cuerpo antes de buscar `size`, para que una declaracion que viva DENTRO de una caja de margen
// no se confunda con el tamano del papel. Lo cubren los casos 23 a 25 del autocontrol, uno de
// ellos con la caja de margen declarada ANTES del size.
export function reglasDePagina(css) {
  const limpio = sinComentarios(css);
  const reglas = [];
  // El nombre es opcional y puede ir seguido de una o varias pseudoclases.
  const patron = /@page\s*([a-zA-Z_][\w-]*)?((?:\s*:[a-zA-Z-]+)*)\s*\{/gi;
  let m = patron.exec(limpio);
  while (m !== null) {
    const pseudo = (m[2] ?? '').replace(/\s+/g, '');
    const nombre = (m[1] ?? '(por omision)') + pseudo;
    const desde = m.index + m[0].length;
    const hasta = finDelBloque(limpio, desde);
    const cuerpo = sinBloquesAnidados(limpio.slice(desde, hasta));
    // Todas las declaraciones de size del cuerpo; se juzga la ultima, que es la que gana.
    const todas = [...cuerpo.matchAll(/(?:^|;)\s*size\s*:\s*([^;}]+)/gi)];
    const cruda = todas.length === 0 ? null : todas[todas.length - 1][1];
    reglas.push({
      nombre,
      size:
        cruda === null
          ? null
          : cruda
              .replace(/!\s*important/i, '')
              .trim()
              .replace(/\s+/g, ' '),
    });
    // El barrido se reanuda DESPUES de la llave de cierre de esta regla, nunca dentro de ella.
    patron.lastIndex = hasta + 1;
    m = patron.exec(limpio);
  }
  return reglas;
}

// `finDelBloque` y `sinBloquesAnidados` viven en scripts/_css-analisis.mjs y se importan arriba.
// Estaban aqui, y se movieron en el Paso 16 al corregirles un defecto que las dos compartian con el
// otro guardian de impresion: contaban llaves sin saber que una llave puede estar DENTRO de una
// cadena. El encabezado de ese archivo cuenta el caso exacto que la auditoria encontro. Se
// reexportan para no romper a nadie que las importe por su nombre viejo.
export { finDelBloque, sinBloquesAnidados };

// Convierte un token de longitud CSS a milimetros. Devuelve null si no es una longitud absoluta.
export function aMilimetros(token) {
  const m = /^(-?\d+(?:\.\d+)?)(mm|cm|in|pt|pc|px|q)$/i.exec(token.trim());
  if (m === null) {
    return null;
  }
  const factor = A_MM[m[2].toLowerCase()];
  if (factor === undefined) {
    return null;
  }
  return Number(m[1]) * factor;
}

// Busca el papel que coincide con un par de medidas, en cualquiera de las dos orientaciones.
function papelQueCoincide(a, b) {
  for (const p of PAPELES) {
    const vertical =
      Math.abs(a - p.ancho) <= TOLERANCIA_MM && Math.abs(b - p.alto) <= TOLERANCIA_MM;
    const horizontal =
      Math.abs(a - p.alto) <= TOLERANCIA_MM && Math.abs(b - p.ancho) <= TOLERANCIA_MM;
    if (vertical || horizontal) {
      return p;
    }
  }
  return null;
}

// El papel mas parecido y su diferencia, para que el mensaje de error diga a cuanto quedo.
function papelMasParecido(a, b) {
  let mejor = null;
  for (const p of PAPELES) {
    for (const [pa, pb] of [
      [p.ancho, p.alto],
      [p.alto, p.ancho],
    ]) {
      const dist = Math.abs(a - pa) + Math.abs(b - pb);
      if (mejor === null || dist < mejor.dist) {
        mejor = { papel: p, dist, esperadoA: pa, esperadoB: pb };
      }
    }
  }
  return mejor;
}

// Juzga una declaracion de size. Devuelve null si es aceptable, o la falta si no lo es.
export function faltaDeSize(nombre, size) {
  if (size === null) {
    return {
      pagina: nombre,
      size: '(sin declarar)',
      motivo:
        'la regla @page no declara ningun tamano, de modo que el papel queda a merced de lo que ' +
        'el usuario tenga seleccionado en el dialogo de impresion y la maquetacion verificada no ' +
        'se puede sostener. Declare el tamano con una palabra de papel normalizado.',
    };
  }

  const tokens = size.toLowerCase().split(' ').filter(Boolean);

  // Caso 1: palabra de papel normalizado, con o sin orientacion.
  const palabras = tokens.filter((t) => PALABRAS_PAPEL.includes(t));
  const orientaciones = tokens.filter((t) => PALABRAS_ORIENTACION.includes(t));
  if (palabras.length === 1 && palabras.length + orientaciones.length === tokens.length) {
    return null;
  }
  // «auto», «portrait» o «landscape» a secas dejan el papel sin fijar.
  if (palabras.length === 0 && tokens.every((t) => PALABRAS_ORIENTACION.includes(t))) {
    return {
      pagina: nombre,
      size,
      motivo:
        'declara solo la orientacion y ningun papel, de modo que la caja de pagina depende de lo ' +
        'que el usuario elija en el dialogo. Nombre el papel: por ejemplo «letter landscape».',
    };
  }

  // Caso 2: dos medidas explicitas.
  const medidas = tokens.map((t) => aMilimetros(t));
  if (tokens.length === 2 && medidas.every((v) => v !== null)) {
    const [a, b] = medidas;
    const papel = papelQueCoincide(a, b);
    if (papel !== null) {
      return null;
    }
    const cerca = papelMasParecido(a, b);
    const dif = (x, y) => (x - y >= 0 ? `+${(x - y).toFixed(2)}` : (x - y).toFixed(2));
    return {
      pagina: nombre,
      size,
      motivo:
        `declara ${a.toFixed(2)} x ${b.toFixed(2)} mm, que no corresponde a ningun papel real. El ` +
        `mas parecido es ${cerca.papel.nombre}, de ${cerca.esperadoA.toFixed(2)} x ` +
        `${cerca.esperadoB.toFixed(2)} mm: la declaracion se desvia ${dif(a, cerca.esperadoA)} mm ` +
        `en una dimension y ${dif(b, cerca.esperadoB)} mm en la otra. Una caja MAS GRANDE que el ` +
        'papel manda el excedente a una hoja adicional que sale en blanco; una MAS PEQUENA deja ' +
        'margenes que el diseno no puso. Declare el papel por su palabra o con la medida exacta.',
    };
  }

  return {
    pagina: nombre,
    size,
    motivo:
      'no se pudo interpretar como una palabra de papel normalizado ni como dos medidas absolutas. ' +
      'Un tamano de papel no puede depender de la tipografia ni de la ventana (em, rem, %, vh).',
  };
}

// ===================================================================================
// LA CAUSA DEMOSTRADA DE LA HOJA FINAL EN BLANCO: UNA ALTURA DE PANTALLA QUE LLEGA AL PAPEL
// ===================================================================================
// 2026-11-20. Hubo TRES explicaciones de la misma hoja en blanco y las dos primeras eran falsas. La
// primera, que la caja de pagina del acta excedia el papel en 0.3 mm: la reimpresion la desmintio,
// porque con la medida corregida la hoja seguia ahi. La segunda, que habia dos contextos de pagina en
// el mismo flujo impreso: la medicion en PDF la desmintio tambien, porque el caso minimo con la
// altura de pantalla y SIN ninguna pagina con nombre produce la hoja de mas igual.
//
// LA CAUSA DEMOSTRADA, contando las paginas de PDFs impresos de verdad con Chrome: una regla
// `html, body { height: 100% }` que no esta acotada a `screen` llega al papel, donde el 100% se
// resuelve contra el area de la pagina, y produce SIEMPRE una hoja adicional sin tinta. Medido: con
// la regla, dos paginas; sin ella, una; con la regla pero anulada en `@media print`, una. En este
// proyecto la regla vive en `src/estilos/tailwind.css`, en su capa base, y hace falta en pantalla.
//
// QUE COMPRUEBA ESTA FUNCION. Que la hoja de impresion ANULE, dentro de su `@media print`, cualquier
// altura que `html` o `body` reciban fuera de ella. No lee tailwind.css ni las otras hojas -no
// necesita saber de donde viene la altura-: exige que la hoja de impresion la neutralice, que es la
// unica defensa que no depende de lo que haga el resto del proyecto. Es una comprobacion de
// DECLARACION, como las demas: no demuestra que el PDF salga en una hoja, cosa que solo demuestra
// reimprimir y contar las paginas del archivo.
export function faltasDeAlturaEnPapel(css) {
  const limpio = sinComentarios(css);
  const bloque = /@media\s+print\s*\{/i.exec(limpio);
  if (bloque === null) {
    return [
      {
        pagina: '(hoja de impresion)',
        size: '(sin @media print)',
        motivo:
          'la hoja no declara ningun bloque @media print, de modo que no puede anular nada de lo que ' +
          'la pantalla le imponga al papel.',
      },
    ];
  }
  // Se busca una regla que fije html y body a una altura automatica. Se admiten las dos escrituras:
  // los dos selectores en un bloque conjunto, o uno en cada bloque.
  const anula = (sel) =>
    new RegExp(
      `(^|[,{}])\\s*${sel}\\s*(,[^{}]*)?\\{[^}]*height\\s*:\\s*auto\\s*!important`,
      'i',
    ).test(limpio) ||
    new RegExp(
      `html\\s*,\\s*body\\s*\\{[^}]*height\\s*:\\s*auto\\s*!important`,
      'i',
    ).test(limpio);

  if (anula('html') && anula('body')) {
    return [];
  }
  return [
    {
      pagina: '(hoja de impresion)',
      size: '(altura de pantalla sin anular)',
      motivo:
        'el @media print no anula la altura de html y body. Una regla de pantalla como ' +
        '«html, body { height: 100% }» -que este proyecto tiene en src/estilos/tailwind.css, y que en ' +
        'pantalla hace falta- llega al papel si no esta acotada a screen, y alli el 100% se resuelve ' +
        'contra el area de la pagina: eso produce SIEMPRE una hoja final en blanco, sin depender del ' +
        'tamano del papel ni de cuanto se llene la hoja. Declare en el @media print ' +
        '«html, body { height: auto !important; min-height: 0 !important; }».',
    },
  ];
}

// =====================================================================================
// UNA REGLA QUE SOLO PISA UNA CAJA DE MARGEN NO DECLARA LA GEOMETRIA DE LA PAGINA, Y NO SE LE PUEDE
// EXIGIR EL `size`. 2026-11-21, Paso 16.
// =====================================================================================
// La condicion del propietario -que cada hoja lleve el consecutivo del documento junto a «Pagina X
// de Y»- solo se puede cumplir generando una regla @page con ese consecutivo dentro en el momento de
// componer el documento, porque una caja de margen no es un elemento del arbol y no puede leer nada
// del contenido (el porque completo esta en src/documentos/NumeracionPagina.tsx). Esa regla generada
// declara UNICAMENTE `content`: el papel, el margen y la tipografia siguen viviendo una sola vez en
// src/estilos/impresion.css y se aplican por cascada de propiedades.
// Este guardian la delataba como «no declara ningun tamano», y tenia razon en el caso general: una
// regla @page sin size deja el papel a merced del dialogo de impresion. Lo que le faltaba era
// distinguir la regla que DEFINE una pagina de la que solo la RETOCA.
// LA TOLERANCIA ES ESTRECHA A PROPOSITO, y conviene entender sus dos limites porque de ellos depende
// que el guardian siga sirviendo. Se perdona la AUSENCIA de size, nunca un size equivocado: un papel
// que no corresponde al real se sigue delatando aunque haya diez reglas mas de la misma pagina. Y se
// perdona solo cuando ALGUNA OTRA regla de ESE MISMO nombre, en ESTE MISMO archivo, declara una
// geometria que el guardian acepta: si nadie la declara, la falta se informa igual, de modo que
// olvidar el size de una pagina nueva sigue siendo un error y no un retoque.
// La comparacion se hace sobre el nombre sin pseudoclases, porque `@page acta:first` y `@page acta`
// son la misma pagina y el papel lo fija una sola de las dos.
export function faltasDeHoja(css, exigidas = []) {
  const reglas = reglasDePagina(css);
  const sinPseudo = (nombre) => nombre.replace(/:.*$/, '');
  const conGeometriaValida = new Set(
    reglas
      .filter((r) => r.size !== null && faltaDeSize(r.nombre, r.size) === null)
      .map((r) => sinPseudo(r.nombre)),
  );
  const faltas = reglas
    .map((r) => {
      if (r.size === null && conGeometriaValida.has(sinPseudo(r.nombre))) {
        return null;
      }
      return faltaDeSize(r.nombre, r.size);
    })
    .filter((f) => f !== null);
  // Las paginas con nombre que el archivo debe declarar. Un archivo que las perdio no puede dar
  // verde por no tener nada que juzgar: es el hueco (d) que la auditoria del 2026-11-20 sondeo.
  const declaradas = new Set(reglas.map((r) => r.nombre.replace(/:.*$/, '')));
  for (const nombre of exigidas) {
    if (!declaradas.has(nombre)) {
      faltas.push({
        pagina: nombre,
        size: '(la regla no existe)',
        motivo:
          'el archivo ya no declara esta pagina con nombre, de modo que el documento que la usa ' +
          'quedaria con el papel por omision del dialogo de impresion. Si se renombro a proposito, ' +
          'actualice la lista PAGINAS_EXIGIDAS de este guardian.',
      });
    }
  }
  return faltas;
}

export function describirFaltas(faltas) {
  return faltas
    .map((f) => `  - @page ${f.pagina} (size: ${f.size}): ${f.motivo}`)
    .join('\n');
}

// ===================================================================================
// AUTOCONTROL
// ===================================================================================
// Un guardian sin autocontrol no sirve: si el detector se rompe, calla y da luz verde. El caso 1 es
// el CONTROL POSITIVO tomado del texto real que fallo, de modo que la prueba no caduca cuando la
// hoja se corrija.
function autocontrol() {
  const casos = [
    {
      nombre:
        '1. CONTROL POSITIVO, el texto real que costo la hoja en blanco: 216mm 140mm es delatado',
      css: '@media print { @page entrega { size: 216mm 140mm; margin: 8mm; } }',
      esperaFalta: true,
      // El mensaje tiene que nombrar la media carta y la desviacion, que es lo que el propietario
      // necesita para entender por que una medida casi igual produce una hoja de mas.
      exigeEnMensaje: ['media carta', '+0.30'],
    },
    {
      nombre: '2. La correccion de ese caso, en pulgadas exactas, pasa',
      css: '@media print { @page entrega { size: 8.5in 5.5in; margin: 7.5mm; } }',
      esperaFalta: false,
    },
    {
      nombre: '3. La misma medida en milimetros exactos tambien pasa',
      css: '@page entrega { size: 215.9mm 139.7mm; }',
      esperaFalta: false,
    },
    {
      nombre: '4. Las palabras de papel normalizado con orientacion pasan',
      css: '@page orden { size: letter portrait; } @page acta { size: letter landscape; }',
      esperaFalta: false,
    },
    {
      nombre: '5. Una palabra de papel sin orientacion pasa',
      css: '@page x { size: a4; }',
      esperaFalta: false,
    },
    {
      nombre: '6. Una regla @page sin size es delatada',
      css: '@page x { margin: 10mm; }',
      esperaFalta: true,
      exigeEnMensaje: ['no declara ningun tamano'],
    },
    {
      nombre: '7. Solo la orientacion, sin papel, es delatada',
      css: '@page x { size: landscape; }',
      esperaFalta: true,
      exigeEnMensaje: ['solo la orientacion'],
    },
    {
      nombre: '8. Una medida relativa es delatada',
      css: '@page x { size: 20em 30em; }',
      esperaFalta: true,
      exigeEnMensaje: ['no puede depender de la tipografia'],
    },
    {
      nombre: '9. Una medida que no es ningun papel es delatada',
      css: '@page x { size: 300mm 400mm; }',
      esperaFalta: true,
    },
    {
      nombre:
        '10. El tamano declarado al reves (horizontal) coincide igual: no se exige la orientacion vertical',
      css: '@page x { size: 279.4mm 215.9mm; }',
      esperaFalta: false,
    },
    {
      nombre: '11. Un size dentro de un COMENTARIO no se juzga',
      css: '@media print { /* @page viejo { size: 216mm 140mm; } */ @page x { size: letter; } }',
      esperaFalta: false,
    },
    {
      nombre: '12. La conversion de unidades funciona: 8.5in son 215.9mm',
      css: null,
      comprobar: () => Math.abs(aMilimetros('8.5in') - 215.9) < 0.001,
    },
    // Los seis casos siguientes son FALSOS NEGATIVOS Y FALSOS POSITIVOS que la auditoria de
    // interfaz e impresion del 2026-11-20 encontro sondeando este guardian. Ninguno estaba en el
    // repositorio, pero un detector que los deja pasar no sirve de barrera: cada uno queda aqui como
    // control positivo de su propia correccion.
    {
      nombre:
        '13. DOS declaraciones de size: se juzga la ULTIMA, que es la que CSS aplica',
      css: '@page entrega { size: 215.9mm 139.7mm; size: 216mm 140mm; }',
      esperaFalta: true,
      exigeEnMensaje: ['media carta'],
    },
    {
      nombre: '14. Una regla con pseudoclase se detecta y se juzga',
      css: '@page entrega:first { size: 216mm 140mm; }',
      esperaFalta: true,
    },
    {
      nombre: '15. Una regla con pseudoclase y sin nombre tambien se detecta',
      css: '@page :first { size: 300mm 400mm; }',
      esperaFalta: true,
    },
    {
      nombre:
        '16. @PAGE en mayusculas se detecta: CSS no distingue mayusculas en una regla «at»',
      css: '@PAGE entrega { SIZE: 216mm 140mm; }',
      esperaFalta: true,
    },
    {
      nombre: '17. FALSO POSITIVO corregido: size con !important es valido y pasa',
      css: '@page x { size: letter portrait !important; }',
      esperaFalta: false,
    },
    {
      nombre:
        '18. Un archivo sin ninguna regla @page NO da verde cuando se exigen paginas con nombre',
      css: '@media print { .doc-entrega { font-size: 7.5pt; } }',
      exigidas: ['entrega'],
      esperaFalta: true,
      exigeEnMensaje: ['la regla no existe'],
    },
    {
      nombre: '19. Y con las paginas exigidas presentes, pasa',
      css: '@page entrega { size: 8.5in 5.5in; }',
      exigidas: ['entrega'],
      esperaFalta: false,
    },
    // Los tres ultimos vigilan la CAUSA DEMOSTRADA de la hoja en blanco. El 20 es el control
    // positivo: una hoja de impresion que no anula la altura de pantalla, que es como estuvo esta
    // hoja hasta el 2026-11-20 y lo que, medido en PDF, produce la hoja de mas.
    {
      nombre:
        '20. CONTROL POSITIVO de la causa demostrada: un @media print que no anula la altura es delatado',
      css: '@media print { @page conteo { size: letter portrait; } .doc-conteo { page: conteo; } }',
      altura: true,
      esperaFalta: true,
      exigeEnMensaje: ['hoja final en blanco', 'height: auto !important'],
    },
    {
      nombre: '21. Con la anulacion de altura en un bloque conjunto, pasa',
      css: '@media print { html, body { height: auto !important; min-height: 0 !important; } }',
      altura: true,
      esperaFalta: false,
    },
    {
      nombre: '22. Anular solo body, dejando html con la altura de pantalla, es delatado',
      css: '@media print { body { height: auto !important; } }',
      altura: true,
      esperaFalta: true,
    },
    // Casos 23 a 25. Cajas de margen anidadas dentro de @page, el mecanismo de «Pagina X de Y».
    // Los tres existen porque el detector anterior cortaba el cuerpo en la primera llave de
    // cierre, que con una caja de margen es la de la caja y no la de la regla.
    {
      nombre: '23. Un @page con caja de margen anidada conserva su size y pasa',
      css:
        '@media print { @page acta { size: letter landscape; margin: 10mm; ' +
        "@bottom-right { content: 'Pagina ' counter(page); font-size: 8pt; } } }",
      exigidas: ['acta'],
      esperaFalta: false,
    },
    {
      nombre:
        '24. CONTROL POSITIVO: con la caja de margen declarada ANTES del size, un papel falso sigue siendo delatado',
      css:
        '@media print { @page entrega { ' +
        '@bottom-right { content: counter(page); } size: 216mm 140mm; } }',
      esperaFalta: true,
      exigeEnMensaje: ['media carta'],
    },
    {
      nombre:
        '25. Una declaracion dentro de la caja de margen no se toma como el size de la pagina',
      css:
        '@media print { @page x { size: letter portrait; ' +
        '@bottom-center { size: 300mm 400mm; } } }',
      esperaFalta: false,
    },
    // Casos 27 y 28. CONTROLES POSITIVOS del defecto que la auditoria del Paso 16 le encontro a
    // este analizador: contaba llaves sin saber que una llave puede ir DENTRO de una cadena. Con
    // `content: "{"` el conteo abria un nivel que no cerraba nunca, se tragaba el resto del archivo
    // y la segunda regla -con un papel que no existe- no se juzgaba. Con `content: "}"` se invertia
    // y denunciaba una falta inexistente en la primera.
    {
      nombre:
        '27. CONTROL POSITIVO: una llave de apertura dentro de una cadena no esconde la regla siguiente',
      css:
        '@media print { @page a { size: letter portrait; @bottom-right { content: "{"; } } ' +
        '@page entrega { size: 216mm 140mm; } }',
      esperaFalta: true,
      exigeEnMensaje: ['media carta'],
    },
    {
      nombre:
        '28. CONTROL POSITIVO: una llave de cierre dentro de una cadena no inventa una regla sin size',
      css: '@media print { @page a { size: letter portrait; @bottom-right { content: "}"; } } }',
      esperaFalta: false,
    },
    {
      nombre:
        '29. El caso real del Paso 16: la regla generada que solo pisa la caja de margen no se exige size',
      css:
        '@media print { @page orden { size: letter portrait; margin: 14mm; ' +
        "@bottom-right { content: 'Página ' counter(page); } } } " +
        "@media print{@page orden{@bottom-right{content:'OP-2026-000091 · Página ' counter(page) ' de ' counter(pages);}}}",
      esperaFalta: false,
    },
    {
      nombre:
        '30. CONTROL POSITIVO: si NADIE declara la geometria de esa pagina, la falta se informa igual',
      css: "@media print{@page orden{@bottom-right{content:'OP-2026-000091 · Página ' counter(page);}}}",
      esperaFalta: true,
      exigeEnMensaje: ['orden', 'no declara ningun tamano'],
    },
    {
      nombre:
        '31. CONTROL POSITIVO: un papel equivocado se sigue delatando aunque otra regla lo retoque',
      css:
        '@media print { @page entrega { size: 216mm 140mm; } } ' +
        "@media print{@page entrega{@bottom-right{content:'x';}}}",
      esperaFalta: true,
      exigeEnMensaje: ['media carta'],
    },
    {
      nombre:
        '32. CONTROL POSITIVO: una geometria invalida no habilita el perdon del retoque sin size',
      css: '@page x { size: landscape; } @page x { @bottom-right { content: "y"; } }',
      esperaFalta: true,
      exigeEnMensaje: ['solo la orientacion', 'no declara ningun tamano'],
    },
    {
      nombre:
        '33. La pseudoclase comparte la geometria de su pagina: @page acta:first sin size pasa',
      css: '@page acta { size: letter landscape; } @page acta:first { margin: 20mm; }',
      esperaFalta: false,
    },
    {
      nombre:
        '26. Dos @page seguidos, el primero con caja de margen, se leen los dos (el barrido no se queda dentro)',
      comprobar: () => {
        const reglas = reglasDePagina(
          '@page orden { size: letter portrait; @bottom-right { content: counter(page); } } ' +
            '@page acta { size: letter landscape; }',
        );
        return (
          reglas.length === 2 &&
          reglas[0].nombre === 'orden' &&
          reglas[0].size === 'letter portrait' &&
          reglas[1].nombre === 'acta' &&
          reglas[1].size === 'letter landscape'
        );
      },
    },
  ];

  let fallaron = 0;
  for (const c of casos) {
    let ok;
    if (c.comprobar) {
      ok = c.comprobar();
    } else {
      const faltas = c.altura
        ? faltasDeAlturaEnPapel(c.css)
        : faltasDeHoja(c.css, c.exigidas ?? []);
      ok = c.esperaFalta ? faltas.length > 0 : faltas.length === 0;
      if (ok && c.esperaFalta && c.exigeEnMensaje) {
        const texto = describirFaltas(faltas);
        ok = c.exigeEnMensaje.every((f) => texto.includes(f));
      }
    }
    if (!ok) {
      console.error(`[AUTOCONTROL FALLO] ${c.nombre}`);
      fallaron += 1;
    }
  }
  return fallaron;
}

function principal() {
  const fallaronAuto = autocontrol();
  if (fallaronAuto > 0) {
    console.error(
      `\nEl autocontrol del guardian de tamano de pagina fallo en ${fallaronAuto} caso(s). El ` +
        'detector no es de fiar y no se juzga la hoja hasta repararlo.',
    );
    process.exit(1);
  }

  let totalReglas = 0;
  const errores = [];
  const resumen = [];

  for (const relativa of ARCHIVOS) {
    const css = readFileSync(join(RAIZ, relativa), 'utf8');
    const reglas = reglasDePagina(css);
    const faltas = [
      ...faltasDeHoja(css, PAGINAS_EXIGIDAS[relativa] ?? []),
      // La anulacion de la altura solo se exige en la hoja de produccion: los ejemplos de docs son
      // archivos autocontenidos y no heredan la capa base de la aplicacion.
      ...(relativa === join('src', 'estilos', 'impresion.css')
        ? faltasDeAlturaEnPapel(css)
        : []),
    ];
    totalReglas += reglas.length;
    if (faltas.length > 0) {
      errores.push(`${relativa}:\n${describirFaltas(faltas)}`);
    }
    resumen.push(
      // Una regla sin size es un retoque de caja de margen -el consecutivo en el pie de cada hoja- y
      // se nombra como tal en el resumen: imprimir «null» invitaria a leerlo como un defecto.
      `${relativa} -> ${reglas.map((r) => `${r.nombre}: ${r.size === null ? '(retoque de caja de margen)' : r.size}`).join('; ') || 'sin reglas @page'}`,
    );
  }

  if (errores.length > 0) {
    console.error(
      'ERROR: hay regla(s) @page cuya caja de pagina no corresponde a un papel real.\n' +
        errores.join('\n') +
        '\n\nUna caja de pagina mas grande que el papel manda su excedente a una hoja adicional que ' +
        'sale EN BLANCO, que es lo que le ocurrio al acta de entrega el 2026-11-20. Ver la ' +
        'restriccion 6 de documentos impresos en CLAUDE.md.',
    );
    process.exit(1);
  }

  console.log(
    `OK: ${totalReglas} regla(s) @page revisada(s) en ${ARCHIVOS.length} archivo(s); todas ` +
      `declaran un papel real. ${resumen.join(' | ')}. Autocontrol del guardian en verde.`,
  );
}

// Se ejecuta solo cuando se invoca el guion directamente; asi una prueba puede importar sus
// funciones sin disparar la verificacion de la hoja.
if (process.argv[1]?.endsWith('verificar-tamano-pagina-impresion.mjs')) {
  principal();
}
