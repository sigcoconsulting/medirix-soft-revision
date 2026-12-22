// Utilidades compartidas por los scripts de base de datos.
//
// Los scripts operan sobre la estructura del proyecto (supabase/migrations, en ingles por
// imposicion de la herramienta de Supabase, y supabase/semillas) usando una conexion directa
// de Postgres con la clave privilegiada.
//
// La contrasena nunca se teclea en la linea de comandos ni se guarda en una variable de
// entorno de la terminal, porque PowerShell conserva el historial de lo tecleado en
// ConsoleHost_history.txt y el filtro de PSReadLine no excluiria una cadena de conexion que
// no contenga las palabras password, token, secret o key. En su lugar, los datos no secretos
// (host, puerto, usuario y nombre de la base) viven en el archivo versionado
// supabase/conexion.json, y la contrasena se pide por teclado sin mostrarse en pantalla y
// solo existe en memoria durante la ejecucion.
//
// Para entornos no interactivos (por ejemplo integracion continua) se admite la variable de
// entorno BD_CONEXION_DIRECTA con la cadena completa; si esta definida, tiene prioridad.

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve, relative } from 'node:path';
import { stdin, stdout, stderr } from 'node:process';
import pg from 'pg';

// Referencias ORIGINALES de las dos salidas, tomadas al cargar el modulo y antes de que
// iniciarInforme pueda sustituirlas. Sirven para dos cosas distintas y las dos importan:
//   - escribir el aviso de la contrasena SIN que acabe en el archivo de informe (ver mas abajo);
//   - dejar que el propio informe escriba sus avisos de error sin realimentarse a si mismo.
const escribirSalidaOriginal = stdout.write.bind(stdout);
const escribirErrorOriginal = stderr.write.bind(stderr);

const aqui = dirname(fileURLToPath(import.meta.url));
export const RAIZ = resolve(aqui, '..');
export const DIR_MIGRACIONES = join(RAIZ, 'supabase', 'migrations');
export const DIR_SEMILLAS = join(RAIZ, 'supabase', 'semillas');
// Datos de PRUEBA (orden 18B). Las semillas de la raiz de supabase/semillas son las indispensables
// para operar -unidades, permisos, parametros, proveedor interno- y forman la siembra minima, la de
// la aceptacion y la produccion. Las de esta subcarpeta son datos ficticios de desarrollo y solo
// corren en la siembra completa, despues de las minimas.
export const DIR_SEMILLAS_PRUEBA = join(DIR_SEMILLAS, 'prueba');

// Lista ordenada de las semillas de una siembra: primero las minimas y, salvo en la minima, despues
// las de prueba. Cada elemento trae el directorio, el nombre y una etiqueta legible.
export function semillasDeLaSiembra({ minimo = false } = {}) {
  const lista = archivosSql(DIR_SEMILLAS).map((nombre) => ({
    directorio: DIR_SEMILLAS,
    nombre,
    etiqueta: nombre,
  }));
  if (!minimo) {
    for (const nombre of archivosSql(DIR_SEMILLAS_PRUEBA)) {
      lista.push({
        directorio: DIR_SEMILLAS_PRUEBA,
        nombre,
        etiqueta: 'prueba/' + nombre,
      });
    }
  }
  return lista;
}

// Alcance de la siembra registrado en la marca interno.siembra_completa: 'completa', 'minima' o null
// si no hay marca. Una base sembrada antes de la orden 18B no tiene la columna y se toma como
// completa, que es lo que era.
export async function alcanceDeLaSiembra(cliente) {
  try {
    const r = await cliente.query(
      `select coalesce(to_jsonb(s) ->> 'alcance', 'completa') as alcance
         from interno.siembra_completa s where id = 1`,
    );
    return r.rows[0]?.alcance ?? null;
  } catch (error) {
    if (error.code === '42P01' || error.code === '3F000') return null;
    throw error;
  }
}
export const DIR_POLITICAS = join(RAIZ, 'supabase', 'politicas');
export const DIR_FUNCIONES = join(RAIZ, 'supabase', 'funciones');
export const ARCHIVO_CONEXION = join(RAIZ, 'supabase', 'conexion.json');
export const ARCHIVO_BASES_DEV = join(RAIZ, 'supabase', 'bases-desarrollo.json');

// ---------------------------------------------------------------------------------------
// INFORME DE LA CORRIDA. Opcion --informe <ruta>  (asunto P41 de docs/13)
// ---------------------------------------------------------------------------------------
// QUE PROBLEMA RESUELVE, Y POR QUE NO SIRVEN LAS DOS SALIDAS OBVIAS. Al cerrar una etapa hay que
// traer el conteo de pruebas y el detalle de lo aplicado, y las dos formas naturales de capturarlo
// en PowerShell FALLAN con estos guiones:
//   * CANALIZAR la salida (`| Tee-Object`, `| Out-File`, `| Select-String`) deja el aviso de la
//     contrasena sin poder dibujarse ni leerse -se pide por teclado en modo crudo- y el comando se
//     queda COLGADO sin avanzar. Costo una corrida detenida el 2026-11-16.
//   * Start-Transcript no captura de forma fiable la salida de un ejecutable nativo en
//     PowerShell 5.1: registra los comandos y pierde justamente el conteo de las pruebas.
// La salida correcta es que el guion ESCRIBA el informe por su cuenta, sin tuberia de por medio.
//
// QUE HACE. Con `--informe <ruta>` (o `--informe=<ruta>`), todo lo que el guion imprime en consola
// se escribe ADEMAS en ese archivo, en el mismo orden y sin alterar la consola: el operario sigue
// viendo la corrida en pantalla. El archivo se crea si no existe y se AGREGA al final si existe, de
// modo que las tres corridas de un cierre de etapa pueden ir a un solo archivo. Sin la opcion, el
// guion se comporta exactamente como antes: esta funcion no toca nada y devuelve null.
//
// QUE NO SE ESCRIBE, A PROPOSITO. El aviso de la contrasena y la contrasena misma. El aviso se
// dibuja con la referencia ORIGINAL de la salida (escribirSalidaOriginal), que esta captura no
// intercepta, y la contrasena nunca pasa por la salida: se lee en modo crudo y no se hace eco. Por
// eso el archivo nunca puede contener la credencial, ni siquiera si alguien la tecleara mal.
//
// COMO CAPTURA. Se sustituyen process.stdout.write y process.stderr.write, que es el unico punto
// por el que pasa TODO lo que el guion imprime: console.log, console.error y las escrituras
// parciales sin salto de linea (`Aplicando X ... ` seguido de `OK`), que una captura hecha solo
// sobre console perderia. La escritura al archivo es SINCRONA, de modo que el archivo queda completo
// aunque el guion termine con process.exit, que no espera a ninguna escritura pendiente.
//
// SI EL ARCHIVO NO SE PUEDE ESCRIBIR, la corrida NO se detiene: se avisa una sola vez por la salida
// de error original y se sigue en pantalla. Perder la transcripcion es molesto; perder la corrida
// entera por un permiso de disco seria peor.
//
// NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Propuesta por Claude; sujeta a
// revision del propietario. Cierra el asunto P41.
function rutaDelInforme(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--informe') {
      return argv[i + 1] ?? null;
    }
    if (arg.startsWith('--informe=')) {
      return arg.slice('--informe='.length) || null;
    }
  }
  return null;
}

export function iniciarInforme(argv = process.argv.slice(2)) {
  const ruta = rutaDelInforme(argv);
  if (!ruta) return null;

  const absoluta = resolve(ruta);
  try {
    mkdirSync(dirname(absoluta), { recursive: true });
  } catch {
    // Si el directorio no se puede crear, el appendFileSync de mas abajo lo dira y la captura se
    // desactiva sola. No se detiene la corrida por esto.
  }

  let activo = true;
  const registrar = (texto) => {
    if (!activo || texto === '') return;
    try {
      appendFileSync(absoluta, texto);
    } catch (error) {
      activo = false;
      escribirErrorOriginal(
        '\nAVISO. No se pudo escribir el informe en ' +
          absoluta +
          ' (' +
          error.message +
          ').\nLa corrida continua en pantalla; solo se pierde la transcripcion.\n',
      );
    }
  };

  // Encabezado que separa una corrida de la siguiente dentro del mismo archivo. Sin el, tres
  // comandos agregados al mismo informe se leen como una sola tirada y no se sabe donde empieza
  // cada uno. Es lo unico que el archivo lleva de mas respecto de la consola.
  const comando = process.argv[1] ? relative(RAIZ, process.argv[1]) : 'script';
  registrar(
    '\n===========================================================================\n' +
      `=== ${comando}  ${new Date().toISOString()}\n` +
      '===========================================================================\n',
  );

  const normalizar = (bloque, codificacion) =>
    typeof bloque === 'string'
      ? bloque
      : Buffer.from(bloque).toString(
          typeof codificacion === 'string' ? codificacion : 'utf8',
        );

  stdout.write = (bloque, codificacion, callback) => {
    registrar(normalizar(bloque, codificacion));
    return escribirSalidaOriginal(bloque, codificacion, callback);
  };
  stderr.write = (bloque, codificacion, callback) => {
    registrar(normalizar(bloque, codificacion));
    return escribirErrorOriginal(bloque, codificacion, callback);
  };

  return absoluta;
}

// Lee la contrasena de un archivo externo al repositorio. El archivo lo indica la variable
// MEDIRIX_ARCHIVO_CLAVE_BD o, por omision, ../clave-bd-desarrollo.txt respecto de la raiz.
// Recorta espacios, salto de linea y marca BOM. Se NIEGA si el archivo esta dentro del
// repositorio y JAMAS imprime la clave.
function leerClaveDesdeArchivo() {
  const ruta =
    process.env.MEDIRIX_ARCHIVO_CLAVE_BD ||
    resolve(RAIZ, '..', 'clave-bd-desarrollo.txt');
  if (!existsSync(ruta)) return null;

  const absoluta = resolve(ruta);
  const raizAbs = resolve(RAIZ);
  if (
    absoluta === raizAbs ||
    absoluta.startsWith(raizAbs + '/') ||
    absoluta.startsWith(raizAbs + '\\')
  ) {
    console.error(
      'El archivo de credencial esta DENTRO del repositorio. Muevalo fuera para que\n' +
        'no se versione accidentalmente. Ruta: ' +
        ruta,
    );
    process.exit(1);
  }

  let contenido = readFileSync(ruta, 'utf8');
  // Quitar marca BOM de UTF-8
  if (contenido.charCodeAt(0) === 0xfeff) contenido = contenido.slice(1);
  const clave = contenido.trim();
  if (!clave) return null;
  return clave;
}

// Lista de identificadores de proyecto que son bases de desarrollo. Los scripts destructivos
// (bd:reiniciar, bd:usuarios-dev, bd:probar-sql, semilla y lectura automatica de credencial)
// se niegan a operar contra una base que no este en esta lista.
export function cargarBasesDesarrollo() {
  try {
    return JSON.parse(readFileSync(ARCHIVO_BASES_DEV, 'utf8'));
  } catch {
    return { proyectos: [] };
  }
}

export function esBaseDeDesarrollo(datosConexion) {
  const lista = cargarBasesDesarrollo();
  if (!lista.proyectos || lista.proyectos.length === 0) return false;
  const usuario = datosConexion.user || '';
  return lista.proyectos.some((p) => usuario.includes(p));
}

export function exigirBaseDeDesarrollo(datosConexion) {
  if (!esBaseDeDesarrollo(datosConexion)) {
    console.error(
      'DETENIDO. Esta base de datos NO esta en la lista de bases de desarrollo\n' +
        '(supabase/bases-desarrollo.json). Este comando solo opera contra bases de\n' +
        'desarrollo para proteger los datos de los clientes en operacion.',
    );
    process.exit(1);
  }
}

// Codigos de las teclas de control que nos interesan al leer por teclado. Se construyen con
// String.fromCharCode para no incrustar caracteres de control literales en el archivo, que
// son invisibles, fragiles y se pierden al guardar (eso fue justo lo que rompio este lector).
const ENTER = '\r'; // retorno de carro
const SALTO = '\n'; // avance de linea
const FIN_TRANSMISION = String.fromCharCode(4); // Ctrl+D (fin de transmision)
const CANCELAR = String.fromCharCode(3); // Ctrl+C
const RETROCESO = String.fromCharCode(127); // tecla de borrado (DEL)
const RETROCESO_ALT = String.fromCharCode(8); // retroceso alternativo

// Lee una contrasena desde el teclado sin que aparezca en pantalla. Maneja Enter, borrado,
// Ctrl+C y entrada pegada en bloque. Si la entrada no es una terminal interactiva (una
// tuberia), lee la linea tal cual, lo que permite automatizar sin exponer el historial.
//
// Punto importante: un salto de linea que llegue ANTES de teclear cualquier caracter se
// ignora. Asi, si la tecla Enter con que se termino el comando anterior quedo en el buffer de
// la terminal, no se confunde con una contrasena vacia confirmada. La lectura solo se cierra
// con Enter cuando ya se ha escrito al menos un caracter, o cuando el flujo de entrada termina.
export function leerContrasenaOculta(mensaje) {
  return new Promise((resolver) => {
    // El aviso se dibuja con la referencia ORIGINAL de la salida, que la captura de --informe no
    // intercepta: asi el aviso no entra nunca en el archivo y la credencial no puede quedar
    // transcrita (asunto P41). La contrasena, ademas, no se hace eco en ninguna parte.
    escribirSalidaOriginal(mensaje);
    stdin.resume();
    if (stdin.isTTY) stdin.setRawMode(true);
    stdin.setEncoding('utf8');

    let contrasena = '';
    const terminar = () => {
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', alRecibir);
      stdin.removeListener('end', alTerminarFlujo);
      escribirSalidaOriginal('\n');
      resolver(contrasena);
    };
    // Si el flujo de entrada se cierra (tuberia sin salto de linea final), devolvemos lo leido.
    const alTerminarFlujo = () => terminar();
    const alRecibir = (bloque) => {
      for (const caracter of bloque) {
        if (caracter === ENTER || caracter === SALTO || caracter === FIN_TRANSMISION) {
          // Ignoramos un salto de linea inicial heredado del comando anterior: solo cerramos
          // la lectura cuando ya se ha tecleado algo.
          if (contrasena === '') continue;
          terminar();
          return;
        }
        if (caracter === CANCELAR) {
          if (stdin.isTTY) stdin.setRawMode(false);
          escribirSalidaOriginal('\n');
          process.exit(1);
        } else if (caracter === RETROCESO || caracter === RETROCESO_ALT) {
          contrasena = contrasena.slice(0, -1);
        } else if (caracter >= ' ') {
          contrasena += caracter;
        }
      }
    };
    stdin.on('data', alRecibir);
    stdin.on('end', alTerminarFlujo);
  });
}

// Devuelve la configuracion que recibe pg.Client. Preferimos pasar la contrasena como campo
// aparte en lugar de incrustarla en una cadena de conexion, para no tener que codificar en
// la URL las contrasenas con caracteres especiales.
export async function configuracionConexion() {
  const cadena = process.env.BD_CONEXION_DIRECTA;
  if (cadena) {
    return { connectionString: cadena };
  }

  let datos;
  try {
    datos = JSON.parse(readFileSync(ARCHIVO_CONEXION, 'utf8'));
  } catch {
    console.error(
      'No se pudo leer supabase/conexion.json con los datos no secretos de la conexion\n' +
        '(host, puerto, usuario y base). Tome esos valores de la cadena del pooler en modo\n' +
        'Session del panel de Supabase (Project Settings, Database, Connection string) y\n' +
        'escribalos en ese archivo. La contrasena no va ahi: se pide por teclado.',
    );
    process.exit(1);
  }

  // Intentar leer la clave desde archivo externo antes de pedirla por teclado.
  let contrasena = leerClaveDesdeArchivo();
  if (contrasena) {
    console.error('Credencial leida desde archivo externo.');
  } else {
    contrasena = await leerContrasenaOculta(
      `Contrasena de la base de datos (${datos.usuario} en ${datos.host}): `,
    );
  }

  if (!contrasena) {
    console.error(
      '\nNo se recibio ninguna contrasena. Vuelva a ejecutar el comando y escribala cuando\n' +
        'se le pida, sin dejar el campo vacio.',
    );
    process.exit(1);
  }

  return {
    host: datos.host,
    port: datos.puerto,
    user: datos.usuario,
    database: datos.base,
    password: contrasena,
    ssl: datos.ssl ? { rejectUnauthorized: false } : undefined,
  };
}

export function archivosSql(directorio) {
  try {
    return readdirSync(directorio)
      .filter((nombre) => nombre.endsWith('.sql'))
      .sort();
  } catch {
    return [];
  }
}

export function leerSql(directorio, nombre) {
  return readFileSync(join(directorio, nombre), 'utf8');
}

// La "huella de seguridad" es un resumen SHA-256 del contenido EXACTO de los archivos que forman la
// capa de seguridad -las politicas y las funciones-, tomados en el mismo orden en que
// bd-aplicar-seguridad los aplica (politicas y luego funciones, cada carpeta en orden alfabetico).
// Cualquier cambio en cualquiera de esos archivos cambia la huella.
//
// Su proposito es servir de sello verificable: bd-aplicar-seguridad la graba en la base SOLO cuando
// termina de aplicar todo sin error, y bd-probar-sql la vuelve a calcular y exige que coincida
// ANTES de correr una sola prueba. Asi las pruebas nunca se ejecutan contra una seguridad aplicada
// a medias o que ya no corresponde al codigo del repositorio: si el sello falta o difiere, las
// pruebas se niegan a correr. Ambos scripts llaman a esta misma funcion, de modo que no pueden
// calcular la huella de forma distinta y divergir.
export function huellaSeguridad() {
  const resumen = createHash('sha256');
  for (const [etiqueta, directorio] of [
    ['politicas', DIR_POLITICAS],
    ['funciones', DIR_FUNCIONES],
  ]) {
    for (const nombre of archivosSql(directorio)) {
      // Se incluye la ruta relativa y un separador explicito entre archivos para que ni un cambio
      // de nombre ni un corte distinto entre dos archivos pueda pasar inadvertido.
      resumen.update(etiqueta + '/' + nombre + '\n');
      resumen.update(leerSql(directorio, nombre));
      resumen.update('\x00');
    }
  }
  return resumen.digest('hex');
}

// Evalua el sello de seguridad de la base contra el codigo actual del repositorio y devuelve un
// VEREDICTO, sin tomar ninguna decision de salir del programa. Es el UNICO lugar donde se juzga el
// sello: lo usan tanto el banco de pruebas -que se detiene si el veredicto no es favorable- como las
// propias pruebas del sello -que comprueban que el veredicto es desfavorable cuando el sello falta o
// difiere-. Al vivir aqui, "aplicar" y "probar" no pueden juzgar el sello de forma distinta y
// separarse sin que nadie lo note, igual que la huella se calcula en un solo sitio (huellaSeguridad).
//
// Devuelve { estado, esperada, fila } donde estado es:
//   'ok'             el sello existe y su huella coincide con el codigo del repositorio.
//   'sin_sello'      no hay fila de sello (nunca se aplico, o un intento fallo a medias y la invalido).
//   'huella_difiere' hay sello pero su huella no corresponde al codigo actual (falta reaplicar).
export async function evaluarSello(cliente) {
  const esperada = huellaSeguridad();
  let fila;
  try {
    const r = await cliente.query(
      'select huella, aplicado_en from interno.sello_seguridad where id = 1',
    );
    fila = r.rows[0];
  } catch (error) {
    // 42P01 = undefined_table: la tabla del sello no existe, de modo que la seguridad nunca se
    // aplico con la version actual del aplicador. Se trata igual que "sin sello".
    if (error.code === '42P01') {
      fila = undefined;
    } else {
      throw error;
    }
  }
  if (!fila) return { estado: 'sin_sello', esperada, fila: null };
  if (fila.huella !== esperada) return { estado: 'huella_difiere', esperada, fila };
  return { estado: 'ok', esperada, fila };
}

// Simulacion de sesion de usuario para scripts que invocan funciones SECURITY DEFINER.
// PostgREST publica la identidad del usuario en request.jwt.claims, de donde auth.uid()
// toma el identificador. Aqui se reproduce lo mismo: se fija request.jwt.claims y se hace
// "set role authenticated", dejando la conexion sujeta a la RLS igual que el navegador.
//
// El parametro `local` (por omision true) controla la duracion del ajuste:
//   true  -> dura solo hasta el fin de la transaccion actual (el banco de pruebas envuelve
//            cada prueba en begin/rollback, de modo que el ajuste se deshace al revertir).
//   false -> dura toda la conexion (bd:demo no envuelve en transacciones y necesita que el
//            ajuste persista entre sentencias).
export async function comoUsuario(cli, id, { local = true } = {}) {
  await cli.query('select set_config($1, $2, $3)', [
    'request.jwt.claims',
    JSON.stringify({ sub: id, role: 'authenticated' }),
    local,
  ]);
  await cli.query('set role authenticated');
}

export async function comoPostgres(cli) {
  await cli.query('reset role');
}

export async function conectar({ exigirDesarrollo = false } = {}) {
  const cfg = await configuracionConexion();
  if (exigirDesarrollo) exigirBaseDeDesarrollo(cfg);
  const cliente = new pg.Client(cfg);
  try {
    await cliente.connect();
  } catch (error) {
    if (error.code === '28P01') {
      console.error(
        '\nContrasena incorrecta. Vuelva a ejecutar el comando y escribala de nuevo.',
      );
    } else if (error.code === 'ENOTFOUND' || error.code === 'EAI_AGAIN') {
      console.error(
        '\nNo se pudo resolver el host de la base de datos. Verifique el campo "host" de\n' +
          'supabase/conexion.json contra la cadena del pooler en modo Session del panel.',
      );
    } else if (error.code === 'ETIMEDOUT' || error.code === 'ECONNREFUSED') {
      console.error(
        '\nNo se pudo conectar con la base de datos. Verifique su conexion a internet y el\n' +
          'host y el puerto de supabase/conexion.json.',
      );
    } else {
      console.error('\nFallo la conexion con la base de datos: ' + error.message);
    }
    process.exit(1);
  }
  return cliente;
}
