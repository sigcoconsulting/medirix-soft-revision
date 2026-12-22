// NOTA DE IMPLEMENTACION, propuesta de Claude sujeta a revision del propietario. Generador unico de
// los documentos impresos de ejemplo. Paso 16. No forma parte del contrato original.
//
// =============================================================================================
// QUE ES, Y POR QUE ES UNO SOLO
// =============================================================================================
// Compone los cuatro documentos impresos con datos ficticios y los escribe como archivos HTML
// autocontenidos, SIN LEVANTAR LA APLICACION NI LA BASE. Sirve para dos cosas distintas:
//
//   1. EL BANCO DE IMPRESION (--banco). Una variante por caso que haya que ver en papel: el acta de
//      recepcion con faltante, linea no conforme y las cuatro categorias; el acta de entrega
//      completa y parcial; la orden con cierre manual y justificacion larga; y una hoja de conteo
//      de mas de una pagina. De ahi salen los PDF que exige la restriccion 6 de documentos
//      impresos de CLAUDE.md, que ordena confirmar todo diagnostico de impresion reimprimiendo y
//      contando las paginas del archivo. Se imprimen con Chrome y se miden con
//      scripts/inspeccionar-pdf-impresion.mjs.
//   2. LOS EJEMPLOS DE docs/ejemplos (--ejemplos). Los tres archivos que el propietario abre para
//      revisar a ojo el papel.
//
// ABSORBE A scripts/generar-orden-ejemplo.mjs, QUE SE RETIRO. Ese guion generaba uno de los tres
// ejemplos; los otros dos se habian escrito a mano, con una COPIA A MANO de los estilos de
// impresion dentro de su etiqueta style. Eso es el asunto P47: las copias se quedaron con la
// declaracion de papel vieja despues de corregir la hoja de produccion, y el guardian de tamano de
// pagina tuvo que empezar a vigilar los tres archivos para que la divergencia no pasara otra vez.
// Con un solo generador no hay copia a mano que divergir: los estilos se LEEN de
// src/estilos/impresion.css cada vez que se genera. Y para que una divergencia siga siendo
// imposible aunque alguien edite el HTML a mano o se olvide de regenerar, el guardian
// scripts/verificar-estilos-impresion.mjs comprueba que el bloque incrustado en cada ejemplo sea
// identico al de la hoja de produccion.
//
// POR QUE SE INCRUSTA LA HOJA Y NO SE ENLAZA. Un enlace seria mas limpio y se intento: no sirve.
// Las reglas de la hoja de produccion viven dentro de `@media print`, de modo que un archivo que la
// enlazara no mostraria NADA en pantalla, y el proposito de estos ejemplos es justamente poder
// abrirlos y mirarlos. La unica transformacion sobre la hoja es ensanchar ese medio a
// `@media screen, print`, que es la que ya hacia el generador anterior y la que el guardian conoce.
//
// No carga ningun recurso externo ni CDN (CLAUDE.md numeral 8): el HTML es autocontenido, y las
// caras de Inter se incrustan apuntando a los archivos locales del repositorio.
//
// Uso:
//   npx vite-node scripts/generar-documentos-ejemplo.mjs -- --ejemplos
//   npx vite-node scripts/generar-documentos-ejemplo.mjs -- --banco --salida salidas-paso-16/banco
// El empaquetado de produccion no incluye este guion.

import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import { hojaDeImpresionParaEjemplo } from './_hoja-impresion-ejemplo.mjs';
import OrdenPedidoImpresa from '../src/documentos/OrdenPedidoImpresa.tsx';
import ActaRecepcionImpresa from '../src/documentos/ActaRecepcionImpresa.tsx';
import ActaEntregaImpresa from '../src/documentos/ActaEntregaImpresa.tsx';
import HojaConteoImpresa from '../src/documentos/HojaConteoImpresa.tsx';
import {
  CONFIG,
  FIRMANTES,
  ACTA_RECEPCION,
  ACTA_RECEPCION_LARGA,
  ENTREGA_COMPLETA,
  ENTREGA_PARCIAL,
  ORDEN,
  ORDEN_LARGA,
  TOMA,
  LINEAS_CONTEO,
} from '../src/documentos/fixturesImpresion.ts';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = resolve(aqui, '..');

// =============================================================================================
// DATOS FICTICIOS
// =============================================================================================
// VIVEN EN src/documentos/fixturesImpresion.ts, QUE ES SU FUENTE UNICA, y no aqui, donde nacieron.
// La razon esta escrita en el encabezado de ese archivo: los mismos datos hacen falta en la
// pantalla de prueba de impresion, que monta los documentos DENTRO del armazon real de la
// aplicacion, y dos copias podrian divergir hasta que los dos caminos dejaran de comparar lo mismo.
// Este guion los lee de alli y agrega lo unico que no puede vivir en la aplicacion: el logotipo a
// color fabricado con zlib, que es de node.

// =============================================================================================
// COMPOSICION DEL ARCHIVO HTML
// =============================================================================================

function leerHojaDeImpresion() {
  return hojaDeImpresionParaEjemplo(
    readFileSync(resolve(raiz, 'src/estilos/impresion.css'), 'utf8'),
  );
}

// Las caras de Inter, apuntando a los archivos del repositorio con una URL absoluta. Hace falta
// porque el archivo generado puede quedar en cualquier carpeta -docs/ejemplos o salidas-paso-16- y
// una ruta relativa dejaria al navegador sin tipografia; y sin tipografia no se puede juzgar si un
// rotulo cabe en su columna, que es justo lo que estos archivos sirven para ver.
function leerFuentes() {
  const css = readFileSync(resolve(raiz, 'src/estilos/fuentes.css'), 'utf8');
  const base = pathToFileURL(resolve(raiz, 'src/estilos/fonts/')).href;
  return css.replace(/url\('\.\/fonts\//g, `url('${base}/`);
}

function familiaDeLosTokens() {
  try {
    const tokens = readFileSync(resolve(raiz, 'diseno/tokens.css'), 'utf8');
    const m = tokens.match(/--fuente:\s*([^;]+);/);
    if (m) {
      return m[1].trim();
    }
  } catch {
    // Sin tokens: se conserva la familia generica.
  }
  return 'Inter, system-ui, sans-serif';
}

// Medidas de la "hoja" que se dibuja en pantalla para encuadrar el documento. No afectan al papel:
// el papel lo decide la regla @page de la hoja de impresion.
const HOJA_EN_PANTALLA = {
  orden: { ancho: '216mm', alto: '279mm', margen: '14mm' },
  acta: { ancho: '279mm', alto: '216mm', margen: '10mm' },
  entrega: { ancho: '216mm', alto: '140mm', margen: '7.5mm' },
  conteo: { ancho: '216mm', alto: '279mm', margen: '12mm' },
};

function componerHtml({ titulo, marcado, hoja }) {
  const medida = HOJA_EN_PANTALLA[hoja];
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${titulo}</title>
    <style>
      :root { --fuente: ${familiaDeLosTokens()}; }
${leerFuentes()}
      /* Fondo gris de "mesa" solo en pantalla, para encuadrar la hoja; al imprimir no sale. */
      @media screen {
        body { margin: 0; padding: 24px; background: #d9d9d9; }
        .documento-impresion {
          width: ${medida.ancho}; min-height: ${medida.alto}; margin: 0 auto;
          padding: ${medida.margen};
          background: #fff; box-sizing: border-box; box-shadow: 0 2px 12px rgba(0,0,0,0.3);
        }
      }
${leerHojaDeImpresion()}
    </style>
  </head>
  <body class="imprimiendo-documento">
    <div class="documento-impresion">${marcado}</div>
  </body>
</html>
`;
}

function render(componente, props) {
  return renderToStaticMarkup(createElement(componente, props));
}

// =============================================================================================
// UN LOGOTIPO A TODO COLOR, FABRICADO AQUI, PARA PODER DEMOSTRAR LA MONOCROMIA
// =============================================================================================
// POR QUE HACE FALTA. Los documentos imprimen el logotipo que la institucion cargue en la
// configuracion, y puede ser un PNG a todo color. La hoja de impresion lo convierte a escala de
// grises con un filtro, porque el formato es monocromatico por contrato (decision D5), y esa
// defensa no puede quedarse en la intencion: tiene que verse en el PDF.
// La primera version de este banco genero los seis documentos con el logotipo en nulo, y la
// auditoria del Paso 16 lo senalo con razon: ningun PDF contenia una sola imagen, de modo que el
// «sin color» del inspector no demostraba nada sobre el filtro. Con este logotipo los PDF si traen
// una imagen, y el inspector puede decir si llego en gris o en color.
// Se fabrica aqui, en lugar de guardar un archivo en el repositorio, para que el color sea
// deliberado y extremo: rojo, verde, azul y amarillo saturados, que es el peor caso posible.
function crc32(buf) {
  let tabla = crc32.tabla;
  if (!tabla) {
    tabla = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      tabla[n] = c;
    }
    crc32.tabla = tabla;
  }
  let c = -1;
  for (const b of buf) {
    c = tabla[(c ^ b) & 0xff] ^ (c >>> 8);
  }
  return (c ^ -1) >>> 0;
}

function trozoPng(tipo, datos) {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length, 0);
  const cuerpo = Buffer.concat([Buffer.from(tipo, 'latin1'), datos]);
  const suma = Buffer.alloc(4);
  suma.writeUInt32BE(crc32(cuerpo), 0);
  return Buffer.concat([largo, cuerpo, suma]);
}

function logotipoDePruebaEnColor() {
  const lado = 16;
  const colores = [
    [220, 30, 30],
    [20, 160, 60],
    [30, 60, 220],
    [240, 200, 20],
  ];
  const filas = [];
  for (let y = 0; y < lado; y++) {
    const fila = [0]; // byte de filtro: sin filtro
    for (let x = 0; x < lado; x++) {
      const c = colores[((y >> 2) + (x >> 2)) % colores.length];
      fila.push(c[0], c[1], c[2]);
    }
    filas.push(Buffer.from(fila));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0);
  ihdr.writeUInt32BE(lado, 4);
  ihdr[8] = 8; // profundidad de bits
  ihdr[9] = 2; // color verdadero, RGB
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozoPng('IHDR', ihdr),
    trozoPng('IDAT', deflateSync(Buffer.concat(filas))),
    trozoPng('IEND', Buffer.alloc(0)),
  ]);
  return 'data:image/png;base64,' + png.toString('base64');
}

const LOGO_COLOR = logotipoDePruebaEnColor();

// Las variantes. Cada una dice de que documento es, con que datos y en que hoja se dibuja.
function variantes() {
  return [
    {
      archivo: 'acta-recepcion-completa.html',
      titulo: `Acta de recepción ${ACTA_RECEPCION.consecutivo} — ejemplo impreso`,
      hoja: 'acta',
      marcado: () =>
        render(ActaRecepcionImpresa, {
          acta: ACTA_RECEPCION,
          configuracion: CONFIG,
          // CON LOGOTIPO A TODO COLOR a proposito: es la variante con la que se demuestra que el
          // filtro de escala de grises de la hoja de impresion llega al papel.
          logoDataUrl: LOGO_COLOR,
        }),
    },
    {
      archivo: 'acta-recepcion-sin-designar.html',
      titulo: 'Acta de recepción sin firmantes designados — ejemplo impreso',
      hoja: 'acta',
      // Misma acta con los dos firmantes designados AUSENTES, que es como la devuelve la base
      // cuando la institucion no los ha designado o el designado esta inactivo. Sirve para ver en
      // el papel que la linea de nombre queda EN BLANCO y no trae un nombre supuesto.
      marcado: () =>
        render(ActaRecepcionImpresa, {
          acta: {
            ...ACTA_RECEPCION,
            firmantes: [
              FIRMANTES[0],
              { rol: 'responsable_tecnico', nombre: '', cargo: null, designado: false },
              { rol: 'lider_biomedico', nombre: '', cargo: null, designado: false },
            ],
          },
          configuracion: CONFIG,
          logoDataUrl: null,
        }),
    },
    {
      archivo: 'acta-recepcion-larga.html',
      titulo: `Acta de recepción ${ACTA_RECEPCION_LARGA.consecutivo} — veintiuna líneas`,
      hoja: 'acta',
      marcado: () =>
        render(ActaRecepcionImpresa, {
          acta: ACTA_RECEPCION_LARGA,
          configuracion: CONFIG,
          logoDataUrl: LOGO_COLOR,
        }),
    },
    {
      archivo: 'acta-entrega-completa.html',
      titulo: `Acta de entrega ${ENTREGA_COMPLETA.consecutivo} — ejemplo impreso`,
      hoja: 'entrega',
      marcado: () =>
        render(ActaEntregaImpresa, {
          acta: ENTREGA_COMPLETA,
          configuracion: CONFIG,
          logoDataUrl: null,
        }),
    },
    {
      archivo: 'acta-entrega-parcial.html',
      titulo: `Acta de entrega ${ENTREGA_PARCIAL.consecutivo} — ejemplo impreso parcial`,
      hoja: 'entrega',
      marcado: () =>
        render(ActaEntregaImpresa, {
          acta: ENTREGA_PARCIAL,
          configuracion: CONFIG,
          logoDataUrl: null,
        }),
    },
    {
      archivo: 'orden-pedido-ejemplo.html',
      titulo: `Orden de pedido ${ORDEN.consecutivo} — ejemplo impreso`,
      hoja: 'orden',
      marcado: () =>
        render(OrdenPedidoImpresa, {
          orden: ORDEN,
          configuracion: CONFIG,
          logoDataUrl: null,
        }),
    },
    {
      archivo: 'orden-pedido-larga.html',
      titulo: `Orden de pedido ${ORDEN_LARGA.consecutivo} — cuarenta líneas`,
      hoja: 'orden',
      marcado: () =>
        render(OrdenPedidoImpresa, {
          orden: ORDEN_LARGA,
          configuracion: CONFIG,
          logoDataUrl: null,
        }),
    },
    {
      archivo: 'hoja-conteo-ejemplo.html',
      titulo: 'Hoja de conteo de inventario físico — ejemplo impreso',
      hoja: 'conteo',
      marcado: () =>
        render(HojaConteoImpresa, {
          toma: TOMA,
          lineas: LINEAS_CONTEO,
          configuracion: CONFIG,
          // Tambien con logotipo a color: es el documento de varias hojas, y el logotipo se repite
          // en cada una, de modo que aqui se comprueba que el filtro alcanza a todas.
          logoDataUrl: LOGO_COLOR,
          horaServidor: '2026-11-20T10:35:00-05:00',
          fechaInicioDia: '2026-11-20',
        }),
    },
  ];
}

// Los tres archivos que viven en docs/ejemplos. Son un SUBCONJUNTO de las variantes: el banco tiene
// mas casos, pero docs/ejemplos conserva los tres que el propietario ya revisaba, con sus mismos
// nombres, para no romper ninguna referencia ni al guardian que los vigila.
const EN_DOCS_EJEMPLOS = [
  'acta-entrega-completa.html',
  'acta-entrega-parcial.html',
  'orden-pedido-ejemplo.html',
];

function principal() {
  const args = process.argv.slice(2);
  const haceEjemplos = args.includes('--ejemplos');
  const haceBanco = args.includes('--banco');
  const iSalida = args.indexOf('--salida');
  const salidaBanco = iSalida >= 0 ? args[iSalida + 1] : 'salidas-paso-16/banco';

  if (!haceEjemplos && !haceBanco) {
    console.error(
      'Indique al menos una salida: --ejemplos (docs/ejemplos) o --banco [--salida <carpeta>].',
    );
    process.exit(1);
  }

  const todas = variantes();
  let escritos = 0;

  if (haceBanco) {
    const dir = resolve(raiz, salidaBanco);
    mkdirSync(dir, { recursive: true });
    for (const v of todas) {
      const html = componerHtml({ titulo: v.titulo, marcado: v.marcado(), hoja: v.hoja });
      writeFileSync(resolve(dir, v.archivo), html, 'utf8');
      escritos += 1;
      console.log('banco      ' + v.archivo);
    }
  }

  if (haceEjemplos) {
    const dir = resolve(raiz, 'docs/ejemplos');
    mkdirSync(dir, { recursive: true });
    for (const v of todas.filter((x) => EN_DOCS_EJEMPLOS.includes(x.archivo))) {
      const html = componerHtml({ titulo: v.titulo, marcado: v.marcado(), hoja: v.hoja });
      writeFileSync(resolve(dir, v.archivo), html, 'utf8');
      escritos += 1;
      console.log('ejemplos   ' + v.archivo);
    }
  }

  console.log('\n' + escritos + ' archivo(s) escrito(s).');
}

// SE EJECUTA CUANDO HAY BANDERA, NO CUANDO EL ARCHIVO ES EL PUNTO DE ENTRADA. La comprobacion
// habitual -mirar si process.argv[1] es este archivo- NO SIRVE aqui: este guion corre con vite-node
// para resolver el TSX de los componentes, y bajo vite-node el argumento 1 es el propio vite-node,
// de modo que la guarda nunca se cumplia y el guion terminaba sin escribir nada ni avisar. Las
// banderas distinguen bien los dos casos: quien lo ejecuta pasa --banco o --ejemplos, y el guardian
// de estilos de impresion, que importa hojaDeImpresionParaEjemplo, no pasa ninguna.
if (process.argv.includes('--banco') || process.argv.includes('--ejemplos')) {
  principal();
}
