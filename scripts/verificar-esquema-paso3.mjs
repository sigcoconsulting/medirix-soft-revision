// Comprobaciones del esquema del Paso 3. Ejecuta, contra la base ya migrada y sembrada, los
// seis casos solicitados y muestra el resultado de cada uno. Cada caso corre en su propia
// transaccion que se revierte siempre, de modo que la verificacion no deja datos escritos.
//
// Cinco casos deben ser RECHAZADOS por una restriccion de la base; el sexto, la consulta de
// vw_saldo, debe responder sin error. El script resume al final si todo ocurrio como se
// esperaba y termina con codigo distinto de cero si algo no cumplio.

import { conectar } from './_bd-util.mjs';

const cliente = await conectar();
let todoBien = true;

function primeraLinea(texto) {
  return String(texto).split('\n')[0];
}

// Ejecuta un SQL que DEBE fallar. Informa OK si fallo y FALLO si la base lo acepto.
async function debeSerRechazado(etiqueta, sql) {
  await cliente.query('begin');
  try {
    await cliente.query(sql);
    await cliente.query('rollback');
    console.log(
      `[FALLO] ${etiqueta}\n        La base acepto una operacion que debia rechazar.`,
    );
    todoBien = false;
  } catch (error) {
    await cliente.query('rollback');
    const detalle = error.constraint
      ? `restriccion ${error.constraint}`
      : `codigo ${error.code}`;
    console.log(
      `[OK] ${etiqueta}\n     Rechazada por ${detalle}: ${primeraLinea(error.message)}`,
    );
  }
}

// Ejecuta una consulta que DEBE responder sin error.
async function debeResponder(etiqueta, sql) {
  await cliente.query('begin');
  try {
    const resultado = await cliente.query(sql);
    await cliente.query('rollback');
    const filas = resultado.rowCount;
    const muestra = JSON.stringify(resultado.rows[0] ?? {});
    console.log(
      `[OK] ${etiqueta}\n     Respondio sin error. Filas: ${filas}. Primera fila: ${muestra}`,
    );
  } catch (error) {
    await cliente.query('rollback');
    console.log(`[FALLO] ${etiqueta}\n        ${primeraLinea(error.message)}`);
    todoBien = false;
  }
}

try {
  console.log('Comprobaciones del esquema del Paso 3\n');

  await debeSerRechazado(
    '1. Documento de tipo recepcion sin numero de factura',
    "insert into documento (consecutivo, tipo) values ('PRUEBA-REC-SIN-FACTURA', 'recepcion')",
  );

  await debeSerRechazado(
    '2. Producto medicamento sin principio activo',
    `insert into producto (
       codigo_interno, descripcion, categoria, forma_farmaceutica, concentracion, fabricante,
       unidad_base_id, presentacion_comercial_id, factor_conversion, unidad_medida_normativa_id,
       condicion_conservacion
     ) values (
       'PR-900001', 'Prueba medicamento sin principio', 'medicamento', 'Tableta', '1 mg', 'Lab Prueba',
       (select id from unidad_medida where tipo = 'base' and nombre = 'tableta'),
       (select id from unidad_medida where tipo = 'comercial' and nombre = 'caja'),
       1,
       (select id from unidad_medida where tipo = 'normativa' and nombre = 'miligramo'),
       'ambiente_menor_25'
     )`,
  );

  await debeSerRechazado(
    '3. Producto dispositivo_medico con principio activo',
    `insert into producto (
       codigo_interno, descripcion, categoria, principio_activo, marca, clase_riesgo, vida_util,
       fabricante, unidad_base_id, presentacion_comercial_id, factor_conversion, condicion_conservacion
     ) values (
       'PR-900002', 'Prueba dispositivo con principio', 'dispositivo_medico', 'Sustancia', 'MarcaX', 'IIa', '5 anos',
       'Lab Prueba',
       (select id from unidad_medida where tipo = 'base' and nombre = 'unidad'),
       (select id from unidad_medida where tipo = 'comercial' and nombre = 'unidad'),
       1, 'ambiente_menor_25'
     )`,
  );

  await debeSerRechazado(
    '4. Segundo proveedor con es_interno en verdadero',
    `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, es_interno)
     values ('Segundo proveedor interno de prueba', 'NIT', '111111111', true)`,
  );

  await debeSerRechazado(
    '5. Movimiento de kardex con cantidad negativa',
    `with doc as (
       insert into documento (consecutivo, tipo, numero_factura)
       values ('PRUEBA-DOC-NEGATIVO', 'recepcion', 'F-PRUEBA')
       returning consecutivo
     )
     insert into movimiento_kardex (
       documento_consecutivo, producto_codigo, almacen_codigo, signo, cantidad, clase
     )
     select 'PRUEBA-DOC-NEGATIVO', 'PR-000088', '01', 'entrada', -5, 'recepcion'
     from doc`,
  );

  await debeResponder(
    '6. Consulta de la vista vw_saldo',
    'select producto_codigo, lote, almacen_codigo, saldo from vw_saldo',
  );

  await debeSerRechazado(
    '7. Reactivo de diagnostico con la escala de riesgo de dispositivos',
    `insert into producto (
       codigo_interno, descripcion, categoria, marca, clase_riesgo, fabricante,
       unidad_base_id, presentacion_comercial_id, factor_conversion, condicion_conservacion
     ) values (
       'PR-900004', 'Prueba reactivo con escala de dispositivo', 'reactivo_diagnostico', 'MarcaX', 'IIa',
       'Lab Prueba',
       (select id from unidad_medida where tipo = 'base' and nombre = 'unidad'),
       (select id from unidad_medida where tipo = 'comercial' and nombre = 'unidad'),
       1, 'ambiente_menor_25'
     )`,
  );

  await debeSerRechazado(
    '8. Producto cuya unidad base es en realidad una unidad de tipo comercial',
    `insert into producto (
       codigo_interno, descripcion, categoria, principio_activo, forma_farmaceutica, concentracion,
       fabricante, unidad_base_id, presentacion_comercial_id, factor_conversion,
       unidad_medida_normativa_id, condicion_conservacion
     ) values (
       'PR-900005', 'Prueba unidad base mal tipificada', 'medicamento', 'Sustancia', 'Tableta', '1 mg',
       'Lab Prueba',
       (select id from unidad_medida where tipo = 'comercial' and nombre = 'caja'),
       (select id from unidad_medida where tipo = 'comercial' and nombre = 'caja'),
       1,
       (select id from unidad_medida where tipo = 'normativa' and nombre = 'miligramo'),
       'ambiente_menor_25'
     )`,
  );

  console.log(
    `\nResultado global: ${todoBien ? 'TODAS LAS COMPROBACIONES CUMPLIERON' : 'HAY COMPROBACIONES QUE NO CUMPLIERON'}`,
  );
} finally {
  await cliente.end();
}

process.exit(todoBien ? 0 : 1);
