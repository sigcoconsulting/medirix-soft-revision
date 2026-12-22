// Guardian estatico: la interfaz no vuelve a derivar «hoy» del reloj del equipo ni del calendario
// de Greenwich. No toca la base de datos. Sale con codigo 1 y un mensaje ruidoso si algo no cuadra.
//   npm run verificar:hoy-institucional
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10), Tarea B. El guardian lo pidio EL PROPIETARIO al
// decidir la correccion del asunto P42: «hoy» se calcula en un solo lugar de la interfaz y un
// guardian estatico enganchado a npm run verificar impide que la interfaz vuelva a derivarlo del
// reloj del equipo o de toISOString, con la lista de excepciones legitimas declarada en el propio
// guardian, al modo del guardian del aviso de bloqueos.
//
// =========================================================================================
// POR QUE EXISTE
// =========================================================================================
// Eran SEIS los lugares de src que comparaban contra «hoy» y cada uno lo derivaba por su cuenta: uno
// en el calendario de Greenwich (src/api/salida.ts, con `toISOString`), cuatro a traves de la escala
// de semaforizacion -que normalizaba a dia con los campos locales del EQUIPO- y uno enteramente del
// reloj del equipo (la precarga de la fecha del documento en ordenes de pedido). El efecto medido
// del primero: entre las siete de la noche y la medianoche hora de Colombia, la fecha de Greenwich
// ya es la de manana y la pantalla de salidas marcaba VENCIDO un lote que vence manana, impidiendo
// cinco horas cada noche un despacho que la institucion si puede hacer.
//
// La correccion dejo el calculo en src/dominio/hoyInstitucional.ts. Una correccion asi tiene un modo
// de fallar propio: que una pantalla NUEVA, o una reescrita, vuelva a escribir `new Date()` porque
// es lo que uno escribe sin pensar. Y volveria en silencio, porque la pantalla seguiria funcionando:
// solo decidiria mal cinco horas al dia. Ninguna prueba de interfaz lo atrapa, porque lo que falta
// no es un comportamiento observable de una pantalla sino una relacion entre todas.
//
// POR QUE UN GUARDIAN SOBRE EL ARCHIVO Y NO UNA PRUEBA. Para que una prueba lo detectara habria que
// montar cada pantalla con el reloj del equipo falseado a una zona distinta de la institucional y
// comprobar que ningun estado de vencimiento cambia. Es el mismo reparto de trabajo que el proyecto
// ya usa para lo que no es observable desde el DOM: el guardian lee la declaracion y las pruebas
// comprueban el comportamiento que si se puede observar (src/dominio/hoyInstitucional.test.ts fija
// el caso de las siete y media de la noche, con control positivo).

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { RAIZ } from './_bd-util.mjs';

// Lo prohibido, y por que cada uno. `marca` identifica la derivacion -es la clave con la que una
// excepcion la nombra- y se busca como subcadena en el texto sin comentarios. Cuando la escritura
// admite variantes, `patron` reemplaza esa busqueda por una expresion regular; la marca sigue siendo
// el nombre con el que se declara una excepcion.
//
// NO SE PROHIBEN LOS CAMPOS `getUTC*`, y es deliberado: `Date.UTC`, `getUTCFullYear`, `getUTCMonth` y
// `getUTCDate` son ARITMETICA DE CALENDARIO sobre componentes que ya se tienen, no la lectura de
// ningun reloj, y son justamente lo que usa la fuente unica para sumar meses y restar dias sin que
// el horario de verano de ninguna zona altere la cuenta. Prohibirlos obligaria a exceptuar la fuente
// unica, que es el ultimo archivo que conviene dejar sin vigilancia.
export const DERIVACIONES_PROHIBIDAS = [
  {
    marca: 'new Date()',
    // Tolera los espacios: `new Date( )` y `new  Date()` son la misma derivacion y una busqueda por
    // subcadena exacta las dejaria pasar. Lo senalo la auditoria de este paso.
    patron: /new\s+Date\s*\(\s*\)/,
    razon:
      'deriva la fecha del reloj DEL EQUIPO del operario, que la regla innegociable 4 excluye de toda decision',
  },
  {
    marca: '.getTimezoneOffset(',
    razon:
      'lee la ZONA HORARIA DEL EQUIPO, que no tiene por que ser la de la institucion: la zona de la institucion es el parametro zona_horaria',
  },
  {
    marca: '.toLocaleDateString(',
    razon:
      'formatea la fecha en la zona y el idioma DEL EQUIPO, de modo que puede mostrar -y hacer comparar- un dia distinto del de la institucion',
  },
  {
    marca: '.toLocaleTimeString(',
    razon: 'formatea la hora en la zona DEL EQUIPO y no en la de la institucion',
  },
  {
    marca: '.toLocaleString(',
    razon:
      'formatea la marca de tiempo en la zona DEL EQUIPO y no en la de la institucion',
  },
  {
    marca: 'Date.now(',
    razon: 'deriva el instante del reloj DEL EQUIPO del operario (regla innegociable 4)',
  },
  {
    marca: '.toISOString(',
    razon:
      'lee la marca de tiempo en el calendario de Greenwich, que no es el de la institucion: a cinco horas al oeste, desde las siete de la noche ya devuelve el dia siguiente',
  },
  {
    marca: '.getFullYear(',
    razon: 'lee el ano en la zona horaria DEL EQUIPO y no en la de la institucion',
  },
  {
    marca: '.getMonth(',
    razon: 'lee el mes en la zona horaria DEL EQUIPO y no en la de la institucion',
  },
  {
    marca: '.getDate(',
    razon: 'lee el dia en la zona horaria DEL EQUIPO y no en la de la institucion',
  },
  {
    marca: '.getHours(',
    razon: 'lee la hora en la zona horaria DEL EQUIPO y no en la de la institucion',
  },
  {
    marca: '.getMinutes(',
    razon: 'lee los minutos en la zona horaria DEL EQUIPO y no en la de la institucion',
  },
  {
    marca: '.getDay(',
    razon:
      'lee el dia de la semana en la zona horaria DEL EQUIPO y no en la de la institucion',
  },
];

// EL UNICO LUGAR donde se calcula el dia de hoy en la institucion. No lleva excepciones por nombre:
// se le exige, mas abajo, que siga resolviendo la zona con Intl y que siga recibiendo los dos
// insumos. Es el equivalente de este guardian a lo que supabase/funciones/0022 es para el bloqueo.
export const FUENTE_UNICA = 'src/dominio/hoyInstitucional.ts';

// LAS EXCEPCIONES LEGITIMAS, UNA POR UNA, CON SU RAZON. La lista es corta a proposito: cada entrada
// es una renuncia a la vigilancia y hay que poder defenderla. Un archivo nuevo NO se agrega aqui
// para «hacer pasar» el guardian; se agrega solo si su uso es de los que esta lista describe, y con
// la razon escrita.
//
// LO QUE ESTE GUARDIAN NO PUEDE, DICHO DE FRENTE. Una excepcion es POR ARCHIVO Y POR MARCA, no por
// linea: en un archivo exceptuado para `.toISOString(`, una segunda aparicion de esa misma marca
// -esta vez derivando «hoy» de verdad- pasaria sin aviso. Se eligio asi porque la alternativa
// -contar las apariciones esperadas de cada marca en cada archivo- obliga a corregir el guardian en
// cada edicion legitima de esos archivos, y un guardian que se toca a menudo acaba desactivado. El
// riesgo residual queda acotado por lo que las excepciones amparan hoy: dos archivos de PRESENTACION
// (src/dominio/fechas.ts y el reloj de la barra superior), que no deciden ninguna regla y que el
// asunto P44 va a rehacer; una marca de tiempo guardada en el navegador; aritmetica de calendario
// sobre una fecha ya dada; y los controles positivos de una prueba. Ninguno de los cinco es un
// archivo donde se decida si un lote esta vencido. Lo anotado aqui es la limitacion, no una excusa:
// si manana una excepcion cubriera un archivo que SI decide, hay que acotarla por linea.
// LA FUENTE UNICA NO LLEVA EXCEPCION, Y ESO ES EL PUNTO.
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. Aqui habia una excepcion para
// src/dominio/hoyInstitucional.ts que declaraba `.getDate(`, `.getMonth(` y `.getFullYear(` con la
// razon de que el archivo usa los campos de Greenwich como aritmetica de calendario. La auditoria
// de este paso la encontro y tenia dos defectos a la vez. Primero estaba MUERTA: el archivo escribe
// `getUTCDate`, `getUTCMonth` y `getUTCFullYear`, y `.getDate(` no es subcadena de `.getUTCDate(`,
// de modo que la excepcion no amparaba nada. Y segundo, y eso es lo grave, si alguien reescribiera
// la fuente unica usando los campos LOCALES -que es exactamente el defecto que este guardian
// existe para impedir, y el que vivia en `aDia` antes de este paso- la excepcion lo habria
// amparado: el unico archivo que no se puede permitir ese error era el unico exento de que se lo
// senalaran. Se retira. El archivo pasa igual, porque los campos `getUTC*` no estan prohibidos (ver
// la nota de DERIVACIONES_PROHIBIDAS), y el caso 7 del autocontrol comprueba que la fuente unica SI
// queda sujeta a las marcas prohibidas.
export const EXCEPCIONES = [
  {
    ruta: 'src/api/kardex.ts',
    marcas: ['.toISOString('],
    razon:
      'diaSiguiente usa Date.UTC y toISOString como ARITMETICA DE CALENDARIO sobre una fecha ISO ' +
      'que ya le dieron (suma un dia al corte del kardex); no deriva hoy de ningun reloj. Declarado ' +
      'como no-defecto en el inventario del asunto P42',
  },
  {
    ruta: 'src/paginas/recepcion/NuevaRecepcion.tsx',
    marcas: ['new Date()', '.toISOString('],
    razon:
      'marca de tiempo del borrador que la pantalla guarda en el navegador del propio equipo; no se ' +
      'compara con nada ni decide ninguna regla. Declarado como no-defecto en el inventario de P42',
  },
  {
    ruta: 'src/dominio/fechas.ts',
    marcas: ['.getDate(', '.getMonth(', '.getFullYear(', '.getHours(', '.getMinutes('],
    razon:
      'PRESENTACION, no decision: formatearFechaHora muestra una marca del servidor con los campos ' +
      'locales del equipo, y fechaEntradaAIso comprueba que el dia que el operario escribio existe ' +
      'en el calendario. Ninguna de las dos decide una regla. Que la presentacion deba mostrarse en ' +
      'la zona de la institucion queda anotado como asunto P44 en docs/13: exige llevar la zona a ' +
      'todos los documentos impresos y listados, y no entra en este paso',
  },
  {
    ruta: 'src/componentes/estructura/RelojServidor.tsx',
    marcas: ['.getDate(', '.getMonth(', '.getFullYear(', '.getHours(', '.getMinutes('],
    razon:
      'PRESENTACION, no decision: dibuja el reloj de la barra superior a partir de la marca del ' +
      'servidor. Mismo caso que src/dominio/fechas.ts y mismo asunto pendiente (P44)',
  },
  {
    ruta: 'src/exportacion/libroExcel.ts',
    marcas: [
      '.getFullYear(',
      '.getMonth(',
      '.getDate(',
      '.getHours(',
      '.getMinutes(',
      '.getSeconds(',
    ],
    razon:
      'PRESENTACION, no decision: serieExcelDeInstante convierte una marca del servidor al numero ' +
      'de serie de una hoja de calculo (asunto P31) con los MISMOS campos locales que usa ' +
      'formatearFechaHora en la pantalla, a proposito, para que la celda del archivo y el texto de ' +
      'la pantalla no digan dos horas distintas. No decide ninguna regla: ningun vencimiento, plazo ' +
      'ni saldo depende de esta conversion. Que la presentacion deba ir en la zona de la ' +
      'institucion es el mismo asunto P44 que ya cubre src/dominio/fechas.ts, y se resolvera para ' +
      'las dos a la vez. serieExcelDeDia, que es la que convierte un DIA, no toca ningun reloj: ' +
      'parte la cadena AAAA-MM-DD, igual que formatearFecha',
  },
  {
    ruta: 'src/exportacion/libroExcel.test.ts',
    marcas: ['.toISOString('],
    razon:
      'la prueba CONSTRUYE un instante conocido en hora local -el mediodia exacto- y lo pasa a ISO ' +
      'para alimentar la funcion; es la siembra de la prueba, no una derivacion de hoy. Sin ella no ' +
      'se podria demostrar que media jornada da media unidad en el numero de serie',
  },
  {
    ruta: 'src/dominio/hoyInstitucional.test.ts',
    marcas: ['.toISOString('],
    razon:
      'los CONTROLES POSITIVOS reproducen a proposito la derivacion equivocada sobre el mismo ' +
      'instante y exigen que de un dia distinto; sin ellos, las pruebas del caso bueno no ' +
      'demostrarian que la correccion cambia algo',
  },
];

// Deja el archivo en una sola linea sin comentarios, para poder buscar en el sentencias reales.
// Quitar los comentarios es imprescindible: varias piezas EXPLICAN en su encabezado cual era el
// defecto y lo nombran con su expresion exacta, y un detector que leyera esas frases acusaria
// precisamente a los archivos mejor documentados. Es el mismo recortador que usan los otros
// guardianes y el banco de pruebas de la base.
export function sinComentarios(fuente) {
  return String(fuente ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ')
    .replace(/\s+/g, ' ');
}

function marcasPermitidas(ruta) {
  const e = EXCEPCIONES.find((x) => x.ruta === ruta);
  return e ? e.marcas : [];
}

// Devuelve una falta por cada derivacion prohibida que un archivo usa sin estar autorizado.
export function derivacionesIndebidas(rutas, leer) {
  const faltas = [];
  for (const ruta of rutas) {
    const texto = sinComentarios(leer(ruta));
    const permitidas = marcasPermitidas(ruta);
    for (const d of DERIVACIONES_PROHIBIDAS) {
      if (permitidas.includes(d.marca)) {
        continue;
      }
      const aparece = d.patron ? d.patron.test(texto) : texto.includes(d.marca);
      if (aparece) {
        faltas.push({ ruta, marca: d.marca, razon: d.razon });
      }
    }
  }
  return faltas;
}

// Lo que la fuente unica tiene que seguir haciendo. Sin esto, el guardian pasaria en verde si
// alguien vaciara hoyInstitucional.ts o le quitara la zona: no habria ninguna derivacion prohibida
// en ninguna parte, y tampoco habria calculo correcto.
export function fallasDeLaFuenteUnica(fuente) {
  const texto = sinComentarios(fuente);
  const fallas = [];
  if (!texto.includes('Intl.DateTimeFormat')) {
    fallas.push(
      'ya no resuelve el calendario con Intl.DateTimeFormat, que es lo unico que conoce las zonas ' +
        'reales (husos de media hora y horario de verano incluidos)',
    );
  }
  if (!texto.includes('timeZone')) {
    fallas.push(
      'ya no pasa la opcion timeZone, de modo que estaria resolviendo el dia en la zona del equipo',
    );
  }
  if (!texto.includes('export function diaInstitucional')) {
    fallas.push(
      'ya no exporta diaInstitucional, que es el calculo que las pantallas usan',
    );
  }
  return fallas;
}

function archivosDeSrc() {
  const base = join(RAIZ, 'src');
  const encontrados = [];
  const recorrer = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, e.name);
      if (e.isDirectory()) {
        recorrer(ruta);
      } else if (/\.(ts|tsx)$/.test(e.name)) {
        encontrados.push(relative(RAIZ, ruta).split(sep).join('/'));
      }
    }
  };
  recorrer(base);
  return encontrados.sort();
}

// AUTOCONTROL. Un detector que no detecta nada pasa en verde igual que un repositorio limpio. Los
// casos 2 y 3 son los controles positivos: el 2 toma el texto REAL que vivia en src/api/salida.ts
// antes de la correccion y exige que el guardian lo delate; el 3 exige que una excepcion no se
// extienda a marcas que no declaro.
function autocontrol() {
  const fallos = [];

  const limpio = 'const hoy = diaInstitucional(horaServidor, zona);';
  const caso1 = derivacionesIndebidas(['src/paginas/nueva/Pantalla.tsx'], () => limpio);
  if (caso1.length !== 0) {
    fallos.push(
      `caso 1: una pantalla que usa el calculo unico no debe reportar faltas y reporto ${JSON.stringify(caso1)}`,
    );
  }

  // El texto exacto del defecto que P42 describe.
  const comoEstaba =
    'const hoy = horaServidor ? new Date(horaServidor) : new Date();\n' +
    'const hoyStr = hoy.toISOString().slice(0, 10);';
  const caso2 = derivacionesIndebidas(['src/api/salida.ts'], () => comoEstaba);
  // salida.ts no tiene excepcion alguna, de modo que las DOS marcas deben delatarse.
  const marcas2 = caso2.map((f) => f.marca).sort();
  if (marcas2.join(',') !== '.toISOString(,new Date()') {
    fallos.push(
      'caso 2 (control positivo): el texto que vivia en src/api/salida.ts antes de la correccion ' +
        `debe delatarse por new Date() y por toISOString; se obtuvo ${JSON.stringify(marcas2)}`,
    );
  }

  // Una excepcion autoriza unas marcas y no otras. kardex.ts tiene autorizado toISOString y NO
  // new Date().
  const caso3 = derivacionesIndebidas(
    ['src/api/kardex.ts'],
    () => 'const d = new Date(); return d.toISOString().slice(0, 10);',
  );
  if (caso3.length !== 1 || caso3[0].marca !== 'new Date()') {
    fallos.push(
      'caso 3 (control positivo): una excepcion no se extiende a marcas que no declaro; ' +
        `src/api/kardex.ts debia delatarse solo por new Date() y se obtuvo ${JSON.stringify(caso3)}`,
    );
  }

  // Un comentario que NOMBRA el defecto no puede acusar al archivo que lo explica.
  const caso4 = derivacionesIndebidas(
    ['src/paginas/nueva/Pantalla.tsx'],
    () =>
      '// antes aqui se hacia new Date().toISOString(), que era el defecto\nconst a = 1;',
  );
  if (caso4.length !== 0) {
    fallos.push(
      `caso 4: un comentario que nombra el defecto no debe acusar al archivo; se obtuvo ${JSON.stringify(caso4)}`,
    );
  }

  // La fuente unica vaciada tiene que delatarse por sus tres exigencias.
  const caso5 = fallasDeLaFuenteUnica('export const nada = 1;');
  if (caso5.length !== 3) {
    fallos.push(
      `caso 5 (control positivo): una fuente unica vaciada debe faltar en las tres exigencias; se obtuvo ${JSON.stringify(caso5)}`,
    );
  }

  const caso6 = fallasDeLaFuenteUnica(readFileSync(join(RAIZ, FUENTE_UNICA), 'utf8'));
  if (caso6.length !== 0) {
    fallos.push(
      `caso 6: la fuente unica real no deberia reportar fallas y reporto ${JSON.stringify(caso6)}`,
    );
  }

  // CASO 7 (control positivo). LA FUENTE UNICA NO ESTA EXENTA de las marcas prohibidas. Hasta la
  // auditoria de este paso tenia una excepcion -muerta, pero escrita- que habria amparado
  // precisamente el defecto que este guardian existe para impedir: derivar el dia con los campos
  // locales del equipo dentro del unico archivo donde se calcula el dia. Este caso falla si alguien
  // vuelve a exceptuarla.
  const caso7 = derivacionesIndebidas(
    [FUENTE_UNICA],
    () => 'const hoy = new Date(horaServidor).getDate();',
  );
  if (caso7.length !== 1 || caso7[0].marca !== '.getDate(') {
    fallos.push(
      'caso 7 (control positivo): la fuente unica debe quedar sujeta a las marcas prohibidas y ' +
        `delatarse por .getDate(; se obtuvo ${JSON.stringify(caso7)}`,
    );
  }

  // CASO 8 (control positivo). Los espacios no esconden la derivacion: `new Date( )` es la misma que
  // `new Date()`, y una busqueda por subcadena exacta la dejaria pasar. Lo senalo la auditoria.
  const caso8 = derivacionesIndebidas(
    ['src/paginas/nueva/Pantalla.tsx'],
    () => 'const hoy = new  Date( );',
  );
  if (caso8.length !== 1 || caso8[0].marca !== 'new Date()') {
    fallos.push(
      'caso 8 (control positivo): `new  Date( )` con espacios debe delatarse igual que ' +
        `\`new Date()\`; se obtuvo ${JSON.stringify(caso8)}`,
    );
  }

  return fallos;
}

const fallosDelControl = autocontrol();
if (fallosDelControl.length > 0) {
  console.error('FALLO EL AUTOCONTROL del guardian del dia institucional:');
  for (const f of fallosDelControl) console.error(`  - ${f}`);
  console.error(
    '\nEl guardian no se puede dar por valido, de modo que tampoco su veredicto sobre el\n' +
      'repositorio. Corrija scripts/verificar-hoy-institucional.mjs.',
  );
  process.exit(1);
}

const rutas = archivosDeSrc();
const faltas = derivacionesIndebidas(rutas, (ruta) =>
  readFileSync(join(RAIZ, ruta), 'utf8'),
);
const fallasFuente = fallasDeLaFuenteUnica(
  readFileSync(join(RAIZ, FUENTE_UNICA), 'utf8'),
);

if (faltas.length > 0 || fallasFuente.length > 0) {
  console.error('\n  FALLO DEL DIA INSTITUCIONAL EN LA INTERFAZ\n');
  for (const f of faltas) {
    console.error(`  - ${f.ruta} usa \`${f.marca}\`, que ${f.razon}.`);
  }
  for (const f of fallasFuente) {
    console.error(`  - ${FUENTE_UNICA} ${f}.`);
  }
  console.error(
    '\n  «Hoy» se calcula en UN SOLO LUGAR de la interfaz: diaInstitucional en\n' +
      `  ${FUENTE_UNICA}, a partir de la hora del servidor y del parametro\n` +
      '  zona_horaria, que son los mismos dos insumos que usa hoy_institucional() en la base. Las\n' +
      '  pantallas lo obtienen con el enlace src/hooks/useHoyInstitucional.ts. Si el uso que acaba\n' +
      '  de agregar es de presentacion y no decide ninguna regla, declarelo en la lista EXCEPCIONES\n' +
      '  de este guardian CON SU RAZON. El porque completo esta en el encabezado de este script y\n' +
      `  en ${FUENTE_UNICA}, y el asunto es P42 de docs/13.\n`,
  );
  process.exit(1);
}

console.log(
  `OK: ${rutas.length} archivo(s) de src revisados; ninguno deriva «hoy» del reloj del equipo ni ` +
    `del calendario de Greenwich fuera de las ${EXCEPCIONES.length} excepciones declaradas, y la ` +
    'fuente unica sigue resolviendo la zona de la institucion (autocontrol del guardian en verde).',
);
