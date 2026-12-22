// Medicion de rendimiento (orden 18B, parte 3). SOLO LECTURA: cada consulta corre dentro de una
// transaccion que se REVIERTE al terminar, de modo que nada de lo que se mide queda grabado; la
// exportacion total, que si deja asiento en el historial de exportaciones, tambien se revierte.
//
// QUE MIDE, con la identidad de la API del lider de almacen de desarrollo (lider@medirix.dev), que es
// la misma con la que la pantalla consulta: las funciones del tablero con un periodo de un ano, el
// kardex filtrado por producto, el saldo a una fecha, la consulta de lotes disponibles con la que la
// pantalla de salidas propone el lote de vencimiento mas proximo, la vista de saldos completa y la
// exportacion total. Ademas mide, como dueno, public.lote_propuesto_fefo, que es la funcion con la
// que la BASE decide el lote propuesto al grabar una salida: esta cerrada a la API, de modo que no se
// puede invocar con la identidad del lider, y se rotula asi en el informe.
//
// COMO SABE SI USA INDICES. EXPLAIN ANALYZE sobre una funcion solo muestra "Function Scan": las
// consultas internas de la funcion no aparecen en el plan. Por eso, ademas del plan, se leen las
// estadisticas de la PROPIA transaccion (pg_stat_xact_user_tables y pg_stat_xact_user_indexes), que
// cuentan cada recorrido secuencial y cada uso de indice hecho hasta ese momento dentro de la
// transaccion, incluidos los que hacen las funciones por dentro. Como cada medicion abre su propia
// transaccion, lo que se lee es exactamente lo que hizo esa consulta.
//
// CRITERIO: cada consulta por debajo de un segundo, salvo la exportacion total, que debe quedar por
// debajo de quince segundos, con su tamano reportado. Cada consulta se corre dos veces y se juzga por
// la mas lenta; la exportacion, una sola vez. El guion termina con codigo cero aunque una consulta no
// cumpla: es una medicion, no un fallo de la base, y el veredicto queda escrito en el informe.
//
// Uso: npm run bd:medir-rendimiento -- --informe RUTA

import { conectar, comoUsuario, comoPostgres, iniciarInforme } from './_bd-util.mjs';

iniciarInforme();

const LIMITE_MS = 1000;
const LIMITE_EXPORTACION_MS = 15000;
const ALMACEN = '01';

const cliente = await conectar({ exigirDesarrollo: true });

// Recorre un plan de EXPLAIN en JSON y devuelve los nodos que leen tablas: tipo y relacion/indice.
function nodosDeLectura(plan, salida = []) {
  const tipo = plan['Node Type'];
  if (/Scan$/.test(tipo) && tipo !== 'Function Scan' && tipo !== 'Values Scan') {
    salida.push(
      `${tipo}${plan['Relation Name'] ? ' ' + plan['Relation Name'] : ''}` +
        `${plan['Index Name'] ? ' (' + plan['Index Name'] + ')' : ''}`,
    );
  }
  for (const hijo of plan.Plans ?? []) nodosDeLectura(hijo, salida);
  return salida;
}

// Estadisticas de la transaccion en curso: tablas con recorrido secuencial e indices usados.
async function estadisticasDeLaTransaccion() {
  const tablas = await cliente.query(
    `select schemaname || '.' || relname as tabla, seq_scan, seq_tup_read, idx_scan
       from pg_stat_xact_user_tables
      where seq_scan > 0 or idx_scan > 0
      order by seq_tup_read desc, relname`,
  );
  const indices = await cliente.query(
    `select indexrelname as indice, idx_scan
       from pg_stat_xact_user_indexes
      where idx_scan > 0
      order by idx_scan desc, indexrelname`,
  );
  return { tablas: tablas.rows, indices: indices.rows };
}

// Mide una consulta. identidad: id del usuario de la API, o null para medir como dueno.
async function medir(identidad, sql, parametros, { soloLectura = true } = {}) {
  await cliente.query(soloLectura ? 'begin read only' : 'begin');
  try {
    if (identidad) await comoUsuario(cliente, identidad);
    const r = await cliente.query(
      `explain (analyze, buffers, format json) ${sql}`,
      parametros,
    );
    await comoPostgres(cliente);
    const plan = r.rows[0]['QUERY PLAN'][0];
    const stats = await estadisticasDeLaTransaccion();
    return {
      ms: plan['Execution Time'] + (plan['Planning Time'] ?? 0),
      nodos: nodosDeLectura(plan.Plan),
      ...stats,
    };
  } finally {
    await cliente.query('rollback').catch(() => undefined);
  }
}

function describirUso(m) {
  const indices = m.indices.map((i) => `${i.indice}(${i.idx_scan})`);
  const secuenciales = m.tablas
    .filter((t) => Number(t.seq_scan) > 0)
    .map((t) => `${t.tabla}(${t.seq_scan} recorridos, ${t.seq_tup_read} filas)`);
  return (
    `     indices usados: ${indices.length ? indices.join(', ') : 'ninguno'}\n` +
    `     recorridos secuenciales: ${secuenciales.length ? secuenciales.join(', ') : 'ninguno'}`
  );
}

const resultados = [];

async function caso(nombre, identidad, sql, parametros, limite = LIMITE_MS) {
  const a = await medir(identidad, sql, parametros);
  const b = await medir(identidad, sql, parametros);
  const peor = a.ms >= b.ms ? a : b;
  const cumple = peor.ms < limite;
  resultados.push({ nombre, ms: peor.ms, cumple, limite });
  console.log(
    `${cumple ? '[CUMPLE]   ' : '[NO CUMPLE]'} ${nombre}\n` +
      `     tiempo: ${a.ms.toFixed(1)} ms y ${b.ms.toFixed(1)} ms (limite ${limite} ms)\n` +
      describirUso(peor),
  );
}

try {
  const lider = await cliente.query(
    `select u.id from usuario u join auth.users a on a.id = u.id
      where a.email = 'lider@medirix.dev' and u.estado = 'activo'`,
  );
  if (lider.rowCount === 0) {
    console.error(
      'DETENIDO. No existe el perfil activo de lider@medirix.dev, cuya identidad usa la medicion.\n' +
        'Ejecute antes "npm run bd:usuarios-dev -- --confirmar".',
    );
    process.exit(1);
  }
  const idLider = lider.rows[0].id;

  const contexto = await cliente.query(
    `select public.hoy_institucional()::text as hoy,
            (public.hoy_institucional() - interval '1 year')::date::text as desde,
            (select count(*) from movimiento_kardex)::int as movimientos,
            (select count(*) from producto)::int as productos,
            (select count(*) from documento)::int as documentos,
            (select producto_codigo from movimiento_kardex where almacen_codigo = $1
              group by producto_codigo order by count(*) desc, producto_codigo limit 1) as producto`,
    [ALMACEN],
  );
  const { hoy, desde, movimientos, productos, documentos, producto } = contexto.rows[0];
  if (!producto) {
    console.error(`DETENIDO. El almacen ${ALMACEN} no tiene movimientos que medir.`);
    process.exit(1);
  }
  // Fechas como texto desde la base: el dia de la institucion, sin pasar por la zona del equipo.
  const hoyIso = hoy;
  const desdeIso = desde;

  console.log(
    `Medicion de rendimiento. Base: ${productos} productos, ${documentos} documentos, ` +
      `${movimientos} movimientos.\n` +
      `Identidad: lider@medirix.dev (API). Periodo del tablero: ${desdeIso} a ${hoyIso}. ` +
      `Producto de referencia: ${producto} (el de mas movimientos en el almacen ${ALMACEN}).\n`,
  );

  const periodo = [desdeIso, hoyIso];
  await caso(
    'Tablero: encabezado',
    idLider,
    'select * from public.tablero_encabezado()',
    [],
  );
  await caso(
    'Tablero: historico',
    idLider,
    'select * from public.tablero_historico(null)',
    [],
  );
  await caso(
    'Tablero: alertas',
    idLider,
    'select * from public.tablero_alertas(null, null, null)',
    [],
  );
  await caso(
    'Tablero: existencias',
    idLider,
    'select * from public.tablero_existencias(null, null)',
    [],
  );
  await caso(
    'Tablero: inmovilizado',
    idLider,
    'select * from public.tablero_inmovilizado(null, null)',
    [],
  );
  await caso(
    'Tablero: rotacion (un ano)',
    idLider,
    'select * from public.tablero_rotacion($1::date, $2::date, null, null, null)',
    periodo,
  );
  await caso(
    'Tablero: consumo por area (un ano)',
    idLider,
    'select * from public.tablero_consumo_por_area($1::date, $2::date, null, null, null)',
    periodo,
  );
  await caso(
    'Tablero: tendencia de consumo (un ano)',
    idLider,
    'select * from public.tablero_tendencia_consumo($1::date, $2::date, null, null, null)',
    periodo,
  );
  await caso(
    'Tablero: desempeno (un ano)',
    idLider,
    'select * from public.tablero_desempeno($1::date, $2::date, null, null, null)',
    periodo,
  );
  await caso(
    'Kardex filtrado por producto (vw_kardex)',
    idLider,
    `select * from vw_kardex where producto_codigo = $1 order by fecha_hora, id`,
    [producto],
  );
  await caso(
    'Saldo a una fecha (saldo_a_fecha, hace un ano)',
    idLider,
    'select public.saldo_a_fecha($1, null, null, $2::date)',
    [producto, desdeIso],
  );
  await caso(
    'Salidas: lotes disponibles para proponer el de vencimiento mas proximo (vw_saldo)',
    idLider,
    `select producto_codigo, lote, almacen_codigo, fecha_vencimiento, saldo
       from vw_saldo where almacen_codigo = $1 and saldo > 0`,
    [ALMACEN],
  );
  await caso(
    'Salidas: lote propuesto por la base al grabar (lote_propuesto_fefo, como dueno)',
    null,
    'select public.lote_propuesto_fefo($1, $2)',
    [producto, ALMACEN],
  );
  await caso(
    'Vista de saldos completa (vw_saldo)',
    idLider,
    'select * from vw_saldo',
    [],
  );

  // Exportacion total: una sola vez, con reloj de pared, porque su tamano tambien se informa y el
  // documento entero viaja por la red como viajaria hacia el navegador.
  await cliente.query('begin');
  try {
    await comoUsuario(cliente, idLider);
    const t0 = Date.now();
    const r = await cliente.query('select public.exportar_datos() as doc');
    const ms = Date.now() - t0;
    await comoPostgres(cliente);
    const texto = JSON.stringify(r.rows[0].doc);
    const bytes = Buffer.byteLength(texto, 'utf8');
    const stats = await estadisticasDeLaTransaccion();
    const cumple = ms < LIMITE_EXPORTACION_MS;
    resultados.push({
      nombre: 'Exportacion total',
      ms,
      cumple,
      limite: LIMITE_EXPORTACION_MS,
    });
    console.log(
      `${cumple ? '[CUMPLE]   ' : '[NO CUMPLE]'} Exportacion total (exportar_datos)\n` +
        `     tiempo: ${ms} ms incluida la transferencia (limite ${LIMITE_EXPORTACION_MS} ms)\n` +
        `     tamano: ${(bytes / 1048576).toFixed(2)} MB (${bytes} bytes)\n` +
        describirUso({ ...stats }),
    );
  } finally {
    await cliente.query('rollback').catch(() => undefined);
  }

  const fallan = resultados.filter((r) => !r.cumple);
  console.log(
    `\n${resultados.length - fallan.length} de ${resultados.length} consultas cumplen el criterio.` +
      (fallan.length
        ? `\nNO CUMPLEN: ${fallan.map((r) => `${r.nombre} (${r.ms.toFixed(0)} ms)`).join('; ')}`
        : '\nCRITERIO CUMPLIDO en todas las consultas.') +
      '\nNada de lo medido quedo grabado: cada medicion se revirtio.',
  );
} finally {
  await cliente.end();
}
