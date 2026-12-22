// Prueba de volumen: genera un historico sintetico de unas 2.000 referencias y 60.000 movimientos en
// la base de DESARROLLO, para medir despues con bd:medir-rendimiento que el sistema responde con
// holgura (orden 18B, parte 3).
//
// SOLO DESARROLLO Y DESTRUCTIVO PARA LA LIMPIEZA DE LA BASE. No borra nada, pero llena la base de
// desarrollo de datos ficticios que despues solo se quitan con bd:reiniciar. Se niega si la conexion
// no es la de un proyecto listado en supabase/bases-desarrollo.json y exige --confirmar.
//
// COMO ESCRIBE. Por las MISMAS funciones de negocio que usa la aplicacion, con la identidad simulada
// del lider de almacen de desarrollo (lider@medirix.dev), exactamente como bd:demo: crear_producto
// para los productos, registrar_recepcion para las entradas y registrar_salida para las salidas. Los
// maestros que la aplicacion escribe por la API bajo RLS -areas de servicio y registros sanitarios-
// se escriben igual, con la misma identidad. Ninguna fila operativa se inserta a mano: asi los
// movimientos tienen los mismos campos, validaciones y consecutivos que en la operacion real
// (restriccion 14 del motor). La unica escritura como DUENO es la del paso final, que redistribuye
// las marcas temporales para simular diez anos de operacion, igual que hacen las pruebas que
// envejecen un documento (bd-probar-sql, R16 y siguientes).
//
// FEFO SIN JUSTIFICACIONES. Cada lote de un mismo producto vence despues que el anterior, y el
// guion lleva en memoria el saldo de cada lote, de modo que cada salida despacha siempre el lote que
// la base va a proponer (el de vencimiento mas proximo con saldo). Por eso todas las categorias
// generadas tienen fecha de vencimiento: el insumo no la tiene, y entre varios lotes sin fecha la
// base no garantiza cual propone. Todos los vencimientos son posteriores a 2028, de modo que ningun
// lote queda vencido al despachar.
//
// POR LOTES. Cada transaccion graba un grupo pequeno de documentos para no exceder los tiempos de
// espera. Si un grupo falla, el guion se detiene: los grupos anteriores ya quedaron grabados y el
// estado en memoria ya no corresponde a la base, de modo que lo que procede es bd:reiniciar.
//
// Uso:
//   npm run bd:volumen -- --confirmar [--informe RUTA] [--referencias N] [--movimientos N]
// Por omision 2000 referencias y 60000 movimientos (15000 entradas y 45000 salidas).

import {
  conectar,
  comoUsuario,
  comoPostgres,
  iniciarInforme,
  alcanceDeLaSiembra,
} from './_bd-util.mjs';

iniciarInforme();

function argumentoNumerico(nombre, omision) {
  const i = process.argv.indexOf(nombre);
  if (i === -1) return omision;
  const n = Number.parseInt(process.argv[i + 1] ?? '', 10);
  if (!Number.isFinite(n) || n <= 0) {
    console.error(`El argumento ${nombre} exige un entero positivo.`);
    process.exit(1);
  }
  return n;
}

const REFERENCIAS = argumentoNumerico('--referencias', 2000);
const MOVIMIENTOS = argumentoNumerico('--movimientos', 60000);
const LINEAS_POR_DOCUMENTO = 10;
const CANTIDAD_LOTE = 400; // unidades base recibidas por lote
const CANTIDAD_SALIDA = 100; // unidades base por linea de salida
const DOCUMENTOS_POR_TRANSACCION = 20;
const PRODUCTOS_POR_TRANSACCION = 100;
const AREAS = 5;
const ALMACEN = '01';
const MARCA_DESCRIPCION = 'VOLUMEN';

if (!process.argv.includes('--confirmar')) {
  console.error(
    'Prueba de volumen. SOLO DESARROLLO. Llena la base de desarrollo con un historico\n' +
      `sintetico de ${REFERENCIAS} referencias y unos ${MOVIMIENTOS} movimientos, que despues\n` +
      'solo se quitan con bd:reiniciar. Exige la siembra completa y el usuario\n' +
      'lider@medirix.dev aprovisionado (bd:usuarios-dev).\n\n' +
      'Si esta seguro, ejecute: npm run bd:volumen -- --confirmar --informe RUTA',
  );
  process.exit(1);
}

const inicio = Date.now();
const transcurrido = () => `${Math.round((Date.now() - inicio) / 1000)} s`;

const cliente = await conectar({ exigirDesarrollo: true });

// Ejecuta fn dentro de una transaccion con la identidad del lider y vuelve a postgres al terminar.
async function comoLiderEnTransaccion(idLider, fn) {
  await cliente.query('begin');
  try {
    await comoUsuario(cliente, idLider); // set_config local: muere con la transaccion
    const r = await fn();
    await comoPostgres(cliente);
    await cliente.query('commit');
    return r;
  } catch (error) {
    await cliente.query('rollback').catch(() => undefined);
    throw error;
  }
}

function fechaIso(base, dias) {
  const d = new Date(base);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

try {
  // ── Comprobaciones previas ────────────────────────────────────────────────────────────────
  const alcance = await alcanceDeLaSiembra(cliente);
  if (alcance !== 'completa') {
    console.error(
      'DETENIDO. La prueba de volumen exige la siembra COMPLETA (almacen 01, unidades y permisos)\n' +
        `y esta base tiene: ${alcance ?? 'ninguna marca de siembra'}.`,
    );
    process.exit(1);
  }
  const lider = await cliente.query(
    `select u.id from usuario u join auth.users a on a.id = u.id
      where a.email = 'lider@medirix.dev' and u.estado = 'activo'`,
  );
  if (lider.rowCount === 0) {
    console.error(
      'DETENIDO. No existe el perfil activo de lider@medirix.dev. Ejecute antes\n' +
        '"npm run bd:usuarios-dev -- --confirmar".',
    );
    process.exit(1);
  }
  const idLider = lider.rows[0].id;
  const asignado = await cliente.query(
    `select 1 from usuario_almacen ua join almacen a on a.codigo = ua.almacen_codigo
      where ua.usuario_id = $1 and ua.almacen_codigo = $2 and a.estado = 'activo'
        and a.tipo = 'general'`,
    [idLider, ALMACEN],
  );
  if (asignado.rowCount === 0) {
    console.error(
      `DETENIDO. El lider de desarrollo no tiene asignado el almacen general activo ${ALMACEN}.`,
    );
    process.exit(1);
  }
  const previo = await cliente.query(
    'select count(*)::int as n from producto where descripcion like $1',
    [MARCA_DESCRIPCION + ' %'],
  );
  if (previo.rows[0].n > 0) {
    console.error(
      `DETENIDO. La base ya tiene ${previo.rows[0].n} productos de una prueba de volumen anterior.\n` +
        'Repetirla duplicaria el historico. Reconstruya la base con bd:reiniciar si quiere\n' +
        'empezar de nuevo.',
    );
    process.exit(1);
  }

  const unidades = await cliente.query(
    `select distinct on (tipo) tipo, id from unidad_medida
      where tipo in ('base','comercial','normativa') order by tipo, id`,
  );
  const UM = Object.fromEntries(unidades.rows.map((f) => [f.tipo, f.id]));
  if (!UM.base || !UM.comercial || !UM.normativa) {
    console.error(
      'DETENIDO. Faltan unidades de medida de tipo base, comercial o normativa.',
    );
    process.exit(1);
  }
  const conservacion = (
    await cliente.query(
      'select (enum_range(null::condicion_conservacion))[1]::text as valor',
    )
  ).rows[0].valor;

  console.log(
    `Prueba de volumen: ${REFERENCIAS} referencias, objetivo ${MOVIMIENTOS} movimientos, ` +
      `almacen ${ALMACEN}, identidad lider@medirix.dev.\n`,
  );

  // ── 1. Areas de servicio ──────────────────────────────────────────────────────────────────
  const areas = await comoLiderEnTransaccion(idLider, async () => {
    const ids = [];
    for (let i = 1; i <= AREAS; i += 1) {
      const r = await cliente.query(
        `insert into area_servicio (nombre, tipo_servicio, estado)
         values ($1, 'hospitalizacion', 'activo') returning id`,
        [`${MARCA_DESCRIPCION} area ${i}`],
      );
      ids.push(r.rows[0].id);
    }
    return ids;
  });
  console.log(`1. ${areas.length} areas de servicio creadas (${transcurrido()}).`);

  // ── 2. Productos y registros sanitarios ───────────────────────────────────────────────────
  // Siete de cada diez son dispositivos medicos y tres medicamentos; uno de cada diez lleva stock
  // minimo, para que el tablero tenga alertas que calcular.
  const productos = []; // { codigo, rs, lotes: [{ lote, venc, saldo }], siguienteLote }
  for (let desde = 0; desde < REFERENCIAS; desde += PRODUCTOS_POR_TRANSACCION) {
    const hasta = Math.min(desde + PRODUCTOS_POR_TRANSACCION, REFERENCIAS);
    const lote = await comoLiderEnTransaccion(idLider, async () => {
      const creados = [];
      for (let i = desde; i < hasta; i += 1) {
        const n = String(i + 1).padStart(5, '0');
        const comunes = {
          descripcion: `${MARCA_DESCRIPCION} referencia ${n}`,
          fabricante: 'Fabricante de volumen',
          unidad_base_id: UM.base,
          presentacion_comercial_id: UM.comercial,
          factor_conversion: 10,
          condicion_conservacion: conservacion,
          stock_minimo: i % 10 === 0 ? 500 : 0,
        };
        const datos =
          i % 10 < 7
            ? {
                ...comunes,
                categoria: 'dispositivo_medico',
                marca: 'Marca de volumen',
                clase_riesgo: 'IIa',
                vida_util: '5 anos',
              }
            : {
                ...comunes,
                categoria: 'medicamento',
                principio_activo: `Principio ${n}`,
                forma_farmaceutica: 'Tableta',
                concentracion: '500 mg',
                unidad_medida_normativa_id: UM.normativa,
              };
        // El registro sanitario de un producto nuevo solo puede nacer dentro de crear_producto,
        // que lo exige para medicamento y dispositivo medico (funciones/0004, MDR01).
        datos.registros = [
          { numero: `INVIMA VOL-${n}`, titular: 'Titular de volumen', estado: 'vigente' },
        ];
        const codigo = (
          await cliente.query('select public.crear_producto($1::jsonb) as c', [
            JSON.stringify(datos),
          ])
        ).rows[0].c;
        const rs = (
          await cliente.query(
            'select id from registro_sanitario where producto_codigo = $1 order by id limit 1',
            [codigo],
          )
        ).rows[0].id;
        creados.push({ codigo, rs, indice: i, lotes: [], siguienteLote: 0 });
      }
      return creados;
    });
    productos.push(...lote);
  }
  console.log(
    `2. ${productos.length} productos con registro sanitario (${transcurrido()}).`,
  );

  // ── 3. Recepciones y salidas intercaladas ─────────────────────────────────────────────────
  // Uno de cada cuatro documentos es una recepcion; los otros tres, salidas. Las recepciones
  // recorren los productos en ronda; las salidas recorren en ronda los que tienen saldo.
  const totalDocumentos = Math.ceil(MOVIMIENTOS / LINEAS_POR_DOCUMENTO);
  const consecutivos = [];
  const conSaldo = []; // productos con algun lote con saldo, en orden de primera recepcion
  const enConSaldo = new Set();
  let punteroRecepcion = 0;
  let punteroSalida = 0;
  let numeroFactura = 0;
  let movimientos = 0;
  const vencimientoBase = Date.UTC(2028, 0, 1);

  function armarRecepcion() {
    const lineas = [];
    for (let k = 0; k < LINEAS_POR_DOCUMENTO; k += 1) {
      const p = productos[punteroRecepcion % productos.length];
      punteroRecepcion += 1;
      p.siguienteLote += 1;
      const venc = fechaIso(vencimientoBase, p.siguienteLote * 45 + (p.indice % 30));
      const loteNombre = `VOL-${p.indice + 1}-${p.siguienteLote}`;
      p.lotes.push({ lote: loteNombre, venc, saldo: CANTIDAD_LOTE });
      if (!enConSaldo.has(p.codigo)) {
        enConSaldo.add(p.codigo);
        conSaldo.push(p);
      }
      lineas.push({
        producto_codigo: p.codigo,
        lote: loteNombre,
        fecha_vencimiento: venc,
        cantidad_recibida: CANTIDAD_LOTE,
        cumple_administrativa: true,
        cumple_tecnica: true,
        registro_sanitario_id: p.rs,
      });
    }
    numeroFactura += 1;
    return {
      funcion: 'registrar_recepcion',
      cabecera: {
        almacen_destino: ALMACEN,
        numero_factura: `F-VOL-${String(numeroFactura).padStart(6, '0')}`,
      },
      lineas,
    };
  }

  function armarSalida(numero) {
    const lineas = [];
    const usados = new Set();
    for (let intentos = 0; intentos < conSaldo.length; intentos += 1) {
      if (lineas.length === LINEAS_POR_DOCUMENTO) break;
      const p = conSaldo[punteroSalida % conSaldo.length];
      punteroSalida += 1;
      if (usados.has(p.codigo)) continue;
      // El lote que la base propone: el de vencimiento mas proximo con saldo. Los lotes de un
      // producto se reciben con vencimiento creciente, de modo que es el primero con saldo.
      const lote = p.lotes.find((l) => l.saldo > 0);
      if (!lote) continue;
      const cantidad = Math.min(CANTIDAD_SALIDA, lote.saldo);
      lote.saldo -= cantidad;
      usados.add(p.codigo);
      lineas.push({ producto_codigo: p.codigo, lote: lote.lote, cantidad });
    }
    if (lineas.length === 0) return null;
    return {
      funcion: 'registrar_salida',
      cabecera: { almacen_origen: ALMACEN, area_id: areas[numero % areas.length] },
      lineas,
    };
  }

  for (let desde = 0; desde < totalDocumentos; desde += DOCUMENTOS_POR_TRANSACCION) {
    const hasta = Math.min(desde + DOCUMENTOS_POR_TRANSACCION, totalDocumentos);
    const documentos = [];
    for (let d = desde; d < hasta; d += 1) {
      const doc = d % 4 === 0 ? armarRecepcion() : (armarSalida(d) ?? armarRecepcion());
      documentos.push(doc);
    }
    try {
      const grabados = await comoLiderEnTransaccion(idLider, async () => {
        const salida = [];
        for (const doc of documentos) {
          const r = await cliente.query(
            `select public.${doc.funcion}($1::jsonb, $2::jsonb) as c`,
            [JSON.stringify(doc.cabecera), JSON.stringify(doc.lineas)],
          );
          salida.push(r.rows[0].c);
        }
        return salida;
      });
      consecutivos.push(...grabados);
      movimientos += documentos.reduce((s, d) => s + d.lineas.length, 0);
    } catch (error) {
      console.error(
        `\nDETENIDO en el grupo de documentos ${desde + 1} a ${hasta} de ${totalDocumentos}: ` +
          `${error.code ?? ''} ${error.message}\n` +
          `Quedaron grabados ${consecutivos.length} documentos. El estado en memoria ya no\n` +
          'corresponde a la base: reconstruyala con bd:reiniciar antes de repetir la prueba.',
      );
      process.exit(1);
    }
    if (hasta % 500 === 0 || hasta === totalDocumentos) {
      console.log(
        `3. ${hasta} de ${totalDocumentos} documentos, ${movimientos} movimientos (${transcurrido()}).`,
      );
    }
  }

  // ── 4. Diez anos de operacion ─────────────────────────────────────────────────────────────
  // Como dueno, y solo sobre los documentos de esta prueba: cada documento recibe una marca
  // repartida de forma uniforme entre hace diez anos y ayer, en el MISMO orden en que se grabo, de
  // modo que el orden por marca temporal y el orden por identificador coinciden. Sus movimientos,
  // lineas y solicitud reciben la marca del documento. Los productos y registros sanitarios quedan
  // con la marca del inicio, para que existan antes de su primer movimiento.
  await cliente.query('begin');
  try {
    // CREATE TABLE AS no admite parametros de enlace: la tabla se crea vacia y se llena con un
    // INSERT, que si los admite.
    await cliente.query(
      'create temporary table volumen_marca (consecutivo text, marca timestamptz) on commit drop',
    );
    await cliente.query(
      `insert into volumen_marca (consecutivo, marca)
       select c.consecutivo,
              (now() - interval '10 years')
                + (c.orden - 1) * ((interval '10 years' - interval '1 day') / greatest($2::int, 1))
         from unnest($1::text[]) with ordinality as c(consecutivo, orden)`,
      [consecutivos, consecutivos.length],
    );
    await cliente.query('create index on volumen_marca (consecutivo)');
    const doc = await cliente.query(
      `update documento d
          set fecha_registro = m.marca,
              creado_en = m.marca,
              fecha_documento = public.fecha_institucional(m.marca)
         from volumen_marca m where d.consecutivo = m.consecutivo`,
    );
    const mov = await cliente.query(
      `update movimiento_kardex k set fecha_hora = m.marca, creado_en = m.marca
         from volumen_marca m where k.documento_consecutivo = m.consecutivo`,
    );
    await cliente.query(
      `update documento_linea l set creado_en = m.marca
         from volumen_marca m where l.documento_consecutivo = m.consecutivo`,
    );
    await cliente.query(
      `update solicitud s set fecha_solicitud = m.marca, creado_en = m.marca
         from volumen_marca m where s.acta_entrega_ref = m.consecutivo`,
    );
    await cliente.query(
      `update solicitud_linea sl set creado_en = m.marca
         from solicitud s join volumen_marca m on s.acta_entrega_ref = m.consecutivo
        where sl.solicitud_id = s.id`,
    );
    await cliente.query(
      `update producto set creado_en = now() - interval '10 years' - interval '1 day'
        where descripcion like $1`,
      [MARCA_DESCRIPCION + ' %'],
    );
    await cliente.query(
      `update registro_sanitario r set creado_en = now() - interval '10 years' - interval '1 day'
         from producto p where p.codigo_interno = r.producto_codigo and p.descripcion like $1`,
      [MARCA_DESCRIPCION + ' %'],
    );
    await cliente.query('commit');
    console.log(
      `4. Marcas redistribuidas en diez anos: ${doc.rowCount} documentos, ${mov.rowCount} ` +
        `movimientos (${transcurrido()}).`,
    );
  } catch (error) {
    await cliente.query('rollback').catch(() => undefined);
    console.error(
      `\nDETENIDO al redistribuir las marcas temporales: ${error.code ?? ''} ${error.message}\n` +
        'Los documentos quedaron grabados con la fecha de hoy.',
    );
    process.exit(1);
  }

  const resumen = await cliente.query(
    `select (select count(*) from producto where descripcion like $1)::int as productos,
            (select count(*) from movimiento_kardex)::int as movimientos_base,
            (select count(*) from documento)::int as documentos_base,
            (select min(fecha_hora) from movimiento_kardex) as desde`,
    [MARCA_DESCRIPCION + ' %'],
  );
  const f = resumen.rows[0];
  console.log(
    `\nPrueba de volumen terminada en ${transcurrido()}.\n` +
      `  Productos de volumen: ${f.productos}\n` +
      `  Documentos grabados por esta prueba: ${consecutivos.length}\n` +
      `  Movimientos grabados por esta prueba: ${movimientos}\n` +
      `  Totales de la base: ${f.documentos_base} documentos, ${f.movimientos_base} movimientos,\n` +
      `  desde ${new Date(f.desde).toISOString().slice(0, 10)}.\n` +
      'Siguiente paso: npm run bd:medir-rendimiento -- --informe RUTA',
  );
} finally {
  await cliente.end();
}
