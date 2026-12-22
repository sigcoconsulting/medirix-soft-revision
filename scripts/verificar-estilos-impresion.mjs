// Verifica que la hoja de impresion deshaga las herencias de la hoja de pantalla que arruinan el
// papel. No toca la base de datos. Sale con codigo 1 y un mensaje ruidoso si algo no cuadra.
//   npm run verificar:estilos-impresion
//
// POR QUE EXISTE ESTE GUARDIAN. 2026-11-02. La fila de encabezados de la tabla de detalle del acta
// de recepcion salio impresa ilegible: diez de los diecisiete rotulos montados unos sobre otros, al
// punto de que en el papel se leia "Presentacion comerciRalegistro sanitario" y un auditor no podia
// distinguir la columna de cumplimiento administrativo de la de cumplimiento tecnico. La causa no
// estaba en la hoja de impresion sino en la de pantalla: src/estilos/aplicacion.css declara
// `thead th { ...; white-space: nowrap; }` con un SELECTOR DE ELEMENTO DESNUDO, que alcanza a todo
// th dentro de un thead en cualquier parte del documento, incluido el portal de impresion. La hoja
// de impresion sobreescribia fondo, color, borde, grosor, versalitas, espaciado y relleno, pero no
// white-space, de modo que el nowrap de pantalla llegaba intacto al papel. Y nowrap prohibe partir
// renglon de plano, con lo cual vuelve inerte el overflow-wrap que la tabla ya declaraba.
//
// LO QUE ESTE GUARDIAN SI PUEDE Y LO QUE NO. Puede exigir que la DECLARACION que deshace la
// herencia siga ahi, y que ninguna regla de la hoja de impresion vuelva a imponer nowrap a una
// celda de encabezado. No puede demostrar que ningun rotulo desborde su columna: eso es una
// medicion de maquetacion, exige un motor que calcule cajas, y jsdom -el entorno de Vitest- no
// calcula ninguna: offsetWidth y scrollWidth valen siempre cero y @media print no se aplica. Esa
// comprobacion queda a ojo sobre el papel, y en que consiste esta escrito en la lista de
// restricciones de documentos impresos de CLAUDE.md.

import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hojaDeImpresionParaEjemplo } from './_hoja-impresion-ejemplo.mjs';
import {
  limpiarParaAnalisis,
  finDelBloque,
  reglasDeclaradas,
  declaraSelectorExacto,
  ultimoValorDePropiedad,
} from './_css-analisis.mjs';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hoja = readFileSync(resolve(raiz, 'src/estilos/impresion.css'), 'utf8');

const problemas = [];

// Pares selector/cuerpo de una hoja. Los comentarios se descartan ANTES de mirar, por la razon del
// comentario de arriba: el porque de cada decision nombra la propiedad que vigila, y esa mencion no
// debe hacer fallar el guardian ni, peor, hacerlo pasar por error.
export function reglasDe(css) {
  const limpio = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...limpio.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1].trim(),
    cuerpo: m[2],
  }));
}

// Reglas de la hoja cuyo selector apunta a celdas de encabezado de un documento impreso.
const reglas = reglasDe(hoja).filter((r) => /thead\s+th\b/.test(r.selector));

const conReposicion = reglas.filter((r) => /white-space:\s*normal\s*;/.test(r.cuerpo));
const conNowrap = reglas.filter((r) => /white-space:\s*nowrap\s*;/.test(r.cuerpo));

if (conReposicion.length === 0) {
  problemas.push(
    'Ninguna regla de src/estilos/impresion.css repone white-space: normal en las celdas de ' +
      'encabezado de los documentos impresos. Sin esa reposicion el nowrap del selector desnudo ' +
      '`thead th` de src/estilos/aplicacion.css llega intacto al papel, prohibe partir renglon y ' +
      'los rotulos se imprimen unos sobre otros. Si se decidio quitarla a proposito, hay que ' +
      'quitar tambien el nowrap de la hoja de pantalla o acotar su selector, y actualizar este ' +
      'guardian explicando por que.',
  );
}

for (const regla of conNowrap) {
  problemas.push(
    `La regla \`${regla.selector}\` de src/estilos/impresion.css impone white-space: nowrap a ` +
      'celdas de encabezado impresas. nowrap prohibe partir renglon: con table-layout fixed el ' +
      'rotulo que no cabe no ensancha su columna, se desborda y se imprime encima del vecino.',
  );
}

// La reposicion no sirve de nada si la hoja de pantalla pudiera ganarle por especificidad. Se
// comprueba que la reposicion no viva en un selector de elemento desnudo, que empataria con el de
// aplicacion.css y se resolveria por orden de aparicion, es decir por azar de empaquetado.
for (const regla of conReposicion) {
  if (!/[.#]/.test(regla.selector)) {
    problemas.push(
      `La reposicion de white-space vive en el selector desnudo \`${regla.selector}\`, que empata ` +
        'en especificidad con el de src/estilos/aplicacion.css. Un empate se resuelve por orden de ' +
        'aparicion de las hojas, que depende del empaquetado y no de una decision. Debe ir en un ' +
        'selector con clase, como .para-imprimir thead th.',
    );
  }
}

// =============================================================================================
// 2. EL RECUADRO DE CIERRE DE LA ORDEN DEBE PODER PARTIR UNA CADENA LARGA SIN ESPACIOS (P20).
// =============================================================================================
// 2026-11-20, Paso 16. La justificacion del cierre manual es texto libre que escribe un operario y
// puede traer una cadena larga SIN ESPACIOS: el numero de un oficio, un correo, una referencia
// pegada de otro sistema. Sin una regla de corte, esa cadena no tiene donde partir, desborda el
// recuadro y se imprime sobre el borde o se pierde en el margen derecho. Ese es el asunto P20, y se
// cerro declarando `overflow-wrap: anywhere` en el recuadro.
// POR QUE HACE FALTA VIGILARLO. Ninguna prueba de interfaz puede demostrar la contencion: jsdom no
// calcula cajas, de modo que una prueba solo puede afirmar que el texto esta en el documento, y eso
// pasa en verde con el texto desbordado. Lo unico que queda es vigilar la DECLARACION aqui y medir
// el papel en el PDF. Sin este guardian, la correccion de P20 se puede borrar sin que nada avise.
// CINCO FALSOS NEGATIVOS QUE LA AUDITORIA DEL PASO 16 LE ENCONTRO A LA PRIMERA VERSION DE ESTA
// COMPROBACION, y que estan detras de cada linea de abajo. La primera version buscaba
// `/\.doc-orden\s+\.doc-cierre\b/` en el selector y `overflow-wrap:\s*anywhere\s*;` en el cuerpo, y
// dejaba pasar cinco hojas que NO protegen el recuadro:
//   1. `.doc-orden .doc-cierre-x { overflow-wrap: anywhere }`, porque `\b` casa con el guion y
//      aceptaba una regla que es de OTRO elemento.
//   2. Declarar `anywhere` y a continuacion `normal` en la misma regla, porque miraba si APARECIA el
//      valor correcto en lugar de cual gana. En CSS gana el ultimo.
//   3. Declararlo dentro de `@media screen`, porque no exigia estar en el medio de impresion. En
//      pantalla no sirve de nada: el defecto es del papel.
//   4. Declararlo en `.doc-orden .doc-cierre::before`, que es un pseudoelemento y no la caja.
//   5. Declararlo en un descendiente, `.doc-orden .doc-cierre .x`, que no gobierna el recuadro.
// Y dos falsos POSITIVOS: denunciaba una hoja correcta si el valor llevaba `!important` o si era la
// ultima declaracion sin punto y coma, que son CSS valido.
// La correccion es comparar el selector EXACTO, leer el ULTIMO valor que gana y exigir que la regla
// viva dentro del `@media print`. Los casos 1 a 5 son hoy controles positivos del autocontrol.
export function faltaCorteEnCierreDeOrden(css) {
  const limpio = limpiarParaAnalisis(css);

  // Solo cuenta lo que esta dentro del medio de impresion. Se admite `print` o una lista que lo
  // incluya -`screen, print`-, que es como quedan los archivos de ejemplo.
  const medio = /@media[^{]*\bprint\b[^{]*\{/i.exec(limpio);
  if (medio === null) {
    return (
      'src/estilos/impresion.css no declara ningun bloque @media print. Sin el, nada de esta hoja ' +
      'llega al papel.'
    );
  }
  const desde = medio.index + medio[0].length;
  const dentroDeImpresion = limpio.slice(desde, finDelBloque(limpio, desde));

  const reglasCierre = reglasDeclaradas(dentroDeImpresion).filter((r) =>
    declaraSelectorExacto(r.selector, '.doc-orden .doc-cierre'),
  );
  if (reglasCierre.length === 0) {
    return (
      'Dentro del @media print no hay ninguna regla cuyo selector sea exactamente ' +
      '`.doc-orden .doc-cierre`. Sin ella el recuadro de cierre de la orden no tiene regla de ' +
      'corte, y una justificacion con una cadena larga sin espacios se desborda (asunto P20).'
    );
  }

  // Gana la ultima declaracion de la ultima regla que la declare.
  let valorQueGana = null;
  for (const regla of reglasCierre) {
    const valor = ultimoValorDePropiedad(regla.cuerpo, 'overflow-wrap');
    if (valor !== null) {
      valorQueGana = valor.toLowerCase();
    }
  }
  if (valorQueGana === null || !['anywhere', 'break-word'].includes(valorQueGana)) {
    return (
      'El recuadro de cierre manual de la orden (`.doc-orden .doc-cierre`) no termina con una ' +
      'regla de corte de palabra: el valor que gana es ' +
      (valorQueGana === null ? 'ninguno' : '`' + valorQueGana + '`') +
      '. La justificacion que escribe el operario puede traer una cadena larga sin espacios, que ' +
      'sin esa regla no tiene donde partir: desborda el recuadro y se imprime sobre el borde o se ' +
      'pierde en el margen derecho. Es el asunto P20, cerrado en el Paso 16. Ninguna prueba de ' +
      'interfaz puede demostrar la contencion, porque jsdom no calcula cajas: o se vigila aqui, o ' +
      'solo se ve en el papel.'
    );
  }
  return null;
}

const faltaCorte = faltaCorteEnCierreDeOrden(hoja);
if (faltaCorte) {
  problemas.push(faltaCorte);
}

// =============================================================================================
// 3. LOS EJEMPLOS DE docs/ejemplos NO PUEDEN DIVERGIR DE LA HOJA DE PRODUCCION (P47).
// =============================================================================================
// 2026-11-20, Paso 16. Los tres archivos de docs/ejemplos llevaban una COPIA A MANO de los estilos
// de impresion dentro de su etiqueta style. Esa copia se quedo con la declaracion de papel vieja
// despues de corregir la hoja de produccion, y nadie lo noto: el repositorio se veia corregido
// mientras los ejemplos mostraban otro papel. Ese es el asunto P47.
// Desde este paso los tres los escribe scripts/generar-documentos-ejemplo.mjs, que LEE la hoja de
// produccion, de modo que no hay copia que mantener a mano. Pero generar no basta como garantia: si
// alguien edita un ejemplo a mano, o cambia la hoja y se olvida de regenerar, la divergencia vuelve.
// De eso responde esta comprobacion: exige que el texto incrustado en cada ejemplo contenga la hoja
// de produccion ENTERA, tal como queda despues de la unica transformacion documentada. Si no, dice
// que hay que regenerar.
const EJEMPLOS = [
  'docs/ejemplos/acta-entrega-completa.html',
  'docs/ejemplos/acta-entrega-parcial.html',
  'docs/ejemplos/orden-pedido-ejemplo.html',
];

export function ejemploDivergente(contenidoEjemplo, hojaProduccion) {
  return !contenidoEjemplo.includes(hojaDeImpresionParaEjemplo(hojaProduccion));
}

let ejemplosRevisados = 0;
for (const relativa of EJEMPLOS) {
  const ruta = resolve(raiz, relativa);
  if (!existsSync(ruta)) {
    problemas.push(
      `Falta el archivo de ejemplo ${relativa}. Lo escribe ` +
        '`npx vite-node scripts/generar-documentos-ejemplo.mjs -- --ejemplos`.',
    );
    continue;
  }
  ejemplosRevisados += 1;
  if (ejemploDivergente(readFileSync(ruta, 'utf8'), hoja)) {
    problemas.push(
      `Los estilos incrustados en ${relativa} NO coinciden con src/estilos/impresion.css. El ` +
        'ejemplo quedo con una copia vieja de la hoja, que es exactamente el asunto P47: el ' +
        'repositorio se ve corregido mientras el ejemplo muestra otro papel. Hay que regenerarlo ' +
        'con `npx vite-node scripts/generar-documentos-ejemplo.mjs -- --ejemplos`, y no editarlo a ' +
        'mano.',
    );
  }
}

// =============================================================================================
// AUTOCONTROL
// =============================================================================================
// Este guardian no tenia autocontrol, y un detector que se rompe en silencio da luz verde. Los dos
// primeros casos son controles positivos tomados de los defectos reales que costaron papel.
function autocontrol() {
  const casos = [
    {
      nombre:
        '1. CONTROL POSITIVO (P20): un recuadro de cierre sin overflow-wrap es delatado',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media print { .doc-orden .doc-cierre { border: 0.5pt solid #000; } }',
        ) !== null,
    },
    {
      nombre: '2. Con overflow-wrap: anywhere, pasa',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media print { .doc-orden .doc-cierre { overflow-wrap: anywhere; } }',
        ) === null,
    },
    {
      nombre: '3. Si la regla del recuadro desaparece del todo, tambien se delata',
      bien: () => faltaCorteEnCierreDeOrden('@media print { .doc-acta {} }') !== null,
    },
    // Casos 3a a 3g. Los cinco falsos negativos y los dos falsos positivos que la auditoria del
    // Paso 16 encontro sondeando este detector. Cada uno es el CSS exacto que fallaba.
    {
      nombre:
        '3a. FALSO NEGATIVO CORREGIDO: una regla de .doc-cierre-x no vale por la del recuadro',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media print { .doc-orden .doc-cierre-x { overflow-wrap: anywhere; } ' +
            '.doc-orden .doc-cierre { border: 0; } }',
        ) !== null,
    },
    {
      nombre:
        '3b. FALSO NEGATIVO CORREGIDO: declarar anywhere y despues normal es delatado',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media print { .doc-orden .doc-cierre { overflow-wrap: anywhere; } ' +
            '.doc-orden .doc-cierre { overflow-wrap: normal; } }',
        ) !== null,
    },
    {
      nombre:
        '3c. FALSO NEGATIVO CORREGIDO: declararlo solo en @media screen es delatado',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media screen { .doc-orden .doc-cierre { overflow-wrap: anywhere; } } ' +
            '@media print { .doc-orden .doc-cierre { border: 0; } }',
        ) !== null,
    },
    {
      nombre: '3d. FALSO NEGATIVO CORREGIDO: declararlo en un pseudoelemento es delatado',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media print { .doc-orden .doc-cierre::before { overflow-wrap: anywhere; } }',
        ) !== null,
    },
    {
      nombre: '3e. FALSO NEGATIVO CORREGIDO: declararlo en un descendiente es delatado',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media print { .doc-orden .doc-cierre .x { overflow-wrap: anywhere; } }',
        ) !== null,
    },
    {
      nombre: '3f. FALSO POSITIVO CORREGIDO: con !important pasa',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media print { .doc-orden .doc-cierre { overflow-wrap: anywhere !important; } }',
        ) === null,
    },
    {
      nombre: '3g. FALSO POSITIVO CORREGIDO: la ultima declaracion sin punto y coma pasa',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media print { .doc-orden .doc-cierre { padding: 8px; overflow-wrap: anywhere } }',
        ) === null,
    },
    {
      nombre: '3h. El selector en una lista separada por comas se reconoce',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media print { .doc-acta .doc-obs, .doc-orden .doc-cierre { overflow-wrap: anywhere; } }',
        ) === null,
    },
    {
      nombre:
        '3i. Una llave dentro de una cadena no desbalancea el analisis del @media print',
      bien: () =>
        faltaCorteEnCierreDeOrden(
          '@media print { @page orden { @bottom-right { content: "{"; } } ' +
            '.doc-orden .doc-cierre { overflow-wrap: anywhere; } }',
        ) === null,
    },
    {
      nombre:
        '4. CONTROL POSITIVO (P47): un ejemplo con una copia vieja de la hoja es delatado',
      bien: () =>
        ejemploDivergente(
          '<style>@media screen, print { .doc-orden { page: orden; } }</style>',
          '@media print { .doc-orden { page: orden; } .doc-acta { page: acta; } }',
        ),
    },
    {
      nombre: '5. Un ejemplo con la hoja al dia, transformada, pasa',
      bien: () => {
        const produccion = '@media print { .doc-orden { page: orden; } }';
        const ejemplo =
          '<style>:root{}\n' + hojaDeImpresionParaEjemplo(produccion) + '</style>';
        return !ejemploDivergente(ejemplo, produccion);
      },
    },
    {
      nombre:
        '6. Un ejemplo que incrusta la hoja SIN transformar el medio tambien es delatado, porque no se veria en pantalla',
      bien: () => {
        const produccion = '@media print { .doc-orden { page: orden; } }';
        return ejemploDivergente('<style>' + produccion + '</style>', produccion);
      },
    },
  ];
  let fallaron = 0;
  for (const c of casos) {
    if (!c.bien()) {
      console.error(`[AUTOCONTROL FALLO] ${c.nombre}`);
      fallaron += 1;
    }
  }
  return fallaron;
}

const fallaronAuto = autocontrol();
if (fallaronAuto > 0) {
  console.error(
    `\n  El autocontrol del guardian de estilos de impresion fallo en ${fallaronAuto} caso(s). ` +
      'El detector no es de fiar y no se juzga la hoja hasta repararlo.\n',
  );
  process.exit(1);
}

if (problemas.length > 0) {
  console.error('\n  FALLO DE ESTILOS DE IMPRESION\n');
  for (const problema of problemas) {
    console.error('  - ' + problema);
  }
  console.error(
    '\n  El porque completo de esta verificacion esta en el encabezado de este script, en el\n' +
      '  comentario de la regla en src/estilos/impresion.css y en la lista de restricciones de\n' +
      '  documentos impresos de CLAUDE.md.\n',
  );
  process.exit(1);
}

console.log(
  `OK: ${reglas.length} regla(s) de encabezado impreso revisada(s); la reposicion de ` +
    `white-space esta declarada en ${conReposicion
      .map((r) => r.selector)
      .join(
        ', ',
      )} y ninguna regla vuelve a imponer nowrap al papel. El recuadro de cierre de la ` +
    `orden declara su corte de cadena larga (P20) y los ${ejemplosRevisados} ejemplo(s) de ` +
    'docs/ejemplos incrustan la hoja de produccion al dia (P47). Autocontrol del guardian en verde.',
);
process.exit(0);
