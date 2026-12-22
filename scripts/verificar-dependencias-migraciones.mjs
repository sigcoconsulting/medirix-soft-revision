// Guardian estatico: una migracion que elimina, renombra o cambia el tipo de una columna debe
// eliminar antes, ella misma, las politicas de la capa reaplicable que dependen de esa columna.
// LEE LOS ARCHIVOS y no necesita conexion a la base.
//   npm run verificar:dependencias-migraciones
//
// NOTA DE IMPLEMENTACION. 2026-11-19. Paso 15 (M10). Lo pidio el PROPIETARIO despues de que este
// defecto detuviera la corrida de actualizacion.
//
// =========================================================================================
// POR QUE EXISTE, Y POR QUE NINGUNA DE LAS DOS CORRIDAS BASTA PARA VERLO A TIEMPO
// =========================================================================================
// Las politicas de seguridad a nivel de fila viven en supabase/politicas/, que se aplica DESPUES de
// todas las migraciones. De ahi que los dos caminos de la cadena lleguen a una migracion en estados
// distintos, y que el mismo archivo se comporte distinto en cada uno:
//
//   * RECONSTRUCCION desde base vacia: las politicas todavia NO EXISTEN cuando la migracion corre.
//     Nada depende de la columna y el `drop column` pasa en silencio.
//   * ACTUALIZACION sobre una base en operacion: las politicas YA EXISTEN, creadas por el ultimo
//     bd:aplicar-seguridad. PostgreSQL registra una dependencia real y se niega con 2BP01.
//
// El 2026-11-19 la migracion 0041 eliminaba `toma_inventario.consecutivo` y tres politicas de
// `toma_inventario_linea` la leian dentro de su subconsulta. La corrida de actualizacion se detuvo,
// y detras cayeron en cascada bd:aplicar-seguridad -por una vista que nunca llego a crearse- y
// bd:probar-sql -por falta de sello-, cada uno con un mensaje cuya causa no era la verdadera. Es la
// restriccion 11 del motor en CLAUDE.md.
//
// Este guardian dice lo mismo ANTES de tocar la base, de modo que la migracion no llegue a
// aplicarse a medias en ningun camino. Corre dentro de `npm run verificar` y al inicio de
// `bd:migrar`, igual que el guardian de funciones en migraciones.
//
// =========================================================================================
// LO QUE ESTE GUARDIAN NO PUEDE, DICHO DE FRENTE
// =========================================================================================
// Su alcance son las POLITICAS, que es donde esta el riesgo real, y dentro de ellas lo que puede
// leer de un archivo de texto. En concreto:
//
//   * NO mira vistas ni disparadores. No hace falta por como esta organizado el proyecto: toda
//     vista y todo disparador nacen en una MIGRACION, nunca en la capa reaplicable, de modo que una
//     migracion posterior que rompa una vista anterior falla igual en los dos caminos y la
//     reconstruccion la delata. La asimetria que este guardian persigue es la de la capa
//     reaplicable.
//   * NO mira los cuerpos de las funciones de supabase/funciones/. Y no es un olvido: el cuerpo de
//     una funcion en PL/pgSQL -o en SQL declarado como cadena, que es como las declara todo este
//     proyecto- es OPACO para el motor, que no registra dependencia alguna sobre las columnas que
//     menciona. Una funcion que nombre una columna eliminada NO bloquea el drop; queda rota hasta
//     que la capa de funciones se reaplique, unos segundos despues en la misma cadena. Vigilarlo
//     aqui produciria avisos sobre algo que no detiene nada. (Si algun dia se escribiera una funcion
//     en lenguaje SQL con cuerpo `begin atomic`, que SI genera dependencias, habria que ampliarlo.)
//   * Empareja por NOMBRE DE TABLA Y NOMBRE DE COLUMNA sobre el texto de cada politica, no
//     resolviendo alias de SQL. Puede senalar una politica que mencione las dos palabras sin
//     depender de verdad de la columna. Ese falso positivo se corrige escribiendo el `drop policy`,
//     que es idempotente y no cuesta nada; el falso NEGATIVO seria el caro, y por eso el
//     emparejamiento es deliberadamente generoso.
//
// =========================================================================================
// CONTRA QUE VERSION DE LAS POLITICAS SE COMPARA, QUE ES LA PARTE QUE CASI SE ESCAPA
// =========================================================================================
// La dependencia que de verdad rompe la cadena no es con la politica que esta en el repositorio: es
// con la que esta EN LA BASE, es decir la que aplico el ultimo bd:aplicar-seguridad. Y las dos no
// tienen por que coincidir, porque un mismo paso puede cambiar la migracion y la politica a la vez.
//
// Es lo que paso el 2026-11-19, y el guardian se escribio primero sin verlo: el Paso 15 reescribio
// `politicas/0003` -las tres politicas de escritura de la toma se retiran y la de lectura pasa a
// leer `t.id`- en el mismo lote en que escribio la migracion 0041. Comparando solo contra el arbol
// de trabajo, la dependencia ya no aparece en ninguna parte y el guardian habria pasado en verde
// sobre el defecto que vino a impedir. Lo delato su propio autocontrol.
//
// Por eso se comparan DOS conjuntos y se usa la union: las politicas del arbol de trabajo -que son
// las que regiran manana- y las del ULTIMO COMMIT, que son las que estan aplicadas en cualquier base
// en operacion. Si `git` no esta disponible, se usa solo el arbol de trabajo y se dice en la salida,
// para no afirmar una cobertura que no se tuvo.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { archivosSql, DIR_MIGRACIONES, DIR_POLITICAS, RAIZ } from './_bd-util.mjs';

// Deja el SQL sin comentarios, para no leer como sentencia lo que es una explicacion. Es
// imprescindible aqui: las migraciones de este proyecto EXPLICAN en su encabezado que columnas
// eliminan y por que, de modo que un detector que leyera los comentarios acusaria precisamente a las
// migraciones mejor documentadas. Se conservan los saltos de linea, porque las posiciones importan.
export function sinComentarios(sql) {
  return String(sql ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/--[^\n]*/g, (m) => ' '.repeat(m.length));
}

// Operaciones que crean una dependencia que hay que soltar antes. `set not null`, `set default` y
// `add column` NO estan: no eliminan ni cambian el tipo de nada y no rompen ninguna politica.
const OPERACIONES = [
  {
    clase: 'eliminar',
    // alter table X drop column [if exists] col
    patron: /\bdrop\s+column\s+(?:if\s+exists\s+)?([a-z_][a-z0-9_]*)/gi,
  },
  {
    clase: 'renombrar',
    // alter table X rename column col to otra
    patron: /\brename\s+column\s+([a-z_][a-z0-9_]*)\s+to\b/gi,
  },
  {
    clase: 'cambiar de tipo',
    // alter table X alter column col [set data] type ...
    patron: /\balter\s+column\s+([a-z_][a-z0-9_]*)\s+(?:set\s+data\s+)?type\b/gi,
  },
];

// Tabla a la que pertenece la operacion que empieza en `posicion`: la del ultimo `alter table` que
// la precede. Las migraciones de este proyecto escriben una sentencia por bloque, de modo que el
// `alter table` mas cercano hacia atras es siempre el suyo.
function tablaDeLaOperacion(texto, posicion) {
  const previo = texto.slice(0, posicion);
  const encontrados = [
    ...previo.matchAll(
      /\balter\s+table\s+(?:if\s+exists\s+)?(?:[a-z_][a-z0-9_]*\.)?([a-z_][a-z0-9_]*)/gi,
    ),
  ];
  const ultimo = encontrados[encontrados.length - 1];
  return ultimo ? ultimo[1].toLowerCase() : null;
}

// Operaciones de riesgo de una migracion, con su tabla, su columna y su posicion en el archivo.
export function operacionesDeRiesgo(sql) {
  const texto = sinComentarios(sql);
  const halladas = [];
  for (const op of OPERACIONES) {
    op.patron.lastIndex = 0;
    let m;
    while ((m = op.patron.exec(texto)) !== null) {
      halladas.push({
        clase: op.clase,
        columna: m[1].toLowerCase(),
        tabla: tablaDeLaOperacion(texto, m.index),
        posicion: m.index,
      });
    }
  }
  return halladas.sort((a, b) => a.posicion - b.posicion);
}

// Politicas declaradas en la capa reaplicable: nombre, tabla y texto completo de su definicion. Una
// definicion de politica no contiene punto y coma en su interior, de modo que termina en el primero.
export function politicasDeclaradas(porArchivo) {
  const politicas = [];
  for (const [archivo, sql] of porArchivo) {
    const texto = sinComentarios(sql);
    const patron =
      /\bcreate\s+policy\s+([a-z_][a-z0-9_]*)\s+on\s+(?:[a-z_][a-z0-9_]*\.)?([a-z_][a-z0-9_]*)([^;]*);/gi;
    let m;
    while ((m = patron.exec(texto)) !== null) {
      politicas.push({
        archivo,
        nombre: m[1].toLowerCase(),
        tabla: m[2].toLowerCase(),
        cuerpo: (m[3] ?? '').toLowerCase(),
      });
    }
  }
  return politicas;
}

function mencionaPalabra(texto, palabra) {
  return new RegExp(`\\b${palabra}\\b`, 'i').test(texto);
}

// Politicas que pueden depender de (tabla, columna). Se consideran dos casos, y los dos hacen falta:
// una politica DE esa tabla que nombre la columna -el caso directo- y una politica de CUALQUIER
// tabla cuyo cuerpo nombre la tabla y la columna, que es el caso que fallo el 2026-11-19: tres
// politicas de `toma_inventario_linea` leian `toma_inventario.consecutivo` en una subconsulta.
export function politicasDependientes(politicas, tabla, columna) {
  return politicas.filter((p) => {
    if (!mencionaPalabra(p.cuerpo, columna)) {
      return false;
    }
    return p.tabla === tabla || mencionaPalabra(p.cuerpo, tabla);
  });
}

// Faltas de una migracion: por cada operacion de riesgo, las politicas dependientes que la migracion
// no elimina ANTES. La posicion importa: un `drop policy` escrito despues del `drop column` no
// evitaria nada, porque la sentencia que falla es la primera.
export function faltasDeMigracion(nombre, sql, politicas) {
  const texto = sinComentarios(sql);
  const faltas = [];
  for (const op of operacionesDeRiesgo(sql)) {
    if (!op.tabla) {
      continue;
    }
    for (const p of politicasDependientes(politicas, op.tabla, op.columna)) {
      const patron = new RegExp(
        `\\bdrop\\s+policy\\s+if\\s+exists\\s+${p.nombre}\\b`,
        'i',
      );
      const encontrado = patron.exec(texto);
      if (!encontrado || encontrado.index > op.posicion) {
        faltas.push({
          migracion: nombre,
          clase: op.clase,
          tabla: op.tabla,
          columna: op.columna,
          politica: p.nombre,
          tablaPolitica: p.tabla,
          archivoPolitica: p.archivo,
          motivo: encontrado ? 'se elimina despues de la operacion' : 'no se elimina',
        });
      }
    }
  }
  return faltas;
}

export function describirFaltas(faltas) {
  return faltas
    .map(
      (f) =>
        `  - ${f.migracion} va a ${f.clase} ${f.tabla}.${f.columna}, y la politica ` +
        `${f.politica} de ${f.tablaPolitica} (${f.archivoPolitica}) depende de esa columna: ` +
        `${f.motivo}`,
    )
    .join('\n');
}

// =========================================================================================
// AUTOCONTROL
// =========================================================================================
// Un detector que no detecta nada pasa en verde igual que un repositorio limpio. El caso 1 es el
// CONTROL POSITIVO y no es inventado: junta el `drop column` real de la migracion 0041 que fallo con
// el texto real de las tres politicas que el motor nombro, y exige que el guardian las delate.
//
// LAS POLITICAS DEL AUTOCONTROL VAN EMBEBIDAS Y NO SE LEEN DEL REPOSITORIO, a proposito. Si se
// leyeran, el control positivo dejaria de controlar nada en cuanto este mismo paso se comitee: el
// Paso 15 retira esas tres politicas, de modo que el dia siguiente no habria con que delatar el
// defecto y el autocontrol pasaria en verde por ausencia de caso. Un control positivo que caduca no
// es un control positivo. El texto de abajo es copia literal de `supabase/politicas/0003` tal como
// estaba aplicado el 2026-11-19.
const POLITICAS_DEL_CASO_REAL = [
  [
    '0003_politicas.sql (copia del estado aplicado el 2026-11-19)',
    `
create policy toma_inventario_linea_lectura on toma_inventario_linea
  for select to authenticated
  using (
    exists (
      select 1 from toma_inventario t
      where t.consecutivo = toma_inventario_linea.toma_consecutivo
    )
  );
create policy toma_inventario_linea_insercion on toma_inventario_linea
  for insert to authenticated
  with check (
    public.tiene_permiso('toma_inventario', 'crear')
    and exists (
      select 1 from toma_inventario t
      where t.consecutivo = toma_inventario_linea.toma_consecutivo
    )
  );
create policy toma_inventario_linea_actualizacion on toma_inventario_linea
  for update to authenticated
  using (
    public.tiene_permiso('toma_inventario', 'crear')
    and exists (
      select 1 from toma_inventario t
      where t.consecutivo = toma_inventario_linea.toma_consecutivo
    )
  );
create policy toma_inventario_lectura on toma_inventario
  for select to authenticated
  using (public.almacen_asignado(almacen_codigo));
create policy documento_linea_lectura on documento_linea
  for select to authenticated
  using (
    exists (
      select 1 from documento d
      where d.consecutivo = documento_linea.documento_consecutivo
    )
  );
`,
  ],
];

function autocontrol(politicas) {
  const fallos = [];

  // Caso 1, control positivo: el texto que fallo el 2026-11-19, sin los drop policy.
  const comoFallo = [
    'alter table toma_inventario_linea',
    '  drop column if exists toma_consecutivo;',
    'alter table toma_inventario',
    '  drop column if exists consecutivo;',
  ].join('\n');
  const caso1 = faltasDeMigracion('0041-como-fallo', comoFallo, politicas);
  const delatadas = [...new Set(caso1.map((f) => f.politica))].sort();
  const esperadas = [
    'toma_inventario_linea_actualizacion',
    'toma_inventario_linea_insercion',
    'toma_inventario_linea_lectura',
  ];
  if (delatadas.join(',') !== esperadas.join(',')) {
    fallos.push(
      'caso 1 (control positivo): el drop column real de la migracion 0041 debia delatar las tres ' +
        `politicas de toma_inventario_linea y delato ${JSON.stringify(delatadas)}`,
    );
  }

  // Caso 2: el mismo texto CON los drop policy antes no debe reportar nada.
  const corregido = [
    'drop policy if exists toma_inventario_linea_lectura on toma_inventario_linea;',
    'drop policy if exists toma_inventario_linea_insercion on toma_inventario_linea;',
    'drop policy if exists toma_inventario_linea_actualizacion on toma_inventario_linea;',
    comoFallo,
  ].join('\n');
  const caso2 = faltasDeMigracion('0041-corregida', corregido, politicas);
  if (caso2.length !== 0) {
    fallos.push(
      `caso 2: con los drop policy antes, no deberia reportar faltas y reporto ${JSON.stringify(caso2)}`,
    );
  }

  // Caso 3 (control positivo): el ORDEN importa. Los mismos drop policy, pero DESPUES del drop
  // column, no evitan nada, porque la sentencia que falla es la primera.
  const alReves = [
    comoFallo,
    'drop policy if exists toma_inventario_linea_lectura on toma_inventario_linea;',
  ].join('\n');
  const caso3 = faltasDeMigracion('0041-al-reves', alReves, politicas);
  if (!caso3.some((f) => f.motivo === 'se elimina despues de la operacion')) {
    fallos.push(
      'caso 3 (control positivo): un drop policy escrito despues del drop column no evita el fallo ' +
        `y debe reportarse como tal; se obtuvo ${JSON.stringify(caso3)}`,
    );
  }

  // Caso 4: una operacion que NO rompe nada no debe reportarse. `set not null` y `add column` no
  // eliminan ni cambian el tipo de ninguna columna.
  const inocuo = [
    'alter table toma_inventario_linea',
    '  add column if not exists toma_id bigint;',
    'alter table toma_inventario_linea',
    '  alter column toma_id set not null;',
  ].join('\n');
  if (faltasDeMigracion('inocua', inocuo, politicas).length !== 0) {
    fallos.push(
      'caso 4: agregar una columna o ponerla not null no debe reportar ninguna falta',
    );
  }

  // Caso 5: un comentario que NOMBRA la operacion no puede acusar al archivo que la explica.
  const soloComentario = [
    '-- Esta migracion hace drop column if exists consecutivo sobre toma_inventario, y lo explica.',
    '/* alter table toma_inventario drop column consecutivo; */',
    'select 1;',
  ].join('\n');
  if (faltasDeMigracion('comentada', soloComentario, politicas).length !== 0) {
    fallos.push(
      'caso 5: un comentario que nombra la operacion no debe acusar al archivo',
    );
  }

  // Caso 6 (control positivo): el renombrado y el cambio de tipo se vigilan igual que el drop.
  const renombra = [
    'alter table toma_inventario',
    '  rename column consecutivo to consecutivo_viejo;',
  ].join('\n');
  if (faltasDeMigracion('renombra', renombra, politicas).length === 0) {
    fallos.push(
      'caso 6 (control positivo): renombrar una columna de la que depende una politica debe delatarse',
    );
  }

  // Caso 7: la columna de OTRA tabla con el mismo nombre no se confunde. `documento.consecutivo`
  // existe y tiene sus propias politicas; eliminar `toma_inventario.consecutivo` no debe acusarlas.
  const deOtraTabla = faltasDeMigracion(
    'otra-tabla',
    'alter table toma_inventario\n  drop column if exists consecutivo;',
    politicas,
  );
  if (deOtraTabla.some((f) => f.politica.startsWith('documento'))) {
    fallos.push(
      'caso 7: eliminar toma_inventario.consecutivo no debe acusar a las politicas de documento; ' +
        `se obtuvo ${JSON.stringify(deOtraTabla.map((f) => f.politica))}`,
    );
  }

  return fallos;
}

// =========================================================================================
// Programa
// =========================================================================================
// Las politicas del ARBOL DE TRABAJO: las que regiran en cuanto se reaplique la seguridad.
const archivosPolitica = archivosSql(DIR_POLITICAS);
const politicasPorArchivo = archivosPolitica.map((n) => [
  `${n} (arbol de trabajo)`,
  readFileSync(join(DIR_POLITICAS, n), 'utf8'),
]);

// Y las del ULTIMO COMMIT: las que estan APLICADAS en cualquier base en operacion. Ver la nota del
// encabezado sobre por que hacen falta las dos.
let hayGit = true;
for (const n of archivosPolitica) {
  const r = spawnSync('git', ['show', `HEAD:supabase/politicas/${n}`], {
    cwd: RAIZ,
    encoding: 'utf8',
  });
  if (r.status !== 0 || typeof r.stdout !== 'string') {
    hayGit = false;
    break;
  }
  politicasPorArchivo.push([`${n} (ultimo commit, aplicado)`, r.stdout]);
}

const POLITICAS = politicasDeclaradas(politicasPorArchivo);

const fallosDelControl = autocontrol(politicasDeclaradas(POLITICAS_DEL_CASO_REAL));
if (fallosDelControl.length > 0) {
  console.error('FALLO EL AUTOCONTROL del guardian de dependencias de migraciones:');
  for (const f of fallosDelControl) console.error(`  - ${f}`);
  console.error(
    '\nEl guardian no se puede dar por valido, de modo que tampoco su veredicto sobre el\n' +
      'repositorio. Corrija scripts/verificar-dependencias-migraciones.mjs.',
  );
  process.exit(1);
}

const migraciones = archivosSql(DIR_MIGRACIONES);
const faltas = [];
let conOperaciones = 0;
for (const nombre of migraciones) {
  const sql = readFileSync(join(DIR_MIGRACIONES, nombre), 'utf8');
  if (operacionesDeRiesgo(sql).length > 0) {
    conOperaciones += 1;
  }
  faltas.push(...faltasDeMigracion(nombre, sql, POLITICAS));
}

if (faltas.length > 0) {
  console.error('\n  MIGRACIONES QUE ROMPERIAN UNA POLITICA EXISTENTE\n');
  console.error(describirFaltas(faltas));
  console.error(
    '\n  Una migracion que elimina, renombra o cambia el tipo de una columna debe eliminar ANTES,\n' +
      '  ella misma, las politicas que dependen de esa columna:\n' +
      '    drop policy if exists <nombre> on <tabla>;\n' +
      '  Es idempotente, de modo que no falla en la reconstruccion, donde la politica todavia no\n' +
      '  existe. La migracion NO las recrea: de eso responde supabase/politicas/0003.\n\n' +
      '  POR QUE IMPORTA: sobre una base vacia la politica no existe y el drop pasa, de modo que la\n' +
      '  reconstruccion NO delata este defecto. Sobre la base de un cliente en operacion la politica\n' +
      '  si existe y PostgreSQL se niega con 2BP01, dejando la cadena a medias. Es la restriccion 11\n' +
      '  del motor en CLAUDE.md, y detuvo la corrida de actualizacion del Paso 15 el 2026-11-19.\n',
  );
  process.exit(1);
}

console.log(
  `OK: ${migraciones.length} migracion(es) revisadas, ${conOperaciones} con operaciones que ` +
    `eliminan, renombran o cambian el tipo de una columna, y ninguna rompe una de las ` +
    `${POLITICAS.length} declaraciones de politica revisadas ` +
    (hayGit
      ? '(arbol de trabajo y ultimo commit, que es lo aplicado en una base en operacion)'
      : '(SOLO el arbol de trabajo: no se pudo leer el ultimo commit, de modo que no se comprobo ' +
        'contra las politicas que estan aplicadas)') +
    '. Autocontrol del guardian en verde.',
);
