// Carga datos de demostracion para ejercitar el flujo completo:
// orden de pedido, recepcion con lotes conformes, no conformes, proximos a vencer
// y vencidos, mas stock listo para salidas.
//
// SOLO DESARROLLO. Requiere que la base este migrada, sembrada, con la seguridad aplicada
// y con los usuarios de prueba aprovisionados (bd:usuarios-dev). Es idempotente: si los
// documentos de demo ya existen, no los vuelve a crear.
//
// Que crea:
//   - Areas de servicio adicionales (Urgencias, Consulta externa, Hospitalizacion)
//   - Una orden de pedido con tres productos al proveedor Alfa
//   - Una recepcion de 7 lineas: 6 conformes al general, 1 no conforme a cuarentena
//   - Una segunda recepcion con lotes de vencimiento proximo (1-2 meses)
//   - Una tercera recepcion con un lote ya vencido
//
// El resultado: el almacen central tiene existencia variada, con lotes de vencimiento
// lejano, lotes proximos a vencer, un lote vencido con existencia y un lote en cuarentena,
// lo que permite demostrar la pantalla de salidas, la regla FEFO, el bloqueo de vencidos
// y la cuarentena.
//
//   - Una solicitud de baja por deterioro en tramite (lote bloqueado para despacho)

import { conectar, comoUsuario, comoPostgres, iniciarInforme } from './_bd-util.mjs';

// Informe de la corrida (asunto P41). Con --informe <ruta>, todo lo que este guion imprime se
// escribe ademas en ese archivo, sin tuberia de por medio y sin tocar el aviso de la contrasena.
// Se invoca ANTES de cualquier salida para que el archivo no empiece a la mitad.
iniciarInforme();

const cliente = await conectar({ exigirDesarrollo: true });

try {
  console.log('Preparando datos de demostracion ...\n');

  const buscarUsuario = async (correo) => {
    const r = await cliente.query('select id from auth.users where email = $1', [correo]);
    if (r.rowCount === 0) return null;
    return r.rows[0].id;
  };
  const idLider = await buscarUsuario('lider@medirix.dev');
  if (!idLider) {
    console.error(
      'No se encontro el usuario lider@medirix.dev en auth.users.\n' +
        'Ejecute primero "npm run bd:usuarios-dev -- --confirmar".',
    );
    process.exit(1);
  }

  // 1. Areas de servicio adicionales para destino de salidas.
  console.log('1. Areas de servicio ...');
  const areas = [
    { nombre: 'Urgencias', tipo: 'urgencias' },
    { nombre: 'Consulta externa', tipo: 'consulta_externa' },
    { nombre: 'Hospitalización', tipo: 'hospitalizacion' },
  ];
  for (const a of areas) {
    await cliente.query(
      `insert into area_servicio (nombre, tipo_servicio, estado)
       select $1, $2, 'activo'
       where not exists (select 1 from area_servicio where nombre = $1)`,
      [a.nombre, a.tipo],
    );
  }
  console.log('   OK (3 areas aseguradas)');

  // Resolver registro sanitario vigente de cada producto para las recepciones.
  const rsVigente = {};
  const rrs = await cliente.query(
    `select distinct on (producto_codigo) producto_codigo, id
       from registro_sanitario where estado = 'vigente'
      order by producto_codigo, id`,
  );
  for (const f of rrs.rows) rsVigente[f.producto_codigo] = f.id;

  // Resolver proveedor Alfa.
  const provAlfa = await cliente.query(
    "select id from proveedor where numero_identificacion = '900100001'",
  );
  if (provAlfa.rowCount === 0) {
    console.error('No se encontro el proveedor Alfa. Ejecute "npm run bd:semilla".');
    process.exit(1);
  }
  const idProvAlfa = provAlfa.rows[0].id;

  // 2. Orden de pedido (si no existe ya).
  console.log('2. Orden de pedido ...');
  const ordenExiste = await cliente.query(
    "select 1 from documento where tipo = 'orden_pedido' and numero_factura is null limit 1",
  );
  if (ordenExiste.rowCount === 0) {
    await comoUsuario(cliente, idLider, { local: false });
    const rOrden = await cliente.query(
      'select public.crear_orden_pedido($1::jsonb, $2::jsonb) as c',
      [
        JSON.stringify({ proveedor_id: idProvAlfa }),
        JSON.stringify([
          { producto_codigo: 'PR-000088', cantidad_solicitada: 500 },
          { producto_codigo: 'PR-000118', cantidad_solicitada: 200 },
          { producto_codigo: 'PR-000212', cantidad_solicitada: 300 },
        ]),
      ],
    );
    const consecutivoOrden = rOrden.rows[0].c;
    await comoPostgres(cliente);
    console.log(`   OK -> ${consecutivoOrden}`);
  } else {
    console.log('   Ya existe; se omite.');
  }

  // 3. Recepcion principal: 7 lineas, 1 no conforme.
  console.log('3. Recepcion principal (7 lineas, 1 no conforme) ...');
  const recExiste = await cliente.query(
    "select 1 from documento where numero_factura = 'F-DEMO-001'",
  );
  if (recExiste.rowCount === 0) {
    await comoUsuario(cliente, idLider, { local: false });
    const rRec = await cliente.query(
      'select public.registrar_recepcion($1::jsonb, $2::jsonb) as c',
      [
        JSON.stringify({
          almacen_destino: '01',
          numero_factura: 'F-DEMO-001',
        }),
        JSON.stringify([
          {
            producto_codigo: 'PR-000088',
            lote: 'DEMO-A1',
            fecha_vencimiento: '2028-06-30',
            cantidad_recibida: 200,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: rsVigente['PR-000088'],
          },
          {
            producto_codigo: 'PR-000088',
            lote: 'DEMO-A2',
            fecha_vencimiento: '2029-01-15',
            cantidad_recibida: 150,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: rsVigente['PR-000088'],
          },
          {
            producto_codigo: 'PR-000118',
            lote: 'DEMO-B1',
            fecha_vencimiento: '2028-09-30',
            cantidad_recibida: 100,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: rsVigente['PR-000118'],
          },
          {
            producto_codigo: 'PR-000212',
            lote: 'DEMO-C1',
            fecha_vencimiento: '2031-04-01',
            cantidad_recibida: 200,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: rsVigente['PR-000212'],
          },
          {
            producto_codigo: 'PR-000347',
            lote: 'DEMO-D1',
            fecha_vencimiento: '2029-12-31',
            cantidad_recibida: 80,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: rsVigente['PR-000347'],
          },
          {
            producto_codigo: 'PR-000401',
            lote: 'DEMO-E1',
            cantidad_recibida: 500,
            cumple_administrativa: true,
            cumple_tecnica: true,
          },
          {
            producto_codigo: 'PR-000088',
            lote: 'DEMO-A3',
            fecha_vencimiento: '2028-06-30',
            cantidad_recibida: 50,
            cumple_administrativa: true,
            cumple_tecnica: false,
            observaciones:
              'Empaque primario con sello roto en tres unidades del lote. Se envia a cuarentena para evaluacion tecnica.',
            registro_sanitario_id: rsVigente['PR-000088'],
          },
        ]),
      ],
    );
    await comoPostgres(cliente);
    console.log(`   OK -> ${rRec.rows[0].c}`);
  } else {
    console.log('   Ya existe (F-DEMO-001); se omite.');
  }

  // 4. Recepcion con lotes de vencimiento proximo (1-2 meses).
  console.log('4. Recepcion con lotes proximos a vencer ...');
  const recProxExiste = await cliente.query(
    "select 1 from documento where numero_factura = 'F-DEMO-002'",
  );
  if (recProxExiste.rowCount === 0) {
    const hoy = new Date();
    const mes1 = new Date(hoy);
    mes1.setMonth(mes1.getMonth() + 1);
    const mes2 = new Date(hoy);
    mes2.setMonth(mes2.getMonth() + 2);
    const formatoFecha = (d) => d.toISOString().slice(0, 10);

    await comoUsuario(cliente, idLider, { local: false });
    const rRec2 = await cliente.query(
      'select public.registrar_recepcion($1::jsonb, $2::jsonb) as c',
      [
        JSON.stringify({
          almacen_destino: '01',
          numero_factura: 'F-DEMO-002',
        }),
        JSON.stringify([
          {
            producto_codigo: 'PR-000088',
            lote: 'DEMO-PROX1',
            fecha_vencimiento: formatoFecha(mes1),
            cantidad_recibida: 30,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: rsVigente['PR-000088'],
          },
          {
            producto_codigo: 'PR-000118',
            lote: 'DEMO-PROX2',
            fecha_vencimiento: formatoFecha(mes2),
            cantidad_recibida: 20,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: rsVigente['PR-000118'],
          },
        ]),
      ],
    );
    await comoPostgres(cliente);
    console.log(`   OK -> ${rRec2.rows[0].c}`);
  } else {
    console.log('   Ya existe (F-DEMO-002); se omite.');
  }

  // 5. Recepcion con un lote ya vencido.
  // registrar_recepcion no bloquea la recepcion de lotes vencidos: la regla 3 de CLAUDE.md
  // impide la dispensacion, distribucion o administracion, no la recepcion. Esto permite
  // recibir un lote cuya fecha de vencimiento ya paso y dejarlo con existencia para
  // demostrar que la pantalla de salidas bloquea su despacho.
  console.log('5. Recepcion con lote vencido ...');
  const recVencExiste = await cliente.query(
    "select 1 from documento where numero_factura = 'F-DEMO-003'",
  );
  if (recVencExiste.rowCount === 0) {
    const hoy = new Date();
    const hace7dias = new Date(hoy);
    hace7dias.setDate(hace7dias.getDate() - 7);
    const formatoFecha = (d) => d.toISOString().slice(0, 10);

    await comoUsuario(cliente, idLider, { local: false });
    const rRec3 = await cliente.query(
      'select public.registrar_recepcion($1::jsonb, $2::jsonb) as c',
      [
        JSON.stringify({
          almacen_destino: '01',
          numero_factura: 'F-DEMO-003',
        }),
        JSON.stringify([
          {
            producto_codigo: 'PR-000118',
            lote: 'DEMO-VENC1',
            fecha_vencimiento: formatoFecha(hace7dias),
            cantidad_recibida: 10,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: rsVigente['PR-000118'],
          },
        ]),
      ],
    );
    await comoPostgres(cliente);
    console.log(`   OK -> ${rRec3.rows[0].c}`);
  } else {
    console.log('   Ya existe (F-DEMO-003); se omite.');
  }

  // 6. Solicitud de baja en tramite (lote bloqueado para despacho).
  // La funcion solicitar_baja_o_ajuste existe desde el paso 4 de la construccion y el
  // banco de pruebas la ejercita en R13. La pantalla de M09 no esta construida, pero
  // la funcion si, y es suficiente para crear el estado.
  console.log('6. Solicitud de baja en tramite ...');
  const solExiste = await cliente.query(
    "select 1 from solicitud_aprobacion where estado = 'pendiente' limit 1",
  );
  if (solExiste.rowCount === 0) {
    await comoUsuario(cliente, idLider, { local: false });
    const rSol = await cliente.query(
      'select public.solicitar_baja_o_ajuste($1::jsonb) as c',
      [
        JSON.stringify({
          tipo: 'baja_deterioro',
          producto_codigo: 'PR-000088',
          lote: 'DEMO-A2',
          almacen_codigo: '01',
          cantidad: 10,
          motivo:
            'Lote con empaque primario deteriorado por humedad detectada en la inspeccion ' +
            'periodica del almacen; se solicita baja conforme al procedimiento de calidad vigente.',
        }),
      ],
    );
    await comoPostgres(cliente);
    console.log(`   OK -> ${rSol.rows[0].c}`);
  } else {
    console.log('   Ya existe una solicitud pendiente; se omite.');
  }

  // ---------------------------------------------------------------------------
  // Verificacion final: los cuatro estados que el propietario solicito.
  // ---------------------------------------------------------------------------
  console.log('\n--- Verificacion de estados ---\n');

  const faltantes = [];

  // 1. Inventario despachable en el almacen general.
  const rDesp = await cliente.query(
    `select count(*) as n
       from vw_saldo s
       join almacen a on a.codigo = s.almacen_codigo
      where a.tipo = 'general' and s.saldo > 0`,
  );
  if (Number(rDesp.rows[0].n) > 0) {
    console.log('  [OK] Inventario despachable en almacen general.');
  } else {
    console.log('  [!!] Inventario despachable en almacen general: NO ENCONTRADO.');
    faltantes.push('inventario despachable en almacen general');
  }

  // 2. Al menos un lote vencido con existencia.
  const rVenc = await cliente.query(
    `select count(*) as n
       from vw_saldo s
       join almacen a on a.codigo = s.almacen_codigo
      where s.fecha_vencimiento <= (select hoy_institucional())
        and s.saldo > 0
        and a.tipo = 'general'`,
  );
  if (Number(rVenc.rows[0].n) > 0) {
    console.log('  [OK] Al menos un lote vencido con existencia.');
  } else {
    console.log('  [!!] Lote vencido con existencia: NO ENCONTRADO.');
    faltantes.push('lote vencido con existencia en almacen general');
  }

  // 3. Al menos un lote en cuarentena.
  const rCuar = await cliente.query(
    `select count(*) as n
       from vw_saldo s
       join almacen a on a.codigo = s.almacen_codigo
      where a.tipo = 'cuarentena' and s.saldo > 0`,
  );
  if (Number(rCuar.rows[0].n) > 0) {
    console.log('  [OK] Al menos un lote en cuarentena.');
  } else {
    console.log('  [!!] Lote en cuarentena: NO ENCONTRADO.');
    faltantes.push('lote en cuarentena con existencia');
  }

  // 4. Al menos un lote con solicitud de baja o ajuste en tramite.
  const rSolV = await cliente.query(
    "select count(*) as n from solicitud_aprobacion where estado = 'pendiente'",
  );
  if (Number(rSolV.rows[0].n) > 0) {
    console.log('  [OK] Al menos un lote con solicitud de baja/ajuste en tramite.');
  } else {
    console.log('  [!!] Solicitud de baja/ajuste en tramite: NO ENCONTRADA.');
    faltantes.push('solicitud de baja/ajuste en tramite');
  }

  // Resumen.
  console.log('');
  if (faltantes.length === 0) {
    console.log('Datos de demostracion listos. Los cuatro estados verificados.\n');
    console.log(
      'Almacen central: lotes normales, lotes proximos a vencer, un lote vencido,\n' +
        'un lote en cuarentena y un lote con solicitud de baja en tramite.\n' +
        'Areas de destino: Urgencias, Consulta externa, Hospitalizacion.\n' +
        'Puede iniciar la pantalla de salidas.',
    );
  } else {
    console.error('FALTAN ESTADOS:');
    for (const f of faltantes) console.error(`  - ${f}`);
    process.exit(1);
  }
} finally {
  await cliente.end();
}
