// Borra, recrea, migra y siembra. Es destructivo: elimina por completo los esquemas
// public e interno y los reconstruye desde las migraciones. Solo tiene sentido en una base
// de desarrollo o de pruebas, nunca contra datos reales de un cliente. Por eso exige la
// bandera --confirmar para ejecutarse.

import { spawnSync } from 'node:child_process';
import { conectar, iniciarInforme } from './_bd-util.mjs';

// Informe de la corrida (asunto P41). Con --informe <ruta>, todo lo que este guion imprime se
// escribe ademas en ese archivo, sin tuberia de por medio y sin tocar el aviso de la contrasena.
// Se invoca ANTES de cualquier salida para que el archivo no empiece a la mitad.
//
// ESTE GUION ES EL CASO ESPECIAL DEL MECANISMO, y conviene saber por que. Los demas guiones
// imprimen todo por su propio proceso, de modo que basta interceptar su salida. Este, en cambio,
// delega el grueso del trabajo en DOS PROCESOS HIJOS (bd-migrar y bd-semilla) lanzados con
// stdio: 'inherit': su salida va directamente al descriptor de la terminal y NO pasa por el
// JavaScript de este proceso, de modo que la intercepcion de aqui no la veria. Si no se hiciera
// nada, el informe del reinicio traeria tres lineas y perderia justamente las migraciones y las
// semillas, que es lo que hay que leer. Por eso la ruta se PROPAGA a los hijos: cada uno abre el
// mismo archivo en modo agregar y escribe su propio tramo, en orden, porque spawnSync es sincrono.
const RUTA_INFORME = iniciarInforme();

if (!process.argv.includes('--confirmar')) {
  console.error(
    'Operacion destructiva. Borra todo el esquema public y lo reconstruye.\n' +
      'Si esta seguro, ejecute: npm run bd:reiniciar -- --confirmar\n' +
      'Con --minimo siembra solo lo indispensable para operar, sin datos de prueba: es la\n' +
      'siembra de la aceptacion y de la produccion, y bd:probar-sql no corre sobre ella.',
  );
  process.exit(1);
}

const cliente = await conectar({ exigirDesarrollo: true });
try {
  console.log('Borrando y recreando los esquemas public e interno ...');
  await cliente.query('drop schema if exists public cascade');
  // El esquema interno aloja el registro de migraciones y las tablas de servicio. Tambien
  // se borra para que el reinicio parta de cero; la migracion 0001 lo recrea.
  await cliente.query('drop schema if exists interno cascade');
  await cliente.query('create schema public');
  await cliente.query('grant usage on schema public to anon, authenticated');
} finally {
  await cliente.end();
}

// Corre un guion hijo y, si falla, SE DETIENE DICIENDO QUE EL REINICIO QUEDO A MEDIAS.
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 14 (M09). Instruccion expresa del propietario, nacida de
// una corrida real que costo tiempo de diagnostico.
//
// POR QUE HACE FALTA EL MENSAJE Y NO BASTA EL CODIGO DE SALIDA. Este guion ya terminaba con codigo
// distinto de cero cuando un hijo fallaba, pero no DECIA nada: simplemente dejaba de imprimir. Al
// cerrar el Paso 14, bd:migrar se detuvo por una funcion mal cerrada y este guion salio en silencio,
// sin llegar a sembrar. En la consola, un reinicio detenido y uno terminado se distinguian solo por
// la ausencia de la linea "Reinicio completo" entre decenas de lineas de migraciones aplicadas: el
// operador no lo vio, siguio con los comandos siguientes del bloque, y los tres fallaron en cascada
// por falta de datos -la seguridad se nego por falta de la marca de siembra, el aprovisionamiento de
// usuarios fallo con 23503 porque no existia el almacen 01, y las pruebas se negaron por falta de
// sello-. Tres fallos ruidosos cuya causa real estaba cuarenta lineas mas arriba.
//
// Un comando que deja la base a medio construir tiene que decirlo con esas palabras y tiene que
// decir que NO se siga adelante, porque lo que viene despues va a fallar por un motivo que no es el
// verdadero.
//
// EL TITULAR CAMBIA SEGUN LA ETAPA QUE FALLA, y no es un detalle de redaccion. La primera version de
// este aviso afirmaba siempre "LA SIEMBRA NO SE EJECUTO", que es cierto cuando lo que falla son las
// migraciones y FALSO cuando lo que falla es la siembra misma: en ese segundo caso la siembra si
// corrio, a medias, y la base queda con una parte de los datos iniciales y sin la marca
// interno.siembra_completa. Un aviso que describe mal el estado de la base manda a buscar el defecto
// donde no esta, que es precisamente lo que este aviso existe para evitar.
const ESTADO_TRAS_LA_ETAPA = {
  migraciones:
    'La etapa "migraciones" fallo y LA SIEMBRA NO SE EJECUTO.\n' +
    '===========================================================================\n' +
    'La base quedo A MEDIO CONSTRUIR. Los esquemas ya se borraron, de modo que el\n' +
    'esquema puede estar vacio, parcial o completo segun en que punto se detuvo la\n' +
    'etapa, y NO tiene ningun dato inicial.',
  siembra:
    'La etapa "siembra" fallo.\n' +
    '===========================================================================\n' +
    'La base quedo A MEDIO CONSTRUIR: tiene el esquema completo y los datos iniciales\n' +
    'ausentes o parciales, sin la marca interno.siembra_completa.',
};

// Siembra minima (orden 18B): la opcion se pasa tal cual a bd-semilla. Sin ella, nada cambia.
const MINIMO = process.argv.includes('--minimo');

function correr(guion, etapa, extra = []) {
  // La ruta del informe se pasa tal cual al hijo (ver la nota del encabezado). Cuando no hay
  // informe ni opciones, los argumentos quedan exactamente como estaban.
  const argumentos = [guion, ...extra];
  if (RUTA_INFORME) argumentos.push('--informe', RUTA_INFORME);
  const resultado = spawnSync(process.execPath, argumentos, {
    stdio: 'inherit',
    cwd: process.cwd(),
  });
  if (resultado.status !== 0) {
    console.error(
      '\n===========================================================================\n' +
        'REINICIO INCOMPLETO. ' +
        (ESTADO_TRAS_LA_ETAPA[etapa] ??
          `La etapa "${etapa}" fallo y el reinicio no termino.\n` +
            '===========================================================================\n' +
            'La base quedo A MEDIO CONSTRUIR.') +
        '\n' +
        'NO CONTINUE con los comandos siguientes de la secuencia. Si los ejecuta, fallaran\n' +
        'por falta de datos y por un motivo que NO es la causa real. Estos son los tres\n' +
        'sintomas tipicos de una base a medio construir:\n' +
        '  - bd:aplicar-seguridad se negara por falta de la marca interno.siembra_completa;\n' +
        '  - bd:usuarios-dev fallara con 23503 porque no existen los almacenes;\n' +
        '  - bd:probar-sql se negara por falta de sello de seguridad.\n\n' +
        'La causa real esta en la salida de la etapa que fallo, mas arriba. Corrijala y\n' +
        'vuelva a ejecutar el reinicio completo desde el principio.\n',
    );
    process.exit(resultado.status ?? 1);
  }
}

correr('scripts/bd-migrar.mjs', 'migraciones');
correr('scripts/bd-semilla.mjs', 'siembra', MINIMO ? ['--minimo'] : []);
console.log(
  MINIMO
    ? 'Reinicio completo: esquema migrado y siembra MINIMA, sin datos de prueba.'
    : 'Reinicio completo: esquema migrado y datos iniciales sembrados.',
);
