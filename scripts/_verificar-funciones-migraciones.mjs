// Guardian estatico: toda funcion del esquema public creada en una MIGRACION tiene que quedar
// cerrada a la API en esa misma migracion o en una posterior.
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 14 (bajas y ajustes, M09). Nace de un defecto mio que
// detuvo la reconstruccion del cierre de ese paso. Propuesto por Claude; sujeto a revision del
// propietario.
//
// =========================================================================================
// POR QUE EXISTE
// =========================================================================================
// Toda funcion del esquema public NACE ABIERTA: PostgreSQL concede ejecucion al rol PUBLIC por
// omision y Supabase agrega la suya a anon y a authenticated. La ausencia de un grant no protege
// nada. El proyecto resuelve eso en la capa de funciones, con el cierre general de
// supabase/funciones/9999 y su verificador de catalogo (_verificar-cierre-funciones.mjs).
//
// Pero esa capa se aplica DESPUES de todas las migraciones, y bd-migrar corre el verificador de
// catalogo al terminar de migrar. De modo que una funcion creada en una migracion y no cerrada ahi
// mismo deja la base, durante toda la fase de migraciones, con una funcion de public ejecutable por
// cualquiera con la clave publica del navegador; y hace fallar bd:migrar con razon.
//
// EL DANO NO ES LA ADVERTENCIA, ES LA CADENA, y es lo que justifica este archivo. Al cerrar el
// Paso 14, la migracion 0038 creo public.nombre_de_usuario sin cerrarla. Sobre la base con datos el
// aviso aparecio y bd:aplicar-seguridad lo arreglo a continuacion, de modo que la corrida termino en
// verde y el defecto quedo tapado. En la RECONSTRUCCION desde base vacia, bd:migrar se detuvo antes
// de la siembra: bd:reiniciar nunca sembro, la aplicacion de seguridad se nego por falta de la marca
// de siembra, el aprovisionamiento de usuarios fallo con 23503 porque no existia el almacen 01, y
// las pruebas se negaron por falta de sello. Un grant olvidado dejo la base inservible a mitad de
// construccion.
//
// El verificador de catalogo (_verificar-cierre-funciones.mjs) ya detecta el estado defectuoso, y
// solo PUEDE detectarlo CONTRA LA BASE, es decir cuando el propietario corre el comando y el dano ya
// esta hecho. Este guardian lo detecta leyendo los archivos, sin conexion, dentro de
// "npm run verificar" y al inicio de bd:migrar antes de tocar la base: es el mismo reparto de
// trabajo que el guardian de la matriz de aplicabilidad.
//
// =========================================================================================
// LA REGLA QUE IMPONE, Y POR QUE ADMITE UNA EXCEPCION
// =========================================================================================
// Una funcion de public creada en una migracion es correcta si se cumple AL MENOS UNA de estas dos:
//
//   1. Alguna migracion -la misma o una POSTERIOR- la revoca de public, de anon y de authenticated.
//      Los tres hacen falta: el de PUBLIC quita el grant implicito del que los otros dos heredan, y
//      los otros dos quitan los grants directos que agrega Supabase. Despues de revocar, la
//      migracion puede reabrirla a lo que corresponda; eso ya no es asunto de este guardian, porque
//      de ahi en adelante responde el verificador de catalogo contra la lista blanca.
//
//   2. La lista blanca FUNCIONES_ABIERTAS_AUTORIZADAS la autoriza abierta a anon Y a authenticated.
//      En ese caso el estado por omision -abierta a los dos- COINCIDE con el autorizado, de modo que
//      no revocarla no deja ninguna puerta que la lista blanca no haya aprobado. Es el caso de
//      public.hora_servidor, que la pantalla de arranque invoca sin sesion para comprobar la
//      conexion (migracion 0000). Sin esta excepcion el guardian pediria revocar y reabrir una
//      funcion para dejarla igual, que es ruido y no seguridad.
//
// La lista blanca se IMPORTA de _verificar-cierre-funciones.mjs y no se copia: si estuviera escrita
// dos veces, este guardian podria aprobar un alcance que el otro rechaza, que es justamente el
// defecto que los dos existen para evitar (asunto P5).
//
// ALCANCE DELIBERADO. Solo mira el esquema PUBLIC, que es el unico expuesto a la interfaz de datos:
// las funciones del esquema interno -disparadores de auditoria y de validacion- no son invocables
// desde la API porque ese esquema no se publica, y aun asi las migraciones las revocan por higiene.
// Y solo mira las MIGRACIONES: la capa de funciones termina siempre con el cierre general de 9999,
// que es su propia red.
//
// =========================================================================================
// LIMITES CONOCIDOS DEL LECTOR, Y HACIA QUE LADO FALLA CADA UNO
// =========================================================================================
// Este guardian no es un analizador de SQL: reconoce las dos sentencias que le importan con
// expresiones regulares sobre el texto ya limpio de comentarios y de cuerpos. Esos son sus limites,
// y lo que hay que saber de cada uno es HACIA QUE LADO FALLA. Un limite que produce una falsa alarma
// es tolerable -detiene la corrida, se lee el mensaje y se corrige el SQL-; uno que produce un
// silencio es el que hay que conocer, porque deja pasar justamente lo que el guardian vigila.
//
//   1. SOBRECARGAS (silencio). Las funciones se identifican por nombre calificado y no por firma
//      completa, de modo que con dos sobrecargas del mismo nombre el revoke de una contaria por la
//      otra y la segunda quedaria abierta sin que nadie lo dijera. El proyecto no tiene ninguna
//      sobrecarga; si alguna vez la tuviera, este archivo tendria que comparar firmas.
//
//   2. IDENTIFICADORES ENTRE COMILLAS DOBLES (silencio). Los nombres se reconocen como
//      [a-z_][a-z0-9_]*, de modo que un create de public."miFuncion" no se ve, y por lo tanto
//      tampoco se exige su cierre. No es un riesgo real mientras se respete la convencion 8 del
//      contrato -identificadores en minusculas, sin tildes y con guion bajo-, que es la razon por la
//      que el lector se escribio asi. Queda anotado porque es el unico limite capaz de ocultar una
//      funcion entera.
//
//   3. TIPOS CON PARENTESIS DENTRO DE LA LISTA DE ARGUMENTOS (falsa alarma). La lista de argumentos
//      del revoke se reconoce como ([^)]*), de modo que un revoke sobre f(numeric(10,2)) no se
//      cuenta y el guardian pedira cerrar una funcion que si esta cerrada.
//
//   4. VARIAS FUNCIONES EN UN SOLO REVOKE O EN UN SOLO DROP (falsa alarma en el revoke, silencio en
//      el drop). "revoke all on function a(int), b(int) from ..." no se reconoce, porque despues del
//      primer parentesis el lector espera la palabra from, y las dos quedarian reportadas como sin
//      cerrar. En "drop function a(int), b(int)" solo se ve la primera, y una eliminacion que no se
//      ve deja creer que la funcion sigue cerrada si una migracion posterior la recrea.
//
//   5. REVOKE POR LOTE SOBRE EL ESQUEMA (falsa alarma). "revoke all on all functions in schema
//      public from ..." no se cuenta como cierre de ninguna funcion en concreto. Es deliberado: ese
//      revoke alcanza a lo que exista en el momento de aplicarlo y nada garantiza que alcance a la
//      funcion que esta migracion acaba de crear si el orden fuera el contrario. El cierre se
//      escribe funcion por funcion.
//
// Los limites 3, 4 y 5 se corrigen escribiendo un revoke y un drop por funcion, que es como esta
// escrito todo el repositorio y como conviene que siga: una linea por funcion se lee y se audita
// mejor que una lista. Si alguna vez hiciera falta admitirlos, el cambio es en funcionesRevocadas,
// en eventosDelArchivo y en sus casos de autocontrol.
//
// QUE SI SE RESUELVE Y NO SE DECLARA COMO LIMITE. Dos cosas que una auditoria de este mismo lote
// encontro y que no estan en la lista de arriba porque se corrigieron en lugar de documentarse: el
// par "drop function" mas "create function" en una migracion posterior, que vuelve a abrir la
// funcion y que la primera version de este guardian daba por cerrada (ver funcionesEliminadas y el
// caso 8 del autocontrol), y la creacion de un PROCEDIMIENTO, que ahora se reporta como no
// verificable en lugar de pasar inadvertida (ver procedimientosCreados y el caso 12).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { archivosSql, DIR_MIGRACIONES, DIR_FUNCIONES } from './_bd-util.mjs';
import { FUNCIONES_ABIERTAS_AUTORIZADAS } from './_verificar-cierre-funciones.mjs';

// -----------------------------------------------------------------------------------------
// Limpieza del SQL antes de buscar sentencias
// -----------------------------------------------------------------------------------------
// POR QUE NO SE PUEDE BUSCAR CON UNA EXPRESION REGULAR SOBRE EL TEXTO CRUDO. Los archivos de este
// proyecto estan llenos de comentarios largos que NOMBRAN las sentencias que explican: el encabezado
// de la 0039, por ejemplo, escribe "revoke all on function ..." dentro de un comentario. Y el cuerpo
// de toda funcion viene entre marcas de dolar y puede contener cualquier cosa, incluidas sentencias
// completas. Buscar sin limpiar daria por cerrada una funcion porque alguien escribio la palabra
// revoke en un comentario, que es peor que no tener guardian.
//
// Se recorre el texto una vez, caracter por caracter, reconociendo en cada posicion lo que empieza
// ahi: comentario de linea, comentario de bloque (anidable, como en PostgreSQL), cadena entre
// comillas simples o cuerpo entre marcas de dolar. Todo eso se reemplaza por un espacio, de modo que
// lo que queda son unicamente las sentencias.
export function sinComentariosNiCuerpos(sql) {
  let salida = '';
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const dos = sql.slice(i, i + 2);
    // Comentario de linea.
    if (dos === '--') {
      const fin = sql.indexOf('\n', i);
      i = fin === -1 ? n : fin;
      salida += ' ';
      continue;
    }
    // Comentario de bloque, que en PostgreSQL se puede anidar.
    if (dos === '/*') {
      let nivel = 1;
      i += 2;
      while (i < n && nivel > 0) {
        if (sql.slice(i, i + 2) === '/*') {
          nivel += 1;
          i += 2;
        } else if (sql.slice(i, i + 2) === '*/') {
          nivel -= 1;
          i += 2;
        } else {
          i += 1;
        }
      }
      salida += ' ';
      continue;
    }
    // Cadena entre comillas simples, con la duplicacion '' como escape.
    if (sql[i] === "'") {
      i += 1;
      while (i < n) {
        if (sql[i] === "'" && sql[i + 1] === "'") {
          i += 2;
        } else if (sql[i] === "'") {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      salida += " '' ";
      continue;
    }
    // Cuerpo entre marcas de dolar: $$ ... $$ o $etiqueta$ ... $etiqueta$.
    const marca = /^\$[A-Za-z_]*\$/.exec(sql.slice(i));
    if (marca) {
      const etiqueta = marca[0];
      const cierre = sql.indexOf(etiqueta, i + etiqueta.length);
      i = cierre === -1 ? n : cierre + etiqueta.length;
      salida += ' ';
      continue;
    }
    salida += sql[i];
    i += 1;
  }
  return salida;
}

// Normaliza el nombre de una funcion a "esquema.nombre" en minusculas. Una funcion sin esquema
// explicito en una migracion es del esquema public: las migraciones corren con search_path por
// omision y ahi es donde nacen.
function calificar(nombre) {
  const limpio = nombre.trim().toLowerCase();
  return limpio.includes('.') ? limpio : `public.${limpio}`;
}

// Las cuatro sentencias que este guardian reconoce. Se declaran como fabricas y no como constantes
// porque una expresion regular con bandera global guarda su posicion entre llamadas: compartir la
// misma instancia haria que la segunda lectura del mismo archivo empezara por la mitad.
const RE_CREAR_FUNCION = () =>
  /\bcreate\s+(?:or\s+replace\s+)?function\s+([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?)\s*\(/gi;
const RE_ELIMINAR_FUNCION = () =>
  /\bdrop\s+function\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?)/gi;
const RE_REVOCAR_FUNCION = () =>
  /\brevoke\s+[\s\S]*?\bon\s+function\s+([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?)\s*\([^)]*\)\s*from\s+([^;]+);/gi;
const RE_CREAR_PROCEDIMIENTO = () =>
  /\bcreate\s+(?:or\s+replace\s+)?procedure\s+([a-z_][a-z0-9_]*(?:\.[a-z_][a-z0-9_]*)?)\s*\(/gi;

// Funciones de public que un archivo CREA.
export function funcionesCreadas(sqlLimpio) {
  const creadas = [];
  const re = RE_CREAR_FUNCION();
  let m;
  while ((m = re.exec(sqlLimpio)) !== null) {
    const nombre = calificar(m[1]);
    if (nombre.startsWith('public.') && !creadas.includes(nombre)) {
      creadas.push(nombre);
    }
  }
  return creadas;
}

// Funciones de public que un archivo ELIMINA.
//
// POR QUE HACE FALTA MIRAR EL DROP, Y NO SOLO EL CREATE Y EL REVOKE. Lo senalo la auditoria de
// guardianes de este mismo lote, y es un silencio, la clase de defecto que importa. "create or
// replace function" CONSERVA los privilegios de la funcion que reemplaza, de modo que recrearla no
// vuelve a abrirla. Pero "drop function" seguidos de "create function" la hacen NACER DE NUEVO, con
// los privilegios por omision, es decir ABIERTA otra vez; y ese par no es una rareza, es la salida
// obligada de la restriccion 1 del motor -cambiar el tipo de retorno de una funcion exige eliminarla
// primero-. La primera version de este guardian guardaba "primer archivo que crea" y "primer archivo
// que revoca" sin comparar el orden, de modo que una funcion cerrada en la migracion 0039 y
// reconstruida en una 0045 con drop y create quedaba dada por cerrada para siempre. El nombre se
// toma sin la lista de argumentos a proposito: el estado se lleva por nombre calificado, igual que en
// el resto del archivo, y PostgreSQL admite el drop sin firma cuando no hay sobrecarga.
export function funcionesEliminadas(sqlLimpio) {
  const eliminadas = [];
  const re = RE_ELIMINAR_FUNCION();
  let m;
  while ((m = re.exec(sqlLimpio)) !== null) {
    const nombre = calificar(m[1]);
    if (nombre.startsWith('public.') && !eliminadas.includes(nombre)) {
      eliminadas.push(nombre);
    }
  }
  return eliminadas;
}

// Procedimientos de public que un archivo crea. El proyecto no tiene ninguno y no debe tenerlos sin
// decidirlo: un procedimiento nace con los mismos privilegios por omision que una funcion, pero se
// revoca con otra sintaxis ("on procedure" o "on routine") que este guardian no reconoce. En lugar
// de callar sobre lo que no puede juzgar -un silencio, el peor modo de fallar de un guardian-, los
// reporta como violacion y obliga a decidir: o se revoca a mano y se agrega aqui el reconocimiento
// de esa sintaxis, o no se usan procedimientos.
export function procedimientosCreados(sqlLimpio) {
  const creados = [];
  const re = RE_CREAR_PROCEDIMIENTO();
  let m;
  while ((m = re.exec(sqlLimpio)) !== null) {
    const nombre = calificar(m[1]);
    if (nombre.startsWith('public.') && !creados.includes(nombre)) {
      creados.push(nombre);
    }
  }
  return creados;
}

// Los tres sucesos que cambian el estado de una funcion, EN ORDEN DE APARICION dentro del archivo.
// El orden importa dentro de un mismo archivo: una migracion que elimina, recrea y revoca en ese
// orden deja la funcion cerrada, y la misma migracion con el revoke antes del drop la deja abierta.
export function eventosDelArchivo(sqlLimpio) {
  const eventos = [];
  const recoger = (re, tipo, exigirTresRoles) => {
    let m;
    while ((m = re.exec(sqlLimpio)) !== null) {
      const nombre = calificar(m[1]);
      if (!nombre.startsWith('public.')) continue;
      if (exigirTresRoles) {
        const roles = (m[2] ?? '').toLowerCase();
        const tieneLosTres =
          /\bpublic\b/.test(roles) &&
          /\banon\b/.test(roles) &&
          /\bauthenticated\b/.test(roles);
        if (!tieneLosTres) continue;
      }
      eventos.push({ posicion: m.index, tipo, funcion: nombre });
    }
  };
  recoger(RE_CREAR_FUNCION(), 'crear', false);
  recoger(RE_ELIMINAR_FUNCION(), 'eliminar', false);
  recoger(RE_REVOCAR_FUNCION(), 'revocar', true);
  return eventos.sort((a, b) => a.posicion - b.posicion);
}

// Funciones de public que un archivo REVOCA de los tres roles que hacen falta. Un revoke que olvide
// uno de los tres no cuenta, y el mensaje de error lo dice, porque revocar solo de PUBLIC deja vivos
// los grants directos de Supabase a anon y a authenticated.
export function funcionesRevocadas(sqlLimpio) {
  const revocadas = [];
  const re = RE_REVOCAR_FUNCION();
  let m;
  while ((m = re.exec(sqlLimpio)) !== null) {
    const nombre = calificar(m[1]);
    const roles = m[2].toLowerCase();
    const tieneLosTres =
      /\bpublic\b/.test(roles) &&
      /\banon\b/.test(roles) &&
      /\bauthenticated\b/.test(roles);
    if (nombre.startsWith('public.') && tieneLosTres && !revocadas.includes(nombre)) {
      revocadas.push(nombre);
    }
  }
  return revocadas;
}

// Nombres calificados que la lista blanca autoriza abiertos a anon Y a authenticated, que es el
// unico caso en el que no revocar es correcto (ver el encabezado).
function autorizadasAbiertasATodos() {
  return FUNCIONES_ABIERTAS_AUTORIZADAS.filter((f) => f.anon && f.auth).map((f) =>
    calificar(f.nombre),
  );
}

// Revisa una lista de migraciones ya leidas y devuelve las violaciones.
//
// Recibe [{ nombre, sql }] EN ORDEN DE APLICACION, y no una ruta, por dos razones: para que el
// autocontrol de mas abajo pueda ejercitarlo con casos escritos a mano, y para que la comprobacion
// de "revocada en una migracion POSTERIOR" sea exacta, porque el orden importa.
//
// SE LLEVA UN ESTADO POR FUNCION Y NO DOS LISTAS, y esa es la correccion del silencio que describe
// el comentario de funcionesEliminadas. Cada funcion de public esta, en cada punto de la cadena, en
// uno de tres estados: inexistente, abierta (existe con los privilegios por omision, es decir
// ejecutable por cualquiera) o cerrada (revocada de los tres roles). Las sentencias la mueven entre
// ellos: crearla cuando no existe la deja ABIERTA; recrearla con "or replace" cuando ya existe no
// cambia nada, porque PostgreSQL conserva los privilegios; eliminarla la deja INEXISTENTE, y con eso
// pierde el cierre que tuviera; revocarla la deja CERRADA. Al terminar la cadena, toda funcion que
// siga ABIERTA es una violacion, y el archivo que se reporta es el de la creacion que la dejo asi.
export function funcionesDeMigracionSinCerrar(migraciones) {
  const exentas = autorizadasAbiertasATodos();
  const estado = new Map(); // nombre -> { fase: 'abierta'|'cerrada'|'inexistente', archivo }
  const violaciones = [];
  for (const { nombre: archivo, sql } of migraciones) {
    const limpio = sinComentariosNiCuerpos(sql);
    for (const proc of procedimientosCreados(limpio)) {
      violaciones.push({ funcion: proc, archivo, procedimiento: true });
    }
    for (const ev of eventosDelArchivo(limpio)) {
      const actual = estado.get(ev.funcion);
      if (ev.tipo === 'crear') {
        if (!actual || actual.fase === 'inexistente') {
          estado.set(ev.funcion, { fase: 'abierta', archivo });
        }
      } else if (ev.tipo === 'eliminar') {
        estado.set(ev.funcion, { fase: 'inexistente', archivo });
      } else if (actual && actual.fase === 'abierta') {
        estado.set(ev.funcion, { fase: 'cerrada', archivo: actual.archivo });
      }
    }
  }

  for (const [fn, e] of estado) {
    if (e.fase !== 'abierta') continue;
    if (exentas.includes(fn)) continue;
    violaciones.push({ funcion: fn, archivo: e.archivo });
  }
  return violaciones.sort((a, b) => a.funcion.localeCompare(b.funcion));
}

// Lee las migraciones del repositorio, en orden de aplicacion.
export function leerMigraciones(directorio = DIR_MIGRACIONES) {
  return archivosSql(directorio).map((nombre) => ({
    nombre,
    sql: readFileSync(join(directorio, nombre), 'utf8'),
  }));
}

export function describirViolacionesFunciones(violaciones) {
  return violaciones
    .map((v) =>
      v.procedimiento
        ? `  - ${v.funcion} es un PROCEDIMIENTO creado en ${v.archivo}; este guardian no reconoce la ` +
          'sintaxis de su revoke ("on procedure" / "on routine") y no puede dar fe de que quede cerrado'
        : `  - ${v.funcion} se crea en ${v.archivo} y ninguna migracion posterior la revoca de public, anon y authenticated`,
    )
    .join('\n');
}

// =========================================================================================
// SEGUNDA REGLA: LO CONCEDIDO EN LOS ARCHIVOS Y LO AUTORIZADO EN LA LISTA BLANCA DICEN LO MISMO
// =========================================================================================
// 2026-11-21, Paso 16. Nace de un defecto mio, y el defecto no fue el grant: fue escribirlo en UN
// SOLO de los dos sitios que la regla exige. La migracion 0043 creo tres funciones de lectura
// -firmantes_acta_recepcion, firmantes_acta_entrega y firmantes_orden_pedido-, las revoco de los
// tres roles y las concedio a authenticated, y el cierre general de supabase/funciones/9999 repitio
// ese grant como corresponde; lo que falto fue declararlas en FUNCIONES_ABIERTAS_AUTORIZADAS.
// LA CADENA QUE ESO PRODUJO, que es lo que justifica este codigo: bd:migrar aplico la 0043 y avisó;
// bd:aplicar-seguridad aplico las tres capas, volvio a avisar y NO GRABO EL SELLO de seguridad; y
// bd:probar-sql se nego a correr por falta de sello. Tres comandos, el ultimo detenido por una
// causa que su mensaje no nombraba, y un reintento del propietario que dio exactamente lo mismo,
// porque reaplicar la seguridad no podia arreglar una lista blanca incompleta. El repositorio se
// veia correcto: `npm run verificar` pasaba en verde, porque ningun guardian comparaba los dos
// sitios sin conexion a la base.
// LO QUE COMPRUEBA, Y EN LOS DOS SENTIDOS. Lee las concesiones de ejecucion escritas en el cierre
// general y en las migraciones, calcula el estado NETO rol por rol -un grant posterior a un revoke
// abre, y al contrario- y lo compara con la lista blanca:
//   a. concedida en el cierre y no autorizada en la lista: es el caso real de arriba, y es el que
//      detiene la cadena contra la base.
//   b. autorizada en la lista y no concedida en el cierre: la funcion quedaria CERRADA despues de
//      bd:aplicar-seguridad y la pantalla que la invoca fallaria con 42501. El verificador de
//      catalogo no lo ve, porque solo vigila la sobreexposicion; esta es la direccion contraria.
//   c. concedida en una migracion a un rol que la lista no autoriza: durante la fase de migraciones
//      esa funcion queda expuesta, y es cuando no hay cierre general que la proteja.
//   d. el cierre general tiene que EMPEZAR cerrandolo todo, porque sus grants solo describen el
//      estado final si antes se revoco el esquema entero.
//   e. un grant sobre TODAS las funciones del esquema no se admite nunca: abriria de golpe lo que
//      la lista blanca autoriza una por una.
// LO QUE NO VE, dicho de frente, porque un guardian que calla sobre sus limites es peor que no
// tenerlo. De todo lo que sigue responde el verificador de catalogo, que es el unico que mira la
// base de verdad; aqui se enumera para que nadie suponga mas de lo que este lector hace:
//   - un grant construido dentro de un bloque dinamico (`do $$ ... execute 'grant ...' ... $$`) es
//     invisible, porque el limpiador de este archivo descarta los cuerpos entre marcas de dolar.
//   - un `alter default privileges` no se interpreta.
//   - el estado por omision de una funcion recien creada -abierta sin ningun grant- no es asunto de
//     esta regla sino de la primera.
//   - LAS SOBRECARGAS SE LLEVAN POR NOMBRE, no por firma, igual que la lista blanca y que el
//     verificador de catalogo, que tambien autoriza por nombre. De ahi se sigue que conceder
//     `f(int)` y `f(text)` y revocar solo `f(int)` deja a `f` por cerrada en este modelo mientras
//     `f(text)` sigue abierta en la base. Este proyecto no tiene ninguna funcion sobrecargada en
//     `public`, y si alguna vez la tiene, lo que corresponde es decidir el alcance por firma en los
//     dos sitios a la vez, no parchear este lector.
//   - una cadena escrita con la sintaxis de escapes `E'...\'...'` desincroniza el limpiador que
//     comparte con la primera regla y puede tragarse lo que sigue. No hay ninguna en el
//     repositorio -se comprobo-, y corregir el limpiador tocaria tambien la primera regla, de modo
//     que queda anotado aqui y no parcheado a ciegas.
// Los cinco limites, y los cuatro huecos que SI se corrigieron -el hueco entre `grant` y `on` que
// cruzaba sentencias, la firma ausente, los nombres entre comillas y la asimetria de PUBLIC-, los
// encontro una auditoria de este mismo guardian el dia en que se escribio, sondeando el detector
// con mutaciones. Los corregidos tienen cada uno su control positivo en el autocontrol.

// Roles de la API que importan. Un grant a PUBLIC alcanza a los dos, y por eso se trata como tal.
//
// SE BUSCA CADA ROL CON FRONTERA DE PALABRA Y NO PARTIENDO POR COMAS, y la diferencia no es de
// estilo. Partir por comas y comparar la pieza entera deja pasar dos formas legitimas de escribir la
// sentencia: `to authenticated with grant option`, donde la pieza es «authenticated with grant
// option» y no coincide con nada, y el identificador entre comillas dobles. Las dos quedarian sin
// contar, es decir el guardian CALLARIA ante un grant real, que es su peor modo de fallar. La
// frontera de palabra no confunde un rol con otro que lo contenga -«authenticated_users» no coincide
// con `\bauthenticated\b` porque el guion bajo es caracter de palabra-.
// CONCEDER A PUBLIC Y REVOCAR DE PUBLIC NO SON SIMETRICOS, y tratarlos igual hacia callar al
// guardian. Conceder a PUBLIC abre a todo el mundo, anon y authenticated incluidos. Pero REVOCAR de
// PUBLIC no cierra a anon ni a authenticated: solo quita el grant implicito, y los grants DIRECTOS
// que Supabase le dio a esos dos roles siguen vivos -es la misma razon por la que el revoke de este
// proyecto nombra los tres roles-. De modo que se devuelven las dos lecturas: la expandida, que usa
// el grant, y la explicita, que usa el revoke. Lo encontro la auditoria del guardian.
function rolesDeLaClausula(texto) {
  const t = texto
    .toLowerCase()
    .replace(/\bwith\s+grant\s+option\b/g, ' ')
    .replace(/\bgranted\s+by\b[\s\S]*$/g, ' ')
    .replace(/"/g, ' ');
  const aPublic = /\bpublic\b/.test(t);
  const anonExplicito = /\banon\b/.test(t);
  const authExplicito = /\bauthenticated\b/.test(t);
  return {
    anon: aPublic || anonExplicito,
    auth: aPublic || authExplicito,
    anonExplicito,
    authExplicito,
    aPublic,
  };
}

// Los privilegios que pueden aparecer entre «grant»/«revoke» y «on»: nada mas que nombres de
// privilegio, comas y espacios. Sirve para asegurar que las dos palabras pertenecen a la MISMA
// sentencia (ver el porque en sentenciasDePrivilegio).
const RE_SOLO_PRIVILEGIOS = /^[a-z, \t\r\n]*$/;

// Recorre las sentencias de privilegio de un SQL ya limpio. Se escribe a mano, y no con una sola
// expresion regular, porque la firma de una funcion puede traer parentesis dentro -«numeric(10,2)»-
// y un patron que cierre en el primer parentesis cortaria la sentencia por la mitad y la perderia en
// silencio. Aqui los parentesis se cuentan.
export function sentenciasDePrivilegio(sqlLimpio) {
  const encontradas = [];
  // `routine` y `procedure` se reconocen junto a `function` a proposito: son sintaxis validas para
  // conceder la ejecucion de lo mismo, y un lector que solo entienda una de las tres callaria ante
  // las otras dos. Lo que el lector no reconoce no queda seguro: queda invisible.
  // EL HUECO ENTRE «grant» Y «on» NO PUEDE CRUZAR UNA SENTENCIA, y esto lo encontro la auditoria
  // del guardian. La primera version admitia hasta ochenta caracteres cualesquiera, de modo que en
  //   revoke all on schema public from anon; grant execute on function public.f() to anon;
  // el barrido empezaba en «revoke», saltaba por encima del punto y coma y se enganchaba al
  // «on function» del GRANT siguiente: la sentencia se leia como un revoke y la apertura real de
  // public.f a anon quedaba sin contar. Dos defensas, y las dos hacen falta: el hueco no puede
  // contener un punto y coma, y solo puede contener nombres de privilegio, comas y espacios. Un
  // «on schema», un «on table» o un «on sequence» quedan asi fuera por completo.
  const re =
    /\b(grant|revoke)\b([^;]{0,80}?)\bon\s+(all\s+(?:functions|routines|procedures)\s+in\s+schema|function|routine|procedure)\s+/gi;
  let m;
  while ((m = re.exec(sqlLimpio)) !== null) {
    const tipo = m[1].toLowerCase() === 'grant' ? 'conceder' : 'revocar';
    const privilegios = m[2].toLowerCase();
    if (
      !/\bexecute\b|\ball\b/.test(privilegios) ||
      !RE_SOLO_PRIVILEGIOS.test(privilegios)
    ) {
      continue;
    }
    const resto = sqlLimpio.slice(re.lastIndex);
    if (m[3].toLowerCase().startsWith('all')) {
      const mm = /^"?([a-z_][a-z0-9_]*)"?\s+(?:to|from)\s+([^;]+)(?:;|$)/i.exec(resto);
      if (mm) {
        encontradas.push({
          posicion: m.index,
          tipo,
          todas: true,
          esquema: mm[1].toLowerCase(),
          roles: rolesDeLaClausula(mm[2]),
        });
      }
      continue;
    }
    // UNA SOLA SENTENCIA PUEDE NOMBRAR VARIAS FUNCIONES, separadas por comas:
    // `grant execute on function a(), b(int) to authenticated;`. La primera version de este lector
    // leia solo la primera y, al no encontrar el `to` inmediatamente despues, DESCARTABA LA
    // SENTENCIA ENTERA: las dos funciones quedaban sin contar y el guardian callaba ante un grant
    // real. Aqui se recorre la lista completa y la clausula de roles, que es comun, se aplica a
    // todas las referencias.
    // El nombre puede venir entre comillas dobles -«public."f"», «"public".f»- y la FIRMA PUEDE
    // FALTAR: PostgreSQL admite «grant execute on function public.f to anon» cuando el nombre no
    // esta sobrecargado. Las dos formas hacian descartar la sentencia entera, en silencio.
    const referencias = [];
    let pos = 0;
    for (;;) {
      const mNombre =
        /^\s*,?\s*"?([a-z_][a-z0-9_]*)"?(?:\s*\.\s*"?([a-z_][a-z0-9_]*)"?)?/i.exec(
          resto.slice(pos),
        );
      if (!mNombre || mNombre[0].trim() === '') {
        break;
      }
      const nombre = calificar(
        mNombre[2] === undefined ? mNombre[1] : `${mNombre[1]}.${mNombre[2]}`,
      );
      pos += mNombre[0].length;
      // Si trae firma, se salta contando parentesis; si no la trae, se sigue desde el nombre.
      if (/^\s*\(/.test(resto.slice(pos))) {
        const desde = pos + resto.slice(pos).indexOf('(');
        let nivel = 0;
        let fin = -1;
        for (let i = desde; i < resto.length; i++) {
          if (resto[i] === '(') {
            nivel += 1;
          } else if (resto[i] === ')') {
            nivel -= 1;
            if (nivel === 0) {
              fin = i;
              break;
            }
          }
        }
        if (fin < 0) {
          break;
        }
        pos = fin + 1;
      }
      referencias.push(nombre);
      if (!/^\s*,/.test(resto.slice(pos))) {
        break;
      }
    }
    if (referencias.length === 0) {
      continue;
    }
    const mRoles = /^\s*(?:to|from)\s+([^;]+)(?:;|$)/i.exec(resto.slice(pos));
    if (!mRoles) {
      continue;
    }
    const roles = rolesDeLaClausula(mRoles[1]);
    for (const funcion of referencias) {
      encontradas.push({ posicion: m.index, tipo, todas: false, funcion, roles });
    }
  }
  return encontradas;
}

// Estado NETO de las aperturas explicitas de una lista de archivos, en orden de aplicacion. Devuelve
// tambien las concesiones sobre todo el esquema, que no se admiten.
export function aperturasNetas(archivos) {
  const estado = new Map();
  const globales = [];
  for (const { nombre, sql } of archivos) {
    const limpio = sinComentariosNiCuerpos(sql);
    // UNA FUNCION ELIMINADA NO ESTA ABIERTA, y olvidarlo producia un falso positivo que la auditoria
    // del guardian senalo: un grant en una migracion y un `drop function` en otra posterior se
    // denunciaba como apertura de una funcion que ya no existe.
    // EL DROP SE MEZCLA EN EL ORDEN DEL ARCHIVO Y NO SE APLICA AL FINAL, porque el patron obligado
    // de la restriccion 1 del motor es precisamente «drop, create, revoke, grant» dentro de la misma
    // migracion: aplicar los drops al terminar borraria el grant que viene despues y el guardian
    // callaria ante una apertura real.
    const eliminaciones = eventosDelArchivo(limpio)
      .filter((ev) => ev.tipo === 'eliminar')
      .map((ev) => ({ posicion: ev.posicion, eliminar: ev.funcion }));
    const sentencias = [...sentenciasDePrivilegio(limpio), ...eliminaciones].sort(
      (a, b) => a.posicion - b.posicion,
    );
    for (const s of sentencias) {
      if (s.eliminar !== undefined) {
        estado.delete(s.eliminar);
        continue;
      }
      if (s.todas) {
        if (s.esquema !== 'public') {
          continue;
        }
        if (s.tipo === 'revocar') {
          for (const e of estado.values()) {
            // El revoke global de 9999 nombra los tres roles; se aplica lo EXPLICITO, por la
            // asimetria de PUBLIC que explica rolesDeLaClausula.
            if (s.roles.anonExplicito) e.anon = false;
            if (s.roles.authExplicito) e.auth = false;
          }
        } else {
          globales.push({ archivo: nombre, roles: s.roles });
        }
        continue;
      }
      if (!s.funcion.startsWith('public.')) {
        continue;
      }
      const e = estado.get(s.funcion) ?? { anon: false, auth: false, archivo: nombre };
      if (s.tipo === 'conceder') {
        if (s.roles.anon) e.anon = true;
        if (s.roles.auth) e.auth = true;
        e.archivo = nombre;
      } else {
        if (s.roles.anonExplicito) e.anon = false;
        if (s.roles.authExplicito) e.auth = false;
      }
      estado.set(s.funcion, e);
    }
  }
  return { estado, globales };
}

// Compara los dos sitios. `autorizadas` se recibe como parametro -con la lista real por omision-
// para que el autocontrol pueda reproducir el caso que fallo con una lista a la que le faltan las
// tres funciones, que es su control positivo.
export function desajustesDeAperturas({
  cierre,
  migraciones = [],
  autorizadas = FUNCIONES_ABIERTAS_AUTORIZADAS,
}) {
  const faltas = [];
  const porNombre = new Map(
    autorizadas.map((f) => [calificar(f.nombre), { anon: !!f.anon, auth: !!f.auth }]),
  );

  const limpioCierre = sinComentariosNiCuerpos(cierre.sql);
  // EL CIERRE GENERAL TIENE QUE IR ANTES DEL PRIMER GRANT, y no solo existir en alguna parte del
  // archivo. La primera version solo comprobaba que existiera, y el mensaje decia «no empieza
  // revocando»: afirmaba mas de lo que comprobaba, que es la clase de defecto que esta lista de
  // restricciones persigue. Un archivo que concede primero y revoca despues dejaria todo cerrado, y
  // sus grants no describirian el estado final de la base. Lo senalo la auditoria del guardian.
  const sentenciasCierre = sentenciasDePrivilegio(limpioCierre);
  const revokeGeneral = sentenciasCierre.find(
    (s) =>
      s.todas &&
      s.tipo === 'revocar' &&
      s.esquema === 'public' &&
      s.roles.aPublic &&
      s.roles.anonExplicito &&
      s.roles.authExplicito,
  );
  const primerGrant = sentenciasCierre.find((s) => s.tipo === 'conceder');
  const cierraTodo =
    revokeGeneral !== undefined &&
    (primerGrant === undefined || revokeGeneral.posicion < primerGrant.posicion);
  if (!cierraTodo) {
    faltas.push({ clase: 'sin-cierre-general', archivo: cierre.nombre });
  }

  const { estado: delCierre, globales } = aperturasNetas([cierre]);
  for (const g of globales) {
    faltas.push({ clase: 'concesion-global', archivo: g.archivo });
  }

  const rolesDe = (e) => [
    ['anon', e.anon],
    ['authenticated', e.auth],
  ];
  for (const [funcion, abierta] of delCierre) {
    for (const [rol, estaAbierta] of rolesDe(abierta)) {
      const aut = porNombre.get(funcion) ?? { anon: false, auth: false };
      const autorizada = rol === 'anon' ? aut.anon : aut.auth;
      if (estaAbierta && !autorizada) {
        faltas.push({
          clase: 'concedida-no-autorizada',
          funcion,
          rol,
          archivo: cierre.nombre,
        });
      }
    }
  }
  for (const [funcion, aut] of porNombre) {
    const abierta = delCierre.get(funcion) ?? { anon: false, auth: false };
    for (const [rol, autorizada] of rolesDe(aut)) {
      const estaAbierta = rol === 'anon' ? abierta.anon : abierta.auth;
      if (autorizada && !estaAbierta) {
        faltas.push({
          clase: 'autorizada-no-concedida',
          funcion,
          rol,
          archivo: cierre.nombre,
        });
      }
    }
  }

  const { estado: deMigraciones } = aperturasNetas(migraciones);
  for (const [funcion, abierta] of deMigraciones) {
    for (const [rol, estaAbierta] of rolesDe(abierta)) {
      const aut = porNombre.get(funcion) ?? { anon: false, auth: false };
      const autorizada = rol === 'anon' ? aut.anon : aut.auth;
      if (estaAbierta && !autorizada) {
        faltas.push({
          clase: 'migracion-concede-no-autorizado',
          funcion,
          rol,
          archivo: abierta.archivo,
        });
      }
    }
  }

  return faltas.sort((a, b) =>
    `${a.clase}${a.funcion ?? ''}${a.rol ?? ''}`.localeCompare(
      `${b.clase}${b.funcion ?? ''}${b.rol ?? ''}`,
    ),
  );
}

// Lee el cierre general de la capa de funciones. Es el ultimo archivo de supabase/funciones por
// numero, y se busca por nombre para que un renombre no lo deje sin vigilar en silencio.
export function leerCierreGeneral(directorio = DIR_FUNCIONES) {
  const nombre = archivosSql(directorio).find((n) => /^9999_/.test(n));
  if (nombre === undefined) {
    throw new Error(
      'No se encontro el cierre general (supabase/funciones/9999_*.sql). Sin ese archivo no hay ' +
        'nada contra lo que comparar la lista blanca, y este guardian no puede dar fe de nada.',
    );
  }
  return { nombre, sql: readFileSync(join(directorio, nombre), 'utf8') };
}

export function describirDesajustes(faltas) {
  return faltas
    .map((f) => {
      if (f.clase === 'sin-cierre-general') {
        return (
          `  - ${f.archivo} no empieza revocando la ejecucion de TODAS las funciones del esquema ` +
          'public a public, anon y authenticated, de modo que sus grants no describen el estado final'
        );
      }
      if (f.clase === 'concesion-global') {
        return (
          `  - ${f.archivo} concede la ejecucion de TODAS las funciones del esquema public a un rol ` +
          'de la API: eso abre de golpe lo que la lista blanca autoriza una por una'
        );
      }
      if (f.clase === 'concedida-no-autorizada') {
        return (
          `  - ${f.funcion} se concede a ${f.rol} en ${f.archivo} y la lista blanca ` +
          'FUNCIONES_ABIERTAS_AUTORIZADAS no la autoriza para ese rol'
        );
      }
      if (f.clase === 'autorizada-no-concedida') {
        return (
          `  - ${f.funcion} esta autorizada a ${f.rol} en la lista blanca y ${f.archivo} no se la ` +
          'concede: quedaria cerrada tras bd:aplicar-seguridad y la pantalla que la invoque fallaria con 42501'
        );
      }
      return (
        `  - ${f.funcion} se concede a ${f.rol} en ${f.archivo} y la lista blanca no la autoriza ` +
        'para ese rol: durante la fase de migraciones no hay cierre general que la proteja'
      );
    })
    .join('\n');
}

// -----------------------------------------------------------------------------------------
// AUTOCONTROL. El guardian se comprueba a si mismo antes de juzgar al repositorio.
// -----------------------------------------------------------------------------------------
// POR QUE. Un detector que no detecta nada pasa en verde igual que un repositorio limpio, y las dos
// cosas se leen igual en la consola. Es la misma leccion del asunto P40 -una prueba que solo es
// exigente cuando el ambiente tiene cierta forma no es una prueba- y el mismo remedio que se le puso
// al guardian de huellas del asunto P32: control positivo.
//
// El caso 5 es el importante y no es sintetico: toma el TEXTO REAL de la migracion 0038, la que
// causo el defecto, y exige que el guardian la delate cuando la 0039 no esta. Si alguien "arreglara"
// este archivo hasta volverlo inofensivo, ese caso lo dira.
export function autocontrol(directorio = DIR_MIGRACIONES) {
  const fallos = [];
  const comprobar = (etiqueta, condicion, detalle) => {
    if (!condicion) fallos.push(`${etiqueta}: ${detalle}`);
  };

  // 1. Funcion creada y no revocada: se detecta.
  const caso1 = funcionesDeMigracionSinCerrar([
    {
      nombre: '9001_prueba.sql',
      sql: 'create function public.algo(p int) returns int as $$ select 1 $$ language sql;',
    },
  ]);
  comprobar(
    'caso 1',
    caso1.length === 1 && caso1[0].funcion === 'public.algo',
    `se esperaba una violacion de public.algo y se obtuvo ${JSON.stringify(caso1)}`,
  );

  // 2. Funcion creada y revocada en el MISMO archivo: limpia.
  const caso2 = funcionesDeMigracionSinCerrar([
    {
      nombre: '9002_prueba.sql',
      sql:
        'create function public.algo(p int) returns int as $$ select 1 $$ language sql;\n' +
        'revoke all on function public.algo(int) from public, anon, authenticated;',
    },
  ]);
  comprobar(
    'caso 2',
    caso2.length === 0,
    `se esperaba limpio y se obtuvo ${JSON.stringify(caso2)}`,
  );

  // 3. Revocada en una migracion POSTERIOR: limpia. Es el arreglo que la 0039 hace sobre la 0038.
  const caso3 = funcionesDeMigracionSinCerrar([
    {
      nombre: '9003_a.sql',
      sql: 'create function public.algo(p int) returns int as $$ select 1 $$ language sql;',
    },
    {
      nombre: '9003_b.sql',
      sql: 'revoke all on function public.algo(int) from public, anon, authenticated;',
    },
  ]);
  comprobar(
    'caso 3',
    caso3.length === 0,
    `se esperaba limpio y se obtuvo ${JSON.stringify(caso3)}`,
  );

  // 4. Un revoke INCOMPLETO no cuenta: revocar solo de PUBLIC deja vivos los grants directos de
  //    Supabase a anon y a authenticated.
  const caso4 = funcionesDeMigracionSinCerrar([
    {
      nombre: '9004_prueba.sql',
      sql:
        'create function public.algo(p int) returns int as $$ select 1 $$ language sql;\n' +
        'revoke all on function public.algo(int) from public;',
    },
  ]);
  comprobar(
    'caso 4',
    caso4.length === 1,
    `se esperaba que un revoke solo de PUBLIC no contara y se obtuvo ${JSON.stringify(caso4)}`,
  );

  // 5. CONTROL POSITIVO CONTRA EL ARCHIVO REAL. La 0038 sola, sin la 0039, tiene que delatarse.
  const migraciones = leerMigraciones(directorio);
  const la0038 = migraciones.find((m) => m.nombre.startsWith('0038_'));
  if (!la0038) {
    fallos.push('caso 5: no se encontro la migracion 0038 para el control positivo');
  } else {
    const caso5 = funcionesDeMigracionSinCerrar([la0038]);
    comprobar(
      'caso 5',
      caso5.some((v) => v.funcion === 'public.nombre_de_usuario'),
      'la migracion 0038 sin la 0039 deberia delatar public.nombre_de_usuario y no lo hizo; ' +
        `se obtuvo ${JSON.stringify(caso5)}`,
    );
  }

  // 6. Un comentario que NOMBRA un revoke no cuenta como revoke, ni el cuerpo de una funcion.
  const caso6 = funcionesDeMigracionSinCerrar([
    {
      nombre: '9006_prueba.sql',
      sql:
        '-- revoke all on function public.algo(int) from public, anon, authenticated;\n' +
        '/* revoke all on function public.algo(int) from public, anon, authenticated; */\n' +
        'create function public.algo(p int) returns int as $$\n' +
        '  -- revoke all on function public.algo(int) from public, anon, authenticated;\n' +
        '  select 1\n' +
        '$$ language sql;',
    },
  ]);
  comprobar(
    'caso 6',
    caso6.length === 1,
    `un revoke escrito en un comentario o en el cuerpo no debe contar; se obtuvo ${JSON.stringify(caso6)}`,
  );

  // 7. La excepcion de la lista blanca: una funcion autorizada abierta a anon Y a authenticated no
  //    necesita revocarse, porque el estado por omision coincide con el autorizado.
  const abiertaATodos = autorizadasAbiertasATodos()[0];
  if (abiertaATodos) {
    const corta = abiertaATodos.replace(/^public\./, '');
    const caso7 = funcionesDeMigracionSinCerrar([
      {
        nombre: '9007_prueba.sql',
        sql: `create function public.${corta}() returns int as $$ select 1 $$ language sql;`,
      },
    ]);
    comprobar(
      'caso 7',
      caso7.length === 0,
      `${abiertaATodos} esta autorizada abierta a anon y a authenticated y no deberia exigir revoke; ` +
        `se obtuvo ${JSON.stringify(caso7)}`,
    );
  }

  // 8. SEGUNDO CONTROL POSITIVO, y el que vigila la correccion del silencio que encontro la
  //    auditoria de guardianes de este lote: una funcion cerrada en su momento y despues ELIMINADA
  //    Y RECREADA en una migracion posterior -la salida obligada de la restriccion 1 del motor-
  //    nace abierta otra vez y tiene que delatarse. La version anterior de este guardian daba este
  //    caso por limpio, porque guardaba "primer archivo que revoca" sin comparar el orden.
  const caso8 = funcionesDeMigracionSinCerrar([
    {
      nombre: '9008_a.sql',
      sql:
        'create function public.algo(p int) returns int as $$ select 1 $$ language sql;\n' +
        'revoke all on function public.algo(int) from public, anon, authenticated;',
    },
    {
      nombre: '9008_b.sql',
      sql:
        'drop function public.algo(int);\n' +
        'create function public.algo(p int) returns bigint as $$ select 1::bigint $$ language sql;',
    },
  ]);
  comprobar(
    'caso 8',
    caso8.length === 1 &&
      caso8[0].funcion === 'public.algo' &&
      caso8[0].archivo === '9008_b.sql',
    'una funcion eliminada y recreada en una migracion posterior nace abierta y debe delatarse, ' +
      `nombrando la migracion que la recrea; se obtuvo ${JSON.stringify(caso8)}`,
  );

  // 9. El otro lado de lo mismo, y hace falta para que el caso 8 no se pueda "arreglar" delatando
  //    toda recreacion: un "create or replace" sin drop CONSERVA los privilegios, de modo que
  //    recrear asi una funcion ya cerrada no la reabre y no hay nada que reportar. Sin este caso,
  //    un guardian que contara cualquier create volveria a pedir revoke en cada reemplazo.
  const caso9 = funcionesDeMigracionSinCerrar([
    {
      nombre: '9009_a.sql',
      sql:
        'create function public.algo(p int) returns int as $$ select 1 $$ language sql;\n' +
        'revoke all on function public.algo(int) from public, anon, authenticated;',
    },
    {
      nombre: '9009_b.sql',
      sql: 'create or replace function public.algo(p int) returns int as $$ select 2 $$ language sql;',
    },
  ]);
  comprobar(
    'caso 9',
    caso9.length === 0,
    `un create or replace conserva los privilegios y no debe exigir un revoke nuevo; se obtuvo ${JSON.stringify(caso9)}`,
  );

  // 10. Una funcion eliminada y NO recreada no existe: no hay puerta que cerrar y no se reporta.
  const caso10 = funcionesDeMigracionSinCerrar([
    {
      nombre: '9010_a.sql',
      sql: 'create function public.algo(p int) returns int as $$ select 1 $$ language sql;\n',
    },
    { nombre: '9010_b.sql', sql: 'drop function if exists public.algo(int);' },
  ]);
  comprobar(
    'caso 10',
    caso10.length === 0,
    `una funcion eliminada y no recreada no deja puerta abierta; se obtuvo ${JSON.stringify(caso10)}`,
  );

  // 11. El drop, el create y el revoke en el MISMO archivo y en ese orden dejan la funcion cerrada.
  //     Es la forma correcta de aplicar la restriccion 1 del motor, y el caso que demuestra que el
  //     guardian lee los sucesos en orden de aparicion y no por tipo.
  const caso11 = funcionesDeMigracionSinCerrar([
    {
      nombre: '9011_a.sql',
      sql:
        'create function public.algo(p int) returns int as $$ select 1 $$ language sql;\n' +
        'revoke all on function public.algo(int) from public, anon, authenticated;',
    },
    {
      nombre: '9011_b.sql',
      sql:
        'drop function public.algo(int);\n' +
        'create function public.algo(p int) returns bigint as $$ select 1::bigint $$ language sql;\n' +
        'revoke all on function public.algo(int) from public, anon, authenticated;',
    },
  ]);
  comprobar(
    'caso 11',
    caso11.length === 0,
    `drop, create y revoke en el mismo archivo dejan la funcion cerrada; se obtuvo ${JSON.stringify(caso11)}`,
  );

  // 12. Un PROCEDIMIENTO se reporta, porque este guardian no reconoce la sintaxis de su revoke y no
  //     puede dar fe de que quede cerrado. Es un no-se callado convertido en un no-se dicho.
  const caso12 = funcionesDeMigracionSinCerrar([
    {
      nombre: '9012_prueba.sql',
      sql: 'create procedure public.hacer_algo(p int) language sql as $$ select 1 $$;',
    },
  ]);
  comprobar(
    'caso 12',
    caso12.length === 1 && caso12[0].procedimiento === true,
    `un procedimiento de public debe reportarse como no verificable; se obtuvo ${JSON.stringify(caso12)}`,
  );

  // -------------------------------------------------------------------------------------
  // Casos de la SEGUNDA regla: las concesiones contra la lista blanca.
  // -------------------------------------------------------------------------------------
  // El cierre general minimo que los casos sinteticos reutilizan: revoca todo y no concede nada.
  const CIERRE_VACIO =
    'revoke all on all functions in schema public from public, anon, authenticated;';

  // 13. CONTROL POSITIVO, TOMADO DEL CASO REAL DEL 2026-11-21. Son las tres sentencias tal como
  //     estan escritas en supabase/funciones/9999, con una lista blanca a la que le faltan las tres,
  //     que es exactamente el estado del repositorio cuando la corrida de actualizacion se detuvo.
  //     Si alguien volviera inofensivo este detector, este caso lo dira.
  const caso13 = desajustesDeAperturas({
    cierre: {
      nombre: '9999_cerrar_ejecucion_funciones.sql',
      sql:
        CIERRE_VACIO +
        '\ngrant execute on function public.firmantes_acta_recepcion(text) to authenticated;' +
        '\ngrant execute on function public.firmantes_acta_entrega(text) to authenticated;' +
        '\ngrant execute on function public.firmantes_orden_pedido(text) to authenticated;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 13',
    caso13.length === 3 &&
      caso13.every(
        (f) => f.clase === 'concedida-no-autorizada' && f.rol === 'authenticated',
      ) &&
      [
        'public.firmantes_acta_entrega',
        'public.firmantes_acta_recepcion',
        'public.firmantes_orden_pedido',
      ].every((n) => caso13.some((f) => f.funcion === n)),
    `las tres funciones concedidas y ausentes de la lista blanca deben delatarse; se obtuvo ${JSON.stringify(caso13)}`,
  );

  // 14. La correccion de ese mismo caso -las tres declaradas con su alcance exacto- pasa.
  const caso14 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO +
        '\ngrant execute on function public.firmantes_acta_recepcion(text) to authenticated;',
    },
    autorizadas: [{ nombre: 'firmantes_acta_recepcion', anon: false, auth: true }],
  });
  comprobar(
    'caso 14',
    caso14.length === 0,
    `la correccion debe pasar; se obtuvo ${JSON.stringify(caso14)}`,
  );

  // 15. EL SENTIDO CONTRARIO: autorizada en la lista y sin grant en el cierre. El verificador de
  //     catalogo no ve esta direccion, y es la que deja una pantalla en blanco con 42501.
  const caso15 = desajustesDeAperturas({
    cierre: { nombre: '9999.sql', sql: CIERRE_VACIO },
    autorizadas: [{ nombre: 'algo', anon: false, auth: true }],
  });
  comprobar(
    'caso 15',
    caso15.length === 1 &&
      caso15[0].clase === 'autorizada-no-concedida' &&
      caso15[0].funcion === 'public.algo',
    `una autorizada sin grant debe delatarse; se obtuvo ${JSON.stringify(caso15)}`,
  );

  // 16. El alcance se compara ROL POR ROL: conceder a anon una funcion autorizada solo a
  //     authenticated es una violacion, aunque el nombre si figure en la lista.
  const caso16 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO +
        '\ngrant execute on function public.algo() to anon, authenticated;',
    },
    autorizadas: [{ nombre: 'algo', anon: false, auth: true }],
  });
  comprobar(
    'caso 16',
    caso16.length === 1 &&
      caso16[0].rol === 'anon' &&
      caso16[0].clase === 'concedida-no-autorizada',
    `un grant a anon no autorizado debe delatarse solo por ese rol; se obtuvo ${JSON.stringify(caso16)}`,
  );

  // 17. Un grant a PUBLIC alcanza a los dos roles, y se juzga como tal.
  const caso17 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql: CIERRE_VACIO + '\ngrant execute on function public.algo() to public;',
    },
    autorizadas: [{ nombre: 'algo', anon: false, auth: true }],
  });
  comprobar(
    'caso 17',
    caso17.length === 1 && caso17[0].rol === 'anon',
    `un grant a PUBLIC expone tambien a anon; se obtuvo ${JSON.stringify(caso17)}`,
  );

  // 18. Una MIGRACION que concede a un rol no autorizado se delata, aunque el cierre general este
  //     impecable: durante la fase de migraciones no hay cierre que la proteja.
  const caso18 = desajustesDeAperturas({
    cierre: { nombre: '9999.sql', sql: CIERRE_VACIO },
    migraciones: [
      {
        nombre: '9018_prueba.sql',
        sql:
          'revoke all on function public.algo() from public, anon, authenticated;\n' +
          'grant execute on function public.algo() to anon;',
      },
    ],
    autorizadas: [],
  });
  comprobar(
    'caso 18',
    caso18.length === 1 &&
      caso18[0].clase === 'migracion-concede-no-autorizado' &&
      caso18[0].archivo === '9018_prueba.sql',
    `una migracion que concede de mas debe delatarse; se obtuvo ${JSON.stringify(caso18)}`,
  );

  // 19. El estado es NETO y el orden cuenta: un grant seguido de un revoke deja cerrado.
  const caso19 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO +
        '\ngrant execute on function public.algo() to authenticated;' +
        '\nrevoke all on function public.algo() from public, anon, authenticated;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 19',
    caso19.length === 0,
    `grant y revoke posterior dejan cerrado; se obtuvo ${JSON.stringify(caso19)}`,
  );

  // 20. CONTROL POSITIVO: un cierre general que NO empieza revocando todo se delata, porque entonces
  //     sus grants no describen el estado final de la base.
  const caso20 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql: 'grant execute on function public.algo() to authenticated;',
    },
    autorizadas: [{ nombre: 'algo', anon: false, auth: true }],
  });
  comprobar(
    'caso 20',
    caso20.some((f) => f.clase === 'sin-cierre-general'),
    `un cierre sin revoke general debe delatarse; se obtuvo ${JSON.stringify(caso20)}`,
  );

  // 21. CONTROL POSITIVO: un grant sobre TODAS las funciones del esquema se delata siempre.
  const caso21 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO +
        '\ngrant execute on all functions in schema public to authenticated;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 21',
    caso21.some((f) => f.clase === 'concesion-global'),
    `un grant sobre todo el esquema debe delatarse; se obtuvo ${JSON.stringify(caso21)}`,
  );

  // 22. Una firma con parentesis dentro -«numeric(10,2)»- no rompe la lectura. Es el defecto que una
  //     expresion regular ingenua tendria, y falla en silencio: la sentencia se perderia entera.
  const caso22 = sentenciasDePrivilegio(
    'grant execute on function public.algo(numeric(10,2), text) to authenticated;',
  );
  comprobar(
    'caso 22',
    caso22.length === 1 &&
      caso22[0].funcion === 'public.algo' &&
      caso22[0].roles.auth === true &&
      caso22[0].roles.anon === false,
    `una firma con parentesis anidados debe leerse completa; se obtuvo ${JSON.stringify(caso22)}`,
  );

  // 23. Un grant NOMBRADO DENTRO DE UN COMENTARIO no cuenta. Los archivos de este proyecto escriben
  //     sus propias sentencias en los comentarios que las explican, de modo que esto no es teorico.
  const caso23 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO +
        '\n-- grant execute on function public.algo() to anon;\n' +
        '/* grant execute on function public.otra() to authenticated; */',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 23',
    caso23.length === 0,
    `un grant dentro de un comentario no debe contar; se obtuvo ${JSON.stringify(caso23)}`,
  );

  // 24. CONTROL POSITIVO: «with grant option» no esconde el rol. Partiendo la clausula por comas y
  //     comparando la pieza entera, «authenticated with grant option» no coincidia con nada y el
  //     grant quedaba sin contar: el guardian callaba ante una apertura real.
  const caso24 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO +
        '\ngrant execute on function public.algo() to authenticated with grant option;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 24',
    caso24.length === 1 && caso24[0].rol === 'authenticated',
    `«with grant option» no debe esconder el rol; se obtuvo ${JSON.stringify(caso24)}`,
  );

  // 25. CONTROL POSITIVO: una sola sentencia que nombra DOS funciones cuenta las dos. Leyendo solo
  //     la primera, el `to` no aparecia donde se esperaba y la sentencia entera se descartaba.
  const caso25 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO +
        '\ngrant execute on function public.una(), public.otra(int) to authenticated;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 25',
    caso25.length === 2 &&
      ['public.una', 'public.otra'].every((n) => caso25.some((f) => f.funcion === n)),
    `una sentencia con dos funciones debe contar las dos; se obtuvo ${JSON.stringify(caso25)}`,
  );

  // 26. El rol entre comillas dobles y la sentencia partida en varias lineas y en mayusculas se leen
  //     igual. Es la forma en que un volcado de pg_dump escribe los privilegios.
  const caso26 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO + '\nGRANT EXECUTE ON FUNCTION public.algo()\n  TO "authenticated";',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 26',
    caso26.length === 1 && caso26[0].rol === 'authenticated',
    `un rol entre comillas y en mayusculas debe leerse; se obtuvo ${JSON.stringify(caso26)}`,
  );

  // 27. CONTROL POSITIVO: «on routine» concede lo mismo que «on function» y tambien se cuenta.
  const caso27 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql: CIERRE_VACIO + '\ngrant execute on routine public.algo(text) to anon;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 27',
    caso27.length === 1 && caso27[0].rol === 'anon',
    `«on routine» debe contar como apertura; se obtuvo ${JSON.stringify(caso27)}`,
  );

  // -------------------------------------------------------------------------------------
  // Casos 28 a 38: los huecos que una AUDITORIA de este guardian encontro sondeandolo, el mismo dia
  // en que se escribio. Cada uno es un control positivo de una forma de callar, que es su peor modo
  // de fallar. Se conservan aunque el lector ya los cubra: son los que impiden que una «limpieza»
  // posterior reabra el hueco sin que nadie lo note.
  // -------------------------------------------------------------------------------------

  // 28. EL MAS GRAVE DE LOS QUE ENCONTRO LA AUDITORIA, y no exige sintaxis exotica: un `revoke` sobre
  //     OTRO objeto justo antes se comia el grant siguiente, porque el hueco entre «revoke» y «on»
  //     admitia cualquier cosa y cruzaba el punto y coma.
  const caso28 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO +
        '\nrevoke all on schema public from anon;' +
        '\ngrant execute on function public.algo() to anon;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 28',
    caso28.length === 1 &&
      caso28[0].rol === 'anon' &&
      caso28[0].funcion === 'public.algo',
    `un revoke sobre otro objeto no debe comerse el grant siguiente; se obtuvo ${JSON.stringify(caso28)}`,
  );

  // 29. Un grant SIN FIRMA es valido cuando el nombre no esta sobrecargado, y se descartaba entero.
  const caso29 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql: CIERRE_VACIO + '\ngrant execute on function public.algo to anon;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 29',
    caso29.length === 1 && caso29[0].funcion === 'public.algo',
    `un grant sin firma debe leerse; se obtuvo ${JSON.stringify(caso29)}`,
  );

  // 30. Nombres entre comillas dobles, en las dos posiciones.
  const caso30 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO +
        '\ngrant execute on function public."algo"(int) to anon;' +
        '\ngrant execute on function "public".otra() to anon;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 30',
    caso30.length === 2 &&
      ['public.algo', 'public.otra'].every((n) => caso30.some((f) => f.funcion === n)),
    `los nombres entre comillas deben leerse; se obtuvo ${JSON.stringify(caso30)}`,
  );

  // 31. Un revoke general escrito DENTRO DE UN COMENTARIO no es un cierre general. Sin este caso, la
  //     limpieza de comentarios del cierre se podia quitar sin que ningun caso lo delatara.
  const caso31 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        '-- revoke all on all functions in schema public from public, anon, authenticated;\n' +
        'grant execute on function public.algo() to authenticated;',
    },
    autorizadas: [{ nombre: 'algo', anon: false, auth: true }],
  });
  comprobar(
    'caso 31',
    caso31.some((f) => f.clase === 'sin-cierre-general'),
    `un cierre general comentado no cuenta; se obtuvo ${JSON.stringify(caso31)}`,
  );

  // 32. Un revoke general que NO nombra a PUBLIC no es un cierre general: deja vivo el grant
  //     implicito del que anon y authenticated heredan.
  const caso32 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql: 'revoke all on all functions in schema public from anon, authenticated;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 32',
    caso32.some((f) => f.clase === 'sin-cierre-general'),
    `un revoke general sin PUBLIC no es cierre general; se obtuvo ${JSON.stringify(caso32)}`,
  );

  // 33. El revoke general BORRA lo concedido antes de el. Es lo que hace que el orden importe.
  const caso33 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        'grant execute on function public.algo() to authenticated;\n' +
        CIERRE_VACIO +
        '\ngrant execute on function public.otra() to authenticated;',
    },
    autorizadas: [{ nombre: 'otra', anon: false, auth: true }],
  });
  comprobar(
    'caso 33',
    caso33.length === 1 && caso33[0].clase === 'sin-cierre-general',
    `el revoke general debe borrar lo concedido antes, y llegar tarde debe delatarse; se obtuvo ${JSON.stringify(caso33)}`,
  );

  // 34. Otro esquema no es asunto de esta regla: ni sus grants cuentan como apertura de la API, ni un
  //     revoke general sobre el sirve de cierre del esquema public.
  const caso34 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        'revoke all on all functions in schema interno from public, anon, authenticated;\n' +
        'grant execute on function interno.algo() to authenticated;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 34',
    caso34.length === 1 && caso34[0].clase === 'sin-cierre-general',
    `otro esquema no abre la API ni cierra public; se obtuvo ${JSON.stringify(caso34)}`,
  );

  // 35. REVOCAR DE PUBLIC NO CIERRA A anon. Son asimetricos: el revoke de PUBLIC quita el grant
  //     implicito y deja vivo el grant DIRECTO de Supabase a anon. Darlos por simetricos hacia dar
  //     por cerrada una funcion que sigue abierta.
  const caso35 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql:
        CIERRE_VACIO +
        '\ngrant execute on function public.algo() to anon;' +
        '\nrevoke all on function public.algo() from public;',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 35',
    caso35.length === 1 && caso35[0].rol === 'anon',
    `revocar de PUBLIC no cierra a anon; se obtuvo ${JSON.stringify(caso35)}`,
  );

  // 36. Un grant que es la ultima sentencia del archivo y le falta el punto y coma se lee igual.
  const caso36 = desajustesDeAperturas({
    cierre: {
      nombre: '9999.sql',
      sql: CIERRE_VACIO + '\ngrant execute on function public.algo() to anon',
    },
    autorizadas: [],
  });
  comprobar(
    'caso 36',
    caso36.length === 1 && caso36[0].rol === 'anon',
    `un grant sin punto y coma final debe leerse; se obtuvo ${JSON.stringify(caso36)}`,
  );

  // 37. El patron obligado de la restriccion 1 del motor -drop, create, revoke, grant en la misma
  //     migracion- deja la funcion ABIERTA a lo que el grant diga, y el drop no puede borrarlo. Si
  //     las eliminaciones se aplicaran al final del archivo, este grant se perderia y el guardian
  //     callaria.
  const caso37 = desajustesDeAperturas({
    cierre: { nombre: '9999.sql', sql: CIERRE_VACIO },
    migraciones: [
      {
        nombre: '9037_prueba.sql',
        sql:
          'drop function public.algo(int);\n' +
          'create function public.algo(p int) returns bigint as $$ select 1::bigint $$ language sql;\n' +
          'revoke all on function public.algo(int) from public, anon, authenticated;\n' +
          'grant execute on function public.algo(int) to authenticated;',
      },
    ],
    autorizadas: [],
  });
  comprobar(
    'caso 37',
    caso37.length === 1 && caso37[0].clase === 'migracion-concede-no-autorizado',
    `drop, create, revoke y grant debe verse como apertura; se obtuvo ${JSON.stringify(caso37)}`,
  );

  // 38. Y una funcion ELIMINADA despues de concederse no esta abierta: no hay nada que denunciar.
  const caso38 = desajustesDeAperturas({
    cierre: { nombre: '9999.sql', sql: CIERRE_VACIO },
    migraciones: [
      {
        nombre: '9038_a.sql',
        sql:
          'revoke all on function public.algo() from public, anon, authenticated;\n' +
          'grant execute on function public.algo() to authenticated;',
      },
      { nombre: '9038_b.sql', sql: 'drop function public.algo();' },
    ],
    autorizadas: [],
  });
  comprobar(
    'caso 38',
    caso38.length === 0,
    `una funcion eliminada no esta abierta; se obtuvo ${JSON.stringify(caso38)}`,
  );

  // EL REPOSITORIO REAL NO SE JUZGA AQUI, Y ES DELIBERADO. El autocontrol comprueba el DETECTOR; si
  // mezclara el veredicto sobre el repositorio, una divergencia de la lista blanca se anunciaria como
  // «el autocontrol fallo, no es un problema del repositorio», que es justo lo contrario de la
  // verdad y mandaria a buscar la causa al archivo equivocado. El repositorio lo juzga el guardian
  // ejecutable, con su propio mensaje.
  return fallos;
}
