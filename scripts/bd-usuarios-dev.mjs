// Aprovisiona los PERFILES de los usuarios de prueba para desarrollo y demostracion.
//
// SOLO DESARROLLO. En el despliegue de un cliente real los usuarios se crean en la puesta en
// marcha, como indica docs/11_despliegue_y_operacion.md; este script no se ejecuta alli.
//
// POR QUE EXISTE. El sistema no gestiona contrasenas: la autenticacion la provee Supabase Auth,
// un servicio aparte de la base de datos. En consecuencia, el perfil de la aplicacion (la fila de
// la tabla usuario) solo tiene sentido enlazado por identificador a una cuenta de auth.users que
// debe existir antes. Crear esa cuenta con contrasena utilizable es tarea del servicio de
// autenticacion, no de una escritura SQL: por eso el alta es de dos pasos (docs/11).
//
//   PASO 1 (manual, en el panel de Supabase). Authentication, Users, Add user, Create new user:
//           escriba el correo de cada usuario de la lista de abajo, asigne una contrasena y marque
//           "Auto Confirm User" para que la cuenta quede confirmada y pueda iniciar sesion.
//   PASO 2 (este script). Busca cada cuenta por su correo en auth.users y crea o actualiza el
//           perfil de la aplicacion y sus almacenes asignados. No toca contrasenas ni auth.users.
//
// Es idempotente: reaplicarlo deja el mismo estado. Las cuentas que todavia no existan en
// auth.users se informan al final con la instruccion para crearlas, sin interrumpir a las demas.
//
// CINCO PERFILES, UNO POR ROL (asunto P51, orden 18B). Ademas designa en la configuracion
// institucional al tecnico y al biomedico como firmantes del acta de recepcion, si la fila de
// configuracion existe (la siembra completa la trae; la minima no).
//
// CAMBIO OBLIGATORIO DE CONTRASENA (migracion 0048). Todo perfil nuevo nace con la marca que obliga
// a cambiar la contrasena en el primer ingreso. En desarrollo eso estorbaria cada reinicio, de modo
// que este script la RETIRA por omision mediante interno.fijar_cambio_contrasena, que es la unica
// via de escritura de esa marca para el dueno de la base. Con --exigir-cambio-contrasena la deja
// puesta en los cinco perfiles, para recorrer el primer ingreso. La funcion vive en la capa de
// funciones: corra antes bd:aplicar-seguridad.

import { conectar, iniciarInforme } from './_bd-util.mjs';

// Usuarios de prueba. Los correos del dominio .dev dejan claro que no son cuentas reales. Los
// almacenes son los que siembra supabase/semillas/prueba/0005 (01 central, 02 laboratorio, 03
// cuarentena). El tecnico tiene los tres porque decide las liberaciones de cuarentena; el biomedico
// solo el central, donde se reciben los equipos.
// El superadministrador se deja SIN almacenes: su perfil ve todos los activos por diseno, de modo
// que el selector de almacen muestra los tres. El auxiliar tiene uno solo, para comprobar que el
// selector queda fijo y sin menu cuando hay un unico almacen. El lider tiene dos, para ver el menu.
const USUARIOS = [
  {
    correo: 'super@medirix.dev',
    nombre_completo: 'Superadministrador de prueba',
    cargo: 'Administrador del sistema',
    rol: 'superadministrador',
    almacenes: [],
  },
  {
    correo: 'lider@medirix.dev',
    nombre_completo: 'Lider de almacen de prueba',
    cargo: 'Lider de almacen',
    rol: 'lider_almacen',
    almacenes: ['01', '02'],
  },
  {
    correo: 'aux@medirix.dev',
    nombre_completo: 'Auxiliar de almacen de prueba',
    cargo: 'Auxiliar de almacen',
    rol: 'auxiliar_almacen',
    almacenes: ['01'],
  },
  {
    correo: 'tecnico@medirix.dev',
    nombre_completo: 'Responsable tecnico de prueba',
    cargo: 'Quimico farmaceutico',
    rol: 'responsable_tecnico',
    almacenes: ['01', '02', '03'],
    firmante: 'firmante_responsable_tecnico_id',
  },
  {
    correo: 'biomedico@medirix.dev',
    nombre_completo: 'Lider biomedico de prueba',
    cargo: 'Ingeniero biomedico',
    rol: 'lider_biomedico',
    almacenes: ['01'],
    firmante: 'firmante_lider_biomedico_id',
  },
];

const EXIGIR_CAMBIO = process.argv.includes('--exigir-cambio-contrasena');

// Informe de la corrida (asunto P41). Con --informe <ruta>, todo lo que este guion imprime se
// escribe ademas en ese archivo, sin tuberia de por medio y sin tocar el aviso de la contrasena.
// Se invoca ANTES de cualquier salida para que el archivo no empiece a la mitad.
iniciarInforme();

if (!process.argv.includes('--confirmar')) {
  console.error(
    'Aprovisiona perfiles de usuarios de prueba. Solo desarrollo.\n' +
      'Antes de ejecutarlo, cree las cuentas de acceso en el panel de Supabase\n' +
      '(Authentication, Users, Add user, con Auto Confirm) para estos correos:\n' +
      USUARIOS.map((u) => `  - ${u.correo}  (${u.rol})`).join('\n') +
      '\n\nLuego ejecute: npm run bd:usuarios-dev -- --confirmar\n' +
      'Agregue --exigir-cambio-contrasena para dejar puesta la marca de primer ingreso.\n' +
      'Requiere bd:aplicar-seguridad ya corrido (usa interno.fijar_cambio_contrasena).',
  );
  process.exit(1);
}

const cliente = await conectar({ exigirDesarrollo: true });
const faltantes = [];
const firmantes = {};
try {
  const almacenesExistentes = new Set(
    (await cliente.query('select codigo from almacen')).rows.map((f) => f.codigo),
  );
  for (const u of USUARIOS) {
    const cuenta = await cliente.query('select id from auth.users where email = $1', [
      u.correo,
    ]);
    if (cuenta.rowCount === 0) {
      faltantes.push(u);
      console.log(
        `Omitido ${u.correo}: todavia no existe la cuenta de acceso en auth.users.`,
      );
      continue;
    }
    const id = cuenta.rows[0].id;

    await cliente.query('begin');
    try {
      // Crea o actualiza el perfil. El correo es unico; si la cuenta ya tenia perfil, se refresca
      // nombre, cargo, rol y se reactiva, sin tocar ultimo_ingreso ni creado_en.
      await cliente.query(
        `insert into usuario (id, correo, nombre_completo, cargo, rol, estado)
           values ($1, $2, $3, $4, $5, 'activo')
         on conflict (id) do update set
           correo = excluded.correo,
           nombre_completo = excluded.nombre_completo,
           cargo = excluded.cargo,
           rol = excluded.rol,
           estado = 'activo'`,
        [id, u.correo, u.nombre_completo, u.cargo, u.rol],
      );

      // Deja la asignacion de almacenes exactamente como la lista: borra las que sobren y agrega
      // las que falten. Asi el script es la fuente unica del estado, tambien al reaplicarlo.
      await cliente.query('delete from usuario_almacen where usuario_id = $1', [id]);
      // Con la siembra minima no hay almacenes: se asignan los que existan y se avisa del resto,
      // en lugar de fallar con 23503 a mitad del aprovisionamiento.
      const ausentes = u.almacenes.filter((c) => !almacenesExistentes.has(c));
      if (ausentes.length > 0) {
        console.log(
          `  Aviso ${u.correo}: no existen los almacenes ${ausentes.join(', ')}; se omiten.`,
        );
      }
      for (const codigo of u.almacenes.filter((c) => almacenesExistentes.has(c))) {
        await cliente.query(
          'insert into usuario_almacen (usuario_id, almacen_codigo) values ($1, $2)',
          [id, codigo],
        );
      }

      await cliente.query('select interno.fijar_cambio_contrasena($1, $2)', [
        id,
        EXIGIR_CAMBIO,
      ]);
      if (u.firmante) firmantes[u.firmante] = id;

      await cliente.query('commit');
      const detalleAlmacenes = u.almacenes.length
        ? u.almacenes.join(', ')
        : 'todos (superadmin)';
      console.log(`OK ${u.correo} -> ${u.rol}, almacenes: ${detalleAlmacenes}`);
    } catch (error) {
      await cliente.query('rollback');
      console.log(`FALLO ${u.correo}`);
      throw error;
    }
  }

  // Designacion de firmantes del acta de recepcion. Solo si la configuracion existe: la crea la
  // siembra completa o el superadministrador desde la pantalla, nunca este script.
  const columnas = Object.keys(firmantes);
  if (columnas.length > 0) {
    const asignaciones = columnas.map((c, i) => `${c} = ${i + 1}`).join(', ');
    const r = await cliente.query(
      `update configuracion_institucion set ${asignaciones} where id = 1`,
      columnas.map((c) => firmantes[c]),
    );
    console.log(
      r.rowCount === 1
        ? `Firmantes del acta designados: ${columnas.join(', ')}.`
        : 'Sin configuracion institucional (siembra minima): no se designaron firmantes.',
    );
  }
  console.log(
    EXIGIR_CAMBIO
      ? 'Marca de cambio de contrasena PUESTA: cada perfil la cambiara en su primer ingreso.'
      : 'Marca de cambio de contrasena retirada en los perfiles de desarrollo.',
  );

  const provistos = USUARIOS.length - faltantes.length;
  console.log(`\n${provistos} de ${USUARIOS.length} perfil(es) aprovisionado(s).`);
  if (faltantes.length > 0) {
    console.log(
      '\nFaltan cuentas de acceso. Creelas en el panel de Supabase (Authentication, Users,\n' +
        'Add user, con Auto Confirm) para estos correos y vuelva a ejecutar este comando:\n' +
        faltantes.map((u) => `  - ${u.correo}`).join('\n'),
    );
  }
} finally {
  await cliente.end();
}
