// Agrega el servidor de solo lectura "supabase-solo-lectura" al archivo de configuracion
// de Claude Code (C:\Users\<usuario>\.claude.json), sin editarlo a mano.
//
// Debe ejecutarse con Claude Code cerrado, porque Claude Code es el programa dueno de ese
// archivo mientras esta abierto y podria sobrescribir el cambio.
//
// El token nunca viaja por la linea de comandos ni por la conversacion: se teclea o se pega
// en el momento, sin que aparezca en pantalla, reutilizando la misma lectura sin eco que usa
// bd:migrar. El programa no imprime el token ni lo guarda en ningun archivo propio; solo lo
// escribe en el archivo de configuracion de Claude Code, que vive fuera del repositorio.

import {
  readFileSync,
  writeFileSync,
  copyFileSync,
  renameSync,
  existsSync,
  unlinkSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { leerContrasenaOculta } from './_bd-util.mjs';

const ARCHIVO = join(homedir(), '.claude.json');
const NOMBRE_SERVIDOR = 'supabase-solo-lectura';
const URL_SERVIDOR =
  'https://mcp.supabase.com/mcp?project_ref=SU-REF-DE-PROYECTO&read_only=true';

function marcaDeTiempo() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-` +
    `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  );
}

async function principal() {
  if (!existsSync(ARCHIVO)) {
    console.error(`No se encontro el archivo de configuracion: ${ARCHIVO}`);
    console.error(
      'Abra Claude Code al menos una vez para que se cree, y vuelva a intentar.',
    );
    process.exit(1);
  }

  // Paso 1. Copia de seguridad con fecha y hora en el nombre, antes de cualquier otra cosa.
  const respaldo = `${ARCHIVO}.backup-${marcaDeTiempo()}`;
  copyFileSync(ARCHIVO, respaldo);
  console.log(`Copia de seguridad creada: ${respaldo}`);

  // Paso 2. Leer y analizar el archivo. Si no es JSON valido, no se toca nada.
  let config;
  try {
    config = JSON.parse(readFileSync(ARCHIVO, 'utf8'));
  } catch (error) {
    console.error(
      '\nEl archivo de configuracion actual no es un JSON valido, no se modifico.',
    );
    console.error('Detalle: ' + error.message);
    console.error(`El archivo original quedo intacto. La copia esta en: ${respaldo}`);
    process.exit(1);
  }

  // Paso 3. Verificar que no exista ya una seccion mcpServers. Si existe, detenerse.
  if (Object.prototype.hasOwnProperty.call(config, 'mcpServers')) {
    console.error(
      '\nEl archivo ya tiene una seccion mcpServers. Este programa no la modifica',
    );
    console.error('para no pisar una configuracion existente. No se cambio nada.');
    console.error(
      `El archivo original quedo intacto. Puede borrar la copia: ${respaldo}`,
    );
    process.exit(1);
  }

  // Paso 4. Pedir el token sin mostrarlo. No se imprime ni se guarda en ningun lado.
  const token = (
    await leerContrasenaOculta(
      'Pegue o teclee el token de Supabase (no se vera en pantalla) y pulse Enter: ',
    )
  ).trim();

  if (!token) {
    console.error('\nNo se recibio ningun token. No se cambio nada.');
    console.error(
      `El archivo original quedo intacto. Puede borrar la copia: ${respaldo}`,
    );
    process.exit(1);
  }

  // Paso 5. Construir el resultado en memoria e insertar el servidor de solo lectura.
  config.mcpServers = {
    [NOMBRE_SERVIDOR]: {
      type: 'http',
      url: URL_SERVIDOR,
      headers: { Authorization: `Bearer ${token}` },
    },
  };

  const contenido = JSON.stringify(config, null, 2) + '\n';

  // Paso 6. Comprobar que el resultado es un JSON valido antes de sobrescribir, y que
  // conserva el servidor que acabamos de agregar. Se escribe primero a un archivo temporal
  // y se renombra encima del original, de modo que si algo falla el original no se parte.
  try {
    const verificado = JSON.parse(contenido);
    if (!verificado.mcpServers || !verificado.mcpServers[NOMBRE_SERVIDOR]) {
      throw new Error('el servidor no quedo en el resultado');
    }
  } catch (error) {
    console.error('\nLa verificacion del resultado fallo, no se sobrescribio nada.');
    console.error('Detalle: ' + error.message);
    console.error(`El archivo original quedo intacto. La copia esta en: ${respaldo}`);
    process.exit(1);
  }

  const temporal = `${ARCHIVO}.tmp-${marcaDeTiempo()}`;
  try {
    writeFileSync(temporal, contenido, 'utf8');
    renameSync(temporal, ARCHIVO);
  } catch (error) {
    if (existsSync(temporal)) {
      try {
        unlinkSync(temporal);
      } catch {
        // Si no se puede borrar el temporal, no es grave; el original sigue intacto.
      }
    }
    console.error('\nNo se pudo escribir el archivo, no se modifico el original.');
    console.error('Detalle: ' + error.message);
    console.error(
      '\nPara restituir la copia, con Claude Code cerrado ejecute en PowerShell:',
    );
    console.error(`  Copy-Item "${respaldo}" "${ARCHIVO}" -Force`);
    process.exit(1);
  }

  // Paso 7. Confirmacion en pantalla, sin mostrar el token.
  console.log(
    '\nListo. Se agrego el servidor de solo lectura a la configuracion de Claude Code.',
  );
  console.log(`  Servidor:  ${NOMBRE_SERVIDOR}`);
  console.log(`  Direccion: ${URL_SERVIDOR}`);
  console.log('  Token:     guardado en el archivo (no se muestra).');
  console.log(`  Archivo:   ${ARCHIVO}`);
  console.log(`  Copia:     ${respaldo}`);
  console.log(
    '\nVuelva a abrir Claude Code con  claude --continue  y avise para la Ronda 1.',
  );
  console.log(
    'Si algo saliera mal con Claude Code, restituya la copia en PowerShell con:',
  );
  console.log(`  Copy-Item "${respaldo}" "${ARCHIVO}" -Force`);
}

principal();
