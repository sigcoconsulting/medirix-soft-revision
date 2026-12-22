// Verifica que las caras tipograficas esten declaradas de modo que los documentos impresos no
// puedan salir al papel sin texto. No toca la base de datos. Sale con codigo 1 y un mensaje
// ruidoso si algo no cuadra.
//   npm run verificar:fuentes
//
// POR QUE EXISTE ESTE GUARDIAN. 2026-11-02. Un defecto real llego al papel: el acta de recepcion
// salio impresa sin UNA SOLA palabra en negrita. Los documentos se montan ocultos
// -.documento-impresion es display:none en pantalla- y un subarbol oculto no genera cajas, de modo
// que el navegador NUNCA pide las caras que ese subarbol necesita; al imprimir las necesita por
// primera vez, pero window.print() calcula el diseno de forma SINCRONA y la descarga no cabe en esa
// llamada. Con font-display: block -como estaban declaradas las cuatro caras- el periodo de bloqueo
// pinta el texto de forma INVISIBLE y cada letra de ese peso se fue en blanco.
//
// La correccion tiene dos mitades. La primera -esperar las caras antes de imprimir- vive en
// src/documentos/esperarFuentes.ts y la vigilan las pruebas de Vitest. La segunda es la
// DECLARACION de las caras, y no se puede vigilar desde Vitest: jsdom no aplica @font-face, y
// Vitest no procesa las hojas de estilo (una importacion de CSS devuelve cadena vacia, incluso con
// el sufijo ?raw). De ahi este guardian, que mira el archivo como texto dentro de npm run
// verificar, igual que el de la matriz de aplicabilidad.
//
// Lo que se exige, y por que importa: si una cara no llega nunca -red caida, archivo corrupto- la
// espera agota su tope y se imprime igual. En ese instante lo unico que decide si el papel sale con
// texto o en blanco es font-display. Con swap la cara ausente se sustituye por la siguiente familia
// disponible y el papel conserva las palabras. Perder fidelidad tipografica es recuperable; perder
// palabras no lo es.

import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const rutaHoja = resolve(raiz, 'src/estilos/fuentes.css');
const rutaEspera = resolve(raiz, 'src/documentos/esperarFuentes.ts');

const problemas = [];

// Los pesos se leen de la pieza que los pide, no se repiten aqui: asi la declaracion y la espera no
// pueden divergir en silencio. Si manana un documento necesita un peso mas, se agrega en un solo
// lugar y este guardian exige la cara correspondiente.
const fuenteEspera = readFileSync(rutaEspera, 'utf8');
const listaPesos = /PESOS_DE_LOS_DOCUMENTOS\s*=\s*\[([^\]]*)\]/.exec(fuenteEspera);
if (!listaPesos) {
  console.error(
    '\n  FALLO DE FUENTES DE LOS DOCUMENTOS\n  No se pudo leer PESOS_DE_LOS_DOCUMENTOS en ' +
      'src/documentos/esperarFuentes.ts. Ese arreglo es la fuente unica de los pesos que los ' +
      'documentos impresos usan; si cambio de forma, actualiza este guardian.\n',
  );
  process.exit(1);
}
const pesosEsperados = [...listaPesos[1].matchAll(/['"](\d+)['"]/g)].map((m) => m[1]);

// Se descartan los comentarios antes de mirar: el porque de la decision menciona "block" al
// explicarla, y esa mencion no debe hacer fallar el guardian ni, peor, hacerlo pasar por error.
const hoja = readFileSync(rutaHoja, 'utf8');
const declaraciones = hoja.replace(/\/\*[\s\S]*?\*\//g, '');

const caras = declaraciones.match(/@font-face\s*\{[^}]*\}/g) ?? [];
const pesosDeclarados = [];

for (const cara of caras) {
  const peso = /font-weight:\s*(\d+)/.exec(cara)?.[1] ?? '(sin font-weight)';
  pesosDeclarados.push(peso);

  // El valor por omision de font-display es auto, que en la practica se comporta como block: no
  // basta con que no diga block, cada cara debe declarar swap de forma explicita.
  const display = /font-display:\s*([a-z-]+)\s*;/.exec(cara)?.[1];
  if (display !== 'swap') {
    problemas.push(
      `La cara de peso ${peso} declara font-display: ${display ?? '(sin declarar)'}. ` +
        'Debe ser swap: con block, o sin declarar, una cara que no llegue pinta el texto de ' +
        'forma INVISIBLE y el documento sale al papel sin esas palabras.',
    );
  }

  // Una cara cuyo archivo no existe no llega nunca, y entonces la unica defensa es el swap de
  // arriba. Mejor atraparlo aqui que en el papel.
  const archivo = /url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(cara)?.[1];
  if (!archivo) {
    problemas.push(`La cara de peso ${peso} no declara ninguna fuente de archivo (url).`);
  } else if (!existsSync(resolve(raiz, 'src/estilos', archivo))) {
    problemas.push(
      `La cara de peso ${peso} apunta a ${archivo}, que no existe en src/estilos.`,
    );
  }
}

// Toda cara que los documentos pidan debe estar declarada. El peso 700 es el que se perdio en el
// papel el 2026-11-02; los demas van incluidos porque los documentos tambien los usan.
for (const peso of pesosEsperados) {
  if (!pesosDeclarados.includes(peso)) {
    problemas.push(
      `Los documentos impresos piden la cara de peso ${peso} (ver ` +
        'PESOS_DE_LOS_DOCUMENTOS en src/documentos/esperarFuentes.ts) pero ' +
        'src/estilos/fuentes.css no la declara. Pedir una cara que no existe deja ese peso a ' +
        'merced de la sustitucion del navegador en todo documento impreso.',
    );
  }
}

// No se carga ninguna fuente desde un CDN externo (CLAUDE.md numeral 8).
if (/url\(\s*['"]?https?:/i.test(declaraciones)) {
  problemas.push(
    'Hay una cara servida desde una direccion externa. Las fuentes van empaquetadas ' +
      'localmente: la aplicacion no depende de ningun servicio externo distinto de la base.',
  );
}

if (problemas.length > 0) {
  console.error('\n  FALLO DE FUENTES DE LOS DOCUMENTOS\n');
  for (const problema of problemas) {
    console.error('  - ' + problema);
  }
  console.error(
    '\n  El porque completo de esta verificacion esta en el encabezado de este script y en\n' +
      '  src/documentos/esperarFuentes.ts.\n',
  );
  process.exit(1);
}

console.log(
  `OK: ${caras.length} cara(s) tipografica(s) declaradas con font-display: swap, ` +
    `con archivo local presente, y cubren los pesos que piden los documentos ` +
    `(${pesosEsperados.join(', ')}).`,
);
process.exit(0);
