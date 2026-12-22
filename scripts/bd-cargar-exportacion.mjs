// Carga inversa del archivo de exportacion total en un despliegue VACIO (Paso 17B, M11, criterio 5).
//
//   npm run bd:cargar-exportacion -- --archivo RUTA --confirmar [--informe RUTA]
//
// NOTA DE IMPLEMENTACION. 2026-11-26. Paso 17B, decision E4 del propietario.
//
// QUE HACE. Lee el archivo JSON que descarga la pantalla «Exportar datos», muestra su manifiesto y
// lo entrega ENTERO a la funcion de la base interno.cargar_exportacion, dentro de UNA transaccion.
// Toda la logica -version del esquema, tablas operativas vacias, identidades, orden de insercion,
// secuencias y conteo final- vive en esa funcion y no aqui, para que exista una sola definicion de
// la carga y la prueben las pruebas del banco. Este guion solo lee el archivo, abre la transaccion,
// imprime el conteo esperado y el cargado tabla por tabla, y confirma o revierte.
//
// SOBRE QUE BASE OPERA. Sobre la del proyecto configurado en supabase/conexion.json, la misma de
// todos los guiones bd, y lo dice en pantalla antes de pedir nada. No exige que sea de desarrollo:
// su uso real es poblar el despliegue nuevo de un cliente. La proteccion contra pisar un cliente en
// operacion la da la base: la funcion se niega si alguna tabla operativa (documentos, lineas, kardex,
// solicitudes, tomas) tiene una sola fila, y lo hace antes de escribir nada.
//
// LO QUE NO HACE. No crea identidades de autenticacion ni usa la clave de servicio (decision E5): si
// un usuario del archivo no tiene identidad en el destino, la funcion se detiene nombrandolo. Como se
// recrean esas identidades esta en docs/11_despliegue_y_operacion.md.
//
// La contrasena se pide por teclado como en los demas guiones, o se lee del archivo externo que
// indique MEDIRIX_ARCHIVO_CLAVE_BD. No canalice la salida mientras se pida por teclado: use --informe.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ARCHIVO_CONEXION, conectar, iniciarInforme } from './_bd-util.mjs';

iniciarInforme();

function valorDe(bandera) {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === bandera) return args[i + 1] ?? null;
    if (args[i].startsWith(bandera + '='))
      return args[i].slice(bandera.length + 1) || null;
  }
  return null;
}

function fracaso(mensaje) {
  console.error('\n' + mensaje);
  console.error(
    '\nRESULTADO: CARGA FALLIDA. La base destino quedo exactamente como estaba.',
  );
  process.exit(1);
}

const rutaArchivo = valorDe('--archivo');
if (!rutaArchivo) {
  fracaso(
    'Falta el archivo. Uso:\n' +
      '  npm run bd:cargar-exportacion -- --archivo RUTA --confirmar [--informe RUTA]',
  );
}

if (!process.argv.includes('--confirmar')) {
  fracaso(
    'DETENIDO. Este comando reemplaza los maestros, los usuarios, los permisos y los parametros\n' +
      'de la base destino por los del archivo. Solo procede en un despliegue sin operacion, y la\n' +
      'base lo verifica antes de escribir. Si esta seguro, agregue --confirmar.',
  );
}

// Se conserva el TEXTO ORIGINAL para entregarlo a la base tal cual: reserializar el objeto de JavaScript
// perderia la escala de los numericos (1.50 pasaria a 1.5) y la precision de los de mas de quince cifras.
let archivo;
let textoArchivo;
try {
  textoArchivo = readFileSync(resolve(rutaArchivo), 'utf8');
  archivo = JSON.parse(textoArchivo);
} catch (error) {
  fracaso(`No se pudo leer el archivo ${rutaArchivo} como JSON: ${error.message}`);
}

const manifiesto = archivo?.manifiesto;
if (!manifiesto || typeof manifiesto !== 'object' || !archivo?.datos) {
  fracaso(
    'El archivo no es una exportacion de MEDIRIX Soft: le falta el manifiesto o los datos.',
  );
}

// Se muestra el destino ANTES de pedir la contrasena, leyendo solo los datos no secretos.
let destino = 'la cadena de la variable BD_CONEXION_DIRECTA';
if (!process.env.BD_CONEXION_DIRECTA) {
  try {
    const d = JSON.parse(readFileSync(ARCHIVO_CONEXION, 'utf8'));
    destino = `${d.host}:${d.puerto}, usuario ${d.usuario}`;
  } catch {
    destino = 'supabase/conexion.json (no legible; la conexion lo dira)';
  }
}
console.log('Carga inversa de una exportacion total de MEDIRIX Soft.\n');
console.log(`  Base destino:      ${destino}`);
console.log(`  Archivo:           ${resolve(rutaArchivo)}`);
console.log(
  `  Institucion:       ${manifiesto.institucion?.sigla ?? '?'} - ${manifiesto.institucion?.razon_social ?? '?'}`,
);
console.log(
  `  Exportado el:      ${manifiesto.fecha_hora_institucional ?? manifiesto.fecha_hora} (${manifiesto.zona_horaria ?? 'zona no declarada'})`,
);
console.log(`  Exportado por:     ${manifiesto.usuario?.nombre_completo ?? '?'}`);
console.log(`  Version de esquema: ${manifiesto.version_esquema ?? 'sin version'}`);
console.log(`  Total de registros: ${manifiesto.total_registros ?? '?'}\n`);

const cliente = await conectar();
let filas;
try {
  await cliente.query('begin');
  const r = await cliente.query(
    'select tabla, esperado, cargado from interno.cargar_exportacion($1::jsonb)',
    [textoArchivo],
  );
  filas = r.rows;
  await cliente.query('commit');
} catch (error) {
  try {
    await cliente.query('rollback');
  } catch {
    // La conexion pudo haberse perdido; sin commit no queda nada escrito.
  }
  await cliente.end();
  console.error('Conteo esperado segun el manifiesto:');
  for (const [tabla, n] of Object.entries(manifiesto.conteo_por_tabla ?? {})) {
    console.error(`  ${tabla.padEnd(36)} esperado ${String(n).padStart(8)}`);
  }
  fracaso(
    `La base rechazo la carga${error.code ? ` (${error.code})` : ''}: ${error.message}`,
  );
}
await cliente.end();

console.log(`${'Tabla'.padEnd(36)} ${'Esperado'.padStart(9)} ${'Cargado'.padStart(9)}`);
let total = 0;
let difieren = 0;
for (const f of filas) {
  const esperado = Number(f.esperado);
  const cargado = Number(f.cargado);
  total += cargado;
  if (esperado !== cargado) difieren++;
  console.log(
    `${f.tabla.padEnd(36)} ${String(esperado).padStart(9)} ${String(cargado).padStart(9)}${esperado === cargado ? '' : '  DIFIERE'}`,
  );
}
console.log(`${'TOTAL'.padEnd(36)} ${''.padStart(9)} ${String(total).padStart(9)}`);

if (difieren > 0) {
  // No deberia ocurrir: la funcion aborta antes de confirmar si un conteo difiere.
  fracaso(`${difieren} tabla(s) con conteo distinto.`);
}

console.log(
  '\nRESULTADO: CARGA EXITOSA. Las ' +
    filas.length +
    ' tablas reproducen el conteo del manifiesto.',
);
