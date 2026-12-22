// NOTA DE IMPLEMENTACION, propuesta de Claude sujeta a revision del propietario. Inspector de los
// PDF que produce la impresion de los documentos. No forma parte del contrato original.
//
// POR QUE EXISTE. La restriccion 6 de documentos impresos de CLAUDE.md ordena que todo diagnostico
// de impresion se confirme REIMPRIMIENDO A PDF Y CONTANDO LAS PAGINAS DEL ARCHIVO, nunca por
// coherencia con el sintoma. Esa orden se cumplio en los Pasos 10, 12 y 15 a mano, y no dejo en el
// repositorio ninguna herramienta: cada vez que hubo que volver a medir, hubo que volver a
// improvisar el metodo. Este guion es ese metodo, escrito una sola vez.
//
// QUE MIDE, Y POR QUE ESO SE PUEDE MEDIR. Un PDF de Chrome guarda sus objetos en flujos
// comprimidos, de modo que no se puede leer con un editor de texto ni con una busqueda simple.
// Inflando esos flujos se obtienen tres hechos que SI son observables sobre el archivo, y que son
// justamente los que las restricciones de documentos impresos han costado:
//
//   1. EL NUMERO DE PAGINAS, contando los objetos de pagina del arbol. Es el dato que exige la
//      restriccion 6, y el unico que delata una hoja final en blanco de mas.
//   2. EL TEXTO DE CADA PAGINA, decodificado con el mapa ToUnicode que Chrome incrusta por cada
//      fuente. Hace falta porque las fuentes van con subconjunto de glifos: los codigos del flujo
//      de contenido NO son ASCII y una busqueda directa sobre el archivo no encuentra ni una
//      palabra. Con el texto por pagina se puede comprobar que un rotulo llego al papel, que una
//      fecha no se partio en dos y en que hoja quedo cada bloque.
//   3. EL COLOR, leyendo los operadores de color del flujo de contenido (rg, RG, k, K, g, G, sc,
//      scn) y el espacio de color de las imagenes incrustadas. Es la unica forma de demostrar la
//      monocromia sobre el DOCUMENTO y no sobre la intencion, como exige la decision D5.
//
// QUE NO MIDE, Y HAY QUE SEGUIR MIRANDO A OJO. No mide legibilidad. Que una celda no pise a su
// vecina es una medicion de maquetacion: este guion ve el texto y su posicion aproximada, no las
// cajas que el motor calculo. La lista de lo que se revisa a ojo sobre la hoja esta en la
// restriccion 5 de documentos impresos de CLAUDE.md y sigue vigente entera.
//
// Uso:
//   node scripts/inspeccionar-pdf-impresion.mjs <archivo.pdf> [--texto] [--buscar "cadena"]
//   node scripts/inspeccionar-pdf-impresion.mjs --autocontrol
//
// Salida: una linea de resumen por archivo, con el numero de paginas, si la ultima pagina esta en
// blanco y si hay color. Con --texto imprime el texto de cada pagina. Con --buscar informa en que
// paginas aparece la cadena. Devuelve codigo 1 si el archivo no se puede leer.

import { readFileSync, existsSync } from 'node:fs';
import { inflateSync, inflateRawSync, deflateSync } from 'node:zlib';

// ---------------------------------------------------------------------------------------------
// Inflado de flujos
// ---------------------------------------------------------------------------------------------

// Un flujo de PDF puede venir con cabecera zlib o sin ella. Se intentan las dos formas y se
// devuelve nulo si ninguna funciona: un flujo que no es Flate (una imagen JPEG, por ejemplo) no es
// un error, simplemente no se inspecciona su contenido.
function inflar(crudo) {
  for (const fn of [inflateSync, inflateRawSync]) {
    try {
      return fn(crudo);
    } catch {
      // Se intenta la siguiente forma.
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Lectura de los objetos del archivo
// ---------------------------------------------------------------------------------------------

// Devuelve un mapa numero de objeto -> { diccionario, flujo }. Recorre el archivo buscando
// "N G obj" en lugar de seguir la tabla de referencias cruzadas: es mas tosco, pero no depende de
// que la tabla este intacta y basta para inspeccionar.
function leerObjetos(buf) {
  const texto = buf.toString('latin1');
  const objetos = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(texto)) !== null) {
    const numero = Number(m[1]);
    const desde = m.index + m[0].length;
    const hasta = texto.indexOf('endobj', desde);
    if (hasta < 0) {
      continue;
    }
    const cuerpo = texto.slice(desde, hasta);
    const iniFlujo = cuerpo.indexOf('stream');
    let diccionario = cuerpo;
    let flujo = null;
    if (iniFlujo >= 0) {
      diccionario = cuerpo.slice(0, iniFlujo);
      let d = desde + iniFlujo + 'stream'.length;
      if (buf[d] === 0x0d) d++;
      if (buf[d] === 0x0a) d++;
      const finFlujo = texto.indexOf('endstream', d);
      if (finFlujo > d) {
        flujo = buf.subarray(d, finFlujo);
      }
    }
    objetos.set(numero, { diccionario, flujo });
  }
  return objetos;
}

// Los PDF modernos meten la mayoria de los objetos pequenos dentro de flujos de objetos
// (/Type /ObjStm), de modo que el barrido anterior no los ve. Aqui se abren y se agregan al mapa.
// La cabecera del flujo inflado es una lista de pares "numero desplazamiento", y los objetos
// empiezan en /First.
function expandirFlujosDeObjetos(objetos) {
  for (const [, obj] of [...objetos]) {
    if (!obj.flujo || !/\/Type\s*\/ObjStm/.test(obj.diccionario)) {
      continue;
    }
    const datos = inflar(obj.flujo);
    if (!datos) {
      continue;
    }
    const n = Number((obj.diccionario.match(/\/N\s+(\d+)/) || [])[1] || 0);
    const primero = Number((obj.diccionario.match(/\/First\s+(\d+)/) || [])[1] || 0);
    const texto = datos.toString('latin1');
    const cabecera = texto.slice(0, primero).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) {
      const numero = cabecera[i * 2];
      const desplazamiento = cabecera[i * 2 + 1];
      if (!Number.isFinite(numero) || !Number.isFinite(desplazamiento)) {
        continue;
      }
      const inicio = primero + desplazamiento;
      const fin = i + 1 < n ? primero + cabecera[i * 2 + 3] : texto.length;
      if (objetos.has(numero)) {
        continue;
      }
      objetos.set(numero, { diccionario: texto.slice(inicio, fin), flujo: null });
    }
  }
  return objetos;
}

function referencia(texto, clave) {
  const m = texto.match(new RegExp('/' + clave + '\\s+(\\d+)\\s+\\d+\\s+R'));
  return m ? Number(m[1]) : null;
}

// ---------------------------------------------------------------------------------------------
// Arbol de paginas
// ---------------------------------------------------------------------------------------------

// Devuelve los numeros de objeto de las paginas, EN EL ORDEN DEL DOCUMENTO. El orden importa: una
// hoja en blanco al final no es lo mismo que una al principio, y la restriccion 6 pregunta por la
// ultima. Si no se encuentra el arbol se cae a recorrer los objetos de pagina por numero, que en
// los PDF de Chrome coincide con el orden de impresion.
function paginasEnOrden(objetos) {
  let raizPaginas = null;
  for (const [, obj] of objetos) {
    if (/\/Type\s*\/Catalog/.test(obj.diccionario)) {
      raizPaginas = referencia(obj.diccionario, 'Pages');
      break;
    }
  }
  const orden = [];
  const visitados = new Set();
  const bajar = (numero) => {
    if (numero === null || visitados.has(numero)) {
      return;
    }
    visitados.add(numero);
    const obj = objetos.get(numero);
    if (!obj) {
      return;
    }
    if (/\/Type\s*\/Page\b(?!s)/.test(obj.diccionario)) {
      orden.push(numero);
      return;
    }
    const kids = obj.diccionario.match(/\/Kids\s*\[([^\]]*)\]/);
    if (!kids) {
      return;
    }
    for (const r of kids[1].matchAll(/(\d+)\s+\d+\s+R/g)) {
      bajar(Number(r[1]));
    }
  };
  bajar(raizPaginas);
  if (orden.length > 0) {
    return orden;
  }
  for (const [numero, obj] of [...objetos].sort((a, b) => a[0] - b[0])) {
    if (/\/Type\s*\/Page\b(?!s)/.test(obj.diccionario)) {
      orden.push(numero);
    }
  }
  return orden;
}

// ---------------------------------------------------------------------------------------------
// MEDIDA DE CADA HOJA. 2026-11-25.
// ---------------------------------------------------------------------------------------------
// Se agrego porque el tamano de cada hoja fue la evidencia que identifico un defecto que el conteo
// de paginas no podia identificar: los cuatro documentos impresos desde la aplicacion salian con una
// segunda hoja en blanco, y esa hoja medida SIEMPRE 612 x 792 puntos -carta vertical, la pagina por
// omision del navegador- incluso en el acta de recepcion, que es carta HORIZONTAL, y en el acta de
// entrega, que es media carta. Contar paginas dice que sobra una; medirlas dice de donde viene, que
// es de una caja que quedo fuera de la pagina con nombre del documento. Sin la medida, el
// diagnostico se queda en hipotesis.
// El MediaBox se HEREDA del nodo padre del arbol de paginas cuando la hoja no lo declara, de modo
// que se sube por /Parent hasta encontrarlo. Una hoja sin MediaBox en ninguna parte se informa como
// desconocida y no se inventa un tamano.
function medidaDePagina(objetos, numeroPagina) {
  let numero = numeroPagina;
  const visitados = new Set();
  while (numero !== null && !visitados.has(numero)) {
    visitados.add(numero);
    const obj = objetos.get(numero);
    if (!obj) {
      return null;
    }
    const m = obj.diccionario.match(
      /\/MediaBox\s*\[\s*(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s*\]/,
    );
    if (m) {
      const ancho = Math.round((Number(m[3]) - Number(m[1])) * 100) / 100;
      const alto = Math.round((Number(m[4]) - Number(m[2])) * 100) / 100;
      return { ancho, alto };
    }
    numero = referencia(obj.diccionario, 'Parent');
  }
  return null;
}

// Nombre del papel para la medida, si corresponde a uno conocido. Sirve para que el informe diga
// «carta vertical» en lugar de solo dos numeros, que es lo que delata la pagina por omision.
const PAPELES_EN_PUNTOS = [
  { nombre: 'carta vertical', ancho: 612, alto: 792 },
  { nombre: 'carta horizontal', ancho: 792, alto: 612 },
  { nombre: 'media carta horizontal', ancho: 612, alto: 396 },
  { nombre: 'media carta vertical', ancho: 396, alto: 612 },
  { nombre: 'A4 vertical', ancho: 595.28, alto: 841.89 },
  { nombre: 'A4 horizontal', ancho: 841.89, alto: 595.28 },
  { nombre: 'oficio vertical', ancho: 612, alto: 1008 },
];

export function nombreDelPapel(medida) {
  if (!medida) {
    return 'desconocido';
  }
  for (const p of PAPELES_EN_PUNTOS) {
    if (Math.abs(p.ancho - medida.ancho) < 1 && Math.abs(p.alto - medida.alto) < 1) {
      return p.nombre;
    }
  }
  return 'papel no normalizado';
}

// ---------------------------------------------------------------------------------------------
// Mapa ToUnicode: de codigo de glifo a caracter
// ---------------------------------------------------------------------------------------------

// Sin esto no hay texto. Chrome incrusta las fuentes con subconjunto de glifos, de modo que el
// flujo de contenido no dice "Acta" sino los codigos internos de esos cuatro glifos en esa fuente.
// El mapa ToUnicode es la tabla que el propio PDF trae para deshacer esa traduccion.
function leerToUnicode(datos) {
  const texto = datos.toString('latin1');
  const mapa = new Map();
  let bytesDeCodigo = 2;
  const espacio = texto.match(/begincodespacerange([\s\S]*?)endcodespacerange/);
  if (espacio) {
    const primero = espacio[1].match(/<([0-9A-Fa-f]+)>/);
    if (primero) {
      bytesDeCodigo = Math.max(1, Math.round(primero[1].length / 2));
    }
  }
  for (const bloque of texto.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const par of bloque[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) {
      mapa.set(parseInt(par[1], 16), desdeUtf16(par[2]));
    }
  }
  for (const bloque of texto.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const fila of bloque[1].matchAll(
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g,
    )) {
      const desde = parseInt(fila[1], 16);
      const hasta = parseInt(fila[2], 16);
      const base = parseInt(fila[3] || '0', 16);
      for (let c = desde; c <= hasta && c - desde < 65536; c++) {
        mapa.set(c, String.fromCodePoint(base + (c - desde)));
      }
    }
  }
  return { mapa, bytesDeCodigo };
}

function desdeUtf16(hex) {
  let salida = '';
  for (let i = 0; i + 3 < hex.length + 1; i += 4) {
    const trozo = hex.slice(i, i + 4);
    if (trozo.length < 4) {
      break;
    }
    salida += String.fromCharCode(parseInt(trozo, 16));
  }
  return salida;
}

// Fuentes de una pagina: nombre del recurso (/F1) -> mapa ToUnicode.
function fuentesDePagina(objetos, numeroPagina) {
  const pagina = objetos.get(numeroPagina);
  const fuentes = new Map();
  if (!pagina) {
    return fuentes;
  }
  let recursos = pagina.diccionario;
  const refRecursos = referencia(pagina.diccionario, 'Resources');
  if (refRecursos !== null && objetos.has(refRecursos)) {
    recursos = objetos.get(refRecursos).diccionario;
  }
  const bloqueFuentes = recursos.match(/\/Font\s*<<([\s\S]*?)>>/);
  if (!bloqueFuentes) {
    return fuentes;
  }
  for (const f of bloqueFuentes[1].matchAll(/\/([^\s/]+)\s+(\d+)\s+\d+\s+R/g)) {
    const objFuente = objetos.get(Number(f[2]));
    if (!objFuente) {
      continue;
    }
    // La fuente puede ser compuesta (Type0) y llevar el ToUnicode en su propio diccionario.
    const refUnicode = referencia(objFuente.diccionario, 'ToUnicode');
    if (refUnicode === null) {
      continue;
    }
    const objUnicode = objetos.get(refUnicode);
    if (!objUnicode || !objUnicode.flujo) {
      continue;
    }
    const datos = inflar(objUnicode.flujo);
    if (!datos) {
      continue;
    }
    fuentes.set(f[1], leerToUnicode(datos));
  }
  return fuentes;
}

// ---------------------------------------------------------------------------------------------
// Flujo de contenido: texto y color
// ---------------------------------------------------------------------------------------------

function contenidoDePagina(objetos, numeroPagina) {
  const pagina = objetos.get(numeroPagina);
  if (!pagina) {
    return '';
  }
  const numeros = [];
  const unaRef = referencia(pagina.diccionario, 'Contents');
  if (unaRef !== null) {
    numeros.push(unaRef);
  } else {
    const arreglo = pagina.diccionario.match(/\/Contents\s*\[([^\]]*)\]/);
    if (arreglo) {
      for (const r of arreglo[1].matchAll(/(\d+)\s+\d+\s+R/g)) {
        numeros.push(Number(r[1]));
      }
    }
  }
  let salida = '';
  for (const n of numeros) {
    const obj = objetos.get(n);
    if (!obj || !obj.flujo) {
      continue;
    }
    const datos = inflar(obj.flujo);
    salida += datos ? datos.toString('latin1') : '';
  }
  return salida;
}

function decodificarCadena(crudo, fuente) {
  if (!fuente) {
    return crudo;
  }
  const { mapa, bytesDeCodigo } = fuente;
  let salida = '';
  if (bytesDeCodigo === 1) {
    for (const ch of crudo) {
      salida += mapa.get(ch.charCodeAt(0)) ?? '';
    }
    return salida;
  }
  for (let i = 0; i + 1 < crudo.length; i += 2) {
    const codigo = (crudo.charCodeAt(i) << 8) | crudo.charCodeAt(i + 1);
    salida += mapa.get(codigo) ?? '';
  }
  return salida;
}

function literalALatin1(cuerpo) {
  let salida = '';
  for (let i = 0; i < cuerpo.length; i++) {
    const c = cuerpo[i];
    if (c !== '\\') {
      salida += c;
      continue;
    }
    const s = cuerpo[++i];
    if (s === undefined) {
      break;
    }
    if (s >= '0' && s <= '7') {
      let oct = s;
      while (oct.length < 3 && cuerpo[i + 1] >= '0' && cuerpo[i + 1] <= '7') {
        oct += cuerpo[++i];
      }
      salida += String.fromCharCode(parseInt(oct, 8));
      continue;
    }
    salida += { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }[s] ?? s;
  }
  return salida;
}

function hexALatin1(cuerpo) {
  const limpio = cuerpo.replace(/[^0-9A-Fa-f]/g, '');
  let salida = '';
  for (let i = 0; i + 1 < limpio.length; i += 2) {
    salida += String.fromCharCode(parseInt(limpio.slice(i, i + 2), 16));
  }
  return salida;
}

// Recorre el flujo de contenido y devuelve el texto de la pagina y los colores que declara. El
// recorrido es deliberadamente simple: sigue el operador Tf para saber que fuente esta activa, y
// decodifica las cadenas de Tj, TJ, ' y " con el mapa de esa fuente. No interpreta la matriz de
// texto, de modo que el texto sale en el orden en que el documento lo dibuja, que en los PDF de
// Chrome es el orden de lectura.
function leerFlujo(flujo, fuentes) {
  let fuenteActiva = null;
  const partes = [];
  const colores = [];
  const re =
    /\/([^\s/[\]<>()]+)\s+[\d.]+\s+Tf|\(((?:\\.|[^\\()])*)\)\s*(Tj|TJ|'|")|<([0-9A-Fa-f\s]*)>\s*(Tj|TJ|'|")|\[((?:[^[\]]|\[[^\]]*\])*)\]\s*TJ|((?:[\d.]+\s+){1,4})(rg|RG|k|K|g|G|sc|scn|SC|SCN)|(T\*|Td|TD|TL)/g;
  let m;
  while ((m = re.exec(flujo)) !== null) {
    if (m[1] !== undefined) {
      fuenteActiva = fuentes.get(m[1]) ?? null;
      continue;
    }
    if (m[2] !== undefined) {
      partes.push(decodificarCadena(literalALatin1(m[2]), fuenteActiva));
      continue;
    }
    if (m[4] !== undefined) {
      partes.push(decodificarCadena(hexALatin1(m[4]), fuenteActiva));
      continue;
    }
    if (m[6] !== undefined) {
      let juntas = '';
      for (const trozo of m[6].matchAll(/\(((?:\\.|[^\\()])*)\)|<([0-9A-Fa-f\s]*)>/g)) {
        const crudo =
          trozo[1] !== undefined ? literalALatin1(trozo[1]) : hexALatin1(trozo[2]);
        juntas += decodificarCadena(crudo, fuenteActiva);
      }
      partes.push(juntas);
      continue;
    }
    if (m[8] !== undefined) {
      const valores = m[7].trim().split(/\s+/).map(Number);
      colores.push({ operador: m[8], valores });
      continue;
    }
    if (m[9] !== undefined) {
      partes.push('\n');
    }
  }
  return { texto: partes.join(''), colores };
}

// Un color es gris si todos sus componentes de color son iguales. En DeviceGray (g, G) siempre lo
// es. En DeviceRGB (rg, RG) exige r = g = b. En DeviceCMYK (k, K) exige que cian, magenta y
// amarillo sean cero y el tono venga solo del negro.
function esGris({ operador, valores }) {
  const op = operador.toLowerCase();
  if (op === 'g') {
    return true;
  }
  if (op === 'rg' || ((op === 'sc' || op === 'scn') && valores.length === 3)) {
    const [r, g, b] = valores;
    return Math.abs(r - g) < 0.004 && Math.abs(g - b) < 0.004;
  }
  if (op === 'k' || ((op === 'sc' || op === 'scn') && valores.length === 4)) {
    const [c, m, y] = valores;
    return c < 0.004 && m < 0.004 && y < 0.004;
  }
  if ((op === 'sc' || op === 'scn') && valores.length === 1) {
    return true;
  }
  return true;
}

// Imagenes incrustadas que de verdad traen tinta de color al papel.
//
// SE MIRAN LOS PIXELES, NO EL ESPACIO DE COLOR, Y LA DIFERENCIA ES TODA LA CUESTION. La primera
// version de esta funcion denunciaba cualquier imagen declarada en DeviceRGB, y la auditoria del
// Paso 16 mostro por que no sirve: la hoja de impresion convierte el logotipo a escala de grises con
// un filtro de CSS, y Chrome aplica ese filtro al rasterizar e incrusta el resultado EN DeviceRGB
// igualmente, con los tres componentes iguales en cada pixel. Es decir, una imagen perfectamente
// gris declarada en un espacio de color: juzgarla por el espacio daria un falso positivo, y
// -peor- no distinguiria ese caso del logotipo a todo color que llegaria sin el filtro.
// De modo que aqui se inflan los datos y se comprueba pixel a pixel que rojo, verde y azul sean
// iguales. Lo que no se puede decodificar -una imagen JPEG, o una profundidad distinta de ocho
// bits- se informa como NO VERIFICABLE y no como correcta, porque un «no se pudo medir» presentado
// como verde es justamente la clase de silencio que estas herramientas existen para evitar.
function imagenesConTinta(objetos) {
  const encontradas = [];
  for (const [numero, obj] of objetos) {
    if (!/\/Subtype\s*\/Image/.test(obj.diccionario)) {
      continue;
    }
    const espacio = (obj.diccionario.match(/\/ColorSpace\s*\/?([A-Za-z]+)/) || [])[1];
    const filtro = (obj.diccionario.match(/\/Filter\s*\/?([A-Za-z]+)/) || [])[1];
    const bits = Number((obj.diccionario.match(/\/BitsPerComponent\s+(\d+)/) || [])[1]);

    // DeviceGray no puede traer color por definicion: un solo componente por pixel.
    if (espacio === 'DeviceGray' || espacio === 'CalGray') {
      continue;
    }
    if (espacio !== 'DeviceRGB' || filtro !== 'FlateDecode' || bits !== 8 || !obj.flujo) {
      encontradas.push({
        objeto: numero,
        espacio: espacio ?? 'desconocido',
        veredicto: 'NO VERIFICABLE',
        detalle: `filtro ${filtro ?? 'ninguno'}, ${bits || '?'} bits por componente`,
      });
      continue;
    }
    const datos = inflar(obj.flujo);
    if (!datos) {
      encontradas.push({
        objeto: numero,
        espacio,
        veredicto: 'NO VERIFICABLE',
        detalle: 'el flujo de la imagen no se pudo inflar',
      });
      continue;
    }
    let pixelesDeColor = 0;
    let desviacionMaxima = 0;
    for (let i = 0; i + 2 < datos.length; i += 3) {
      const r = datos[i];
      const g = datos[i + 1];
      const b = datos[i + 2];
      const d = Math.max(Math.abs(r - g), Math.abs(g - b), Math.abs(r - b));
      if (d > desviacionMaxima) {
        desviacionMaxima = d;
      }
      // Una tolerancia de un solo nivel sobre 255 absorbe el redondeo del rasterizado sin dejar
      // pasar color de verdad: el rojo saturado del logotipo de prueba desvia mas de 180.
      if (d > 1) {
        pixelesDeColor += 1;
      }
    }
    if (pixelesDeColor > 0) {
      encontradas.push({
        objeto: numero,
        espacio,
        veredicto: 'CON COLOR',
        detalle: `${pixelesDeColor} pixel(es) con componentes distintos, desviacion maxima ${desviacionMaxima} de 255`,
      });
    }
  }
  return encontradas;
}

// ---------------------------------------------------------------------------------------------
// Inspeccion completa
// ---------------------------------------------------------------------------------------------

export function inspeccionar(ruta) {
  const buf = readFileSync(ruta);
  const objetos = expandirFlujosDeObjetos(leerObjetos(buf));
  const paginas = paginasEnOrden(objetos);
  const detalle = paginas.map((numero) => {
    const fuentes = fuentesDePagina(objetos, numero);
    const { texto, colores } = leerFlujo(contenidoDePagina(objetos, numero), fuentes);
    const limpio = texto.replace(/\s+/g, ' ').trim();
    const medida = medidaDePagina(objetos, numero);
    return {
      objeto: numero,
      texto: limpio,
      vacia: limpio === '',
      medida,
      papel: nombreDelPapel(medida),
      coloresNoGrises: colores.filter((c) => !esGris(c)),
    };
  });
  // MEDIDAS DISTINTAS ENTRE HOJAS DEL MISMO DOCUMENTO: es la huella del defecto descrito junto a
  // medidaDePagina. Un documento correcto imprime todas sus hojas en el mismo papel.
  const medidas = detalle.map(
    (h) => `${h.medida ? h.medida.ancho + 'x' + h.medida.alto : '?'}`,
  );
  return {
    ruta,
    paginas: detalle.length,
    hojas: detalle,
    ultimaEnBlanco: detalle.length > 0 && detalle[detalle.length - 1].vacia,
    medidasMezcladas: new Set(medidas).size > 1,
    imagenesConTinta: imagenesConTinta(objetos),
  };
}

// ---------------------------------------------------------------------------------------------
// Autocontrol. Comprueba el inspector contra un PDF que el propio guion fabrica, para que un
// cambio que lo rompa se note sin tener que imprimir nada.
// ---------------------------------------------------------------------------------------------

function autocontrol() {
  const casos = [];
  const comprobar = (nombre, condicion, detalle) => {
    casos.push({ nombre, bien: Boolean(condicion), detalle });
  };

  // Caso 1. El mapa ToUnicode se lee por caracter.
  const porCaracter = leerToUnicode(
    Buffer.from(
      'begincodespacerange <0000> <FFFF> endcodespacerange\n' +
        '2 beginbfchar\n<0024> <0041>\n<0025> <0042>\nendbfchar\n',
      'latin1',
    ),
  );
  comprobar(
    'ToUnicode por caracter',
    porCaracter.mapa.get(0x24) === 'A' && porCaracter.mapa.get(0x25) === 'B',
    'se esperaba A y B',
  );
  comprobar('ToUnicode detecta dos bytes', porCaracter.bytesDeCodigo === 2, 'bytes');

  // Caso 2. El mapa ToUnicode se lee por rango.
  const porRango = leerToUnicode(
    Buffer.from('1 beginbfrange\n<0030> <0032> <0061>\nendbfrange\n', 'latin1'),
  );
  comprobar(
    'ToUnicode por rango',
    porRango.mapa.get(0x30) === 'a' && porRango.mapa.get(0x32) === 'c',
    'se esperaba a y c',
  );

  // Caso 3. Una cadena hexadecimal se decodifica con el mapa.
  const fuente = new Map([['F1', porCaracter]]);
  const leido = leerFlujo('/F1 12 Tf <00240025> Tj', fuente);
  comprobar('decodifica cadena hexadecimal', leido.texto === 'AB', leido.texto);

  // Caso 4. Un arreglo TJ con ajuste de interletra se decodifica entero.
  const arreglo = leerFlujo('/F1 12 Tf [<0024> -20 <0025>] TJ', fuente);
  comprobar('decodifica arreglo TJ', arreglo.texto === 'AB', arreglo.texto);

  // Caso 5. Control positivo de color: un rojo se detecta como no gris.
  const rojo = leerFlujo('1 0 0 rg', new Map());
  comprobar(
    'detecta color no gris',
    rojo.colores.length === 1 && !esGris(rojo.colores[0]),
    'no se detecto el rojo',
  );

  // Caso 6. Un gris en DeviceRGB no se denuncia como color.
  const gris = leerFlujo('0.5 0.5 0.5 rg', new Map());
  comprobar('un gris RGB no es color', esGris(gris.colores[0]), 'se denuncio un gris');

  // Caso 7. Un negro en CMYK no se denuncia; un cian si.
  comprobar(
    'CMYK negro no es color',
    esGris({ operador: 'k', valores: [0, 0, 0, 1] }),
    'se denuncio el negro',
  );
  comprobar(
    'CMYK cian es color',
    !esGris({ operador: 'k', valores: [1, 0, 0, 0] }),
    'no se detecto el cian',
  );

  // Caso 8. El orden de las paginas sale del arbol y no del numero de objeto. El arbol declara
  // las hojas al reves que su numeracion, a proposito.
  const objetos = new Map([
    [1, { diccionario: '<< /Type /Catalog /Pages 2 0 R >>', flujo: null }],
    [2, { diccionario: '<< /Type /Pages /Kids [4 0 R 3 0 R] /Count 2 >>', flujo: null }],
    [3, { diccionario: '<< /Type /Page >>', flujo: null }],
    [4, { diccionario: '<< /Type /Page >>', flujo: null }],
  ]);
  const orden = paginasEnOrden(objetos);
  comprobar(
    'orden de paginas tomado del arbol',
    orden.join(',') === '4,3',
    'orden ' + orden.join(','),
  );

  // Caso 9. Un arbol de paginas que no se puede recorrer no deja el conteo en cero.
  const sueltas = new Map([
    [7, { diccionario: '<< /Type /Page >>', flujo: null }],
    [8, { diccionario: '<< /Type /Page >>', flujo: null }],
  ]);
  comprobar('paginas sueltas sin arbol', paginasEnOrden(sueltas).length === 2, 'conteo');

  // Caso 10. /Pages no se confunde con /Page.
  const soloArbol = new Map([
    [1, { diccionario: '<< /Type /Pages /Kids [] /Count 0 >>', flujo: null }],
  ]);
  comprobar(
    'el nodo Pages no cuenta como pagina',
    paginasEnOrden(soloArbol).length === 0,
    'conteo',
  );

  // Caso 11. Una cadena literal con escape octal se decodifica.
  comprobar('escape octal en cadena literal', literalALatin1('\\101B') === 'AB', 'octal');

  // Caso 12. LAS IMAGENES SE JUZGAN POR SUS PIXELES, no por su espacio de color. Cuatro a la vez:
  // una gris declarada en DeviceRGB -que es como Chrome incrusta el logotipo despues del filtro de
  // escala de grises, y lo que la primera version de este inspector denunciaba por error-, una de
  // color de verdad, una en DeviceGray que no hace falta revisar, y una que no se puede decodificar,
  // que debe salir como NO VERIFICABLE y nunca como correcta.
  const dicRgb =
    '<< /Subtype /Image /ColorSpace /DeviceRGB /Filter /FlateDecode /BitsPerComponent 8 >>';
  const conImagenes = new Map([
    [
      1,
      { diccionario: dicRgb, flujo: deflateSync(Buffer.from([120, 120, 120, 9, 9, 9])) },
    ],
    [2, { diccionario: dicRgb, flujo: deflateSync(Buffer.from([220, 30, 30, 9, 9, 9])) }],
    [3, { diccionario: '<< /Subtype /Image /ColorSpace /DeviceGray >>', flujo: null }],
    [
      4,
      {
        diccionario: '<< /Subtype /Image /ColorSpace /DeviceRGB /Filter /DCTDecode >>',
        flujo: Buffer.from([0]),
      },
    ],
  ]);
  const halladas = imagenesConTinta(conImagenes);
  comprobar(
    'una imagen gris declarada en DeviceRGB no se denuncia',
    !halladas.some((h) => h.objeto === 1),
    'se denuncio el gris: ' + JSON.stringify(halladas),
  );
  comprobar(
    'CONTROL POSITIVO: una imagen con color si se denuncia',
    halladas.some((h) => h.objeto === 2 && h.veredicto === 'CON COLOR'),
    'no se detecto el color',
  );
  comprobar(
    'DeviceGray no se revisa',
    !halladas.some((h) => h.objeto === 3),
    'se denuncio una imagen en DeviceGray',
  );
  comprobar(
    'una imagen que no se puede decodificar sale como NO VERIFICABLE',
    halladas.some((h) => h.objeto === 4 && h.veredicto === 'NO VERIFICABLE'),
    'no se marco como no verificable',
  );

  const malos = casos.filter((c) => !c.bien);
  for (const c of casos) {
    console.log(
      (c.bien ? '  ok   ' : '  FALLA') +
        '  ' +
        c.nombre +
        (c.bien ? '' : ' -> ' + c.detalle),
    );
  }
  console.log(
    '\nAutocontrol del inspector de PDF: ' +
      (casos.length - malos.length) +
      ' de ' +
      casos.length +
      ' casos en verde.',
  );
  return malos.length === 0;
}

// ---------------------------------------------------------------------------------------------
// Entrada
// ---------------------------------------------------------------------------------------------

function principal() {
  const args = process.argv.slice(2);
  if (args.includes('--autocontrol')) {
    process.exit(autocontrol() ? 0 : 1);
  }
  const conTexto = args.includes('--texto');
  const iBuscar = args.indexOf('--buscar');
  const buscado = iBuscar >= 0 ? args[iBuscar + 1] : null;
  const rutas = args.filter(
    (a, i) => !a.startsWith('--') && !(iBuscar >= 0 && i === iBuscar + 1),
  );
  if (rutas.length === 0) {
    console.error(
      'Uso: node scripts/inspeccionar-pdf-impresion.mjs <archivo.pdf> [--texto] [--buscar "cadena"]',
    );
    process.exit(1);
  }
  let fallo = false;
  for (const ruta of rutas) {
    if (!existsSync(ruta)) {
      console.error('No existe: ' + ruta);
      fallo = true;
      continue;
    }
    const r = inspeccionar(ruta);
    const sinGris = r.hojas.reduce((n, h) => n + h.coloresNoGrises.length, 0);
    console.log(
      [
        ruta.split(/[\\/]/).pop(),
        'paginas=' + r.paginas,
        'ultima_en_blanco=' + (r.ultimaEnBlanco ? 'SI' : 'no'),
        'colores_no_grises=' + sinGris,
        'imagenes_con_tinta=' + r.imagenesConTinta.length,
        'medidas_mezcladas=' + (r.medidasMezcladas ? 'SI' : 'no'),
      ].join('  '),
    );
    // La medida de cada hoja se imprime SIEMPRE, no solo cuando algo esta mal: es el dato con el
    // que se identifico la hoja en blanco de la pagina por omision, y la tabla de evidencia del
    // paso se arma con el.
    for (const [i, h] of r.hojas.entries()) {
      console.log(
        '    hoja ' +
          (i + 1) +
          ': ' +
          (h.medida ? h.medida.ancho + ' x ' + h.medida.alto : 'sin MediaBox') +
          ' puntos, ' +
          h.papel +
          (h.vacia ? ', EN BLANCO' : ''),
      );
    }
    if (sinGris > 0) {
      for (const [i, h] of r.hojas.entries()) {
        for (const c of h.coloresNoGrises) {
          console.log(
            '    COLOR en pagina ' +
              (i + 1) +
              ': ' +
              c.operador +
              ' ' +
              c.valores.join(' '),
          );
        }
      }
    }
    for (const img of r.imagenesConTinta) {
      console.log('    imagen objeto ' + img.objeto + ' en espacio ' + img.espacio);
    }
    if (buscado) {
      // LA BUSQUEDA IGNORA LOS ESPACIOS, y no es una comodidad: es obligatorio. El flujo de
      // contenido dibuja el texto con ajuste de interletra, de modo que una palabra llega partida
      // en varios trozos y el extractor los une sin saber si entre dos habia un espacio real o
      // solo un ajuste de kerning. Medido: "11" sale como "1 1" y "CANDIDATOA" como
      // "CANDIDA T OA". Comparar con los espacios dentro daria NO APARECE sobre un papel correcto.
      const sinEspacios = (s) => s.replace(/\s+/g, '');
      const agujaSinEspacios = sinEspacios(buscado);
      const donde = r.hojas
        .map((h, i) => (sinEspacios(h.texto).includes(agujaSinEspacios) ? i + 1 : 0))
        .filter((n) => n > 0);
      console.log(
        '    buscar "' +
          buscado +
          '": ' +
          (donde.length ? 'paginas ' + donde.join(', ') : 'NO APARECE'),
      );
    }
    if (conTexto) {
      for (const [i, h] of r.hojas.entries()) {
        console.log(
          '    --- pagina ' + (i + 1) + (h.vacia ? ' (EN BLANCO)' : '') + ' ---',
        );
        console.log('    ' + h.texto);
      }
    }
  }
  process.exit(fallo ? 1 : 0);
}

const invocadoDirecto =
  process.argv[1] && process.argv[1].endsWith('inspeccionar-pdf-impresion.mjs');
if (invocadoDirecto) {
  principal();
}
