// Aplica las migraciones pendientes de supabase/migrations en orden alfabetico.
// Lleva registro de las aplicadas en la tabla _migraciones_aplicadas y es idempotente:
// una migracion ya aplicada no se vuelve a ejecutar.

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import {
  conectar,
  archivosSql,
  leerSql,
  iniciarInforme,
  DIR_MIGRACIONES,
  RAIZ,
} from './_bd-util.mjs';
import {
  funcionesAbiertasDeMas,
  describirViolaciones,
} from './_verificar-cierre-funciones.mjs';
import {
  vistasExpuestasDeMas,
  describirViolacionesVistas,
} from './_verificar-vistas.mjs';
import {
  revisarParametrosExigidos,
  describirParametrosFaltantes,
} from './_verificar-parametros.mjs';
import {
  REGISTRO_MIGRACIONES,
  revisarHuellasDeMigraciones,
  adoptarHuellas,
  huellaDeMigracion,
  describirDivergencias,
} from './_verificar-migraciones.mjs';
import { verificarAplicabilidad } from './_aplicabilidad-sql.mjs';
import {
  autocontrol as autocontrolFuncionesMigraciones,
  leerMigraciones as leerMigracionesDeDisco,
  funcionesDeMigracionSinCerrar,
  describirViolacionesFunciones,
  leerCierreGeneral,
  desajustesDeAperturas,
  describirDesajustes,
} from './_verificar-funciones-migraciones.mjs';

// Informe de la corrida (asunto P41). Con --informe <ruta>, todo lo que este guion imprime se
// escribe ademas en ese archivo, sin tuberia de por medio y sin tocar el aviso de la contrasena.
// Se invoca ANTES de cualquier salida para que el archivo no empiece a la mitad.
iniciarInforme();

// Guardian de la matriz de aplicabilidad, antes de tocar la base. La funcion SQL 0003 se genera
// de src/dominio/aplicabilidad.matriz.json; si el archivo comiteado diverge del JSON, detiene
// aqui para no aplicar una funcion que ya no corresponde a la matriz unica. No necesita conexion.
{
  const r = verificarAplicabilidad();
  if (!r.ok) {
    console.error('\nATENCION. ' + r.mensaje + '\n');
    process.exit(1);
  }
}

// Guardian de las funciones creadas en migraciones, tambien ANTES de tocar la base y sin conexion.
//
// POR QUE AQUI Y NO SOLO AL FINAL. Al terminar de migrar corre el verificador de catalogo, que
// pregunta a la base qué funciones quedaron abiertas; ese es el que encontro el defecto al cerrar el
// Paso 14, y lo encontro cuando ya habia aplicado las 39 migraciones y era tarde: en una
// reconstruccion, detenerse ahi dejo la base SIN SEMBRAR y todo lo que venia despues cayo en
// cascada. Este guardian lee los archivos y puede decir lo mismo antes de aplicar nada, de modo que
// una migracion mal escrita no llegue nunca a tocar la base. El de catalogo se conserva: sigue
// siendo el unico que comprueba el estado REAL, que es lo que al final importa.
{
  const fallosDelAutocontrol = autocontrolFuncionesMigraciones();
  if (fallosDelAutocontrol.length > 0) {
    console.error(
      '\nATENCION. El autocontrol del guardian de funciones en migraciones fallo, de modo que su\n' +
        'veredicto no significa nada:\n' +
        fallosDelAutocontrol.map((f) => `  - ${f}`).join('\n') +
        '\n\nRevise scripts/_verificar-funciones-migraciones.mjs.\n',
    );
    process.exit(1);
  }
  const sinCerrar = funcionesDeMigracionSinCerrar(leerMigracionesDeDisco());
  if (sinCerrar.length > 0) {
    console.error(
      '\nATENCION. No se aplica ninguna migracion. Hay funciones del esquema public creadas en una\n' +
        'migracion que ninguna migracion cierra a la API:\n' +
        describirViolacionesFunciones(sinCerrar) +
        '\n\nToda funcion de public NACE ABIERTA y el cierre de supabase/funciones/9999 se aplica\n' +
        'DESPUES de todas las migraciones, de modo que no alcanza a protegerla durante esta fase.\n' +
        'Agregue "revoke all on function <esquema>.<nombre>(<tipos>) from public, anon, authenticated;"\n' +
        'en esa misma migracion, o en una nueva si ya esta aplicada. Precedente: la migracion 0029;\n' +
        'reparacion de un caso mal hecho: la 0039.\n',
    );
    process.exit(1);
  }

  // Segunda regla del mismo guardian, agregada el 2026-11-21: lo concedido en los archivos y lo
  // autorizado en la lista blanca tienen que decir lo mismo, en los dos sentidos. Se comprueba ANTES
  // de aplicar nada, porque el verificador de catalogo -el unico que mira la base- solo puede
  // hablar DESPUES de migrar, y entonces la cadena ya se detuvo con el sello sin grabar.
  const cierreGeneral = leerCierreGeneral();
  const desajustes = desajustesDeAperturas({
    cierre: cierreGeneral,
    migraciones: leerMigracionesDeDisco(),
  });
  if (desajustes.length > 0) {
    console.error(
      '\nATENCION. No se aplica ninguna migracion. Las concesiones de ejecucion escritas en los\n' +
        'archivos y la lista blanca FUNCIONES_ABIERTAS_AUTORIZADAS no dicen lo mismo:\n' +
        describirDesajustes(desajustes) +
        '\n\nLa regla exige los DOS sitios: el "grant execute" en supabase/funciones/' +
        `${cierreGeneral.nombre}\n` +
        'y la autorizacion con su alcance exacto en scripts/_verificar-cierre-funciones.mjs. Con uno\n' +
        'solo de los dos, el verificador de catalogo denuncia la funcion como abierta de mas,\n' +
        'bd:aplicar-seguridad no graba el sello y bd:probar-sql se niega por falta de sello.\n' +
        'Si la funcion NO debe estar abierta, quite su grant en lugar de autorizarla.\n',
    );
    process.exit(1);
  }
}

// Guardian de las dependencias de la capa reaplicable, tambien ANTES de tocar la base y sin
// conexion. Una migracion que elimina, renombra o cambia el tipo de una columna debe eliminar antes
// las politicas que dependen de ella: en una reconstruccion las politicas todavia no existen y el
// drop pasa, pero en una ACTUALIZACION ya existen y PostgreSQL se niega con 2BP01, dejando la cadena
// a medias. Es la restriccion 11 del motor en CLAUDE.md, y detuvo la corrida de actualizacion del
// Paso 15 el 2026-11-19.
//
// SE LANZA COMO PROCESO HIJO Y SU SALIDA SE REIMPRIME POR AQUI, no con stdio heredado. El motivo es
// el del asunto P41: la captura de --informe intercepta lo que ESTE proceso imprime, de modo que un
// hijo que escribiera directo al descriptor de la terminal dejaria su veredicto fuera del informe,
// que es justo el dato que hay que traer cuando la corrida se detiene.
{
  const guardian = spawnSync(
    process.execPath,
    [join(RAIZ, 'scripts', 'verificar-dependencias-migraciones.mjs')],
    { encoding: 'utf8' },
  );
  if (guardian.stdout) {
    process.stdout.write(guardian.stdout);
  }
  if (guardian.status !== 0) {
    if (guardian.stderr) {
      console.error(guardian.stderr);
    }
    console.error(
      '\nNo se aplico ninguna migracion. Ver la restriccion 11 del motor en CLAUDE.md.\n',
    );
    process.exit(1);
  }
}

// El registro de migraciones es una tabla de servicio que la aplicacion nunca consulta. Vive
// en el esquema interno, que la interfaz de datos no publica, nunca en public. Este script es
// el unico dueno de esa ubicacion: crea el esquema y la tabla ahi si no existen. En un
// despliegue nuevo la tabla nace en interno, de modo que la migracion 0001 no encuentra nada
// que trasladar. Los roles anonimo y autenticado no reciben ningun permiso sobre el esquema.
//
// El nombre lo declara _verificar-migraciones.mjs y se importa de alli, para que el ejecutor y el
// verificador de huellas no puedan apuntar a tablas distintas sin que nadie lo note (asunto P32).
const REGISTRO = REGISTRO_MIGRACIONES;

const cliente = await conectar();
try {
  await cliente.query('create schema if not exists interno');
  await cliente.query('revoke all on schema interno from anon, authenticated');
  await cliente.query(
    `create table if not exists ${REGISTRO} (` +
      'nombre text primary key, aplicada_en timestamptz not null default now())',
  );
  await cliente.query(`revoke all on ${REGISTRO} from anon, authenticated`);
  // Columna de huella del asunto P32. Se agrega aqui y no en una migracion porque el registro es
  // una tabla de servicio de este script, no esquema de la aplicacion: una migracion no puede
  // depender de ella ni al contrario.
  await cliente.query(`alter table ${REGISTRO} add column if not exists huella text`);

  const todas = archivosSql(DIR_MIGRACIONES);
  if (todas.length === 0) {
    console.log('No hay migraciones en supabase/migrations.');
    process.exit(0);
  }

  // Guardian de la inmutabilidad de lo ya aplicado (asunto P32). Corre ANTES de aplicar cualquier
  // pendiente -si la base ya divergio del repositorio no se le encima trabajo nuevo- y corre
  // tambien cuando no hay nada pendiente, que es precisamente el caso en que la divergencia pasaria
  // inadvertida. La divergencia DETIENE: editar una migracion aplicada no es nunca un caso
  // legitimo, y reaplicarla seria peor que detenerse.
  const huellas = await revisarHuellasDeMigraciones(cliente);
  if (huellas.divergentes.length > 0) {
    console.error(
      '\nATENCION. Estas migraciones ya estan aplicadas en la base, pero su archivo CAMBIO desde\n' +
        'entonces, de modo que el repositorio y la base ya no dicen lo mismo:\n' +
        describirDivergencias(huellas.divergentes) +
        '\n\nNo se aplico ninguna migracion pendiente. Una migracion aplicada es historia inmutable:\n' +
        'no se vuelve a ejecutar nunca, por lo que CORREGIR SU TEXTO NO REPARA ESTA BASE NI LA DE\n' +
        'NINGUN CLIENTE QUE YA LA HAYA APLICADO. LO QUE CORRESPONDE ES CREAR UNA MIGRACION NUEVA\n' +
        'que haga el cambio de forma idempotente, NO editar la existente (precedente: la migracion\n' +
        '0030, que repuso lo que la 0029 no traia). Revierta el archivo a su contenido aplicado y\n' +
        'ponga la correccion en una migracion nueva. CLAUDE.md, restricciones del motor, numeral 5.',
    );
    process.exit(1);
  }
  if (huellas.sinHuella.length > 0) {
    const n = await adoptarHuellas(cliente, huellas.sinHuella);
    console.log(
      `Se registro la huella de ${n} migracion(es) ya aplicadas como linea de base. Esta primera\n` +
        'vez no puede detectar nada: la garantia de que esos archivos son correctos la da la\n' +
        'reconstruccion desde base vacia, que los ha probado repetidamente. De aqui en adelante,\n' +
        'cualquier cambio en una migracion ya aplicada detiene esta orden.',
    );
  }
  if (huellas.omitidas.length > 0) {
    console.log(
      `Nota: ${huellas.omitidas.length} migracion(es) aplicadas ya no estan en el repositorio y no ` +
        `se revisan (${huellas.omitidas.join(', ')}).`,
    );
  }

  const aplicadas = new Set(
    (await cliente.query(`select nombre from ${REGISTRO}`)).rows.map(
      (fila) => fila.nombre,
    ),
  );

  const pendientes = todas.filter((nombre) => !aplicadas.has(nombre));
  if (pendientes.length === 0) {
    console.log('Sin migraciones pendientes. Base de datos al dia.');
    process.exit(0);
  }

  for (const nombre of pendientes) {
    process.stdout.write(`Aplicando ${nombre} ... `);
    await cliente.query('begin');
    try {
      await cliente.query(leerSql(DIR_MIGRACIONES, nombre));
      // La huella se graba en la MISMA transaccion que aplica la migracion: si la aplicacion se
      // revierte, no queda registrada ni la migracion ni su huella (asunto P32).
      await cliente.query(`insert into ${REGISTRO} (nombre, huella) values ($1, $2)`, [
        nombre,
        huellaDeMigracion(nombre),
      ]);
      await cliente.query('commit');
      console.log('OK');
    } catch (error) {
      await cliente.query('rollback');
      console.log('FALLO');
      throw error;
    }
  }
  console.log(`${pendientes.length} migracion(es) aplicada(s).`);

  // Guardian del cierre de funciones. Una migracion pudo crear o reemplazar una funcion en el
  // esquema public, que nace abierta a la API por omision. Si quedo alguna abierta de mas, se
  // detiene aqui nombrandola: el cierre lo reaplica bd:aplicar-seguridad.
  const abiertas = await funcionesAbiertasDeMas(cliente);
  if (abiertas.length > 0) {
    console.error(
      '\nATENCION. Tras migrar quedaron funciones abiertas a la API sin autorizacion:\n' +
        describirViolaciones(abiertas) +
        '\n\nEjecute "npm run bd:aplicar-seguridad" para reaplicar el cierre (supabase/funciones/9999).\n' +
        // 2026-11-21. Este texto decia «agreguela a 0014», que es el nombre que el cierre general
        // tuvo hace tiempo: hoy es supabase/funciones/9999_cerrar_ejecucion_funciones.sql. Un aviso
        // que manda a un archivo inexistente hace perder el tiempo justo cuando la cadena esta
        // detenida, y eso ocurrio en la corrida de actualizacion de este paso.
        'Si alguna de estas funciones debe estar abierta, escribalo en LOS DOS SITIOS que exige la\n' +
        'regla: el "grant execute" en supabase/funciones/9999_cerrar_ejecucion_funciones.sql y la\n' +
        'autorizacion con su alcance exacto en la lista blanca FUNCIONES_ABIERTAS_AUTORIZADAS de\n' +
        'scripts/_verificar-cierre-funciones.mjs. Si no debe estar abierta, quitele el grant.\n' +
        'Hasta entonces, estan expuestas.',
    );
    process.exit(1);
  }
  console.log('Verificacion de cierre de funciones: sin funciones abiertas de mas.');

  // Guardian del cierre de vistas. Una migracion pudo crear o reemplazar una vista en el esquema
  // public y dejarla legible de mas o sin security_invoker. Si quedo alguna en falta, se detiene
  // aqui nombrandola; el cierre de privilegios lo reaplica bd:aplicar-seguridad (politicas/0002).
  const vistas = await vistasExpuestasDeMas(cliente);
  if (vistas.length > 0) {
    console.error(
      '\nATENCION. Tras migrar hay vistas del esquema public que incumplen el cierre:\n' +
        describirViolacionesVistas(vistas) +
        '\n\nSi la vista debe publicarse, concedale la lectura en supabase/politicas/0002, declarela\n' +
        'con security_invoker = true en su migracion y agreguela a la lista blanca de\n' +
        'scripts/_verificar-vistas.mjs. Hasta entonces, esta expuesta o saltaria la RLS.',
    );
    process.exit(1);
  }
  console.log(
    'Verificacion de cierre de vistas: sin vistas expuestas de mas ni sin security_invoker.',
  );

  // Guardian de los parametros exigidos. Este es el guardian que faltaba el 2026-11-09: la
  // migracion 0029 quedo aplicada y el parametro zona_horaria no existia, porque su valor vivia
  // solo en la semilla y las semillas no corren al actualizar un despliegue existente. Se detiene
  // AQUI, en el momento en que el defecto nace, y no doscientas lineas de pruebas despues.
  const parametros = await revisarParametrosExigidos(cliente);
  if (parametros.faltantes.length > 0) {
    console.error(
      '\nATENCION. Hay funciones de la base que consultan parametros que no existen en la tabla\n' +
        'parametro, de modo que fallaran o se degradaran en cuanto se invoquen:\n' +
        describirParametrosFaltantes(parametros.faltantes) +
        '\n\nUna migracion que introduce un dato sin el cual el sistema no funciona debe traer ese\n' +
        'dato consigo, con "on conflict (clave) do nothing", porque las semillas NO corren al\n' +
        'actualizar un despliegue que ya existe (CLAUDE.md, restricciones del motor). Si la\n' +
        'migracion que lo introdujo ya figura como aplicada, corregirla no repara esta base: hace\n' +
        'falta una migracion nueva que reponga el dato.',
    );
    process.exit(1);
  }
  console.log(
    `Verificacion de parametros exigidos: ${parametros.exigidos.length} parametro(s) que las ` +
      `funciones consultan, todos presentes.`,
  );
} finally {
  await cliente.end();
}
