// Carga los datos iniciales y de prueba ejecutando, en orden, los archivos SQL de
// supabase/semillas. No recrea el esquema: solo siembra. Las semillas se escriben en
// el Paso 3 (unidades de medida, matriz de permisos, parametros, proveedor interno y
// datos ficticios). Si todavia no hay archivos, informa y termina sin error.
//
// GUARDIAN DE COLUMNAS. Antes de ejecutar una sola semilla, se comprueba que cada INSERT de cada
// archivo apunte a tablas y columnas que existen de verdad en la base ya migrada (ver
// _verificar-semillas.mjs). Asi un archivo que escriba en una columna que una migracion elimino se
// detiene de entrada, nombrando el archivo y la columna, en vez de romper a mitad de la siembra y
// arrastrar todo lo que venga despues. La comprobacion es de solo lectura: no toca la base.
//
// SELLO DE SIEMBRA. La siembra deja una marca en interno.siembra_completa SOLO cuando termina por
// completo y sin error. La marca se invalida al empezar, de modo que una siembra que falle (o que
// ni siquiera llegue a correr por el guardian) deja la base SIN marca. bd-aplicar-seguridad exige
// esa marca antes de grabar su propio sello de seguridad: si la siembra no termino, la seguridad no
// se sella y bd-probar-sql se niega a correr. Asi una reconstruccion fallida no deja pasar a las
// ordenes siguientes.
//
// SIEMBRA MINIMA (orden 18B). Con --minimo siembra solo lo indispensable para operar, que son los
// archivos de la raiz de supabase/semillas (unidades, permisos, parametros y proveedor interno), y
// omite los datos ficticios de supabase/semillas/prueba. Es la siembra de la aceptacion y de la
// produccion. Sin --minimo el comportamiento no cambia: minimas y despues las de prueba. La marca
// registra el alcance ('minima' o 'completa'), y bd:probar-sql se niega sobre una base minima,
// porque sus pruebas usan los productos, almacenes y proveedores de la siembra de prueba.

import { conectar, iniciarInforme, leerSql, semillasDeLaSiembra } from './_bd-util.mjs';
import {
  columnasInvalidasEnSemillas,
  describirViolacionesSemillas,
} from './_verificar-semillas.mjs';

// Crea el esquema y la tabla de la marca de siembra si faltan. Vive en interno, que la interfaz no
// publica, igual que el registro de migraciones y el sello de seguridad. Un unico renglon (id = 1).
async function asegurarTablaMarca(cliente) {
  await cliente.query('create schema if not exists interno');
  await cliente.query('revoke all on schema interno from anon, authenticated');
  await cliente.query(
    `create table if not exists interno.siembra_completa (
       id int primary key default 1 check (id = 1),
       completada_en timestamptz not null default now()
     )`,
  );
  // Alcance de la siembra (orden 18B). Una marca anterior a esta columna queda como 'completa',
  // que es lo que era.
  await cliente.query(
    `alter table interno.siembra_completa
       add column if not exists alcance text not null default 'completa'
       check (alcance in ('completa', 'minima'))`,
  );
  await cliente.query('revoke all on interno.siembra_completa from anon, authenticated');
}

// Invalida la marca: borra el renglon. Se llama ANTES de sembrar, para que cualquier interrupcion
// posterior deje la base sin marca.
async function invalidarMarca(cliente) {
  await cliente.query('delete from interno.siembra_completa');
}

// Graba la marca. Se llama al FINAL, solo si todas las semillas corrieron sin error.
async function grabarMarca(cliente) {
  await cliente.query(
    'insert into interno.siembra_completa (id, alcance) values (1, $1)',
    [ALCANCE],
  );
}

const MINIMO = process.argv.includes('--minimo');
const ALCANCE = MINIMO ? 'minima' : 'completa';
const archivos = semillasDeLaSiembra({ minimo: MINIMO });

// Informe de la corrida (asunto P41). Con --informe <ruta>, todo lo que este guion imprime se
// escribe ademas en ese archivo, sin tuberia de por medio y sin tocar el aviso de la contrasena.
// Se invoca ANTES de cualquier salida para que el archivo no empiece a la mitad.
iniciarInforme();

const cliente = await conectar({ exigirDesarrollo: true });
try {
  await asegurarTablaMarca(cliente);
  await invalidarMarca(cliente);

  if (archivos.length === 0) {
    // Sin archivos la siembra esta trivialmente completa: no hay nada que cargar. Se graba la marca
    // para no bloquear la fase de seguridad en un proyecto que aun no tiene semillas.
    await grabarMarca(cliente);
    console.log('No hay semillas en supabase/semillas todavia. Se agregan en el Paso 3.');
    process.exit(0);
  }

  // Guardian: ninguna semilla se ejecuta si alguna escribe en una columna o tabla inexistente.
  const violaciones = await columnasInvalidasEnSemillas(cliente);
  if (violaciones.length > 0) {
    console.error(
      '\nATENCION. Una o mas semillas escriben en columnas o tablas que no existen en la base\n' +
        'migrada. No se sembro nada y la base quedo sin marca de siembra, de modo que la seguridad\n' +
        'no se sellara y las pruebas se negaran a correr hasta corregirlo:\n' +
        describirViolacionesSemillas(violaciones) +
        '\n\nCorrija el o los archivos de supabase/semillas y vuelva a ejecutar la siembra.',
    );
    process.exit(1);
  }

  console.log(
    MINIMO
      ? 'Siembra MINIMA: solo lo indispensable para operar, sin datos de prueba.'
      : 'Siembra COMPLETA: lo indispensable y los datos ficticios de prueba.',
  );
  for (const { directorio, nombre, etiqueta } of archivos) {
    process.stdout.write(`Sembrando ${etiqueta} ... `);
    await cliente.query('begin');
    try {
      await cliente.query(leerSql(directorio, nombre));
      await cliente.query('commit');
      console.log('OK');
    } catch (error) {
      await cliente.query('rollback');
      console.log('FALLO');
      throw error;
    }
  }

  // Todas las semillas corrieron: se graba la marca de siembra completa.
  await grabarMarca(cliente);
  console.log(
    `${archivos.length} archivo(s) de semilla cargado(s). Alcance: ${ALCANCE}.`,
  );
} finally {
  await cliente.end();
}
