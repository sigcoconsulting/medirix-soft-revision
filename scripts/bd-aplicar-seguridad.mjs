// Aplica la seguridad y las reglas del Paso 4: primero las politicas de seguridad a nivel de
// fila (supabase/politicas) y luego las funciones de base de datos (supabase/funciones), ambas
// en orden alfabetico de archivo. Todo el conjunto es idempotente (las politicas se reescriben
// con drop if exists + create, y las funciones con create or replace), de modo que el script
// puede volver a ejecutarse sobre una base ya configurada sin error.
//
// Cada archivo se aplica en su propia transaccion: si uno falla, ese archivo no deja nada a
// medias y el script se detiene informando cual fue. No se lleva registro de aplicados como en
// las migraciones, precisamente porque reaplicar es seguro y deseable tras cada cambio.
//
// CAMBIO DE FIRMA O DE TIPO DE RETORNO DE UNA FUNCION. "create or replace function" no puede
// cambiar el tipo de retorno ni la firma de una funcion que ya existe: Postgres lo rechaza con el
// codigo 42P13. Cuando eso ocurre -y solo entonces- este script elimina la funcion (derivando su
// firma exacta del catalogo) y vuelve a aplicar el archivo. Asi el cambio de firma lo maneja el
// programa por si solo, sin que nadie tenga que recordar agregar un "drop" ni ejecutar un paso
// manual. Si la funcion no se puede eliminar porque otro objeto depende de ella (por ejemplo una
// politica), la eliminacion falla de forma ruidosa: ese caso exige decision humana y no debe
// resolverse en silencio.
//
// SELLO DE SEGURIDAD. Al terminar POR COMPLETO y sin error, el script graba en interno.sello_seguridad
// una huella (resumen SHA-256) del contenido exacto de las politicas y las funciones aplicadas. El
// sello se invalida al empezar, de modo que si el script se detiene a medias la base queda SIN sello.
// bd-probar-sql exige que el sello exista y coincida con el codigo del repositorio antes de correr
// una sola prueba: asi nunca se prueba contra una seguridad aplicada a medias o desactualizada.
//
// Requiere la conexion directa con la clave privilegiada (igual que bd-migrar), porque crea
// objetos propiedad del dueno del esquema. Lee los datos no secretos de supabase/conexion.json
// y pide la contrasena por teclado, o toma BD_CONEXION_DIRECTA si esta definida.

import {
  conectar,
  archivosSql,
  leerSql,
  huellaSeguridad,
  iniciarInforme,
  DIR_POLITICAS,
  DIR_FUNCIONES,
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
import { verificarAplicabilidad } from './_aplicabilidad-sql.mjs';
import {
  autocontrol as autocontrolFuncionesMigraciones,
  leerCierreGeneral,
  leerMigraciones as leerMigracionesDeDisco,
  desajustesDeAperturas,
  describirDesajustes,
} from './_verificar-funciones-migraciones.mjs';

// Informe de la corrida (asunto P41). Con --informe <ruta>, todo lo que este guion imprime se
// escribe ademas en ese archivo, sin tuberia de por medio y sin tocar el aviso de la contrasena.
// Se invoca ANTES de cualquier salida para que el archivo no empiece a la mitad.
iniciarInforme();

// Rastro para la advertencia de aborto. Se pone en true si, al aplicar las funciones, alguna hubo
// que ELIMINARLA y recrearla por cambio de firma (la recuperacion del error 42P13). Importa porque
// una funcion recien recreada NACE ABIERTA a la API: sus permisos no se heredan, y solo se vuelven a
// cerrar cuando corre, al final, 9999. Un "create or replace" normal conserva los permisos previos y
// por eso no abre nada; eliminar y recrear si. cierreVerificado se pone en true cuando la
// verificacion de cierre confirma que no quedo ninguna funcion abierta de mas: a partir de ese punto
// un fallo posterior ya no puede haber dejado funciones expuestas, de modo que no se advierte en vano.
let seRecrearonFunciones = false;
let cierreVerificado = false;

// Advertencia de aborto. Si durante esta ejecucion se recreo alguna funcion y el cierre NO llego a
// verificarse, la base puede haber quedado con funciones expuestas a la API sin que el operario lo
// sepa. Se dice sin rodeos y se indica la unica salida segura: volver a correr la aplicacion de
// seguridad hasta que termine. Se llama desde todos los caminos de aborto posteriores a la recreacion.
function advertirPosibleAperturaDeFunciones() {
  if (seRecrearonFunciones && !cierreVerificado) {
    console.error(
      '\nADVERTENCIA DE SEGURIDAD. Durante esta ejecucion se elimino y recreo al menos una funcion\n' +
        'por cambio de firma, y el proceso se interrumpio ANTES de verificar el cierre del acceso a la\n' +
        'API. Una funcion recien recreada queda ABIERTA a la API hasta que el cierre (9999) corre al\n' +
        'final; por eso la base puede haber quedado con una o mas funciones expuestas. El sello de\n' +
        'seguridad quedo invalidado, de modo que las pruebas se negaran a correr. La UNICA forma de\n' +
        'volver a un estado seguro es volver a ejecutar "npm run bd:aplicar-seguridad" hasta que termine\n' +
        'SIN error. No corra pruebas ni abra la aplicacion al publico hasta entonces.',
    );
  }
}

// Antes de aplicar las funciones, confirmar que la funcion generada 0003 coincide con la matriz
// unica. Si diverge, no tiene sentido aplicar una funcion que ya no corresponde al JSON. No
// necesita conexion: es una comparacion de archivos.
{
  const r = verificarAplicabilidad();
  if (!r.ok) {
    console.error('\nATENCION. ' + r.mensaje + '\n');
    process.exit(1);
  }
}

// Y antes de aplicar nada, confirmar que lo CONCEDIDO en los archivos y lo AUTORIZADO en la lista
// blanca dicen lo mismo. 2026-11-21.
//
// POR QUE AQUI TAMBIEN, Y NO SOLO EN bd:migrar. Este guion es el que graba el sello de seguridad, y
// el que NO lo grabo en la corrida de actualizacion del Paso 16: aplico las tres capas sin un solo
// error, el verificador de catalogo denuncio tres funciones abiertas de mas -porque su grant estaba
// escrito y su autorizacion no- y el sello se quedo sin grabar, con lo cual bd:probar-sql se nego a
// correr por una causa que su mensaje no nombraba. El propietario reintento este mismo comando y
// obtuvo exactamente lo mismo, porque reaplicar la seguridad no puede arreglar una lista blanca
// incompleta: el defecto esta en el repositorio, no en la base. Esta comprobacion lo dice ANTES, sin
// conexion, y no deja que la corrida llegue a ese punto. No reemplaza al verificador de catalogo,
// que sigue siendo el unico que mira el estado real al terminar.
{
  // El guardian se comprueba a si mismo antes de juzgar, igual que en bd:migrar y en npm run
  // verificar. Sin esto, este comando -que es el que graba el sello- aprobaria en silencio si el
  // detector se rompiera, y un detector averiado se lee en la consola igual que un repositorio
  // limpio. Lo senalo la auditoria del guardian: era el unico de los tres enganches sin autocontrol.
  const fallosDelAutocontrol = autocontrolFuncionesMigraciones();
  if (fallosDelAutocontrol.length > 0) {
    console.error(
      '\nATENCION. No se aplica nada. El autocontrol del guardian de funciones en migraciones fallo,\n' +
        'de modo que su veredicto no significa nada. No es un problema del repositorio: es un problema\n' +
        'de scripts/_verificar-funciones-migraciones.mjs o de la lista blanca que importa.\n' +
        fallosDelAutocontrol.map((f) => `  - ${f}`).join('\n') +
        '\n',
    );
    process.exit(1);
  }

  const cierreGeneral = leerCierreGeneral();
  const desajustes = desajustesDeAperturas({
    cierre: cierreGeneral,
    migraciones: leerMigracionesDeDisco(),
  });
  if (desajustes.length > 0) {
    console.error(
      '\nATENCION. No se aplica nada. Las concesiones de ejecucion escritas en los archivos y la\n' +
        'lista blanca FUNCIONES_ABIERTAS_AUTORIZADAS no dicen lo mismo:\n' +
        describirDesajustes(desajustes) +
        '\n\nSi se aplicara la seguridad en este estado, el verificador de catalogo denunciaria esas\n' +
        'funciones al terminar, el SELLO DE SEGURIDAD NO SE GRABARIA y bd:probar-sql se negaria a\n' +
        'correr por falta de sello. Reintentar este comando no lo arregla: corrija el repositorio.\n' +
        `La regla exige los dos sitios, el "grant execute" en supabase/funciones/${cierreGeneral.nombre}\n` +
        'y la autorizacion con su alcance exacto en scripts/_verificar-cierre-funciones.mjs. Si la\n' +
        'funcion NO debe estar abierta, quite su grant en lugar de autorizarla.\n',
    );
    process.exit(1);
  }
}

// Extrae los nombres calificados (esquema y nombre) de las funciones que DEFINE un archivo SQL.
// Solo necesita el nombre y el esquema; los tipos de los argumentos NO se leen del texto -donde
// podrian traer valores por defecto que complican la firma- sino del catalogo, que es la fuente
// fiable. Reconoce "create function" y "create or replace function".
function nombresDeFuncion(sql) {
  const expresion =
    /create\s+(?:or\s+replace\s+)?function\s+([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)/gi;
  const nombres = [];
  let coincidencia;
  while ((coincidencia = expresion.exec(sql)) !== null) {
    nombres.push({ esquema: coincidencia[1], nombre: coincidencia[2] });
  }
  return nombres;
}

// Elimina TODAS las funciones existentes con ese esquema y nombre, derivando la firma de cada una
// del catalogo (pg_get_function_identity_arguments). Se usa solo en la recuperacion automatica
// cuando Postgres rechaza un "create or replace" por cambio de firma o de tipo de retorno. Sin
// CASCADE a proposito: si algo depende de la funcion, la eliminacion falla y el script se detiene,
// que es lo correcto, porque ese caso exige decision humana.
async function eliminarFuncionesPorNombre(cliente, esquema, nombre) {
  const r = await cliente.query(
    `select format('drop function %I.%I(%s)', n.nspname, p.proname,
            pg_get_function_identity_arguments(p.oid)) as sentencia
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = $1 and p.proname = $2`,
    [esquema, nombre],
  );
  for (const fila of r.rows) {
    await cliente.query(fila.sentencia);
  }
}

async function aplicarCarpeta(cliente, etiqueta, directorio) {
  const archivos = archivosSql(directorio);
  if (archivos.length === 0) {
    console.log(`No hay archivos en ${etiqueta}.`);
    return 0;
  }
  console.log(`\n${etiqueta}`);
  for (const nombre of archivos) {
    process.stdout.write(`  Aplicando ${nombre} ... `);
    const sql = leerSql(directorio, nombre);
    await cliente.query('begin');
    try {
      await cliente.query(sql);
      await cliente.query('commit');
      console.log('OK');
    } catch (error) {
      await cliente.query('rollback');
      // 42P13 (invalid_function_definition) es el error que da "create or replace function" cuando
      // cambia el tipo de retorno o la firma de una funcion existente. Solo en ese caso se intenta
      // la recuperacion automatica: eliminar la funcion y recrear el archivo. Cualquier otro error
      // se propaga sin tocar nada.
      if (error.code !== '42P13') {
        console.log('FALLO');
        throw error;
      }
      const nombres = nombresDeFuncion(sql);
      if (nombres.length === 0) {
        console.log('FALLO');
        throw error;
      }
      await cliente.query('begin');
      try {
        for (const { esquema, nombre: fn } of nombres) {
          await eliminarFuncionesPorNombre(cliente, esquema, fn);
        }
        await cliente.query(sql);
        await cliente.query('commit');
        // Deja rastro: la funcion recreada nace abierta y solo se cerrara al correr 9999. Si el
        // proceso aborta antes de verificar el cierre, hay que advertirlo (ver advertir...()).
        seRecrearonFunciones = true;
        console.log('OK (cambio de firma: funcion eliminada y recreada)');
      } catch (error2) {
        await cliente.query('rollback');
        console.log('FALLO');
        throw error2;
      }
    }
  }
  return archivos.length;
}

// Crea la tabla del sello si falta e invalida el sello actual. Se llama ANTES de aplicar nada: si
// el script se detiene a medias, la base queda sin sello y bd-probar-sql se niega a correr.
async function invalidarSello(cliente) {
  await cliente.query('begin');
  try {
    await cliente.query(
      `create table if not exists interno.sello_seguridad (
         id int primary key default 1 check (id = 1),
         huella text not null,
         aplicado_en timestamptz not null default now()
       )`,
    );
    await cliente.query('delete from interno.sello_seguridad');
    await cliente.query('commit');
  } catch (error) {
    await cliente.query('rollback');
    throw error;
  }
}

// Comprueba que la siembra haya terminado por completo, leyendo la marca que graba bd-semilla en
// interno.siembra_completa SOLO cuando todas las semillas corrieron sin error. Si la marca falta
// -porque la siembra fallo, ni siquiera corrio, o la detuvo su guardian de columnas- esta funcion
// devuelve false. Se trata la ausencia de la tabla (42P01) igual que la ausencia de marca: sin
// siembra confirmada. De este modo una reconstruccion a medias no puede terminar sellada.
async function siembraCompleta(cliente) {
  try {
    const r = await cliente.query('select 1 from interno.siembra_completa where id = 1');
    return r.rows.length > 0;
  } catch (error) {
    if (error.code === '42P01') return false;
    throw error;
  }
}

// Graba el sello con la huella del codigo de seguridad recien aplicado. Se llama al FINAL, solo si
// todo lo anterior salio bien.
async function grabarSello(cliente, huella) {
  await cliente.query('begin');
  try {
    await cliente.query(
      'insert into interno.sello_seguridad (id, huella) values (1, $1)',
      [huella],
    );
    await cliente.query('commit');
  } catch (error) {
    await cliente.query('rollback');
    throw error;
  }
}

const cliente = await conectar();
try {
  // El sello se invalida antes de tocar nada: "seguridad a medias" nunca debe confundirse con
  // "seguridad aplicada". Solo se vuelve a grabar al final, si todo sale bien.
  await invalidarSello(cliente);

  // La seguridad no se sella sobre una base a medio sembrar. Si la siembra no termino -fallo, no
  // corrio, o la detuvo su guardian de columnas- se aborta aqui, antes de aplicar nada. El sello ya
  // quedo invalidado, de modo que la base permanece SIN sello y bd-probar-sql se negara a correr.
  // Esto cierra el hueco por el que una reconstruccion fallida dejaba pasar a las pruebas.
  if (!(await siembraCompleta(cliente))) {
    console.error(
      '\nATENCION. No consta que la siembra haya terminado (falta la marca interno.siembra_completa).\n' +
        'La seguridad no se aplica ni se sella sobre una base a medio construir. Ejecute primero\n' +
        '"npm run bd:semilla" (o reconstruya con "npm run bd:reiniciar -- --confirmar") hasta que la\n' +
        'siembra termine sin error, y vuelva a correr la aplicacion de seguridad.',
    );
    process.exit(1);
  }

  const politicas = await aplicarCarpeta(
    cliente,
    'Politicas de seguridad',
    DIR_POLITICAS,
  );
  const funciones = await aplicarCarpeta(cliente, 'Funciones de reglas', DIR_FUNCIONES);
  console.log(
    `\nListo. ${politicas} archivo(s) de politicas y ${funciones} archivo(s) de funciones aplicados.`,
  );

  // Autoverificacion del cierre que acaba de aplicar 9999: ninguna funcion del esquema public
  // debe quedar abierta a la API mas alla de lo autorizado.
  const abiertas = await funcionesAbiertasDeMas(cliente);
  if (abiertas.length > 0) {
    console.error(
      '\nATENCION. Tras aplicar la seguridad quedaron funciones abiertas a la API sin autorizacion:\n' +
        describirViolaciones(abiertas) +
        '\n\nRevise supabase/funciones/9999_cerrar_ejecucion_funciones.sql y la lista blanca de\n' +
        'scripts/_verificar-cierre-funciones.mjs.',
    );
    advertirPosibleAperturaDeFunciones();
    process.exit(1);
  }
  // El cierre quedo confirmado: ninguna funcion quedo abierta de mas. A partir de aqui, un fallo
  // posterior ya no puede haber dejado funciones expuestas (ver advertirPosibleAperturaDeFunciones).
  cierreVerificado = true;
  console.log('Verificacion de cierre de funciones: sin funciones abiertas de mas.');

  // Autoverificacion del cierre de vistas, con la misma PARADA obligatoria: ninguna vista del
  // esquema public debe quedar legible a la API fuera de la lista autorizada, y toda vista
  // autorizada debe declararse con security_invoker = true (si no, saltaria la RLS de sus tablas).
  const vistas = await vistasExpuestasDeMas(cliente);
  if (vistas.length > 0) {
    console.error(
      '\nATENCION. Tras aplicar la seguridad hay vistas del esquema public que incumplen el cierre:\n' +
        describirViolacionesVistas(vistas) +
        '\n\nRevise los "grant select on <vista>" de supabase/politicas/0002, la declaracion\n' +
        'security_invoker de la vista en su migracion, y la lista blanca de scripts/_verificar-vistas.mjs.',
    );
    process.exit(1);
  }
  console.log(
    'Verificacion de cierre de vistas: sin vistas expuestas de mas ni sin security_invoker.',
  );

  // Autoverificacion de los parametros exigidos. Aqui, a diferencia de bd-migrar, ya esta aplicada
  // la capa de funciones completa, de modo que el conjunto de parametros que el codigo consulta
  // esta entero. La seguridad NO se sella sobre una base en la que una funcion de negocio
  // consultaria un parametro inexistente: ese es el estado que dejo 61 de 90 pruebas en rojo el
  // 2026-11-09, y el sello no debe declarar apta una base asi.
  const parametros = await revisarParametrosExigidos(cliente);
  if (parametros.faltantes.length > 0) {
    console.error(
      '\nATENCION. Hay funciones de la base que consultan parametros que no existen en la tabla\n' +
        'parametro, de modo que fallaran o se degradaran en cuanto se invoquen:\n' +
        describirParametrosFaltantes(parametros.faltantes) +
        '\n\nSi el parametro lo introdujo una migracion, esa migracion debe insertarlo ella misma\n' +
        'con "on conflict (clave) do nothing": las semillas NO corren al actualizar un despliegue\n' +
        'existente (CLAUDE.md, restricciones del motor). Si esa migracion ya figura como aplicada,\n' +
        'hace falta una migracion nueva que reponga el dato. La base queda SIN sello.',
    );
    process.exit(1);
  }
  console.log(
    `Verificacion de parametros exigidos: ${parametros.exigidos.length} parametro(s) que las ` +
      `funciones consultan, todos presentes.`,
  );

  // Todo salio bien: se graba el sello con la huella del codigo de seguridad aplicado, para que
  // bd-probar-sql confirme que prueba justo esta version y no otra.
  const huella = huellaSeguridad();
  await grabarSello(cliente, huella);
  console.log(`Sello de seguridad grabado (huella ${huella.slice(0, 12)}...).`);
} catch (error) {
  console.error('\nNo se pudo aplicar la seguridad: ' + error.message);
  advertirPosibleAperturaDeFunciones();
  process.exit(1);
} finally {
  await cliente.end();
}
