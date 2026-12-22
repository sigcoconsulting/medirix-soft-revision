// Pruebas del Paso 4 contra la base de datos real, ejecutadas como lo haria cualquiera que
// tomara la clave publica del navegador: conectado a la base y hablando directamente con ella,
// sin pasar por la interfaz. El objetivo es demostrar que las barreras (politicas de seguridad y
// funciones de reglas) rechazan lo que deben rechazar y aceptan lo que deben aceptar.
//
// Como se simula un usuario de la aplicacion. PostgREST atiende a los usuarios con el rol de
// base de datos "authenticated" y publica la identidad del usuario en el ajuste de sesion
// request.jwt.claims, de donde auth.uid() toma el identificador. Aqui se reproduce lo mismo
// dentro de una transaccion: se fija request.jwt.claims con el identificador del usuario de
// prueba y se hace "set role authenticated". A partir de ese punto la conexion queda sujeta a la
// RLS igual que el navegador, y las funciones SECURITY DEFINER corren como su dueno (postgres),
// que es lo que les permite escribir en el kardex. Para volver a preparar datos se hace
// "reset role" y se recupera el rol privilegiado.
//
// Cada prueba corre en su propia transaccion que SIEMPRE se revierte, de modo que el banco de
// pruebas no deja datos escritos. Desde la migracion 0017 la numeracion es un contador
// transaccional (ya no una secuencia), de modo que una transaccion revertida tampoco consume
// numeracion: no quedan ni numeros quemados. La unica prueba que llega a confirmar (la de
// concurrencia) limpia detras de si las filas que grabo y deja la base como la encontro.
//
// Requisito previo: la base debe estar migrada (bd:migrar), sembrada con datos de prueba
// (bd:semilla, que incluye la semilla 0005) y con la seguridad del Paso 4 aplicada
// (bd:aplicar-seguridad). Este script crea por su cuenta los usuarios de prueba que necesita,
// porque la semilla no crea usuarios (se enlazan a Supabase Auth en la puesta en marcha).

import pg from 'pg';
import {
  configuracionConexion,
  evaluarSello,
  alcanceDeLaSiembra,
  exigirBaseDeDesarrollo,
  iniciarInforme,
  comoUsuario as _comoUsuarioUtil,
  comoPostgres as _comoPostgresUtil,
} from './_bd-util.mjs';
import {
  funcionesAbiertasDeMas,
  describirViolaciones,
} from './_verificar-cierre-funciones.mjs';
import {
  vistasExpuestasDeMas,
  describirViolacionesVistas,
  VISTAS_LECTURA_AUTORIZADAS,
} from './_verificar-vistas.mjs';
import {
  revisarParametrosExigidos,
  describirParametrosFaltantes,
} from './_verificar-parametros.mjs';
import {
  REGISTRO_MIGRACIONES,
  revisarHuellasDeMigraciones,
} from './_verificar-migraciones.mjs';
import { verificarAplicabilidad } from './_aplicabilidad-sql.mjs';

// Informe de la corrida (asunto P41). Con --informe <ruta>, todo lo que este guion imprime se
// escribe ademas en ese archivo, sin tuberia de por medio y sin tocar el aviso de la contrasena.
// Se invoca ANTES de cualquier salida para que el archivo no empiece a la mitad.
iniciarInforme();

// -----------------------------------------------------------------------------------------
// Identificadores de los usuarios de prueba. Son UUID fijos para poder referirlos con claridad.
// -----------------------------------------------------------------------------------------
const U = {
  aux: '11111111-1111-1111-1111-111111111111', // auxiliar_almacen, asignado a 01 y 02
  lider: '22222222-2222-2222-2222-222222222222', // lider_almacen, asignado a 01, 02 y 03
  tecnico: '33333333-3333-3333-3333-333333333333', // responsable_tecnico, asignado a 01, 02 y 03
  super: '44444444-4444-4444-4444-444444444444', // superadministrador
  ajeno: '55555555-5555-5555-5555-555555555555', // auxiliar_almacen, asignado SOLO a 02
  conc: '66666666-6666-6666-6666-666666666666', // lider_almacen, para la prueba de concurrencia
};

const AREA_PRUEBA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

const MOTIVO_LARGO =
  'Lote con empaque primario deteriorado por humedad detectada en la inspeccion periodica del ' +
  'almacen; se solicita baja conforme al procedimiento de calidad vigente.'; // > 120 caracteres

let pasaron = 0;
let fallaron = 0;
let secuenciaDoc = 0;

function primeraLinea(texto) {
  return String(texto).split('\n')[0];
}

function marcar(ok, etiqueta, detalle) {
  if (ok) {
    pasaron += 1;
    console.log(`[OK] ${etiqueta}\n     ${detalle}`);
  } else {
    fallaron += 1;
    console.log(`[FALLO] ${etiqueta}\n        ${detalle}`);
  }
}

// -----------------------------------------------------------------------------------------
// Primitivas de sesion y de preparacion, todas sobre el cliente principal.
// La sesion simulada vive en _bd-util.mjs para que bd:demo use el mismo mecanismo. Aqui se
// pasan sin opciones (local=true por omision), porque cada prueba corre en una transaccion
// que se revierte.
// -----------------------------------------------------------------------------------------
async function comoUsuario(cli, id) {
  await _comoUsuarioUtil(cli, id);
}

async function comoPostgres(cli) {
  await _comoPostgresUtil(cli);
}

// Crea los usuarios de prueba (auth.users + perfil + asignacion de almacenes). Se ejecuta como
// postgres dentro de la transaccion de cada prueba y se revierte con ella.
async function sembrarUsuarios(cli) {
  await cli.query(
    `insert into auth.users (id, email) values
       ($1,'aux@prueba.medirix'), ($2,'lider@prueba.medirix'), ($3,'tecnico@prueba.medirix'),
       ($4,'super@prueba.medirix'), ($5,'ajeno@prueba.medirix')`,
    [U.aux, U.lider, U.tecnico, U.super, U.ajeno],
  );
  await cli.query(
    `insert into usuario (id, correo, nombre_completo, rol) values
       ($1,'aux@prueba.medirix','Auxiliar de prueba','auxiliar_almacen'),
       ($2,'lider@prueba.medirix','Lider de prueba','lider_almacen'),
       ($3,'tecnico@prueba.medirix','Tecnico de prueba','responsable_tecnico'),
       ($4,'super@prueba.medirix','Super de prueba','superadministrador'),
       ($5,'ajeno@prueba.medirix','Ajeno de prueba','auxiliar_almacen')`,
    [U.aux, U.lider, U.tecnico, U.super, U.ajeno],
  );
  await cli.query(
    `insert into usuario_almacen (usuario_id, almacen_codigo) values
       ($1,'01'), ($1,'02'),
       ($2,'01'), ($2,'02'), ($2,'03'),
       ($3,'01'), ($3,'02'), ($3,'03'),
       ($4,'02')`,
    [U.aux, U.lider, U.tecnico, U.ajeno],
  );
  await cli.query(
    `insert into area_servicio (id, nombre, tipo_servicio, estado)
     values ($1, 'Urgencias de prueba', 'urgencias', 'activo')`,
    [AREA_PRUEBA],
  );
}

// Devuelve un id de unidad de medida POR CADA tipo: { base, comercial, normativa }. Es
// imprescindible para armar datos de prueba de producto validos: desde la migracion 0012 el
// producto tiene tres claves foraneas compuestas contra unidad_medida(id, tipo), de modo que
// unidad_base_id debe apuntar a una unidad de tipo 'base', presentacion_comercial_id a una de
// tipo 'comercial' y unidad_medida_normativa_id a una de tipo 'normativa'. Reutilizar un mismo
// id para los tres (como se hacia antes) viola la FK compuesta fk_producto_presentacion_comercial
// cuando ese id resulta ser de tipo 'base'. La semilla 0001 garantiza que existen los tres tipos.
async function unidadesPorTipo(cli) {
  const r = await cli.query(
    `select distinct on (tipo) tipo, id
       from unidad_medida
      where tipo in ('base','comercial','normativa')
      order by tipo, id`,
  );
  const porTipo = Object.fromEntries(r.rows.map((f) => [f.tipo, f.id]));
  return {
    base: porTipo.base,
    comercial: porTipo.comercial,
    normativa: porTipo.normativa,
  };
}

// Unidades de medida por tipo, resueltas una sola vez al inicio del banco. Las usa
// crearProductoAislado para las tres columnas de unidad del producto.
let UM = { base: null, comercial: null, normativa: null };

// Primer valor del enumerado condicion_conservacion, leido de la base al inicio del banco.
let CONDICION_CONSERVACION_DEFECTO = null;

// Contador de productos aislados para generar codigos unicos (rango PR-9xxxxx).
let secuenciaProductoAislado = 0;

// Crea un producto de prueba exclusivo de una prueba, para que lote_propuesto_fefo solo vea los
// lotes que la prueba creo. El producto se inserta como postgres dentro de la transaccion de la
// prueba (que siempre se revierte). Devuelve el codigo_interno generado.
async function crearProductoAislado(cli) {
  secuenciaProductoAislado += 1;
  const codigo = `PR-9${String(secuenciaProductoAislado).padStart(5, '0')}`;
  await cli.query(
    `insert into producto
       (codigo_interno, descripcion, categoria, fabricante,
        marca, clase_riesgo, vida_util,
        unidad_base_id, presentacion_comercial_id, factor_conversion,
        condicion_conservacion)
     values ($1, 'Producto aislado de prueba', 'dispositivo_medico', 'Fabricante prueba',
             'Marca prueba', 'IIa', '3 anos',
             $2, $3, 1, $4::condicion_conservacion)`,
    [codigo, UM.base, UM.comercial, CONDICION_CONSERVACION_DEFECTO],
  );
  return codigo;
}

// Crea un ALMACEN exclusivo de una prueba, y asigna el almacen a los usuarios de prueba.
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (toma de inventario fisico, M10). Nace de la
// restriccion 6 del banco anotada en CLAUDE.md -una prueba que depende de datos que no creo ella
// misma no es una prueba- aplicada a un caso nuevo: la FOTOGRAFIA de una toma abarca TODOS los
// baldes del almacen, no los de un producto. De modo que crearProductoAislado, que basta para las
// pruebas de FEFO, saldo y vencimiento, NO alcanza aqui: una toma del almacen 01 arrastraria consigo
// cuanto haya sembrado la semilla, bd:demo o el recorrido manual del propietario. Con bd:demo
// cargado eso incluye una solicitud de baja PENDIENTE sobre el lote DEMO-A2, y el grabado de
// cualquier toma del 01 se rechazaria con MDBLQ (decision D4): el bloque M10 entero daria rojo sin
// que nada estuviera mal en el producto.
//
// El almacen se crea como postgres dentro de la transaccion de la prueba, que SIEMPRE se revierte, y
// por omision se asigna a los tres usuarios que operan en las pruebas. NO se asigna a U.ajeno, que
// es precisamente el usuario con el que se comprueba que sin el almacen asignado no se opera la
// toma, y el superadministrador no necesita asignacion porque almacen_asignado se la concede por su
// rol. Con { asignar: false } el almacen nace SIN asignar a nadie, que es lo que necesita M10-21
// para comprobar que la facultad de cerrar no alcanza sin el almacen. Se devuelve el codigo.
//
// EL CODIGO SE BUSCA LIBRE EN LA PROPIA TABLA, Y NO SE INVENTA.
//
// NOTA DE IMPLEMENTACION. 2026-11-19. Paso 15. La primera version de este ayudante generaba codigos
// como 'A01' con un contador, y eso dejo 24 de 179 pruebas en rojo: la tabla almacen tiene desde la
// migracion 0005 la restriccion chk_almacen_codigo_dos_digitos, check (codigo ~ '^[0-9]{2}$'), de
// modo que un codigo con letra no es un codigo de almacen. La barrera de la base funciono y el
// defecto era de la prueba, que fallaba en su propia siembra y por tanto no llegaba a probar la
// regla que venia a probar. La restriccion esta demostrada desde el Paso 8 por la prueba P8-5, y las
// pruebas de ese paso ya usaban codigos validos ('66', '88'); este ayudante no lo miro.
//
// POR QUE SE BUSCA Y NO SE CABLEA UNO. Un codigo fijo chocaria con el que ya tenga la base, y el
// banco debe dar el MISMO conteo sobre una base recien reconstruida, sobre una con bd:demo y sobre
// una con los datos de pasos anteriores (restriccion 6 del motor). La busqueda se hace DENTRO de la
// transaccion de la prueba y contra la tabla viva, de modo que ve exactamente los almacenes que
// existen en ese instante -los de la semilla, los de bd:demo, los que haya dejado el recorrido
// manual y los que esta misma prueba acabe de crear, porque su propia insercion ya es visible- y
// devuelve el primero libre.
//
// EL ESPACIO NO SE PUEDE AGOTAR, y conviene dejar escrito por que. Son cien codigos, '00' a '99'.
// Cada prueba corre en una transaccion que SIEMPRE se revierte, de modo que los almacenes que crea
// desaparecen al terminar y no se acumulan de una prueba a la siguiente: en cualquier instante la
// tabla tiene los tres o cuatro de la semilla mas, como maximo, los uno o dos que la prueba en curso
// haya creado. Aun asi, si no hubiera ninguno libre la funcion se detiene diciendolo, porque un
// codigo indefinido produciria un error en otro sitio y mandaria a buscar la causa al lugar
// equivocado.
async function crearAlmacenAislado(cli, tipo = 'general', opciones = {}) {
  const { asignar = true } = opciones;
  const libre = await cli.query(
    `select lpad(g::text, 2, '0') as codigo
       from generate_series(0, 99) g
      where not exists (
        select 1 from almacen a where a.codigo = lpad(g::text, 2, '0')
      )
      order by g
      limit 1`,
  );
  if (libre.rowCount !== 1) {
    throw new Error(
      'no quedan codigos de almacen libres de dos digitos (00 a 99) para crear el almacen aislado ' +
        'de esta prueba; revise si algo esta dejando almacenes sin revertir',
    );
  }
  const codigo = libre.rows[0].codigo;
  await cli.query(
    `insert into almacen (codigo, nombre, tipo, estado)
     values ($1, 'Almacen aislado de prueba ' || $1, $2::tipo_almacen, 'activo')`,
    [codigo, tipo],
  );
  if (asignar) {
    await cli.query(
      `insert into usuario_almacen (usuario_id, almacen_codigo)
       values ($1, $4), ($2, $4), ($3, $4)`,
      [U.aux, U.lider, U.tecnico, codigo],
    );
  }
  return codigo;
}

// Crea un registro sanitario vigente para un producto aislado. Necesario cuando la prueba
// invoca registrar_recepcion, que exige registro sanitario para toda categoria salvo insumo.
async function crearRegistroAislado(cli, productoCodigo) {
  const r = await cli.query(
    `insert into registro_sanitario (producto_codigo, numero, estado, fecha_vencimiento)
     values ($1, 'RS-' || $1, 'vigente', '2030-01-01')
     returning id`,
    [productoCodigo],
  );
  return r.rows[0].id;
}

// Inserta existencia directa en un balde (producto, lote, almacen) como postgres, creando un
// documento de recepcion y su movimiento de entrada. Sirve de base para probar salidas,
// traslados, bajas y tomas sin depender de otra funcion.
async function sembrarStock(cli, producto, lote, almacen, cantidad, vencimiento) {
  secuenciaDoc += 1;
  const doc = `PRUEBA-STOCK-${secuenciaDoc}`;
  await cli.query(
    `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, usuario_id)
     values ($1,'recepcion','F-PRUEBA',$2,'cerrada',$3)`,
    [doc, almacen, U.lider],
  );
  await cli.query(
    `insert into movimiento_kardex
       (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
        signo, cantidad, clase, usuario_id)
     values ($1,$2,$3,$4,$5,'entrada',$6,'recepcion',$7)`,
    [doc, producto, lote, vencimiento, almacen, cantidad, U.lider],
  );
  return doc;
}

// Fija la zona horaria institucional DENTRO de la transaccion de la prueba (que siempre se
// revierte) y GARANTIZA que la fila exista, devolviendo la zona fijada.
//
// NOTA DE IMPLEMENTACION. 2026-11-09. Este ayudante nace de un sintoma ambiguo que costo tiempo de
// diagnostico. Las pruebas P27 fijaban la zona con `update parametro set valor = ... where clave =
// 'zona_horaria'`. Un UPDATE que no encuentra la fila NO ES UN ERROR en SQL: afecta cero filas, no
// dispara ningun trigger de fila y no devuelve nada. De modo que cuando la fila del parametro
// faltaba en la base -el defecto del 2026-11-09-, las pruebas no decian "falta el parametro":
// decian que un nombre de zona inexistente "fue rechazado con ningun error" y que el valor quedo
// guardado como "undefined", que apunta a un trigger averiado y no a un dato ausente. El sintoma
// senalaba al lugar equivocado.
//
// Con el upsert la prueba establece su propia precondicion en lugar de heredarla del ambiente, y
// si por cualquier motivo no pudiera establecerla, lo dice con esas palabras. No se afloja nada:
// que el parametro exista en la base REAL lo sigue exigiendo la prueba P27-5, que es su sitio. Cada
// prueba comprueba una cosa y su fallo apunta a una sola causa.
async function fijarZonaHoraria(cli, zona) {
  const r = await cli.query(
    `insert into parametro (clave, valor, tipo, descripcion)
     values ('zona_horaria', $1, 'texto', 'Zona horaria de la institucion (prueba)')
     on conflict (clave) do update set valor = excluded.valor
     returning valor`,
    [zona],
  );
  if (r.rowCount !== 1) {
    throw new Error(
      `no se pudo fijar la zona horaria de la prueba en "${zona}": el upsert sobre parametro ` +
        `afecto ${r.rowCount} filas`,
    );
  }
  return r.rows[0].valor;
}

// Registros sanitarios de los productos de prueba, por codigo de producto.
//
// NOTA DE IMPLEMENTACION. 2026-11-02. Paso 10 (recepcion, M05). Desde este paso registrar_recepcion
// exige que cada linea diga CUAL registro sanitario ampara el lote recibido -obligatorio en toda
// categoria salvo insumo- y que ese registro pertenezca al producto de la linea. En consecuencia,
// toda prueba que reciba mercancia tiene que aportarlo. El identificador no se puede cablear:
// registro_sanitario.id es una identidad generada y toma valores distintos en cada base recien
// construida. Se resuelve una sola vez contra la semilla 0005, antes de la primera prueba, y se
// reparte por codigo de producto. Adaptar las pruebas existentes a una regla nueva no es debilitar
// ninguna: la barrera que agrega el Paso 10 se prueba aparte, en su propio bloque.
const RS = {};
async function resolverRegistrosSanitarios(cliente) {
  const r = await cliente.query(
    `select distinct on (producto_codigo) producto_codigo, id
       from registro_sanitario
      where estado = 'vigente'
      order by producto_codigo, id`,
  );
  for (const f of r.rows) RS[f.producto_codigo] = f.id;
  if (!RS['PR-000088']) {
    console.error(
      '\nLas pruebas NO se ejecutan: no existe un registro sanitario vigente para PR-000088, el\n' +
        'producto con el que se arman casi todas las recepciones de este banco. Los carga la semilla\n' +
        'de datos de prueba (archivo 0005). Ejecute "npm run bd:semilla" y vuelva a intentar.',
    );
    process.exit(1);
  }
}

async function saldo(cli, producto, lote, almacen) {
  const r = await cli.query('select public.saldo_de($1,$2,$3) as s', [
    producto,
    lote,
    almacen,
  ]);
  return Number(r.rows[0].s);
}

// -----------------------------------------------------------------------------------------
// Kardex generado para las pruebas del Paso 11 (M06).
// -----------------------------------------------------------------------------------------
// NOTA DE IMPLEMENTACION. 2026-11-03. Paso 11 (kardex, M06). Propuesta por Claude; responde a la
// instruccion expresa del propietario de comprobar el saldo de la vista "contra la suma de cincuenta
// o mas movimientos generados al azar, incluidos entradas, salidas y traslados". No forma parte del
// contrato original; se anota aqui de forma autosuficiente porque la conversacion que la origino se
// borra al cerrar el paso.
//
// EL AZAR ES DETERMINISTA, Y NO ES UNA CONTRADICCION. Se usa un generador congruencial con semilla
// fija en lugar de Math.random a proposito: una prueba que falla una vez de cada diez y pasa las
// otras nueve no sirve de nada, porque nadie puede reproducir el fallo y la tentacion es declararlo
// "intermitente" y seguir adelante. Con semilla fija la secuencia es igual de irregular -que es lo
// que hace interesante el caso, porque mezcla baldes, signos y dias sin un patron que el codigo de
// la vista pudiera favorecer- y a la vez identica en cada ejecucion y en cada maquina.
function generadorDeterminista(semilla) {
  let estado = semilla >>> 0;
  // Math.imul multiplica en 32 bits exactos. Con el operador * el producto excederia los 53 bits que
  // un numero de JavaScript representa sin perdida y la secuencia dejaria de ser la misma.
  return () => {
    estado = (Math.imul(estado, 1103515245) + 12345) >>> 0;
    return estado / 4294967296;
  };
}

// Parametros del kardex de prueba. Los lotes llevan prefijo M06 para no cruzarse con los de la
// semilla de datos de prueba ni con los de las pruebas de los pasos anteriores: toda consulta de
// este bloque se acota a estos lotes, de modo que el banco mide SU conjunto y no el estado heredado
// de la base.
//
// La hora es el MEDIODIA a proposito. saldo_a_fecha compara fecha_hora::date contra el corte usando
// la zona horaria de la sesion; una marca al mediodia no puede caer en el dia vecino por una
// diferencia de zona, cosa que una marca a medianoche si haria.
const M06 = {
  producto: 'PR-000088',
  lotes: ['M06L1', 'M06L2'],
  almacenes: ['01', '02'],
  vencimiento: { M06L1: '2028-03-31', M06L2: '2028-09-30' },
  diaCero: '2026-09-01',
  horaBase: 12,
};

// Genera un kardex de prueba: una lista plana de movimientos en el orden exacto en que se van a
// insertar, con entradas, salidas y traslados repartidos entre cuatro baldes (dos lotes por dos
// almacenes). Devuelve tambien las cabeceras de documento que esos movimientos necesitan.
//
// NINGUN SALDO GENERADO ES NEGATIVO. Antes de emitir una salida se consulta el saldo corriente del
// balde y la cantidad se acota a lo disponible; un balde en cero solo puede recibir. No es una
// comodidad: la regla innegociable 8 prohibe el saldo negativo, y un conjunto de prueba que lo
// produjera estaria midiendo la vista contra un estado que el sistema no admite en ninguna parte.
function generarKardexDePrueba(cantidadMinima) {
  const azar = generadorDeterminista(20261103);
  const clave = (lote, almacen) => `${lote}|${almacen}`;
  const saldos = new Map();
  for (const l of M06.lotes) {
    for (const a of M06.almacenes) saldos.set(clave(l, a), 0);
  }
  const elegir = (lista) => lista[Math.floor(azar() * lista.length)];
  const movimientos = [];
  const documentos = [];
  let dia = 0;
  let hora = 0;
  let grupo = 0;
  while (movimientos.length < cantidadMinima) {
    grupo += 1;
    const consecutivo = `M06-GEN-${String(grupo).padStart(3, '0')}`;
    const lote = elegir(M06.lotes);
    const almacen = elegir(M06.almacenes);
    const disponible = saldos.get(clave(lote, almacen));
    const dado = azar();
    const anotar = (alm, signo, cantidad, clase) => {
      const k = clave(lote, alm);
      saldos.set(k, saldos.get(k) + (signo === 'entrada' ? cantidad : -cantidad));
      movimientos.push({
        documento: consecutivo,
        dia,
        hora,
        lote,
        almacen: alm,
        signo,
        cantidad,
        clase,
      });
    };
    if (disponible === 0 || dado < 0.45) {
      // Entrada. La primera del conjunto es de clase 'apertura' (carga del inventario inicial) y las
      // demas de clase 'recepcion' (compra real). Las dos nacen con un documento de TIPO recepcion:
      // solo la clase las distingue, que es justo lo que la pantalla del kardex tiene que mostrar
      // por separado, y por eso el conjunto de prueba incluye las dos.
      anotar(
        almacen,
        'entrada',
        10 + Math.floor(azar() * 90),
        movimientos.length === 0 ? 'apertura' : 'recepcion',
      );
      documentos.push({
        consecutivo,
        tipo: 'recepcion',
        dia,
        origen: null,
        destino: almacen,
      });
    } else if (dado < 0.75) {
      anotar(almacen, 'salida', 1 + Math.floor(azar() * disponible), 'salida_consumo');
      documentos.push({
        consecutivo,
        tipo: 'acta_entrega',
        dia,
        origen: almacen,
        destino: null,
      });
    } else {
      // Traslado: DOS movimientos del mismo documento y, por venir de una sola transaccion, con la
      // MISMA fecha_hora. Sale del origen y entra al destino, de modo que el saldo del producto no
      // cambia y el de cada balde si. Es el caso que obliga a desempatar por id.
      const destino = almacen === M06.almacenes[0] ? M06.almacenes[1] : M06.almacenes[0];
      const cantidad = 1 + Math.floor(azar() * disponible);
      anotar(almacen, 'salida', cantidad, 'traslado');
      anotar(destino, 'entrada', cantidad, 'traslado');
      documentos.push({ consecutivo, tipo: 'traslado', dia, origen: almacen, destino });
    }
    // El reloj avanza una hora por documento y un dia cada cinco. Todas las horas caen dentro del
    // mismo dia local (12:00 a 16:00), de modo que el dia de un movimiento es el que dice su indice
    // y el banco puede predecirlo sin volver a preguntarle a la base.
    hora += 1;
    if (hora > 4) {
      hora = 0;
      dia += 1;
    }
  }
  return { movimientos, documentos };
}

// Inserta en la base el kardex generado, como postgres y dentro de la transaccion de la prueba (que
// siempre se revierte). Se escribe directamente sobre las tablas, igual que sembrarStock: lo que
// este bloque mide es la CUENTA de la vista, no el camino por el que nacen los movimientos, y ese
// camino ya esta probado en los modulos anteriores.
//
// Los movimientos van en UNA sola orden con lista de valores, no en un ciclo de inserciones ni en un
// insert ... select con order by: PostgreSQL asigna los id de una lista de valores en el orden en que
// estan escritos, y el id es lo que desempata el orden del kardex cuando dos movimientos comparten
// fecha_hora. Si los id no siguieran el orden de generacion, la prueba mediria otra cosa.
async function sembrarKardexGenerado(cli, generado) {
  const docValores = [];
  const docParams = [M06.diaCero, U.lider];
  for (const d of generado.documentos) {
    const b = docParams.length + 1;
    docValores.push(
      `($${b}, $${b + 1}::tipo_documento, $1::date + $${b + 2}::int, $${b + 3}, ` +
        `$${b + 4}, $${b + 5}, 'cerrada', $2::uuid)`,
    );
    // El numero de factura se arma aqui y no con un case en SQL: la restriccion de tabla lo exige
    // en la recepcion y lo deja libre en el resto (regla innegociable 2), y escribirlo del lado de
    // JavaScript evita que un mismo parametro tenga que ser enumerado y texto a la vez.
    docParams.push(
      d.consecutivo,
      d.tipo,
      d.dia,
      d.tipo === 'recepcion' ? `F-${d.consecutivo}` : null,
      d.origen,
      d.destino,
    );
  }
  await cli.query(
    `insert into documento
       (consecutivo, tipo, fecha_documento, numero_factura, almacen_origen, almacen_destino,
        estado, usuario_id)
     values ${docValores.join(', ')}`,
    docParams,
  );

  const movValores = [];
  const movParams = [M06.producto, RS[M06.producto], U.lider, M06.diaCero, M06.horaBase];
  for (const m of generado.movimientos) {
    const b = movParams.length + 1;
    movValores.push(
      `($${b}, $1, $${b + 1}, $${b + 2}::date, $2::int, $${b + 3}, ` +
        `$${b + 4}::signo_movimiento, $${b + 5}::numeric, $${b + 6}::clase_movimiento, ` +
        `($4::date + $${b + 7}::int)::timestamp + make_interval(hours => $5::int + $${b + 8}::int), ` +
        `$3::uuid)`,
    );
    movParams.push(
      m.documento,
      m.lote,
      M06.vencimiento[m.lote],
      m.almacen,
      m.signo,
      m.cantidad,
      m.clase,
      m.dia,
      m.hora,
    );
  }
  await cli.query(
    `insert into movimiento_kardex
       (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, registro_sanitario_id,
        almacen_codigo, signo, cantidad, clase, fecha_hora, usuario_id)
     values ${movValores.join(', ')}`,
    movParams,
  );
}

// Saldo que el conjunto generado tiene segun el propio banco, calculado AQUI y no preguntandole a la
// base. Es el contraste independiente: si la vista y esta cuenta coinciden sobre cincuenta y tantos
// movimientos irregulares, la funcion de ventana acumula lo que debe. hastaDia acota la cuenta a los
// movimientos del dia indicado o anteriores, que es lo que permite predecir una reconstruccion a
// fecha pasada sin volver a consultar.
function saldoEsperadoM06(
  movimientos,
  { lote = null, almacen = null, hastaDia = null } = {},
) {
  let total = 0;
  for (const m of movimientos) {
    if (lote !== null && m.lote !== lote) continue;
    if (almacen !== null && m.almacen !== almacen) continue;
    if (hastaDia !== null && m.dia > hastaDia) continue;
    total += m.signo === 'entrada' ? m.cantidad : -m.cantidad;
  }
  return total;
}

// Fecha ISO del dia N del conjunto generado, contado desde M06.diaCero.
function fechaDiaM06(dia) {
  const [anio, mes, dd] = M06.diaCero.split('-').map(Number);
  return new Date(Date.UTC(anio, mes - 1, dd + dia)).toISOString().slice(0, 10);
}

// Elige, SOBRE EL PROPIO CONJUNTO GENERADO, un balde y una fecha de corte que sirvan para comprobar
// que el filtro por rango oculta filas sin alterar el acumulado. Se busca un balde con movimientos
// en al menos dos dias distintos y se corta en uno intermedio, de modo que quede al menos un
// movimiento ANTERIOR al corte y por tanto oculto. Asi la prueba no depende de que el azar haya
// repartido los movimientos de una forma concreta, y si el conjunto no ofreciera ningun balde
// servible el banco lo dice en lugar de pasar en verde sobre un caso vacio.
function elegirCorteM06(movimientos) {
  for (const lote of M06.lotes) {
    for (const almacen of M06.almacenes) {
      const propios = movimientos.filter((m) => m.lote === lote && m.almacen === almacen);
      const dias = [...new Set(propios.map((m) => m.dia))];
      if (dias.length < 2) continue;
      const corteDia = dias[Math.floor(dias.length / 2)];
      const indice = propios.findIndex((m) => m.dia >= corteDia);
      if (indice <= 0) continue;
      let acumulado = 0;
      for (let k = 0; k <= indice; k += 1) {
        acumulado +=
          propios[k].signo === 'entrada' ? propios[k].cantidad : -propios[k].cantidad;
      }
      const fila = propios[indice];
      return {
        lote,
        almacen,
        corteDia,
        ocultos: indice,
        visibles: propios.length - indice,
        acumuladoEsperado: acumulado,
        propioDeLaFila: fila.signo === 'entrada' ? fila.cantidad : -fila.cantidad,
      };
    }
  }
  return null;
}

// Deja el cuerpo de una funcion en una sola linea, en minusculas y sin comentarios, para poder
// buscar en el sentencias de escritura. Quitar los comentarios es imprescindible: varias funciones
// EXPLICAN en su encabezado que nadie actualiza ni borra el kardex, y un detector que leyera esas
// frases acusaria precisamente a las funciones mejor documentadas.
//
// La limitacion conocida: un "--" dentro de una cadena de texto haria que se descartara el resto de
// esa linea. Para producir un falso negativo haria falta que una sentencia de actualizacion del
// kardex viviera dentro de una cadena, despues de un "--", en la misma linea; no ocurre en este
// codigo y la prueba de control de M06-6 lo detectaria si el recortador dejara de funcionar.
function cuerpoSinComentarios(fuente) {
  return String(fuente ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

// Corre una prueba en su propia transaccion, que siempre se revierte. fn recibe el cliente y
// devuelve { ok, detalle }. Un error no controlado se reporta como FALLO.
async function prueba(cli, etiqueta, fn) {
  await cli.query('begin');
  try {
    const r = await fn();
    marcar(r.ok, etiqueta, r.detalle);
  } catch (error) {
    marcar(false, etiqueta, 'Error inesperado: ' + primeraLinea(error.message));
  } finally {
    await cli.query('reset role').catch(() => {});
    await cli.query('rollback').catch(() => {});
  }
}

// Forma UNICA de ejecutar un paso que se ESPERA que falle. Es la red que impide repetir el
// defecto del que nace: cuando una sentencia es rechazada dentro de una transaccion, PostgreSQL
// la deja abortada ("current transaction is aborted") y toda orden posterior se ignora hasta el
// cierre. Quien lo olvidaba tenia que acordarse, a mano, de tomar un punto de guardado y volver a
// el. Aqui eso ya no se puede olvidar: esperarFallo toma el punto de guardado por su cuenta, corre
// el paso y SIEMPRE vuelve al punto de guardado, lo que ademas recupera la transaccion y deshace
// cualquier cambio de rol hecho despues (el "set role" del parametro `como` se revierte con el).
//   cli      cliente de la transaccion en curso
//   ejecutar funcion async con la sentencia que se espera rechazada (p.ej. () => cli.query(sql))
//   como     opcional; funcion async que fija rol/identidad ANTES de ejecutar (p.ej.
//            (c) => comoUsuario(c, U.aux)). Como se corre despues del punto de guardado, el rol
//            vuelve por si solo al que habia al entrar.
// Devuelve el error capturado (para examinar .code y .message) o null si el paso NO fallo, caso en
// que la prueba debe tratar esa ausencia de error como un FALLO (el paso que debia ser rechazado
// fue aceptado).
let contadorFalloEsperado = 0;
async function esperarFallo(cli, ejecutar, como) {
  contadorFalloEsperado += 1;
  const sp = `ef_${contadorFalloEsperado}`;
  await cli.query(`savepoint ${sp}`);
  if (como) await como(cli);
  try {
    await ejecutar();
    // El paso no fallo: se acepto algo que debia rechazarse. Se vuelve al punto de guardado igual,
    // para no dejar efectos ni rol cambiado, y se devuelve null para que la prueba lo marque FALLO.
    await cli.query(`rollback to savepoint ${sp}`);
    return null;
  } catch (e) {
    // Fallo, como se esperaba. Volver al punto de guardado recupera la transaccion abortada y
    // restaura el rol, dejando la conexion lista para el siguiente paso.
    await cli.query(`rollback to savepoint ${sp}`);
    return e;
  }
}

// Puerta de entrada: las pruebas NO corren si la seguridad no se aplico por completo y no
// corresponde EXACTAMENTE al codigo del repositorio. Compara la huella del sello que grabo
// bd-aplicar-seguridad al terminar con la huella calculada del codigo actual (la misma funcion en
// ambos lados). Si el sello falta -porque nunca se aplico la seguridad, o porque un intento se
// detuvo a medias y la dejo invalidada- o si difiere -porque el codigo cambio y no se reaplico-,
// el programa se DETIENE antes de la primera prueba. Una prueba que corre contra un estado incierto
// no prueba nada, y un verde enganoso es peor que no correrla: por eso aqui no se avisa, se corta.
async function exigirSelloDeSeguridad(cliente) {
  const v = await evaluarSello(cliente);
  if (v.estado === 'sin_sello') {
    console.error(
      '\nLas pruebas NO se ejecutan: la base no tiene sello de seguridad.\n' +
        'Eso significa que la seguridad no se aplico por completo (o un intento fallo a medias).\n' +
        'Ejecute "npm run bd:aplicar-seguridad" hasta que termine sin error y vuelva a intentar.',
    );
    process.exit(1);
  }
  if (v.estado === 'huella_difiere') {
    console.error(
      '\nLas pruebas NO se ejecutan: la seguridad aplicada en la base no corresponde al codigo\n' +
        'actual del repositorio (las huellas difieren). Probar contra una seguridad desactualizada\n' +
        'daria un resultado que no significa nada.\n' +
        'Ejecute "npm run bd:aplicar-seguridad" para reaplicar la seguridad y vuelva a intentar.',
    );
    process.exit(1);
  }
  console.log(
    `Sello de seguridad verificado (huella ${v.esperada.slice(0, 12)}..., aplicado ${v.fila.aplicado_en.toISOString()}).\n`,
  );
}

// Las pruebas exigen la SIEMBRA COMPLETA (orden 18B): usan los productos, almacenes, proveedores y
// registros sanitarios de supabase/semillas/prueba. Sobre una base sembrada con --minimo fallarian
// una por una por falta de datos, cada una con un mensaje que no nombra la causa real; por eso el
// programa se niega antes de la primera prueba y dice por que.
async function exigirSiembraCompleta(cliente) {
  const alcance = await alcanceDeLaSiembra(cliente);
  if (alcance === 'minima') {
    console.error(
      '\nLas pruebas NO se ejecutan: la base tiene la SIEMBRA MINIMA (sin datos de prueba).\n' +
        'El banco de pruebas usa los productos, almacenes y proveedores de la siembra completa.\n' +
        'Reconstruya la base con la siembra completa (bd:reiniciar sin --minimo), aplique la\n' +
        'seguridad y vuelva a intentar. Una base minima es la de aceptacion o produccion: el\n' +
        'banco no se corre alli.',
    );
    process.exit(1);
  }
}

// -----------------------------------------------------------------------------------------
// Programa principal.
// -----------------------------------------------------------------------------------------
const cfg = await configuracionConexion();
exigirBaseDeDesarrollo(cfg);

async function nuevoCliente() {
  const c = new pg.Client(cfg);
  await c.connect();
  return c;
}

let cli;
try {
  cli = await nuevoCliente();
} catch (error) {
  console.error(
    'No se pudo conectar con la base de datos: ' + primeraLinea(error.message),
  );
  process.exit(1);
}

try {
  console.log('Pruebas del Paso 4: seguridad y reglas en la base\n');
  // Antes de nada: negarse a correr si la seguridad aplicada no corresponde a este codigo.
  await exigirSelloDeSeguridad(cli);
  await exigirSiembraCompleta(cli);
  // Resuelve los registros sanitarios de la semilla: desde el Paso 10 toda recepcion los exige.
  await resolverRegistrosSanitarios(cli);
  // Resuelve las unidades de medida por tipo: crearProductoAislado las necesita.
  UM = await unidadesPorTipo(cli);
  // Primer valor del enumerado condicion_conservacion, leido de la base para que
  // crearProductoAislado no escriba un literal que pueda desincronizarse.
  CONDICION_CONSERVACION_DEFECTO = (
    await cli.query(
      `select enumlabel from pg_enum
         join pg_type on pg_type.oid = enumtypid
        where typname = 'condicion_conservacion'
        order by enumsortorder limit 1`,
    )
  ).rows[0].enumlabel;
  console.log('=== Pruebas de seguridad (docs/05, "Como se prueba") ===\n');

  // 1. Insercion directa en movimiento_kardex con el rol de la aplicacion: rechazada.
  await prueba(
    cli,
    '1. Insertar en movimiento_kardex como usuario de la app',
    async () => {
      await sembrarUsuarios(cli);
      const doc = await sembrarStock(cli, 'PR-000088', 'SEG1', '01', 10, '2027-01-01');
      const sql = `insert into movimiento_kardex
           (documento_consecutivo, producto_codigo, lote, almacen_codigo, signo, cantidad, clase)
         values ($1,'PR-000088','SEG1','01','entrada',1,'recepcion')`;
      // Control positivo: la misma sentencia, ejecutada por el dueno (postgres), SI inserta. Deja
      // demostrado que la sentencia es valida y que el unico motivo del rechazo posterior es el
      // rol de la aplicacion, no un error de la consulta.
      await cli.query('savepoint control');
      const ctrl = await cli.query(sql, [doc]);
      const controlInserto = ctrl.rowCount === 1;
      await cli.query('rollback to savepoint control');
      // Ahora, como usuario de la aplicacion, la misma sentencia debe ser rechazada.
      await comoUsuario(cli, U.aux);
      try {
        await cli.query(sql, [doc]);
        return {
          ok: false,
          detalle: 'La base acepto una insercion directa que debia rechazar.',
        };
      } catch (e) {
        const esTabla = /movimiento_kardex/.test(e.message);
        return {
          ok: controlInserto && e.code === '42501' && esTabla,
          detalle:
            `Control como dueno inserto ${ctrl.rowCount} fila. Como app, rechazada con ` +
            `codigo ${e.code} sobre ${esTabla ? 'movimiento_kardex' : '(tabla no identificada)'}: ` +
            primeraLinea(e.message),
        };
      }
    },
  );

  // 2. Actualizar un movimiento existente: rechazada.
  await prueba(
    cli,
    '2. Actualizar un movimiento del kardex como usuario de la app',
    async () => {
      await sembrarUsuarios(cli);
      await sembrarStock(cli, 'PR-000088', 'SEG2', '01', 10, '2027-01-01');
      const sql = "update movimiento_kardex set cantidad = 999 where lote = 'SEG2'";
      // Control positivo: como dueno, la misma actualizacion SI afecta una fila.
      await cli.query('savepoint control');
      const ctrl = await cli.query(sql);
      const controlActualizo = ctrl.rowCount === 1;
      await cli.query('rollback to savepoint control');
      await comoUsuario(cli, U.aux);
      try {
        await cli.query(sql);
        return {
          ok: false,
          detalle: 'La base acepto una actualizacion que debia rechazar.',
        };
      } catch (e) {
        const esTabla = /movimiento_kardex/.test(e.message);
        return {
          ok: controlActualizo && e.code === '42501' && esTabla,
          detalle:
            `Control como dueno actualizo ${ctrl.rowCount} fila. Como app, rechazada con ` +
            `codigo ${e.code} sobre ${esTabla ? 'movimiento_kardex' : '(tabla no identificada)'}: ` +
            primeraLinea(e.message),
        };
      }
    },
  );

  // 3. Eliminar un movimiento, incluso como superadministrador: rechazada.
  await prueba(
    cli,
    '3. Eliminar un movimiento del kardex (incluido superadministrador)',
    async () => {
      await sembrarUsuarios(cli);
      await sembrarStock(cli, 'PR-000088', 'SEG3', '01', 10, '2027-01-01');
      const sql = "delete from movimiento_kardex where lote = 'SEG3'";
      // Control positivo: como dueno, la misma eliminacion SI borra una fila.
      await cli.query('savepoint control');
      const ctrl = await cli.query(sql);
      const controlBorro = ctrl.rowCount === 1;
      await cli.query('rollback to savepoint control');
      await comoUsuario(cli, U.super);
      try {
        await cli.query(sql);
        return {
          ok: false,
          detalle: 'La base acepto una eliminacion que debia rechazar.',
        };
      } catch (e) {
        const esTabla = /movimiento_kardex/.test(e.message);
        return {
          ok: controlBorro && e.code === '42501' && esTabla,
          detalle:
            `Control como dueno borro ${ctrl.rowCount} fila. Como app (superadministrador), ` +
            `rechazada con codigo ${e.code} sobre ${esTabla ? 'movimiento_kardex' : '(tabla no identificada)'}: ` +
            primeraLinea(e.message),
        };
      }
    },
  );

  // 4. Un auxiliar que invoca decidir_solicitud recibe error de permiso (MDPER).
  await prueba(cli, '4. Auxiliar invoca decidir_solicitud', async () => {
    await sembrarUsuarios(cli);
    await comoUsuario(cli, U.aux);
    try {
      await cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
        'SB-2026-000001',
        JSON.stringify({ aprobar: true }),
      ]);
      return {
        ok: false,
        detalle: 'El auxiliar pudo decidir una solicitud; debia ser rechazado.',
      };
    } catch (e) {
      return {
        ok: e.code === 'MDPER',
        detalle: `Rechazada con codigo ${e.code}: ${primeraLinea(e.message)}`,
      };
    }
  });

  // 5. Un usuario no ve movimientos de almacenes que no tiene asignados.
  await prueba(cli, '5. Lectura del kardex filtrada por almacen asignado', async () => {
    await sembrarUsuarios(cli);
    await sembrarStock(cli, 'PR-000088', 'SEG5', '01', 10, '2027-01-01');
    await sembrarStock(cli, 'PR-000347', 'SEG5B', '02', 10, '2028-01-01');
    // El usuario "ajeno" solo tiene asignado el 02: debe ver el movimiento del 02 y no el del 01.
    await comoUsuario(cli, U.ajeno);
    const r01 = await cli.query(
      "select count(*)::int as n from movimiento_kardex where lote = 'SEG5'",
    );
    const r02 = await cli.query(
      "select count(*)::int as n from movimiento_kardex where lote = 'SEG5B'",
    );
    const ve01 = r01.rows[0].n;
    const ve02 = r02.rows[0].n;
    return {
      ok: ve01 === 0 && ve02 === 1,
      detalle: `Ve ${ve01} movimiento(s) del almacen 01 (no asignado) y ${ve02} del 02 (asignado).`,
    };
  });

  // 6. Documento de recepcion sin factura: rechazado por la restriccion de verificacion.
  await prueba(cli, '6. Documento de recepcion sin numero de factura', async () => {
    try {
      await cli.query(
        "insert into documento (consecutivo, tipo) values ('PRUEBA-SEG6','recepcion')",
      );
      return { ok: false, detalle: 'La base acepto una recepcion sin factura.' };
    } catch (e) {
      return {
        ok: e.constraint === 'chk_documento_recepcion_factura' || e.code === '23514',
        detalle: `Rechazada por ${e.constraint || e.code}: ${primeraLinea(e.message)}`,
      };
    }
  });

  // 7. Crear un medicamento sin principio activo: rechazado (via crear_producto, regla R1).
  await prueba(
    cli,
    '7. Crear medicamento sin principio activo (crear_producto)',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.lider); // lider tiene maestros/editar
      const datos = JSON.stringify({
        descripcion: 'Medicamento invalido de prueba',
        categoria: 'medicamento',
        forma_farmaceutica: 'Tableta',
        concentracion: '10 mg',
        fabricante: 'Lab Prueba',
        unidad_base_id: null,
      });
      try {
        await cli.query('select public.crear_producto($1::jsonb)', [datos]);
        return { ok: false, detalle: 'Se creo un medicamento sin principio activo.' };
      } catch (e) {
        return {
          ok: e.code === 'MDR01',
          detalle: `Rechazada con codigo ${e.code}: ${primeraLinea(e.message)}`,
        };
      }
    },
  );

  // 8. Crear un segundo proveedor interno: rechazado por la restriccion unica parcial.
  await prueba(cli, '8. Segundo proveedor interno', async () => {
    try {
      await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, es_interno)
         values ('Segundo proveedor interno de prueba','NIT','111111111', true)`,
      );
      return { ok: false, detalle: 'La base acepto un segundo proveedor interno.' };
    } catch (e) {
      return {
        ok: e.code === '23505',
        detalle: `Rechazada con codigo ${e.code}: ${primeraLinea(e.message)}`,
      };
    }
  });

  // 9. Salida que dejaria saldo negativo: falla (MDR08) y no deja ningun movimiento.
  await prueba(
    cli,
    '9. Salida con saldo insuficiente no deja movimiento (R8)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'SEG9', '01', 100, '2027-01-01');
      // La salida excesiva se espera rechazada (MDR08); esperarFallo recupera la transaccion y
      // devuelve a postgres, de modo que el conteo posterior corre sobre una transaccion sana.
      const eSalida = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
            JSON.stringify([{ producto_codigo: prod, lote: 'SEG9', cantidad: 150 }]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      const code = eSalida?.code ?? null;
      const salidas = await cli.query(
        "select count(*)::int as n from movimiento_kardex where lote = 'SEG9' and signo = 'salida'",
      );
      const n = salidas.rows[0].n;
      return {
        ok: code === 'MDR08' && n === 0,
        detalle: `Codigo ${code}; movimientos de salida escritos: ${n} (debe ser 0).`,
      };
    },
  );

  // 10. Dos recepciones simultaneas obtienen consecutivos distintos Y sin hueco. Dos conexiones reales.
  await prueba(
    cli,
    '10. Dos recepciones simultaneas, consecutivos distintos y sin hueco',
    async () => {
      // Desde la migracion 0017 la numeracion es un contador transaccional: si una recepcion se
      // revierte, su numero vuelve a estar disponible para la proxima. Por eso esta prueba ya NO
      // puede revertir las dos recepciones (ambas reclamarian el mismo numero): las COMPROMETE de
      // verdad y comprueba que obtienen numeros distintos y CONSECUTIVOS (difieren en uno, sin
      // hueco), que es justo lo que garantiza el bloqueo "for update" sobre la fila de control: la
      // segunda conexion espera a que la primera confirme y lee el contador ya incrementado. Como
      // compromete, en el finally se borran las dos recepciones grabadas (kardex, lineas, bitacora y
      // cabecera) y se restaura la fila de control a como estaba, de modo que el banco de pruebas
      // queda igual que antes de correr. Todo el montaje va dentro de un try/finally que SIEMPRE
      // limpia, para que ni un error a mitad de camino deje basura que rompa la proxima corrida.
      await cli.query('rollback'); // salimos de la transaccion de la prueba para trabajar comprometido
      const a = await nuevoCliente();
      const b = await nuevoCliente();
      let c1 = null;
      let c2 = null;
      // Estado previo de la fila de control de 'recepcion', para restaurarlo al final.
      const previo = await cli.query(
        "select anio, ultimo_numero from interno.consecutivo_control where tipo = 'recepcion'",
      );
      try {
        await cli.query('delete from usuario where id = $1', [U.conc]);
        await cli.query('delete from auth.users where id = $1', [U.conc]);
        await cli.query(
          "insert into auth.users (id, email) values ($1,'conc@prueba.medirix')",
          [U.conc],
        );
        await cli.query(
          "insert into usuario (id, correo, nombre_completo, rol) values ($1,'conc@prueba.medirix','Concurrencia','lider_almacen')",
          [U.conc],
        );
        const linea = JSON.stringify([
          {
            producto_codigo: 'PR-000088',
            lote: 'CONC',
            fecha_vencimiento: '2027-01-01',
            cantidad_recibida: 1,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: RS['PR-000088'],
          },
        ]);
        // Cada recepcion corre en su propia transaccion y la COMPROMETE. El bloqueo "for update"
        // sobre la fila de control serializa a las dos: la segunda espera a que la primera confirme
        // y lee el contador ya incrementado, de modo que obtiene el numero siguiente. Asi ninguna de
        // las dos se queda con el mismo numero y la serie no deja hueco.
        async function unaRecepcion(c, factura) {
          await c.query('begin');
          await c.query('select set_config($1,$2,true)', [
            'request.jwt.claims',
            JSON.stringify({ sub: U.conc, role: 'authenticated' }),
          ]);
          await c.query('set role authenticated');
          try {
            const r = await c.query(
              'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
              [JSON.stringify({ almacen_destino: '01', numero_factura: factura }), linea],
            );
            await c.query('reset role');
            await c.query('commit');
            return r.rows[0].c;
          } catch (e) {
            await c.query('rollback').catch(() => {});
            throw e;
          }
        }
        [c1, c2] = await Promise.all([
          unaRecepcion(a, 'F-CONC-A'),
          unaRecepcion(b, 'F-CONC-B'),
        ]);
        const n1 = parseInt(c1.slice(-6), 10);
        const n2 = parseInt(c2.slice(-6), 10);
        return {
          ok: c1 !== c2 && !!c1 && !!c2 && Math.abs(n1 - n2) === 1,
          detalle: `Consecutivos en paralelo: ${c1} y ${c2} (deben ser distintos y diferir en uno).`,
        };
      } finally {
        await a.end().catch(() => {});
        await b.end().catch(() => {});
        // Borra las dos recepciones comprometidas por su consecutivo. Se hace como postgres (dueno),
        // que pasa por encima de la RLS. El orden respeta las dependencias: primero el detalle.
        for (const c of [c1, c2]) {
          if (!c) continue;
          await cli
            .query('delete from movimiento_kardex where documento_consecutivo = $1', [c])
            .catch(() => {});
          await cli
            .query('delete from documento_linea where documento_consecutivo = $1', [c])
            .catch(() => {});
          await cli
            .query(
              "delete from bitacora where entidad = 'documento' and entidad_id = $1",
              [c],
            )
            .catch(() => {});
          await cli
            .query('delete from documento where consecutivo = $1', [c])
            .catch(() => {});
        }
        // Restaura la fila de control de 'recepcion' a como estaba antes de la prueba (o la borra si
        // no existia), para no dejar la numeracion adelantada por las dos recepciones comprometidas.
        if (previo.rows.length > 0) {
          await cli
            .query(
              "update interno.consecutivo_control set anio = $1, ultimo_numero = $2 where tipo = 'recepcion'",
              [previo.rows[0].anio, previo.rows[0].ultimo_numero],
            )
            .catch(() => {});
        } else {
          await cli
            .query("delete from interno.consecutivo_control where tipo = 'recepcion'")
            .catch(() => {});
        }
        await cli.query('delete from usuario where id = $1', [U.conc]).catch(() => {});
        await cli.query('delete from auth.users where id = $1', [U.conc]).catch(() => {});
        await cli.query('begin'); // la envoltura hara rollback de esta transaccion vacia
      }
    },
  );

  console.log('\n=== Pruebas de reglas de negocio ===\n');

  // R3. Un lote que vence hoy no se puede despachar.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-03. El lote se siembra venciendo en public.hoy_institucional()
  // y NO en current_date (asunto P27, migracion 0029). No es un ajuste cosmetico: current_date es la
  // fecha de la SESION del servidor, que en Supabase es UTC, cinco horas adelante de Colombia. Entre
  // las siete de la noche y la medianoche de Bogota, current_date ya es el dia siguiente, de modo que
  // el lote sembrado con esa fecha NO vencia hoy en la institucion, la salida se habria permitido con
  // razon y esta prueba habria fallado en esa franja. Sembrar con hoy_institucional expresa lo que la
  // regla innegociable 3 dice de verdad: vence hoy DONDE ESTA LA INSTITUCION.
  await prueba(cli, 'R3. Lote que vence hoy no es despachable', async () => {
    await sembrarUsuarios(cli);
    await cli.query(
      `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, usuario_id)
       values ('PRUEBA-R3','recepcion','F',$1,'cerrada',$2)`,
      ['01', U.lider],
    );
    await cli.query(
      `insert into movimiento_kardex
         (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo, signo, cantidad, clase, usuario_id)
       values ('PRUEBA-R3','PR-000088','R3LOTE', public.hoy_institucional(), '01','entrada',50,'recepcion',$1)`,
      [U.lider],
    );
    const e = await esperarFallo(
      cli,
      () =>
        cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
          JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
          JSON.stringify([
            { producto_codigo: 'PR-000088', lote: 'R3LOTE', cantidad: 10 },
          ]),
        ]),
      (c) => comoUsuario(c, U.aux),
    );
    const code = e?.code ?? null;
    return { ok: code === 'MDR03', detalle: `Codigo ${code} (se esperaba MDR03).` };
  });

  // R6. Despachar un lote distinto al propuesto por vencimiento sin justificacion: MDR06.
  await prueba(cli, 'R6. Lote distinto al FEFO sin justificacion', async () => {
    await sembrarUsuarios(cli);
    const prod = await crearProductoAislado(cli);
    await sembrarStock(cli, prod, 'FEFO-CERCA', '01', 50, '2027-01-01');
    await sembrarStock(cli, prod, 'FEFO-LEJOS', '01', 50, '2028-01-01');
    const e = await esperarFallo(
      cli,
      () =>
        cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
          JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
          JSON.stringify([{ producto_codigo: prod, lote: 'FEFO-LEJOS', cantidad: 10 }]),
        ]),
      (c) => comoUsuario(c, U.aux),
    );
    const code = e?.code ?? null;
    return { ok: code === 'MDR06', detalle: `Codigo ${code} (se esperaba MDR06).` };
  });

  // R6 (continuacion). Con justificacion, la misma salida procede.
  await prueba(cli, 'R6. Lote distinto al FEFO con justificacion procede', async () => {
    await sembrarUsuarios(cli);
    const prod = await crearProductoAislado(cli);
    await sembrarStock(cli, prod, 'FEFO-CERCA', '01', 50, '2027-01-01');
    await sembrarStock(cli, prod, 'FEFO-LEJOS', '01', 50, '2028-01-01');
    await comoUsuario(cli, U.aux);
    const r = await cli.query(
      'select public.registrar_salida($1::jsonb,$2::jsonb) as c',
      [
        JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
        JSON.stringify([
          {
            producto_codigo: prod,
            lote: 'FEFO-LEJOS',
            cantidad: 10,
            justificacion_lote: 'Rotacion especial autorizada por el lider.',
          },
        ]),
      ],
    );
    await comoPostgres(cli);
    const s = await saldo(cli, prod, 'FEFO-LEJOS', '01');
    return {
      ok: !!r.rows[0].c && s === 40,
      detalle: `Acta ${r.rows[0].c}; saldo del lote elegido: ${s} (se esperaba 40).`,
    };
  });

  // R12. La cuarentena no despacha a consumo.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). El codigo esperado pasa de MDR12 a MDCUA, por
  // decision expresa del propietario (D11 de la orden de etapa): MDCUA nombra UNICAMENTE la
  // operacion prohibida sobre existencias retenidas en cuarentena -la salida a consumo y el traslado
  // ordinario desde cuarentena- para que la pantalla pueda responder con las tres salidas que SI
  // existen. MDR12 sigue vigente para el resto de la regla del tipo de almacen, que esta prueba no
  // toca. La prueba no se debilita ni se desactiva: sigue exigiendo que la base RECHACE la operacion
  // invocada directamente, y sigue exigiendo un codigo exacto; lo que se actualiza es cual.
  await prueba(cli, 'R12. Salida desde cuarentena rechazada', async () => {
    await sembrarUsuarios(cli);
    await sembrarStock(cli, 'PR-000088', 'CUAR', '03', 50, '2028-01-01');
    const e = await esperarFallo(
      cli,
      () =>
        cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
          JSON.stringify({ almacen_origen: '03', area_id: AREA_PRUEBA }),
          JSON.stringify([{ producto_codigo: 'PR-000088', lote: 'CUAR', cantidad: 10 }]),
        ]),
      (c) => comoUsuario(c, U.aux),
    );
    const code = e?.code ?? null;
    return { ok: code === 'MDCUA', detalle: `Codigo ${code} (se esperaba MDCUA).` };
  });

  // R12. Un traslado ordinario no sale de cuarentena. El codigo esperado pasa de MDR12 a MDCUA por
  // la misma decision D11; ver la nota de la prueba anterior.
  await prueba(cli, 'R12. Traslado ordinario desde cuarentena rechazado', async () => {
    await sembrarUsuarios(cli);
    await sembrarStock(cli, 'PR-000088', 'CUAR2', '03', 50, '2028-01-01');
    const e = await esperarFallo(
      cli,
      () =>
        cli.query('select public.registrar_traslado($1::jsonb,$2::jsonb)', [
          JSON.stringify({ almacen_origen: '03', almacen_destino: '01' }),
          JSON.stringify([{ producto_codigo: 'PR-000088', lote: 'CUAR2', cantidad: 10 }]),
        ]),
      (c) => comoUsuario(c, U.aux),
    );
    const code = e?.code ?? null;
    return { ok: code === 'MDCUA', detalle: `Codigo ${code} (se esperaba MDCUA).` };
  });

  // La liberacion de cuarentena mueve el producto al almacen general.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). Esta prueba invocaba liberar_cuarentena
  // DIRECTAMENTE como responsable tecnico. Al cerrar el asunto P38, el propietario ratifico que la
  // liberacion tiene UNA sola via -la solicitud con motivo escrito y su decision- y esa funcion
  // quedo cerrada a la API, de modo que la llamada directa ahora es rechazada por falta de
  // privilegio. La prueba se reescribe para recorrer la via vigente y CONSERVA todas sus
  // afirmaciones: que se genera el documento, que la cuarentena queda en cero y que el general
  // recibe las treinta unidades. No se debilito ninguna: lo que cambio es el camino, porque el
  // camino cambio.
  //
  // El responsable tecnico crea la solicitud Y la decide el mismo, y eso es correcto: la regla exige
  // SU aprobacion, no la de dos personas distintas. La aprobacion dual que si exige dos pasos de
  // manos distintas es la de bajas y ajustes (regla R13), que es otro tramite.
  await prueba(cli, 'liberar_cuarentena mueve de cuarentena al general', async () => {
    await sembrarUsuarios(cli);
    await sembrarStock(cli, 'PR-000088', 'LIB', '03', 30, '2028-01-01');
    await comoUsuario(cli, U.tecnico);
    const sol = await cli.query(
      'select public.solicitar_liberacion_cuarentena($1::jsonb) as c',
      [
        JSON.stringify({
          producto_codigo: 'PR-000088',
          lote: 'LIB',
          almacen_codigo: '03',
          cantidad: 30,
          motivo: MOTIVO_LARGO,
        }),
      ],
    );
    const r = await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
      sol.rows[0].c,
      JSON.stringify({ aprobar: true, almacen_destino: '01' }),
    ]);
    await comoPostgres(cli);
    const s03 = await saldo(cli, 'PR-000088', 'LIB', '03');
    const s01 = await saldo(cli, 'PR-000088', 'LIB', '01');
    return {
      ok: s03 === 0 && s01 === 30 && !!r.rows[0].c,
      detalle:
        `Solicitud ${sol.rows[0].c} creada y aprobada por el mismo responsable tecnico; documento ` +
        `${r.rows[0].c}; saldo cuarentena ${s03} (0), saldo general ${s01} (30).`,
    };
  });

  // R13. Motivo de solicitud mas corto que el minimo parametrizado: MDR13.
  await prueba(cli, 'R13. Solicitud con motivo demasiado corto', async () => {
    await sembrarUsuarios(cli);
    await sembrarStock(cli, 'PR-000088', 'SOLI', '01', 20, '2028-01-01');
    await comoUsuario(cli, U.aux);
    let code = null;
    try {
      await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
        JSON.stringify({
          tipo: 'baja_deterioro',
          producto_codigo: 'PR-000088',
          lote: 'SOLI',
          almacen_codigo: '01',
          cantidad: 5,
          motivo: 'Dañado.',
        }),
      ]);
    } catch (e) {
      code = e.code;
    }
    return { ok: code === 'MDR13', detalle: `Codigo ${code} (se esperaba MDR13).` };
  });

  // R13. Aprobacion dual completa: el auxiliar solicita, el tecnico aprueba y el saldo baja.
  await prueba(cli, 'R13. Aprobacion dual: solicitar y aprobar una baja', async () => {
    await sembrarUsuarios(cli);
    await sembrarStock(cli, 'PR-000088', 'BAJA', '01', 20, '2028-01-01');
    await comoUsuario(cli, U.aux);
    const sol = await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
      JSON.stringify({
        tipo: 'baja_deterioro',
        producto_codigo: 'PR-000088',
        lote: 'BAJA',
        almacen_codigo: '01',
        cantidad: 5,
        motivo: MOTIVO_LARGO,
      }),
    ]);
    const consecutivoSol = sol.rows[0].c;
    // Mientras esta pendiente, el lote esta bloqueado para despacho (R13). Este despacho debe
    // fallar; esperarFallo toma el punto de guardado y vuelve a el, dejando la transaccion sana
    // para la aprobacion posterior. No se pasa `como`: el rol del auxiliar ya esta puesto y se
    // preserva, de modo que la solicitud recien creada sobrevive al retorno.
    const eBloqueo = await esperarFallo(cli, () =>
      cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
        JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
        JSON.stringify([{ producto_codigo: 'PR-000088', lote: 'BAJA', cantidad: 1 }]),
      ]),
    );
    const codeBloqueo = eBloqueo?.code ?? null;
    // El rol sigue siendo el del auxiliar; se vuelve a postgres antes de asumir el del tecnico.
    await comoPostgres(cli);
    await comoUsuario(cli, U.tecnico);
    const dec = await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
      consecutivoSol,
      JSON.stringify({ aprobar: true, observacion_decision: 'Procede la baja.' }),
    ]);
    await comoPostgres(cli);
    const s = await saldo(cli, 'PR-000088', 'BAJA', '01');
    return {
      ok: codeBloqueo === 'MDBLQ' && !!dec.rows[0].c && s === 15,
      detalle: `Solicitud ${consecutivoSol}; bloqueo de despacho ${codeBloqueo} (MDBLQ); documento ${dec.rows[0].c}; saldo final ${s} (15).`,
    };
  });

  // grabar_toma_inventario. Ajusta el saldo del sistema al conteo fisico.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10). Esta prueba existe desde el Paso 4 y se
  // ADAPTA, conservando sus tres afirmaciones (que se emite documento, que el saldo queda en 90 y
  // que la toma queda cerrada). Lo que cambia es la siembra y la invocacion, por dos razones del
  // propio paso: las tablas de la toma dejaron de admitir escritura directa, de modo que la toma se
  // crea invocando iniciar_toma_inventario; y grabar_toma_inventario recibe ahora el identificador
  // interno de la toma y no un consecutivo, porque una toma abierta no tiene consecutivo. Se usa un
  // ALMACEN AISLADO porque la fotografia abarca todos los baldes del almacen (restriccion 6).
  await prueba(cli, 'Toma de inventario ajusta el saldo al conteo', async () => {
    await sembrarUsuarios(cli);
    const alm = await crearAlmacenAislado(cli);
    const prod = await crearProductoAislado(cli);
    await sembrarStock(cli, prod, 'TOMA', alm, 100, '2028-01-01');
    await comoUsuario(cli, U.lider); // el lider tiene toma_inventario/cerrar y el almacen asignado
    const toma = (
      await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
        JSON.stringify({ almacen_codigo: alm }),
      ])
    ).rows[0].t;
    const linea = (
      await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
    ).rows[0].id;
    await cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 90]);
    const r = await cli.query('select public.grabar_toma_inventario($1) as c', [toma]);
    await comoPostgres(cli);
    const s = await saldo(cli, prod, 'TOMA', alm);
    const cerrada = await cli.query('select estado from toma_inventario where id = $1', [
      toma,
    ]);
    return {
      ok: !!r.rows[0].c && s === 90 && cerrada.rows[0].estado === 'cerrada',
      detalle: `Documento ${r.rows[0].c}; saldo ajustado ${s} (90); toma en estado ${cerrada.rows[0].estado}.`,
    };
  });

  // R16. Anulacion de una recepcion reciente sin movimiento posterior revierte el saldo.
  await prueba(cli, 'R16. Anular una recepcion revierte el saldo', async () => {
    await sembrarUsuarios(cli);
    await comoUsuario(cli, U.lider);
    const rec = await cli.query(
      'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
      [
        JSON.stringify({ almacen_destino: '01', numero_factura: 'F-ANUL' }),
        JSON.stringify([
          {
            producto_codigo: 'PR-000088',
            lote: 'ANUL',
            fecha_vencimiento: '2028-01-01',
            cantidad_recibida: 40,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: RS['PR-000088'],
          },
        ]),
      ],
    );
    const doc = rec.rows[0].c;
    await cli.query('reset role');
    const sAntes = await saldo(cli, 'PR-000088', 'ANUL', '01');
    await comoUsuario(cli, U.super); // documentos/anular es exclusivo del superadministrador
    const anu = await cli.query('select public.anular_documento($1,$2::jsonb) as c', [
      doc,
      JSON.stringify({
        justificacion: 'Recepcion registrada por error durante la prueba.',
      }),
    ]);
    await comoPostgres(cli);
    const sDespues = await saldo(cli, 'PR-000088', 'ANUL', '01');
    const estado = await cli.query(
      'select estado from documento where consecutivo = $1',
      [doc],
    );
    return {
      ok:
        sAntes === 40 &&
        sDespues === 0 &&
        !!anu.rows[0].c &&
        estado.rows[0].estado === 'anulada',
      detalle: `Saldo antes ${sAntes} (40), despues ${sDespues} (0); anulacion ${anu.rows[0].c}; original en estado ${estado.rows[0].estado}.`,
    };
  });

  // R16. No se anula un documento con movimiento posterior en el mismo lote.
  await prueba(cli, 'R16. Anulacion bloqueada por movimiento posterior', async () => {
    await sembrarUsuarios(cli);
    const prod = await crearProductoAislado(cli);
    const rsId = await crearRegistroAislado(cli, prod);
    await comoUsuario(cli, U.lider);
    const rec = await cli.query(
      'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
      [
        JSON.stringify({ almacen_destino: '01', numero_factura: 'F-ANUL2' }),
        JSON.stringify([
          {
            producto_codigo: prod,
            lote: 'ANUL2',
            fecha_vencimiento: '2028-01-01',
            cantidad_recibida: 40,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: rsId,
          },
        ]),
      ],
    );
    const doc = rec.rows[0].c;
    // Un despacho posterior del mismo lote.
    await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
      JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
      JSON.stringify([{ producto_codigo: prod, lote: 'ANUL2', cantidad: 5 }]),
    ]);
    await cli.query('reset role');
    await comoUsuario(cli, U.super);
    let code = null;
    try {
      await cli.query('select public.anular_documento($1,$2::jsonb)', [
        doc,
        JSON.stringify({
          justificacion: 'Intento de anulacion con movimiento posterior.',
        }),
      ]);
    } catch (e) {
      code = e.code;
    }
    return { ok: code === 'MDR16', detalle: `Codigo ${code} (se esperaba MDR16).` };
  });

  console.log('\n=== Pruebas ampliadas de cobertura del Paso 4 ===\n');

  // A. Traslado por el camino normal: por cada linea, una salida del origen y una entrada al
  // destino en una sola transaccion. El saldo institucional (suma de los dos almacenes) no
  // cambia; solo se reparte. Hasta ahora solo se probaban traslados RECHAZADOS (desde cuarentena);
  // esta prueba cubre el camino que si procede. Es su propio control positivo: demuestra que la
  // operacion valida se acepta y deja el inventario cuadrado.
  await prueba(
    cli,
    'A. Traslado normal: dos movimientos y saldo institucional invariante',
    async () => {
      await sembrarUsuarios(cli);
      await sembrarStock(cli, 'PR-000088', 'TRAS', '01', 60, '2028-01-01');
      await comoUsuario(cli, U.aux); // auxiliar tiene traslados/crear y los almacenes 01 y 02
      const r = await cli.query(
        'select public.registrar_traslado($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ almacen_origen: '01', almacen_destino: '02' }),
          JSON.stringify([{ producto_codigo: 'PR-000088', lote: 'TRAS', cantidad: 25 }]),
        ],
      );
      const doc = r.rows[0].c;
      await comoPostgres(cli);
      const s01 = await saldo(cli, 'PR-000088', 'TRAS', '01');
      const s02 = await saldo(cli, 'PR-000088', 'TRAS', '02');
      const movs = await cli.query(
        'select count(*)::int as n from movimiento_kardex where documento_consecutivo = $1',
        [doc],
      );
      const n = movs.rows[0].n;
      return {
        ok: !!doc && s01 === 35 && s02 === 25 && s01 + s02 === 60 && n === 2,
        detalle:
          `Traslado ${doc}: saldo origen 01 = ${s01} (35), destino 02 = ${s02} (25), ` +
          `suma institucional = ${s01 + s02} (60, invariante); movimientos escritos = ${n} (2).`,
      };
    },
  );

  // B. La marca temporal del movimiento la fija el servidor con now() (regla innegociable 4). El
  // cliente envia una fecha_hora absurda (ano 1999) en la cabecera; la funcion la ignora por
  // completo, porque la columna movimiento_kardex.fecha_hora toma su valor por defecto now() y
  // ninguna funcion la lee del parametro. Control positivo: la marca almacenada cae en la fecha
  // del servidor (hoy), no en 1999.
  await prueba(
    cli,
    'B. La marca temporal la fija el servidor, no el cliente (R4)',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            almacen_destino: '01',
            numero_factura: 'F-HORA',
            fecha_hora: '1999-01-01T00:00:00Z', // valor del cliente que debe ser ignorado
          }),
          JSON.stringify([
            {
              producto_codigo: 'PR-000088',
              lote: 'HORA',
              fecha_vencimiento: '2028-01-01',
              cantidad_recibida: 5,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: RS['PR-000088'],
            },
          ]),
        ],
      );
      await comoPostgres(cli);
      const q = await cli.query(
        'select (fecha_hora::date = current_date) as es_hoy, extract(year from fecha_hora)::int as anio ' +
          'from movimiento_kardex where documento_consecutivo = $1 limit 1',
        [r.rows[0].c],
      );
      const esHoy = q.rows[0].es_hoy === true;
      const anio = q.rows[0].anio;
      return {
        ok: esHoy && anio !== 1999,
        detalle: `fecha_hora almacenada cae en el ano ${anio} (hoy del servidor), no en 1999 que envio el cliente; es_hoy=${esHoy}.`,
      };
    },
  );

  // C. Recepcion no conforme: la linea que no cumple la verificacion tecnica entra al almacen de
  // cuarentena (03), no al general de la cabecera (01), regla R11. En la misma recepcion va una
  // linea conforme como control positivo: esa si cae en el general, lo que demuestra que el ruteo
  // depende del resultado de la verificacion y no de un error de la funcion.
  await prueba(
    cli,
    'C. Recepcion no conforme entra a cuarentena, no al general (R11)',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-NOCONF' }),
          JSON.stringify([
            {
              producto_codigo: 'PR-000088',
              lote: 'CONF',
              fecha_vencimiento: '2028-01-01',
              cantidad_recibida: 8,
              cumple_administrativa: true,
              cumple_tecnica: true, // control positivo: conforme -> general 01
              registro_sanitario_id: RS['PR-000088'],
            },
            {
              producto_codigo: 'PR-000088',
              lote: 'NOCONF',
              fecha_vencimiento: '2028-01-01',
              cantidad_recibida: 12,
              cumple_administrativa: true,
              cumple_tecnica: false, // no conforme -> cuarentena 03
              registro_sanitario_id: RS['PR-000088'],
              // Desde el Paso 10 el motivo de la no conformidad es obligatorio (MDR11).
              observaciones: 'Empaque secundario roto y dos unidades con sello violado.',
            },
          ]),
        ],
      );
      await comoPostgres(cli);
      const confEnGeneral = await saldo(cli, 'PR-000088', 'CONF', '01');
      const noconfEnCuarentena = await saldo(cli, 'PR-000088', 'NOCONF', '03');
      const noconfEnGeneral = await saldo(cli, 'PR-000088', 'NOCONF', '01');
      return {
        ok:
          !!r.rows[0].c &&
          confEnGeneral === 8 &&
          noconfEnCuarentena === 12 &&
          noconfEnGeneral === 0,
        detalle:
          `Conforme en general 01 = ${confEnGeneral} (8); no conforme en cuarentena 03 = ` +
          `${noconfEnCuarentena} (12) y en general 01 = ${noconfEnGeneral} (0).`,
      };
    },
  );

  // D. La bitacora registra al usuario responsable de cada operacion, tomado de la sesion
  // (auth.uid()) por registrar_bitacora, nunca de un parametro. Se ejecuta una recepcion como el
  // lider y se verifica que la fila de bitacora quede a su nombre. Control positivo: la operacion
  // deja exactamente una fila con el usuario correcto y la accion esperada.
  await prueba(
    cli,
    'D. La bitacora registra al usuario responsable (sesion)',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-BITACORA' }),
          JSON.stringify([
            {
              producto_codigo: 'PR-000088',
              lote: 'BITA',
              fecha_vencimiento: '2028-01-01',
              cantidad_recibida: 3,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: RS['PR-000088'],
            },
          ]),
        ],
      );
      const doc = r.rows[0].c;
      await comoPostgres(cli);
      const b = await cli.query(
        "select usuario_id, accion from bitacora where entidad = 'documento' and entidad_id = $1 " +
          'order by id desc limit 1',
        [doc],
      );
      const fila = b.rows[0];
      return {
        ok:
          b.rows.length === 1 &&
          fila.usuario_id === U.lider &&
          fila.accion === 'registrar_recepcion',
        detalle:
          `bitacora.usuario_id = ${fila ? fila.usuario_id : '(sin fila)'} (debe ser el lider ` +
          `${U.lider}); accion = ${fila ? fila.accion : '-'}.`,
      };
    },
  );

  // E. Solo el superadministrador anula un documento. La matriz de permisos concede
  // documentos/anular unicamente por el comodin del superadministrador; para auxiliar_almacen y
  // lider_almacen la fila esta en false. Control positivo: el superadministrador SI anula; luego
  // el lider y el auxiliar son rechazados con MDPER.
  await prueba(
    cli,
    'E. Solo el superadministrador anula; lider y auxiliar rechazados',
    async () => {
      await sembrarUsuarios(cli);
      const doc = await sembrarStock(cli, 'PR-000088', 'ANUPERM', '01', 20, '2028-01-01');
      const just = JSON.stringify({
        justificacion: 'Prueba del permiso exclusivo de anulacion.',
      });

      // Control positivo: el superadministrador anula sin tropiezo.
      await cli.query('savepoint sp_super');
      await comoUsuario(cli, U.super);
      const rsuper = await cli.query(
        'select public.anular_documento($1,$2::jsonb) as c',
        [doc, just],
      );
      const superAnulo = !!rsuper.rows[0].c;
      await cli.query('rollback to savepoint sp_super'); // descarta la anulacion y vuelve a postgres

      // El lider es rechazado (matriz: lider_almacen documentos/anular = false).
      const eLider = await esperarFallo(
        cli,
        () => cli.query('select public.anular_documento($1,$2::jsonb)', [doc, just]),
        (c) => comoUsuario(c, U.lider),
      );
      const codeLider = eLider?.code ?? null;

      // El auxiliar es rechazado (matriz: auxiliar_almacen documentos/anular = false).
      const eAux = await esperarFallo(
        cli,
        () => cli.query('select public.anular_documento($1,$2::jsonb)', [doc, just]),
        (c) => comoUsuario(c, U.aux),
      );
      const codeAux = eAux?.code ?? null;

      return {
        ok: superAnulo && codeLider === 'MDPER' && codeAux === 'MDPER',
        detalle:
          `Superadministrador anulo (${rsuper.rows[0].c}); lider rechazado con ${codeLider} y ` +
          `auxiliar con ${codeAux} (ambos MDPER, matriz documentos/anular=false).`,
      };
    },
  );

  // F. La anulacion fuera del plazo se rechaza (regla R16, parametro plazo_anulacion_dias, 30 por
  // defecto). Control positivo: dentro del plazo (documento recien registrado) el superadministrador
  // anula; al envejecer el mismo documento 40 dias, el unico cambio es la fecha, y la anulacion se
  // rechaza con MDR16.
  await prueba(
    cli,
    'F. Anulacion fuera del plazo de 30 dias rechazada (R16)',
    async () => {
      await sembrarUsuarios(cli);
      const doc = await sembrarStock(cli, 'PR-000088', 'PLAZO', '01', 15, '2028-01-01');
      const just = JSON.stringify({ justificacion: 'Prueba del plazo de anulacion.' });

      // Control positivo: dentro del plazo, anula.
      await cli.query('savepoint sp_dentro');
      await comoUsuario(cli, U.super);
      const dentro = await cli.query(
        'select public.anular_documento($1,$2::jsonb) as c',
        [doc, just],
      );
      const anuloDentro = !!dentro.rows[0].c;
      await cli.query('rollback to savepoint sp_dentro'); // vuelve a postgres y descarta la anulacion

      // Se envejece el documento mas alla del plazo. La columna fecha_registro no tiene grant de
      // actualizacion para la app; aqui se edita como dueno, que es legitimo para montar el caso.
      await cli.query(
        "update documento set fecha_registro = now() - interval '40 days' where consecutivo = $1",
        [doc],
      );
      const eFuera = await esperarFallo(
        cli,
        () => cli.query('select public.anular_documento($1,$2::jsonb)', [doc, just]),
        (c) => comoUsuario(c, U.super),
      );
      const code = eFuera?.code ?? null;

      return {
        ok: anuloDentro && code === 'MDR16',
        detalle:
          `Dentro del plazo anulo (${dentro.rows[0].c}); con 40 dias de antiguedad el codigo fue ` +
          `${code} (se esperaba MDR16).`,
      };
    },
  );

  // G. Un documento cerrado no se modifica ni se borra por escritura directa desde la app. La
  // tabla documento concede a authenticated solo lectura: ni UPDATE ni DELETE. Control positivo:
  // como dueno, ambas sentencias SI afectan la fila (se usa un documento sin movimientos hijos
  // para que el DELETE del control no choque con la clave foranea del kardex). Como app, las dos
  // se rechazan con 42501.
  await prueba(
    cli,
    'G. Documento cerrado: UPDATE y DELETE directos rechazados',
    async () => {
      await sembrarUsuarios(cli);
      await cli.query(
        `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, usuario_id)
       values ('PRUEBA-DOCCERR','recepcion','F-CERR','01','cerrada',$1)`,
        [U.lider],
      );
      const doc = 'PRUEBA-DOCCERR';
      const sqlUpd = "update documento set estado = 'borrador' where consecutivo = $1";
      const sqlDel = 'delete from documento where consecutivo = $1';

      // Control positivo UPDATE como dueno.
      await cli.query('savepoint c1');
      const cu = await cli.query(sqlUpd, [doc]);
      const ctrlUpd = cu.rowCount === 1;
      await cli.query('rollback to savepoint c1');

      // Control positivo DELETE como dueno (documento sin movimientos hijos).
      await cli.query('savepoint c2');
      const cd = await cli.query(sqlDel, [doc]);
      const ctrlDel = cd.rowCount === 1;
      await cli.query('rollback to savepoint c2');

      // Como app: UPDATE rechazada.
      const eUpd = await esperarFallo(
        cli,
        () => cli.query(sqlUpd, [doc]),
        (c) => comoUsuario(c, U.aux),
      );
      const codeUpd = eUpd?.code ?? null;

      // Como app: DELETE rechazada.
      const eDel = await esperarFallo(
        cli,
        () => cli.query(sqlDel, [doc]),
        (c) => comoUsuario(c, U.aux),
      );
      const codeDel = eDel?.code ?? null;

      return {
        ok: ctrlUpd && ctrlDel && codeUpd === '42501' && codeDel === '42501',
        detalle:
          `Control dueno: UPDATE afecto ${cu.rowCount} fila, DELETE afecto ${cd.rowCount} fila. ` +
          `Como app: UPDATE ${codeUpd} y DELETE ${codeDel} (ambos 42501; documento no tiene grant ` +
          `de update ni de delete para authenticated).`,
      };
    },
  );

  // H. Un insumo con un campo que no le aplica es rechazado. La categoria insumo exige marca,
  // vida_util y unidad de medida normativa, y prohibe principio activo, forma farmaceutica,
  // concentracion, clases de riesgo y serie. Es la unica categoria sin prueba propia: el Paso 3 ya
  // probo el dispositivo (principio activo indebido) y el reactivo (escala de riesgo indebida).
  // Control positivo: la matriz valida el insumo base; al agregar principio_activo lo marca
  // sobrante y crear_producto lo rechaza con MDR01, respaldado por la restriccion
  // chk_producto_aplicabilidad de la tabla.
  await prueba(
    cli,
    'H. Insumo con un campo que no le aplica rechazado (R1)',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.lider); // maestros/editar
      const base = {
        descripcion: 'Insumo de prueba',
        categoria: 'insumo',
        marca: 'Marca X',
        vida_util: '36 meses',
        unidad_medida_normativa_id: '1',
      };
      const vOk = await cli.query(
        'select public.validar_aplicabilidad($1::categoria_producto,$2::jsonb) as r',
        ['insumo', JSON.stringify(base)],
      );
      const validoBase = vOk.rows[0].r.valido === true;

      const malo = { ...base, principio_activo: 'Acetaminofen' }; // no aplica al insumo
      const vMal = await cli.query(
        'select public.validar_aplicabilidad($1::categoria_producto,$2::jsonb) as r',
        ['insumo', JSON.stringify(malo)],
      );
      const sobrantes = vMal.rows[0].r.no_aplicables_con_valor || [];
      const detectaSobrante =
        Array.isArray(sobrantes) && sobrantes.includes('principio_activo');

      let code = null;
      try {
        await cli.query('select public.crear_producto($1::jsonb)', [
          JSON.stringify(malo),
        ]);
      } catch (e) {
        code = e.code;
      }
      return {
        ok: validoBase && detectaSobrante && code === 'MDR01',
        detalle:
          `La matriz valida el insumo base (valido=${validoBase}); con principio_activo lo marca ` +
          `sobrante (${JSON.stringify(sobrantes)}) y crear_producto lo rechaza con codigo ${code} ` +
          `(MDR01 / chk_producto_aplicabilidad).`,
      };
    },
  );

  // Nota sobre R7 y R9. No se prueban aqui en tiempo de ejecucion porque son reglas estructurales
  // ya verificadas en la lista del Paso 3: no existe tabla ni columna de saldo almacenado (el saldo
  // se calcula sumando movimientos, R7) ni columna de valor monetario en parte alguna del esquema
  // (inventario sin valorizacion, R9). Una prueba de ejecucion no aportaria: lo que las garantiza
  // es la ausencia de esas estructuras, comprobable leyendo el esquema. Se deja anotado para que
  // nadie las confunda mas adelante con vacios de cobertura.

  console.log(
    '\n=== Pruebas de cierre de ejecucion de funciones (arreglo de raiz) ===\n',
  );

  // Las funciones internas nacen cerradas (funciones/0014). Ningun rol de la API puede
  // invocarlas: ni authenticated (usuario con sesion) ni anon (sin sesion alguna). Se prueba el
  // par mas grave -registrar_bitacora, que de estar abierta falsearia la evidencia, y
  // siguiente_consecutivo, que de estar abierta quemaria numeros de acta- en los dos modos, y se
  // demuestra con dos controles positivos que el cierre no rompe nada: la funcion SI corre como
  // dueno (postgres), y una funcion de negocio completa SI la usa por dentro.

  // Simula el navegador sin sesion: rol anon y sin request.jwt.claims (auth.uid() es nulo).
  async function comoAnon(c) {
    await c.query("select set_config('request.jwt.claims', '', true)");
    await c.query('set role anon');
  }

  // I. registrar_bitacora cerrada a la API, en los dos modos, con control positivo como dueno.
  await prueba(
    cli,
    'I. Invocar registrar_bitacora desde la API (authenticated y anon) es rechazado',
    async () => {
      await sembrarUsuarios(cli);
      const sql =
        "select public.registrar_bitacora('prueba','documento','X', '{}'::jsonb)";
      // Control positivo: como dueno (postgres) la funcion SI ejecuta y escribe su asiento.
      await cli.query('savepoint control');
      let corrioComoDueno = false;
      try {
        await cli.query(sql);
        corrioComoDueno = true;
      } catch {
        corrioComoDueno = false;
      }
      await cli.query('rollback to savepoint control');
      // Como usuario autenticado: rechazada por falta de privilegio de ejecucion.
      const eAuth = await esperarFallo(
        cli,
        () => cli.query(sql),
        (c) => comoUsuario(c, U.aux),
      );
      const codeAuth = eAuth?.code ?? null;
      const msgAuth = eAuth?.message ?? '';
      // Sin sesion alguna (rol anon, como el navegador antes de entrar): tambien rechazada.
      const eAnon = await esperarFallo(
        cli,
        () => cli.query(sql),
        (c) => comoAnon(c),
      );
      const codeAnon = eAnon?.code ?? null;
      const esFuncion = /registrar_bitacora|permiso|permission|function/i.test(msgAuth);
      return {
        ok: corrioComoDueno && codeAuth === '42501' && codeAnon === '42501' && esFuncion,
        detalle:
          `Control como dueno: ejecuta=${corrioComoDueno}. Como authenticated: rechazada con ` +
          `codigo ${codeAuth}. Como anon (sin sesion): rechazada con codigo ${codeAnon}. ` +
          `(42501 = sin privilegio de ejecucion sobre la funcion.)`,
      };
    },
  );

  // J. siguiente_consecutivo cerrada a la API, en los dos modos, con control positivo como dueno.
  await prueba(
    cli,
    'J. Invocar siguiente_consecutivo desde la API (authenticated y anon) es rechazado',
    async () => {
      await sembrarUsuarios(cli);
      const sql = "select public.siguiente_consecutivo('recepcion')";
      // Control positivo: como dueno SI entrega un consecutivo (la funcion es valida).
      await cli.query('savepoint control');
      let valorDueno = null;
      try {
        const r = await cli.query(sql);
        valorDueno = r.rows[0].siguiente_consecutivo;
      } catch {
        valorDueno = null;
      }
      await cli.query('rollback to savepoint control');
      // Como authenticated: rechazada.
      const eAuth = await esperarFallo(
        cli,
        () => cli.query(sql),
        (c) => comoUsuario(c, U.aux),
      );
      const codeAuth = eAuth?.code ?? null;
      // Como anon: rechazada.
      const eAnon = await esperarFallo(
        cli,
        () => cli.query(sql),
        (c) => comoAnon(c),
      );
      const codeAnon = eAnon?.code ?? null;
      return {
        ok: Boolean(valorDueno) && codeAuth === '42501' && codeAnon === '42501',
        detalle:
          `Control como dueno entrego el consecutivo ${valorDueno}. Como authenticated: ` +
          `rechazada con codigo ${codeAuth}. Como anon (sin sesion): rechazada con codigo ` +
          `${codeAnon}. Nadie puede quemar numeros de acta desde la API.`,
      };
    },
  );

  // K. El cierre no rompe el dominio: una funcion de negocio abierta sigue funcionando entera,
  //    lo que demuestra que por dentro SI alcanza a las funciones internas cerradas (consecutivo
  //    y bitacora), porque las invoca con el privilegio del dueno, no del rol de la API.
  await prueba(
    cli,
    'K. registrar_recepcion (abierta) funciona de extremo a extremo pese al cierre interno',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.lider);
      const cab = { almacen_destino: '01', numero_factura: 'F-CIERRE-1' };
      const lineas = [
        {
          producto_codigo: 'PR-000088',
          lote: 'CIERRE1',
          fecha_vencimiento: '2027-05-01',
          cantidad_recibida: 7,
          cumple_administrativa: true,
          cumple_tecnica: true,
          registro_sanitario_id: RS['PR-000088'],
        },
      ];
      let consecutivo = null;
      let code = null;
      try {
        const r = await cli.query(
          'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
          [JSON.stringify(cab), JSON.stringify(lineas)],
        );
        consecutivo = r.rows[0].c;
      } catch (e) {
        code = e.code;
      }
      // Confirma que por dentro se escribio la bitacora (funcion cerrada a la API) a nombre del
      // usuario de la sesion, no de nadie.
      await comoPostgres(cli);
      let asientos = 0;
      if (consecutivo) {
        const b = await cli.query(
          "select count(*)::int as n from bitacora where accion = 'registrar_recepcion' and usuario_id = $1",
          [U.lider],
        );
        asientos = b.rows[0].n;
      }
      return {
        ok: Boolean(consecutivo) && code === null && asientos >= 1,
        detalle:
          `La recepcion abierta genero el consecutivo ${consecutivo} (error=${code}) y dejo ` +
          `${asientos} asiento(s) de bitacora a nombre del usuario de la sesion. El consecutivo y ` +
          `la bitacora, cerrados a la API, SI son alcanzables desde dentro de la funcion de negocio.`,
      };
    },
  );

  // L. La invariante se comprueba sola contra el catalogo real. En lugar de confiar en que el
  //    cierre siga puesto, se consulta a la base que funciones del esquema public estan abiertas a
  //    los roles de la API y se contrastan con la lista blanca autorizada (la misma que aplica
  //    funciones/9999). Si apareciera cualquiera abierta de mas -por ejemplo, porque una migracion
  //    creo una funcion nueva, que nace abierta por omision, y nadie reaplico el cierre- esta
  //    prueba FALLA nombrandola. Es la red que convierte "acuerdese de reaplicar seguridad" en una
  //    regla que se impone sola, atando el mismo defecto que ya corregimos pero desplazado en el
  //    tiempo. El mismo verificador corre, ademas, al final de bd:migrar y de bd:aplicar-seguridad.
  await prueba(
    cli,
    'L. Ninguna funcion del esquema public queda abierta a la API fuera de la lista autorizada',
    async () => {
      const abiertas = await funcionesAbiertasDeMas(cli);
      return {
        ok: abiertas.length === 0,
        detalle:
          abiertas.length === 0
            ? 'El catalogo confirma la invariante: toda funcion nace cerrada y solo estan abiertas ' +
              'las de la lista autorizada (hora_servidor a anon y authenticated; ayudantes, ' +
              'validacion y funciones de negocio a authenticated).'
            : 'Quedaron funciones abiertas de mas:\n' + describirViolaciones(abiertas),
      };
    },
  );

  // L-bis. La invariante hermana para las VISTAS, comprobada contra el catalogo real. Ninguna vista
  //    del esquema public debe estar legible por la API fuera de la lista autorizada, y toda vista
  //    autorizada debe declararse con security_invoker = true (de lo contrario correria como su
  //    dueno y saltaria la RLS de sus tablas base, dejando ver filas que debian ocultarse). Es la
  //    red que convierte "acuerdese de cerrar las vistas" en una regla que se impone sola; el mismo
  //    verificador corre al final de bd:migrar y de bd:aplicar-seguridad, esta ultima con parada.
  await prueba(
    cli,
    'L-bis. Ninguna vista del esquema public queda expuesta de mas ni sin security_invoker',
    async () => {
      const vistas = await vistasExpuestasDeMas(cli);
      // La lista de vistas autorizadas se nombra desde el propio verificador y no se transcribe
      // aqui: el mensaje decia "solo vw_saldo y vw_proveedor_seleccionable" cuando ya eran cinco, y
      // un detalle que miente sobre lo que acaba de comprobar es peor que no tenerlo.
      const nombradas = VISTAS_LECTURA_AUTORIZADAS.map((v) => v.nombre).join(', ');
      return {
        ok: vistas.length === 0,
        detalle:
          vistas.length === 0
            ? `El catalogo confirma la invariante: las ${VISTAS_LECTURA_AUTORIZADAS.length} vistas ` +
              `legibles por authenticated son exactamente las autorizadas (${nombradas}), todas con ` +
              'security_invoker = true, de modo que respetan la RLS de quien consulta. Ninguna vista ' +
              'queda abierta a anon ni fuera de la lista autorizada.'
            : 'Hay vistas que incumplen el cierre:\n' +
              describirViolacionesVistas(vistas),
      };
    },
  );

  // L2. La funcion SQL de aplicabilidad no se escribe a mano: se genera de la fuente unica
  //     src/dominio/aplicabilidad.matriz.json, el mismo archivo que consume la logica de dominio
  //     del front. Esta comprobacion contrasta el archivo 0003 comiteado contra lo que ese JSON
  //     genera; si alguien edito la matriz en un solo lado, FALLA aqui. No toca la base: es una
  //     comparacion de archivos, parte de la malla de confirmacion antes de comitear.
  await prueba(
    cli,
    'L2. La funcion validar_aplicabilidad coincide con la matriz unica (src/dominio/aplicabilidad.matriz.json)',
    async () => {
      const r = verificarAplicabilidad();
      return { ok: r.ok, detalle: r.mensaje };
    },
  );

  console.log('\n=== Pruebas del Paso 5 (modulo M01, seguridad y acceso) ===\n');

  // M1. Un usuario sin el permiso requerido que invoca una funcion de negocio directamente, como
  //     lo haria cualquiera con la clave publica del navegador, es rechazado con MDPER antes de que
  //     la funcion toque dato alguno. El tecnico tiene recepcion.crear = false en la matriz; el
  //     lider lo tiene en true y sirve de control positivo. Demuestra el numeral 4 del CLAUDE.md:
  //     la barrera real es el permiso en la base, no la interfaz.
  await prueba(
    cli,
    'M1. Invocar una funcion sin permiso es rechazado con MDPER',
    async () => {
      await sembrarUsuarios(cli);
      const cab = { almacen_destino: '01', numero_factura: 'F-M01' };
      const lineas = [
        {
          producto_codigo: 'PR-000088',
          lote: 'M01A',
          fecha_vencimiento: '2027-05-01',
          cantidad_recibida: 3,
          cumple_administrativa: true,
          cumple_tecnica: true,
          registro_sanitario_id: RS['PR-000088'],
        },
      ];
      const sql = 'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c';
      const args = [JSON.stringify(cab), JSON.stringify(lineas)];
      // Control positivo: el lider (recepcion.crear = true) SI puede.
      await cli.query('savepoint control');
      await comoUsuario(cli, U.lider);
      let consecutivoControl = null;
      try {
        const r = await cli.query(sql, args);
        consecutivoControl = r.rows[0].c;
      } catch {
        consecutivoControl = null;
      }
      await comoPostgres(cli);
      await cli.query('rollback to savepoint control');
      // El tecnico (recepcion.crear = false) debe ser rechazado con MDPER.
      await comoUsuario(cli, U.tecnico);
      let code = null;
      try {
        await cli.query(sql, args);
      } catch (e) {
        code = e.code;
      }
      return {
        ok: Boolean(consecutivoControl) && code === 'MDPER',
        detalle:
          `Control: el lider genero el consecutivo ${consecutivoControl}. El tecnico, sin el ` +
          `permiso recepcion.crear, fue rechazado con codigo ${code}. El permiso vive en la base, ` +
          `no en la interfaz.`,
      };
    },
  );

  // M2. Un usuario no puede leer el kardex de un almacen que no tiene asignado. El usuario ajeno
  //     esta asignado solo al almacen 02; al consultar movimientos del 01 no ve ninguna fila,
  //     mientras que el lider (asignado al 01) si las ve. Es la politica de lectura por almacen
  //     (almacen_asignado), no un filtro de la interfaz, la que oculta el dato.
  await prueba(
    cli,
    'M2. Leer el kardex de un almacen no asignado no devuelve filas',
    async () => {
      await sembrarUsuarios(cli);
      await sembrarStock(cli, 'PR-000088', 'M02A', '01', 10, '2027-01-01');
      const sql =
        "select count(*)::int as n from movimiento_kardex where almacen_codigo = '01'";
      // Control: el lider, asignado al 01, SI ve los movimientos.
      await cli.query('savepoint control');
      await comoUsuario(cli, U.lider);
      const visibleLider = (await cli.query(sql)).rows[0].n;
      await comoPostgres(cli);
      await cli.query('rollback to savepoint control');
      // El ajeno, asignado solo al 02, NO ve nada del 01.
      await comoUsuario(cli, U.ajeno);
      const visibleAjeno = (await cli.query(sql)).rows[0].n;
      return {
        ok: visibleLider >= 1 && visibleAjeno === 0,
        detalle:
          `El lider (asignado al 01) ve ${visibleLider} movimiento(s) del almacen 01; el ajeno ` +
          `(asignado solo al 02) ve ${visibleAjeno}. La politica de lectura por almacen aisla el ` +
          `dato de los almacenes no asignados.`,
      };
    },
  );

  // M3. Toda escritura en una tabla de administracion deja rastro en bitacora. El superadministrador
  //     edita un permiso por escritura directa (autorizada por su politica, sin pasar por ninguna
  //     funcion); el trigger de auditoria (migration 0014) escribe el asiento con el autor, la
  //     operacion y los valores antes y despues. Confirma, ademas, que el sello de ultimo_ingreso
  //     NO se audita: registrar_ingreso no agrega ruido a la bitacora.
  await prueba(
    cli,
    'M3. Un cambio administrativo deja asiento en bitacora (trigger de auditoria)',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.super);
      await cli.query(
        'update permiso set permitido = true ' +
          "where rol = 'auxiliar_almacen' and modulo = 'maestros' and accion = 'editar'",
      );
      // Sello de ingreso del propio super: no debe generar asiento (solo toca ultimo_ingreso).
      await cli.query('select public.registrar_ingreso()');
      await comoPostgres(cli);
      const asiento = await cli.query(
        'select accion, entidad, entidad_id from bitacora ' +
          "where entidad = 'permiso' and usuario_id = $1",
        [U.super],
      );
      const ruidoIngreso = await cli.query(
        'select count(*)::int as n from bitacora ' +
          "where entidad = 'usuario' and usuario_id = $1",
        [U.super],
      );
      const fila = asiento.rows[0];
      return {
        ok:
          asiento.rowCount === 1 &&
          fila.accion === 'actualizar' &&
          fila.entidad_id === 'auxiliar_almacen/maestros/editar' &&
          ruidoIngreso.rows[0].n === 0,
        detalle:
          `La edicion del permiso dejo ${asiento.rowCount} asiento(s): accion=${fila?.accion}, ` +
          `entidad=${fila?.entidad}, id=${fila?.entidad_id}. El sello de ultimo_ingreso no ` +
          `genero asiento (${ruidoIngreso.rows[0].n} filas de usuario). El rastro cubre lo que ` +
          `hace una persona con sesion, sin inundarse con cada inicio de sesion.`,
      };
    },
  );

  // M4. registrar_ingreso solo puede sellar la hora del propio usuario de la sesion. No recibe
  //     identificador alguno, de modo que nadie puede sellar el ingreso de otro ni aunque invoque
  //     la funcion por HTTP. Ademas, la escritura directa sobre usuario esta reservada al
  //     superadministrador por politica: un usuario corriente no puede actualizar ninguna fila de
  //     usuario, ni la suya, salvo por esta funcion SECURITY DEFINER acotada a auth.uid().
  await prueba(
    cli,
    'M4. registrar_ingreso sella solo la fila del usuario de la sesion',
    async () => {
      await sembrarUsuarios(cli);
      // Escritura directa como usuario corriente: la politica no deja tocar ninguna fila.
      await comoUsuario(cli, U.aux);
      const directoAjeno = await cli.query(
        'update usuario set ultimo_ingreso = now() where id = $1',
        [U.lider],
      );
      const directoPropio = await cli.query(
        'update usuario set ultimo_ingreso = now() where id = $1',
        [U.aux],
      );
      // La funcion SECURITY DEFINER si sella, pero solo la fila del usuario de la sesion.
      await cli.query('select public.registrar_ingreso()');
      await comoPostgres(cli);
      const r = await cli.query(
        'select id, ultimo_ingreso from usuario where id in ($1,$2)',
        [U.aux, U.lider],
      );
      const porId = Object.fromEntries(r.rows.map((f) => [f.id, f.ultimo_ingreso]));
      return {
        ok:
          directoAjeno.rowCount === 0 &&
          directoPropio.rowCount === 0 &&
          porId[U.aux] !== null &&
          porId[U.lider] === null,
        detalle:
          `Escritura directa como auxiliar: ${directoAjeno.rowCount} fila(s) de otro y ` +
          `${directoPropio.rowCount} de si mismo (ambas 0, la politica la reserva al ` +
          `superadministrador). Tras registrar_ingreso, el auxiliar quedo sellado ` +
          `(${porId[U.aux] !== null}) y la fila del lider intacta (${porId[U.lider] === null}).`,
      };
    },
  );

  // M5. La matriz de permisos solo la altera el superadministrador (numeral 4.6). La pantalla
  //     muestra la casilla editable unicamente a ese rol, pero esa es comodidad: la barrera real
  //     es la politica de la tabla permiso. Esta prueba habla directo con la base, sin pasar por
  //     la interfaz. Como superadministrador, un UPDATE si afecta la fila. Como auxiliar, el mismo
  //     UPDATE afecta 0 filas (la politica lo filtra, sin lanzar error) y un INSERT es rechazado
  //     con el codigo 42501 de violacion de politica. El INSERT va de ultimo porque al lanzar
  //     aborta la transaccion; su resultado se resuelve dentro del catch, y el finally de prueba
  //     revierte todo.
  await prueba(
    cli,
    'M5. Solo el superadministrador altera la matriz de permisos (RLS de permiso)',
    async () => {
      await sembrarUsuarios(cli);
      // Como superadministrador: el cambio de un permiso existente si se aplica.
      await comoUsuario(cli, U.super);
      const ctrlSuper = await cli.query(
        'update permiso set permitido = false ' +
          "where rol = 'auxiliar_almacen' and modulo = 'recepcion' and accion = 'consultar'",
      );
      // Como auxiliar: el mismo UPDATE no afecta ninguna fila (la politica lo filtra).
      await comoUsuario(cli, U.aux);
      const updAux = await cli.query(
        'update permiso set permitido = false ' +
          "where rol = 'auxiliar_almacen' and modulo = 'recepcion' and accion = 'consultar'",
      );
      // Como auxiliar: insertar un permiso nuevo es rechazado por la politica (42501).
      try {
        await cli.query(
          'insert into permiso (rol, modulo, accion, permitido) ' +
            "values ('auxiliar_almacen', 'documentos', 'crear', true)",
        );
        return {
          ok: false,
          detalle:
            'La base acepto que un auxiliar insertara un permiso; la politica no lo bloqueo.',
        };
      } catch (e) {
        return {
          ok: ctrlSuper.rowCount === 1 && updAux.rowCount === 0 && e.code === '42501',
          detalle:
            `El superadministrador actualizo ${ctrlSuper.rowCount} fila(s) de permiso. El auxiliar ` +
            `no actualizo ninguna (${updAux.rowCount}, la politica la filtra) y su INSERT fue ` +
            `rechazado con el codigo ${e.code} (42501 = violacion de politica). La matriz solo la ` +
            `altera el superadministrador, escribiendo directo contra la base.`,
        };
      }
    },
  );

  // =========================================================================================
  console.log('\n=== Pruebas del Paso 7: configuracion institucional (M02) ===\n');
  // =========================================================================================

  // P7-1. Los parametros del sistema solo los altera el superadministrador (CLAUDE.md, numeral
  //       4.6). La pantalla de configuracion muestra los editores de semaforo, bloqueo de sesion
  //       y sigla solo a ese rol, pero la barrera real es la politica parametro_actualizacion.
  //       Esta prueba habla directo con la base: como superadministrador el UPDATE afecta la fila;
  //       como auxiliar el mismo UPDATE afecta 0 filas (la politica lo filtra) y un INSERT es
  //       rechazado con 42501. El INSERT va al final porque al lanzar aborta la transaccion.
  await prueba(
    cli,
    'P7-1. Solo el superadministrador altera un parametro (RLS de parametro)',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.super);
      const ctrlSuper = await cli.query(
        "update parametro set valor = '7' where clave = 'semaforo_verde_meses'",
      );
      await comoUsuario(cli, U.aux);
      const updAux = await cli.query(
        "update parametro set valor = '7' where clave = 'semaforo_verde_meses'",
      );
      try {
        await cli.query(
          'insert into parametro (clave, valor, tipo, descripcion) ' +
            "values ('clave_inventada', 'x', 'texto', 'intruso')",
        );
        return {
          ok: false,
          detalle:
            'La base acepto que un auxiliar insertara un parametro; la politica no lo bloqueo.',
        };
      } catch (e) {
        return {
          ok: ctrlSuper.rowCount === 1 && updAux.rowCount === 0 && e.code === '42501',
          detalle:
            `El superadministrador actualizo ${ctrlSuper.rowCount} parametro(s). El auxiliar no ` +
            `actualizo ninguno (${updAux.rowCount}, la politica lo filtra) y su INSERT fue ` +
            `rechazado con el codigo ${e.code} (42501 = violacion de politica). Los umbrales y ` +
            `demas parametros solo los cambia el superadministrador, escribiendo directo a la base.`,
        };
      }
    },
  );

  // P7-2. La sigla institucional no se puede cambiar una vez emitida la primera acta de recepcion
  //       (trigger interno.proteger_sigla_institucional, redefinido en la migracion 0017). El
  //       trigger pregunta a la TABLA DE DOCUMENTOS si existe alguna acta de recepcion: si existe,
  //       el cambio se rechaza con el codigo MDSIG. La barrera protege la trazabilidad de los
  //       consecutivos ya impresos. El cambio excepcional queda documentado en docs/11 y solo lo
  //       hace quien tiene acceso directo a la base (auth.uid() nulo): esta prueba confirma ambos
  //       lados -bloqueo con sesion, paso libre sin sesion- insertando antes una acta real de
  //       recepcion para situarse en "ya hubo actas".
  await prueba(
    cli,
    'P7-2. La sigla se bloquea tras la primera acta de recepcion (trigger MDSIG)',
    async () => {
      await sembrarUsuarios(cli);
      // Situa el escenario "ya se emitio al menos un acta": inserta una acta de recepcion real en la
      // tabla de documentos. Se hace como postgres (dueno); se revierte con la transaccion de la prueba.
      await cli.query(
        `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, usuario_id)
         values ('PRUEBA-ACTA-SIGLA','recepcion','F-SIGLA','01','cerrada',$1)`,
        [U.lider],
      );
      // Con sesion de superadministrador, el cambio de sigla se rechaza con MDSIG.
      const eBloqueo = await esperarFallo(
        cli,
        () =>
          cli.query(
            "update parametro set valor = 'XX' where clave = 'sigla_institucional'",
          ),
        (c) => comoUsuario(c, U.super),
      );
      const codigoBloqueo = eBloqueo?.code ?? null;
      await comoPostgres(cli);
      // Sin sesion (auth.uid() nulo), por acceso directo a la base, el cambio excepcional procede.
      const escape = await cli.query(
        "update parametro set valor = 'XX' where clave = 'sigla_institucional'",
      );
      return {
        ok: codigoBloqueo === 'MDSIG' && escape.rowCount === 1,
        detalle:
          `Con sesion de superadministrador el cambio de sigla fue rechazado con el codigo ` +
          `${codigoBloqueo} (se esperaba MDSIG). Por acceso directo a la base, sin sesion, el ` +
          `cambio excepcional (docs/11) afecto ${escape.rowCount} fila. La sigla queda sellada ` +
          `para quien opera por la aplicacion una vez que hay actas con consecutivo emitido.`,
      };
    },
  );

  // P7-3. El logotipo institucional tiene barreras de integridad en la base (migracion 0015):
  //       formato admitido (solo PNG desde la migracion 0047; el SVG se prueba en M18-01), tamano
  //       maximo y firma PNG coherente. La pantalla las
  //       repite para dar aviso inmediato, pero la barrera real es la restriccion CHECK: un
  //       contenido que las incumpla es rechazado aunque se inserte directo, sin pasar por la
  //       interfaz. El ancho minimo y la transparencia NO se prueban aqui: son recomendaciones de
  //       calidad que la base no impone (solo las juzga la interfaz).
  await prueba(
    cli,
    'P7-3. La base rechaza un logotipo con formato, tamano o firma invalidos (CHECK)',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.super);
      const pngValido =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      // Control: un PNG bien formado, dentro del tope, SI se inserta.
      await cli.query('savepoint sp_ok');
      const ins = await cli.query(
        "insert into logotipo_version (contenido, tipo_mime) values ($1, 'image/png') returning id",
        [pngValido],
      );
      const insertoValido = ins.rowCount === 1;
      await cli.query('rollback to savepoint sp_ok');

      // Las tres barreras de integridad se prueban con la forma unica esperarFallo: cada insert se
      // espera rechazado, y el retorno automatico al punto de guardado deja la transaccion lista
      // para el siguiente. El rol de superadministrador se preservo (se fijo antes).

      // Formato no admitido (JPEG): rechazado por chk_logotipo_solo_png (antes chk_logotipo_mime).
      const eMime = await esperarFallo(cli, () =>
        cli.query(
          "insert into logotipo_version (contenido, tipo_mime) values ($1, 'image/jpeg')",
          [pngValido],
        ),
      );
      const codMime = eMime?.code ?? null;

      // Tamano por encima del tope: rechazado por chk_logotipo_tamano. Mime y firma correctos para
      // aislar la barrera de tamano.
      const eTam = await esperarFallo(cli, () =>
        cli.query(
          "insert into logotipo_version (contenido, tipo_mime) values ($1, 'image/png')",
          ['iVBORw0K' + 'A'.repeat(699993)],
        ),
      );
      const codTam = eTam?.code ?? null;

      // Firma PNG incoherente: mime image/png pero el contenido no empieza por la firma: rechazado
      // por chk_logotipo_firma_png.
      const eFirma = await esperarFallo(cli, () =>
        cli.query(
          "insert into logotipo_version (contenido, tipo_mime) values ($1, 'image/png')",
          ['AAAAAAAAbase64sinfirmapng'],
        ),
      );
      const codFirma = eFirma?.code ?? null;
      await comoPostgres(cli);

      const todasCheck =
        codMime === '23514' && codTam === '23514' && codFirma === '23514';
      return {
        ok: insertoValido && todasCheck,
        detalle:
          `El PNG valido se inserto (${insertoValido}). Rechazos por restriccion CHECK (23514): ` +
          `formato=${codMime}, tamano=${codTam}, firma=${codFirma}. Las barreras de integridad del ` +
          `logotipo viven en la base y no se eluden desde el navegador; el ancho y la transparencia ` +
          `quedan como recomendaciones de la interfaz, no como barreras.`,
      };
    },
  );

  // P7-4. El estado de la numeracion se consulta con consecutivos_estado, abierta a authenticated
  //       (cierre 9999), que solo LEE el contador sin avanzarlo. En cambio siguiente_consecutivo,
  //       que SI avanza el contador, nace cerrada: la API no puede invocarla. Esta prueba confirma
  //       la asimetria -lectura abierta, avance cerrado- hablando directo con la base como usuario
  //       de la aplicacion, que es la demostracion del numeral 4.6 para este modulo.
  await prueba(
    cli,
    'P7-4. consecutivos_estado se lee desde la app; siguiente_consecutivo sigue cerrada',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.aux);
      const estado = await cli.query('select * from public.consecutivos_estado()');
      const filas = estado.rowCount;
      // Paso que se espera rechazado: avanzar la numeracion sigue cerrado a la app. esperarFallo
      // toma el punto de guardado y vuelve a el, de modo que el rechazo no deja la transaccion
      // abortada. El rol del auxiliar se preservo porque se fijo antes del punto de guardado.
      const eCerrada = await esperarFallo(cli, () =>
        cli.query("select public.siguiente_consecutivo('recepcion')"),
      );
      const codCerrada = eCerrada?.code ?? null;
      await comoPostgres(cli);
      return {
        // NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). El censo pasa de 10 a 12 series de
        // consecutivo: se agregan DV (devolucion al proveedor) y SL (solicitud de liberacion de
        // cuarentena). Lo que se actualiza es el CENSO, no la exigencia: la prueba sigue
        // comprobando que consecutivos_estado se lee desde la aplicacion sin avanzar el contador y
        // que siguiente_consecutivo sigue cerrada. Este numero es, ademas, lo que mantiene juntas
        // las dos listas de tipos de consecutivo -la de siguiente_consecutivo y la de
        // consecutivos_estado-, que viven en archivos distintos (asunto P36 de docs/13).
        ok: filas === 12 && codCerrada === '42501',
        detalle:
          `Como usuario de la aplicacion, consecutivos_estado devolvio ${filas} fila(s) (las 12 ` +
          `series de consecutivo) sin avanzar el contador. La llamada a siguiente_consecutivo ` +
          `fue rechazada con el codigo ${codCerrada} (42501 = sin privilegio de ejecucion): avanzar ` +
          `la numeracion sigue reservado a las funciones de negocio, que la invocan como duenas.`,
      };
    },
  );

  // P7-5. Una recepcion que FALLA no consume numeracion (contador transaccional, migracion 0017).
  //       Antes, con secuencias, un intento revertido quemaba un numero y abria un hueco en la
  //       serie, contra la trazabilidad (regla R5). Ahora el numero vive en el contador de la fila
  //       de control, que se incrementa dentro de la transaccion del grabado: si esa transaccion se
  //       revierte, el incremento se deshace y el numero vuelve a estar disponible. La prueba lo
  //       demuestra dentro de la transaccion de la prueba: emite una recepcion (consecutivo c1),
  //       revierte hasta un punto de guardado anterior a ella y vuelve a emitir (c2); si no hubo
  //       hueco, c2 reutiliza el numero de c1, de modo que c1 === c2.
  await prueba(
    cli,
    'P7-5. Una recepcion revertida no consume numeracion (sin hueco)',
    async () => {
      await sembrarUsuarios(cli);
      const linea = JSON.stringify([
        {
          producto_codigo: 'PR-000088',
          lote: 'GAP',
          fecha_vencimiento: '2027-01-01',
          cantidad_recibida: 1,
          cumple_administrativa: true,
          cumple_tecnica: true,
          registro_sanitario_id: RS['PR-000088'],
        },
      ]);
      await comoUsuario(cli, U.lider);
      // Primer intento: toma un consecutivo y luego se revierte al punto de guardado anterior.
      await cli.query('savepoint sp_intento');
      const r1 = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [JSON.stringify({ almacen_destino: '01', numero_factura: 'F-GAP-1' }), linea],
      );
      const c1 = r1.rows[0].c;
      await cli.query('rollback to savepoint sp_intento');
      // Segundo intento tras revertir el primero: debe recibir el MISMO numero, porque el primero
      // no lo consumio.
      const r2 = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [JSON.stringify({ almacen_destino: '01', numero_factura: 'F-GAP-2' }), linea],
      );
      const c2 = r2.rows[0].c;
      await comoPostgres(cli);
      return {
        ok: !!c1 && c1 === c2,
        detalle:
          `Primer intento (revertido): ${c1}. Segundo intento: ${c2}. Al revertir el primero, su ` +
          `numero quedo disponible y el segundo lo reutilizo (${c1 === c2 ? 'coinciden' : 'NO coinciden'}): ` +
          `la numeracion no deja huecos, ni siquiera ante un intento fallido.`,
      };
    },
  );

  // P7-6. Borde del reinicio anual: el sello de la sigla mira la tabla de documentos, no el contador.
  //       El contador puede estar en cero este ano (reinicio anual) y aun asi existir actas de anos
  //       anteriores cuya sigla no se debe contradecir. La prueba pone el contador de recepcion en
  //       cero para el ano en curso, inserta una acta de un ano anterior y comprueba que el cambio
  //       de sigla con sesion se sigue rechazando con MDSIG: el sello no se enganaria por un
  //       contador en cero.
  await prueba(
    cli,
    'P7-6. El sello de la sigla resiste el reinicio anual (mira documentos, no el contador)',
    async () => {
      await sembrarUsuarios(cli);
      // Contador de recepcion en cero para el ano en curso (simula el reinicio anual recien hecho).
      await cli.query(
        `insert into interno.consecutivo_control (tipo, anio, ultimo_numero)
         values ('recepcion', extract(year from public.hoy_institucional())::int, 0)
         on conflict (tipo) do update set anio = excluded.anio, ultimo_numero = 0`,
      );
      // Acta de un ano ANTERIOR: existe en la tabla de documentos aunque el contador este en cero.
      await cli.query(
        `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, usuario_id)
         values ('2025-LV-000007','recepcion','F-2025','01','cerrada',$1)`,
        [U.lider],
      );
      // Con sesion de superadministrador, el cambio de sigla se sigue rechazando con MDSIG.
      const eBloqueo = await esperarFallo(
        cli,
        () =>
          cli.query(
            "update parametro set valor = 'ZZ' where clave = 'sigla_institucional'",
          ),
        (c) => comoUsuario(c, U.super),
      );
      const codigoBloqueo = eBloqueo?.code ?? null;
      await comoPostgres(cli);
      return {
        ok: codigoBloqueo === 'MDSIG',
        detalle:
          `Con el contador de recepcion en cero este ano pero una acta de 2025 en la tabla, el ` +
          `cambio de sigla fue rechazado con el codigo ${codigoBloqueo} (se esperaba MDSIG). El ` +
          `sello consulta los documentos realmente emitidos, de modo que el reinicio anual del ` +
          `contador no abre una ventana para cambiar la sigla.`,
      };
    },
  );

  // P7-7. Sin acta emitida, la sigla SI se puede cambiar, aunque haya habido intentos fallidos.
  //       Es el reverso de P7-2 y el defecto que la migracion 0017 corrige: antes, mirar la
  //       secuencia sellaba la sigla con solo un intento revertido (que quemaba un numero sin crear
  //       acta). Ahora el sello mira los documentos: si no hay ninguna acta de recepcion, la sigla
  //       no esta sellada. La prueba aisla "no hay acta" (borra las de recepcion dentro de la
  //       transaccion), provoca un intento fallido de recepcion (sin factura: MDR02, que no graba
  //       acta) y comprueba que el cambio de sigla con sesion procede y que no quedo ninguna acta.
  await prueba(
    cli,
    'P7-7. Sin acta emitida la sigla se cambia, pese a intentos fallidos',
    async () => {
      await sembrarUsuarios(cli);
      // Aisla el escenario "no hay acta de recepcion": borra las que pudieran existir (detalle
      // primero por las dependencias). Se hace como postgres y se revierte con la prueba.
      await cli.query(
        "delete from movimiento_kardex where documento_consecutivo in (select consecutivo from documento where tipo = 'recepcion')",
      );
      await cli.query(
        "delete from documento_linea where documento_consecutivo in (select consecutivo from documento where tipo = 'recepcion')",
      );
      await cli.query("delete from documento where tipo = 'recepcion'");
      // Intento de recepcion SIN factura: la regla R2 lo rechaza con MDR02 y no graba acta alguna.
      const linea = JSON.stringify([
        {
          producto_codigo: 'PR-000088',
          lote: 'SINF',
          fecha_vencimiento: '2027-01-01',
          cantidad_recibida: 1,
          cumple_administrativa: true,
          cumple_tecnica: true,
          registro_sanitario_id: RS['PR-000088'],
        },
      ]);
      const eSinFactura = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_destino: '01' }),
            linea,
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const codSinFactura = eSinFactura?.code ?? null;
      // Con sesion de superadministrador, y sin ninguna acta emitida, el cambio de sigla SI procede.
      await comoUsuario(cli, U.super);
      const cambio = await cli.query(
        "update parametro set valor = 'QQ' where clave = 'sigla_institucional'",
      );
      await comoPostgres(cli);
      const actas = await cli.query(
        "select count(*)::int as n from documento where tipo = 'recepcion'",
      );
      const n = actas.rows[0].n;
      return {
        ok: codSinFactura === 'MDR02' && cambio.rowCount === 1 && n === 0,
        detalle:
          `El intento de recepcion sin factura fue rechazado con el codigo ${codSinFactura} (se ` +
          `esperaba MDR02) y no grabo acta: quedan ${n} actas de recepcion. Sin acta emitida, el ` +
          `cambio de sigla con sesion afecto ${cambio.rowCount} fila: la sigla solo se sella cuando ` +
          `existe una acta real, no por un intento fallido que no creo documento.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // Pruebas del Paso 8 (modulo M03, maestros). Se agregan SOLO las barreras que el Paso 8 suma y
  // que ninguna prueba anterior cubre: la matriz de aplicabilidad y la obligatoriedad del registro
  // sanitario en crear_producto (MDR01), el recorte de la vista de proveedores seleccionables, el
  // cierre de escritura de las seis tablas de maestros al usuario sin permiso, y las restricciones
  // del almacen (enum de tipo y formato del codigo). Como siempre, se habla con la base
  // directamente, sin pasar por la interfaz, que es como lo haria quien tomara la clave publica.
  // NOTA DE IMPLEMENTACION. 2026-10-27. Paso 8 (M03). Propuesta por Claude; sujeta a revision.
  // -----------------------------------------------------------------------------------------
  console.log('\n=== Pruebas del Paso 8 (modulo M03, maestros) ===\n');

  // P8-1. crear_producto con un campo que no corresponde a la categoria: rechazado con MDR01. Un
  //       dispositivo medico no admite principio activo (ese campo es de medicamento). Aunque el
  //       resto de la ficha este completa, la matriz lo rechaza porque principio_activo "sobra".
  await prueba(
    cli,
    'P8-1. Dispositivo medico con principio activo: rechazado (MDR01)',
    async () => {
      await sembrarUsuarios(cli);
      const um = await unidadesPorTipo(cli);
      const datos = JSON.stringify({
        descripcion: 'Dispositivo con principio activo P8',
        categoria: 'dispositivo_medico',
        marca: 'MarcaDisp',
        clase_riesgo: 'IIa',
        vida_util: '24 meses',
        principio_activo: 'Acetaminofen', // campo de medicamento: no aplica al dispositivo
        fabricante: 'Fabricante P8',
        unidad_base_id: um.base,
        presentacion_comercial_id: um.comercial,
        factor_conversion: 1,
        condicion_conservacion: 'ambiente_menor_25',
        estado: 'activo',
        registros: [{ numero: 'RS-DISP-P8', estado: 'vigente' }],
      });
      const e = await esperarFallo(
        cli,
        () => cli.query('select public.crear_producto($1::jsonb)', [datos]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoPostgres(cli);
      const codigo = e?.code ?? null;
      const mencionaCampo = e ? /principio_activo/.test(e.message) : false;
      return {
        ok: codigo === 'MDR01' && mencionaCampo,
        detalle: e
          ? `El alta fue rechazada con el codigo ${codigo} (se esperaba MDR01) y el mensaje senala ` +
            `el campo que sobra: ${primeraLinea(e.message)}`
          : 'La base acepto un dispositivo con principio activo, que la matriz debia rechazar.',
      };
    },
  );

  // P8-2. La vista vw_proveedor_seleccionable solo muestra proveedores aprobados, y ademas respeta
  //       la RLS de la tabla proveedor con la identidad de QUIEN consulta (security_invoker). Se
  //       prueban las dos caras:
  //         (a) Recorte por estado: para un usuario activo con permiso, el proveedor aprobado
  //             aparece y el que esta en evaluacion no. Ese recorte vive en la base, no en la
  //             consulta del navegador, de modo que no se puede eludir reescribiendo una pantalla.
  //         (b) security_invoker: un usuario INACTIVO -a quien la politica proveedor_lectura niega
  //             toda fila de la tabla base- tampoco ve el proveedor aprobado A TRAVES de la vista.
  //             Si la vista fuera security_definer (el valor por omision), correria con los
  //             privilegios de su dueno y el usuario inactivo SI veria la fila: esta comprobacion
  //             es la que demuestra que la clausula security_invoker surte efecto y no es decorativa.
  await prueba(
    cli,
    'P8-2. vw_proveedor_seleccionable: recorta por estado y respeta la RLS del consultante (security_invoker)',
    async () => {
      await sembrarUsuarios(cli);
      const ap = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Aprobado P8','NIT','900111222','aprobado') returning id`,
      );
      const ev = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor En Evaluacion P8','NIT','900333444','en_evaluacion') returning id`,
      );
      const idAprobado = ap.rows[0].id;
      const idEvaluacion = ev.rows[0].id;
      // (a) Usuario activo con permiso: ve el aprobado, no ve el que esta en evaluacion.
      await comoUsuario(cli, U.lider);
      const vista = await cli.query(
        'select id from vw_proveedor_seleccionable where id in ($1,$2)',
        [idAprobado, idEvaluacion],
      );
      await comoPostgres(cli);
      const ids = vista.rows.map((f) => f.id);
      const apareceAprobado = ids.includes(idAprobado);
      const apareceEvaluacion = ids.includes(idEvaluacion);
      // (b) security_invoker: se desactiva al usuario auxiliar y se consulta la vista como el. La
      //     politica proveedor_lectura exige perfil_activo(); un inactivo no ve ninguna fila de la
      //     tabla base y, por tanto, tampoco a traves de la vista. Todo dentro de la transaccion de
      //     `prueba`, que se revierte: el usuario vuelve a quedar activo al cerrar.
      await cli.query("update usuario set estado = 'inactivo' where id = $1", [U.aux]);
      await comoUsuario(cli, U.aux);
      const vistaInactivo = await cli.query(
        'select id from vw_proveedor_seleccionable where id = $1',
        [idAprobado],
      );
      await comoPostgres(cli);
      const inactivoVeAprobado = vistaInactivo.rows.length > 0;
      return {
        ok: apareceAprobado && !apareceEvaluacion && !inactivoVeAprobado,
        detalle:
          `(a) Para el usuario activo con permiso, el aprobado ${apareceAprobado ? 'aparece' : 'NO aparece'} ` +
          `y el que esta en evaluacion ${apareceEvaluacion ? 'aparece' : 'no aparece'} (se esperaba que ` +
          `solo apareciera el aprobado): el recorte por estado de vigencia lo hace la base. ` +
          `(b) Un usuario inactivo ${inactivoVeAprobado ? 'SI ve' : 'no ve'} el proveedor aprobado a traves de la ` +
          `vista (se esperaba que no lo viera): la vista respeta la RLS del consultante, prueba de que ` +
          `security_invoker surte efecto y la barrera no se puede eludir leyendo la vista.`,
      };
    },
  );

  // P8-3. Un producto puede amparar dos registros sanitarios vigentes a la vez (criterio 5 de la
  //       ficha M03). No hay restriccion que lo impida: la base acepta el alta y quedan los dos
  //       registros en estado vigente. Es el control positivo del modelo uno-a-muchos del registro.
  await prueba(
    cli,
    'P8-3. Producto con dos registros sanitarios vigentes a la vez: aceptado',
    async () => {
      await sembrarUsuarios(cli);
      const um = await unidadesPorTipo(cli);
      const datos = JSON.stringify({
        descripcion: 'Medicamento con dos registros vigentes P8',
        categoria: 'medicamento',
        principio_activo: 'Ibuprofeno',
        forma_farmaceutica: 'Tableta',
        concentracion: '400 mg',
        fabricante: 'Fabricante P8',
        unidad_base_id: um.base,
        presentacion_comercial_id: um.comercial,
        factor_conversion: 1,
        unidad_medida_normativa_id: um.normativa,
        condicion_conservacion: 'ambiente_menor_25',
        estado: 'activo',
        registros: [
          { numero: 'RS-UNO-P8', titular: 'Titular A', estado: 'vigente' },
          { numero: 'RS-DOS-P8', titular: 'Titular B', estado: 'vigente' },
        ],
      });
      await comoUsuario(cli, U.lider);
      const r = await cli.query('select public.crear_producto($1::jsonb) as codigo', [
        datos,
      ]);
      const codigo = r.rows[0].codigo;
      await comoPostgres(cli);
      const cuenta = await cli.query(
        "select count(*)::int as n from registro_sanitario where producto_codigo = $1 and estado = 'vigente'",
        [codigo],
      );
      const n = cuenta.rows[0].n;
      return {
        ok: Boolean(codigo) && n === 2,
        detalle:
          `El alta del producto ${codigo} con dos registros vigentes fue aceptada y quedaron ${n} ` +
          `registros en estado vigente (se esperaban 2): un producto puede amparar varios registros ` +
          `a la vez, como preve el criterio 5 de la ficha M03.`,
      };
    },
  );

  // P8-4. El auxiliar de almacen (permiso maestros/consultar pero NO maestros/editar) no puede
  //       escribir en ninguna de las seis tablas de maestros. La barrera no es una sola, son tres
  //       mecanismos distintos y conviene demostrar cada uno sin falsearlo:
  //         - INSERCION: la politica de fila (WITH CHECK con tiene_permiso) la rechaza con 42501.
  //         - ELIMINACION: ninguna tabla de maestros concede el privilegio de borrado (regla R5:
  //           ningun registro grabado se borra), de modo que el intento se rechaza con 42501 por
  //           falta de privilegio, antes incluso de evaluar fila alguna.
  //         - ACTUALIZACION: la politica vuelve las filas invisibles para quien no tiene el permiso,
  //           de modo que la sentencia no toca ninguna fila (afecta cero filas) y NO lanza error.
  //           Es una barrera igual de efectiva pero de otra naturaleza, y la prueba lo refleja tal
  //           cual: cero filas como auxiliar, una fila como lider.
  //       Como control, la misma insercion ejecutada por el lider (que si tiene el permiso) SI entra,
  //       lo que demuestra que el rechazo es por el permiso y no por una sentencia invalida.
  await prueba(
    cli,
    'P8-4. Auxiliar sin maestros/editar no escribe en las seis tablas de maestros',
    async () => {
      await sembrarUsuarios(cli);
      const um = await unidadesPorTipo(cli);
      // Una insercion valida por cada una de las seis tablas. Son validas en si mismas: el control
      // como lider las acepta. El unico motivo para que el auxiliar sea rechazado es el permiso.
      const inserciones = [
        {
          tabla: 'unidad_medida',
          sql: "insert into unidad_medida (tipo, nombre) values ('base','PRUEBA-UM-P8')",
        },
        {
          tabla: 'proveedor',
          sql: "insert into proveedor (razon_social, tipo_identificacion, numero_identificacion) values ('Proveedor P8','NIT','900555666')",
        },
        {
          tabla: 'area_servicio',
          sql: "insert into area_servicio (nombre) values ('Area P8')",
        },
        {
          tabla: 'almacen',
          sql: "insert into almacen (codigo, nombre, tipo) values ('66','Almacen P8','general')",
        },
        {
          tabla: 'producto',
          sql:
            'insert into producto (codigo_interno, descripcion, categoria, marca, vida_util, fabricante, ' +
            'unidad_base_id, presentacion_comercial_id, factor_conversion, unidad_medida_normativa_id, ' +
            `condicion_conservacion) values ('PR-999999','Producto P8','insumo','MarcaP8','24 meses','Fab P8',${um.base},${um.comercial},1,${um.normativa},'ambiente_menor_25')`,
        },
        {
          tabla: 'registro_sanitario',
          sql: "insert into registro_sanitario (producto_codigo, numero) values ('PR-000088','RS-P8')",
        },
      ];
      const resultados = [];
      for (const ins of inserciones) {
        const sp = `ctrl_${ins.tabla}`;
        // Control: como lider la insercion entra (prueba que la sentencia es valida).
        await cli.query(`savepoint ${sp}`);
        await comoUsuario(cli, U.lider);
        const ctrl = await cli.query(ins.sql);
        const controlEntro = ctrl.rowCount === 1;
        await cli.query(`rollback to savepoint ${sp}`); // revierte la fila y el rol
        await cli.query(`release savepoint ${sp}`);
        // Como auxiliar, la misma insercion debe ser rechazada con 42501.
        const e = await esperarFallo(
          cli,
          () => cli.query(ins.sql),
          (c) => comoUsuario(c, U.aux),
        );
        resultados.push({
          tabla: ins.tabla,
          ok: controlEntro && e?.code === '42501',
          code: e?.code ?? 'sin error',
        });
      }
      // Actualizacion y eliminacion sobre una fila ya existente, usando un proveedor sembrado como
      // dueno. Demuestra los otros dos mecanismos del cierre de escritura.
      const prov = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion)
         values ('Proveedor Mutable P8','NIT','900777888') returning id`,
      );
      const provId = prov.rows[0].id;
      // Actualizacion como auxiliar: la politica vuelve la fila invisible, afecta cero filas.
      await cli.query('savepoint upd_aux');
      await comoUsuario(cli, U.aux);
      const updAux = await cli.query("update proveedor set ciudad = 'X' where id = $1", [
        provId,
      ]);
      const filasAux = updAux.rowCount;
      await cli.query('rollback to savepoint upd_aux');
      await cli.query('release savepoint upd_aux');
      // Control: como lider, la misma actualizacion SI cambia una fila.
      await cli.query('savepoint upd_lider');
      await comoUsuario(cli, U.lider);
      const updLider = await cli.query(
        "update proveedor set ciudad = 'X' where id = $1",
        [provId],
      );
      const filasLider = updLider.rowCount;
      await cli.query('rollback to savepoint upd_lider');
      await cli.query('release savepoint upd_lider');
      // Eliminacion como auxiliar: rechazada con 42501 por falta de privilegio de borrado (R5).
      const eDelete = await esperarFallo(
        cli,
        () => cli.query('delete from proveedor where id = $1', [provId]),
        (c) => comoUsuario(c, U.aux),
      );
      await comoPostgres(cli);
      const codDelete = eDelete?.code ?? null;
      const todasRechazadas = resultados.every((r) => r.ok);
      const resumen = resultados
        .map((r) => `${r.tabla}:${r.ok ? '42501' : r.code}`)
        .join(', ');
      return {
        ok:
          todasRechazadas && filasAux === 0 && filasLider === 1 && codDelete === '42501',
        detalle:
          `Insercion directa como auxiliar en cada tabla de maestros, con control positivo como lider. ` +
          `Insercion (rechazo esperado 42501) por tabla: ${resumen}. Actualizacion como auxiliar afecto ` +
          `${filasAux} fila (se esperaba 0, la politica la vuelve invisible) y como lider ${filasLider} ` +
          `(se esperaba 1). Eliminacion como auxiliar rechazada con ${codDelete} (se esperaba 42501: ` +
          `ninguna tabla concede borrado, regla R5).`,
      };
    },
  );

  // P8-5. El almacen rechaza un tipo que no existe y un codigo con formato invalido. El tipo
  //       'refrigerado' no esta en el enum tipo_almacen (la cadena de frio se difirio, CLAUDE.md
  //       numeral 7), de modo que la base rechaza el valor al convertirlo (22P02). Y el codigo debe
  //       ser de dos digitos: la restriccion chk_almacen_codigo_dos_digitos rechaza cualquier otro
  //       formato (23514). Se ejecuta como lider (que si tiene maestros/editar) para que el rechazo
  //       provenga de la regla del dato y no de la barrera de permiso.
  await prueba(
    cli,
    'P8-5. Almacen con tipo inexistente (22P02) y codigo invalido (23514): rechazados',
    async () => {
      await sembrarUsuarios(cli);
      const eTipo = await esperarFallo(
        cli,
        () =>
          cli.query(
            "insert into almacen (codigo, nombre, tipo) values ('88','Almacen refrigerado P8','refrigerado')",
          ),
        (c) => comoUsuario(c, U.lider),
      );
      const eCodigo = await esperarFallo(
        cli,
        () =>
          cli.query(
            "insert into almacen (codigo, nombre, tipo) values ('8','Almacen codigo corto P8','general')",
          ),
        (c) => comoUsuario(c, U.lider),
      );
      await comoPostgres(cli);
      const codTipo = eTipo?.code ?? null;
      const codCodigo = eCodigo?.code ?? null;
      return {
        ok: codTipo === '22P02' && codCodigo === '23514',
        detalle:
          `El tipo inexistente 'refrigerado' fue rechazado con el codigo ${codTipo} (se esperaba 22P02) ` +
          `y el codigo de un solo digito con ${codCodigo} (se esperaba 23514, la restriccion de dos ` +
          `digitos): el enum y la restriccion de formato cierran ambos casos en la base.`,
      };
    },
  );

  // P8-6. Medicamento sin ningun registro sanitario: rechazado con MDR01. La matriz declara el
  //       registro INVIMA obligatorio para medicamento (mecanismo tabla_aparte); crear_producto lo
  //       exige dentro de la misma transaccion porque el codigo del producto se genera alli.
  await prueba(
    cli,
    'P8-6. Medicamento sin registro sanitario: rechazado (MDR01)',
    async () => {
      await sembrarUsuarios(cli);
      const um = await unidadesPorTipo(cli);
      const datos = JSON.stringify({
        descripcion: 'Medicamento sin registro P8',
        categoria: 'medicamento',
        principio_activo: 'Acetaminofen',
        forma_farmaceutica: 'Tableta',
        concentracion: '500 mg',
        fabricante: 'Fabricante P8',
        unidad_base_id: um.base,
        presentacion_comercial_id: um.comercial,
        factor_conversion: 1,
        unidad_medida_normativa_id: um.normativa,
        condicion_conservacion: 'ambiente_menor_25',
        estado: 'activo',
        registros: [],
      });
      const e = await esperarFallo(
        cli,
        () => cli.query('select public.crear_producto($1::jsonb)', [datos]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoPostgres(cli);
      const codigo = e?.code ?? null;
      const mencionaRegistro = e ? /registro sanitario/i.test(e.message) : false;
      return {
        ok: codigo === 'MDR01' && mencionaRegistro,
        detalle: e
          ? `El alta del medicamento sin registro fue rechazada con el codigo ${codigo} (se esperaba ` +
            `MDR01): ${primeraLinea(e.message)}`
          : 'La base acepto un medicamento sin registro sanitario, que debia rechazar.',
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // Pruebas del Paso 9 (modulo M04, ordenes de pedido). Barreras que el Paso 9 suma: la funcion
  // de creacion (una orden sin lineas, con cantidad no positiva o con proveedor no aprobado se
  // rechaza; un intento fallido no quema numeracion), la funcion de cierre manual (justificacion
  // obligatoria con longitud minima, una orden cerrada no se reabre), las restricciones que acotan
  // las columnas de cierre a la orden de pedido, el cierre de escritura de documento al rol sin
  // permiso, y la vista de estado derivado (deriva el estado y respeta la RLS del consultante). Se
  // habla con la base directamente, sin pasar por la interfaz.
  // NOTA DE IMPLEMENTACION. 2026-10-27. Paso 9 (M04). Propuesta por Claude; sujeta a revision.
  // -----------------------------------------------------------------------------------------
  console.log('\n=== Pruebas del Paso 9 (modulo M04, ordenes de pedido) ===\n');

  // M04-1. Una orden sin lineas no se graba (MDVAL); con una linea valida si (control positivo).
  await prueba(
    cli,
    'M04-1. Orden sin lineas rechazada (MDVAL); con lineas aceptada',
    async () => {
      await sembrarUsuarios(cli);
      const prov = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Orden M04-1','NIT','900910001','aprobado') returning id`,
      );
      const cab = JSON.stringify({ proveedor_id: prov.rows[0].id });
      const eSin = await esperarFallo(
        cli,
        () =>
          cli.query('select public.crear_orden_pedido($1::jsonb,$2::jsonb)', [
            cab,
            JSON.stringify([]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.crear_orden_pedido($1::jsonb,$2::jsonb) as c',
        [
          cab,
          JSON.stringify([{ producto_codigo: 'PR-000088', cantidad_solicitada: 10 }]),
        ],
      );
      const consecutivo = r.rows[0].c;
      await comoPostgres(cli);
      return {
        ok: eSin?.code === 'MDVAL' && Boolean(consecutivo),
        detalle:
          `La orden sin lineas fue rechazada con el codigo ${eSin?.code ?? 'sin error'} (se esperaba ` +
          `MDVAL). Con una linea valida se creo la orden ${consecutivo}: una orden exige al menos una linea.`,
      };
    },
  );

  // M04-2. Cantidad solicitada cero o negativa: rechazada (MDVAL) en ambos casos.
  await prueba(
    cli,
    'M04-2. Cantidad solicitada cero o negativa rechazada (MDVAL)',
    async () => {
      await sembrarUsuarios(cli);
      const prov = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Orden M04-2','NIT','900910002','aprobado') returning id`,
      );
      const cab = JSON.stringify({ proveedor_id: prov.rows[0].id });
      const eCero = await esperarFallo(
        cli,
        () =>
          cli.query('select public.crear_orden_pedido($1::jsonb,$2::jsonb)', [
            cab,
            JSON.stringify([{ producto_codigo: 'PR-000088', cantidad_solicitada: 0 }]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const eNeg = await esperarFallo(
        cli,
        () =>
          cli.query('select public.crear_orden_pedido($1::jsonb,$2::jsonb)', [
            cab,
            JSON.stringify([{ producto_codigo: 'PR-000088', cantidad_solicitada: -5 }]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoPostgres(cli);
      return {
        ok: eCero?.code === 'MDVAL' && eNeg?.code === 'MDVAL',
        detalle:
          `Cantidad cero rechazada con ${eCero?.code ?? 'sin error'} y cantidad negativa con ` +
          `${eNeg?.code ?? 'sin error'} (se esperaba MDVAL en ambos): la cantidad solicitada debe ser positiva.`,
      };
    },
  );

  // M04-3. Solo se puede ordenar a un proveedor aprobado. Un proveedor en evaluacion es rechazado
  //        (MDVAL) aunque alguien arme la llamada a mano; el aprobado es aceptado (control).
  await prueba(
    cli,
    'M04-3. Proveedor en evaluacion rechazado (MDVAL); aprobado aceptado',
    async () => {
      await sembrarUsuarios(cli);
      const ap = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Aprobado M04-3','NIT','900910003','aprobado') returning id`,
      );
      const ev = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Evaluacion M04-3','NIT','900910004','en_evaluacion') returning id`,
      );
      const linea = JSON.stringify([
        { producto_codigo: 'PR-000088', cantidad_solicitada: 3 },
      ]);
      const eEval = await esperarFallo(
        cli,
        () =>
          cli.query('select public.crear_orden_pedido($1::jsonb,$2::jsonb)', [
            JSON.stringify({ proveedor_id: ev.rows[0].id }),
            linea,
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.crear_orden_pedido($1::jsonb,$2::jsonb) as c',
        [JSON.stringify({ proveedor_id: ap.rows[0].id }), linea],
      );
      const consecutivo = r.rows[0].c;
      await comoPostgres(cli);
      return {
        ok: eEval?.code === 'MDVAL' && Boolean(consecutivo),
        detalle:
          `La orden a un proveedor en evaluacion fue rechazada con ${eEval?.code ?? 'sin error'} (se ` +
          `esperaba MDVAL) y la orden al proveedor aprobado se creo (${consecutivo}): solo el proveedor ` +
          `aprobado puede figurar en una orden.`,
      };
    },
  );

  // M04-4. Una orden que se revierte no consume numeracion (contador transaccional, migracion
  //        0017), igual que P7-5 para la recepcion: se emite una orden (c1), se revierte al punto
  //        de guardado anterior y se vuelve a emitir (c2); si no hubo hueco, c1 === c2.
  await prueba(
    cli,
    'M04-4. Una orden revertida no consume numeracion (sin hueco)',
    async () => {
      await sembrarUsuarios(cli);
      const prov = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Orden M04-4','NIT','900910005','aprobado') returning id`,
      );
      const cab = JSON.stringify({ proveedor_id: prov.rows[0].id });
      const linea = JSON.stringify([
        { producto_codigo: 'PR-000088', cantidad_solicitada: 7 },
      ]);
      await comoUsuario(cli, U.lider);
      await cli.query('savepoint sp_orden');
      const r1 = await cli.query(
        'select public.crear_orden_pedido($1::jsonb,$2::jsonb) as c',
        [cab, linea],
      );
      const c1 = r1.rows[0].c;
      await cli.query('rollback to savepoint sp_orden');
      const r2 = await cli.query(
        'select public.crear_orden_pedido($1::jsonb,$2::jsonb) as c',
        [cab, linea],
      );
      const c2 = r2.rows[0].c;
      await comoPostgres(cli);
      return {
        ok: Boolean(c1) && c1 === c2,
        detalle:
          `Primer intento (revertido): ${c1}. Segundo intento: ${c2}. Al revertir el primero su numero ` +
          `quedo disponible y el segundo lo reutilizo (${c1 === c2 ? 'coinciden' : 'NO coinciden'}): la ` +
          `numeracion de ordenes no deja huecos ante un intento fallido.`,
      };
    },
  );

  // M04-5. Cierre manual: una justificacion mas corta que el minimo es rechazada (MDR13); una
  //        justificacion suficiente cierra la orden y la vista vw_orden_pedido la reporta cerrada.
  //        Ademas, una orden ya cerrada no se vuelve a cerrar ni se reabre (regla: una orden
  //        cerrada no se reabre): un segundo cierre es rechazado con MDVAL.
  await prueba(
    cli,
    'M04-5. Cierre manual: corta rechazada (MDR13), suficiente cierra, recierre rechazado (MDVAL)',
    async () => {
      await sembrarUsuarios(cli);
      const prov = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Orden M04-5','NIT','900910006','aprobado') returning id`,
      );
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.crear_orden_pedido($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ proveedor_id: prov.rows[0].id }),
          JSON.stringify([{ producto_codigo: 'PR-000088', cantidad_solicitada: 20 }]),
        ],
      );
      const consecutivo = r.rows[0].c;
      // Justificacion corta: rechazada con MDR13.
      const eCorta = await esperarFallo(
        cli,
        () =>
          cli.query('select public.cerrar_orden_pedido($1,$2::jsonb)', [
            consecutivo,
            JSON.stringify({ justificacion: 'Se cierra.' }),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      // Justificacion suficiente: cierra la orden.
      await comoUsuario(cli, U.lider);
      await cli.query('select public.cerrar_orden_pedido($1,$2::jsonb)', [
        consecutivo,
        JSON.stringify({ justificacion: MOTIVO_LARGO }),
      ]);
      // Una orden ya cerrada no se vuelve a cerrar ni se reabre: segundo cierre rechazado (MDVAL).
      const eReabrir = await esperarFallo(
        cli,
        () =>
          cli.query('select public.cerrar_orden_pedido($1,$2::jsonb)', [
            consecutivo,
            JSON.stringify({ justificacion: MOTIVO_LARGO }),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoUsuario(cli, U.lider);
      const vista = await cli.query(
        'select estado_derivado, cierre_manual, cerrada_por from vw_orden_pedido where consecutivo = $1',
        [consecutivo],
      );
      await comoPostgres(cli);
      const estado = vista.rows[0]?.estado_derivado ?? null;
      const bandera = vista.rows[0]?.cierre_manual ?? null;
      // Quien cerro la orden queda grabado (migracion 0025): debe ser el lider que la cerro, para
      // que el documento impreso lo muestre como soporte auditable del cierre (regla R14).
      const cerradaPor = vista.rows[0]?.cerrada_por ?? null;
      return {
        ok:
          eCorta?.code === 'MDR13' &&
          estado === 'cerrada' &&
          bandera === true &&
          cerradaPor === U.lider &&
          eReabrir?.code === 'MDVAL',
        detalle:
          `El cierre con justificacion corta fue rechazado con ${eCorta?.code ?? 'sin error'} (se esperaba ` +
          `MDR13). Con justificacion suficiente la orden ${consecutivo} quedo con estado derivado ` +
          `"${estado}", bandera de cierre manual ${bandera} y cerrada_por ${cerradaPor} (se esperaba ` +
          `"cerrada", true y ${U.lider}). Un segundo ` +
          `cierre fue rechazado con ${eReabrir?.code ?? 'sin error'} (se esperaba MDVAL): una orden ` +
          `cerrada no se reabre ni se vuelve a cerrar.`,
      };
    },
  );

  // M04-6. Las columnas de cierre solo admiten dato en una orden de pedido (condicion del
  //        propietario). Se prueba como dueno (sin RLS) para que el rechazo provenga de la
  //        restriccion de la tabla y no del cierre de escritura: encender cierre_manual, o traer
  //        justificacion_cierre, en una recepcion es rechazado con 23514.
  await prueba(
    cli,
    'M04-6. cierre_manual y justificacion_cierre solo en orden de pedido (23514)',
    async () => {
      const eBandera = await esperarFallo(cli, () =>
        cli.query(
          `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, cierre_manual)
           values ('M04-CHK-1','recepcion','F-X','01','cerrada',true)`,
        ),
      );
      const eJustif = await esperarFallo(cli, () =>
        cli.query(
          `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, justificacion_cierre)
           values ('M04-CHK-2','recepcion','F-X','01','cerrada','texto de cierre que no corresponde a una recepcion')`,
        ),
      );
      return {
        ok: eBandera?.code === '23514' && eJustif?.code === '23514',
        detalle:
          `Encender cierre_manual en una recepcion fue rechazado con ${eBandera?.code ?? 'sin error'} y ` +
          `traer justificacion_cierre en una recepcion con ${eJustif?.code ?? 'sin error'} (se esperaba ` +
          `23514 en ambos): las columnas de cierre solo admiten dato en una orden de pedido.`,
      };
    },
  );

  // M04-7. El rol sin ordenes/crear (responsable_tecnico, que solo tiene ordenes/consultar) no
  //        puede crear la orden (MDPER) ni escribir directo en documento ni en documento_linea.
  //        Ambas tablas conceden a la API solo lectura (politicas/0002), de modo que toda escritura
  //        directa -insertar, actualizar o borrar- es rechazada con 42501. documento ademas tiene
  //        su update/delete probado para documento cerrado en la prueba G; aqui se cubre, sobre las
  //        lineas reales de una orden, la insercion en ambas tablas y la actualizacion y el borrado
  //        de documento_linea. Control: el lider SI crea la orden a traves de la funcion.
  await prueba(
    cli,
    'M04-7. Rol sin ordenes/crear: ni crea ni escribe directo en documento/documento_linea (MDPER / 42501)',
    async () => {
      await sembrarUsuarios(cli);
      const prov = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Orden M04-7','NIT','900910007','aprobado') returning id`,
      );
      const cab = JSON.stringify({ proveedor_id: prov.rows[0].id });
      const linea = JSON.stringify([
        { producto_codigo: 'PR-000088', cantidad_solicitada: 4 },
      ]);
      // El tecnico no tiene ordenes/crear: la funcion lo rechaza con MDPER.
      const ePerm = await esperarFallo(
        cli,
        () =>
          cli.query('select public.crear_orden_pedido($1::jsonb,$2::jsonb)', [
            cab,
            linea,
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );
      // Escritura directa en documento: rechazada con 42501 (sin privilegio de insercion).
      const eDoc = await esperarFallo(
        cli,
        () =>
          cli.query(
            `insert into documento (consecutivo, tipo, estado) values ('M04-DIR','orden_pedido','abierta')`,
          ),
        (c) => comoUsuario(c, U.tecnico),
      );
      // Insercion directa en documento_linea: rechazada con 42501.
      const eLinea = await esperarFallo(
        cli,
        () =>
          cli.query(
            `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo, cantidad_solicitada)
             values ('M04-DIR',1,'PR-000088',4)`,
          ),
        (c) => comoUsuario(c, U.tecnico),
      );
      // Control: el lider si crea la orden a traves de la funcion.
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.crear_orden_pedido($1::jsonb,$2::jsonb) as c',
        [cab, linea],
      );
      const consecutivo = r.rows[0].c;
      // Sobre las lineas reales de esa orden, el tecnico tampoco puede actualizar ni borrar por
      // escritura directa: ambas rechazadas con 42501 (documento_linea no concede escritura).
      const eUpd = await esperarFallo(
        cli,
        () =>
          cli.query(
            'update documento_linea set cantidad_solicitada = 999 where documento_consecutivo = $1',
            [consecutivo],
          ),
        (c) => comoUsuario(c, U.tecnico),
      );
      const eDel = await esperarFallo(
        cli,
        () =>
          cli.query('delete from documento_linea where documento_consecutivo = $1', [
            consecutivo,
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );
      await comoPostgres(cli);
      return {
        ok:
          ePerm?.code === 'MDPER' &&
          eDoc?.code === '42501' &&
          eLinea?.code === '42501' &&
          eUpd?.code === '42501' &&
          eDel?.code === '42501' &&
          Boolean(consecutivo),
        detalle:
          `El tecnico (sin ordenes/crear) fue rechazado al crear con ${ePerm?.code ?? 'sin error'} (MDPER); ` +
          `al insertar directo en documento (${eDoc?.code ?? 'sin error'}) y documento_linea ` +
          `(${eLinea?.code ?? 'sin error'}); y al actualizar (${eUpd?.code ?? 'sin error'}) y borrar ` +
          `(${eDel?.code ?? 'sin error'}) documento_linea, todos con 42501. ` +
          `El lider, con permiso, si creo la orden ${consecutivo} a traves de la funcion.`,
      };
    },
  );

  // M04-8. La vista vw_orden_pedido deriva el estado y respeta la RLS del consultante
  //        (security_invoker). (a) Una orden recien creada, sin recepciones, aparece 'abierta' con
  //        todo el saldo pendiente. (b) Un usuario inactivo -a quien documento_lectura niega la
  //        orden- tampoco la ve a traves de la vista; si fuera security_definer, la veria.
  await prueba(
    cli,
    'M04-8. vw_orden_pedido deriva el estado y respeta la RLS del consultante (security_invoker)',
    async () => {
      await sembrarUsuarios(cli);
      const prov = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Orden M04-8','NIT','900910008','aprobado') returning id`,
      );
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.crear_orden_pedido($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ proveedor_id: prov.rows[0].id }),
          JSON.stringify([{ producto_codigo: 'PR-000088', cantidad_solicitada: 15 }]),
        ],
      );
      const consecutivo = r.rows[0].c;
      // (a) Estado derivado de una orden sin recepciones.
      const vista = await cli.query(
        'select estado_derivado, total_solicitado, total_recibido, total_pendiente from vw_orden_pedido where consecutivo = $1',
        [consecutivo],
      );
      await comoPostgres(cli);
      const fila = vista.rows[0] ?? {};
      const abierta = fila.estado_derivado === 'abierta';
      const pendienteCompleto =
        Number(fila.total_recibido) === 0 &&
        Number(fila.total_pendiente) === Number(fila.total_solicitado) &&
        Number(fila.total_solicitado) === 15;
      // (b) security_invoker: se inactiva al auxiliar y se consulta la vista como el.
      await cli.query("update usuario set estado = 'inactivo' where id = $1", [U.aux]);
      await comoUsuario(cli, U.aux);
      const vistaInactivo = await cli.query(
        'select consecutivo from vw_orden_pedido where consecutivo = $1',
        [consecutivo],
      );
      await comoPostgres(cli);
      const inactivoVe = vistaInactivo.rows.length > 0;
      return {
        ok: abierta && pendienteCompleto && !inactivoVe,
        detalle:
          `(a) La orden sin recepciones aparece "${fila.estado_derivado}" con solicitado ` +
          `${fila.total_solicitado}, recibido ${fila.total_recibido} y pendiente ${fila.total_pendiente} ` +
          `(se esperaba abierta y pendiente = solicitado = 15). (b) Un usuario inactivo ` +
          `${inactivoVe ? 'SI ve' : 'no ve'} la orden a traves de la vista (se esperaba que no): la vista ` +
          `respeta la RLS del consultante, prueba de que security_invoker surte efecto.`,
      };
    },
  );

  // M04-9. No se puede dirigir una orden de pedido al proveedor interno (es_interno), que representa
  //        a la propia IPS y existe solo para la carga del inventario inicial. La barrera vive en la
  //        funcion, no en la pantalla: aunque el proveedor interno esta en estado 'aprobado' (de modo
  //        que no lo frena la regla del proveedor aprobado), armar la llamada a mano es rechazado con
  //        MDVAL. Se usa el proveedor interno que siembra la semilla 0004 (unico por indice parcial);
  //        no se puede insertar un segundo, de modo que se consulta el sembrado.
  await prueba(
    cli,
    'M04-9. Orden dirigida al proveedor interno rechazada (MDVAL)',
    async () => {
      await sembrarUsuarios(cli);
      const interno = await cli.query(
        'select id, estado_vigencia from proveedor where es_interno order by creado_en limit 1',
      );
      const existe = interno.rows.length > 0;
      const idInterno = interno.rows[0]?.id ?? null;
      const aprobado = interno.rows[0]?.estado_vigencia === 'aprobado';
      const eInterno = await esperarFallo(
        cli,
        () =>
          cli.query('select public.crear_orden_pedido($1::jsonb,$2::jsonb)', [
            JSON.stringify({ proveedor_id: idInterno }),
            JSON.stringify([{ producto_codigo: 'PR-000088', cantidad_solicitada: 5 }]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoPostgres(cli);
      return {
        ok: existe && aprobado && eInterno?.code === 'MDVAL',
        detalle:
          `El proveedor interno sembrado ${existe ? 'existe' : 'NO existe'} y esta en estado ` +
          `"${interno.rows[0]?.estado_vigencia ?? 'sin dato'}" (se esperaba aprobado, para probar que la ` +
          `barrera no se apoya en la regla del proveedor aprobado). Dirigir una orden a el fue rechazado ` +
          `con ${eInterno?.code ?? 'sin error'} (se esperaba MDVAL): no se pide mercancia a la propia IPS.`,
      };
    },
  );

  // M04-10. Una misma orden no puede traer dos lineas del MISMO producto (condicion del propietario,
  //         M04). Un pedido con el producto repetido parte la cantidad esperada que luego la recepcion
  //         debe casar. La regla es propia de la orden de pedido y vive en crear_orden_pedido, NO como
  //         restriccion unica en documento_linea, porque esa tabla la comparten otros documentos
  //         (p. ej. la recepcion, donde un mismo producto en dos lotes distintos SI es legitimo). Se
  //         prueba el rechazo (MDVAL) y, como control, que dos productos distintos en la misma orden
  //         si se aceptan.
  await prueba(
    cli,
    'M04-10. Producto repetido en la misma orden rechazado (MDVAL); dos productos distintos aceptados',
    async () => {
      await sembrarUsuarios(cli);
      const prov = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Orden M04-10','NIT','900910010','aprobado') returning id`,
      );
      const cab = JSON.stringify({ proveedor_id: prov.rows[0].id });
      // Segundo producto valido para el control positivo (distinto de PR-000088).
      const otro = await cli.query(
        "select codigo_interno from producto where codigo_interno <> 'PR-000088' order by codigo_interno limit 1",
      );
      const otroCodigo = otro.rows[0]?.codigo_interno ?? null;
      const eRepetido = await esperarFallo(
        cli,
        () =>
          cli.query('select public.crear_orden_pedido($1::jsonb,$2::jsonb)', [
            cab,
            JSON.stringify([
              { producto_codigo: 'PR-000088', cantidad_solicitada: 3 },
              { producto_codigo: 'PR-000088', cantidad_solicitada: 2 },
            ]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      // Control: dos productos distintos en la misma orden si se aceptan.
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.crear_orden_pedido($1::jsonb,$2::jsonb) as c',
        [
          cab,
          JSON.stringify([
            { producto_codigo: 'PR-000088', cantidad_solicitada: 3 },
            { producto_codigo: otroCodigo, cantidad_solicitada: 2 },
          ]),
        ],
      );
      const consecutivo = r.rows[0].c;
      await comoPostgres(cli);
      return {
        ok: eRepetido?.code === 'MDVAL' && Boolean(otroCodigo) && Boolean(consecutivo),
        detalle:
          `La orden con el producto PR-000088 repetido en dos lineas fue rechazada con ` +
          `${eRepetido?.code ?? 'sin error'} (se esperaba MDVAL): la cantidad de un producto se reune en ` +
          `una sola linea. Como control, una orden con PR-000088 y ${otroCodigo ?? 'otro producto'} ` +
          `(distintos) si se creo (${consecutivo}): la regla acota solo el producto repetido, no la orden ` +
          `de varios productos.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // Pruebas del Paso 10 (modulo M05, recepcion tecnica y administrativa). Se agregan SOLO las
  // barreras que el Paso 10 suma y que ninguna prueba anterior cubre. Lo que ya estaba probado NO
  // se repite, y se deja dicho donde esta para que nadie lo vuelva a escribir:
  //   - el rechazo por falta de permiso recepcion/crear esta en M1 (MDPER);
  //   - el ruteo a cuarentena de la linea no conforme esta en C;
  //   - el rechazo de escritura directa en movimiento_kardex esta en 1, 2 y 3, y en documento y
  //     documento_linea en M04-7 y G;
  //   - la restriccion de tabla que exige factura esta en 6;
  //   - los consecutivos distintos y sin hueco de dos usuarios simultaneos estan en 10, y la no
  //     quema de numeracion de un intento fallido en P7-5;
  //   - el cierre de escritura de registro_sanitario al rol sin maestros/editar esta en P8-4.
  // Como siempre, se habla con la base directamente, sin pasar por la interfaz, que es como lo haria
  // quien tomara la clave publica del navegador.
  // NOTA DE IMPLEMENTACION. 2026-11-02. Paso 10 (M05). Propuesta por Claude; sujeta a revision.
  // -----------------------------------------------------------------------------------------
  console.log('\n=== Pruebas del Paso 10 (modulo M05, recepcion) ===\n');

  // M05-1. Asunto P18 cerrado. registrar_recepcion YA NO escribe el estado de la orden de pedido:
  //        tras una recepcion parcial contra una orden, el estado derivado pasa a 'parcial' sin que
  //        nadie lo haya escrito. La prueba lo demuestra por los dos lados a la vez: la COLUMNA
  //        almacenada documento.estado de la orden sigue diciendo 'abierta' (lo que se grabo al
  //        crearla, intacto), mientras la VISTA vw_orden_pedido la reporta 'parcial'. Si alguien
  //        reintrodujera la escritura, la columna almacenada cambiaria y esta prueba fallaria.
  await prueba(
    cli,
    'M05-1. P18: tras una recepcion parcial el estado derivado es parcial sin que nadie lo escriba',
    async () => {
      await sembrarUsuarios(cli);
      const prov = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Recepcion M05-1','NIT','900920001','aprobado') returning id`,
      );
      await comoUsuario(cli, U.lider);
      const orden = await cli.query(
        'select public.crear_orden_pedido($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ proveedor_id: prov.rows[0].id }),
          JSON.stringify([{ producto_codigo: 'PR-000088', cantidad_solicitada: 100 }]),
        ],
      );
      const consecutivoOrden = orden.rows[0].c;
      // Recepcion PARCIAL contra esa orden: se reciben 40 de las 100 solicitadas.
      const acta = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            almacen_destino: '01',
            numero_factura: 'F-M05-1',
            proveedor_id: prov.rows[0].id,
            orden_pedido_ref: consecutivoOrden,
          }),
          JSON.stringify([
            {
              producto_codigo: 'PR-000088',
              lote: 'M05P18',
              fecha_vencimiento: '2028-06-30',
              cantidad_solicitada: 100,
              cantidad_recibida: 40,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: RS['PR-000088'],
            },
          ]),
        ],
      );
      const consecutivoActa = acta.rows[0].c;
      // La vista, consultada por el usuario de la aplicacion.
      const vista = await cli.query(
        'select estado_derivado, total_solicitado, total_recibido, total_pendiente, cierre_manual ' +
          'from vw_orden_pedido where consecutivo = $1',
        [consecutivoOrden],
      );
      await comoPostgres(cli);
      // La columna ALMACENADA de la orden: debe seguir como nacio, 'abierta'.
      const almacenado = await cli.query(
        'select estado from documento where consecutivo = $1',
        [consecutivoOrden],
      );
      const fila = vista.rows[0] ?? {};
      const estadoAlmacenado = almacenado.rows[0]?.estado ?? null;
      return {
        ok:
          Boolean(consecutivoActa) &&
          estadoAlmacenado === 'abierta' &&
          fila.estado_derivado === 'parcial' &&
          Number(fila.total_recibido) === 40 &&
          Number(fila.total_pendiente) === 60 &&
          fila.cierre_manual === false,
        detalle:
          `Tras recibir 40 de las 100 solicitadas en la orden ${consecutivoOrden} (acta ` +
          `${consecutivoActa}), la COLUMNA almacenada documento.estado sigue en "${estadoAlmacenado}" ` +
          `(se esperaba "abierta": nadie la escribio) y la VISTA vw_orden_pedido la reporta ` +
          `"${fila.estado_derivado}" con recibido ${fila.total_recibido} y pendiente ` +
          `${fila.total_pendiente} (se esperaba parcial, 40 y 60). El estado de la orden tiene una ` +
          `sola fuente, la vista: el asunto P18 queda cerrado.`,
      };
    },
  );

  // M05-2. Grabar sin numero de factura es rechazado por la BASE (regla R2, sin excepcion). La
  //        barrera esta en dos capas y se comprueban las dos: la funcion la rechaza con MDR02 (y lo
  //        mismo si llega la cadena vacia o en blanco, que es lo que manda un formulario sin
  //        diligenciar), y la restriccion de la tabla la rechazaria igual aunque alguien escribiera
  //        otra funcion que la omitiera (eso lo prueba la numero 6). Control positivo: la MISMA
  //        llamada con factura si graba el acta.
  await prueba(
    cli,
    'M05-2. Recepcion sin factura rechazada por la funcion (MDR02); con factura aceptada',
    async () => {
      await sembrarUsuarios(cli);
      const lineas = JSON.stringify([
        {
          producto_codigo: 'PR-000088',
          lote: 'M05FACT',
          fecha_vencimiento: '2028-06-30',
          cantidad_recibida: 5,
          cumple_administrativa: true,
          cumple_tecnica: true,
          registro_sanitario_id: RS['PR-000088'],
        },
      ]);
      const eSin = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_destino: '01' }),
            lineas,
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const eBlanco = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_destino: '01', numero_factura: '   ' }),
            lineas,
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      // Control positivo: con factura si graba.
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M05-2' }), lineas],
      );
      const consecutivo = r.rows[0].c;
      await comoPostgres(cli);
      return {
        ok: eSin?.code === 'MDR02' && eBlanco?.code === 'MDR02' && Boolean(consecutivo),
        detalle:
          `Sin factura: rechazada con ${eSin?.code ?? 'sin error'}. Con la factura en blanco: ` +
          `rechazada con ${eBlanco?.code ?? 'sin error'} (se esperaba MDR02 en ambos). Con factura ` +
          `se grabo el acta ${consecutivo}: toda recepcion exige factura, sin excepcion.`,
      };
    },
  );

  // M05-3. Lote y fecha de vencimiento por categoria, segun la matriz de aplicabilidad (asunto P10,
  //        que el Paso 10 cierra). El lote es obligatorio en TODA categoria; la fecha de vencimiento
  //        lo es en todas salvo insumo, donde la matriz la declara NO APLICA y por tanto tampoco se
  //        admite con valor. Las tres se rechazan con MDR01. Control positivo: el insumo sin
  //        vencimiento y sin registro sanitario SI se recibe, que es el camino que la matriz permite.
  await prueba(
    cli,
    'M05-3. Lote obligatorio y vencimiento por categoria (MDR01); insumo sin vencimiento aceptado',
    async () => {
      await sembrarUsuarios(cli);
      const cab = JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M05-3' });
      const llamar = (linea) =>
        cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
          cab,
          JSON.stringify([linea]),
        ]);
      const eSinLote = await esperarFallo(
        cli,
        () =>
          llamar({
            producto_codigo: 'PR-000088',
            lote: '   ',
            fecha_vencimiento: '2028-06-30',
            cantidad_recibida: 5,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: RS['PR-000088'],
          }),
        (c) => comoUsuario(c, U.lider),
      );
      const eSinVence = await esperarFallo(
        cli,
        () =>
          llamar({
            producto_codigo: 'PR-000088',
            lote: 'M05SV',
            cantidad_recibida: 5,
            cumple_administrativa: true,
            cumple_tecnica: true,
            registro_sanitario_id: RS['PR-000088'],
          }),
        (c) => comoUsuario(c, U.lider),
      );
      const eInsumoVence = await esperarFallo(
        cli,
        () =>
          llamar({
            producto_codigo: 'PR-000401', // insumo: la matriz declara el vencimiento NO APLICA
            lote: 'M05IV',
            fecha_vencimiento: '2028-06-30',
            cantidad_recibida: 5,
            cumple_administrativa: true,
            cumple_tecnica: true,
          }),
        (c) => comoUsuario(c, U.lider),
      );
      // Control positivo: el insumo sin vencimiento y sin registro sanitario si se recibe.
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          cab,
          JSON.stringify([
            {
              producto_codigo: 'PR-000401',
              lote: 'M05INS',
              cantidad_recibida: 20,
              cumple_administrativa: true,
              cumple_tecnica: true,
            },
          ]),
        ],
      );
      const consecutivo = r.rows[0].c;
      await comoPostgres(cli);
      return {
        ok:
          eSinLote?.code === 'MDR01' &&
          eSinVence?.code === 'MDR01' &&
          eInsumoVence?.code === 'MDR01' &&
          Boolean(consecutivo),
        detalle:
          `Linea sin lote: ${eSinLote?.code ?? 'sin error'}. Medicamento sin vencimiento: ` +
          `${eSinVence?.code ?? 'sin error'}. Insumo CON vencimiento: ` +
          `${eInsumoVence?.code ?? 'sin error'} (se esperaba MDR01 en los tres). El insumo sin ` +
          `vencimiento y sin registro sanitario si se recibio (acta ${consecutivo}): la matriz de ` +
          `aplicabilidad manda sobre la linea, y ahora tambien al recibir, no solo al crear el producto.`,
      };
    },
  );

  // M05-4. Registro sanitario del LOTE recibido. Es obligatorio en toda categoria salvo insumo
  //        (MDR01) y, cuando viene, debe existir (MDVAL) y PERTENECER al producto de la linea
  //        (MDVAL): sin esa ultima comprobacion se podria amparar un lote con el registro de otro
  //        producto, que es exactamente el dato que el acta debe dejar bien sentado. Control
  //        positivo: con el registro correcto el acta se graba y el amparo queda escrito en la
  //        linea y en el movimiento del kardex, no solo en la pantalla.
  await prueba(
    cli,
    'M05-4. Registro sanitario del lote: ausente (MDR01), inexistente y de otro producto (MDVAL)',
    async () => {
      await sembrarUsuarios(cli);
      const cab = JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M05-4' });
      const llamar = (linea) =>
        cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
          cab,
          JSON.stringify([linea]),
        ]);
      const base = {
        producto_codigo: 'PR-000088',
        lote: 'M05RS',
        fecha_vencimiento: '2028-06-30',
        cantidad_recibida: 5,
        cumple_administrativa: true,
        cumple_tecnica: true,
      };
      const eAusente = await esperarFallo(
        cli,
        () => llamar(base),
        (c) => comoUsuario(c, U.lider),
      );
      const eInexistente = await esperarFallo(
        cli,
        () => llamar({ ...base, registro_sanitario_id: 999999999 }),
        (c) => comoUsuario(c, U.lider),
      );
      // Registro de OTRO producto: el de la tirilla de glucometria usado para amparar el medicamento.
      const ajeno = await cli.query(
        "select id from registro_sanitario where producto_codigo = 'PR-000347' and estado = 'vigente' limit 1",
      );
      const idAjeno = ajeno.rows[0]?.id ?? null;
      const eAjeno = await esperarFallo(
        cli,
        () => llamar({ ...base, registro_sanitario_id: idAjeno }),
        (c) => comoUsuario(c, U.lider),
      );
      // Control positivo: con el registro del propio producto se graba, y el amparo queda escrito.
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [cab, JSON.stringify([{ ...base, registro_sanitario_id: RS['PR-000088'] }])],
      );
      const consecutivo = r.rows[0].c;
      await comoPostgres(cli);
      const grabado = await cli.query(
        `select dl.registro_sanitario_id as en_linea, mk.registro_sanitario_id as en_kardex
           from documento_linea dl
           join movimiento_kardex mk on mk.documento_consecutivo = dl.documento_consecutivo
          where dl.documento_consecutivo = $1`,
        [consecutivo],
      );
      const enLinea = grabado.rows[0]?.en_linea ?? null;
      const enKardex = grabado.rows[0]?.en_kardex ?? null;
      return {
        ok:
          eAusente?.code === 'MDR01' &&
          eInexistente?.code === 'MDVAL' &&
          Boolean(idAjeno) &&
          eAjeno?.code === 'MDVAL' &&
          enLinea === RS['PR-000088'] &&
          enKardex === RS['PR-000088'],
        detalle:
          `Sin registro sanitario: ${eAusente?.code ?? 'sin error'} (MDR01). Con un id inexistente: ` +
          `${eInexistente?.code ?? 'sin error'}. Con el registro de PR-000347 amparando un lote de ` +
          `PR-000088: ${eAjeno?.code ?? 'sin error'} (MDVAL en ambos). Con el registro correcto se ` +
          `grabo el acta ${consecutivo} y el amparo quedo escrito en la linea (${enLinea}) y en el ` +
          `movimiento del kardex (${enKardex}): el lote recibido queda trazado a su registro.`,
      };
    },
  );

  // M05-5. Un amparo NO VIGENTE no bloquea la recepcion, pero deja CONSTANCIA. Es instruccion
  //        expresa del propietario: el tratamiento normativo de recibir un lote amparado por un
  //        registro sanitario no vigente es una regla que el debe confirmar antes de convertirla en
  //        barrera, y no se inventa aqui (queda como pendiente en docs/13 a su nombre). Lo que SI se
  //        exige es que el hecho no se pierda: la funcion lo anota en la bitacora, linea por linea,
  //        con el numero del registro y su estado. Se usa la tirilla de glucometria (PR-000347), que
  //        la semilla carga a proposito con dos registros, uno vencido y uno vigente. Control
  //        positivo: el acta SI se graba y el lote queda con saldo.
  await prueba(
    cli,
    'M05-5. Amparo no vigente no bloquea la recepcion pero deja constancia en bitacora',
    async () => {
      await sembrarUsuarios(cli);
      const vencido = await cli.query(
        "select id, numero from registro_sanitario where producto_codigo = 'PR-000347' and estado = 'vencido' limit 1",
      );
      const idVencido = vencido.rows[0]?.id ?? null;
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M05-5' }),
          JSON.stringify([
            {
              producto_codigo: 'PR-000347',
              lote: 'M05VENC',
              fecha_vencimiento: '2028-06-30',
              cantidad_recibida: 12,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: idVencido,
            },
          ]),
        ],
      );
      const consecutivo = r.rows[0].c;
      await comoPostgres(cli);
      const s = await saldo(cli, 'PR-000347', 'M05VENC', '01');
      const b = await cli.query(
        // La columna de carga util de la bitacora se llama "detalle" (migracion 0003), no "datos".
        `select jsonb_array_length(detalle -> 'amparos_no_vigentes') as cuantos,
                detalle -> 'amparos_no_vigentes' -> 0 ->> 'numero' as numero
           from bitacora
          where entidad = 'documento' and entidad_id = $1
          order by id desc limit 1`,
        [consecutivo],
      );
      const cuantos = Number(b.rows[0]?.cuantos ?? -1);
      const numero = b.rows[0]?.numero ?? null;
      return {
        ok:
          Boolean(idVencido) &&
          Boolean(consecutivo) &&
          s === 12 &&
          cuantos === 1 &&
          numero === vencido.rows[0]?.numero,
        detalle:
          `El acta ${consecutivo} se grabo pese al amparo vencido y el lote quedo con saldo ${s} ` +
          `(12). La bitacora dejo ${cuantos} constancia(s) de amparo no vigente, la primera con el ` +
          `numero "${numero}" (se esperaba "${vencido.rows[0]?.numero ?? 'sin dato'}"). No se ` +
          `bloquea, pero el hecho no se pierde: el tratamiento normativo lo decide el propietario.`,
      };
    },
  );

  // M05-6. La linea que no cumple la verificacion tecnica exige el MOTIVO escrito (MDR11). La
  //        maqueta lo pide con una alerta en la pantalla, pero una alerta no es una barrera: quien
  //        hable con la base directamente la saltaria. El motivo no es papeleo: el lote queda en
  //        cuarentena y es el responsable tecnico quien decide despues si se libera o se devuelve al
  //        proveedor, decision que no puede tomar sin saber que se observo al recibirlo. Control
  //        positivo: con el motivo escrito el acta se graba, la linea queda apuntada al almacen de
  //        cuarentena (no al general de la cabecera) y el motivo queda guardado en la linea.
  await prueba(
    cli,
    'M05-6. No conformidad tecnica sin motivo rechazada (MDR11); con motivo entra a cuarentena',
    async () => {
      await sembrarUsuarios(cli);
      const cab = JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M05-6' });
      const base = {
        producto_codigo: 'PR-000088',
        lote: 'M05NOC',
        fecha_vencimiento: '2028-06-30',
        cantidad_recibida: 9,
        cumple_administrativa: true,
        cumple_tecnica: false,
        registro_sanitario_id: RS['PR-000088'],
      };
      const eSinMotivo = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            cab,
            JSON.stringify([base]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const eBlanco = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            cab,
            JSON.stringify([{ ...base, observaciones: '   ' }]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const motivo = 'Empaque primario humedo y dos blisteres con el sello roto.';
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [cab, JSON.stringify([{ ...base, observaciones: motivo }])],
      );
      const consecutivo = r.rows[0].c;
      await comoPostgres(cli);
      const linea = await cli.query(
        'select almacen_destino, observaciones from documento_linea where documento_consecutivo = $1',
        [consecutivo],
      );
      const destinoLinea = linea.rows[0]?.almacen_destino ?? null;
      const observaciones = linea.rows[0]?.observaciones ?? null;
      const cuarentena = await cli.query(
        "select codigo from almacen where tipo = 'cuarentena' and estado = 'activo' order by codigo limit 1",
      );
      const codigoCuarentena = cuarentena.rows[0]?.codigo ?? null;
      return {
        ok:
          eSinMotivo?.code === 'MDR11' &&
          eBlanco?.code === 'MDR11' &&
          destinoLinea === codigoCuarentena &&
          destinoLinea !== '01' &&
          observaciones === motivo,
        detalle:
          `Sin observaciones: ${eSinMotivo?.code ?? 'sin error'}. Con observaciones en blanco: ` +
          `${eBlanco?.code ?? 'sin error'} (se esperaba MDR11 en ambos). Con el motivo escrito se ` +
          `grabo el acta ${consecutivo}, la linea quedo apuntada al almacen ${destinoLinea} (el de ` +
          `cuarentena, ${codigoCuarentena}, y no el general 01 de la cabecera) y el motivo quedo ` +
          `guardado en la linea.`,
      };
    },
  );

  // M05-7. Al grabar, los lotes quedan DISPONIBLES PARA DESPACHO DE INMEDIATO (regla R10: el acta
  //        nace cerrada porque la mercancia ya esta fisicamente, y no existe estado de "pendiente de
  //        aprobacion tecnica"). La prueba lo demuestra de la unica forma que vale: en la MISMA
  //        transaccion, justo despues de recibir, se despacha una parte del lote recien recibido y
  //        el saldo baja. Se aisla el escenario borrando como dueno los movimientos previos de ese
  //        producto en el almacen (se revierte con la prueba) para que el lote recibido sea el unico
  //        candidato y el despacho no choque con la regla FEFO, que no es lo que aqui se prueba.
  await prueba(
    cli,
    'M05-7. Los lotes recibidos quedan despachables de inmediato (R10)',
    async () => {
      await sembrarUsuarios(cli);
      await cli.query(
        "delete from movimiento_kardex where producto_codigo = 'PR-000088' and almacen_codigo = '01'",
      );
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M05-7' }),
          JSON.stringify([
            {
              producto_codigo: 'PR-000088',
              lote: 'M05DISP',
              fecha_vencimiento: '2028-06-30',
              cantidad_recibida: 30,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: RS['PR-000088'],
            },
          ]),
        ],
      );
      const consecutivo = r.rows[0].c;
      await comoPostgres(cli);
      const sTrasRecibir = await saldo(cli, 'PR-000088', 'M05DISP', '01');
      const estadoActa = await cli.query(
        'select estado from documento where consecutivo = $1',
        [consecutivo],
      );
      // Despacho inmediato del lote recien recibido, en la misma transaccion.
      await comoUsuario(cli, U.lider);
      const salida = await cli.query(
        'select public.registrar_salida($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
          JSON.stringify([
            { producto_codigo: 'PR-000088', lote: 'M05DISP', cantidad: 10 },
          ]),
        ],
      );
      await comoPostgres(cli);
      const sTrasDespachar = await saldo(cli, 'PR-000088', 'M05DISP', '01');
      return {
        ok:
          Boolean(consecutivo) &&
          estadoActa.rows[0]?.estado === 'cerrada' &&
          sTrasRecibir === 30 &&
          Boolean(salida.rows[0].c) &&
          sTrasDespachar === 20,
        detalle:
          `El acta ${consecutivo} nacio en estado "${estadoActa.rows[0]?.estado}" (se esperaba ` +
          `cerrada) y el lote quedo con saldo ${sTrasRecibir} (30). Acto seguido, en la misma ` +
          `transaccion, se despacharon 10 con la salida ${salida.rows[0].c} y el saldo bajo a ` +
          `${sTrasDespachar} (20): no hay ningun estado intermedio que retenga la mercancia.`,
      };
    },
  );

  // M05-8. Una recepcion con FECHA DE DOCUMENTO ANTERIOR conserva la fecha de registro del SERVIDOR
  //        (regla R20 junto con la regla innegociable 4). Son dos datos distintos y no deben
  //        confundirse: fecha_documento es la fecha del soporte fisico, que el operario escribe y
  //        puede ser pasada; fecha_registro es cuando el sistema recibio el asiento, y la fija la
  //        base con now(). La prueba manda ademas una fecha_registro absurda en la cabecera (ano
  //        1999) para demostrar que la funcion no la lee: el dato del cliente no determina la marca.
  await prueba(
    cli,
    'M05-8. Fecha de documento anterior conserva la fecha de registro del servidor (R20, R4)',
    async () => {
      await sembrarUsuarios(cli);
      const fechaPasada = '2026-09-15';
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            almacen_destino: '01',
            numero_factura: 'F-M05-8',
            fecha_documento: fechaPasada,
            fecha_registro: '1999-01-01T00:00:00Z', // dato del cliente que debe ser ignorado
          }),
          JSON.stringify([
            {
              producto_codigo: 'PR-000088',
              lote: 'M05FECHA',
              fecha_vencimiento: '2028-06-30',
              cantidad_recibida: 4,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: RS['PR-000088'],
            },
          ]),
        ],
      );
      const consecutivo = r.rows[0].c;
      await comoPostgres(cli);
      const q = await cli.query(
        `select fecha_documento::text as documento,
                (fecha_registro::date = current_date) as registro_es_hoy,
                extract(year from fecha_registro)::int as anio_registro
           from documento where consecutivo = $1`,
        [consecutivo],
      );
      const f = q.rows[0] ?? {};
      return {
        ok:
          f.documento === fechaPasada &&
          f.registro_es_hoy === true &&
          f.anio_registro !== 1999,
        detalle:
          `El acta ${consecutivo} quedo con fecha de documento ${f.documento} (la pasada que ` +
          `escribio el operario) y con fecha de registro del dia de hoy del servidor ` +
          `(es_hoy=${f.registro_es_hoy}, ano ${f.anio_registro}), no en 1999 que mando el cliente. ` +
          `Las dos fechas son distintas y ninguna la decide el equipo del operario.`,
      };
    },
  );

  // M05-9. Si falla la escritura de UNA LINEA, no queda escrita la cabecera. La recepcion es una
  //        sola transaccion: el acta, sus lineas y sus movimientos entran juntos o no entra nada. La
  //        prueba manda dos lineas, la primera perfectamente valida y la segunda con un producto
  //        inexistente, y comprueba tres cosas tras el rechazo: no existe acta con esa factura, no
  //        quedo ninguna linea ni ningun movimiento de ese lote, y el contador de numeracion no
  //        avanzo (de modo que tampoco se abre hueco en la serie, regla R5).
  //
  //        NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Correccion del asunto
  //        P40, hecha ANTES de escribir una linea del modulo por instruccion expresa del propietario.
  //        LA AUSENCIA DE LA FILA DE CONTROL SE TRATA COMO CERO. La fila de
  //        interno.consecutivo_control nace de forma PEREZOSA: siguiente_consecutivo la inserta la
  //        primera vez que se emite un numero de ese tipo. Sobre una base RECIEN CONSTRUIDA esa fila
  //        todavia no existe cuando esta prueba corre, de modo que la lectura del antes y la del
  //        despues devolvian las dos `undefined` y la afirmacion comparaba `undefined === undefined`:
  //        pasaba en verde sin comprobar nada, y habria pasado igual aunque la numeracion se hubiera
  //        consumido. Con el coalesce a cero las dos lecturas son NUMEROS COMPARABLES en los dos
  //        escenarios, y la afirmacion se vuelve exigente en el que antes era ciego: si el intento
  //        fallido hubiera consumido numeracion, la fila existiria con ultimo_numero = 1 y la
  //        comparacion contra el cero anterior fallaria. Es exactamente el tratamiento que la prueba
  //        M06-3 da a la ausencia de un balde en vw_saldo. No se afloja ninguna afirmacion: las cinco
  //        que la prueba ya hacia siguen intactas.
  await prueba(
    cli,
    'M05-9. Si falla una linea no queda escrita la cabecera (ni se consume numeracion)',
    async () => {
      await sembrarUsuarios(cli);
      const antes = await cli.query(
        "select anio, ultimo_numero from interno.consecutivo_control where tipo = 'recepcion'",
      );
      const e = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M05-9' }),
            JSON.stringify([
              {
                producto_codigo: 'PR-000088', // linea valida
                lote: 'M05ATOM',
                fecha_vencimiento: '2028-06-30',
                cantidad_recibida: 6,
                cumple_administrativa: true,
                cumple_tecnica: true,
                registro_sanitario_id: RS['PR-000088'],
              },
              {
                producto_codigo: 'PR-NO-EXISTE', // linea que rompe la operacion
                lote: 'M05ATOM2',
                fecha_vencimiento: '2028-06-30',
                cantidad_recibida: 1,
                cumple_administrativa: true,
                cumple_tecnica: true,
              },
            ]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoPostgres(cli);
      const acta = await cli.query(
        "select count(*)::int as n from documento where numero_factura = 'F-M05-9'",
      );
      const lineas = await cli.query(
        "select count(*)::int as n from documento_linea where lote in ('M05ATOM','M05ATOM2')",
      );
      const movs = await cli.query(
        "select count(*)::int as n from movimiento_kardex where lote in ('M05ATOM','M05ATOM2')",
      );
      const despues = await cli.query(
        "select anio, ultimo_numero from interno.consecutivo_control where tipo = 'recepcion'",
      );
      // Ausencia de fila = cero numeros emitidos de esta serie. Ver la nota del encabezado (P40).
      const numeroAntes = Number(antes.rows[0]?.ultimo_numero ?? 0);
      const numeroDespues = Number(despues.rows[0]?.ultimo_numero ?? 0);
      // El ano se compara igual, con la ausencia tratada como nulo explicito: si el intento fallido
      // hubiera creado la fila, el ano pasaria de nulo a un numero y la comparacion lo delataria.
      const anioAntes = antes.rows[0]?.anio ?? null;
      const anioDespues = despues.rows[0]?.anio ?? null;
      const contadorIgual = numeroAntes === numeroDespues && anioAntes === anioDespues;
      return {
        ok:
          e?.code === 'MDVAL' &&
          acta.rows[0].n === 0 &&
          lineas.rows[0].n === 0 &&
          movs.rows[0].n === 0 &&
          contadorIgual,
        detalle:
          `La segunda linea, con un producto inexistente, fue rechazada con ` +
          `${e?.code ?? 'sin error'} (se esperaba MDVAL). Tras el rechazo quedan ` +
          `${acta.rows[0].n} actas con la factura F-M05-9, ${lineas.rows[0].n} lineas y ` +
          `${movs.rows[0].n} movimientos de esos lotes (se esperaba 0 en los tres), y el contador ` +
          `de numeracion sigue en ${numeroDespues} (antes ${numeroAntes}; la ausencia de la fila de ` +
          `control se cuenta como cero, asunto P40) ` +
          `(${contadorIgual ? 'igual que antes' : 'DISTINTO del anterior'}): la linea valida tampoco ` +
          `sobrevivio, de modo que no hay acta a medio escribir ni numero quemado.`,
      };
    },
  );

  // M05-10. Las dos columnas nuevas de la migracion 0026 estan acotadas por tipo de documento, igual
  //         que las de cierre de la orden (M04-6): fecha_remision solo admite dato en una recepcion
  //         y fecha_entrega_esperada solo en una orden de pedido. Se prueba como DUENO (sin RLS)
  //         para que el rechazo provenga de la restriccion de la tabla y no del cierre de escritura:
  //         asi queda demostrado que la barrera es del modelo de datos, no del permiso.
  await prueba(
    cli,
    'M05-10. fecha_remision solo en recepcion y fecha_entrega_esperada solo en orden (23514)',
    async () => {
      const eRemision = await esperarFallo(cli, () =>
        cli.query(
          `insert into documento (consecutivo, tipo, estado, fecha_remision)
           values ('M05-CHK-1','orden_pedido','abierta','2026-10-01')`,
        ),
      );
      const eEntrega = await esperarFallo(cli, () =>
        cli.query(
          `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, fecha_entrega_esperada)
           values ('M05-CHK-2','recepcion','F-X','01','cerrada','2026-10-01')`,
        ),
      );
      // Controles positivos: cada columna SI entra en el tipo de documento que le corresponde.
      await cli.query('savepoint m05_chk');
      const okRemision = await cli.query(
        `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, fecha_remision)
         values ('M05-CHK-3','recepcion','F-X','01','cerrada','2026-10-01')`,
      );
      const okEntrega = await cli.query(
        `insert into documento (consecutivo, tipo, estado, fecha_entrega_esperada)
         values ('M05-CHK-4','orden_pedido','abierta','2026-10-01')`,
      );
      await cli.query('rollback to savepoint m05_chk');
      return {
        ok:
          eRemision?.code === '23514' &&
          eEntrega?.code === '23514' &&
          okRemision.rowCount === 1 &&
          okEntrega.rowCount === 1,
        detalle:
          `fecha_remision en una orden de pedido: rechazada con ${eRemision?.code ?? 'sin error'}. ` +
          `fecha_entrega_esperada en una recepcion: rechazada con ${eEntrega?.code ?? 'sin error'} ` +
          `(se esperaba 23514 en ambos). En el tipo que les corresponde entraron ` +
          `${okRemision.rowCount} y ${okEntrega.rowCount} fila(s): cada dato vive en el documento al ` +
          `que pertenece y la base no deja mezclarlos.`,
      };
    },
  );

  // M05-11. La vista vw_recepcion deriva los agregados del acta y respeta la RLS del consultante
  //         (security_invoker). (a) Con dos lineas, una conforme y otra no conforme en lo tecnico,
  //         la vista reporta el numero de lineas, los totales y la no conformidad 'tecnica' sin que
  //         ninguna columna la almacene; y dias_desde_orden sale de la diferencia con la fecha de la
  //         orden referenciada. (b) El usuario ajeno, asignado solo al almacen 02, NO ve a traves de
  //         la vista un acta cuyo destino es el 01: si la vista fuera security_definer, la veria.
  await prueba(
    cli,
    'M05-11. vw_recepcion deriva los agregados y respeta la RLS del consultante (security_invoker)',
    async () => {
      await sembrarUsuarios(cli);
      const prov = await cli.query(
        `insert into proveedor (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
         values ('Proveedor Recepcion M05-11','NIT','900920011','aprobado') returning id`,
      );
      await comoUsuario(cli, U.lider);
      const orden = await cli.query(
        'select public.crear_orden_pedido($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            proveedor_id: prov.rows[0].id,
            fecha_documento: '2026-10-28',
          }),
          JSON.stringify([{ producto_codigo: 'PR-000088', cantidad_solicitada: 50 }]),
        ],
      );
      const consecutivoOrden = orden.rows[0].c;
      const acta = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            almacen_destino: '01',
            numero_factura: 'F-M05-11',
            numero_remision: 'R-M05-11',
            fecha_remision: '2026-11-01',
            proveedor_id: prov.rows[0].id,
            orden_pedido_ref: consecutivoOrden,
            fecha_documento: '2026-11-02',
          }),
          JSON.stringify([
            {
              producto_codigo: 'PR-000088',
              lote: 'M05V1',
              fecha_vencimiento: '2028-06-30',
              cantidad_solicitada: 30,
              cantidad_recibida: 30,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: RS['PR-000088'],
            },
            {
              producto_codigo: 'PR-000088',
              lote: 'M05V2',
              fecha_vencimiento: '2028-07-31',
              cantidad_solicitada: 20,
              cantidad_recibida: 15,
              cumple_administrativa: true,
              cumple_tecnica: false,
              observaciones:
                'Caja golpeada en el transporte; se separa para verificacion.',
              registro_sanitario_id: RS['PR-000088'],
            },
          ]),
        ],
      );
      const consecutivoActa = acta.rows[0].c;
      const vista = await cli.query(
        `select numero_lineas, total_solicitado, total_recibido, lineas_no_conformes_tecnica,
                no_conformidad, dias_desde_orden, proveedor_razon_social, fecha_remision::text as remision
           from vw_recepcion where consecutivo = $1`,
        [consecutivoActa],
      );
      const f = vista.rows[0] ?? {};
      await comoPostgres(cli);
      // (b) El usuario ajeno (solo almacen 02) no debe ver el acta del 01 a traves de la vista.
      await comoUsuario(cli, U.ajeno);
      const ajeno = await cli.query(
        'select consecutivo from vw_recepcion where consecutivo = $1',
        [consecutivoActa],
      );
      await comoPostgres(cli);
      const ajenoVe = ajeno.rows.length > 0;
      return {
        ok:
          Number(f.numero_lineas) === 2 &&
          Number(f.total_solicitado) === 50 &&
          Number(f.total_recibido) === 45 &&
          Number(f.lineas_no_conformes_tecnica) === 1 &&
          f.no_conformidad === 'tecnica' &&
          Number(f.dias_desde_orden) === 5 &&
          f.remision === '2026-11-01' &&
          !ajenoVe,
        detalle:
          `(a) El acta ${consecutivoActa} aparece en la vista con ${f.numero_lineas} lineas, ` +
          `solicitado ${f.total_solicitado}, recibido ${f.total_recibido}, ` +
          `${f.lineas_no_conformes_tecnica} linea no conforme en lo tecnico, no conformidad ` +
          `"${f.no_conformidad}" y ${f.dias_desde_orden} dias desde la orden ${consecutivoOrden} ` +
          `(se esperaba 2, 50, 45, 1, "tecnica" y 5). Ninguna columna almacena la no conformidad: la ` +
          `deriva la vista. (b) El usuario asignado solo al almacen 02 ${ajenoVe ? 'SI ve' : 'no ve'} ` +
          `el acta del 01 a traves de la vista (se esperaba que no): la vista respeta la RLS de quien ` +
          `consulta, prueba de que security_invoker surte efecto.`,
      };
    },
  );

  // M05-12. El selector de registro sanitario de la pantalla lee la tabla registro_sanitario, de
  //         modo que su lectura es parte de la superficie del modulo y se prueba aqui. La politica
  //         la abre a cualquier usuario ACTIVO (los maestros son el catalogo comun) y la cierra al
  //         inactivo; el borrado no se concede en ninguna tabla (regla R5). La escritura al rol sin
  //         maestros/editar ya la cubre P8-4 y no se repite.
  await prueba(
    cli,
    'M05-12. registro_sanitario: lo lee el usuario activo, no el inactivo, y nadie lo borra',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.aux);
      const activo = await cli.query(
        "select count(*)::int as n from registro_sanitario where producto_codigo = 'PR-000088'",
      );
      const veActivo = activo.rows[0].n;
      await comoPostgres(cli);
      await cli.query("update usuario set estado = 'inactivo' where id = $1", [U.aux]);
      await comoUsuario(cli, U.aux);
      const inactivo = await cli.query(
        "select count(*)::int as n from registro_sanitario where producto_codigo = 'PR-000088'",
      );
      const veInactivo = inactivo.rows[0].n;
      await comoPostgres(cli);
      await cli.query("update usuario set estado = 'activo' where id = $1", [U.aux]);
      const eDelete = await esperarFallo(
        cli,
        () =>
          cli.query("delete from registro_sanitario where producto_codigo = 'PR-000088'"),
        (c) => comoUsuario(c, U.lider), // el lider SI tiene maestros/editar y aun asi no borra
      );
      await comoPostgres(cli);
      return {
        ok: veActivo >= 1 && veInactivo === 0 && eDelete?.code === '42501',
        detalle:
          `El auxiliar activo ve ${veActivo} registro(s) sanitario(s) de PR-000088 (se esperaba al ` +
          `menos 1: el selector necesita leerlos) y, inactivado, ve ${veInactivo} (se esperaba 0). El ` +
          `borrado, intentado por el lider que SI tiene maestros/editar, fue rechazado con ` +
          `${eDelete?.code ?? 'sin error'} (se esperaba 42501): ningun registro grabado se borra.`,
      };
    },
  );

  // M05-13. Asunto P24 cerrado. Barrera de base contra recibir de un proveedor no aprobado.
  //         registrar_recepcion rechaza la recepcion si el proveedor indicado existe pero no esta
  //         aprobado (MDP24); rechaza tambien si no existe (MDVAL). Control positivo: con proveedor
  //         aprobado (Alfa) la recepcion se asienta. Segundo control positivo: sin proveedor (el campo
  //         es opcional) la recepcion tambien se asienta.
  await prueba(
    cli,
    'M05-13. P24: recepcion de proveedor no aprobado rechazada (MDP24); aprobado y sin proveedor aceptados',
    async () => {
      await sembrarUsuarios(cli);
      const lineas = JSON.stringify([
        {
          producto_codigo: 'PR-000401',
          lote: 'M05P24',
          cantidad_recibida: 10,
          cumple_administrativa: true,
          cumple_tecnica: true,
        },
      ]);
      // Proveedor Gamma: en_evaluacion (NIT 900100003 en la semilla).
      const gamma = await cli.query(
        "select id from proveedor where numero_identificacion = '900100003'",
      );
      const idGamma = gamma.rows[0].id;
      const eEval = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            JSON.stringify({
              almacen_destino: '01',
              numero_factura: 'F-M05P24A',
              proveedor_id: idGamma,
            }),
            lineas,
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      // Proveedor Delta: suspendido (NIT 900100004 en la semilla).
      const delta = await cli.query(
        "select id from proveedor where numero_identificacion = '900100004'",
      );
      const idDelta = delta.rows[0].id;
      const eSusp = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            JSON.stringify({
              almacen_destino: '01',
              numero_factura: 'F-M05P24B',
              proveedor_id: idDelta,
            }),
            lineas,
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      // Proveedor inexistente.
      const eInex = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            JSON.stringify({
              almacen_destino: '01',
              numero_factura: 'F-M05P24C',
              proveedor_id: '00000000-0000-0000-0000-000000000099',
            }),
            lineas,
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      // Control positivo 1: proveedor Alfa, aprobado (NIT 900100001).
      const alfa = await cli.query(
        "select id from proveedor where numero_identificacion = '900100001'",
      );
      const idAlfa = alfa.rows[0].id;
      await comoUsuario(cli, U.lider);
      const rAlfa = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            almacen_destino: '01',
            numero_factura: 'F-M05P24D',
            proveedor_id: idAlfa,
          }),
          lineas,
        ],
      );
      const cAlfa = rAlfa.rows[0].c;
      await comoPostgres(cli);
      // Control positivo 2: sin proveedor (campo opcional).
      await comoUsuario(cli, U.lider);
      const rSin = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            almacen_destino: '01',
            numero_factura: 'F-M05P24E',
          }),
          lineas,
        ],
      );
      const cSin = rSin.rows[0].c;
      await comoPostgres(cli);
      return {
        ok:
          eEval?.code === 'MDP24' &&
          eSusp?.code === 'MDP24' &&
          eInex?.code === 'MDVAL' &&
          Boolean(cAlfa) &&
          Boolean(cSin),
        detalle:
          `Proveedor en evaluacion: rechazado con ${eEval?.code ?? 'sin error'} (se esperaba MDP24). ` +
          `Proveedor suspendido: rechazado con ${eSusp?.code ?? 'sin error'} (se esperaba MDP24). ` +
          `Proveedor inexistente: rechazado con ${eInex?.code ?? 'sin error'} (se esperaba MDVAL). ` +
          `Proveedor aprobado: acta ${cAlfa}. Sin proveedor: acta ${cSin}. La barrera P24 impide ` +
          `recibir de un proveedor que no este aprobado, desde la base y sin pasar por la interfaz.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // Pruebas del Paso 11 (modulo M06, kardex). El kardex no escribe nada: solo lee y presenta. En
  // consecuencia, lo que hay que demostrar aqui no es que una barrera rechace una escritura -eso ya
  // esta probado y no se repite- sino dos cosas distintas: que la CUENTA del saldo es una sola en
  // todo el sistema, y que no existe ninguna ruta por la que un movimiento pueda editarse o
  // borrarse. Lo que ya estaba probado NO se repite, y se deja dicho donde esta:
  //   - el rechazo de insercion, actualizacion y borrado directos en movimiento_kardex esta en las
  //     pruebas 1, 2 y 3;
  //   - el recorte de la lectura de movimiento_kardex al almacen asignado esta en M2;
  //   - que ninguna funcion ni vista quede abierta de mas esta en L y L-bis.
  // Como siempre, se habla con la base directamente, sin pasar por la interfaz, que es como lo haria
  // quien tomara la clave publica del navegador.
  // NOTA DE IMPLEMENTACION. 2026-11-03. Paso 11 (M06). Propuesta por Claude; sujeta a revision.
  // -----------------------------------------------------------------------------------------
  console.log('\n=== Pruebas del Paso 11 (modulo M06, kardex) ===\n');

  const kardexGenerado = generarKardexDePrueba(50);

  // M06-1. El saldo acumulado de vw_kardex coincide con la suma de un conjunto generado de mas de
  //        cincuenta movimientos irregulares -entradas de apertura, entradas de compra, salidas de
  //        consumo y traslados- repartidos en cuatro baldes y a lo largo de varios dias. La cuenta
  //        contra la que se contrasta la calcula el propio banco en JavaScript, de forma
  //        independiente de la base: si las dos coinciden sobre un conjunto que ningun ser humano
  //        armo a mano, la funcion de ventana acumula lo que debe. Se comprueba ademas que ningun
  //        acumulado es negativo (regla innegociable 8) y que las columnas entrada y salida reparten
  //        la cantidad segun el signo sin inventar un cero donde no hubo movimiento.
  await prueba(
    cli,
    'M06-1. vw_kardex acumula correctamente mas de cincuenta movimientos generados (entradas, salidas y traslados)',
    async () => {
      await sembrarUsuarios(cli);
      await sembrarKardexGenerado(cli, kardexGenerado);
      await comoUsuario(cli, U.lider);
      const r = await cli.query(
        `select lote, almacen_codigo, id, signo, clase, cantidad, entrada, salida, saldo_acumulado
           from vw_kardex
          where producto_codigo = $1 and lote = any($2::text[])
          order by lote, almacen_codigo, fecha_hora, id`,
        [M06.producto, M06.lotes],
      );
      await comoPostgres(cli);
      const filas = r.rows;
      // Ultima fila de cada balde, en el orden del kardex: ahi vive el saldo final del balde.
      const ultimaPorBalde = new Map();
      let negativos = 0;
      let repartoMal = 0;
      const clasesVistas = new Set();
      for (const f of filas) {
        ultimaPorBalde.set(`${f.lote}|${f.almacen_codigo}`, f);
        if (Number(f.saldo_acumulado) < 0) negativos += 1;
        clasesVistas.add(f.clase);
        const esperadaEntrada = f.signo === 'entrada' ? Number(f.cantidad) : 0;
        const esperadaSalida = f.signo === 'salida' ? Number(f.cantidad) : 0;
        if (
          Number(f.entrada) !== esperadaEntrada ||
          Number(f.salida) !== esperadaSalida
        ) {
          repartoMal += 1;
        }
      }
      const discrepancias = [];
      for (const lote of M06.lotes) {
        for (const almacen of M06.almacenes) {
          const esperado = saldoEsperadoM06(kardexGenerado.movimientos, {
            lote,
            almacen,
          });
          const fila = ultimaPorBalde.get(`${lote}|${almacen}`);
          const obtenido = fila ? Number(fila.saldo_acumulado) : null;
          if (obtenido !== esperado) {
            discrepancias.push(
              `${lote}/${almacen}: vista ${obtenido}, banco ${esperado}`,
            );
          }
        }
      }
      const clasesCompletas = [
        'apertura',
        'recepcion',
        'salida_consumo',
        'traslado',
      ].every((c) => clasesVistas.has(c));
      return {
        ok:
          filas.length === kardexGenerado.movimientos.length &&
          discrepancias.length === 0 &&
          negativos === 0 &&
          repartoMal === 0 &&
          clasesCompletas,
        detalle:
          `Se generaron ${kardexGenerado.movimientos.length} movimientos en ` +
          `${kardexGenerado.documentos.length} documentos y la vista devolvio ${filas.length} filas. ` +
          `En los cuatro baldes el saldo acumulado de la ultima fila coincide con la suma que el banco ` +
          `calculo por su cuenta` +
          (discrepancias.length === 0 ? '' : `, SALVO: ${discrepancias.join('; ')}`) +
          `. Acumulados negativos: ${negativos} (se esperaba 0). Filas con el reparto entrada/salida ` +
          `mal hecho: ${repartoMal} (se esperaba 0). Clases presentes: ` +
          `${[...clasesVistas].sort().join(', ')} (se esperaban apertura, recepcion, salida_consumo y ` +
          `traslado: el conjunto incluye la carga del inventario inicial, la compra real, el consumo y ` +
          `el traslado).`,
      };
    },
  );

  // M06-2. saldo_a_fecha reconstruye el saldo que un lote tenia en una fecha pasada. Se corta el
  //        conjunto generado en tres dias intermedios y en un dia anterior al primer movimiento, y
  //        en los cuatro casos el numero que devuelve la base coincide con el que el banco predice.
  //        La reconstruccion la calcula la BASE: la pantalla pregunta y no suma. Se comprueba
  //        tambien el caso sin producto, que devuelve nulo y no cero: "no hay consulta" no es lo
  //        mismo que "no hay saldo", y la pantalla lo muestra como guion.
  await prueba(
    cli,
    'M06-2. saldo_a_fecha devuelve el saldo que el lote tenia en una fecha pasada',
    async () => {
      await sembrarUsuarios(cli);
      await sembrarKardexGenerado(cli, kardexGenerado);
      const ultimoDia = Math.max(...kardexGenerado.movimientos.map((m) => m.dia));
      const cortes = [1, Math.floor(ultimoDia / 2), ultimoDia];
      await comoUsuario(cli, U.lider);
      const obtenidos = [];
      for (const dia of cortes) {
        const r = await cli.query(
          'select public.saldo_a_fecha($1,$2,null,$3::date) as s',
          [M06.producto, M06.lotes[0], fechaDiaM06(dia)],
        );
        obtenidos.push({ dia, valor: Number(r.rows[0].s) });
      }
      // Un dia anterior al primer movimiento: el balde todavia no existia, de modo que el saldo es
      // cero y no un error ni un nulo.
      const antes = await cli.query(
        'select public.saldo_a_fecha($1,$2,null,$3::date) as s',
        [M06.producto, M06.lotes[0], fechaDiaM06(-1)],
      );
      const sinProducto = await cli.query(
        'select public.saldo_a_fecha(null,null,null,null) as s',
      );
      await comoPostgres(cli);
      const fallos = [];
      for (const o of obtenidos) {
        const esperado = saldoEsperadoM06(kardexGenerado.movimientos, {
          lote: M06.lotes[0],
          hastaDia: o.dia,
        });
        if (o.valor !== esperado) {
          fallos.push(`corte en el dia ${o.dia}: base ${o.valor}, banco ${esperado}`);
        }
      }
      const valorAntes = Number(antes.rows[0].s);
      const valorSinProducto = sinProducto.rows[0].s;
      return {
        ok: fallos.length === 0 && valorAntes === 0 && valorSinProducto === null,
        detalle:
          `Cortando el lote ${M06.lotes[0]} en los dias ${cortes.join(', ')} desde ${M06.diaCero}, ` +
          `la base devolvio ${obtenidos.map((o) => o.valor).join(', ')} y el banco esperaba ` +
          `${cortes
            .map((d) =>
              saldoEsperadoM06(kardexGenerado.movimientos, {
                lote: M06.lotes[0],
                hastaDia: d,
              }),
            )
            .join(', ')}` +
          (fallos.length === 0 ? '' : ` (DISCREPA en ${fallos.join('; ')})`) +
          `. Un dia antes del primer movimiento devolvio ${valorAntes} (se esperaba 0: el balde no ` +
          `existia). Sin producto devolvio ${valorSinProducto === null ? 'nulo' : valorSinProducto} ` +
          `(se esperaba nulo: una pregunta no formada no se contesta con un cero).`,
      };
    },
  );

  // M06-3. LA PRUEBA CENTRAL DEL MODULO, pedida de forma expresa por el propietario: demuestra que
  //        la cuenta de la pantalla y la de la base no se separaron. El saldo acumulado de la ULTIMA
  //        fila del kardex, que es el numero que el operario lee al pie de la columna, tiene que
  //        coincidir con vw_saldo, que es el que alimenta las existencias del resto del sistema, y
  //        con saldo_a_fecha sin corte, que es el que muestra la cabecera. Tres caminos distintos
  //        hacia el mismo numero: si alguno se separara, el inventario tendria dos verdades.
  //        (b) Y no se separan PARA NINGUNA IDENTIDAD: el usuario asignado solo al almacen 02 ve a
  //        traves de la vista unicamente ese almacen, y SU acumulado tambien coincide con SU
  //        vw_saldo y con el que ve el lider para ese mismo balde. Esto no repite M2 -que prueba el
  //        recorte de la lectura- sino que comprueba que el recorte no descuadra la cuenta, que es
  //        el riesgo real de calcular un acumulado con una funcion de ventana bajo RLS.
  //
  //        Nota sobre una diferencia de forma entre las dos vistas, que no es un defecto pero
  //        conviene dejar escrita: vw_saldo agrupa por (producto, lote, almacen, fecha_vencimiento)
  //        y omite los baldes en cero, mientras vw_kardex particiona por (producto, lote, almacen).
  //        Las dos cuentas coinciden mientras un lote tenga una sola fecha de vencimiento, que es lo
  //        que ocurre en la practica porque el vencimiento es un atributo del lote; nada en el
  //        esquema lo obliga todavia, y queda anotado como pendiente en docs/13.
  await prueba(
    cli,
    'M06-3. El saldo acumulado del kardex coincide con vw_saldo y con saldo_a_fecha, para cualquier identidad',
    async () => {
      await sembrarUsuarios(cli);
      await sembrarKardexGenerado(cli, kardexGenerado);
      await comoUsuario(cli, U.lider);
      const kardex = await cli.query(
        `select lote, almacen_codigo, saldo_acumulado
           from vw_kardex
          where producto_codigo = $1 and lote = any($2::text[])
          order by lote, almacen_codigo, fecha_hora, id`,
        [M06.producto, M06.lotes],
      );
      const vistaSaldo = await cli.query(
        `select lote, almacen_codigo, saldo from vw_saldo
          where producto_codigo = $1 and lote = any($2::text[])`,
        [M06.producto, M06.lotes],
      );
      const ultimaPorBalde = new Map();
      for (const f of kardex.rows) {
        ultimaPorBalde.set(`${f.lote}|${f.almacen_codigo}`, Number(f.saldo_acumulado));
      }
      const saldoPorBalde = new Map();
      for (const f of vistaSaldo.rows) {
        saldoPorBalde.set(`${f.lote}|${f.almacen_codigo}`, Number(f.saldo));
      }
      const fallos = [];
      let comparados = 0;
      for (const [balde, acumulado] of ultimaPorBalde) {
        const [lote, almacen] = balde.split('|');
        const r = await cli.query('select public.saldo_a_fecha($1,$2,$3,null) as s', [
          M06.producto,
          lote,
          almacen,
        ]);
        const aFecha = Number(r.rows[0].s);
        // vw_saldo omite los baldes cuyo saldo es cero (su clausula having). Un balde en cero debe,
        // por tanto, estar AUSENTE de vw_saldo; tratarlo como discrepancia seria acusar a la vista
        // de algo que hace a proposito.
        const deSaldo = saldoPorBalde.has(balde) ? saldoPorBalde.get(balde) : 0;
        comparados += 1;
        if (acumulado !== deSaldo || acumulado !== aFecha) {
          fallos.push(
            `${balde}: kardex ${acumulado}, vw_saldo ${deSaldo}, saldo_a_fecha ${aFecha}`,
          );
        }
      }
      await comoPostgres(cli);

      // (b) El usuario ajeno, asignado solo al almacen 02.
      await comoUsuario(cli, U.ajeno);
      const ajenoKardex = await cli.query(
        `select almacen_codigo, saldo_acumulado
           from vw_kardex
          where producto_codigo = $1 and lote = $2
          order by fecha_hora, id`,
        [M06.producto, M06.lotes[0]],
      );
      const ajenoSaldo = await cli.query(
        `select saldo from vw_saldo
          where producto_codigo = $1 and lote = $2 and almacen_codigo = '02'`,
        [M06.producto, M06.lotes[0]],
      );
      await comoPostgres(cli);
      const almacenesQueVe = [...new Set(ajenoKardex.rows.map((f) => f.almacen_codigo))];
      const ultimoAjeno =
        ajenoKardex.rows.length > 0
          ? Number(ajenoKardex.rows[ajenoKardex.rows.length - 1].saldo_acumulado)
          : null;
      const saldoAjeno =
        ajenoSaldo.rows.length > 0 ? Number(ajenoSaldo.rows[0].saldo) : 0;
      const delLider = ultimaPorBalde.get(`${M06.lotes[0]}|02`) ?? null;
      const ajenoCuadra =
        almacenesQueVe.length === 1 &&
        almacenesQueVe[0] === '02' &&
        ultimoAjeno === saldoAjeno &&
        ultimoAjeno === delLider;
      return {
        ok: comparados === 4 && fallos.length === 0 && ajenoCuadra,
        detalle:
          `(a) En los ${comparados} baldes del conjunto, el saldo acumulado de la ultima fila del ` +
          `kardex coincide con vw_saldo y con saldo_a_fecha sin corte` +
          (fallos.length === 0
            ? ': los tres caminos llegan al mismo numero y el saldo tiene una sola definicion.'
            : `, SALVO: ${fallos.join('; ')}.`) +
          ` (b) El usuario asignado solo al almacen 02 ve a traves de la vista los almacenes ` +
          `[${almacenesQueVe.join(', ')}] (se esperaba solo 02) y su acumulado final es ` +
          `${ultimoAjeno}, igual a su vw_saldo (${saldoAjeno}) y al que ve el lider para ese mismo ` +
          `balde (${delLider}): el recorte por RLS oculta filas de OTROS baldes sin descuadrar la ` +
          `cuenta del balde que si ve.`,
      };
    },
  );

  // M06-4. (a) Dos movimientos nacidos en la MISMA transaccion comparten fecha_hora -el reloj de la
  //        base es constante dentro de una transaccion, regla innegociable 4- y se ordenan de forma
  //        estable por el id de insercion. Se graba a proposito el caso que mas duele: una entrada
  //        de 100 y una salida de 40 en el MISMO balde y en el MISMO instante. Si la vista acumulara
  //        en el orden contrario, la primera fila mostraria un saldo de -40 que nunca ocurrio. La
  //        prueba exige que la fila de menor id traiga 100 y la de mayor id traiga 60, y que ninguna
  //        sea negativa. Esto cierra el asunto P2 de docs/13.
  //        (b) El filtro por rango de fechas oculta filas SIN alterar el acumulado: la primera fila
  //        visible trae ya sumado todo lo anterior al rango, que es lo que un auditor necesita. Se
  //        comprueba contra el conjunto generado y se verifica que el filtro si oculto movimientos,
  //        para que la afirmacion no pase en verde sobre un rango que no recorta nada.
  await prueba(
    cli,
    'M06-4. Dos movimientos del mismo instante se ordenan por id sin saldo negativo, y el filtro de fechas no altera el acumulado',
    async () => {
      await sembrarUsuarios(cli);
      await cli.query(
        `insert into documento (consecutivo, tipo, estado, almacen_destino, usuario_id)
         values ('M06-INSTANTE','ajuste','cerrada','01',$1)`,
        [U.lider],
      );
      // Las dos inserciones OMITEN fecha_hora para que la tome del reloj de la base. Al correr en la
      // misma transaccion, now() devuelve el mismo instante en ambas: la igualdad no se simula con
      // un literal, se produce por el mismo mecanismo que la produce en la operacion real.
      for (const mov of [
        { signo: 'entrada', cantidad: 100 },
        { signo: 'salida', cantidad: 40 },
      ]) {
        await cli.query(
          `insert into movimiento_kardex
             (documento_consecutivo, producto_codigo, lote, fecha_vencimiento,
              registro_sanitario_id, almacen_codigo, signo, cantidad, clase, usuario_id)
           values ('M06-INSTANTE',$1,'M06T1','2028-12-31',$2,'01',$3::signo_movimiento,$4,'ajuste',$5)`,
          [M06.producto, RS[M06.producto], mov.signo, mov.cantidad, U.lider],
        );
      }
      await comoUsuario(cli, U.lider);
      const par = await cli.query(
        `select id, signo, cantidad, saldo_acumulado, fecha_hora::text as marca
           from vw_kardex
          where producto_codigo = $1 and lote = 'M06T1'
          order by fecha_hora, id`,
        [M06.producto],
      );
      await comoPostgres(cli);
      const a = par.rows[0] ?? {};
      const b = par.rows[1] ?? {};
      const mismoInstante = par.rows.length === 2 && a.marca === b.marca;
      const ordenEstable = par.rows.length === 2 && Number(a.id) < Number(b.id);
      const sinNegativo = par.rows.every((f) => Number(f.saldo_acumulado) >= 0);
      const acumuladosBien =
        Number(a.saldo_acumulado) === 100 && Number(b.saldo_acumulado) === 60;

      // (b) El filtro por rango sobre el conjunto generado.
      await sembrarKardexGenerado(cli, kardexGenerado);
      const corte = elegirCorteM06(kardexGenerado.movimientos);
      let filtroBien = false;
      let primeraVisible = null;
      if (corte) {
        await comoUsuario(cli, U.lider);
        const r = await cli.query(
          `select saldo_acumulado from vw_kardex
            where producto_codigo = $1 and lote = $2 and almacen_codigo = $3
              and fecha_hora >= $4::date
            order by fecha_hora, id
            limit 1`,
          [M06.producto, corte.lote, corte.almacen, fechaDiaM06(corte.corteDia)],
        );
        await comoPostgres(cli);
        primeraVisible = r.rows.length > 0 ? Number(r.rows[0].saldo_acumulado) : null;
        filtroBien = primeraVisible === corte.acumuladoEsperado && corte.ocultos > 0;
      }
      return {
        ok:
          mismoInstante &&
          ordenEstable &&
          sinNegativo &&
          acumuladosBien &&
          Boolean(corte) &&
          filtroBien,
        detalle:
          `(a) La entrada de 100 y la salida de 40 grabadas en la misma transaccion comparten la ` +
          `marca temporal (${mismoInstante ? 'iguales' : 'DISTINTAS'}: ${a.marca ?? 'sin fila'}) y la ` +
          `vista las acumulo en ${Number(a.saldo_acumulado)} y ${Number(b.saldo_acumulado)} ` +
          `(se esperaba 100 y 60, en ese orden, por id de insercion ${a.id} < ${b.id}). Ningun ` +
          `acumulado negativo: ${sinNegativo ? 'correcto' : 'APARECIO UNO'}. Si la ventana ordenara ` +
          `solo por fecha_hora, la primera fila podria mostrar -40, un saldo que nunca ocurrio. ` +
          `(b) Filtrando el balde ${corte?.lote ?? '?'}/${corte?.almacen ?? '?'} desde el dia ` +
          `${corte?.corteDia ?? '?'}, se ocultaron ${corte?.ocultos ?? 0} movimiento(s) y quedaron ` +
          `${corte?.visibles ?? 0} visibles; la primera fila visible trae acumulado ` +
          `${primeraVisible} y el banco esperaba ${corte?.acumuladoEsperado ?? '?'}, que incluye todo ` +
          `lo anterior al rango (la fila por si sola solo aporta ${corte?.propioDeLaFila ?? '?'}).`,
      };
    },
  );

  // M06-5. NO EXISTE RUTA DE ESCRITURA sobre movimiento_kardex. Las pruebas 1, 2 y 3 demuestran que
  //        un INTENTO de insertar, actualizar o borrar es rechazado; esta prueba demuestra algo
  //        distinto y mas fuerte: que no hay por donde. Se interroga al catalogo real por los
  //        privilegios de tabla de los dos roles de la API y por las politicas de la tabla. La
  //        lectura esta concedida y recortada por una sola politica de select; insercion,
  //        actualizacion, borrado y vaciado no estan concedidos a nadie, y no existe politica para
  //        ninguna de esas operaciones, de modo que la ausencia de politica ya prohibe. Un intento
  //        es un caso; el catalogo es la regla.
  await prueba(
    cli,
    'M06-5. movimiento_kardex no tiene privilegio ni politica de escritura para ningun rol de la API',
    async () => {
      const r = await cli.query(`
        select
          has_table_privilege('authenticated','public.movimiento_kardex','SELECT')   as auth_select,
          has_table_privilege('authenticated','public.movimiento_kardex','INSERT')   as auth_insert,
          has_table_privilege('authenticated','public.movimiento_kardex','UPDATE')   as auth_update,
          has_table_privilege('authenticated','public.movimiento_kardex','DELETE')   as auth_delete,
          has_table_privilege('authenticated','public.movimiento_kardex','TRUNCATE') as auth_truncate,
          has_table_privilege('anon','public.movimiento_kardex','SELECT')            as anon_select,
          has_table_privilege('anon','public.movimiento_kardex','INSERT')            as anon_insert,
          has_table_privilege('anon','public.movimiento_kardex','UPDATE')            as anon_update,
          has_table_privilege('anon','public.movimiento_kardex','DELETE')            as anon_delete,
          (select relrowsecurity from pg_class
            where oid = 'public.movimiento_kardex'::regclass)                        as rls,
          (select count(*)::int from pg_policies
            where schemaname = 'public' and tablename = 'movimiento_kardex')         as politicas,
          (select count(*)::int from pg_policies
            where schemaname = 'public' and tablename = 'movimiento_kardex'
              and cmd <> 'SELECT')                                                   as politicas_escritura`);
      const f = r.rows[0];
      const escriturasConcedidas = [
        f.auth_insert ? 'authenticated/INSERT' : null,
        f.auth_update ? 'authenticated/UPDATE' : null,
        f.auth_delete ? 'authenticated/DELETE' : null,
        f.auth_truncate ? 'authenticated/TRUNCATE' : null,
        f.anon_insert ? 'anon/INSERT' : null,
        f.anon_update ? 'anon/UPDATE' : null,
        f.anon_delete ? 'anon/DELETE' : null,
      ].filter(Boolean);
      return {
        ok:
          f.auth_select === true &&
          f.anon_select === false &&
          f.rls === true &&
          escriturasConcedidas.length === 0 &&
          Number(f.politicas) === 1 &&
          Number(f.politicas_escritura) === 0,
        detalle:
          `El catalogo dice: authenticated tiene SELECT (${f.auth_select}) y anon no (${f.anon_select}); ` +
          `privilegios de escritura concedidos: ` +
          `${escriturasConcedidas.length === 0 ? 'ninguno' : escriturasConcedidas.join(', ')} ` +
          `(se esperaba ninguno). La RLS esta activada (${f.rls}) y la tabla tiene ` +
          `${f.politicas} politica(s), de las cuales ${f.politicas_escritura} son de escritura (se ` +
          `esperaba 1 y 0: una sola politica de lectura y ninguna de escritura, y con RLS activada la ` +
          `ausencia de politica ya prohibe). No hay ruta: el libro de entradas y salidas es inmutable ` +
          `para la API (reglas innegociables 5 y 7).`,
      };
    },
  );

  // M06-6. Hermana de la anterior por el otro flanco: las funciones. Una funcion SECURITY DEFINER
  //        abierta a la API escribe como su dueno y por tanto ELUDE las politicas; si alguna
  //        actualizara o borrara un movimiento, la barrera de M06-5 no serviria de nada y el aviso
  //        no aparecera en ningun catalogo de privilegios. Por eso se recorren TODAS las funciones
  //        del esquema public abiertas a authenticated o a anon y se busca en su cuerpo una
  //        sentencia de actualizacion, borrado o vaciado sobre movimiento_kardex. La insercion NO se
  //        persigue: las funciones de negocio tienen que insertar, es su razon de existir, y una
  //        correccion se graba como un movimiento nuevo de reversion y nunca tocando el original
  //        (regla innegociable 5).
  //
  //        La prueba lleva su propio CONTROL, y hace falta: una prueba que recorriera cero funciones,
  //        o que mirara un cuerpo vacio, pasaria en verde sin haber comprobado nada. Por eso exige
  //        ademas que al menos una funcion abierta SI inserte en movimiento_kardex. Si el recorrido
  //        o el recortador de comentarios dejaran de funcionar, el control falla y lo dice.
  await prueba(
    cli,
    'M06-6. Ninguna funcion abierta a la API actualiza, borra ni vacia movimiento_kardex',
    async () => {
      const r = await cli.query(`
        select p.proname as nombre,
               pg_get_function_identity_arguments(p.oid) as args,
               pg_get_functiondef(p.oid) as definicion
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.prokind = 'f'
           and (has_function_privilege('authenticated', p.oid, 'EXECUTE')
                or has_function_privilege('anon', p.oid, 'EXECUTE'))
         order by p.proname`);
      const prohibidas = [
        {
          etiqueta: 'update',
          patron: /\bupdate\s+(?:only\s+)?(?:public\.)?movimiento_kardex\b/,
        },
        {
          etiqueta: 'delete',
          patron: /\bdelete\s+from\s+(?:only\s+)?(?:public\.)?movimiento_kardex\b/,
        },
        {
          etiqueta: 'truncate',
          patron:
            /\btruncate\s+(?:table\s+)?(?:only\s+)?(?:public\.)?movimiento_kardex\b/,
        },
      ];
      const culpables = [];
      let conInsercion = 0;
      for (const f of r.rows) {
        const cuerpo = cuerpoSinComentarios(f.definicion);
        for (const p of prohibidas) {
          if (p.patron.test(cuerpo)) {
            culpables.push(`${f.nombre}(${f.args}) hace ${p.etiqueta}`);
          }
        }
        if (/\binsert\s+into\s+(?:public\.)?movimiento_kardex\b/.test(cuerpo)) {
          conInsercion += 1;
        }
      }
      return {
        ok: r.rows.length >= 20 && culpables.length === 0 && conInsercion >= 1,
        detalle:
          `Se recorrieron ${r.rows.length} funcion(es) del esquema public abiertas a authenticated o ` +
          `anon (se esperaban al menos 20: un recorrido vacio no probaria nada) y ninguna actualiza, ` +
          `borra ni vacia movimiento_kardex` +
          (culpables.length === 0 ? '' : `, SALVO: ${culpables.join('; ')}`) +
          `. Como control del propio recorrido, ${conInsercion} de ellas SI insertan en la tabla (se ` +
          `esperaba al menos 1): el detector lee cuerpos reales, de modo que su silencio sobre la ` +
          `actualizacion y el borrado significa algo. Una correccion se graba como movimiento nuevo de ` +
          `reversion; el original nunca se toca.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // Pruebas de los asuntos P27 (zona horaria institucional) y P30 (un lote, un vencimiento), que el
  // propietario ordeno resolver antes de cerrar el Paso 11. Las dos barreras se ejercen hablando con
  // la base directamente, que es como lo haria quien tomara la clave publica del navegador.
  //
  // COMO SE PRUEBA UNA ZONA HORARIA SIN PODER MOVER EL RELOJ. No se puede adelantar now() ni esperar
  // a las siete de la noche de Bogota para ver el defecto. Lo que si se puede, y es mas fuerte, es
  // cambiar la ZONA declarada y comprobar que la decision de la base cambia con ella: se eligen dos
  // zonas en las que, en este mismo instante, el calendario marca dias distintos -una muy adelantada
  // y otra muy atrasada, veintiseis horas entre si, de modo que sus fechas SIEMPRE difieren- y se
  // ejerce la regla innegociable 3 sobre el mismo lote, el mismo saldo y el mismo instante. Si el
  // bloqueo por vencimiento aparece con una zona y no con la otra, queda demostrado que la regla lee
  // el parametro y no la zona de la sesion del servidor. Los cambios de parametro viven dentro de la
  // transaccion de `prueba`, que SIEMPRE se revierte: la zona real de la base queda intacta.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-03. Propuesta por Claude; responde a dos instrucciones expresas
  // del propietario al cerrar el Paso 11.
  // -----------------------------------------------------------------------------------------
  console.log(
    '\n=== Pruebas de la zona horaria institucional (P27) y del lote con un solo vencimiento (P30) ===\n',
  );

  // P27-1. fecha_institucional resuelve el dia con la zona del PARAMETRO y no con la de la sesion.
  //        Se fija la sesion en UTC a proposito, porque es la zona con la que nace un proyecto de
  //        Supabase y la que producia el defecto. La marca elegida -dos de la manana del 15 de junio
  //        en UTC- es la que mejor lo muestra: en Colombia son las nueve de la noche del dia 14.
  //        Truncada con la zona del servidor da el 15; con la de la institucion, el 14. La segunda
  //        mitad de la prueba cambia el parametro a una zona del otro extremo del mundo y comprueba
  //        que el resultado cambia con el: la funcion no trae Bogota cableada.
  await prueba(
    cli,
    'P27-1. fecha_institucional sigue la zona del parametro, no la de la sesion del servidor',
    async () => {
      await cli.query("set local timezone to 'UTC'");
      await fijarZonaHoraria(cli, 'America/Bogota');
      const marca = '2026-06-15T02:00:00Z';
      const r = await cli.query(
        `select ($1::timestamptz)::date::text as servidor,
                public.fecha_institucional($1::timestamptz)::text as institucion`,
        [marca],
      );
      await fijarZonaHoraria(cli, 'Asia/Tokyo');
      const r2 = await cli.query(
        'select public.fecha_institucional($1::timestamptz)::text as institucion',
        [marca],
      );
      const servidor = r.rows[0].servidor;
      const bogota = r.rows[0].institucion;
      const tokio = r2.rows[0].institucion;
      return {
        ok:
          servidor === '2026-06-15' && bogota === '2026-06-14' && tokio === '2026-06-15',
        detalle:
          `La marca ${marca}, truncada con la zona de la SESION (UTC), cae el ${servidor} (se ` +
          `esperaba 2026-06-15); con la zona de la institucion en America/Bogota cae el ${bogota} ` +
          `(se esperaba 2026-06-14, porque alli eran las nueve de la noche del dia anterior); y con ` +
          `el parametro en Asia/Tokyo cae el ${tokio} (se esperaba 2026-06-15). La fecha la decide ` +
          `el parametro de configuracion, no la sesion del servidor ni una zona cableada.`,
      };
    },
  );

  // P27-2. LA PRUEBA QUE IMPORTA: el bloqueo por vencimiento (regla innegociable 3) obedece a la zona
  //        declarada. Mismo lote, mismo saldo, mismo instante y dos zonas distintas: con la zona
  //        adelantada el lote vence HOY y la salida se rechaza con MDR03; con la zona atrasada ese
  //        mismo dia todavia esta en el futuro y la salida procede. Esto es, exactamente, las cinco
  //        horas de inventario que el propietario no acepto perder, medidas con el reloj de la base.
  //        La salida lleva justificacion de lote para que el criterio de primero en vencer no se
  //        interponga: lo que se mide aqui es el bloqueo por vencimiento y nada mas.
  await prueba(
    cli,
    'P27-2. Regla 3: el mismo lote se bloquea o se despacha segun la zona horaria declarada',
    async () => {
      await sembrarUsuarios(cli);
      // Dos zonas separadas veintiseis horas: sus fechas de calendario nunca coinciden.
      const zonas = await cli.query(
        `select z.zona, (now() at time zone z.zona)::date::text as dia
           from unnest(array['Pacific/Kiritimati','Etc/GMT+12']) as z(zona)
          order by 2 desc`,
      );
      const adelantada = zonas.rows[0];
      const atrasada = zonas.rows[zonas.rows.length - 1];
      // El lote vence el dia que HOY es en la zona adelantada.
      await fijarZonaHoraria(cli, adelantada.zona);
      await sembrarStock(cli, 'PR-000088', 'P27ZONA', '01', 60, adelantada.dia);
      const salida = [
        JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
        JSON.stringify([
          {
            producto_codigo: 'PR-000088',
            lote: 'P27ZONA',
            cantidad: 5,
            justificacion_lote:
              'Lote unico de la prueba; no se mide aqui el criterio FEFO.',
          },
        ]),
      ];
      const eAdelantada = await esperarFallo(
        cli,
        () => cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', salida),
        (c) => comoUsuario(c, U.aux),
      );
      // Misma mercancia, mismo instante, zona atrasada: ese dia aun no llega y la salida procede.
      await fijarZonaHoraria(cli, atrasada.zona);
      await comoUsuario(cli, U.aux);
      const r = await cli.query(
        'select public.registrar_salida($1::jsonb,$2::jsonb) as c',
        salida,
      );
      const acta = r.rows[0].c;
      await comoPostgres(cli);
      return {
        ok:
          adelantada.dia > atrasada.dia && eAdelantada?.code === 'MDR03' && Boolean(acta),
        detalle:
          `El lote P27ZONA vence el ${adelantada.dia}. Con la zona de la institucion en ` +
          `${adelantada.zona}, donde hoy es ${adelantada.dia}, la salida fue rechazada con ` +
          `${eAdelantada?.code ?? 'ningun error'} (se esperaba MDR03: vence hoy). Con la zona en ` +
          `${atrasada.zona}, donde en este mismo instante todavia es ${atrasada.dia}, la MISMA ` +
          `salida se grabo como ${acta}. No cambio el reloj ni el inventario: cambio la zona ` +
          `declarada, y con ella el dia que la regla innegociable 3 considera hoy.`,
      };
    },
  );

  // P27-3. La zona no se puede dejar invalida, y si faltara la base lo dice en voz alta. Cinco
  //        comprobaciones: un nombre que no existe se rechaza con MDZON al ACTUALIZAR; el valor en
  //        blanco tambien; un nombre con espacios al borde se guarda normalizado (un espacio
  //        invisible al final haria fallar la comparacion en cada lectura posterior); un nombre que
  //        no existe se rechaza TAMBIEN AL INSERTAR; y si la fila del parametro desapareciera,
  //        hoy_institucional NO vuelve en silencio a la zona del servidor, sino que falla con MDZON.
  //        Esa ultima es la que importa de verdad: un error con mensaje claro se corrige en un
  //        minuto, y un bloqueo por vencimiento corrido cinco horas no se descubre nunca.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-09. Esta prueba se reforzo en dos puntos despues del defecto del
  // parametro faltante, por instruccion del propietario de no darla por explicada. Primero, ahora
  // ESTABLECE su precondicion con fijarZonaHoraria en lugar de suponer que la fila existe: antes,
  // sobre una base sin el parametro, sus UPDATE afectaban cero filas, no disparaban el trigger y la
  // prueba reportaba "rechazado con ningun error", que acusa al trigger de estar averiado cuando lo
  // que faltaba era el dato. Segundo, se agrego el camino de INSERCION, que no estaba cubierto: el
  // trigger es `before insert or update` y solo se ejercia la rama de actualizacion, de modo que un
  // error que dejara sin vigilar la insercion habria pasado en verde.
  await prueba(
    cli,
    'P27-3. La zona invalida o vacia se rechaza al actualizar y al insertar (MDZON), se guarda normalizada y su ausencia falla en voz alta',
    async () => {
      // Precondicion explicita: la fila existe y vale America/Bogota. Si no se pudiera establecer,
      // fijarZonaHoraria lanza con ese texto y la prueba lo reporta tal cual.
      await fijarZonaHoraria(cli, 'America/Bogota');

      const eInvalida = await esperarFallo(cli, () =>
        cli.query(
          "update parametro set valor = 'Marte/Olimpo' where clave = 'zona_horaria'",
        ),
      );
      const eVacia = await esperarFallo(cli, () =>
        cli.query("update parametro set valor = '   ' where clave = 'zona_horaria'"),
      );
      const normalizado = await cli.query(
        `update parametro set valor = '  America/Bogota  ' where clave = 'zona_horaria'
         returning valor`,
      );

      // Camino de insercion: se borra la fila y se intenta crearla con una zona inexistente.
      await cli.query("delete from parametro where clave = 'zona_horaria'");
      const eInsertInvalida = await esperarFallo(cli, () =>
        cli.query(
          `insert into parametro (clave, valor, tipo)
           values ('zona_horaria', 'Marte/Olimpo', 'texto')`,
        ),
      );

      // La insercion invalida se revirtio, de modo que la fila sigue ausente: es el estado en que se
      // comprueba que la lectura falla en voz alta en lugar de suponer la zona del servidor.
      const eSinParametro = await esperarFallo(cli, () =>
        cli.query('select public.hoy_institucional()'),
      );
      const ausente = await cli.query(
        "select count(*)::int as n from parametro where clave = 'zona_horaria'",
      );
      return {
        ok:
          eInvalida?.code === 'MDZON' &&
          eVacia?.code === 'MDZON' &&
          normalizado.rows[0]?.valor === 'America/Bogota' &&
          eInsertInvalida?.code === 'MDZON' &&
          eSinParametro?.code === 'MDZON' &&
          ausente.rows[0].n === 0,
        detalle:
          `Partiendo de la fila ya establecida en America/Bogota: al ACTUALIZAR, el nombre ` +
          `inexistente "Marte/Olimpo" fue rechazado con ${eInvalida?.code ?? 'ningun error'} y el ` +
          `valor en blanco con ${eVacia?.code ?? 'ningun error'} (se esperaba MDZON en ambos). ` +
          `"  America/Bogota  " quedo guardado como "${normalizado.rows[0]?.valor}", sin los ` +
          `espacios. Al INSERTAR sobre la fila borrada, "Marte/Olimpo" fue rechazado con ` +
          `${eInsertInvalida?.code ?? 'ningun error'} (se esperaba MDZON: el trigger vigila las dos ` +
          `rutas, no solo la actualizacion). Con la fila ausente -quedaron ${ausente.rows[0].n} ` +
          `filas, se esperaban 0-, hoy_institucional fallo con ` +
          `${eSinParametro?.code ?? 'ningun error'} (se esperaba MDZON): no vuelve en silencio a la ` +
          `zona del servidor, que es el defecto que esta correccion existe para evitar. Todo se ` +
          `revierte al cerrar la prueba.`,
      };
    },
  );

  // P27-4. Guardian sobre el catalogo real: en la base APLICADA no queda ninguna funcion que trunque
  //        una marca de tiempo a fecha ni que compare contra la fecha del servidor, y ningun valor por
  //        omision de columna que lo haga. No se lee el repositorio sino pg_get_functiondef y
  //        pg_attrdef, de modo que la prueba vigila lo que la base tiene de verdad, venga el cambio por
  //        donde venga. Los comentarios se recortan antes de buscar: varias funciones EXPLICAN en su
  //        encabezado que ya no usan current_date, y un detector que leyera esas frases acusaria
  //        precisamente a las mejor documentadas. La prueba lleva su propio CONTROL -exige que al menos
  //        cinco funciones SI invoquen los ayudantes de zona- porque un recorrido vacio pasaria en
  //        verde sin haber comprobado nada.
  await prueba(
    cli,
    'P27-4. Ninguna funcion ni valor por omision de la base usa la fecha de la sesion del servidor',
    async () => {
      const r = await cli.query(`
        select n.nspname as esquema, p.proname as nombre,
               pg_get_function_identity_arguments(p.oid) as args,
               pg_get_functiondef(p.oid) as definicion
          from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
         where n.nspname in ('public','interno')
           and p.prokind = 'f'
         order by n.nspname, p.proname`);
      const prohibidas = [
        { etiqueta: 'current_date', patron: /\bcurrent_date\b/ },
        {
          etiqueta: 'extract(year from now())',
          patron: /extract\s*\(\s*year\s+from\s+now\s*\(\s*\)\s*\)/,
        },
        { etiqueta: 'now()::date', patron: /\bnow\s*\(\s*\)\s*::\s*date\b/ },
        { etiqueta: 'localtimestamp', patron: /\blocaltimestamp\b/ },
      ];
      const culpables = [];
      let conAyudante = 0;
      for (const f of r.rows) {
        const cuerpo = cuerpoSinComentarios(f.definicion);
        for (const p of prohibidas) {
          if (p.patron.test(cuerpo)) {
            culpables.push(`${f.esquema}.${f.nombre}(${f.args}) usa ${p.etiqueta}`);
          }
        }
        if (/\b(hoy_institucional|fecha_institucional)\s*\(/.test(cuerpo)) {
          conAyudante += 1;
        }
      }
      // Valores por omision de columna: ninguno puede resolver la fecha con la zona del servidor, y
      // el de documento.fecha_documento tiene que invocar al ayudante (lo cambio la migracion 0029).
      const defectos = await cli.query(`
        select c.relname as tabla, a.attname as columna,
               pg_get_expr(d.adbin, d.adrelid) as expresion
          from pg_attrdef d
          join pg_class c on c.oid = d.adrelid
          join pg_namespace n on n.oid = c.relnamespace
          join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
         where n.nspname = 'public'
         order by c.relname, a.attname`);
      const defectosMalos = defectos.rows.filter((f) =>
        /current_date|now\(\)::date|localtimestamp/i.test(String(f.expresion)),
      );
      const omisionFecha = defectos.rows.find(
        (f) => f.tabla === 'documento' && f.columna === 'fecha_documento',
      );
      const omisionOk = /hoy_institucional/.test(String(omisionFecha?.expresion ?? ''));
      return {
        ok:
          r.rows.length >= 30 &&
          culpables.length === 0 &&
          conAyudante >= 5 &&
          defectosMalos.length === 0 &&
          omisionOk,
        detalle:
          `Se recorrieron ${r.rows.length} funcion(es) de los esquemas public e interno (se esperaban ` +
          `al menos 30: un recorrido vacio no probaria nada) y ninguna usa current_date, ` +
          `extract(year from now()), now()::date ni localtimestamp` +
          (culpables.length === 0 ? '' : `, SALVO: ${culpables.join('; ')}`) +
          `. Como control del propio recorrido, ${conAyudante} de ellas SI invocan ` +
          `hoy_institucional o fecha_institucional (se esperaban al menos 5): el detector lee cuerpos ` +
          `reales. De los ${defectos.rows.length} valores por omision del esquema public, ` +
          `${defectosMalos.length} resuelven la fecha con la zona del servidor (se esperaba 0), y el ` +
          `de documento.fecha_documento es "${omisionFecha?.expresion ?? 'ninguno'}" (se esperaba que ` +
          `invocara hoy_institucional).`,
      };
    },
  );

  // P27-5. Todo parametro que una funcion de la base consulta EXISTE en la tabla parametro.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-09. Esta prueba cierra la CLASE de defecto que nos costo 61 de
  // 90 pruebas en rojo, no el caso. La migracion 0029 creo las funciones que leen el parametro
  // zona_horaria pero dejo su valor inicial solo en la semilla, y las semillas no corren al
  // actualizar un despliegue que ya existe: sobre una base con datos el parametro nunca se inserto.
  // La prueba no mira el repositorio sino el CATALOGO de la base, de modo que vigila lo que la base
  // tiene de verdad, venga el cambio por donde venga, y no depende de que nadie recuerde la regla.
  //
  // Lleva su propio CONTROL POSITIVO, que es la parte que la hace creible: ademas de comprobar que
  // hoy no falta ninguno, BORRA un parametro dentro de la transaccion revertida y exige que el
  // detector lo acuse. Un detector que no detecta nada pasaria en verde sin haber comprobado nada,
  // que es precisamente la forma en que este defecto se nos escapo.
  await prueba(
    cli,
    'P27-5. Todo parametro que las funciones de la base consultan existe en la tabla parametro',
    async () => {
      // Se lee el catalogo y se borra con el rol privilegiado de forma explicita: esta prueba no
      // mide permisos, mide existencia de datos, y heredar un rol de la prueba anterior la volveria
      // dependiente del orden del banco.
      await comoPostgres(cli);
      const antes = await revisarParametrosExigidos(cli);

      // Control positivo: sin la fila de zona_horaria, el detector tiene que acusarla por nombre.
      await cli.query("delete from parametro where clave = 'zona_horaria'");
      const despues = await revisarParametrosExigidos(cli);
      const acusaLaFalta = despues.faltantes.some((f) => f.clave === 'zona_horaria');

      return {
        ok:
          antes.funcionesRevisadas >= 30 &&
          antes.exigidos.length >= 4 &&
          antes.faltantes.length === 0 &&
          acusaLaFalta,
        detalle:
          `Se leyeron ${antes.funcionesRevisadas} funcion(es) de los esquemas public e interno (se ` +
          `esperaban al menos 30) y de sus cuerpos se extrajeron ${antes.exigidos.length} ` +
          `parametro(s) consultados (se esperaban al menos 4): ` +
          `${antes.exigidos.map((e) => e.clave).join(', ')}. Faltan ` +
          `${antes.faltantes.length} (se esperaba 0)` +
          (antes.faltantes.length === 0
            ? ''
            : `:\n${describirParametrosFaltantes(antes.faltantes)}`) +
          `. Como control del propio detector, al borrar la fila de zona_horaria el detector ` +
          `${acusaLaFalta ? 'SI la acuso por nombre' : 'NO la acuso, de modo que no detecta nada'} ` +
          `(se esperaba que la acusara). El borrado se revierte al cerrar la prueba.`,
      };
    },
  );

  // P32-1. Una migracion ya aplicada es historia inmutable, y la base lo detecta.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-09. Es la prueba de control positivo que el propietario exigio
  // al decidir P32: "que al alterar el contenido de una migracion ya aplicada el programa se detenga
  // nombrandola, porque un detector que nunca detecta pasa en verde sin comprobar nada".
  //
  // Una prueba no puede editar un archivo del repositorio, y no debe: alterar el arbol de trabajo
  // desde el banco de pruebas seria peor que no probar. Lo que se altera es el OTRO extremo de la
  // misma comparacion, la huella registrada en la base, que es exactamente equivalente para el
  // detector: compara el resumen del archivo contra el resumen guardado, y le da igual cual de los
  // dos se movio. La alteracion vive dentro de la transaccion de la prueba, que SIEMPRE se revierte,
  // de modo que el registro real queda intacto.
  //
  // Se comprueban las tres ramas de la decision del propietario: que hoy no hay divergencia, que una
  // huella distinta se acusa POR NOMBRE (la rama que detiene la corrida), y que una huella ausente
  // se ofrece como linea de base en lugar de acusarse como divergencia (la rama de la primera
  // corrida, que no debe confundirse con un error).
  await prueba(
    cli,
    'P32-1. El registro detecta una migracion aplicada cuyo contenido cambio, y la nombra',
    async () => {
      await comoPostgres(cli);
      const antes = await revisarHuellasDeMigraciones(cli);
      if (antes.columnaAusente) {
        return {
          ok: false,
          detalle:
            `El registro ${REGISTRO_MIGRACIONES} todavia no tiene la columna huella, de modo que la ` +
            `inmutabilidad de lo aplicado no se esta vigilando. La agrega "npm run bd:migrar", que ` +
            `ademas adopta la huella actual de cada migracion aplicada como linea de base. Corralo y ` +
            `vuelva a probar.`,
        };
      }

      // Se elige la primera migracion aplicada que el verificador esta vigilando de verdad.
      const elegida = (
        await cli.query(
          `select nombre from ${REGISTRO_MIGRACIONES}
            where huella is not null and huella <> ''
            order by nombre limit 1`,
        )
      ).rows[0]?.nombre;
      if (!elegida) {
        return {
          ok: false,
          detalle:
            `No hay ninguna migracion aplicada con huella registrada, de modo que no hay nada que ` +
            `vigilar ni forma de probar el detector. Corra "npm run bd:migrar" para que adopte la ` +
            `linea de base.`,
        };
      }

      // Rama que DETIENE: huella distinta de la del archivo.
      await cli.query(
        `update ${REGISTRO_MIGRACIONES}
            set huella = 'huella_alterada_por_la_prueba_P32_1'
          where nombre = $1`,
        [elegida],
      );
      const conCambio = await revisarHuellasDeMigraciones(cli);
      const acusaPorNombre = conCambio.divergentes.some((d) => d.nombre === elegida);

      // Rama de la PRIMERA CORRIDA: huella ausente, que se adopta y no se acusa.
      await cli.query(
        `update ${REGISTRO_MIGRACIONES} set huella = null where nombre = $1`,
        [elegida],
      );
      const sinHuella = await revisarHuellasDeMigraciones(cli);
      const laOfreceComoLineaBase =
        sinHuella.sinHuella.some((s) => s.nombre === elegida) &&
        sinHuella.divergentes.length === 0;

      return {
        ok:
          antes.divergentes.length === 0 &&
          antes.sinHuella.length === 0 &&
          acusaPorNombre &&
          conCambio.divergentes.length === 1 &&
          laOfreceComoLineaBase,
        detalle:
          `Hoy el registro no tiene divergencias (${antes.divergentes.length}, se esperaba 0) ni ` +
          `migraciones sin huella (${antes.sinHuella.length}, se esperaba 0): la linea de base esta ` +
          `adoptada y vigente. Al alterar la huella de ${elegida}, el detector ` +
          `${acusaPorNombre ? 'LA ACUSO por nombre' : 'NO la acuso, de modo que no detecta nada'} y ` +
          `reporto ${conCambio.divergentes.length} divergencia(s) (se esperaba exactamente 1: solo ` +
          `la alterada, sin arrastrar las demas). Al dejar su huella en nulo, el detector ` +
          `${laOfreceComoLineaBase ? 'la ofrecio como linea de base y no como divergencia' : 'no la trato como linea de base'} ` +
          `(se esperaba lo primero: la primera corrida sella lo que hay, no acusa). El registro real ` +
          `queda intacto porque la prueba se revierte.`,
      };
    },
  );

  // P30-1. Un lote, una sola fecha de vencimiento. Tres partes: el mismo producto y lote con OTRA
  //        fecha se rechaza con MDLOT y el mensaje NOMBRA la fecha ya registrada -que es lo que
  //        permite al operario saber si se equivoco al escribir o si le entregaron un lote distinto-;
  //        dos lineas de una MISMA acta con el mismo lote y fechas distintas se rechazan igual, que es
  //        la forma mas comun del error de digitacion; y como control positivo, recibir mas cantidad
  //        del mismo lote con la MISMA fecha si procede, porque un segundo despacho del mismo lote del
  //        fabricante es un caso legitimo que la barrera no debe estorbar.
  await prueba(
    cli,
    'P30-1. El mismo lote con otra fecha de vencimiento se rechaza (MDLOT); con la misma fecha procede',
    async () => {
      await sembrarUsuarios(cli);
      const cab = (factura) =>
        JSON.stringify({ almacen_destino: '01', numero_factura: factura });
      const linea = (vence, cantidad) => ({
        producto_codigo: 'PR-000088',
        lote: 'P30UNICO',
        fecha_vencimiento: vence,
        cantidad_recibida: cantidad,
        cumple_administrativa: true,
        cumple_tecnica: true,
        registro_sanitario_id: RS['PR-000088'],
      });
      await comoUsuario(cli, U.lider);
      const primera = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [cab('F-P30-A'), JSON.stringify([linea('2028-03-31', 10)])],
      );
      await comoPostgres(cli);
      // Otra fecha para el mismo lote: rechazada.
      const eOtra = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            cab('F-P30-B'),
            JSON.stringify([linea('2029-03-31', 5)]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      // Dos lineas de la misma acta, el mismo lote, fechas distintas: rechazada igual.
      const eMismaActa = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            cab('F-P30-C'),
            JSON.stringify([linea('2028-03-31', 5), linea('2030-03-31', 5)]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      // Control positivo: el mismo lote con la MISMA fecha si entra.
      await comoUsuario(cli, U.lider);
      const segunda = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [cab('F-P30-D'), JSON.stringify([linea('2028-03-31', 7)])],
      );
      await comoPostgres(cli);
      const s = await saldo(cli, 'PR-000088', 'P30UNICO', '01');
      const vistas = await cli.query(
        `select count(*)::int as filas, max(fecha_vencimiento)::text as vence
           from vw_saldo where producto_codigo = 'PR-000088' and lote = 'P30UNICO'`,
      );
      const nombraLaFecha = String(eOtra?.message ?? '').includes('2028-03-31');
      return {
        ok:
          Boolean(primera.rows[0].c) &&
          eOtra?.code === 'MDLOT' &&
          nombraLaFecha &&
          eMismaActa?.code === 'MDLOT' &&
          Boolean(segunda.rows[0].c) &&
          s === 17 &&
          vistas.rows[0].filas === 1,
        detalle:
          `Recibido el lote P30UNICO venciendo el 2028-03-31 (acta ${primera.rows[0].c}), el intento ` +
          `de recibirlo venciendo el 2029-03-31 fue rechazado con ${eOtra?.code ?? 'ningun error'} ` +
          `(se esperaba MDLOT) y el mensaje nombra la fecha ya registrada: ${nombraLaFecha ? 'si' : 'NO'}. ` +
          `Dos lineas de una misma acta con fechas distintas: ${eMismaActa?.code ?? 'ningun error'} ` +
          `(se esperaba MDLOT). Con la MISMA fecha si procedio (acta ${segunda.rows[0].c}) y el saldo ` +
          `quedo en ${s} (10 + 7). vw_saldo muestra ${vistas.rows[0].filas} fila para el lote, con ` +
          `vencimiento ${vistas.rows[0].vence}: un lote, una sola fecha, y las dos vistas no se ` +
          `pueden separar.`,
      };
    },
  );

  // P30-2. La barrera no deja preso al operario de su propio error. Instruccion expresa del
  //        propietario: "ten en cuenta los movimientos anulados al comparar, porque un lote corregido
  //        por anulacion dejo su movimiento original a la vista y no debe bloquear la correccion". Se
  //        recibe el lote con la fecha equivocada, se anula el acta por la via legitima -que no borra
  //        nada, regla innegociable 5- y se vuelve a recibir con la fecha correcta: debe proceder. Se
  //        comprueba ademas lo que de otro modo seria un agujero en la regla innegociable 3: tras la
  //        correccion, el vencimiento congelado del lote es el CORREGIDO y no el equivocado, aunque el
  //        equivocado sea posterior y siga visible en el kardex.
  await prueba(
    cli,
    'P30-2. Tras anular, el lote se puede recibir con la fecha corregida y el vencimiento vigente es el corregido',
    async () => {
      await sembrarUsuarios(cli);
      const linea = (vence) => ({
        producto_codigo: 'PR-000088',
        lote: 'P30CORR',
        fecha_vencimiento: vence,
        cantidad_recibida: 12,
        cumple_administrativa: true,
        cumple_tecnica: true,
        registro_sanitario_id: RS['PR-000088'],
      });
      await comoUsuario(cli, U.lider);
      const mala = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-P30-CORR' }),
          // Fecha equivocada POSTERIOR a la correcta: es el caso que, sin excluir lo anulado del
          // vencimiento congelado, dejaria el lote amparado mas tiempo del que le corresponde.
          JSON.stringify([linea('2031-12-31')]),
        ],
      );
      const actaMala = mala.rows[0].c;
      await comoUsuario(cli, U.super); // documentos/anular es exclusivo del superadministrador
      await cli.query('select public.anular_documento($1,$2::jsonb)', [
        actaMala,
        JSON.stringify({
          justificacion:
            'Fecha de vencimiento mal digitada al recibir; se corrige el registro.',
        }),
      ]);
      // La correccion, por el camino normal: la misma mercancia con su fecha verdadera.
      await comoUsuario(cli, U.lider);
      const buena = await cli.query(
        'select public.registrar_recepcion($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-P30-CORR2' }),
          JSON.stringify([linea('2028-12-31')]),
        ],
      );
      const actaBuena = buena.rows[0].c;
      await comoPostgres(cli);
      const congelado = await cli.query(
        "select public.vencimiento_de_lote('PR-000088','P30CORR','01')::text as v",
      );
      const vistas = await cli.query(
        `select count(*)::int as filas, max(fecha_vencimiento)::text as vence, max(saldo)::numeric as saldo
           from vw_saldo where producto_codigo = 'PR-000088' and lote = 'P30CORR'`,
      );
      const movimientos = await cli.query(
        `select count(*)::int as n from movimiento_kardex
          where producto_codigo = 'PR-000088' and lote = 'P30CORR'`,
      );
      const f = vistas.rows[0] ?? {};
      return {
        ok:
          Boolean(actaBuena) &&
          congelado.rows[0].v === '2028-12-31' &&
          f.filas === 1 &&
          f.vence === '2028-12-31' &&
          Number(f.saldo) === 12 &&
          movimientos.rows[0].n === 3,
        detalle:
          `Recibido el lote P30CORR con la fecha equivocada 2031-12-31 (acta ${actaMala}) y anulada ` +
          `esa acta, la recepcion con la fecha correcta 2028-12-31 procedio (acta ${actaBuena}): la ` +
          `barrera no impide la correccion. El kardex conserva los ${movimientos.rows[0].n} ` +
          `movimientos (la entrada equivocada, su reversion y la entrada corregida: nada se borro), y ` +
          `pese a eso el vencimiento congelado del lote es ${congelado.rows[0].v} (se esperaba ` +
          `2028-12-31 y NO el 2031-12-31 anulado, que habria amparado el lote tres anos de mas). ` +
          `vw_saldo muestra ${f.filas} fila, con vencimiento ${f.vence} y saldo ${f.saldo}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // Pruebas del Paso 12 (modulo M07, salidas y acta de entrega). Verifican la solicitud de area,
  // las validaciones del area de destino, la entrega parcial/completa y la vista vw_acta_entrega.
  // -----------------------------------------------------------------------------------------
  console.log('\n=== Pruebas del Paso 12 (modulo M07, salidas y acta de entrega) ===\n');

  // M07-1. Salida completa: la solicitud queda en 'atendida' y el saldo pendiente es cero.
  await prueba(
    cli,
    'M07-1. Salida completa crea solicitud atendida con saldo pendiente cero',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M07A', '01', 50, '2027-06-01');

      await comoUsuario(cli, U.aux);
      const r = await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
        JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
        JSON.stringify([
          {
            producto_codigo: prod,
            lote: 'M07A',
            cantidad: 30,
            cantidad_solicitada: 30,
          },
        ]),
      ]);
      const consecutivo = r.rows[0].registrar_salida;
      await comoPostgres(cli);

      const doc = await cli.query(
        `select tipo, estado, area_id from documento where consecutivo = $1`,
        [consecutivo],
      );
      const sol = await cli.query(
        `select s.estado, s.acta_entrega_ref, s.persona_solicita
           from solicitud s where s.acta_entrega_ref = $1`,
        [consecutivo],
      );
      const sl = await cli.query(
        `select cantidad_solicitada, cantidad_entregada, saldo_pendiente
           from solicitud_linea where solicitud_id = $1`,
        [
          sol.rows[0]
            ? (
                await cli.query(`select id from solicitud where acta_entrega_ref = $1`, [
                  consecutivo,
                ])
              ).rows[0].id
            : null,
        ],
      );
      const s = await saldo(cli, prod, 'M07A', '01');
      const d = doc.rows[0];
      const so = sol.rows[0];
      const lin = sl.rows[0];
      return {
        ok:
          d.tipo === 'acta_entrega' &&
          d.estado === 'cerrada' &&
          d.area_id === AREA_PRUEBA &&
          so.estado === 'atendida' &&
          so.acta_entrega_ref === consecutivo &&
          Number(lin.cantidad_solicitada) === 30 &&
          Number(lin.cantidad_entregada) === 30 &&
          Number(lin.saldo_pendiente) === 0 &&
          s === 20,
        detalle:
          `Acta ${consecutivo}: tipo=${d.tipo}, estado=${d.estado}, area=${d.area_id}. ` +
          `Solicitud: estado=${so.estado}, ref=${so.acta_entrega_ref}. ` +
          `Linea: solicitada=${lin.cantidad_solicitada}, entregada=${lin.cantidad_entregada}, ` +
          `pendiente=${lin.saldo_pendiente}. Saldo restante en almacen: ${s}.`,
      };
    },
  );

  // M07-2. Entrega parcial: la solicitud queda en 'parcial' con el saldo pendiente correcto.
  await prueba(
    cli,
    'M07-2. Entrega parcial deja solicitud en parcial con saldo pendiente correcto',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M07B', '01', 100, '2027-06-01');

      await comoUsuario(cli, U.aux);
      const r = await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
        JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
        JSON.stringify([
          {
            producto_codigo: prod,
            lote: 'M07B',
            cantidad: 40,
            cantidad_solicitada: 70,
          },
        ]),
      ]);
      const consecutivo = r.rows[0].registrar_salida;
      await comoPostgres(cli);

      const sol = await cli.query(
        `select s.estado from solicitud s where s.acta_entrega_ref = $1`,
        [consecutivo],
      );
      const solId = (
        await cli.query(`select id from solicitud where acta_entrega_ref = $1`, [
          consecutivo,
        ])
      ).rows[0].id;
      const sl = await cli.query(
        `select cantidad_solicitada, cantidad_entregada, saldo_pendiente
           from solicitud_linea where solicitud_id = $1`,
        [solId],
      );
      const lin = sl.rows[0];
      return {
        ok:
          sol.rows[0].estado === 'parcial' &&
          Number(lin.cantidad_solicitada) === 70 &&
          Number(lin.cantidad_entregada) === 40 &&
          Number(lin.saldo_pendiente) === 30,
        detalle:
          `Solicitud estado=${sol.rows[0].estado}. Linea: solicitada=${lin.cantidad_solicitada}, ` +
          `entregada=${lin.cantidad_entregada}, pendiente=${lin.saldo_pendiente} (se esperaba 30).`,
      };
    },
  );

  // M07-3. Area inexistente: rechazada con MDVAL.
  await prueba(cli, 'M07-3. Salida a area inexistente es rechazada (MDVAL)', async () => {
    await sembrarUsuarios(cli);
    await sembrarStock(cli, 'PR-000088', 'M07C', '01', 10, '2027-06-01');
    const e = await esperarFallo(
      cli,
      () =>
        cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
          JSON.stringify({
            almacen_origen: '01',
            area_id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
          }),
          JSON.stringify([{ producto_codigo: 'PR-000088', lote: 'M07C', cantidad: 5 }]),
        ]),
      (c) => comoUsuario(c, U.aux),
    );
    return {
      ok: e?.code === 'MDVAL' && /no existe/.test(e?.message),
      detalle: `Codigo ${e?.code}: ${primeraLinea(e?.message ?? 'sin error')}`,
    };
  });

  // M07-4. Area inactiva: rechazada con MDVAL.
  await prueba(cli, 'M07-4. Salida a area inactiva es rechazada (MDVAL)', async () => {
    await sembrarUsuarios(cli);
    await sembrarStock(cli, 'PR-000088', 'M07D', '01', 10, '2027-06-01');
    const areaInactiva = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
    await cli.query(
      `insert into area_servicio (id, nombre, tipo_servicio, estado)
         values ($1, 'Area inactiva prueba', 'consulta_externa', 'inactivo')`,
      [areaInactiva],
    );
    const e = await esperarFallo(
      cli,
      () =>
        cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
          JSON.stringify({ almacen_origen: '01', area_id: areaInactiva }),
          JSON.stringify([{ producto_codigo: 'PR-000088', lote: 'M07D', cantidad: 5 }]),
        ]),
      (c) => comoUsuario(c, U.aux),
    );
    return {
      ok: e?.code === 'MDVAL' && /no esta activa/.test(e?.message),
      detalle: `Codigo ${e?.code}: ${primeraLinea(e?.message ?? 'sin error')}`,
    };
  });

  // M07-5. Area que opera como almacen: rechazada con MDVAL.
  await prueba(
    cli,
    'M07-5. Salida a area que opera como almacen es rechazada (MDVAL)',
    async () => {
      await sembrarUsuarios(cli);
      await sembrarStock(cli, 'PR-000088', 'M07E', '01', 10, '2027-06-01');
      const areaAlmacen = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
      await cli.query(
        `insert into area_servicio (id, nombre, tipo_servicio, estado, opera_como_almacen)
         values ($1, 'Farmacia subalmacen', 'farmacia', 'activo', true)`,
        [areaAlmacen],
      );
      const e = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '01', area_id: areaAlmacen }),
            JSON.stringify([{ producto_codigo: 'PR-000088', lote: 'M07E', cantidad: 5 }]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      return {
        ok: e?.code === 'MDVAL' && /opera como almacen/.test(e?.message),
        detalle: `Codigo ${e?.code}: ${primeraLinea(e?.message ?? 'sin error')}`,
      };
    },
  );

  // M07-6. Salida sin area_id: rechazada con MDVAL.
  await prueba(cli, 'M07-6. Salida sin area_id es rechazada (MDVAL)', async () => {
    await sembrarUsuarios(cli);
    await sembrarStock(cli, 'PR-000088', 'M07F', '01', 10, '2027-06-01');
    const e = await esperarFallo(
      cli,
      () =>
        cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
          JSON.stringify({ almacen_origen: '01' }),
          JSON.stringify([{ producto_codigo: 'PR-000088', lote: 'M07F', cantidad: 5 }]),
        ]),
      (c) => comoUsuario(c, U.aux),
    );
    return {
      ok: e?.code === 'MDVAL' && /area/.test(e?.message),
      detalle: `Codigo ${e?.code}: ${primeraLinea(e?.message ?? 'sin error')}`,
    };
  });

  // M07-7. persona_solicita y fecha_solicitud se graban en la solicitud.
  await prueba(
    cli,
    'M07-7. persona_solicita y fecha_solicitud se graban en la solicitud',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M07G', '01', 20, '2027-06-01');

      const fechaSol = '2026-11-01T08:00:00-05:00';
      await comoUsuario(cli, U.aux);
      const r = await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
        JSON.stringify({
          almacen_origen: '01',
          area_id: AREA_PRUEBA,
          persona_solicita: 'Dra. Maria Lopez',
          fecha_solicitud: fechaSol,
        }),
        JSON.stringify([{ producto_codigo: prod, lote: 'M07G', cantidad: 10 }]),
      ]);
      const consecutivo = r.rows[0].registrar_salida;
      await comoPostgres(cli);

      const sol = await cli.query(
        `select persona_solicita, fecha_solicitud
           from solicitud where acta_entrega_ref = $1`,
        [consecutivo],
      );
      const s = sol.rows[0];
      return {
        ok: s.persona_solicita === 'Dra. Maria Lopez' && s.fecha_solicitud != null,
        detalle:
          `persona_solicita=${s.persona_solicita}, ` +
          `fecha_solicitud=${s.fecha_solicitud} (no nula).`,
      };
    },
  );

  // M07-8. Entrega de multiples lotes del mismo producto: solicitud_linea agrega correctamente.
  await prueba(
    cli,
    'M07-8. Multi-lote del mismo producto agrega cantidad solicitada correctamente',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M07H1', '01', 30, '2027-06-01');
      await sembrarStock(cli, prod, 'M07H2', '01', 30, '2027-09-01');

      await comoUsuario(cli, U.aux);
      const r = await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
        JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
        JSON.stringify([
          {
            producto_codigo: prod,
            lote: 'M07H1',
            cantidad: 15,
            cantidad_solicitada: 20,
          },
          {
            producto_codigo: prod,
            lote: 'M07H2',
            cantidad: 10,
            cantidad_solicitada: 15,
            justificacion_lote: 'Lote M07H1 no alcanza para cubrir la solicitud',
          },
        ]),
      ]);
      const consecutivo = r.rows[0].registrar_salida;
      await comoPostgres(cli);

      const solId = (
        await cli.query(`select id from solicitud where acta_entrega_ref = $1`, [
          consecutivo,
        ])
      ).rows[0].id;
      const sl = await cli.query(
        `select producto_codigo, cantidad_solicitada, cantidad_entregada, saldo_pendiente
           from solicitud_linea where solicitud_id = $1`,
        [solId],
      );
      const lin = sl.rows[0];
      return {
        ok:
          sl.rowCount === 1 &&
          Number(lin.cantidad_solicitada) === 35 &&
          Number(lin.cantidad_entregada) === 25 &&
          Number(lin.saldo_pendiente) === 10,
        detalle:
          `solicitud_linea: filas=${sl.rowCount} (1 esperada, agregada por producto). ` +
          `solicitada=${lin.cantidad_solicitada} (35), entregada=${lin.cantidad_entregada} (25), ` +
          `pendiente=${lin.saldo_pendiente} (10).`,
      };
    },
  );

  // M07-9. La vista vw_acta_entrega devuelve datos correctos para un acta.
  await prueba(
    cli,
    'M07-9. vw_acta_entrega muestra datos correctos del acta de entrega',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M07I', '01', 50, '2027-06-01');

      await comoUsuario(cli, U.aux);
      const r = await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
        JSON.stringify({
          almacen_origen: '01',
          area_id: AREA_PRUEBA,
          persona_solicita: 'Ing. Carlos Ruiz',
        }),
        JSON.stringify([
          {
            producto_codigo: prod,
            lote: 'M07I',
            cantidad: 20,
            cantidad_solicitada: 25,
          },
        ]),
      ]);
      const consecutivo = r.rows[0].registrar_salida;

      const v = await cli.query(
        `select consecutivo, almacen_origen, area_nombre, persona_solicita,
                estado_solicitud, estado, numero_lineas, total_solicitado, total_entregado
           from vw_acta_entrega where consecutivo = $1`,
        [consecutivo],
      );
      await comoPostgres(cli);

      const f = v.rows[0];
      return {
        ok:
          f != null &&
          f.consecutivo === consecutivo &&
          f.almacen_origen === '01' &&
          f.area_nombre === 'Urgencias de prueba' &&
          f.persona_solicita === 'Ing. Carlos Ruiz' &&
          f.estado_solicitud === 'parcial' &&
          f.estado === 'cerrada' &&
          Number(f.numero_lineas) === 1 &&
          Number(f.total_solicitado) === 25 &&
          Number(f.total_entregado) === 20,
        detalle:
          `vw_acta_entrega: consecutivo=${f?.consecutivo}, almacen=${f?.almacen_origen}, ` +
          `area=${f?.area_nombre}, persona=${f?.persona_solicita}, ` +
          `estado_solicitud=${f?.estado_solicitud}, estado=${f?.estado}, ` +
          `lineas=${f?.numero_lineas}, solicitado=${f?.total_solicitado}, ` +
          `entregado=${f?.total_entregado}.`,
      };
    },
  );

  // M07-10. Salida sin lote: rechazada con MDVAL.
  await prueba(
    cli,
    'M07-10. Salida con linea sin lote es rechazada (MDVAL)',
    async () => {
      await sembrarUsuarios(cli);
      await sembrarStock(cli, 'PR-000088', 'M07J', '01', 10, '2027-06-01');
      const e = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
            JSON.stringify([{ producto_codigo: 'PR-000088', cantidad: 5 }]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      return {
        ok: e?.code === 'MDVAL' && /lote/.test(e?.message),
        detalle: `Codigo ${e?.code}: ${primeraLinea(e?.message ?? 'sin error')}`,
      };
    },
  );

  // M07-11. Regla aplicada: la base deriva fefo, siguiente_por_saldo y excepcion por linea.
  await prueba(
    cli,
    'M07-11. regla_aplicada se deriva correctamente para cada linea de la salida',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M07K1', '01', 10, '2027-03-01');
      await sembrarStock(cli, prod, 'M07K2', '01', 30, '2027-09-01');
      await sembrarStock(cli, prod, 'M07K3', '01', 20, '2027-12-01');

      await comoUsuario(cli, U.aux);
      const r = await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
        JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
        JSON.stringify([
          {
            producto_codigo: prod,
            lote: 'M07K1',
            cantidad: 10,
            cantidad_solicitada: 40,
          },
          {
            producto_codigo: prod,
            lote: 'M07K2',
            cantidad: 20,
            cantidad_solicitada: 20,
          },
          {
            producto_codigo: prod,
            lote: 'M07K3',
            cantidad: 5,
            cantidad_solicitada: 5,
            justificacion_lote: 'Solicitud del area requiere este lote especifico',
          },
        ]),
      ]);
      const consecutivo = r.rows[0].registrar_salida;
      await comoPostgres(cli);

      const dl = await cli.query(
        `select numero_linea, regla_aplicada from documento_linea
           where documento_consecutivo = $1 order by numero_linea`,
        [consecutivo],
      );
      const reglas = dl.rows.map((f) => f.regla_aplicada);
      return {
        ok:
          dl.rowCount === 3 &&
          reglas[0] === 'fefo' &&
          reglas[1] === 'siguiente_por_saldo' &&
          reglas[2] === 'excepcion',
        detalle:
          `Lineas: ${dl.rowCount} (3 esperadas). ` +
          `Reglas: ${reglas.join(', ')} (fefo, siguiente_por_saldo, excepcion).`,
      };
    },
  );

  // M07-12. Entregar mas de lo solicitado es rechazado por la base.
  await prueba(
    cli,
    'M07-12. Cantidad entregada superior a la solicitada es rechazada',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M07L1', '01', 200, '2028-06-30');
      const e = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
            JSON.stringify([
              {
                producto_codigo: prod,
                lote: 'M07L1',
                cantidad: 50,
                cantidad_solicitada: 30,
              },
            ]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      return {
        ok: e?.code === 'MDEXC' && /supera/.test(e?.message),
        detalle: e
          ? `Codigo ${e.code}: ${primeraLinea(e.message)}`
          : 'No se rechazo la cantidad excedente.',
      };
    },
  );

  // M07-13. Cantidad entregada igual a la solicitada procede sin error.
  await prueba(
    cli,
    'M07-13. Cantidad entregada igual a la solicitada es aceptada',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M07L2', '01', 200, '2028-06-30');
      await comoUsuario(cli, U.aux);
      const r = await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
        JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
        JSON.stringify([
          {
            producto_codigo: prod,
            lote: 'M07L2',
            cantidad: 30,
            cantidad_solicitada: 30,
          },
        ]),
      ]);
      const consecutivo = r.rows[0].registrar_salida;
      await comoPostgres(cli);
      return {
        ok: typeof consecutivo === 'string' && consecutivo.length > 0,
        detalle: `Consecutivo: ${consecutivo}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // Pruebas del Paso 13: traslados y cuarentena (modulo M08).
  // -----------------------------------------------------------------------------------------
  // CADA UNA DE ESTAS PRUEBAS INVOCA LA BASE DIRECTAMENTE, sin pasar por la interfaz, asumiendo la
  // identidad de un usuario de la aplicacion con comoUsuario. Es la demostracion que exige el
  // numeral critico 4 del contrato: la pantalla puede recortar lo que quiera, pero quien impone las
  // reglas es la base, y si no se puede violar una regla hablando directo con ella, no se puede
  // violar de ninguna manera.
  //
  // Toda prueba sensible al estado del inventario -FEFO, saldo, vencimiento, cuarentena- crea su
  // propio producto con crearProductoAislado, de modo que los unicos lotes de ese producto son los
  // que la prueba sembro. Sin eso el conteo cambiaria segun si bd:demo esta cargado o no, que es el
  // defecto que costo 10 de 106 pruebas en rojo el 2026-11-15 (CLAUDE.md, restriccion 6).
  console.log('\n=== Pruebas del Paso 13: traslados y cuarentena (M08) ===\n');

  // M08-1. Trasladar HACIA cuarentena es legitimo: es la segunda via de ingreso que describe la
  //        ficha M08 (alerta sanitaria, recall del proveedor, registro sanitario no vigente). La
  //        version anterior de registrar_traslado lo PROHIBIA, con lo cual un lote sobre el que
  //        llegaba una alerta no tenia forma de retirarse del inventario disponible. La prueba
  //        comprueba ademas que el motivo acotado quede escrito en CADA linea.
  await prueba(
    cli,
    'M08-1. Traslado hacia cuarentena se acepta y registra el motivo acotado en la linea',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-A1', '01', 40, '2028-05-01');
      await comoUsuario(cli, U.aux);
      const r = await cli.query(
        'select public.registrar_traslado($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            almacen_origen: '01',
            almacen_destino: '03',
            motivo_retencion: 'alerta_sanitaria',
            justificacion: 'Alerta sanitaria del Invima sobre el lote.',
            // Marca temporal absurda enviada por el cliente: la funcion la ignora por completo
            // (regla innegociable 4). Se comprueba mas abajo que el kardex no la recibio.
            fecha_hora: '1999-01-01T00:00:00Z',
          }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M08-A1', cantidad: 40 }]),
        ],
      );
      const doc = r.rows[0].c;
      await comoPostgres(cli);
      const s01 = await saldo(cli, prod, 'M08-A1', '01');
      const s03 = await saldo(cli, prod, 'M08-A1', '03');
      const lin = await cli.query(
        `select motivo_retencion, almacen_destino from documento_linea
          where documento_consecutivo = $1 order by numero_linea`,
        [doc],
      );
      const motivo = lin.rows[0]?.motivo_retencion ?? null;

      // REGLA INNEGOCIABLE 4, comprobada para esta funcion y no supuesta: el usuario responsable es
      // el de la SESION -no un dato que el cliente pueda enviar- y la marca temporal la fija el
      // reloj de la base. El auxiliar es quien invoco la funcion, de modo que la cabecera, las dos
      // columnas de autoria y los dos movimientos deben llevar su identificador, y ninguna
      // fecha_hora puede caer en 1999.
      const autoria = await cli.query(
        `select d.usuario_id, d.creado_por,
                count(*) filter (where m.usuario_id = $2)::int as movs_del_usuario,
                count(*)::int as movs,
                count(*) filter (where m.fecha_hora < '2000-01-01')::int as movs_en_1999
           from documento d
           join movimiento_kardex m on m.documento_consecutivo = d.consecutivo
          where d.consecutivo = $1
          group by d.usuario_id, d.creado_por`,
        [doc, U.aux],
      );
      const a = autoria.rows[0];
      return {
        ok:
          !!doc &&
          s01 === 0 &&
          s03 === 40 &&
          motivo === 'alerta_sanitaria' &&
          lin.rows[0]?.almacen_destino === '03' &&
          a.usuario_id === U.aux &&
          a.creado_por === U.aux &&
          a.movs === 2 &&
          a.movs_del_usuario === 2 &&
          a.movs_en_1999 === 0,
        detalle:
          `Traslado ${doc}: saldo en 01 = ${s01} (0), en cuarentena 03 = ${s03} (40); ` +
          `motivo de la linea = ${motivo} (alerta_sanitaria). Regla 4: la cabecera y los ` +
          `${a.movs_del_usuario} de ${a.movs} movimientos quedan a nombre del usuario de la sesion, ` +
          `y la fecha_hora de 1999 que envio el cliente no llego a ninguno (${a.movs_en_1999} ` +
          `movimientos anteriores al ano 2000).`,
      };
    },
  );

  // M08-2. El motivo acotado es OBLIGATORIO cuando el destino es cuarentena y esta PROHIBIDO cuando
  //        no lo es. Las dos mitades importan: la primera evita existencia retenida sin causa
  //        declarada, y la segunda evita un dato que no significaria nada en un traslado corriente.
  await prueba(
    cli,
    'M08-2. Motivo de retencion: obligatorio hacia cuarentena, rechazado hacia otro destino (MDVAL)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-A2', '01', 30, '2028-05-01');
      const eSinMotivo = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_traslado($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '01', almacen_destino: '03' }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M08-A2', cantidad: 10 }]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      const eMotivoDeMas = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_traslado($1::jsonb,$2::jsonb)', [
            JSON.stringify({
              almacen_origen: '01',
              almacen_destino: '02',
              motivo_retencion: 'alerta_sanitaria',
            }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M08-A2', cantidad: 10 }]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      return {
        ok: eSinMotivo?.code === 'MDVAL' && eMotivoDeMas?.code === 'MDVAL',
        detalle:
          `Sin motivo hacia cuarentena: ${eSinMotivo?.code ?? 'sin error'} ` +
          `(${primeraLinea(eSinMotivo?.message ?? '')}). Con motivo hacia un almacen que no es ` +
          `cuarentena: ${eMotivoDeMas?.code ?? 'sin error'}.`,
      };
    },
  );

  // M08-3. La obligatoriedad del motivo NO depende de la funcion de grabado: la impone un
  //        disparador de la tabla. Se demuestra escribiendo la linea como POSTGRES, es decir por
  //        fuera de registrar_traslado y sin ninguna restriccion de privilegio. Si la regla viviera
  //        solo en la funcion, esta insercion pasaria y una funcion nueva mal escrita podria dejar
  //        existencia retenida sin causa declarada. Trae su control positivo: la misma insercion CON
  //        motivo si procede.
  await prueba(
    cli,
    'M08-3. El disparador de la base exige el motivo aunque la escritura no pase por la funcion',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await cli.query(
        `insert into documento (consecutivo, tipo, almacen_origen, almacen_destino, estado, usuario_id)
         values ('PRUEBA-M08-TRG','traslado','01','03','cerrada',$1)`,
        [U.lider],
      );
      const eSinMotivo = await esperarFallo(cli, () =>
        cli.query(
          `insert into documento_linea
             (documento_consecutivo, numero_linea, producto_codigo, lote, cantidad_recibida, almacen_destino)
           values ('PRUEBA-M08-TRG', 1, $1, 'M08-TRG', 5, '03')`,
          [prod],
        ),
      );
      // La otra mitad del disparador, tambien contra la base directamente: un motivo escrito en una
      // linea cuyo destino NO es cuarentena se rechaza. Sin esta comprobacion, la mitad (a) de la
      // regla solo quedaria demostrada a traves de registrar_traslado, es decir por la cortesia de la
      // funcion y no por la barrera.
      const eDestinoSano = await esperarFallo(cli, () =>
        cli.query(
          `insert into documento_linea
             (documento_consecutivo, numero_linea, producto_codigo, lote, cantidad_recibida,
              almacen_destino, motivo_retencion)
           values ('PRUEBA-M08-TRG', 3, $1, 'M08-TRG', 5, '01', 'alerta_sanitaria')`,
          [prod],
        ),
      );
      // Y un motivo en un tipo de documento que no puede declararlo tampoco se admite.
      await cli.query(
        `insert into documento (consecutivo, tipo, almacen_origen, area_id, estado, usuario_id)
         values ('PRUEBA-M08-TRG-AE','acta_entrega','03',$1,'cerrada',$2)`,
        [AREA_PRUEBA, U.lider],
      );
      const eTipoNoAdmitido = await esperarFallo(cli, () =>
        cli.query(
          `insert into documento_linea
             (documento_consecutivo, numero_linea, producto_codigo, lote, cantidad_recibida,
              almacen_destino, motivo_retencion)
           values ('PRUEBA-M08-TRG-AE', 1, $1, 'M08-TRG', 5, '03', 'alerta_sanitaria')`,
          [prod],
        ),
      );

      // Control positivo: con motivo y en una linea que si entra a cuarentena, la insercion procede.
      const conMotivo = await cli.query(
        `insert into documento_linea
           (documento_consecutivo, numero_linea, producto_codigo, lote, cantidad_recibida,
            almacen_destino, motivo_retencion)
         values ('PRUEBA-M08-TRG', 2, $1, 'M08-TRG', 5, '03', 'recall_proveedor')
         returning motivo_retencion`,
        [prod],
      );
      return {
        ok:
          eSinMotivo?.code === 'MDVAL' &&
          eDestinoSano?.code === 'MDVAL' &&
          eTipoNoAdmitido?.code === 'MDVAL' &&
          conMotivo.rows[0]?.motivo_retencion === 'recall_proveedor',
        detalle:
          `Escribiendo como postgres, por fuera de toda funcion de grabado: linea a cuarentena SIN ` +
          `motivo ${eSinMotivo?.code ?? 'sin error'}; motivo en una linea cuyo destino no es ` +
          `cuarentena ${eDestinoSano?.code ?? 'sin error'}; motivo en un acta de entrega ` +
          `${eTipoNoAdmitido?.code ?? 'sin error'} (MDVAL los tres). Control positivo con motivo y ` +
          `destino en cuarentena: ${conMotivo.rows[0]?.motivo_retencion}.`,
      };
    },
  );

  // M08-4. El traslado genera EXACTAMENTE dos movimientos por linea y el saldo institucional total
  //        no cambia (criterio de aceptacion 5 de la ficha M08).
  //
  //        CUIDADO AL SUMAR EL TOTAL: vw_saldo lleva "having sum <> 0", de modo que un balde que
  //        queda en cero DESAPARECE como fila. Si el total se sumara contando solo las filas
  //        presentes, un traslado que vacia el origen haria "desaparecer" existencia y la prueba
  //        seria fragil. Aqui el total se calcula con coalesce sobre la suma de las filas de ESE
  //        producto, que trata la ausencia como cero, igual que hace la prueba M06-3.
  await prueba(
    cli,
    'M08-4. El traslado escribe dos movimientos por linea y el saldo institucional no cambia',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-B1', '01', 60, '2028-05-01');
      await sembrarStock(cli, prod, 'M08-B2', '01', 25, '2029-05-01');

      const totalDe = async () => {
        const r = await cli.query(
          `select coalesce(sum(saldo), 0) as t from vw_saldo where producto_codigo = $1`,
          [prod],
        );
        return Number(r.rows[0].t);
      };
      const antes = await totalDe();

      await comoUsuario(cli, U.aux);
      const r = await cli.query(
        'select public.registrar_traslado($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ almacen_origen: '01', almacen_destino: '02' }),
          JSON.stringify([
            { producto_codigo: prod, lote: 'M08-B1', cantidad: 60 },
            { producto_codigo: prod, lote: 'M08-B2', cantidad: 10 },
          ]),
        ],
      );
      const doc = r.rows[0].c;
      await comoPostgres(cli);
      const despues = await totalDe();

      const movs = await cli.query(
        `select count(*)::int as n,
                count(*) filter (where signo = 'salida')::int as salidas,
                count(*) filter (where signo = 'entrada')::int as entradas
           from movimiento_kardex where documento_consecutivo = $1`,
        [doc],
      );
      const m = movs.rows[0];
      // El lote B1 quedo en cero en el origen: su fila desaparece de vw_saldo. La prueba lo
      // comprueba de forma explicita, porque es la trampa que la haria fragil.
      const filaCero = await cli.query(
        `select count(*)::int as n from vw_saldo
          where producto_codigo = $1 and lote = 'M08-B1' and almacen_codigo = '01'`,
        [prod],
      );
      return {
        ok:
          m.n === 4 &&
          m.salidas === 2 &&
          m.entradas === 2 &&
          antes === 85 &&
          despues === 85 &&
          filaCero.rows[0].n === 0,
        detalle:
          `Traslado ${doc} de 2 lineas: ${m.n} movimientos (4 = 2 por linea), ${m.salidas} salidas ` +
          `y ${m.entradas} entradas. Saldo institucional del producto antes = ${antes}, despues = ` +
          `${despues} (invariante). El balde que quedo en cero ya no figura en vw_saldo ` +
          `(${filaCero.rows[0].n} filas), y el total lo trata como cero.`,
      };
    },
  );

  // M08-5. Origen y destino iguales: rechazado. Un "traslado" a si mismo escribiria una salida y
  //        una entrada en el mismo balde, es decir dos movimientos que no mueven nada y que el
  //        kardex mostraria como actividad inexistente.
  await prueba(
    cli,
    'M08-5. Traslado con el mismo almacen de origen y destino es rechazado (MDVAL)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-C1', '01', 20, '2028-05-01');
      const e = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_traslado($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '01', almacen_destino: '01' }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M08-C1', cantidad: 5 }]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      return {
        ok: e?.code === 'MDVAL' && /mismo almac/i.test(e?.message ?? ''),
        detalle: `Codigo ${e?.code ?? 'sin error'}: ${primeraLinea(e?.message ?? '')}`,
      };
    },
  );

  // M08-6. Traslado por encima del saldo: rechazado con MDR08 y SIN dejar saldo negativo ni
  //        movimiento alguno. La segunda mitad es la que importa: una regla que rechaza pero deja
  //        media escritura es peor que no tenerla.
  await prueba(
    cli,
    'M08-6. Traslado por encima del saldo es rechazado (MDR08) y no deja saldo negativo',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-C2', '01', 20, '2028-05-01');
      const e = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_traslado($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '01', almacen_destino: '02' }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M08-C2', cantidad: 21 }]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      const s01 = await saldo(cli, prod, 'M08-C2', '01');
      const s02 = await saldo(cli, prod, 'M08-C2', '02');
      return {
        ok: e?.code === 'MDR08' && s01 === 20 && s02 === 0,
        detalle:
          `Codigo ${e?.code ?? 'sin error'}. Saldo en 01 = ${s01} (20, intacto) y en 02 = ${s02} ` +
          `(0): no quedo movimiento ni saldo negativo.`,
      };
    },
  );

  // M08-7. Lote VENCIDO: hacia un almacen que lo dejaria disponible se rechaza con el codigo de la
  //        regla innegociable 3 (MDR03); hacia cuarentena SI procede, porque retirarlo del
  //        inventario disponible es exactamente lo que esa regla persigue. Las dos mitades en la
  //        misma prueba, porque la una sin la otra se podria "arreglar" rompiendo la otra.
  await prueba(
    cli,
    'M08-7. Lote vencido: no se traslada a un almacen general, si se traslada a cuarentena',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      // Vencimiento en el pasado: queda vencido contra hoy_institucional().
      await sembrarStock(cli, prod, 'M08-D1', '01', 30, '2020-01-01');
      const eAGeneral = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_traslado($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '01', almacen_destino: '02' }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M08-D1', cantidad: 10 }]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      await comoUsuario(cli, U.aux);
      const r = await cli.query(
        'select public.registrar_traslado($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            almacen_origen: '01',
            almacen_destino: '03',
            motivo_retencion: 'otro',
            justificacion: 'Retiro a cuarentena de lote vencido en espera de baja.',
          }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M08-D1', cantidad: 30 }]),
        ],
      );
      const doc = r.rows[0].c;
      await comoPostgres(cli);
      const s03 = await saldo(cli, prod, 'M08-D1', '03');
      return {
        ok: eAGeneral?.code === 'MDR03' && !!doc && s03 === 30,
        detalle:
          `Hacia el subalmacen 02: ${eAGeneral?.code ?? 'sin error'} (se esperaba MDR03). Hacia ` +
          `cuarentena 03: documento ${doc}, saldo retenido ${s03} (30).`,
      };
    },
  );

  // M08-8. Liberar de cuarentena SIN la aprobacion del responsable tecnico es imposible por los dos
  //        frentes por los que se podria intentar (criterio de aceptacion 3 de la ficha M08):
  //          frente 1: el traslado directo de cuarentena al almacen general -> MDCUA.
  //          frente 2: decidir la solicitud sin el permiso de aprobacion -> MDPER.
  //        Trae su control positivo en M08-9: con el permiso, la decision si procede.
  await prueba(
    cli,
    'M08-8. Liberar sin aprobacion es imposible por los dos frentes (MDCUA y MDPER)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-E1', '03', 50, '2028-05-01');

      // Frente 1. El auxiliar intenta sacar de cuarentena con un traslado ordinario.
      const eTraslado = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_traslado($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '03', almacen_destino: '01' }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M08-E1', cantidad: 10 }]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );

      // Frente 2. El auxiliar crea la solicitud (puede: tiene solicitudes/crear) e intenta
      // decidirla el mismo. El rol del auxiliar se fija antes del punto de guardado para que la
      // solicitud recien creada sobreviva al retorno de esperarFallo.
      await comoUsuario(cli, U.aux);
      const sol = await cli.query(
        'select public.solicitar_liberacion_cuarentena($1::jsonb) as c',
        [
          JSON.stringify({
            producto_codigo: prod,
            lote: 'M08-E1',
            almacen_codigo: '03',
            cantidad: 50,
            motivo: MOTIVO_LARGO,
          }),
        ],
      );
      const consecutivoSol = sol.rows[0].c;
      const eDecision = await esperarFallo(cli, () =>
        cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
          consecutivoSol,
          JSON.stringify({ aprobar: true, almacen_destino: '01' }),
        ]),
      );
      await comoPostgres(cli);
      const s03 = await saldo(cli, prod, 'M08-E1', '03');
      const s01 = await saldo(cli, prod, 'M08-E1', '01');
      return {
        ok:
          eTraslado?.code === 'MDCUA' &&
          eDecision?.code === 'MDPER' &&
          !!consecutivoSol &&
          s03 === 50 &&
          s01 === 0,
        detalle:
          `Frente 1, traslado directo desde cuarentena: ${eTraslado?.code ?? 'sin error'} ` +
          `(MDCUA). Frente 2, solicitud ${consecutivoSol} decidida por el auxiliar: ` +
          `${eDecision?.code ?? 'sin error'} (MDPER). El inventario no se movio: cuarentena ` +
          `${s03} (50), general ${s01} (0).`,
      };
    },
  );

  // M08-9. La liberacion APROBADA mueve el producto al almacen general, lo deja despachable y lo
  //        hace aparecer en la propuesta de lote por vencimiento mas proximo (criterio de
  //        aceptacion 4 de la ficha M08). Es el control positivo de M08-8: con el permiso de
  //        aprobacion, el mismo tramite si procede.
  //
  //        Que el lote quede DESPACHABLE no se afirma, se demuestra: se despacha. Y que aparezca en
  //        la propuesta FEFO se comprueba contra lote_propuesto_fefo, que es la funcion que la
  //        salida consulta, no una reimplementacion del criterio.
  await prueba(
    cli,
    'M08-9. La liberacion aprobada deja el lote en el general, despachable y propuesto por FEFO',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-F1', '03', 80, '2027-03-01');

      // El auxiliar solicita; el lote queda bloqueado mientras la solicitud esta pendiente.
      await comoUsuario(cli, U.aux);
      const sol = await cli.query(
        'select public.solicitar_liberacion_cuarentena($1::jsonb) as c',
        [
          JSON.stringify({
            producto_codigo: prod,
            lote: 'M08-F1',
            almacen_codigo: '03',
            cantidad: 80,
            motivo: MOTIVO_LARGO,
          }),
        ],
      );
      const consecutivoSol = sol.rows[0].c;

      // El responsable tecnico aprueba e indica el almacen general de destino.
      await comoPostgres(cli);
      await comoUsuario(cli, U.tecnico);
      const dec = await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
        consecutivoSol,
        JSON.stringify({
          aprobar: true,
          almacen_destino: '01',
          observacion_decision: 'Cumple la verificacion tecnica.',
        }),
      ]);
      const docLiberacion = dec.rows[0].c;

      // Despachable: se despacha de verdad, como auxiliar, desde el almacen general.
      await comoPostgres(cli);
      await comoUsuario(cli, U.aux);
      const salida = await cli.query(
        'select public.registrar_salida($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M08-F1', cantidad: 5 }]),
        ],
      );
      const acta = salida.rows[0].c;

      await comoPostgres(cli);
      const s03 = await saldo(cli, prod, 'M08-F1', '03');
      const s01 = await saldo(cli, prod, 'M08-F1', '01');
      const propuesto = (
        await cli.query('select public.lote_propuesto_fefo($1,$2) as l', [prod, '01'])
      ).rows[0].l;
      const estadoSol = (
        await cli.query(
          'select estado, documento_generado, decisor_id from solicitud_aprobacion where consecutivo = $1',
          [consecutivoSol],
        )
      ).rows[0];
      const movs = (
        await cli.query(
          'select count(*)::int as n from movimiento_kardex where documento_consecutivo = $1',
          [docLiberacion],
        )
      ).rows[0].n;
      return {
        ok:
          !!docLiberacion &&
          !!acta &&
          s03 === 0 &&
          s01 === 75 &&
          propuesto === 'M08-F1' &&
          estadoSol.estado === 'aprobada' &&
          estadoSol.documento_generado === docLiberacion &&
          estadoSol.decisor_id === U.tecnico &&
          movs === 2,
        detalle:
          `Solicitud ${consecutivoSol} aprobada por el responsable tecnico -> documento ` +
          `${docLiberacion} con ${movs} movimientos (2). Cuarentena ${s03} (0), general ${s01} ` +
          `(75 tras despachar 5 con el acta ${acta}). lote_propuesto_fefo en 01 devuelve ` +
          `${propuesto}: el lote liberado entra en la propuesta por vencimiento mas proximo.`,
      };
    },
  );

  // M08-10. La solicitud RECHAZADA no toca el inventario, archiva el motivo del rechazo, libera el
  //         bloqueo del lote y no se borra (regla innegociable 5). Lo ultimo se comprueba leyendo la
  //         fila: sigue ahi, en estado rechazada.
  await prueba(
    cli,
    'M08-10. La solicitud rechazada archiva el motivo, libera el bloqueo y no toca el inventario',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-F2', '03', 40, '2028-05-01');
      await comoUsuario(cli, U.aux);
      const sol = await cli.query(
        'select public.solicitar_liberacion_cuarentena($1::jsonb) as c',
        [
          JSON.stringify({
            producto_codigo: prod,
            lote: 'M08-F2',
            almacen_codigo: '03',
            cantidad: 40,
            motivo: MOTIVO_LARGO,
          }),
        ],
      );
      const consecutivoSol = sol.rows[0].c;
      await comoPostgres(cli);
      const bloqueadoAntes = (
        await cli.query('select public.lote_bloqueado_por_solicitud($1,$2,$3) as b', [
          prod,
          'M08-F2',
          '03',
        ])
      ).rows[0].b;

      await comoUsuario(cli, U.tecnico);
      const dec = await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
        consecutivoSol,
        JSON.stringify({
          aprobar: false,
          motivo_rechazo: 'La evaluacion tecnica no respalda la liberacion del lote.',
        }),
      ]);
      // Una solicitud ya decidida no se vuelve a decidir (MDR13).
      const eOtraVez = await esperarFallo(cli, () =>
        cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
          consecutivoSol,
          JSON.stringify({ aprobar: true, almacen_destino: '01' }),
        ]),
      );
      await comoPostgres(cli);
      const bloqueadoDespues = (
        await cli.query('select public.lote_bloqueado_por_solicitud($1,$2,$3) as b', [
          prod,
          'M08-F2',
          '03',
        ])
      ).rows[0].b;
      const fila = (
        await cli.query(
          'select estado, motivo_rechazo, documento_generado from solicitud_aprobacion where consecutivo = $1',
          [consecutivoSol],
        )
      ).rows[0];
      const s03 = await saldo(cli, prod, 'M08-F2', '03');
      const s01 = await saldo(cli, prod, 'M08-F2', '01');
      return {
        ok:
          bloqueadoAntes === true &&
          bloqueadoDespues === false &&
          dec.rows[0].c === consecutivoSol &&
          fila.estado === 'rechazada' &&
          !!fila.motivo_rechazo &&
          fila.documento_generado === null &&
          eOtraVez?.code === 'MDR13' &&
          s03 === 40 &&
          s01 === 0,
        detalle:
          `Bloqueo del lote: ${bloqueadoAntes} con la solicitud pendiente, ${bloqueadoDespues} ` +
          `tras el rechazo. La solicitud SIGUE existiendo en estado ${fila.estado} con su motivo ` +
          `de rechazo y sin documento generado. Volver a decidirla: ${eOtraVez?.code} (MDR13). ` +
          `Inventario intacto: cuarentena ${s03} (40), general ${s01} (0).`,
      };
    },
  );

  // M08-11. Un lote con solicitud pendiente queda bloqueado para TRASLADO y sigue bloqueado para
  //         SALIDA (regla R13, decision D8). La comprobacion de la base es generica por tipo de
  //         solicitud: aqui se usa una solicitud de BAJA para bloquear un lote del almacen general,
  //         de modo que la prueba demuestra que el bloqueo no depende del tipo.
  await prueba(
    cli,
    'M08-11. Lote con solicitud pendiente: bloqueado para traslado y para salida (MDBLQ)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-G1', '01', 30, '2028-05-01');
      await comoUsuario(cli, U.aux);
      const sol = await cli.query(
        'select public.solicitar_baja_o_ajuste($1::jsonb) as c',
        [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M08-G1',
            almacen_codigo: '01',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ],
      );
      const consecutivoSol = sol.rows[0].c;
      // El rol del auxiliar ya esta puesto y se preserva: la solicitud recien creada sobrevive al
      // retorno de esperarFallo.
      const eTraslado = await esperarFallo(cli, () =>
        cli.query('select public.registrar_traslado($1::jsonb,$2::jsonb)', [
          JSON.stringify({ almacen_origen: '01', almacen_destino: '02' }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M08-G1', cantidad: 5 }]),
        ]),
      );
      const eSalida = await esperarFallo(cli, () =>
        cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
          JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M08-G1', cantidad: 5 }]),
        ]),
      );
      await comoPostgres(cli);
      const s01 = await saldo(cli, prod, 'M08-G1', '01');
      return {
        ok: eTraslado?.code === 'MDBLQ' && eSalida?.code === 'MDBLQ' && s01 === 30,
        detalle:
          `Con la solicitud ${consecutivoSol} pendiente: traslado ${eTraslado?.code ?? 'sin error'} ` +
          `y salida ${eSalida?.code ?? 'sin error'} (MDBLQ en ambos). Saldo intacto: ${s01} (30).`,
      };
    },
  );

  // M08-12. Devolucion al proveedor. Cuatro afirmaciones en una sola prueba porque son las cuatro
  //         caras de la misma regla:
  //           - desde un almacen que NO es de cuarentena se rechaza (MDR12): para retirar del
  //             inventario general esta el tramite de baja, con su aprobacion dual;
  //           - desde cuarentena procede y DESCUENTA la existencia;
  //           - un proveedor SUSPENDIDO no bloquea la devolucion, que es el punto importante: la
  //             barrera MDP24 de la recepcion no se extiende aqui, porque a un proveedor se le
  //             devuelve mercancia precisamente cuando quedo suspendido;
  //           - el auxiliar, que no tiene cuarentena/devolver, es rechazado con MDPER.
  await prueba(
    cli,
    'M08-12. Devolucion: rechazada fuera de cuarentena, aceptada desde cuarentena, el proveedor suspendido no la bloquea',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-H1', '03', 50, '2028-05-01');
      await sembrarStock(cli, prod, 'M08-H2', '01', 20, '2028-05-01');
      const prov = (
        await cli.query(
          `insert into proveedor
             (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
           values ('Proveedor suspendido de prueba','NIT','900111222','suspendido')
           returning id`,
        )
      ).rows[0].id;

      // Desde el almacen general: rechazada con MDR12.
      const eFuera = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_devolucion_proveedor($1::jsonb,$2::jsonb)', [
            JSON.stringify({
              almacen_origen: '01',
              proveedor_id: prov,
              justificacion: MOTIVO_LARGO,
            }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M08-H2', cantidad: 5 }]),
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );

      // El auxiliar no tiene el permiso: MDPER.
      const eAux = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_devolucion_proveedor($1::jsonb,$2::jsonb)', [
            JSON.stringify({
              almacen_origen: '03',
              proveedor_id: prov,
              justificacion: MOTIVO_LARGO,
            }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M08-H1', cantidad: 5 }]),
          ]),
        (c) => comoUsuario(c, U.aux),
      );

      // Desde cuarentena, con el proveedor SUSPENDIDO: procede y descuenta.
      await comoUsuario(cli, U.tecnico);
      const r = await cli.query(
        'select public.registrar_devolucion_proveedor($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            almacen_origen: '03',
            proveedor_id: prov,
            justificacion: MOTIVO_LARGO,
          }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M08-H1', cantidad: 20 }]),
        ],
      );
      const doc = r.rows[0].c;
      await comoPostgres(cli);
      const s03 = await saldo(cli, prod, 'M08-H1', '03');
      const cab = (
        await cli.query(
          'select tipo, almacen_origen, almacen_destino, proveedor_id from documento where consecutivo = $1',
          [doc],
        )
      ).rows[0];
      const mov = (
        await cli.query(
          `select signo, clase, cantidad from movimiento_kardex where documento_consecutivo = $1`,
          [doc],
        )
      ).rows[0];
      return {
        ok:
          eFuera?.code === 'MDR12' &&
          eAux?.code === 'MDPER' &&
          !!doc &&
          String(doc).startsWith('DV-') &&
          s03 === 30 &&
          cab.tipo === 'devolucion' &&
          cab.almacen_origen === '03' &&
          cab.almacen_destino === null &&
          cab.proveedor_id === prov &&
          mov.signo === 'salida' &&
          mov.clase === 'devolucion' &&
          Number(mov.cantidad) === 20,
        detalle:
          `Desde el almacen 01 (no cuarentena): ${eFuera?.code ?? 'sin error'} (MDR12). Como ` +
          `auxiliar: ${eAux?.code ?? 'sin error'} (MDPER). Desde cuarentena con proveedor ` +
          `SUSPENDIDO: documento ${doc} de tipo ${cab.tipo}, sin almacen de destino, movimiento ` +
          `${mov.signo}/${mov.clase} de ${mov.cantidad}; saldo retenido ${s03} (30 tras devolver 20).`,
      };
    },
  );

  // M08-13. Un lote VENCIDO que esta en cuarentena SI se puede devolver al proveedor, y la
  //         justificacion escrita es obligatoria. Las dos mitades responden a la misma pregunta: que
  //         salida le queda al producto vencido. Si la devolucion tambien lo rechazara, el producto
  //         vencido quedaria atrapado en el sistema sin ninguna salida posible.
  await prueba(
    cli,
    'M08-13. Un lote vencido en cuarentena se devuelve al proveedor; sin justificacion se rechaza',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-H3', '03', 15, '2020-01-01');
      const prov = (
        await cli.query(
          `insert into proveedor
             (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
           values ('Proveedor de prueba M08','NIT','900333444','aprobado')
           returning id`,
        )
      ).rows[0].id;

      const eSinJustificacion = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_devolucion_proveedor($1::jsonb,$2::jsonb)', [
            JSON.stringify({
              almacen_origen: '03',
              proveedor_id: prov,
              justificacion: 'Vencido.',
            }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M08-H3', cantidad: 5 }]),
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );

      await comoUsuario(cli, U.tecnico);
      const r = await cli.query(
        'select public.registrar_devolucion_proveedor($1::jsonb,$2::jsonb) as c',
        [
          JSON.stringify({
            almacen_origen: '03',
            proveedor_id: prov,
            justificacion: MOTIVO_LARGO,
          }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M08-H3', cantidad: 15 }]),
        ],
      );
      const doc = r.rows[0].c;
      await comoPostgres(cli);
      const s03 = await saldo(cli, prod, 'M08-H3', '03');
      return {
        ok: eSinJustificacion?.code === 'MDR13' && !!doc && s03 === 0,
        detalle:
          `Sin justificacion suficiente: ${eSinJustificacion?.code ?? 'sin error'} (MDR13). Con ` +
          `justificacion, el lote vencido se devolvio con el documento ${doc} y el saldo retenido ` +
          `quedo en ${s03} (0).`,
      };
    },
  );

  // M08-14. Las tablas de movimiento siguen cerradas a escritura directa para el rol de la
  //         aplicacion, en las cuatro operaciones. La LECTURA si esta concedida y filtrada por
  //         almacen asignado, que es lo correcto; la insercion, la actualizacion y la eliminacion no
  //         estan concedidas a ningun rol de la API. Es la comprobacion del numeral critico 4 para
  //         este modulo: todo lo que este paso agrega pasa por funcion o no pasa.
  await prueba(
    cli,
    'M08-14. Escritura directa en documento, documento_linea y movimiento_kardex sigue rechazada',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-I1', '03', 10, '2028-05-01');

      // Lectura: concedida. Se comprueba que el lider (que tiene el 03 asignado) SI puede leer, para
      // que el resto de la prueba no confunda "sin privilegio" con "sin filas".
      await comoUsuario(cli, U.lider);
      const lectura = await cli.query(
        `select count(*)::int as n from movimiento_kardex where producto_codigo = $1`,
        [prod],
      );
      await comoPostgres(cli);

      const fallos = {};
      fallos.insertMov = await esperarFallo(
        cli,
        () =>
          cli.query(
            `insert into movimiento_kardex
               (documento_consecutivo, producto_codigo, lote, almacen_codigo, signo, cantidad, clase)
             select documento_consecutivo, producto_codigo, lote, almacen_codigo, 'entrada', 1, 'traslado'
               from movimiento_kardex where producto_codigo = $1 limit 1`,
            [prod],
          ),
        (c) => comoUsuario(c, U.lider),
      );
      fallos.updateMov = await esperarFallo(
        cli,
        () =>
          cli.query(
            'update movimiento_kardex set cantidad = 1 where producto_codigo = $1',
            [prod],
          ),
        (c) => comoUsuario(c, U.lider),
      );
      fallos.deleteMov = await esperarFallo(
        cli,
        () =>
          cli.query('delete from movimiento_kardex where producto_codigo = $1', [prod]),
        (c) => comoUsuario(c, U.lider),
      );
      fallos.insertDoc = await esperarFallo(
        cli,
        () =>
          cli.query(
            `insert into documento (consecutivo, tipo, almacen_origen, almacen_destino, estado)
             values ('PRUEBA-M08-DIR','traslado','03','01','cerrada')`,
          ),
        (c) => comoUsuario(c, U.lider),
      );
      fallos.updateDoc = await esperarFallo(
        cli,
        () =>
          cli.query(
            `update documento set estado = 'anulada' where consecutivo like 'PRUEBA-STOCK-%'`,
          ),
        (c) => comoUsuario(c, U.lider),
      );
      fallos.deleteDoc = await esperarFallo(
        cli,
        () => cli.query(`delete from documento where consecutivo like 'PRUEBA-STOCK-%'`),
        (c) => comoUsuario(c, U.lider),
      );
      fallos.insertLinea = await esperarFallo(
        cli,
        () =>
          cli.query(
            `insert into documento_linea
               (documento_consecutivo, numero_linea, producto_codigo, cantidad_recibida, almacen_destino)
             select consecutivo, 99, $1, 1, '03' from documento where consecutivo like 'PRUEBA-STOCK-%' limit 1`,
            [prod],
          ),
        (c) => comoUsuario(c, U.lider),
      );
      fallos.updateLinea = await esperarFallo(
        cli,
        () =>
          cli.query(
            'update documento_linea set cantidad_recibida = 1 where numero_linea = 1',
          ),
        (c) => comoUsuario(c, U.lider),
      );
      fallos.deleteLinea = await esperarFallo(
        cli,
        () => cli.query('delete from documento_linea where numero_linea = 1'),
        (c) => comoUsuario(c, U.lider),
      );

      const nombres = Object.keys(fallos);
      // 42501 es "sin privilegio"; cuando la tabla tiene el privilegio pero ninguna politica
      // permite la operacion, PostgreSQL responde 42501 igualmente para insert con RLS. Se acepta
      // cualquiera de los dos codigos de negacion y se rechaza la AUSENCIA de error.
      const noRechazados = nombres.filter((n) => fallos[n] === null);
      const codigos = nombres
        .map((n) => `${n}=${fallos[n]?.code ?? 'SIN ERROR'}`)
        .join(', ');
      return {
        ok: noRechazados.length === 0 && lectura.rows[0].n > 0,
        detalle:
          `Lectura concedida y filtrada: el lider ve ${lectura.rows[0].n} movimiento(s) del ` +
          `producto. Las nueve escrituras directas fueron rechazadas (${codigos}).` +
          (noRechazados.length > 0
            ? ` NO fueron rechazadas: ${noRechazados.join(', ')}.`
            : ''),
      };
    },
  );

  // M08-15. LOS DIAS DE PERMANENCIA EN CUARENTENA SE CALCULAN CON LA ZONA HORARIA DE LA INSTITUCION
  //         (decision D10, asunto P27). La prueba esta construida para no depender de la hora a la
  //         que se ejecute, que es el defecto que haria inutil una prueba de zona horaria:
  //
  //         Se siembran DOS baldes cuyo ingreso a cuarentena ocurre el MISMO dia en Bogota -ayer a
  //         las 10:00 y ayer a las 20:00- pero en DIAS DISTINTOS en UTC, porque las 20:00 de Bogota
  //         son la 01:00 del dia siguiente en UTC. Entonces:
  //           con zona America/Bogota los dos llevan los MISMOS dias de permanencia (y son 1, porque
  //           ingresaron ayer);
  //           con zona UTC la diferencia entre ambos es de EXACTAMENTE un dia.
  //         Las dos afirmaciones son ciertas a cualquier hora del dia, porque la fecha de "hoy" se
  //         cancela al comparar los dos baldes entre si. Si el calculo usara la zona del servidor en
  //         lugar de la declarada, la primera afirmacion fallaria.
  await prueba(
    cli,
    'M08-15. Los dias de permanencia en cuarentena se calculan con la zona horaria institucional',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await fijarZonaHoraria(cli, 'America/Bogota');

      const inst = (
        await cli.query(
          `select ((public.hoy_institucional() - 1) + time '10:00') at time zone 'America/Bogota' as a,
                  ((public.hoy_institucional() - 1) + time '20:00') at time zone 'America/Bogota' as b`,
        )
      ).rows[0];

      // Dos baldes distintos del mismo producto, cada uno con UN solo movimiento de ingreso, cuya
      // marca temporal se fija a proposito (es la unica prueba del banco que la fija: aqui el
      // instante de ingreso es el dato bajo examen, no el reloj).
      for (const [lote, momento] of [
        ['M08-Z1', inst.a],
        ['M08-Z2', inst.b],
      ]) {
        await cli.query(
          `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, usuario_id)
           values ($1,'recepcion','F-M08Z',$2,'cerrada',$3)`,
          [`PRUEBA-M08-Z-${lote}`, '03', U.lider],
        );
        await cli.query(
          `insert into movimiento_kardex
             (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
              signo, cantidad, clase, usuario_id, fecha_hora)
           values ($1,$2,$3,'2028-05-01','03','entrada',10,'recepcion',$4,$5)`,
          [`PRUEBA-M08-Z-${lote}`, prod, lote, U.lider, momento],
        );
      }

      const leerDias = async () => {
        const r = await cli.query(
          `select lote, dias_permanencia from vw_cuarentena
            where producto_codigo = $1 and lote in ('M08-Z1','M08-Z2') order by lote`,
          [prod],
        );
        return {
          z1: Number(r.rows.find((f) => f.lote === 'M08-Z1')?.dias_permanencia),
          z2: Number(r.rows.find((f) => f.lote === 'M08-Z2')?.dias_permanencia),
        };
      };

      const bogota = await leerDias();
      await fijarZonaHoraria(cli, 'UTC');
      const utc = await leerDias();
      await fijarZonaHoraria(cli, 'America/Bogota');

      return {
        ok:
          bogota.z1 === 1 &&
          bogota.z2 === 1 &&
          bogota.z1 === bogota.z2 &&
          utc.z1 - utc.z2 === 1,
        detalle:
          `Dos ingresos del mismo dia en Bogota (ayer 10:00 y ayer 20:00). Con zona ` +
          `America/Bogota: ${bogota.z1} y ${bogota.z2} dias (iguales, y 1 porque ingresaron ayer). ` +
          `Con zona UTC: ${utc.z1} y ${utc.z2} dias, diferencia ${utc.z1 - utc.z2} (1, porque las ` +
          `20:00 de Bogota son la 01:00 del dia siguiente en UTC). El calculo sigue la zona ` +
          `declarada, no la del servidor.`,
      };
    },
  );

  // M08-16. EL INDICADOR "LIBERADOS EN EL MES" SE DECIDE CON LA ZONA HORARIA DE LA INSTITUCION
  //         (decision D10). Misma estrategia que M08-15, trasladada al mes: dos liberaciones
  //         registradas el ULTIMO DIA DEL MES ANTERIOR, una a las 10:00 y otra a las 20:00 hora de
  //         Bogota. En Bogota las dos caen en el mismo mes; en UTC la segunda cae en el mes
  //         siguiente, porque las 20:00 de Bogota son la 01:00 del dia siguiente en UTC, y ese dia
  //         siguiente es ya el primero del mes. La comparacion entre las dos filas no depende de la
  //         fecha en que se ejecute la prueba.
  //
  //         Trae ademas su control positivo: una liberacion registrada AHORA figura como del mes en
  //         curso, que es lo que el indicador debe contar.
  await prueba(
    cli,
    'M08-16. El mes de una liberacion se decide con la zona horaria institucional',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await fijarZonaHoraria(cli, 'America/Bogota');

      const inst = (
        await cli.query(
          `with u as (
             select (date_trunc('month', public.hoy_institucional()::timestamp)::date - 1) as ultimo
           )
           select (ultimo + time '10:00') at time zone 'America/Bogota' as a,
                  (ultimo + time '20:00') at time zone 'America/Bogota' as b,
                  to_char(ultimo, 'YYYY-MM') as mes_anterior,
                  to_char(ultimo + 1, 'YYYY-MM') as mes_actual
             from u`,
        )
      ).rows[0];

      // Tres documentos de liberacion (traslado con origen en cuarentena y destino general), con la
      // marca de registro fijada a proposito. Se escriben como postgres: lo que se examina es la
      // vista, no la funcion de grabado.
      const docs = [
        ['PRUEBA-M08-LIB-A', inst.a, 'M08-L1'],
        ['PRUEBA-M08-LIB-B', inst.b, 'M08-L2'],
        ['PRUEBA-M08-LIB-C', null, 'M08-L3'],
      ];
      for (const [doc, momento, lote] of docs) {
        if (momento === null) {
          await cli.query(
            `insert into documento (consecutivo, tipo, almacen_origen, almacen_destino, estado, usuario_id)
             values ($1,'traslado','03','01','cerrada',$2)`,
            [doc, U.tecnico],
          );
        } else {
          await cli.query(
            `insert into documento (consecutivo, tipo, almacen_origen, almacen_destino, estado, usuario_id, fecha_registro)
             values ($1,'traslado','03','01','cerrada',$2,$3)`,
            [doc, U.tecnico, momento],
          );
        }
        await cli.query(
          `insert into documento_linea
             (documento_consecutivo, numero_linea, producto_codigo, lote, cantidad_recibida, almacen_destino)
           values ($1, 1, $2, $3, 7, '01')`,
          [doc, prod, lote],
        );
      }

      const leerMeses = async () => {
        const r = await cli.query(
          `select documento, mes_institucional, del_mes_actual from vw_cuarentena_liberacion
            where producto_codigo = $1 order by documento`,
          [prod],
        );
        const porDoc = {};
        for (const f of r.rows) porDoc[f.documento] = f;
        return porDoc;
      };

      const bogota = await leerMeses();
      await fijarZonaHoraria(cli, 'UTC');
      const utc = await leerMeses();
      await fijarZonaHoraria(cli, 'America/Bogota');

      const bogA = bogota['PRUEBA-M08-LIB-A'];
      const bogB = bogota['PRUEBA-M08-LIB-B'];
      const bogC = bogota['PRUEBA-M08-LIB-C'];
      const utcA = utc['PRUEBA-M08-LIB-A'];
      const utcB = utc['PRUEBA-M08-LIB-B'];

      return {
        ok:
          !!bogA &&
          !!bogB &&
          !!bogC &&
          bogA.mes_institucional === inst.mes_anterior &&
          bogB.mes_institucional === inst.mes_anterior &&
          bogA.mes_institucional === bogB.mes_institucional &&
          bogA.del_mes_actual === false &&
          bogB.del_mes_actual === false &&
          bogC.del_mes_actual === true &&
          utcA.mes_institucional === inst.mes_anterior &&
          utcB.mes_institucional === inst.mes_actual &&
          utcA.mes_institucional !== utcB.mes_institucional,
        detalle:
          `Dos liberaciones del ultimo dia de ${inst.mes_anterior} (10:00 y 20:00 hora de Bogota). ` +
          `Con zona America/Bogota las dos caen en ${bogA.mes_institucional} y ninguna cuenta como ` +
          `del mes en curso. Con zona UTC caen en ${utcA.mes_institucional} y ` +
          `${utcB.mes_institucional}: la segunda se corre al mes siguiente. Control positivo: una ` +
          `liberacion registrada ahora figura como del mes en curso (${bogC.del_mes_actual}).`,
      };
    },
  );

  // M08-17. LA CANTIDAD RETENIDA QUE MUESTRA LA CUARENTENA ES LA MISMA DE vw_saldo, no una tercera
  //         suma del kardex (decision D1, asunto P29). El asunto P29 ya documenta que el saldo esta
  //         escrito dos veces -vw_saldo y vw_kardex- y que lo que las mantiene juntas es la prueba
  //         M06-3. Esta prueba es el guardian equivalente para la tercera lectura: compara balde por
  //         balde la cantidad de vw_cuarentena contra el saldo de vw_saldo y contra saldo_de. Si
  //         alguien reescribiera la vista de cuarentena para volver a sumar movimientos, aqui se
  //         veria.
  await prueba(
    cli,
    'M08-17. La cantidad retenida de vw_cuarentena coincide con vw_saldo y con saldo_de',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-J1', '03', 45, '2028-05-01');
      await sembrarStock(cli, prod, 'M08-J2', '03', 12, '2029-05-01');
      // Un movimiento de salida parcial para que el saldo no coincida con la entrada original: si la
      // vista sumara mal, la diferencia apareceria aqui y no con un balde intacto.
      //
      // LA SALIDA LLEVA EL MISMO fecha_vencimiento QUE LA ENTRADA, Y ESO ES IMPRESCINDIBLE. vw_saldo
      // agrupa por (producto, lote, almacen, FECHA_VENCIMIENTO), de modo que una salida con
      // vencimiento nulo sobre un lote que si lo tiene NO resta del mismo balde: lo parte en dos
      // filas, una de +45 con vencimiento y otra de -5 sin el. La vista mostraria 45 donde saldo_de
      // devuelve 40, y la prueba acusaria a la vista de un defecto que en realidad habria cometido la
      // prueba. Es exactamente lo que hace registrar_devolucion_proveedor en produccion: copia el
      // vencimiento congelado del lote con vencimiento_de_lote antes de escribir el movimiento.
      await cli.query(
        `insert into documento (consecutivo, tipo, almacen_origen, estado, usuario_id, justificacion)
         values ('PRUEBA-M08-J-DV','devolucion','03','cerrada',$1,'Devolucion parcial de prueba')`,
        [U.tecnico],
      );
      await cli.query(
        `insert into movimiento_kardex
           (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
            signo, cantidad, clase, usuario_id)
         values ('PRUEBA-M08-J-DV',$1,'M08-J1','2028-05-01','03','salida',5,'devolucion',$2)`,
        [prod, U.tecnico],
      );

      // El cruce incluye fecha_vencimiento para que la comparacion sea uno a uno POR CONSTRUCCION y
      // no por suerte: vw_saldo tiene una fila por balde Y vencimiento, y vw_cuarentena hereda esa
      // granularidad al tomar de ella la cantidad.
      const filas = await cli.query(
        `select c.lote, c.cantidad,
                s.saldo,
                public.saldo_de(c.producto_codigo, c.lote, c.almacen_codigo) as saldo_funcion
           from vw_cuarentena c
           join vw_saldo s
             on s.producto_codigo = c.producto_codigo
            and s.lote is not distinct from c.lote
            and s.almacen_codigo = c.almacen_codigo
            and s.fecha_vencimiento is not distinct from c.fecha_vencimiento
          where c.producto_codigo = $1
          order by c.lote`,
        [prod],
      );
      const discrepantes = filas.rows.filter(
        (f) =>
          Number(f.cantidad) !== Number(f.saldo) ||
          Number(f.cantidad) !== Number(f.saldo_funcion),
      );
      const j1 = filas.rows.find((f) => f.lote === 'M08-J1');
      return {
        ok:
          filas.rowCount === 2 &&
          discrepantes.length === 0 &&
          Number(j1?.cantidad) === 40,
        detalle:
          `${filas.rowCount} balde(s) retenido(s) comparados; ${discrepantes.length} discrepancia(s) ` +
          `entre vw_cuarentena, vw_saldo y saldo_de. El lote con salida parcial muestra ` +
          `${j1?.cantidad} (40 = 45 entradas menos 5 devueltas).`,
      };
    },
  );

  // M08-18. La liberacion solo entra a un almacen GENERAL. Liberar hacia otra cuarentena no libera
  //         nada, y liberar hacia un subalmacen de area saltaria el almacen central. Las dos se
  //         rechazan con MDR12, que es el codigo de la regla del tipo de almacen: aqui NO se usa
  //         MDCUA, porque MDCUA nombra la operacion prohibida SOBRE existencias retenidas y esto es
  //         lo contrario, una liberacion mal dirigida. La prueba deja esa frontera escrita.
  await prueba(
    cli,
    'M08-18. La liberacion aprobada solo entra a un almacen general (MDR12 en los demas destinos)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-K1', '03', 30, '2028-05-01');
      await comoUsuario(cli, U.aux);
      const sol = await cli.query(
        'select public.solicitar_liberacion_cuarentena($1::jsonb) as c',
        [
          JSON.stringify({
            producto_codigo: prod,
            lote: 'M08-K1',
            almacen_codigo: '03',
            cantidad: 30,
            motivo: MOTIVO_LARGO,
          }),
        ],
      );
      const consecutivoSol = sol.rows[0].c;
      await comoPostgres(cli);

      const eACuarentena = await esperarFallo(
        cli,
        () =>
          cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
            consecutivoSol,
            JSON.stringify({ aprobar: true, almacen_destino: '03' }),
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );
      const eASubalmacen = await esperarFallo(
        cli,
        () =>
          cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
            consecutivoSol,
            JSON.stringify({ aprobar: true, almacen_destino: '02' }),
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );
      const eSinDestino = await esperarFallo(
        cli,
        () =>
          cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
            consecutivoSol,
            JSON.stringify({ aprobar: true }),
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );
      await comoPostgres(cli);
      const estadoSol = (
        await cli.query(
          'select estado from solicitud_aprobacion where consecutivo = $1',
          [consecutivoSol],
        )
      ).rows[0].estado;
      const s03 = await saldo(cli, prod, 'M08-K1', '03');
      return {
        ok:
          eACuarentena?.code === 'MDR12' &&
          eASubalmacen?.code === 'MDR12' &&
          eSinDestino?.code === 'MDVAL' &&
          estadoSol === 'pendiente' &&
          s03 === 30,
        detalle:
          `Hacia otra cuarentena: ${eACuarentena?.code ?? 'sin error'} (MDR12). Hacia un ` +
          `subalmacen de area: ${eASubalmacen?.code ?? 'sin error'} (MDR12). Sin destino: ` +
          `${eSinDestino?.code ?? 'sin error'} (MDVAL). Tras los tres rechazos la solicitud sigue ` +
          `en estado ${estadoSol} y la cuarentena conserva ${s03} (30): ningun rechazo dejo efecto.`,
      };
    },
  );

  // M08-19. LA LIBERACION TIENE UNA SOLA VIA, Y LA DIRECTA ESTA CERRADA A LA API PARA TODOS.
  //         Al cerrar el asunto P38, el propietario ratifico que la liberacion ocurre unicamente por
  //         el tramite de solicitud y decision. liberar_cuarentena dejo de figurar entre las
  //         funciones abiertas de funciones/9999, de modo que el "revoke all" de ese archivo la deja
  //         sin ejecucion para anon y para authenticated en cada bd:aplicar-seguridad.
  //
  //         LO QUE ESTA PRUEBA DEMUESTRA, Y POR QUE NO BASTA CON MIRAR LA LISTA BLANCA. La prueba L
  //         del banco comprueba que ninguna funcion este abierta DE MAS, es decir vigila la
  //         sobreexposicion contra la lista autorizada. Pero si alguien agregara liberar_cuarentena a
  //         las DOS listas -al archivo 9999 y al verificador- la lista blanca volveria a autorizarla
  //         y nada se pondria en rojo: la via directa quedaria reabierta de forma "legitima" sin que
  //         nadie lo decidiera. Esta prueba cierra ese hueco afirmando el hecho y no la lista: que
  //         NINGUN usuario de la aplicacion puede invocarla, tenga o no la facultad de liberar.
  //
  //         Se prueban los cuatro roles a proposito, incluidos los dos que SI tienen
  //         cuarentena/liberar en la matriz (responsable tecnico y, por la fila comodin,
  //         superadministrador): el punto es que el cierre no depende del permiso de negocio sino del
  //         privilegio de ejecucion, que es una barrera anterior. El codigo que devuelve PostgreSQL
  //         en ese caso es 42501, "sin privilegio", y no MDPER: la llamada no llega ni a ejecutarse,
  //         de modo que la verificacion interna de permiso que la funcion conserva como defensa en
  //         profundidad no alcanza a correr.
  //
  //         Y la segunda mitad es el control positivo imprescindible: la via que SI existe funciona.
  //         El responsable tecnico crea la solicitud y la decide el mismo -la regla exige SU
  //         aprobacion, no la de dos personas distintas, que es lo propio de la aprobacion dual de
  //         bajas y ajustes- y el lote termina en el almacen general.
  await prueba(
    cli,
    'M08-19. Ningun usuario puede invocar liberar_cuarentena desde la API; la unica via es la solicitud aprobada',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-L1', '03', 60, '2028-05-01');
      const cab = JSON.stringify({ almacen_origen: '03', almacen_destino: '01' });
      const lineas = JSON.stringify([
        { producto_codigo: prod, lote: 'M08-L1', cantidad: 10 },
      ]);

      // Los cuatro roles de la aplicacion, incluidos los que tienen la facultad de liberar.
      const rechazos = {};
      for (const [nombre, usuario] of [
        ['auxiliar', U.aux],
        ['lider_almacen', U.lider],
        ['responsable_tecnico', U.tecnico],
        ['superadministrador', U.super],
      ]) {
        rechazos[nombre] = await esperarFallo(
          cli,
          () =>
            cli.query('select public.liberar_cuarentena($1::jsonb,$2::jsonb)', [
              cab,
              lineas,
            ]),
          (c) => comoUsuario(c, usuario),
        );
      }
      const todosRechazados = Object.values(rechazos).every((e) => e?.code === '42501');
      const codigos = Object.entries(rechazos)
        .map(([n, e]) => `${n}=${e?.code ?? 'SIN ERROR'}`)
        .join(', ');

      // Control positivo: la via vigente si libera. El responsable tecnico solicita y decide.
      await comoUsuario(cli, U.tecnico);
      const sol = await cli.query(
        'select public.solicitar_liberacion_cuarentena($1::jsonb) as c',
        [
          JSON.stringify({
            producto_codigo: prod,
            lote: 'M08-L1',
            almacen_codigo: '03',
            cantidad: 60,
            motivo: MOTIVO_LARGO,
          }),
        ],
      );
      const consecutivoSol = sol.rows[0].c;
      const dec = await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
        consecutivoSol,
        JSON.stringify({ aprobar: true, almacen_destino: '01' }),
      ]);
      const docLiberacion = dec.rows[0].c;
      await comoPostgres(cli);
      const s03 = await saldo(cli, prod, 'M08-L1', '03');
      const s01 = await saldo(cli, prod, 'M08-L1', '01');
      return {
        ok:
          todosRechazados &&
          !!consecutivoSol &&
          !!docLiberacion &&
          s03 === 0 &&
          s01 === 60,
        detalle:
          `Llamada directa a liberar_cuarentena desde la API: rechazada para los cuatro roles ` +
          `(${codigos}); 42501 es "sin privilegio de ejecucion" y no MDPER, porque la funcion ni ` +
          `siquiera llega a correr. Control positivo por la via vigente: la solicitud ` +
          `${consecutivoSol}, creada y aprobada por el mismo responsable tecnico, genero el ` +
          `documento ${docLiberacion} y dejo la cuarentena en ${s03} (0) y el general en ${s01} (60).`,
      };
    },
  );

  // M08-20. TODA LIBERACION CONTADA POR EL INDICADOR TIENE UNA APROBACION REGISTRADA. Es la
  //         comprobacion que sostiene lo que el pie del indicador de la pantalla afirma, y solo se
  //         puede afirmar desde que la via directa esta cerrada (asunto P38).
  //
  //         vw_cuarentena_liberacion define una liberacion por el HECHO grabado -un documento de
  //         traslado cuyo origen es cuarentena y cuyo destino no lo es- y no por el tramite. Esa
  //         definicion se conserva a proposito, porque cuenta lo que realmente salio de cuarentena y
  //         no depende de que el tramite este bien escrito. Pero entonces hay que DEMOSTRAR que las
  //         dos cuentas coinciden: que no existe ni una sola liberacion sin su solicitud aprobada
  //         detras. Si alguien reabriera la via directa, esta prueba se pondria en rojo y el pie del
  //         indicador dejaria de poder afirmar la aprobacion.
  await prueba(
    cli,
    'M08-20. Cada linea de vw_cuarentena_liberacion corresponde a una solicitud aprobada',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M08-M1', '03', 20, '2028-05-01');
      await sembrarStock(cli, prod, 'M08-M2', '03', 35, '2029-05-01');

      // Dos liberaciones por la via vigente, de dos lotes distintos.
      await comoUsuario(cli, U.tecnico);
      const docs = [];
      for (const [lote, cantidad] of [
        ['M08-M1', 20],
        ['M08-M2', 35],
      ]) {
        const sol = await cli.query(
          'select public.solicitar_liberacion_cuarentena($1::jsonb) as c',
          [
            JSON.stringify({
              producto_codigo: prod,
              lote,
              almacen_codigo: '03',
              cantidad,
              motivo: MOTIVO_LARGO,
            }),
          ],
        );
        const dec = await cli.query(
          'select public.decidir_solicitud($1,$2::jsonb) as c',
          [sol.rows[0].c, JSON.stringify({ aprobar: true, almacen_destino: '01' })],
        );
        docs.push(dec.rows[0].c);
      }
      await comoPostgres(cli);

      // Cada linea de la vista debe tener su solicitud aprobada, emparejada por el documento que la
      // aprobacion genero. Una linea sin pareja seria una liberacion sin aprobacion registrada.
      const r = await cli.query(
        `select
           (select count(*) from vw_cuarentena_liberacion l
             where l.producto_codigo = $1)::int as lineas_vista,
           (select count(*) from solicitud_aprobacion s
             where s.producto_codigo = $1
               and s.tipo = 'liberacion_cuarentena'
               and s.estado = 'aprobada')::int as solicitudes_aprobadas,
           (select count(*) from vw_cuarentena_liberacion l
             where l.producto_codigo = $1
               and not exists (
                 select 1 from solicitud_aprobacion s
                  where s.documento_generado = l.documento
                    and s.tipo = 'liberacion_cuarentena'
                    and s.estado = 'aprobada'
               ))::int as lineas_sin_aprobacion`,
        [prod],
      );
      const f = r.rows[0];
      return {
        ok:
          f.lineas_vista === 2 &&
          f.solicitudes_aprobadas === 2 &&
          f.lineas_sin_aprobacion === 0,
        detalle:
          `${f.lineas_vista} linea(s) en vw_cuarentena_liberacion y ${f.solicitudes_aprobadas} ` +
          `solicitud(es) aprobada(s) de liberacion: las dos cuentas coinciden, y hay ` +
          `${f.lineas_sin_aprobacion} linea(s) sin aprobacion registrada detras (se esperaba 0). ` +
          `Documentos generados: ${docs.join(', ')}.`,
      };
    },
  );

  console.log(
    '\n=== Pruebas del Paso 14: bajas y ajustes con aprobacion dual (M09) ===\n',
  );

  // Las pruebas de este bloque invocan la base DIRECTAMENTE, como lo haria cualquiera con la clave
  // publica del navegador, y cada una crea su propio producto aislado cuando la regla que ejercita
  // es sensible al estado del inventario (restriccion 6 del motor en CLAUDE.md): asi el conteo es el
  // mismo sobre una base recien reconstruida y sobre una con bd:demo cargado.

  // M09-1. EL MOTIVO SIGUE AL PARAMETRO, NO A UNA CIFRA DEL CODIGO. Tres afirmaciones en una sola
  //        prueba porque son la misma regla vista de tres lados: sin motivo se rechaza, con motivo
  //        mas corto que el minimo se rechaza, y al SUBIR el parametro un motivo que antes alcanzaba
  //        deja de alcanzar. La tercera es la que de verdad importa: demuestra que el umbral se lee
  //        de la tabla parametro (CLAUDE.md, numeral 8) y no esta cableado.
  await prueba(
    cli,
    'M09-1. El minimo del motivo lo fija el parametro: sin motivo, corto y tras subir el umbral (MDR13)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-A1', '01', 40, '2028-05-01');

      const pedir = (motivo) =>
        cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-A1',
            almacen_codigo: '01',
            cantidad: 5,
            motivo,
          }),
        ]);

      const eSinMotivo = await esperarFallo(
        cli,
        () => pedir(''),
        (c) => comoUsuario(c, U.aux),
      );
      const eCorto = await esperarFallo(
        cli,
        () => pedir('Dañado.'),
        (c) => comoUsuario(c, U.aux),
      );

      // Con el umbral por omision (120) el motivo largo del banco SI alcanza: control positivo.
      await comoUsuario(cli, U.aux);
      const aceptada = await cli.query(
        'select public.solicitar_baja_o_ajuste($1::jsonb) as c',
        [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-A1',
            almacen_codigo: '01',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ],
      );
      await comoPostgres(cli);

      // Se sube el umbral por encima de la longitud del motivo largo y se pide otra, sobre OTRO
      // balde para que el rechazo no pueda confundirse con el bloqueo del lote. El mismo texto que
      // acaba de ser aceptado ahora debe ser rechazado: la barrera siguio al parametro.
      const umbralAlto = MOTIVO_LARGO.length + 50;
      await cli.query(
        `insert into parametro (clave, valor, tipo, descripcion)
         values ('longitud_minima_motivo', $1, 'entero', 'Minimo de prueba')
         on conflict (clave) do update set valor = excluded.valor`,
        [String(umbralAlto)],
      );
      await sembrarStock(cli, prod, 'M09-A2', '01', 40, '2028-05-01');
      const eTrasSubir = await esperarFallo(
        cli,
        () =>
          cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
            JSON.stringify({
              tipo: 'baja_deterioro',
              producto_codigo: prod,
              lote: 'M09-A2',
              almacen_codigo: '01',
              cantidad: 5,
              motivo: MOTIVO_LARGO,
            }),
          ]),
        (c) => comoUsuario(c, U.aux),
      );

      return {
        ok:
          eSinMotivo?.code === 'MDR13' &&
          eCorto?.code === 'MDR13' &&
          !!aceptada.rows[0].c &&
          eTrasSubir?.code === 'MDR13' &&
          String(eTrasSubir?.message ?? '').includes(String(umbralAlto)),
        detalle:
          `Sin motivo ${eSinMotivo?.code ?? 'sin error'}, motivo corto ${eCorto?.code ?? 'sin error'} ` +
          `(MDR13 en ambos). Con el umbral de 120 el motivo largo SI fue aceptado: ${aceptada.rows[0].c}. ` +
          `Subido el parametro a ${umbralAlto}, el MISMO texto fue rechazado con ` +
          `${eTrasSubir?.code ?? 'sin error'} y el mensaje nombra el umbral nuevo: la barrera sigue al ` +
          `parametro y no a una cifra del codigo.`,
      };
    },
  );

  // M09-2. UNA SOLICITUD PENDIENTE BLOQUEA LAS CUATRO SALIDAS DEL LOTE (regla R13, decision D8). La
  //        prueba del Paso 13 (M08-11) ya cubria el despacho y el traslado; aqui se completan las
  //        otras dos vias que la decision D8 nombra y que el Paso 14 hereda: la solicitud de
  //        liberacion de cuarentena y la devolucion al proveedor. Se usa un lote retenido en el
  //        almacen de cuarentena, que es donde esas dos operaciones tienen sentido, y la solicitud
  //        que bloquea es una BAJA, de modo que queda demostrado que el bloqueo no depende del tipo.
  await prueba(
    cli,
    'M09-2. Solicitud pendiente: bloquea despacho, traslado, liberacion y devolucion (MDBLQ)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-B1', '03', 60, '2028-05-01');
      await sembrarStock(cli, prod, 'M09-B2', '01', 60, '2028-05-01');
      const prov = (
        await cli.query(
          `insert into proveedor
             (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
           values ('Proveedor M09-2 de prueba','NIT','900333444','aprobado')
           returning id`,
        )
      ).rows[0].id;

      // Dos solicitudes de baja pendientes: una sobre el lote retenido en cuarentena y otra sobre el
      // lote del almacen general, para poder probar las cuatro operaciones sin que una interfiera.
      await comoUsuario(cli, U.aux);
      const solCuarentena = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-B1',
            almacen_codigo: '03',
            cantidad: 10,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      const solGeneral = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-B2',
            almacen_codigo: '01',
            cantidad: 10,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      const eSalida = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_salida($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M09-B2', cantidad: 5 }]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const eTraslado = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_traslado($1::jsonb,$2::jsonb)', [
            JSON.stringify({ almacen_origen: '01', almacen_destino: '02' }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M09-B2', cantidad: 5 }]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const eLiberacion = await esperarFallo(
        cli,
        () =>
          cli.query('select public.solicitar_liberacion_cuarentena($1::jsonb)', [
            JSON.stringify({
              producto_codigo: prod,
              lote: 'M09-B1',
              almacen_codigo: '03',
              cantidad: 10,
              motivo: MOTIVO_LARGO,
            }),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      const eDevolucion = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_devolucion_proveedor($1::jsonb,$2::jsonb)', [
            JSON.stringify({
              almacen_origen: '03',
              proveedor_id: prov,
              justificacion: MOTIVO_LARGO,
            }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M09-B1', cantidad: 10 }]),
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );

      await comoPostgres(cli);
      const s03 = await saldo(cli, prod, 'M09-B1', '03');
      const s01 = await saldo(cli, prod, 'M09-B2', '01');

      return {
        ok:
          eSalida?.code === 'MDBLQ' &&
          eTraslado?.code === 'MDBLQ' &&
          eLiberacion?.code === 'MDBLQ' &&
          eDevolucion?.code === 'MDBLQ' &&
          s03 === 60 &&
          s01 === 60,
        detalle:
          `Con las solicitudes de baja ${solGeneral} y ${solCuarentena} pendientes: despacho ` +
          `${eSalida?.code ?? 'sin error'}, traslado ${eTraslado?.code ?? 'sin error'}, solicitud de ` +
          `liberacion ${eLiberacion?.code ?? 'sin error'} y devolucion al proveedor ` +
          `${eDevolucion?.code ?? 'sin error'} (MDBLQ en las cuatro). Saldos intactos: ${s03} en ` +
          `cuarentena y ${s01} en el general (60 y 60). El bloqueo lo produjo una BAJA, de modo que no ` +
          `depende del tipo de solicitud.`,
      };
    },
  );

  // M09-3. UN BALDE ADMITE UNA SOLA SOLICITUD PENDIENTE, Y EL RECHAZO NOMBRA LA QUE YA ESTA EN
  //        TRAMITE (decision D4). Que el mensaje nombre el consecutivo no es cosmetico: si la
  //        solicitud la creo otra persona, quien recibe el rechazo no tendria como encontrarla.
  await prueba(
    cli,
    'M09-3. Segunda solicitud sobre el mismo balde rechazada con MDBLQ, nombrando la solicitud en tramite',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-C1', '01', 30, '2028-05-01');

      await comoUsuario(cli, U.aux);
      const primera = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-C1',
            almacen_codigo: '01',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;

      // El segundo intento lo hace OTRO usuario, que es el caso que hace falta el mensaje: el lider
      // no creo la primera solicitud y no la veria sin que el rechazo la nombre.
      const eSegunda = await esperarFallo(
        cli,
        () =>
          cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
            JSON.stringify({
              tipo: 'ajuste',
              producto_codigo: prod,
              lote: 'M09-C1',
              almacen_codigo: '01',
              cantidad: 3,
              sentido: 'salida',
              motivo: MOTIVO_LARGO,
            }),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoPostgres(cli);
      const cuantas = (
        await cli.query(
          `select count(*)::int as n from solicitud_aprobacion
            where producto_codigo = $1 and lote = 'M09-C1' and estado = 'pendiente'`,
          [prod],
        )
      ).rows[0].n;

      return {
        ok:
          eSegunda?.code === 'MDBLQ' &&
          String(eSegunda?.message ?? '').includes(primera) &&
          cuantas === 1,
        detalle:
          `El segundo intento, de otro usuario y de otro tipo, fue rechazado con ` +
          `${eSegunda?.code ?? 'sin error'} y el mensaje nombra la solicitud ${primera} que ya esta ` +
          `en tramite. Queda ${cuantas} solicitud pendiente sobre el balde (se esperaba 1).`,
      };
    },
  );

  // M09-4. EL AUXILIAR NO DECIDE. La separacion de funciones de la regla R13 no vive en la pantalla:
  //        la base rechaza la llamada por falta del permiso solicitudes/decidir. El lider de almacen
  //        tampoco lo tiene, y se prueba tambien, porque es quien mas cerca esta de la operacion.
  await prueba(
    cli,
    'M09-4. Auxiliar y lider de almacen no pueden decidir una solicitud (MDPER)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-D1', '01', 30, '2028-05-01');

      await comoUsuario(cli, U.aux);
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-D1',
            almacen_codigo: '01',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      const eAux = await esperarFallo(
        cli,
        () =>
          cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
            sol,
            JSON.stringify({ aprobar: true }),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      const eLider = await esperarFallo(
        cli,
        () =>
          cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
            sol,
            JSON.stringify({ aprobar: true }),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoPostgres(cli);
      const estado = (
        await cli.query(
          'select estado from solicitud_aprobacion where consecutivo = $1',
          [sol],
        )
      ).rows[0].estado;
      const s = await saldo(cli, prod, 'M09-D1', '01');

      return {
        ok:
          eAux?.code === 'MDPER' &&
          eLider?.code === 'MDPER' &&
          estado === 'pendiente' &&
          s === 30,
        detalle:
          `Solicitud ${sol}: el auxiliar recibio ${eAux?.code ?? 'sin error'} y el lider ` +
          `${eLider?.code ?? 'sin error'} (MDPER en ambos). La solicitud sigue en estado ${estado} y ` +
          `el saldo intacto en ${s} (30).`,
      };
    },
  );

  // M09-5. LA APROBACION DUAL EXIGE DOS PERSONAS (decision D3, codigo nuevo MDDUA). Tres
  //        afirmaciones, y la tercera es la que delimita la regla:
  //          - quien creo la solicitud NO la puede aprobar, aunque tenga la facultad de decidir;
  //          - tampoco la puede RECHAZAR, por la misma razon: el tramite completo es la evidencia;
  //          - otra persona con la facultad SI la decide, y la liberacion de cuarentena queda EXENTA
  //            por tipo, que es la decision que el Paso 13 ya habia tomado.
  //        El caso se construye con el superadministrador, que es el unico rol que tiene a la vez
  //        solicitudes/crear (por la fila comodin) y solicitudes/decidir: es exactamente el usuario
  //        al que esta barrera le aplica en la practica.
  await prueba(
    cli,
    'M09-5. Quien solicita no decide su propia baja (MDDUA); otra persona si, y la liberacion queda exenta',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-E1', '01', 40, '2028-05-01');
      await sembrarStock(cli, prod, 'M09-E2', '03', 40, '2028-05-01');

      await comoUsuario(cli, U.super);
      const solPropia = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-E1',
            almacen_codigo: '01',
            cantidad: 10,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      // El mismo que la creo intenta aprobarla y despues rechazarla: las dos veces MDDUA, y no
      // MDPER, porque la facultad la tiene.
      const eAprobarPropia = await esperarFallo(
        cli,
        () =>
          cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
            solPropia,
            JSON.stringify({ aprobar: true }),
          ]),
        (c) => comoUsuario(c, U.super),
      );
      const eRechazarPropia = await esperarFallo(
        cli,
        () =>
          cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
            solPropia,
            JSON.stringify({ aprobar: false, motivo_rechazo: 'No procede.' }),
          ]),
        (c) => comoUsuario(c, U.super),
      );

      // Otra persona con la facultad SI la decide.
      await comoUsuario(cli, U.tecnico);
      const docBaja = (
        await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
          solPropia,
          JSON.stringify({ aprobar: true, observacion_decision: 'Procede la baja.' }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      // La liberacion de cuarentena queda EXENTA: el responsable tecnico la solicita y la aprueba el
      // mismo, que es la decision tomada en el Paso 13. La exencion es por TIPO de solicitud.
      await comoUsuario(cli, U.tecnico);
      const solLib = (
        await cli.query('select public.solicitar_liberacion_cuarentena($1::jsonb) as c', [
          JSON.stringify({
            producto_codigo: prod,
            lote: 'M09-E2',
            almacen_codigo: '03',
            cantidad: 40,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      const docLib = (
        await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
          solLib,
          JSON.stringify({ aprobar: true, almacen_destino: '01' }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      const s01 = await saldo(cli, prod, 'M09-E1', '01');

      return {
        ok:
          eAprobarPropia?.code === 'MDDUA' &&
          eRechazarPropia?.code === 'MDDUA' &&
          !!docBaja &&
          !!docLib &&
          s01 === 30,
        detalle:
          `Quien creo ${solPropia} no pudo aprobarla (${eAprobarPropia?.code ?? 'sin error'}) ni ` +
          `rechazarla (${eRechazarPropia?.code ?? 'sin error'}): MDDUA en ambas, y no MDPER, porque la ` +
          `facultad la tiene. Otra persona con la facultad la aprobo y genero ${docBaja}; el saldo bajo ` +
          `a ${s01} (30). La liberacion ${solLib} la solicito y la aprobo el MISMO responsable tecnico ` +
          `y genero ${docLib}: queda exenta por tipo, como decidio el Paso 13.`,
      };
    },
  );

  // M09-6. APROBAR UNA BAJA: DOCUMENTO, MOVIMIENTO, SALDO Y LIBERACION DEL BLOQUEO. Las cuatro
  //        consecuencias de la aprobacion, comprobadas una por una, mas la quinta que cierra el
  //        ciclo: con el bloqueo levantado, el despacho del lote vuelve a ser posible.
  //
  //        EL TIPO ES "baja_deterioro" Y NO "baja_vencimiento", y el cambio es de MANTENIMIENTO, no
  //        un ablandamiento: desde el 2026-11-18 la base exige que una baja POR VENCIMIENTO sea de
  //        un lote vencido (ver M09-30), y este lote vence en 2028 a proposito, porque la prueba
  //        termina despachandolo para demostrar que el bloqueo se levanto, y un lote vencido no se
  //        puede despachar. El tipo no es lo que esta prueba comprueba -lo son el documento, el
  //        movimiento, el saldo y el desbloqueo- y las dos clases de baja recorren el mismo camino.
  //        Todas sus afirmaciones quedan intactas.
  await prueba(
    cli,
    'M09-6. Aprobar una baja genera el documento y el movimiento de clase baja, descuenta y libera el bloqueo',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-F1', '01', 50, '2028-05-01');

      await comoUsuario(cli, U.aux);
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-F1',
            almacen_codigo: '01',
            cantidad: 20,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      const saldoAntes = await saldo(cli, prod, 'M09-F1', '01');

      await comoUsuario(cli, U.tecnico);
      const doc = (
        await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
          sol,
          JSON.stringify({
            aprobar: true,
            observacion_decision: 'Verificado en estante.',
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      const saldoDespues = await saldo(cli, prod, 'M09-F1', '01');
      const cab = (
        await cli.query(
          'select tipo, estado, justificacion, almacen_origen from documento where consecutivo = $1',
          [doc],
        )
      ).rows[0];
      const mov = (
        await cli.query(
          `select clase, signo, cantidad, usuario_id, fecha_hora
             from movimiento_kardex where documento_consecutivo = $1`,
          [doc],
        )
      ).rows;
      const sol2 = (
        await cli.query(
          `select estado, decisor_id, fecha_decision, documento_generado, observacion_decision
             from solicitud_aprobacion where consecutivo = $1`,
          [sol],
        )
      ).rows[0];
      const bloqueado = (
        await cli.query('select public.lote_bloqueado_por_solicitud($1,$2,$3) as b', [
          prod,
          'M09-F1',
          '01',
        ])
      ).rows[0].b;

      // Con el bloqueo levantado, el despacho vuelve a ser posible: es la comprobacion de que la
      // liberacion del lote no es una afirmacion sino un hecho.
      await comoUsuario(cli, U.lider);
      const acta = (
        await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M09-F1', cantidad: 5 }]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const saldoFinal = await saldo(cli, prod, 'M09-F1', '01');

      return {
        ok:
          saldoAntes === 50 &&
          saldoDespues === 30 &&
          cab?.tipo === 'baja' &&
          cab?.estado === 'cerrada' &&
          cab?.justificacion === MOTIVO_LARGO &&
          cab?.almacen_origen === '01' &&
          mov.length === 1 &&
          mov[0].clase === 'baja' &&
          mov[0].signo === 'salida' &&
          Number(mov[0].cantidad) === 20 &&
          mov[0].usuario_id === U.tecnico &&
          sol2.estado === 'aprobada' &&
          sol2.decisor_id === U.tecnico &&
          sol2.fecha_decision !== null &&
          sol2.documento_generado === doc &&
          bloqueado === false &&
          !!acta &&
          saldoFinal === 25,
        detalle:
          `Solicitud ${sol} aprobada por otra persona: documento ${doc} de tipo ${cab?.tipo}, un (1) ` +
          `movimiento de clase ${mov[0]?.clase} y signo ${mov[0]?.signo} por ${mov[0]?.cantidad}, con el ` +
          `usuario que DECIDIO y la marca del servidor. El saldo paso de ${saldoAntes} a ${saldoDespues} ` +
          `(50 a 30). La justificacion del documento es el motivo escrito, sin prefijos. La solicitud ` +
          `quedo ${sol2.estado} apuntando a ${sol2.documento_generado}. El lote ya no esta bloqueado ` +
          `(${bloqueado}) y el despacho ${acta} procedio, dejando el saldo en ${saldoFinal} (25).`,
      };
    },
  );

  // M09-7. EL AJUSTE VA EN LOS DOS SENTIDOS, Y EL SENTIDO ES UN DATO Y NO UN SIGNO (decision D2,
  //        migracion 0036). Se aprueban dos ajustes sobre dos lotes del mismo producto -uno de
  //        entrada y otro de salida- y se comprueba el signo y la clase que quedan EN EL KARDEX, que
  //        es donde el sentido se vuelve un hecho. Se comprueba ademas que la cantidad negativa ya
  //        NO significa "restar": se rechaza, porque admitirla dejaria dos formas de decir lo mismo.
  await prueba(
    cli,
    'M09-7. Ajuste de entrada suma y de salida resta, con el sentido correcto en el kardex',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-G1', '01', 50, '2028-05-01');
      await sembrarStock(cli, prod, 'M09-G2', '01', 50, '2028-05-01');

      // Una cantidad negativa ya no expresa el sentido: se rechaza con MDVAL.
      const eNegativa = await esperarFallo(
        cli,
        () =>
          cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
            JSON.stringify({
              tipo: 'ajuste',
              producto_codigo: prod,
              lote: 'M09-G1',
              almacen_codigo: '01',
              cantidad: -10,
              sentido: 'salida',
              motivo: MOTIVO_LARGO,
            }),
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      // Y un ajuste SIN sentido tampoco se admite: no se supone uno.
      const eSinSentido = await esperarFallo(
        cli,
        () =>
          cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
            JSON.stringify({
              tipo: 'ajuste',
              producto_codigo: prod,
              lote: 'M09-G1',
              almacen_codigo: '01',
              cantidad: 10,
              motivo: MOTIVO_LARGO,
            }),
          ]),
        (c) => comoUsuario(c, U.aux),
      );

      const pedirAjuste = async (lote, sentido, cantidad) => {
        await comoUsuario(cli, U.aux);
        const sol = (
          await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
            JSON.stringify({
              tipo: 'ajuste',
              producto_codigo: prod,
              lote,
              almacen_codigo: '01',
              cantidad,
              sentido,
              motivo: MOTIVO_LARGO,
            }),
          ])
        ).rows[0].c;
        await comoPostgres(cli);
        await comoUsuario(cli, U.tecnico);
        const doc = (
          await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
            sol,
            JSON.stringify({ aprobar: true }),
          ])
        ).rows[0].c;
        await comoPostgres(cli);
        return doc;
      };

      const docEntrada = await pedirAjuste('M09-G1', 'entrada', 10);
      const docSalida = await pedirAjuste('M09-G2', 'salida', 10);

      const movEntrada = (
        await cli.query(
          'select clase, signo, cantidad from movimiento_kardex where documento_consecutivo = $1',
          [docEntrada],
        )
      ).rows[0];
      const movSalida = (
        await cli.query(
          'select clase, signo, cantidad from movimiento_kardex where documento_consecutivo = $1',
          [docSalida],
        )
      ).rows[0];
      const s1 = await saldo(cli, prod, 'M09-G1', '01');
      const s2 = await saldo(cli, prod, 'M09-G2', '01');
      const tipos = (
        await cli.query(
          'select tipo from documento where consecutivo in ($1,$2) order by consecutivo',
          [docEntrada, docSalida],
        )
      ).rows.map((f) => f.tipo);

      return {
        ok:
          eNegativa?.code === 'MDVAL' &&
          eSinSentido?.code === 'MDVAL' &&
          movEntrada?.clase === 'ajuste' &&
          movEntrada?.signo === 'entrada' &&
          Number(movEntrada?.cantidad) === 10 &&
          movSalida?.clase === 'ajuste' &&
          movSalida?.signo === 'salida' &&
          Number(movSalida?.cantidad) === 10 &&
          s1 === 60 &&
          s2 === 40 &&
          tipos.every((t) => t === 'ajuste'),
        detalle:
          `Cantidad negativa ${eNegativa?.code ?? 'sin error'} y ajuste sin sentido ` +
          `${eSinSentido?.code ?? 'sin error'} (MDVAL en ambos): el sentido es un dato acotado y no el ` +
          `signo. Aprobado el ajuste de ENTRADA (${docEntrada}) el kardex quedo con clase ` +
          `${movEntrada?.clase} y signo ${movEntrada?.signo}, y el saldo subio de 50 a ${s1}. Aprobado ` +
          `el de SALIDA (${docSalida}) quedo con signo ${movSalida?.signo} y el saldo bajo de 50 a ${s2}.`,
      };
    },
  );

  // M09-8. SI AL APROBAR EL SALDO YA NO ALCANZA, LA APROBACION FALLA Y LA SOLICITUD SIGUE PENDIENTE
  //        (decision D5). Es el caso que justifica validar el saldo DOS veces: entre la solicitud y
  //        la decision pueden pasar dias, y aqui el saldo se va por otra via -un despacho de otro
  //        lote no sirve, de modo que se retira existencia del MISMO balde como postgres, que es lo
  //        que haria una anulacion-. Nada queda escrito a medias y el aprobador puede rechazarla.
  await prueba(
    cli,
    'M09-8. Aprobar con saldo insuficiente falla con MDR08 y la solicitud sigue pendiente',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-H1', '01', 30, '2028-05-01');

      await comoUsuario(cli, U.aux);
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-H1',
            almacen_codigo: '01',
            cantidad: 30,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      // El saldo se reduce entre la solicitud y la decision. Se escribe como postgres a proposito:
      // el objeto de la prueba es el estado del saldo al decidir, no la via por la que cambio.
      secuenciaDoc += 1;
      const docSalida = `PRUEBA-M09-H-SAL-${secuenciaDoc}`;
      await cli.query(
        `insert into documento (consecutivo, tipo, almacen_origen, estado, usuario_id)
         values ($1,'acta_entrega','01','cerrada',$2)`,
        [docSalida, U.lider],
      );
      await cli.query(
        `insert into movimiento_kardex
           (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
            signo, cantidad, clase, usuario_id)
         values ($1,$2,'M09-H1','2028-05-01','01','salida',25,'salida_consumo',$3)`,
        [docSalida, prod, U.lider],
      );

      const eAprobar = await esperarFallo(
        cli,
        () =>
          cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
            sol,
            JSON.stringify({ aprobar: true }),
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );
      await comoPostgres(cli);

      const sol2 = (
        await cli.query(
          'select estado, decisor_id, documento_generado from solicitud_aprobacion where consecutivo = $1',
          [sol],
        )
      ).rows[0];
      const docsBaja = (
        await cli.query(
          `select count(*)::int as n from documento d
             where d.tipo = 'baja'
               and exists (select 1 from movimiento_kardex k
                            where k.documento_consecutivo = d.consecutivo
                              and k.producto_codigo = $1)`,
          [prod],
        )
      ).rows[0].n;
      const s = await saldo(cli, prod, 'M09-H1', '01');

      // El aprobador puede rechazarla con su motivo, que es la salida que la decision D5 describe.
      await comoUsuario(cli, U.tecnico);
      const rechazo = (
        await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
          sol,
          JSON.stringify({
            aprobar: false,
            motivo_rechazo: 'El saldo ya no alcanza; corrijase por ajuste.',
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const estadoFinal = (
        await cli.query(
          'select estado from solicitud_aprobacion where consecutivo = $1',
          [sol],
        )
      ).rows[0].estado;

      return {
        ok:
          eAprobar?.code === 'MDR08' &&
          sol2.estado === 'pendiente' &&
          sol2.decisor_id === null &&
          sol2.documento_generado === null &&
          docsBaja === 0 &&
          s === 5 &&
          rechazo === sol &&
          estadoFinal === 'rechazada',
        detalle:
          `Reducido el saldo de 30 a ${s} entre la solicitud y la decision, aprobar la baja de 30 fallo ` +
          `con ${eAprobar?.code ?? 'sin error'} (MDR08). Nada quedo escrito a medias: ${docsBaja} ` +
          `documentos de baja (se esperaba 0), la solicitud siguio en estado ${sol2.estado} sin decisor ` +
          `ni documento. El aprobador la rechazo despues con su motivo y quedo ${estadoFinal}.`,
      };
    },
  );

  // M09-9. RECHAZAR: EXIGE MOTIVO, LIBERA EL BLOQUEO, NO TOCA EL SALDO Y ARCHIVA LA DECISION. Las
  //        cuatro consecuencias del rechazo. La cuarta es la probatoria: la solicitud rechazada
  //        queda con su motivo de rechazo, su usuario y la marca del SERVIDOR, y no se borra (regla
  //        innegociable 5).
  await prueba(
    cli,
    'M09-9. Rechazar exige motivo, libera el bloqueo, no toca el saldo y archiva la decision',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-I1', '01', 40, '2028-05-01');

      await comoUsuario(cli, U.aux);
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-I1',
            almacen_codigo: '01',
            cantidad: 10,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      // Rechazar sin motivo del rechazo: MDVAL.
      const eSinMotivo = await esperarFallo(
        cli,
        () =>
          cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
            sol,
            JSON.stringify({ aprobar: false }),
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );

      await comoUsuario(cli, U.tecnico);
      const devuelto = (
        await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
          sol,
          JSON.stringify({
            aprobar: false,
            motivo_rechazo:
              'El lote esta en buen estado; se reviso con el responsable tecnico.',
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      const f = (
        await cli.query(
          `select estado, motivo_rechazo, decisor_id, fecha_decision, documento_generado, motivo
             from solicitud_aprobacion where consecutivo = $1`,
          [sol],
        )
      ).rows[0];
      const s = await saldo(cli, prod, 'M09-I1', '01');
      const bloqueado = (
        await cli.query('select public.lote_bloqueado_por_solicitud($1,$2,$3) as b', [
          prod,
          'M09-I1',
          '01',
        ])
      ).rows[0].b;

      // Con el bloqueo levantado, el lote se puede despachar: el rechazo libero de verdad.
      await comoUsuario(cli, U.lider);
      const acta = (
        await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M09-I1', cantidad: 1 }]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      return {
        ok:
          eSinMotivo?.code === 'MDVAL' &&
          devuelto === sol &&
          f.estado === 'rechazada' &&
          f.motivo_rechazo !== null &&
          f.decisor_id === U.tecnico &&
          f.fecha_decision !== null &&
          f.documento_generado === null &&
          f.motivo === MOTIVO_LARGO &&
          s === 40 &&
          bloqueado === false &&
          !!acta,
        detalle:
          `Rechazar sin motivo: ${eSinMotivo?.code ?? 'sin error'} (MDVAL). Con motivo, la solicitud ` +
          `quedo ${f.estado}, con su motivo de rechazo, el decisor y la marca del servidor, sin ` +
          `documento generado y CONSERVANDO el motivo original de quien solicito. El saldo no cambio: ` +
          `${s} (40). El lote quedo libre (${bloqueado}) y el despacho ${acta} procedio.`,
      };
    },
  );

  // M09-10. LA BAJA DESDE CUARENTENA SIGUE EL MISMO TRAMITE Y DESCUENTA DEL ALMACEN DE CUARENTENA
  //         (decision D8, cierra el asunto P37). Lo que se vigila es que no exista ninguna via
  //         especial: la misma funcion, la misma aprobacion de otra persona, y el descuento en el
  //         almacen donde la existencia estaba retenida y no en el general.
  await prueba(
    cli,
    'M09-10. La baja solicitada desde cuarentena sigue el mismo tramite y descuenta del almacen de cuarentena',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-J1', '03', 25, '2028-05-01');
      await sembrarStock(cli, prod, 'M09-J1', '01', 15, '2028-05-01');

      await comoUsuario(cli, U.aux);
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-J1',
            almacen_codigo: '03',
            cantidad: 25,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      await comoUsuario(cli, U.tecnico);
      const doc = (
        await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
          sol,
          JSON.stringify({ aprobar: true }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      const s03 = await saldo(cli, prod, 'M09-J1', '03');
      const s01 = await saldo(cli, prod, 'M09-J1', '01');
      const mov = (
        await cli.query(
          `select almacen_codigo, clase, signo, cantidad
             from movimiento_kardex where documento_consecutivo = $1`,
          [doc],
        )
      ).rows[0];
      const tipo = (
        await cli.query('select tipo from documento where consecutivo = $1', [doc])
      ).rows[0].tipo;
      // El lote retenido dejo de aparecer en cuarentena, porque la cuarentena NO es estado
      // almacenado: es la existencia cuyo almacen es de tipo cuarentena (decision D1 del Paso 13).
      const enCuarentena = (
        await cli.query(
          `select count(*)::int as n from vw_cuarentena
            where producto_codigo = $1 and lote = 'M09-J1'`,
          [prod],
        )
      ).rows[0].n;

      return {
        ok:
          !!doc &&
          tipo === 'baja' &&
          mov?.almacen_codigo === '03' &&
          mov?.clase === 'baja' &&
          mov?.signo === 'salida' &&
          Number(mov?.cantidad) === 25 &&
          s03 === 0 &&
          s01 === 15 &&
          enCuarentena === 0,
        detalle:
          `La solicitud ${sol} sobre el almacen de cuarentena se aprobo por la misma via y genero el ` +
          `documento ${doc} de tipo ${tipo}, con el movimiento en el almacen ${mov?.almacen_codigo}. El ` +
          `saldo de cuarentena quedo en ${s03} (0) y el del general NO se toco: ${s01} (15). El lote ya ` +
          `no figura en vw_cuarentena (${enCuarentena} filas).`,
      };
    },
  );

  // M09-11. EL AJUSTE DE UNA TOMA DE INVENTARIO NO REQUIERE APROBACION Y NO CREA SOLICITUD (ficha
  //         M09, "Excepcion"). La prueba existente de la toma comprueba que el saldo se ajusta;
  //         esta comprueba lo OTRO, que es lo propio de este modulo: que ese ajuste no paso por el
  //         tramite de aprobacion dual y que su documento es de tipo toma_inventario y no de tipo
  //         ajuste, que es lo que lo distingue en el kardex de un ajuste aprobado.
  await prueba(
    cli,
    'M09-11. Un ajuste de toma de inventario no requiere aprobacion y no crea solicitud',
    async () => {
      await sembrarUsuarios(cli);
      const almM09 = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-K1', almM09, 100, '2028-05-01');

      // ADAPTADA EN EL PASO 15, conservando todas sus afirmaciones: la toma se crea invocando la
      // funcion porque las tablas ya no admiten escritura directa, y el grabado recibe el
      // identificador interno de la toma. El almacen es aislado porque la fotografia abarca el
      // almacen completo (restriccion 6 del banco).
      await comoUsuario(cli, U.lider);
      const tomaM09 = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: almM09 }),
        ])
      ).rows[0].t;
      const lineaM09 = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [
          tomaM09,
        ])
      ).rows[0].id;
      await cli.query('select public.registrar_conteo_toma($1, $2)', [lineaM09, 88]);
      const doc = (
        await cli.query('select public.grabar_toma_inventario($1) as c', [tomaM09])
      ).rows[0].c;
      await comoPostgres(cli);

      const s = await saldo(cli, prod, 'M09-K1', almM09);
      const cab = (
        await cli.query('select tipo, estado from documento where consecutivo = $1', [
          doc,
        ])
      ).rows[0];
      const mov = (
        await cli.query(
          'select clase, signo, cantidad from movimiento_kardex where documento_consecutivo = $1',
          [doc],
        )
      ).rows;
      const solicitudes = (
        await cli.query(
          'select count(*)::int as n from solicitud_aprobacion where producto_codigo = $1',
          [prod],
        )
      ).rows[0].n;

      return {
        ok:
          !!doc &&
          cab?.tipo === 'toma_inventario' &&
          mov.length === 1 &&
          mov[0].clase === 'ajuste' &&
          mov[0].signo === 'salida' &&
          Number(mov[0].cantidad) === 12 &&
          s === 88 &&
          solicitudes === 0,
        detalle:
          `El cierre de la toma genero el documento ${doc} de tipo ${cab?.tipo} -no de tipo ajuste, que ` +
          `es lo que lo distingue en el kardex de un ajuste aprobado- con un movimiento de clase ` +
          `${mov[0]?.clase} y signo ${mov[0]?.signo} por ${mov[0]?.cantidad}, y el saldo quedo en ${s} ` +
          `(88). Se crearon ${solicitudes} solicitudes de aprobacion (se esperaba 0): el conteo firmado ` +
          `es el soporte y no hace falta la aprobacion dual.`,
      };
    },
  );

  // M09-12. LA ANULACION CON MOVIMIENTO POSTERIOR SE RECHAZA Y EL MENSAJE NOMBRA EL OBSTACULO
  //         (regla R16, decision D9). La prueba R16 ya existente comprueba el codigo; esta
  //         comprueba el MENSAJE, que es lo que la decision D9 agrega: tiene que nombrar el lote,
  //         el documento posterior concreto y la alternativa del ajuste con aprobacion. Un mensaje
  //         que solo dice "no se puede anular" obliga al operario a adivinar por que.
  await prueba(
    cli,
    'M09-12. Anular con movimiento posterior: MDR16 nombrando el lote, el documento posterior y la alternativa',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const rsId = await crearRegistroAislado(cli, prod);

      await comoUsuario(cli, U.lider);
      const recepcion = (
        await cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M09-12' }),
          JSON.stringify([
            {
              producto_codigo: prod,
              lote: 'M09-L1',
              fecha_vencimiento: '2028-05-01',
              cantidad_recibida: 40,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: rsId,
            },
          ]),
        ])
      ).rows[0].c;
      const acta = (
        await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M09-L1', cantidad: 5 }]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      const e = await esperarFallo(
        cli,
        () =>
          cli.query('select public.anular_documento($1,$2::jsonb)', [
            recepcion,
            JSON.stringify({
              justificacion: 'Intento de anulacion con movimiento posterior.',
            }),
          ]),
        (c) => comoUsuario(c, U.super),
      );
      await comoPostgres(cli);

      const mensaje = String(e?.message ?? '');
      const estado = (
        await cli.query('select estado from documento where consecutivo = $1', [
          recepcion,
        ])
      ).rows[0].estado;

      return {
        ok:
          e?.code === 'MDR16' &&
          mensaje.includes('M09-L1') &&
          mensaje.includes(acta) &&
          mensaje.toLowerCase().includes('ajuste') &&
          estado === 'cerrada',
        detalle:
          `La anulacion de ${recepcion} fue rechazada con ${e?.code ?? 'sin error'} y el mensaje nombra ` +
          `el lote M09-L1, el documento posterior ${acta} y la alternativa del ajuste con aprobacion. El ` +
          `documento original sigue en estado ${estado}: el rechazo no lo dejo a medias.`,
      };
    },
  );

  // M09-13. EL PLAZO DE ANULACION SIGUE AL PARAMETRO, Y EL MENSAJE DICE LOS DIAS Y EL PLAZO
  //         (decision D9). Dos afirmaciones: con el plazo por omision un documento de hace cuarenta
  //         dias se rechaza nombrando las dos cifras, y al SUBIR el parametro el mismo documento se
  //         puede anular. La segunda es la que demuestra que el plazo es configuracion y no una
  //         cifra del codigo.
  await prueba(
    cli,
    'M09-13. Anular fuera de plazo: MDR16 nombrando los dias y el plazo, que sigue al parametro',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const rsId = await crearRegistroAislado(cli, prod);

      await comoUsuario(cli, U.lider);
      const recepcion = (
        await cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M09-13' }),
          JSON.stringify([
            {
              producto_codigo: prod,
              lote: 'M09-M1',
              fecha_vencimiento: '2028-05-01',
              cantidad_recibida: 30,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: rsId,
            },
          ]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      // Se envejece el documento cuarenta dias. Se escribe como postgres porque el objeto de la
      // prueba es el plazo y no la via por la que la fecha llego a ser esa.
      await cli.query(
        `update documento set fecha_registro = now() - interval '40 days' where consecutivo = $1`,
        [recepcion],
      );
      await cli.query(
        `insert into parametro (clave, valor, tipo, descripcion)
         values ('plazo_anulacion_dias', '30', 'entero', 'Plazo de prueba')
         on conflict (clave) do update set valor = excluded.valor`,
      );

      const e = await esperarFallo(
        cli,
        () =>
          cli.query('select public.anular_documento($1,$2::jsonb)', [
            recepcion,
            JSON.stringify({ justificacion: 'Intento fuera de plazo.' }),
          ]),
        (c) => comoUsuario(c, U.super),
      );
      const mensaje = String(e?.message ?? '');

      // Se sube el plazo por encima de los dias transcurridos: el MISMO documento ya se puede anular.
      await cli.query(
        `update parametro set valor = '60' where clave = 'plazo_anulacion_dias'`,
      );
      await comoUsuario(cli, U.super);
      const anulacion = (
        await cli.query('select public.anular_documento($1,$2::jsonb) as c', [
          recepcion,
          JSON.stringify({ justificacion: 'Procede con el plazo ampliado.' }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const s = await saldo(cli, prod, 'M09-M1', '01');

      return {
        ok:
          e?.code === 'MDR16' &&
          // Se buscan las FRASES y no los digitos: un '40' suelto podria venir del consecutivo del
          // documento, que viaja en el mismo mensaje, y la prueba pasaria sin comprobar nada.
          mensaje.includes('hace 40 días') &&
          mensaje.includes('es de 30 días calendario') &&
          !!anulacion &&
          s === 0,
        detalle:
          `Con el plazo en 30 dias, anular un documento de hace 40 fue rechazado con ` +
          `${e?.code ?? 'sin error'} y el mensaje nombra las DOS cifras (40 transcurridos y 30 de ` +
          `plazo). Subido el parametro a 60, el MISMO documento se anulo (${anulacion}) y el saldo ` +
          `volvio a ${s} (0): el plazo es configuracion y no una cifra del codigo.`,
      };
    },
  );

  // M09-14 a M09-19. LA ANULACION ES GENERICA POR TIPO DE DOCUMENTO (decision D6). Son seis pruebas
  // y no una, porque la exigencia de la orden de etapa es una prueba por cada tipo de documento que
  // escribe movimientos. Las seis comprueban lo mismo, que es lo que define una anulacion bien
  // hecha: los movimientos de reversion correctos, el saldo de vuelta al estado anterior, los
  // movimientos ORIGINALES todavia en el kardex (regla innegociable 5) y anula_consecutivo apuntando
  // al documento original (asunto P28). El ayudante de abajo evita repetir esas cuatro
  // comprobaciones seis veces, de modo que ninguna de las seis pueda quedarse sin una de ellas.
  async function comprobarAnulacion(
    nombre,
    prod,
    lote,
    almacenes,
    documento,
    saldosAntes,
  ) {
    await comoUsuario(cli, U.super);
    const anulacion = (
      await cli.query('select public.anular_documento($1,$2::jsonb) as c', [
        documento,
        JSON.stringify({ justificacion: `Anulacion de prueba de ${nombre}.` }),
      ])
    ).rows[0].c;
    await comoPostgres(cli);

    const originales = (
      await cli.query(
        'select count(*)::int as n from movimiento_kardex where documento_consecutivo = $1',
        [documento],
      )
    ).rows[0].n;
    const reversiones = (
      await cli.query(
        `select signo, cantidad, almacen_codigo, clase
           from movimiento_kardex where documento_consecutivo = $1 order by id`,
        [anulacion],
      )
    ).rows;
    const cab = (
      await cli.query(
        'select tipo, anula_consecutivo, justificacion from documento where consecutivo = $1',
        [anulacion],
      )
    ).rows[0];
    const estadoOriginal = (
      await cli.query('select estado from documento where consecutivo = $1', [documento])
    ).rows[0].estado;

    const saldosDespues = {};
    for (const alm of almacenes) {
      saldosDespues[alm] = await saldo(cli, prod, lote, alm);
    }
    const saldosVolvieron = almacenes.every((a) => saldosDespues[a] === saldosAntes[a]);

    return {
      anulacion,
      originales,
      reversiones,
      cab,
      estadoOriginal,
      saldosDespues,
      ok:
        !!anulacion &&
        originales > 0 &&
        reversiones.length === originales &&
        reversiones.every((m) => m.clase === 'reversion') &&
        cab?.tipo === 'anulacion' &&
        cab?.anula_consecutivo === documento &&
        !String(cab?.justificacion ?? '').startsWith('Anula el documento') &&
        estadoOriginal === 'anulada' &&
        saldosVolvieron,
    };
  }

  await prueba(
    cli,
    'M09-14. Anulacion de una RECEPCION: reversion, saldo y enlace',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const rsId = await crearRegistroAislado(cli, prod);
      const antes = { '01': await saldo(cli, prod, 'M09-N1', '01') };
      await comoUsuario(cli, U.lider);
      const doc = (
        await cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M09-14' }),
          JSON.stringify([
            {
              producto_codigo: prod,
              lote: 'M09-N1',
              fecha_vencimiento: '2028-05-01',
              cantidad_recibida: 40,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: rsId,
            },
          ]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const r = await comprobarAnulacion(
        'la recepcion',
        prod,
        'M09-N1',
        ['01'],
        doc,
        antes,
      );
      return {
        ok: r.ok && r.reversiones.length === 1 && r.reversiones[0].signo === 'salida',
        detalle:
          `Recepcion ${doc} anulada con ${r.anulacion}: ${r.originales} movimiento(s) original(es) ` +
          `siguen en el kardex y ${r.reversiones.length} de reversion con signo ` +
          `${r.reversiones[0]?.signo} (contrario a la entrada). El saldo volvio a ${r.saldosDespues['01']} ` +
          `(el que habia antes), el original quedo ${r.estadoOriginal}, anula_consecutivo apunta a ` +
          `${r.cab?.anula_consecutivo} y la justificacion ya NO lleva el prefijo de texto.`,
      };
    },
  );

  await prueba(
    cli,
    'M09-15. Anulacion de un ACTA DE ENTREGA: reversion, saldo y enlace',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-O1', '01', 50, '2028-05-01');
      const antes = { '01': await saldo(cli, prod, 'M09-O1', '01') };
      await comoUsuario(cli, U.lider);
      const doc = (
        await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M09-O1', cantidad: 12 }]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const r = await comprobarAnulacion(
        'el acta de entrega',
        prod,
        'M09-O1',
        ['01'],
        doc,
        antes,
      );
      return {
        ok: r.ok && r.reversiones.length === 1 && r.reversiones[0].signo === 'entrada',
        detalle:
          `Acta ${doc} anulada con ${r.anulacion}: ${r.reversiones.length} movimiento de reversion con ` +
          `signo ${r.reversiones[0]?.signo} (contrario a la salida), el saldo volvio a ` +
          `${r.saldosDespues['01']} (50), el original quedo ${r.estadoOriginal} y anula_consecutivo ` +
          `apunta a ${r.cab?.anula_consecutivo}.`,
      };
    },
  );

  await prueba(
    cli,
    'M09-16. Anulacion de un TRASLADO: dos movimientos inversos, saldo en los dos almacenes y enlace',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-P1', '01', 60, '2028-05-01');
      const antes = {
        '01': await saldo(cli, prod, 'M09-P1', '01'),
        '02': await saldo(cli, prod, 'M09-P1', '02'),
      };
      await comoUsuario(cli, U.lider);
      const doc = (
        await cli.query('select public.registrar_traslado($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_origen: '01', almacen_destino: '02' }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M09-P1', cantidad: 25 }]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const r = await comprobarAnulacion(
        'el traslado',
        prod,
        'M09-P1',
        ['01', '02'],
        doc,
        antes,
      );
      const signos = r.reversiones
        .map((m) => `${m.almacen_codigo}:${m.signo}`)
        .join(', ');
      return {
        // LA REVERSION DE UN TRASLADO SON DOS MOVIMIENTOS, y es el caso que mas facilmente se
        // escaparia a una anulacion escrita por tipo: hay que deshacer la salida del origen Y la
        // entrada al destino, o el saldo queda cuadrado en un almacen y descuadrado en el otro.
        ok: r.ok && r.reversiones.length === 2,
        detalle:
          `Traslado ${doc} anulado con ${r.anulacion}: ${r.originales} movimientos originales y ` +
          `${r.reversiones.length} de reversion (${signos}). Los saldos volvieron a ` +
          `${r.saldosDespues['01']} en el 01 y ${r.saldosDespues['02']} en el 02 (60 y 0), el original ` +
          `quedo ${r.estadoOriginal} y anula_consecutivo apunta a ${r.cab?.anula_consecutivo}.`,
      };
    },
  );

  await prueba(
    cli,
    'M09-17. Anulacion de una DEVOLUCION al proveedor: reversion, saldo y enlace',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-Q1', '03', 30, '2028-05-01');
      const antes = { '03': await saldo(cli, prod, 'M09-Q1', '03') };
      const prov = (
        await cli.query(
          `insert into proveedor
             (razon_social, tipo_identificacion, numero_identificacion, estado_vigencia)
           values ('Proveedor M09-17 de prueba','NIT','900555666','aprobado')
           returning id`,
        )
      ).rows[0].id;
      await comoUsuario(cli, U.tecnico);
      const doc = (
        await cli.query(
          'select public.registrar_devolucion_proveedor($1::jsonb,$2::jsonb) as c',
          [
            JSON.stringify({
              almacen_origen: '03',
              proveedor_id: prov,
              justificacion: MOTIVO_LARGO,
            }),
            JSON.stringify([{ producto_codigo: prod, lote: 'M09-Q1', cantidad: 10 }]),
          ],
        )
      ).rows[0].c;
      await comoPostgres(cli);
      const r = await comprobarAnulacion(
        'la devolucion',
        prod,
        'M09-Q1',
        ['03'],
        doc,
        antes,
      );
      return {
        ok: r.ok && r.reversiones.length === 1 && r.reversiones[0].signo === 'entrada',
        detalle:
          `Devolucion ${doc} anulada con ${r.anulacion}: ${r.reversiones.length} movimiento de ` +
          `reversion con signo ${r.reversiones[0]?.signo} (contrario a la salida), el saldo de ` +
          `cuarentena volvio a ${r.saldosDespues['03']} (30), el original quedo ${r.estadoOriginal} y ` +
          `anula_consecutivo apunta a ${r.cab?.anula_consecutivo}.`,
      };
    },
  );

  await prueba(
    cli,
    'M09-18. Anulacion de una BAJA aprobada: reversion, saldo y enlace',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-R1', '01', 45, '2028-05-01');
      const antes = { '01': await saldo(cli, prod, 'M09-R1', '01') };
      await comoUsuario(cli, U.aux);
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-R1',
            almacen_codigo: '01',
            cantidad: 15,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      await comoUsuario(cli, U.tecnico);
      const doc = (
        await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
          sol,
          JSON.stringify({ aprobar: true }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const r = await comprobarAnulacion('la baja', prod, 'M09-R1', ['01'], doc, antes);
      // La solicitud aprobada NO se deshace: sigue archivada apuntando al documento de baja, que ahora
      // esta anulado. La historia del tramite permanece completa (regla innegociable 5).
      const solTrasAnular = (
        await cli.query(
          'select estado, documento_generado from solicitud_aprobacion where consecutivo = $1',
          [sol],
        )
      ).rows[0];
      return {
        ok:
          r.ok &&
          r.reversiones.length === 1 &&
          r.reversiones[0].signo === 'entrada' &&
          solTrasAnular.estado === 'aprobada' &&
          solTrasAnular.documento_generado === doc,
        detalle:
          `Baja ${doc} (de la solicitud ${sol}) anulada con ${r.anulacion}: reversion con signo ` +
          `${r.reversiones[0]?.signo}, el saldo volvio a ${r.saldosDespues['01']} (45) y el original ` +
          `quedo ${r.estadoOriginal}. La solicitud sigue ${solTrasAnular.estado} apuntando a ` +
          `${solTrasAnular.documento_generado}: la historia del tramite no se deshace.`,
      };
    },
  );

  await prueba(
    cli,
    'M09-19. Anulacion de un AJUSTE de entrada aprobado: reversion, saldo y enlace',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-S1', '01', 20, '2028-05-01');
      const antes = { '01': await saldo(cli, prod, 'M09-S1', '01') };
      await comoUsuario(cli, U.aux);
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'ajuste',
            producto_codigo: prod,
            lote: 'M09-S1',
            almacen_codigo: '01',
            cantidad: 8,
            sentido: 'entrada',
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      await comoUsuario(cli, U.tecnico);
      const doc = (
        await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
          sol,
          JSON.stringify({ aprobar: true }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const r = await comprobarAnulacion('el ajuste', prod, 'M09-S1', ['01'], doc, antes);
      return {
        // Un ajuste de ENTRADA se revierte con una SALIDA. Si la anulacion invirtiera el signo por
        // tipo de documento en lugar de por movimiento, aqui sumaria dos veces.
        ok: r.ok && r.reversiones.length === 1 && r.reversiones[0].signo === 'salida',
        detalle:
          `Ajuste de entrada ${doc} anulado con ${r.anulacion}: reversion con signo ` +
          `${r.reversiones[0]?.signo} (SALIDA, contraria a la entrada que sumo), el saldo volvio a ` +
          `${r.saldosDespues['01']} (20) y el original quedo ${r.estadoOriginal}.`,
      };
    },
  );

  // M09-20. SOLO EL SUPERADMINISTRADOR ANULA. El lider y el auxiliar no tienen documentos/anular, y
  //         tampoco el responsable tecnico, que si decide solicitudes: son dos facultades distintas.
  await prueba(
    cli,
    'M09-20. Lider, auxiliar y responsable tecnico no pueden anular un documento (MDPER)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-T1', '01', 30, '2028-05-01');
      await comoUsuario(cli, U.lider);
      const doc = (
        await cli.query('select public.registrar_salida($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_origen: '01', area_id: AREA_PRUEBA }),
          JSON.stringify([{ producto_codigo: prod, lote: 'M09-T1', cantidad: 5 }]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      const intentar = (usuario) =>
        esperarFallo(
          cli,
          () =>
            cli.query('select public.anular_documento($1,$2::jsonb)', [
              doc,
              JSON.stringify({ justificacion: 'Intento sin la facultad de anular.' }),
            ]),
          (c) => comoUsuario(c, usuario),
        );

      const eAux = await intentar(U.aux);
      const eLider = await intentar(U.lider);
      const eTecnico = await intentar(U.tecnico);

      // Control positivo: el superadministrador SI puede, de modo que el rechazo anterior es por la
      // facultad y no porque el documento no se pudiera anular.
      await comoUsuario(cli, U.super);
      const anulacion = (
        await cli.query('select public.anular_documento($1,$2::jsonb) as c', [
          doc,
          JSON.stringify({ justificacion: 'Anulacion por quien si tiene la facultad.' }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      return {
        ok:
          eAux?.code === 'MDPER' &&
          eLider?.code === 'MDPER' &&
          eTecnico?.code === 'MDPER' &&
          !!anulacion,
        detalle:
          `Auxiliar ${eAux?.code ?? 'sin error'}, lider ${eLider?.code ?? 'sin error'} y responsable ` +
          `tecnico ${eTecnico?.code ?? 'sin error'} (MDPER en los tres): decidir solicitudes y anular ` +
          `documentos son dos facultades distintas. El superadministrador anulo el mismo documento ` +
          `(${anulacion}), de modo que el rechazo fue por la facultad y no por el documento.`,
      };
    },
  );

  // M09-21. LA TABLA DE SOLICITUDES ESTA CERRADA A ESCRITURA DIRECTA, Y SU LECTURA RECORTA LO AJENO.
  //         Dos mitades de la misma invariante (numeral critico 4 y politica
  //         solicitud_aprobacion_lectura):
  //           - las CUATRO operaciones de escritura directa se rechazan, para todo rol de la API;
  //           - un usuario ve las solicitudes que creo y NO las de otro, mientras quien tiene
  //             solicitudes/decidir las ve todas, que es lo que la bandeja necesita.
  await prueba(
    cli,
    'M09-21. Escritura directa en solicitud_aprobacion rechazada en las cuatro operaciones; cada quien ve lo suyo',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-U1', '01', 30, '2028-05-01');
      await sembrarStock(cli, prod, 'M09-U2', '02', 30, '2028-05-01');

      // Dos solicitudes de dos usuarios distintos. U.ajeno es auxiliar y esta asignado solo al 02.
      await comoUsuario(cli, U.aux);
      const solDelAux = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-U1',
            almacen_codigo: '01',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      await comoUsuario(cli, U.ajeno);
      const solDelAjeno = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-U2',
            almacen_codigo: '02',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      // Las cuatro escrituras directas, con el rol de la aplicacion.
      const fallos = {};
      fallos.insertar = await esperarFallo(
        cli,
        () =>
          cli.query(
            `insert into solicitud_aprobacion
               (consecutivo, tipo, producto_codigo, lote, almacen_codigo, cantidad, motivo, estado)
             values ('SB-DIRECTA-M09','baja_deterioro',$1,'M09-U1','01',1,$2,'pendiente')`,
            [prod, MOTIVO_LARGO],
          ),
        (c) => comoUsuario(c, U.lider),
      );
      fallos.actualizar = await esperarFallo(
        cli,
        () =>
          cli.query(
            `update solicitud_aprobacion set estado = 'aprobada' where consecutivo = $1`,
            [solDelAux],
          ),
        (c) => comoUsuario(c, U.lider),
      );
      fallos.borrar = await esperarFallo(
        cli,
        () =>
          cli.query('delete from solicitud_aprobacion where consecutivo = $1', [
            solDelAux,
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      // La CUARTA operacion es la lectura, que SI esta concedida pero recortada por la politica: lo
      // que se comprueba es el recorte, no una negacion.
      await comoUsuario(cli, U.aux);
      const veElAux = (
        await cli.query(
          'select count(*)::int as n from solicitud_aprobacion where consecutivo in ($1,$2)',
          [solDelAux, solDelAjeno],
        )
      ).rows[0].n;
      const propiaDelAux = (
        await cli.query(
          'select count(*)::int as n from solicitud_aprobacion where consecutivo = $1',
          [solDelAux],
        )
      ).rows[0].n;
      await comoPostgres(cli);
      await comoUsuario(cli, U.tecnico);
      const veElTecnico = (
        await cli.query(
          'select count(*)::int as n from solicitud_aprobacion where consecutivo in ($1,$2)',
          [solDelAux, solDelAjeno],
        )
      ).rows[0].n;
      // Y la vista de la bandeja hereda ese recorte, porque es security_invoker.
      const veLaVista = (
        await cli.query(
          'select count(*)::int as n from vw_solicitud_aprobacion where consecutivo in ($1,$2)',
          [solDelAux, solDelAjeno],
        )
      ).rows[0].n;
      await comoPostgres(cli);

      // SE EXIGE EL CODIGO 42501 (sin privilegio) y no solo que la sentencia fallara: un error de
      // sintaxis o de nombre de columna tambien 'falla', y la prueba habria pasado en verde sin
      // demostrar que la barrera existe.
      const noRechazadas = Object.keys(fallos).filter(
        (k) => fallos[k] === null || fallos[k]?.code !== '42501',
      );
      const codigos = Object.keys(fallos)
        .map((k) => `${k}=${fallos[k]?.code ?? 'SIN ERROR'}`)
        .join(', ');

      return {
        ok:
          noRechazadas.length === 0 &&
          propiaDelAux === 1 &&
          veElAux === 1 &&
          veElTecnico === 2 &&
          veLaVista === 2,
        detalle:
          `Insercion, actualizacion y eliminacion directas rechazadas (${codigos}). Lectura: el ` +
          `auxiliar ve ${veElAux} de las 2 solicitudes (la suya, ${propiaDelAux}) y NO la de otro ` +
          `usuario; quien tiene solicitudes/decidir ve ${veElTecnico} (las dos), y la vista ` +
          `vw_solicitud_aprobacion hereda el mismo recorte (${veLaVista}) porque es security_invoker.` +
          (noRechazadas.length > 0
            ? ` NO fueron rechazadas con 42501: ${noRechazadas.join(', ')}.`
            : ''),
      };
    },
  );

  // M09-22. EL SENTIDO DEL AJUSTE ES UNA BARRERA DEL MODELO DE DATOS, NO DE LA FUNCION (decision D2,
  //         migracion 0036). Se escribe como DUENO de la tabla, por fuera de toda funcion de grabado
  //         y sin restriccion de privilegio, de modo que lo que rechaza es la restriccion
  //         ck_solicitud_sentido_por_tipo y no el cierre de escritura. Tres casos: un ajuste sin
  //         sentido, una baja CON sentido y un sentido fuera de los dos valores admitidos. El cuarto
  //         es el control positivo: el ajuste con su sentido SI se escribe.
  await prueba(
    cli,
    'M09-22. La restriccion de la base impone el sentido del ajuste y lo prohibe en la baja (23514)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);

      const escribir = (consecutivo, tipo, sentido) =>
        cli.query(
          `insert into solicitud_aprobacion
             (consecutivo, tipo, producto_codigo, lote, almacen_codigo, cantidad, sentido, motivo, estado)
           values ($1,$2::tipo_solicitud_aprobacion,$3,'M09-V1','01',5,$4,$5,'pendiente')`,
          [consecutivo, tipo, prod, sentido, MOTIVO_LARGO],
        );

      const eAjusteSinSentido = await esperarFallo(cli, () =>
        escribir('SB-M09-V-1', 'ajuste', null),
      );
      const eBajaConSentido = await esperarFallo(cli, () =>
        escribir('SB-M09-V-2', 'baja_deterioro', 'salida'),
      );
      const eSentidoInvalido = await esperarFallo(cli, () =>
        escribir('SB-M09-V-3', 'ajuste', 'lateral'),
      );
      // Control positivo, como dueno: el ajuste con su sentido se escribe sin problema.
      await escribir('SB-M09-V-4', 'ajuste', 'entrada');
      const escrita = (
        await cli.query(
          "select sentido from solicitud_aprobacion where consecutivo = 'SB-M09-V-4'",
        )
      ).rows[0].sentido;

      return {
        ok:
          eAjusteSinSentido?.code === '23514' &&
          eBajaConSentido?.code === '23514' &&
          eSentidoInvalido?.code === '23514' &&
          escrita === 'entrada',
        detalle:
          `Escribiendo como DUENO de la tabla, por fuera de toda funcion: ajuste sin sentido ` +
          `${eAjusteSinSentido?.code ?? 'sin error'}, baja con sentido ` +
          `${eBajaConSentido?.code ?? 'sin error'} y sentido invalido ` +
          `${eSentidoInvalido?.code ?? 'sin error'} (23514, violacion de restriccion, en los tres). El ` +
          `ajuste con sentido valido si se escribio y quedo en "${escrita}": la barrera esta en el ` +
          `modelo de datos y no solo en la funcion de grabado.`,
      };
    },
  );

  // M09-23. LA VISTA DE LA BANDEJA NO INVENTA NINGUNA CIFRA. Dos comprobaciones:
  //           - el saldo que muestra es EL MISMO de vw_saldo y de saldo_de, no una tercera suma
  //             (regla innegociable 7, asunto P29). Es la misma estrategia de vigilancia de M06-3;
  //           - los minutos en espera los calcula la BASE contra su reloj (decision D10): se
  //             comprueba sobre una solicitud ENVEJECIDA de forma controlada, de modo que la
  //             afirmacion sea cierta a cualquier hora a la que se corra el banco.
  await prueba(
    cli,
    'M09-23. vw_solicitud_aprobacion toma el saldo de vw_saldo y calcula la espera con el reloj del servidor',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-W1', '01', 70, '2028-05-01');
      await comoUsuario(cli, U.aux);
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-W1',
            almacen_codigo: '01',
            cantidad: 12,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      // Se envejece la solicitud exactamente tres horas, de modo que la espera esperada sea un
      // numero conocido sin depender de la hora de ejecucion.
      await cli.query(
        `update solicitud_aprobacion set fecha_solicitud = now() - interval '3 hours'
          where consecutivo = $1`,
        [sol],
      );

      const f = (
        await cli.query(
          `select v.cantidad, v.sentido_efectivo, v.saldo_actual, v.minutos_espera,
                  v.solicitante_nombre, v.producto_descripcion,
                  (select s.saldo from vw_saldo s
                    where s.producto_codigo = v.producto_codigo
                      and s.lote is not distinct from v.lote
                      and s.almacen_codigo = v.almacen_codigo
                    order by s.fecha_vencimiento asc nulls last limit 1) as saldo_de_la_vista,
                  public.saldo_de(v.producto_codigo, v.lote, v.almacen_codigo) as saldo_de_la_funcion
             from vw_solicitud_aprobacion v
            where v.consecutivo = $1`,
          [sol],
        )
      ).rows[0];

      // EL NOMBRE DE QUIEN SOLICITA SE LEE CON LA IDENTIDAD DEL RESPONSABLE TECNICO, que es el caso
      // que la funcion nombre_de_usuario existe para resolver: el tecnico NO es superadministrador y
      // la politica usuario_lectura no le deja leer la tabla usuario, de modo que sin esa funcion la
      // columna "Solicitada por" de su bandeja llegaria vacia en todas las filas. Leerlo como
      // postgres no demostraria nada, porque el dueno de la tabla no esta sujeto a la politica.
      await comoUsuario(cli, U.tecnico);
      const nombreParaElTecnico = (
        await cli.query(
          'select solicitante_nombre from vw_solicitud_aprobacion where consecutivo = $1',
          [sol],
        )
      ).rows[0]?.solicitante_nombre;
      // Y el control que demuestra que la via estrecha es estrecha: el mismo tecnico NO puede leer
      // la fila de ese usuario en la tabla usuario.
      const filasDeUsuario = (
        await cli.query('select count(*)::int as n from usuario where id = $1', [U.aux])
      ).rows[0].n;
      await comoPostgres(cli);

      const minutos = Number(f.minutos_espera);
      return {
        ok:
          Number(f.cantidad) === 12 &&
          f.sentido_efectivo === 'salida' &&
          Number(f.saldo_actual) === 70 &&
          Number(f.saldo_de_la_vista) === 70 &&
          Number(f.saldo_de_la_funcion) === 70 &&
          minutos >= 179 &&
          minutos <= 181 &&
          nombreParaElTecnico === 'Auxiliar de prueba' &&
          filasDeUsuario === 0,
        detalle:
          `La vista muestra cantidad ${f.cantidad} en magnitud positiva con sentido ` +
          `${f.sentido_efectivo}, y un saldo de ${f.saldo_actual} que COINCIDE con vw_saldo ` +
          `(${f.saldo_de_la_vista}) y con saldo_de (${f.saldo_de_la_funcion}): no es una tercera suma. ` +
          `Envejecida la solicitud tres horas, la espera que calculo la base es de ${minutos} minutos ` +
          `(se esperaban 180, con un minuto de tolerancia por el paso del reloj durante la prueba). Y ` +
          `el responsable tecnico, que NO es superadministrador, lee el nombre de quien solicita a ` +
          `traves de la vista ("${nombreParaElTecnico}") mientras la tabla usuario le devuelve ` +
          `${filasDeUsuario} filas de ese usuario: la via estrecha funciona y sigue siendo estrecha.`,
      };
    },
  );

  // Las cinco pruebas que siguen las agrego la auditoria de barreras de este mismo paso: cada una
  // cubre una barrera que existia en la base y que NINGUNA prueba demostraba. Una barrera sin prueba
  // se puede quitar sin que nada se ponga en rojo, que es la forma silenciosa de perder una regla.

  // M09-24. QUIEN NO PUEDE CREAR SOLICITUDES NO LAS CREA (MDPER). La barrera estaba escrita desde el
  //         Paso 4 y no habia prueba. El caso no es hipotetico: el responsable tecnico NO tiene
  //         solicitudes/crear en la matriz, y es deliberado -si la tuviera podria crear y aprobar su
  //         propia baja, que es exactamente lo que la aprobacion dual prohibe-, de modo que esta
  //         prueba vigila la mitad de esa decision que vive en el permiso.
  await prueba(
    cli,
    'M09-24. El responsable tecnico no puede CREAR una solicitud de baja o ajuste (MDPER)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-X1', '01', 30, '2028-05-01');

      const pedir = () =>
        cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-X1',
            almacen_codigo: '01',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ]);

      const eTecnico = await esperarFallo(cli, pedir, (c) => comoUsuario(c, U.tecnico));

      // Control positivo: el auxiliar, que SI tiene la facultad, crea la misma solicitud. Sin esto,
      // la prueba pasaria igual si la funcion estuviera rota y rechazara a todo el mundo.
      await comoUsuario(cli, U.aux);
      const creada = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-X1',
            almacen_codigo: '01',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      return {
        ok: eTecnico?.code === 'MDPER' && !!creada,
        detalle:
          `El responsable tecnico, que puede DECIDIR pero no crear, recibio ` +
          `${eTecnico?.code ?? 'sin error'} (MDPER) al intentar registrar la solicitud. El auxiliar, ` +
          `que si tiene la facultad, registro la misma solicitud (${creada}): el rechazo fue por el ` +
          `permiso y no por el dato. Esa separacion es la que impide que una sola persona cree y ` +
          `apruebe su propia baja.`,
      };
    },
  );

  // M09-25. EL SALDO SE COMPRUEBA YA AL SOLICITAR (MDR08, decision D5). Tres casos, porque son tres
  //         caminos distintos al mismo rechazo: pedir mas de lo que hay, pedir sobre un balde en
  //         cero y pedir un ajuste de SALIDA por encima del saldo. Sin esta prueba, quitar el bloque
  //         de validacion de la funcion no habria puesto nada en rojo: el banco solo comprobaba el
  //         MDR08 del momento de APROBAR.
  await prueba(
    cli,
    'M09-25. Solicitar por encima del saldo o sobre un balde en cero es rechazado (MDR08)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-Y1', '01', 20, '2028-05-01');

      const pedir = (datos) =>
        cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
          JSON.stringify({
            producto_codigo: prod,
            almacen_codigo: '01',
            motivo: MOTIVO_LARGO,
            ...datos,
          }),
        ]);

      // 1. Baja de 21 sobre un saldo de 20.
      const eBaja = await esperarFallo(
        cli,
        () => pedir({ tipo: 'baja_deterioro', lote: 'M09-Y1', cantidad: 21 }),
        (c) => comoUsuario(c, U.aux),
      );
      // 2. Ajuste de SALIDA de 21 sobre el mismo saldo de 20.
      const eAjuste = await esperarFallo(
        cli,
        () => pedir({ tipo: 'ajuste', lote: 'M09-Y1', cantidad: 21, sentido: 'salida' }),
        (c) => comoUsuario(c, U.aux),
      );
      // 3. Baja sobre un balde que existe en el kardex pero cuyo saldo quedo en CERO. Se construye
      //    de verdad -entrada y salida de la misma cantidad- para que el mensaje sea el de "no hay
      //    nada que retirar" y no el de un lote inexistente.
      await sembrarStock(cli, prod, 'M09-Y2', '01', 10, '2028-05-01');
      secuenciaDoc += 1;
      const docVaciado = `PRUEBA-M09-Y-VAC-${secuenciaDoc}`;
      await cli.query(
        `insert into documento (consecutivo, tipo, almacen_origen, estado, usuario_id)
         values ($1,'acta_entrega','01','cerrada',$2)`,
        [docVaciado, U.lider],
      );
      await cli.query(
        `insert into movimiento_kardex
           (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
            signo, cantidad, clase, usuario_id)
         values ($1,$2,'M09-Y2','2028-05-01','01','salida',10,'salida_consumo',$3)`,
        [docVaciado, prod, U.lider],
      );
      const eCero = await esperarFallo(
        cli,
        () => pedir({ tipo: 'baja_deterioro', lote: 'M09-Y2', cantidad: 1 }),
        (c) => comoUsuario(c, U.aux),
      );

      // Control positivo: la misma baja por el saldo exacto SI se admite.
      await comoUsuario(cli, U.aux);
      const exacta = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-Y1',
            almacen_codigo: '01',
            cantidad: 20,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const pendientes = (
        await cli.query(
          `select count(*)::int as n from solicitud_aprobacion
            where producto_codigo = $1 and estado = 'pendiente'`,
          [prod],
        )
      ).rows[0].n;

      return {
        ok:
          eBaja?.code === 'MDR08' &&
          eAjuste?.code === 'MDR08' &&
          eCero?.code === 'MDR08' &&
          !!exacta &&
          pendientes === 1,
        detalle:
          `Baja de 21 sobre saldo 20: ${eBaja?.code ?? 'sin error'}. Ajuste de salida de 21 sobre ` +
          `saldo 20: ${eAjuste?.code ?? 'sin error'}. Baja sobre un balde con saldo cero: ` +
          `${eCero?.code ?? 'sin error'} (MDR08 en los tres). La baja por el saldo EXACTO si se ` +
          `admitio (${exacta}) y quedo ${pendientes} solicitud pendiente: el rechazo es por el saldo ` +
          `y no por el tramite.`,
      };
    },
  );

  // M09-26. LA CANTIDAD TIENE QUE SER UN NUMERO DE VERDAD, Y LA BARRERA ES DE LA TABLA. Es la prueba
  //         del agujero mas grave que la auditoria de este paso encontro. El tipo numeric admite
  //         'NaN' e 'Infinity', y en su orden los dos son MAYORES que cualquier numero, de modo que
  //         la validacion `cantidad <= 0` los dejaba pasar. Un ajuste de ENTRADA no se mide despues
  //         contra el saldo, con lo cual un NaN llegaba al kardex -donde satisface `cantidad > 0`
  //         por la misma razon- y el saldo de ese balde quedaba en NaN PARA SIEMPRE, sin anulacion
  //         que lo pudiera reparar. Se comprueban las dos capas: el mensaje util de la funcion y la
  //         restriccion de la tabla, escribiendo como DUENO para que lo que rechace sea el modelo de
  //         datos y no el cierre de escritura.
  await prueba(
    cli,
    'M09-26. Cantidad cero, no numerica o no finita: rechazada por la funcion (MDVAL) y por la tabla (23514)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-Z1', '01', 50, '2028-05-01');

      const pedir = (cantidad, extra = {}) =>
        cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-Z1',
            almacen_codigo: '01',
            cantidad,
            motivo: MOTIVO_LARGO,
            ...extra,
          }),
        ]);

      const como = (c) => comoUsuario(c, U.aux);
      const eCero = await esperarFallo(cli, () => pedir(0), como);
      const eNegativa = await esperarFallo(cli, () => pedir(-5), como);
      const eTexto = await esperarFallo(cli, () => pedir('abc'), como);
      const eNaN = await esperarFallo(cli, () => pedir('NaN'), como);
      // El caso de verdad peligroso: NaN por la via del AJUSTE DE ENTRADA, que es la unica que no
      // se mide contra el saldo y por tanto la unica por la que llegaba al kardex.
      const eNaNEntrada = await esperarFallo(
        cli,
        () => pedir('NaN', { tipo: 'ajuste', sentido: 'entrada' }),
        como,
      );
      const eInfinito = await esperarFallo(
        cli,
        () => pedir('Infinity', { tipo: 'ajuste', sentido: 'entrada' }),
        como,
      );

      // Y la barrera del MODELO DE DATOS, escribiendo como dueno de la tabla, por fuera de toda
      // funcion de grabado: lo que rechaza aqui es ck_solicitud_cantidad_finita.
      const escribirDirecto = (consecutivo, cantidad) =>
        cli.query(
          `insert into solicitud_aprobacion
             (consecutivo, tipo, producto_codigo, lote, almacen_codigo, cantidad, motivo, estado)
           values ($1,'baja_deterioro',$2,'M09-Z1','01',$3,$4,'pendiente')`,
          [consecutivo, prod, cantidad, MOTIVO_LARGO],
        );
      const eTablaCero = await esperarFallo(cli, () => escribirDirecto('SB-M09-Z-1', 0));
      const eTablaNaN = await esperarFallo(cli, () =>
        escribirDirecto('SB-M09-Z-2', 'NaN'),
      );

      // El saldo del balde sigue siendo un numero utilizable, que es lo que todo esto protege.
      const s = await saldo(cli, prod, 'M09-Z1', '01');

      // CONTROL POSITIVO. MDVAL es el codigo generico del dato invalido, de modo que sin esto los
      // seis rechazos podrian venir de cualquier otra causa -un producto que no existe, un almacen
      // inactivo- y la prueba pasaria en verde sin comprobar nada de lo que dice. Con la MISMA
      // solicitud y una cantidad buena, la base acepta.
      await comoUsuario(cli, U.aux);
      const aceptada = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-Z1',
            almacen_codigo: '01',
            cantidad: 7,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      return {
        ok:
          eCero?.code === 'MDVAL' &&
          eNegativa?.code === 'MDVAL' &&
          eTexto?.code === 'MDVAL' &&
          eNaN?.code === 'MDVAL' &&
          // Los tres rechazos por valor NO FINITO traen ademas su mensaje propio, para que no
          // puedan confundirse con cualquier otro MDVAL del camino.
          String(eNaN?.message ?? '').includes('no es un numero utilizable') &&
          eNaNEntrada?.code === 'MDVAL' &&
          String(eNaNEntrada?.message ?? '').includes('no es un numero utilizable') &&
          eInfinito?.code === 'MDVAL' &&
          eTablaCero?.code === '23514' &&
          eTablaNaN?.code === '23514' &&
          s === 50 &&
          Number.isFinite(s) &&
          !!aceptada,
        detalle:
          `La funcion rechazo con MDVAL la cantidad cero (${eCero?.code ?? 'sin error'}), negativa ` +
          `(${eNegativa?.code ?? 'sin error'}), no numerica (${eTexto?.code ?? 'sin error'}), NaN ` +
          `(${eNaN?.code ?? 'sin error'}), NaN por la via del ajuste de entrada ` +
          `(${eNaNEntrada?.code ?? 'sin error'}) e Infinity (${eInfinito?.code ?? 'sin error'}), y ` +
          `los no finitos con su mensaje propio. La TABLA rechazo con 23514 la escritura directa del ` +
          `cero (${eTablaCero?.code ?? 'sin error'}) y del NaN (${eTablaNaN?.code ?? 'sin error'}), ` +
          `de modo que la barrera no depende de la funcion. La MISMA solicitud con una cantidad buena ` +
          `si se acepto (${aceptada}): los rechazos fueron por la cantidad y no por otra cosa. El ` +
          `saldo del balde sigue en ${s} y sigue siendo un numero utilizable.`,
      };
    },
  );

  // M09-27. UN AJUSTE DE ENTRADA CORRIGE UNA EXISTENCIA QUE EL SISTEMA YA CONOCE, NO LA CREA. Es la
  //         otra correccion de fondo que trajo la auditoria. Un ajuste de entrada no se mide contra
  //         el saldo, de modo que sin esta barrera se podia pedir -y aprobar- una entrada sobre un
  //         lote que NUNCA estuvo en ese almacen: la aprobacion lo creaba con vencimiento NULO y sin
  //         registro sanitario, eludiendo la regla innegociable 1 y, lo grave, la 3, porque el
  //         bloqueo por vencimiento solo alcanza a un lote con fecha conocida. Esta prueba cubre el
  //         rechazo al SOLICITAR -en sus dos formas, el lote nunca visto y el que existe en otro
  //         almacen- y el camino legitimo completo, solicitar y aprobar, sobre un balde con saldo
  //         cero. El rechazo en el momento de APROBAR, que es la segunda barrera y la que de verdad
  //         protege el kardex, lo demuestra la prueba M09-29.
  await prueba(
    cli,
    'M09-27. Ajuste de entrada: rechazado sobre un lote que no existe en ese almacen, admitido sobre un balde en cero',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M09-AA1', '01', 30, '2028-05-01');

      // 1. Lote que no existe en ningun almacen: rechazado al SOLICITAR.
      const eInexistente = await esperarFallo(
        cli,
        () =>
          cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
            JSON.stringify({
              tipo: 'ajuste',
              producto_codigo: prod,
              lote: 'M09-AA-NUNCA-VISTO',
              almacen_codigo: '01',
              cantidad: 10,
              sentido: 'entrada',
              motivo: MOTIVO_LARGO,
            }),
          ]),
        (c) => comoUsuario(c, U.aux),
      );

      // 2. Lote que existe en el almacen 01 pero NO en el 02: rechazado para el 02. Es el caso que
      //    de verdad se podia colar, porque el lote "existe" y parece legitimo.
      const eOtroAlmacen = await esperarFallo(
        cli,
        () =>
          cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
            JSON.stringify({
              tipo: 'ajuste',
              producto_codigo: prod,
              lote: 'M09-AA1',
              almacen_codigo: '02',
              cantidad: 10,
              sentido: 'entrada',
              motivo: MOTIVO_LARGO,
            }),
          ]),
        (c) => comoUsuario(c, U.aux),
      );

      // 3. CASO LEGITIMO QUE NO SE PUEDE ROMPER: un balde cuyo saldo el sistema tiene en CERO pero
      //    que si existe en el kardex. Es el uso normal del ajuste de entrada -aparecieron unidades
      //    de un lote que el sistema daba por agotado- y tiene que seguir funcionando.
      await sembrarStock(cli, prod, 'M09-AA2', '01', 8, '2028-05-01');
      secuenciaDoc += 1;
      const docVaciado = `PRUEBA-M09-AA-VAC-${secuenciaDoc}`;
      await cli.query(
        `insert into documento (consecutivo, tipo, almacen_origen, estado, usuario_id)
         values ($1,'acta_entrega','01','cerrada',$2)`,
        [docVaciado, U.lider],
      );
      await cli.query(
        `insert into movimiento_kardex
           (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
            signo, cantidad, clase, usuario_id)
         values ($1,$2,'M09-AA2','2028-05-01','01','salida',8,'salida_consumo',$3)`,
        [docVaciado, prod, U.lider],
      );
      const saldoEnCero = await saldo(cli, prod, 'M09-AA2', '01');

      await comoUsuario(cli, U.aux);
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'ajuste',
            producto_codigo: prod,
            lote: 'M09-AA2',
            almacen_codigo: '01',
            cantidad: 3,
            sentido: 'entrada',
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      await comoUsuario(cli, U.tecnico);
      const doc = (
        await cli.query('select public.decidir_solicitud($1,$2::jsonb) as c', [
          sol,
          JSON.stringify({ aprobar: true }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const saldoFinal = await saldo(cli, prod, 'M09-AA2', '01');
      // El movimiento hereda el vencimiento del lote, que es justamente el dato que la barrera
      // protege: una entrada sobre un lote conocido SI sabe cuando vence.
      const venc = (
        await cli.query(
          'select fecha_vencimiento from movimiento_kardex where documento_consecutivo = $1',
          [doc],
        )
      ).rows[0]?.fecha_vencimiento;

      return {
        ok:
          eInexistente?.code === 'MDVAL' &&
          eOtroAlmacen?.code === 'MDVAL' &&
          saldoEnCero === 0 &&
          !!doc &&
          saldoFinal === 3 &&
          venc !== null,
        detalle:
          `Ajuste de entrada sobre un lote nunca visto: ${eInexistente?.code ?? 'sin error'}. Sobre un ` +
          `lote que existe en el 01 pero no en el 02: ${eOtroAlmacen?.code ?? 'sin error'} (MDVAL en ` +
          `ambos). En cambio, sobre un balde que SI existe en el kardex y cuyo saldo estaba en ` +
          `${saldoEnCero}, la solicitud ${sol} se aprobo (${doc}), el saldo quedo en ${saldoFinal} y ` +
          `el movimiento heredo la fecha de vencimiento del lote: el caso legitimo del ajuste de ` +
          `entrada sigue funcionando y el que creaba inventario sin vencimiento quedo cerrado.`,
      };
    },
  );

  // M09-28. LOS RECHAZOS DE LA ANULACION QUE NO TENIAN PRUEBA. Cuatro, y el primero es el que la
  //         auditoria encontro como agujero y no solo como prueba faltante:
  //           - ANULAR UNA ANULACION. El documento de anulacion nace cerrado, de modo que cumplia
  //             todas las condiciones para ser anulado a su vez. El efecto no era "deshacer el
  //             deshacer": vencimiento_de_lote descarta a proposito los movimientos de documentos
  //             anulados y los de clase reversion, que son los unicos que quedarian en pie, de modo
  //             que la existencia volvia a vw_saldo SIN fecha de vencimiento. Y un lote sin fecha
  //             queda fuera del bloqueo por vencimiento: se podria despachar producto vencido,
  //             contra la regla innegociable 3.
  //           - anular un documento que no escribio movimientos (una orden de pedido cerrada);
  //           - anular dos veces el mismo documento, que ahora tiene su propio mensaje (decision D9);
  //           - anular sin justificacion escrita.
  //
  //         SE ANULA UNA RECEPCION Y NO UN ACTA DE ENTREGA, Y ESO ES LO QUE HACE EXIGENTE LA ULTIMA
  //         AFIRMACION. La primera version de esta prueba anulaba un acta de entrega y despues
  //         comprobaba que el vencimiento del lote siguiera conocido: eso pasaba en verde SIEMPRE,
  //         porque la fecha la sostenia la entrada original, que nadie habia anulado, y la
  //         afirmacion no comprobaba nada (lo detecto la segunda ronda de auditoria). Anulando la
  //         RECEPCION, que es el documento que TRAE la fecha, el balde queda sin existencia y sin
  //         fecha recuperable: ese es el estado coherente. Lo que la barrera impide es que la
  //         existencia VUELVA sin la fecha, y por eso la afirmacion final mira las dos cosas juntas:
  //         saldo cero y vencimiento nulo. Si anular la anulacion hubiera procedido, el saldo seria
  //         40 con el vencimiento todavia nulo y la prueba caeria.
  await prueba(
    cli,
    'M09-28. No se anula una anulacion, ni un documento sin movimientos, ni dos veces, ni sin justificacion',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const rsId = await crearRegistroAislado(cli, prod);

      await comoUsuario(cli, U.lider);
      const recepcion = (
        await cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M09-28' }),
          JSON.stringify([
            {
              producto_codigo: prod,
              lote: 'M09-AB1',
              fecha_vencimiento: '2028-05-01',
              cantidad_recibida: 40,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: rsId,
            },
          ]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const vencimientoAntes = (
        await cli.query('select public.vencimiento_de_lote($1,$2,$3) as v', [
          prod,
          'M09-AB1',
          '01',
        ])
      ).rows[0].v;

      // Sin justificacion: MDVAL.
      const eSinJustificacion = await esperarFallo(
        cli,
        () =>
          cli.query('select public.anular_documento($1,$2::jsonb)', [
            recepcion,
            JSON.stringify({ justificacion: '   ' }),
          ]),
        (c) => comoUsuario(c, U.super),
      );

      // La anulacion legitima, que es el control positivo de todo lo demas.
      await comoUsuario(cli, U.super);
      const anulacion = (
        await cli.query('select public.anular_documento($1,$2::jsonb) as c', [
          recepcion,
          JSON.stringify({
            justificacion: 'Recepcion registrada con un dato errado durante la prueba.',
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const saldoTrasAnular = await saldo(cli, prod, 'M09-AB1', '01');

      // Anular DOS VECES el mismo documento: ya esta anulado, y tiene su mensaje propio.
      const eDosVeces = await esperarFallo(
        cli,
        () =>
          cli.query('select public.anular_documento($1,$2::jsonb)', [
            recepcion,
            JSON.stringify({
              justificacion: 'Segundo intento sobre el mismo documento.',
            }),
          ]),
        (c) => comoUsuario(c, U.super),
      );

      // Anular LA ANULACION: el agujero que cierra esta prueba.
      const eAnularAnulacion = await esperarFallo(
        cli,
        () =>
          cli.query('select public.anular_documento($1,$2::jsonb)', [
            anulacion,
            JSON.stringify({ justificacion: 'Intento de deshacer la anulacion.' }),
          ]),
        (c) => comoUsuario(c, U.super),
      );

      // Un documento CERRADO que no escribio movimientos: una orden de pedido.
      secuenciaDoc += 1;
      const orden = `PRUEBA-M09-AB-OP-${secuenciaDoc}`;
      await cli.query(
        `insert into documento (consecutivo, tipo, estado, usuario_id)
         values ($1,'orden_pedido','cerrada',$2)`,
        [orden, U.lider],
      );
      const eSinMovimientos = await esperarFallo(
        cli,
        () =>
          cli.query('select public.anular_documento($1,$2::jsonb)', [
            orden,
            JSON.stringify({
              justificacion: 'Intento sobre un documento sin movimientos.',
            }),
          ]),
        (c) => comoUsuario(c, U.super),
      );
      await comoPostgres(cli);

      // El estado coherente tras anular la recepcion: sin existencia y sin fecha recuperable. Lo
      // que la barrera impide es que la existencia vuelva SIN la fecha (ver el encabezado).
      const saldoFinal = await saldo(cli, prod, 'M09-AB1', '01');
      const vencimientoFinal = (
        await cli.query('select public.vencimiento_de_lote($1,$2,$3) as v', [
          prod,
          'M09-AB1',
          '01',
        ])
      ).rows[0].v;

      // Los tres rechazos comparten el codigo MDR16, de modo que ademas se comprueba que cada uno
      // trae SU mensaje: sin eso, los tres podrian venir del mismo rechazo y la prueba no lo veria.
      const mensajeDosVeces = String(eDosVeces?.message ?? '');
      const mensajeAnulacion = String(eAnularAnulacion?.message ?? '');
      const mensajeSinMovimientos = String(eSinMovimientos?.message ?? '');

      return {
        ok:
          eSinJustificacion?.code === 'MDVAL' &&
          !!anulacion &&
          vencimientoAntes !== null &&
          saldoTrasAnular === 0 &&
          eDosVeces?.code === 'MDR16' &&
          mensajeDosVeces.includes('ya está anulado') &&
          eAnularAnulacion?.code === 'MDR16' &&
          mensajeAnulacion.includes('una anulación no se anula') &&
          eSinMovimientos?.code === 'MDR16' &&
          mensajeSinMovimientos.includes('no escribió ningún movimiento') &&
          saldoFinal === 0 &&
          vencimientoFinal === null,
        detalle:
          `Sin justificacion: ${eSinJustificacion?.code ?? 'sin error'} (MDVAL). La recepcion ` +
          `${recepcion}, cuyo lote vencia el ${vencimientoAntes}, se anulo (${anulacion}) y el saldo ` +
          `quedo en ${saldoTrasAnular}. Repetir la anulacion: ${eDosVeces?.code ?? 'sin error'} con su ` +
          `mensaje propio de "ya esta anulado". Anular LA ANULACION: ` +
          `${eAnularAnulacion?.code ?? 'sin error'} con su mensaje propio. Anular una orden de pedido ` +
          `cerrada sin movimientos: ${eSinMovimientos?.code ?? 'sin error'} con el suyo (MDR16 en los ` +
          `tres, y cada uno con SU texto). El balde quedo en el unico estado coherente, saldo ` +
          `${saldoFinal} y vencimiento ${vencimientoFinal}: si anular la anulacion hubiera procedido, ` +
          `la existencia habria vuelto a 40 con el vencimiento todavia nulo, fuera del bloqueo de la ` +
          `regla innegociable 3.`,
      };
    },
  );

  // M09-29. UN BALDE QUE SOLO CONSERVA MOVIMIENTOS DE UN DOCUMENTO ANULADO NO ES UN BALDE QUE EL
  //         SISTEMA CONOZCA. Es el hueco que la SEGUNDA ronda de auditoria encontro en la correccion
  //         de la primera, y el caso es el que de verdad ocurre en un almacen: se graba una
  //         recepcion con un dato errado y se corrige por anulacion, que es lo que la regla
  //         innegociable 5 obliga a hacer. Ese balde queda con saldo cero y con dos movimientos en
  //         el kardex -la entrada, cuyo documento esta anulado, y su reversion-, de modo que una
  //         comprobacion de "existe algun movimiento" lo daba por bueno. Pero vencimiento_de_lote
  //         descarta exactamente esos dos y devuelve NULO: aprobar una entrada sobre ese balde
  //         escribia existencia sin fecha de vencimiento, que es producto despachable para siempre
  //         aunque este vencido (regla innegociable 3).
  //
  //         SE COMPRUEBAN LOS DOS MOMENTOS, Y EL SEGUNDO HACE FALTA DE VERDAD: la solicitud se
  //         inserta como DUENO de la tabla para saltarse la barrera del momento de solicitar, y
  //         entonces se intenta APROBARLA. Sin esa segunda barrera, una solicitud creada antes de
  //         que el documento se anulara -o metida por cualquier via- se aprobaria sin problema.
  await prueba(
    cli,
    'M09-29. Ajuste de entrada sobre un balde cuyos movimientos son todos de un documento anulado: rechazado al solicitar y al aprobar',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const rsId = await crearRegistroAislado(cli, prod);

      // Recepcion y anulacion: el camino legitimo de corregir un dato errado.
      await comoUsuario(cli, U.lider);
      const recepcion = (
        await cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb) as c', [
          JSON.stringify({ almacen_destino: '01', numero_factura: 'F-M09-29' }),
          JSON.stringify([
            {
              producto_codigo: prod,
              lote: 'M09-AC1',
              fecha_vencimiento: '2028-05-01',
              cantidad_recibida: 25,
              cumple_administrativa: true,
              cumple_tecnica: true,
              registro_sanitario_id: rsId,
            },
          ]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      await comoUsuario(cli, U.super);
      const anulacion = (
        await cli.query('select public.anular_documento($1,$2::jsonb) as c', [
          recepcion,
          JSON.stringify({
            justificacion: 'Vencimiento digitado mal; se corrige por anulacion.',
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      // El estado de partida: hay movimientos en el kardex, pero NINGUNO vivo, y por tanto no hay
      // fecha de vencimiento recuperable. Es justo el estado que engañaba a la primera version de
      // la barrera.
      const movimientos = (
        await cli.query(
          `select count(*)::int as n from movimiento_kardex
            where producto_codigo = $1 and lote = 'M09-AC1' and almacen_codigo = '01'`,
          [prod],
        )
      ).rows[0].n;
      const vencimiento = (
        await cli.query('select public.vencimiento_de_lote($1,$2,$3) as v', [
          prod,
          'M09-AC1',
          '01',
        ])
      ).rows[0].v;

      // 1. Al SOLICITAR.
      const eSolicitar = await esperarFallo(
        cli,
        () =>
          cli.query('select public.solicitar_baja_o_ajuste($1::jsonb)', [
            JSON.stringify({
              tipo: 'ajuste',
              producto_codigo: prod,
              lote: 'M09-AC1',
              almacen_codigo: '01',
              cantidad: 25,
              sentido: 'entrada',
              motivo: MOTIVO_LARGO,
            }),
          ]),
        (c) => comoUsuario(c, U.aux),
      );

      // 2. Al APROBAR. La solicitud se mete como DUENO de la tabla, saltando la barrera anterior,
      //    para llegar al momento de escribir, que es el que de verdad protege el kardex.
      await cli.query(
        `insert into solicitud_aprobacion
           (consecutivo, tipo, producto_codigo, lote, almacen_codigo, cantidad, sentido, motivo,
            solicitante_id, estado, creado_por)
         values ('SA-M09-AC-1','ajuste',$1,'M09-AC1','01',25,'entrada',$2,$3,'pendiente',$3)`,
        [prod, MOTIVO_LARGO, U.aux],
      );
      const eAprobar = await esperarFallo(
        cli,
        () =>
          cli.query('select public.decidir_solicitud($1,$2::jsonb)', [
            'SA-M09-AC-1',
            JSON.stringify({ aprobar: true }),
          ]),
        (c) => comoUsuario(c, U.tecnico),
      );
      await comoPostgres(cli);

      const s = await saldo(cli, prod, 'M09-AC1', '01');
      const estadoSolicitud = (
        await cli.query(
          "select estado from solicitud_aprobacion where consecutivo = 'SA-M09-AC-1'",
        )
      ).rows[0].estado;

      return {
        ok:
          !!anulacion &&
          movimientos === 2 &&
          vencimiento === null &&
          eSolicitar?.code === 'MDVAL' &&
          eAprobar?.code === 'MDVAL' &&
          s === 0 &&
          estadoSolicitud === 'pendiente',
        detalle:
          `Tras anular la recepcion ${recepcion} (anulacion ${anulacion}), el balde conserva ` +
          `${movimientos} movimientos en el kardex -la entrada anulada y su reversion- y el ` +
          `vencimiento recuperable es ${vencimiento}. Con ese estado, el ajuste de entrada fue ` +
          `rechazado al SOLICITAR (${eSolicitar?.code ?? 'sin error'}) y, metiendo la solicitud a ` +
          `mano como dueno de la tabla para llegar al momento de escribir, tambien al APROBAR ` +
          `(${eAprobar?.code ?? 'sin error'}): MDVAL en los dos. El saldo sigue en ${s} y la ` +
          `solicitud quedo ${estadoSolicitud}. Sin esta barrera, la aprobacion habria escrito ` +
          `existencia sin fecha de vencimiento, que ningun bloqueo posterior puede detener.`,
      };
    },
  );

  // M09-30. UNA BAJA POR VENCIMIENTO EXIGE UN LOTE VENCIDO. Nace de un hallazgo del propietario en
  //         el recorrido manual del cierre: el formulario ofrecia el tipo "baja por vencimiento"
  //         sobre un lote con mas de tres anos de vida util, y la base lo aceptaba. El kardex quedaba
  //         con un documento cuya causa declarada era el vencimiento de un lote que no estaba
  //         vencido, que es la misma clase de defecto del asunto P35: un documento que AFIRMA un
  //         hecho que no ocurrio, y que un auditor lee como cierto porque el sistema lo grabo.
  //
  //         Cuatro casos, y los dos ultimos son los que delimitan la regla:
  //           - lote vigente: rechazado;
  //           - lote SIN fecha de vencimiento (un insumo): rechazado tambien, porque un producto que
  //             no caduca no puede darse de baja POR VENCIMIENTO;
  //           - el MISMO lote vigente SI se da de baja por DETERIORO: el rechazo es por la causa
  //             declarada y no por el lote;
  //           - un lote vencido de verdad SI se da de baja por vencimiento: control positivo sin el
  //             cual la prueba pasaria igual si la funcion rechazara siempre.
  await prueba(
    cli,
    'M09-30. Baja por vencimiento: rechazada sobre un lote vigente y sobre uno sin fecha, aceptada sobre uno vencido (MDVAL)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      // Tres baldes del mismo producto: uno vigente, uno sin fecha y uno vencido.
      await sembrarStock(cli, prod, 'M09-AD1', '01', 30, '2029-12-31');
      await sembrarStock(cli, prod, 'M09-AD2', '01', 30, null);
      await sembrarStock(cli, prod, 'M09-AD3', '01', 30, '2020-01-01');

      const pedir = (lote, tipo) =>
        cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo,
            producto_codigo: prod,
            lote,
            almacen_codigo: '01',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ]);

      const eVigente = await esperarFallo(
        cli,
        () => pedir('M09-AD1', 'baja_vencimiento'),
        (c) => comoUsuario(c, U.aux),
      );
      const eSinFecha = await esperarFallo(
        cli,
        () => pedir('M09-AD2', 'baja_vencimiento'),
        (c) => comoUsuario(c, U.aux),
      );

      // El mismo lote vigente, por DETERIORO: procede. Es lo que demuestra que el rechazo anterior
      // fue por la causa declarada y no por el lote ni por el saldo.
      await comoUsuario(cli, U.aux);
      const porDeterioro = (await pedir('M09-AD1', 'baja_deterioro')).rows[0].c;
      // Y el lote vencido, por vencimiento: procede.
      const porVencimiento = (await pedir('M09-AD3', 'baja_vencimiento')).rows[0].c;
      await comoPostgres(cli);

      const tipos = (
        await cli.query(
          `select consecutivo, tipo::text as tipo from solicitud_aprobacion
            where consecutivo in ($1, $2) order by consecutivo`,
          [porDeterioro, porVencimiento],
        )
      ).rows;

      return {
        ok:
          eVigente?.code === 'MDVAL' &&
          String(eVigente?.message ?? '').includes('todavía no está vencido') &&
          eSinFecha?.code === 'MDVAL' &&
          String(eSinFecha?.message ?? '').includes('no tiene fecha de vencimiento') &&
          !!porDeterioro &&
          !!porVencimiento &&
          tipos.length === 2,
        detalle:
          `Baja por vencimiento de un lote que vence en 2029: ${eVigente?.code ?? 'sin error'}, con el ` +
          `mensaje que dice que todavia no esta vencido. De un lote sin fecha de vencimiento: ` +
          `${eSinFecha?.code ?? 'sin error'}, con su mensaje propio (MDVAL en ambos). El MISMO lote ` +
          `vigente si se dio de baja por DETERIORO (${porDeterioro}), de modo que el rechazo fue por ` +
          `la causa declarada y no por el lote; y un lote vencido de verdad si se dio de baja por ` +
          `vencimiento (${porVencimiento}).`,
      };
    },
  );

  // M09-31. LA PANTALLA PUEDE SABER QUE LOTES NO OFRECER SIN LEER LAS SOLICITUDES. Nace del defecto
  //         que el propietario confirmo dos veces en el recorrido manual: un lote con solicitud
  //         pendiente se ofrecia como disponible en la pantalla de salidas cuando la solicitud la
  //         habia creado OTRO usuario, y no figuraba entre los lotes bloqueados. La barrera nunca
  //         fallo -la base rechazaba al grabar con MDBLQ- pero la pantalla ofrecia una operacion
  //         condenada, contra el numeral 17. La causa era la politica de solicitud_aprobacion, que
  //         este mismo paso reforzo: cada usuario ve UNICAMENTE sus propias solicitudes.
  //
  //         Esta prueba comprueba las cuatro propiedades de la funcion que lo resuelve, y la cuarta
  //         es la que justifica que exista en lugar de abrir la lectura de la tabla:
  //           - el auxiliar VE bloqueado un lote cuya solicitud creo el lider;
  //           - y uno cuya solicitud creo el superadministrador;
  //           - NO ve bloqueos de un almacen que no tiene asignado;
  //           - y sigue SIN PODER leer las solicitudes mismas, de modo que el motivo escrito y el
  //             solicitante no se filtran por esta via.
  await prueba(
    cli,
    'M09-31. baldes_bloqueados_por_solicitud muestra los bloqueos ajenos, acotados al almacen asignado y sin revelar el tramite',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      // El auxiliar de prueba esta asignado a los almacenes 01 y 02; el 03 NO lo tiene.
      await sembrarStock(cli, prod, 'M09-AE1', '01', 40, '2028-05-01');
      await sembrarStock(cli, prod, 'M09-AE2', '02', 40, '2028-05-01');
      await sembrarStock(cli, prod, 'M09-AE3', '03', 40, '2028-05-01');

      // Una solicitud del LIDER sobre el almacen 01.
      await comoUsuario(cli, U.lider);
      const solDelLider = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-AE1',
            almacen_codigo: '01',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      // Una solicitud del SUPERADMINISTRADOR sobre el almacen 02.
      await comoUsuario(cli, U.super);
      const solDelSuper = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'ajuste',
            producto_codigo: prod,
            lote: 'M09-AE2',
            almacen_codigo: '02',
            cantidad: 5,
            sentido: 'salida',
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      // Y una sobre el almacen 03, que el auxiliar NO tiene asignado.
      const solDelTercero = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M09-AE3',
            almacen_codigo: '03',
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);

      // UNA SOLICITUD YA DECIDIDA SOBRE EL MISMO BALDE QUE LA PENDIENTE. Es lo que obliga a que el
      // tipo salga del cruce lateral acotado a 'pendiente' y no de cualquier fila del balde: si la
      // funcion tomara la primera que encuentra, aqui podria devolver 'ajuste' -el tipo de la
      // rechazada- sobre un balde que en realidad bloquea una baja. Se escribe como dueno de la
      // tabla porque lo que se construye es un ESTADO, no un tramite: pedirla y rechazarla por las
      // funciones costaria dos decisiones y dejaria el mismo estado.
      await cli.query(
        `insert into solicitud_aprobacion
           (consecutivo, tipo, producto_codigo, lote, almacen_codigo, cantidad, sentido, motivo,
            solicitante_id, estado, decisor_id, fecha_decision, motivo_rechazo, creado_por)
         values ('SA-M09-AE-DEC','ajuste',$1,'M09-AE1','01',3,'salida',$2,$3,'rechazada',$4,
                 now(),'Rechazada en la siembra de la prueba.',$3)`,
        [prod, MOTIVO_LARGO, U.aux, U.tecnico],
      );

      // Lo que ve el AUXILIAR, que no creo ninguna de las tres y no puede decidir.
      await comoUsuario(cli, U.aux);
      const bloqueados = (
        await cli.query(
          // SE PIDE ASTERISCO A PROPOSITO, y es lo que hace comprobable la cuarta propiedad:
          // nombrando las columnas, la lectura las impondria y la afirmacion de mas abajo seria
          // cierta por construccion aunque la funcion devolviera el motivo y el solicitante.
          `select * from public.baldes_bloqueados_por_solicitud()
            where producto_codigo = $1
            order by lote`,
          [prod],
        )
      ).rows;
      // Y lo que NO ve: las solicitudes mismas siguen recortadas por su politica.
      const solicitudesQueVe = (
        await cli.query(
          `select count(*)::int as n from solicitud_aprobacion
            where consecutivo in ($1,$2,$3)`,
          [solDelLider, solDelSuper, solDelTercero],
        )
      ).rows[0].n;
      await comoPostgres(cli);

      // Y lo que ve el SUPERADMINISTRADOR, que no tiene ningun almacen asignado: los TRES, porque
      // almacen_asignado le devuelve verdadero para cualquiera. Es el otro extremo del recorte, y
      // sin esta lectura el filtro podria estar ocultando de mas sin que nada lo dijera.
      await comoUsuario(cli, U.super);
      const losQueVeElSuper = (
        await cli.query(
          `select count(*)::int as n from public.baldes_bloqueados_por_solicitud()
            where producto_codigo = $1`,
          [prod],
        )
      ).rows[0].n;
      await comoPostgres(cli);

      const lotes = bloqueados.map((f) => f.lote);
      const del01 = bloqueados.find((f) => f.lote === 'M09-AE1');
      const del02 = bloqueados.find((f) => f.lote === 'M09-AE2');
      // Las columnas que la funcion devuelve, POR NOMBRE y no solo por cantidad: contarlas dejaria
      // pasar una funcion que devolviera "motivo" en lugar de "tipo_tramite", que es exactamente lo
      // que esta prueba existe para impedir.
      const columnas = Object.keys(bloqueados[0] ?? {}).sort();

      return {
        ok:
          lotes.length === 2 &&
          lotes.includes('M09-AE1') &&
          lotes.includes('M09-AE2') &&
          !lotes.includes('M09-AE3') &&
          // El tipo es el de la solicitud PENDIENTE, no el de la rechazada que tambien esta sobre
          // el balde M09-AE1.
          del01?.tipo_tramite === 'baja_deterioro' &&
          del02?.tipo_tramite === 'ajuste' &&
          del01?.almacen_codigo === '01' &&
          del02?.almacen_codigo === '02' &&
          solicitudesQueVe === 0 &&
          losQueVeElSuper === 3 &&
          columnas.join(',') === 'almacen_codigo,lote,producto_codigo,tipo_tramite',
        detalle:
          `El auxiliar, que no creo ninguna de las tres solicitudes, ve bloqueados ${lotes.length} ` +
          `baldes: M09-AE1 del almacen 01 (solicitud ${solDelLider}, del lider, tipo ` +
          `${del01?.tipo_tramite}, que es el de la PENDIENTE y no el de la rechazada que tambien ` +
          `esta sobre ese balde) y M09-AE2 del 02 (solicitud ${solDelSuper}, del ` +
          `superadministrador, tipo ${del02?.tipo_tramite}). NO ve el del almacen 03 (solicitud ` +
          `${solDelTercero}), que no tiene asignado; el superadministrador si ve los ` +
          `${losQueVeElSuper}. Y el auxiliar sigue sin poder leer las solicitudes: la tabla le ` +
          `devuelve ${solicitudesQueVe} de las 3. La funcion expone exactamente estas columnas ` +
          `(${columnas.join(', ')}): ni motivo, ni solicitante, ni cantidad.`,
      };
    },
  );

  // =========================================================================================
  // MODULO M10. TOMA DE INVENTARIO FISICO (Paso 15)
  // =========================================================================================
  // NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. Las pruebas de este bloque se construyen sobre las
  // decisiones D1 a D8 de la orden de etapa, que son del PROPIETARIO.
  //
  // TODAS USAN UN ALMACEN AISLADO, y es la condicion sin la cual este bloque no probaria nada. La
  // fotografia de una toma abarca TODOS los baldes del almacen, de modo que una toma del almacen 01
  // arrastraria consigo cuanto haya sembrado la semilla, el guion de demostracion o el recorrido
  // manual: con bd:demo cargado, el almacen 01 tiene una solicitud de baja pendiente sobre el lote
  // DEMO-A2 y el grabado se rechazaria con MDBLQ en TODA prueba de este bloque. Es exactamente la
  // restriccion 6 del banco anotada en CLAUDE.md -una prueba que depende de datos que no creo ella
  // misma no es una prueba- y la solucion es la misma que para los productos: crear el almacen
  // dentro de la transaccion de la prueba, que siempre se revierte.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-20. Paso 15. TODA FECHA QUE UNA AFIRMACION COMPARE SE PIDE
  // CONVERTIDA A TEXTO POR LA BASE, con `fecha::text`, y NUNCA se convierte del lado de JavaScript.
  // El controlador «pg» convierte una columna «date» o «timestamptz» en un objeto Date de
  // JavaScript antes de entregarla a este guion, de modo que una afirmacion escrita como
  // `String(fila.fecha_vencimiento).slice(0, 10) === '2028-05-01'` no compara dias: compara la
  // REPRESENTACION que toString() produce para un Date, que es 'Mon May 01 2028 00:00:00 GMT-0500
  // (hora de Colombia)', cuyos diez primeros caracteres son 'Mon May 01'. La comparacion es falsa
  // siempre, sin importar el valor. Eso dejo M10-1 y M10-13 en FALLO en las tres corridas del
  // 2026-11-20 -y en los dos casos el detalle imprimia el comportamiento CORRECTO, porque la
  // fotografia y la herencia del vencimiento si funcionaban-, con el agravante de que un fallo que
  // describe el acierto manda a buscar el defecto en la base, donde no estaba.
  // POR QUE SE CONVIERTE EN LA BASE Y NO AQUI. Convertir en JavaScript obligaria a elegir una zona,
  // y las dos elecciones estan mal: `toISOString()` reinterpreta la medianoche local como UTC, de
  // modo que devuelve el dia ANTERIOR en toda zona con desplazamiento positivo, y `toLocaleDateString`
  // depende de la zona del equipo, que la regla innegociable 4 excluye de toda decision. Una columna
  // «date» no tiene hora ni zona, y `::text` la escribe tal como esta guardada: no hay conversion
  // que pueda desplazarla. Para un «timestamptz», que si tiene instante, la conversion correcta es
  // la de la base en la zona de la institucion -`fecha_institucional(...)::text`, como en P27-2- y
  // tampoco la de JavaScript. El precedente ya estaba en el banco desde el Paso 9 (`fecha_remision::text`
  // en M05-7, `max(fecha_vencimiento)::text` en P30-4) y estas dos pruebas lo rompieron.
  console.log('\n=== Pruebas del modulo M10 (toma de inventario fisico) ===\n');

  // M10-1. LA FOTOGRAFIA QUEDA CONGELADA AL INICIAR Y NO CAMBIA DESPUES (criterio 1 de la ficha
  //        M10, decision D2). Es la base de todo el modulo: la diferencia que el operario firma se
  //        mide contra lo que el sistema decia tener CUANDO EMPEZO a contar, no contra lo que dice
  //        ahora. Si la fotografia se recalculara, una salida registrada a mitad del conteo haria
  //        desaparecer el faltante que el operario acababa de encontrar.
  await prueba(
    cli,
    'M10-1. La fotografia del saldo teorico queda congelada al iniciar y no cambia tras una salida posterior',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-F1', alm, 100, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm, nombre: 'Prueba M10-1' }),
        ])
      ).rows[0].t;
      // La fecha se pide YA CONVERTIDA A TEXTO por la base. Ver la nota de implementacion del
      // 2026-11-20 en el encabezado del bloque M10: una columna «date» llega a este guion como
      // objeto Date de JavaScript y compararla contra una cadena mide la representacion, no el dia.
      const fotoInicial = (
        await cli.query(
          'select saldo_teorico, fecha_vencimiento::text as vence ' +
            'from toma_inventario_linea where toma_id = $1',
          [toma],
        )
      ).rows[0];

      // Una salida de 30 unidades DESPUES de congelar la fotografia, escrita como la escribiria
      // cualquier operacion del sistema.
      await comoPostgres(cli);
      await cli.query(
        'insert into documento (consecutivo, tipo, almacen_origen, estado, usuario_id) ' +
          "values ('M10-SALIDA-1','acta_entrega',$1,'cerrada',$2)",
        [alm, U.lider],
      );
      await cli.query(
        'insert into movimiento_kardex (documento_consecutivo, producto_codigo, lote, ' +
          'fecha_vencimiento, almacen_codigo, signo, cantidad, clase, usuario_id) ' +
          "values ('M10-SALIDA-1',$1,'M10-F1','2028-05-01',$2,'salida',30,'salida_consumo',$3)",
        [prod, alm, U.lider],
      );

      const fotoDespues = (
        await cli.query(
          'select saldo_teorico from toma_inventario_linea where toma_id = $1',
          [toma],
        )
      ).rows[0];
      const saldoReal = await saldo(cli, prod, 'M10-F1', alm);

      return {
        ok:
          Number(fotoInicial.saldo_teorico) === 100 &&
          fotoInicial.vence === '2028-05-01' &&
          Number(fotoDespues.saldo_teorico) === 100 &&
          saldoReal === 70,
        detalle:
          'La fotografia quedo en ' +
          fotoInicial.saldo_teorico +
          ' (100) con el vencimiento del lote congelado (' +
          fotoInicial.vence +
          ', se esperaba 2028-05-01). Tras una salida de 30 unidades, el saldo REAL es ' +
          saldoReal +
          ' (70) y la fotografia sigue en ' +
          fotoDespues.saldo_teorico +
          ' (100): no se recalcula.',
      };
    },
  );

  // M10-2. MDTOM: UN MOVIMIENTO DURANTE LA TOMA IMPIDE GRABAR, EL MENSAJE NOMBRA LA LINEA Y EL
  //        DOCUMENTO, Y TRAS RECONTAR SE GRABA (criterio 2 de la ficha, decision D3). Es la barrera
  //        propia del modulo y el codigo nuevo de este paso. Lo que se demuestra aqui no es solo el
  //        rechazo: es que el rechazo es REPARABLE por el operario -recontar y volver a grabar-, que
  //        es lo que distingue una barrera util de un callejon sin salida.
  await prueba(
    cli,
    'M10-2. Movimiento durante la toma: MDTOM nombrando la linea y el documento, y tras recontar se graba',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-T1', alm, 100, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
      ).rows[0].id;
      // Se cuenta 100: coincide con la fotografia.
      await cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 100]);

      // Y DESPUES del conteo entra una salida de 40 unidades de ese mismo balde.
      await comoPostgres(cli);
      await cli.query(
        'insert into documento (consecutivo, tipo, almacen_origen, estado, usuario_id) ' +
          "values ('M10-POST-1','acta_entrega',$1,'cerrada',$2)",
        [alm, U.lider],
      );
      await cli.query(
        'insert into movimiento_kardex (documento_consecutivo, producto_codigo, lote, ' +
          'fecha_vencimiento, almacen_codigo, signo, cantidad, clase, usuario_id) ' +
          "values ('M10-POST-1',$1,'M10-T1','2028-05-01',$2,'salida',40,'salida_consumo',$3)",
        [prod, alm, U.lider],
      );

      // La vista tiene que marcar la linea ANTES de que el operario pulse grabar: si la pantalla no
      // lo anticipara, el rechazo llegaria despues de dar la toma por terminada.
      const marcada = (
        await cli.query(
          'select desactualizada from vw_toma_inventario_linea where id = $1',
          [linea],
        )
      ).rows[0].desactualizada;

      const err = await esperarFallo(
        cli,
        () => cli.query('select public.grabar_toma_inventario($1)', [toma]),
        (c) => comoUsuario(c, U.lider),
      );

      // Tras RECONTAR -que es lo que el mensaje pide- el grabado procede y el saldo queda en lo
      // contado de nuevo.
      await comoUsuario(cli, U.lider);
      await cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 60]);
      const doc = (
        await cli.query('select public.grabar_toma_inventario($1) as c', [toma])
      ).rows[0].c;
      await comoPostgres(cli);
      const s = await saldo(cli, prod, 'M10-T1', alm);

      return {
        ok:
          marcada === true &&
          err?.code === 'MDTOM' &&
          err.message.includes('M10-T1') &&
          err.message.includes('M10-POST-1') &&
          !!doc &&
          s === 60,
        detalle:
          'La vista marco la linea como desactualizada (' +
          marcada +
          ') y el grabado se rechazo con ' +
          err?.code +
          ' (MDTOM), nombrando el lote M10-T1 y el documento M10-POST-1 que lo movio: "' +
          primeraLinea(err?.message ?? '') +
          '". Tras recontar en 60 se grabo el documento ' +
          doc +
          ' y el saldo quedo en ' +
          s +
          ' (60).',
      };
    },
  );

  // M10-3 a M10-5. AL GRABAR, EL SALDO QUEDA EXACTAMENTE IGUAL AL CONTEO (criterio 3 de la ficha,
  //        decision D3). Tres pruebas y no una, porque los tres casos recorren caminos distintos del
  //        codigo: el faltante escribe un movimiento de salida, el sobrante uno de entrada -y para
  //        eso exige que el balde tenga historia viva- y el conteo CERO es el caso limite que una
  //        validacion escrita como "si no hay cantidad, omitir" dejaria sin ajustar.
  for (const caso of [
    { nombre: 'M10-3', etiqueta: 'faltante', lote: 'M10-FALT', teorico: 100, conteo: 88 },
    {
      nombre: 'M10-4',
      etiqueta: 'sobrante',
      lote: 'M10-SOBR',
      teorico: 100,
      conteo: 115,
    },
    {
      nombre: 'M10-5',
      etiqueta: 'conteo cero',
      lote: 'M10-CERO',
      teorico: 40,
      conteo: 0,
    },
  ]) {
    await prueba(
      cli,
      caso.nombre +
        '. Al grabar, el saldo queda exactamente igual al conteo (' +
        caso.etiqueta +
        ')',
      async () => {
        await sembrarUsuarios(cli);
        const alm = await crearAlmacenAislado(cli);
        const prod = await crearProductoAislado(cli);
        await sembrarStock(cli, prod, caso.lote, alm, caso.teorico, '2028-05-01');

        await comoUsuario(cli, U.lider);
        const toma = (
          await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
            JSON.stringify({ almacen_codigo: alm }),
          ])
        ).rows[0].t;
        const linea = (
          await cli.query('select id from toma_inventario_linea where toma_id = $1', [
            toma,
          ])
        ).rows[0].id;
        await cli.query('select public.registrar_conteo_toma($1, $2)', [
          linea,
          caso.conteo,
        ]);
        const doc = (
          await cli.query('select public.grabar_toma_inventario($1) as c', [toma])
        ).rows[0].c;

        await comoPostgres(cli);
        const s = await saldo(cli, prod, caso.lote, alm);
        const mov = (
          await cli.query(
            'select signo, cantidad, clase from movimiento_kardex where documento_consecutivo = $1',
            [doc],
          )
        ).rows;
        const fila = (
          await cli.query(
            'select diferencia, ajuste_aplicado from toma_inventario_linea where id = $1',
            [linea],
          )
        ).rows[0];
        const esperado = caso.conteo - caso.teorico;

        return {
          ok:
            s === caso.conteo &&
            mov.length === 1 &&
            mov[0].clase === 'ajuste' &&
            mov[0].signo === (esperado > 0 ? 'entrada' : 'salida') &&
            Number(mov[0].cantidad) === Math.abs(esperado) &&
            Number(fila.diferencia) === esperado &&
            Number(fila.ajuste_aplicado) === esperado,
          detalle:
            'Fotografia ' +
            caso.teorico +
            ', conteo ' +
            caso.conteo +
            ': el documento ' +
            doc +
            ' escribio un movimiento de clase ' +
            mov[0]?.clase +
            ' y signo ' +
            mov[0]?.signo +
            ' por ' +
            mov[0]?.cantidad +
            ', la linea quedo con diferencia ' +
            fila.diferencia +
            ' y ajuste aplicado ' +
            fila.ajuste_aplicado +
            ', y el saldo final es ' +
            s +
            ' (' +
            caso.conteo +
            '), exactamente el conteo.',
        };
      },
    );
  }

  // M10-6. LAS LINEAS SIN DIFERENCIA NO GENERAN MOVIMIENTO (criterio 4 de la ficha). Escribir un
  //        movimiento de cero unidades, o un par entrada-salida que se anulan, llenaria el kardex de
  //        filas que no dicen nada y haria ilegible el libro que revisa un auditor. La prueba usa DOS
  //        lineas -una sin diferencia y una con faltante- para que el conteo de movimientos demuestre
  //        que se escribio UNO y no DOS.
  await prueba(
    cli,
    'M10-6. Las lineas sin diferencia no generan movimiento, y las que si tienen diferencia lo generan',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-IGUAL', alm, 50, '2028-05-01');
      await sembrarStock(cli, prod, 'M10-DIF', alm, 50, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const lineas = (
        await cli.query(
          'select id, lote from toma_inventario_linea where toma_id = $1 order by lote',
          [toma],
        )
      ).rows;
      const idDif = lineas.find((l) => l.lote === 'M10-DIF').id;
      const idIgual = lineas.find((l) => l.lote === 'M10-IGUAL').id;
      await cli.query('select public.registrar_conteo_toma($1, $2)', [idIgual, 50]);
      await cli.query('select public.registrar_conteo_toma($1, $2)', [idDif, 45]);
      const doc = (
        await cli.query('select public.grabar_toma_inventario($1) as c', [toma])
      ).rows[0].c;

      await comoPostgres(cli);
      const movs = (
        await cli.query(
          'select lote, signo, cantidad from movimiento_kardex where documento_consecutivo = $1',
          [doc],
        )
      ).rows;
      const lineasDoc = (
        await cli.query(
          'select count(*)::int as n from documento_linea where documento_consecutivo = $1',
          [doc],
        )
      ).rows[0].n;
      const sIgual = await saldo(cli, prod, 'M10-IGUAL', alm);
      const sDif = await saldo(cli, prod, 'M10-DIF', alm);

      return {
        ok:
          movs.length === 1 &&
          movs[0].lote === 'M10-DIF' &&
          Number(movs[0].cantidad) === 5 &&
          lineasDoc === 1 &&
          sIgual === 50 &&
          sDif === 45,
        detalle:
          'Dos lineas contadas, una sin diferencia (M10-IGUAL, 50 = 50) y una con faltante ' +
          '(M10-DIF, 45 frente a 50). El documento ' +
          doc +
          ' escribio ' +
          movs.length +
          ' movimiento (se esperaba 1), sobre el lote ' +
          movs[0]?.lote +
          ', y ' +
          lineasDoc +
          ' linea de detalle: la linea sin diferencia no dejo rastro en el kardex. Saldos finales ' +
          sIgual +
          ' (50) y ' +
          sDif +
          ' (45).',
      };
    },
  );

  // M10-7. LOS AJUSTES DE LA TOMA SE DISTINGUEN EN EL KARDEX DE UN AJUSTE APROBADO (criterio 5 de la
  //        ficha, decision D6). Las dos operaciones escriben un movimiento de clase «ajuste», de modo
  //        que la clase NO los distingue: lo que los distingue es el TIPO del documento del que
  //        nacen -toma_inventario frente a ajuste- y es lo que la pantalla del kardex lee. La prueba
  //        monta las dos sobre el mismo producto y comprueba que la vista las separa.
  await prueba(
    cli,
    'M10-7. En el kardex, el ajuste de la toma trae el documento de toma como origen y se distingue de un ajuste aprobado',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-K1', alm, 100, '2028-05-01');
      await sembrarStock(cli, prod, 'M10-K2', alm, 100, '2028-05-01');

      // 1) El ajuste de la toma, sobre M10-K1.
      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const lineas = (
        await cli.query(
          'select id, lote from toma_inventario_linea where toma_id = $1 order by lote',
          [toma],
        )
      ).rows;
      for (const l of lineas) {
        await cli.query('select public.registrar_conteo_toma($1, $2)', [
          l.id,
          l.lote === 'M10-K1' ? 90 : 100,
        ]);
      }
      const docToma = (
        await cli.query('select public.grabar_toma_inventario($1) as c', [toma])
      ).rows[0].c;

      // 2) El ajuste APROBADO, sobre M10-K2, por el camino de la aprobacion dual.
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'ajuste',
            sentido: 'salida',
            producto_codigo: prod,
            lote: 'M10-K2',
            almacen_codigo: alm,
            cantidad: 10,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;
      await comoUsuario(cli, U.tecnico);
      // decidir_solicitud lee la decision de la clave «aprobar», un BOOLEANO, y no de una clave
      // «decision» con el nombre del estado. La primera version de esta prueba enviaba
      // { decision: 'aprobada' }, que la funcion no mira: v_aprobar quedaba nulo y la llamada moria
      // con MDVAL «Indique si la solicitud se aprueba o se rechaza.», que es exactamente lo que la
      // funcion debe hacer ante una decision no declarada. El contrato esta en el encabezado de
      // supabase/funciones/0011_decidir_solicitud.sql y lo usan asi todas las pruebas del Paso 14.
      const docAjuste = (
        await cli.query('select public.decidir_solicitud($1, $2::jsonb) as c', [
          sol,
          JSON.stringify({
            aprobar: true,
            observacion_decision: 'Ajuste aprobado para contrastarlo con el de la toma.',
          }),
        ])
      ).rows[0].c;

      // La vista del kardex, leida como el lider: las dos filas de clase ajuste, con tipo distinto.
      await comoUsuario(cli, U.lider);
      const filas = (
        await cli.query(
          'select documento_consecutivo, documento_tipo, clase, lote from vw_kardex ' +
            'where almacen_codigo = $1 and clase = $2 order by documento_consecutivo',
          [alm, 'ajuste'],
        )
      ).rows;
      await comoPostgres(cli);
      const deToma = filas.find((f) => f.documento_consecutivo === docToma);
      const deAjuste = filas.find((f) => f.documento_consecutivo === docAjuste);
      // La solicitud quedo efectivamente aprobada y el saldo de su balde bajo. Lo senalo la
      // auditoria de barreras del 2026-11-20 como brecha de rigor: la prueba daba por supuesto que
      // la aprobacion habia ocurrido porque el consecutivo del documento existia, y ese supuesto
      // es cierto pero implicito. Afirmarlo cuesta dos consultas y cierra la suposicion.
      const estadoSol = (
        await cli.query(
          'select estado::text as e from solicitud_aprobacion where consecutivo = $1',
          [sol],
        )
      ).rows[0]?.e;
      const saldoK2 = await saldo(cli, prod, 'M10-K2', alm);
      // Y la toma se puede alcanzar DESDE el documento, que es lo que la pantalla necesita para
      // ofrecer el enlace al detalle del arqueo.
      const tomaDelDoc = (
        await cli.query(
          'select id from toma_inventario where documento_consecutivo = $1',
          [docToma],
        )
      ).rows[0]?.id;

      return {
        ok:
          filas.length === 2 &&
          deToma?.documento_tipo === 'toma_inventario' &&
          deToma?.clase === 'ajuste' &&
          deAjuste?.documento_tipo === 'ajuste' &&
          deAjuste?.clase === 'ajuste' &&
          Number(tomaDelDoc) === Number(toma) &&
          estadoSol === 'aprobada' &&
          saldoK2 === 90,
        detalle:
          'En el kardex del almacen hay ' +
          filas.length +
          ' movimientos de clase ajuste y la CLASE no los distingue: los distingue el tipo del ' +
          'documento. El de la toma (' +
          docToma +
          ') es de tipo ' +
          deToma?.documento_tipo +
          ' y el aprobado (' +
          docAjuste +
          ') es de tipo ' +
          deAjuste?.documento_tipo +
          '. Desde el documento de toma se alcanza la toma ' +
          tomaDelDoc +
          ' (' +
          toma +
          '), que es el enlace al detalle del arqueo. La solicitud quedo en estado ' +
          estadoSol +
          ' (aprobada) y el saldo de su lote bajo a ' +
          saldoK2 +
          ' (90): la aprobacion ocurrio de verdad y no se dio por supuesta.',
      };
    },
  );

  // M10-8. NO SE GRABA CON LINEAS PENDIENTES DE CONTEO, Y EL MENSAJE DICE CUANTAS SON (decision D4).
  //        La version del Paso 4 OMITIA las lineas sin conteo y grababa el resto: el documento
  //        resultante declaraba un arqueo del almacen cuando se habian contado unos estantes y no
  //        otros, sin rastro de los que faltaban. La prueba comprueba ademas que CERO no cuenta como
  //        pendiente, que es la mitad que una implementacion descuidada confunde.
  await prueba(
    cli,
    'M10-8. No se graba con lineas pendientes de conteo: MDVAL diciendo cuantas son, y el cero no es pendiente',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-P1', alm, 10, '2028-05-01');
      await sembrarStock(cli, prod, 'M10-P2', alm, 20, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const lineas = (
        await cli.query(
          'select id, lote from toma_inventario_linea where toma_id = $1 order by lote',
          [toma],
        )
      ).rows;

      // Solo una de las dos se cuenta.
      await cli.query('select public.registrar_conteo_toma($1, $2)', [lineas[0].id, 10]);
      const err = await esperarFallo(
        cli,
        () => cli.query('select public.grabar_toma_inventario($1)', [toma]),
        (c) => comoUsuario(c, U.lider),
      );

      // La segunda se cuenta en CERO -que es un conteo valido- y el grabado procede.
      await comoUsuario(cli, U.lider);
      await cli.query('select public.registrar_conteo_toma($1, $2)', [lineas[1].id, 0]);
      const pendientesTrasCero = (
        await cli.query(
          'select lineas_pendientes from vw_toma_inventario where id = $1',
          [toma],
        )
      ).rows[0].lineas_pendientes;
      const doc = (
        await cli.query('select public.grabar_toma_inventario($1) as c', [toma])
      ).rows[0].c;
      await comoPostgres(cli);
      const s2 = await saldo(cli, prod, 'M10-P2', alm);

      return {
        ok:
          err?.code === 'MDVAL' &&
          err.message.includes('1 línea') &&
          Number(pendientesTrasCero) === 0 &&
          !!doc &&
          s2 === 0,
        detalle:
          'Con una linea sin contar, el grabado se rechazo con ' +
          err?.code +
          ' (MDVAL) nombrando cuantas faltan: "' +
          primeraLinea(err?.message ?? '') +
          '". Contada esa linea en CERO, las pendientes pasaron a ' +
          pendientesTrasCero +
          ' (0): el cero es un conteo y no un pendiente. El grabado emitio ' +
          doc +
          ' y el saldo del lote contado en cero quedo en ' +
          s2 +
          ' (0).',
      };
    },
  );

  // M10-9. NO SE GRABA SI UN BALDE DE LA TOMA TIENE UNA SOLICITUD PENDIENTE (decision D4). El ajuste
  //        de la toma y la decision posterior de la solicitud se pisarian sobre la misma existencia:
  //        la toma dejaria el saldo en lo contado y, acto seguido, la aprobacion de la baja restaria
  //        otra vez, de modo que el inventario quedaria por debajo de lo contado sin que ningun
  //        documento lo explique. Se comprueba ademas que la pantalla PUEDE anticiparlo: que
  //        baldes_bloqueados_por_solicitud reporta ese balde a quien NO creo la solicitud, que es el
  //        caso que costo dos hallazgos del Paso 14.
  await prueba(
    cli,
    'M10-9. No se graba con un balde con solicitud pendiente: MDBLQ nombrando la solicitud',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-BLQ', alm, 100, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
      ).rows[0].id;
      await cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 95]);

      // La solicitud la crea OTRA persona: el auxiliar. Asi se ejercita a la vez el bloqueo y la
      // visibilidad del bloqueo ajeno.
      await comoUsuario(cli, U.aux);
      const sol = (
        await cli.query('select public.solicitar_baja_o_ajuste($1::jsonb) as c', [
          JSON.stringify({
            tipo: 'baja_deterioro',
            producto_codigo: prod,
            lote: 'M10-BLQ',
            almacen_codigo: alm,
            cantidad: 5,
            motivo: MOTIVO_LARGO,
          }),
        ])
      ).rows[0].c;

      // El lider, que NO creo la solicitud, la ve como balde bloqueado por la funcion de la base.
      await comoUsuario(cli, U.lider);
      const bloqueados = (
        await cli.query(
          'select lote, tipo_tramite from public.baldes_bloqueados_por_solicitud() ' +
            'where almacen_codigo = $1',
          [alm],
        )
      ).rows;
      const solicitudesQueVe = (
        await cli.query(
          'select count(*)::int as n from solicitud_aprobacion where consecutivo = $1',
          [sol],
        )
      ).rows[0].n;

      const err = await esperarFallo(
        cli,
        () => cli.query('select public.grabar_toma_inventario($1)', [toma]),
        (c) => comoUsuario(c, U.lider),
      );
      await comoPostgres(cli);
      const s = await saldo(cli, prod, 'M10-BLQ', alm);

      return {
        ok:
          err?.code === 'MDBLQ' &&
          err.message.includes(sol) &&
          err.message.includes('M10-BLQ') &&
          bloqueados.length === 1 &&
          bloqueados[0].lote === 'M10-BLQ' &&
          solicitudesQueVe === 0 &&
          s === 100,
        detalle:
          'Con la solicitud ' +
          sol +
          ' pendiente -creada por el AUXILIAR- el grabado se rechazo con ' +
          err?.code +
          ' (MDBLQ) nombrandola: "' +
          primeraLinea(err?.message ?? '') +
          '". El lider, que no la creo, ve el balde bloqueado por la funcion de la base (' +
          bloqueados.length +
          ' balde, lote ' +
          bloqueados[0]?.lote +
          ', tramite ' +
          bloqueados[0]?.tipo_tramite +
          ') y sigue sin poder leer la solicitud (' +
          solicitudesQueVe +
          ' de 1). El saldo no se toco: ' +
          s +
          ' (100).',
      };
    },
  );

  // M10-10. UNA SOLA TOMA ABIERTA POR ALMACEN (decision D1). Dos conteos simultaneos del mismo
  //         almacen producirian dos ajustes sobre la misma existencia. La barrera que no se puede
  //         eludir es el indice unico PARCIAL ux_toma_abierta_por_almacen, y por eso la prueba lo
  //         ejercita por los DOS caminos: la funcion, que da un mensaje que nombra la toma abierta, y
  //         la insercion directa como dueno de la tabla, que es la que demuestra que el indice existe.
  await prueba(
    cli,
    'M10-10. Solo puede haber una toma abierta por almacen, y lo impone el indice de la base',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-U1', alm, 10, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const primera = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;

      const porFuncion = await esperarFallo(
        cli,
        () =>
          cli.query('select public.iniciar_toma_inventario($1::jsonb)', [
            JSON.stringify({ almacen_codigo: alm }),
          ]),
        (c) => comoUsuario(c, U.lider),
      );

      // Como DUENO de la tabla, saltando toda funcion: el indice unico parcial tiene que negarse.
      await comoPostgres(cli);
      const porIndice = await esperarFallo(cli, () =>
        cli.query(
          'insert into toma_inventario (almacen_codigo, estado, responsable_id) ' +
            "values ($1,'en_conteo',$2)",
          [alm, U.lider],
        ),
      );

      // Y una toma CANCELADA no bloquea: el indice es parcial sobre las que estan en conteo.
      await comoUsuario(cli, U.lider);
      await cli.query('select public.cancelar_toma_inventario($1, $2::jsonb)', [
        primera,
        JSON.stringify({ motivo: 'Se cancela para comprobar que no bloquea otra toma.' }),
      ]);
      const segunda = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      await comoPostgres(cli);

      return {
        ok:
          porFuncion?.code === 'MDVAL' &&
          porFuncion.message.includes(String(primera)) &&
          porIndice?.code === '23505' &&
          !!segunda &&
          Number(segunda) !== Number(primera),
        detalle:
          'La funcion rechazo la segunda toma con ' +
          porFuncion?.code +
          ' (MDVAL) nombrando la toma ' +
          primera +
          ' que ya estaba abierta. La insercion directa como dueno de la tabla, que no pasa por ' +
          'ninguna funcion, fue rechazada por el indice unico con ' +
          porIndice?.code +
          ' (23505). Cancelada la primera, se pudo abrir la toma ' +
          segunda +
          ': el indice es parcial y solo alcanza a las que estan en conteo.',
      };
    },
  );

  // M10-11 y M10-12. LA SEPARACION DE FACULTADES, QUE ES EL ASUNTO P6 (decision D5). El auxiliar
  //         CAPTURA pero no inicia, no cancela y no graba; el lider hace las cinco. Es la razon de
  //         ser de la accion nueva toma_inventario/cerrar: grabar genera los ajustes que modifican el
  //         inventario sin aprobacion dual, y el numeral 19 asigna al lider la aprobacion de la toma
  //         fisica, no su ejecucion.
  await prueba(
    cli,
    'M10-11. El auxiliar captura el conteo pero no inicia, ni cancela, ni graba: MDPER en las tres',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-PER', alm, 100, '2028-05-01');

      // Iniciar: el auxiliar no puede.
      const alIniciar = await esperarFallo(
        cli,
        () =>
          cli.query('select public.iniciar_toma_inventario($1::jsonb)', [
            JSON.stringify({ almacen_codigo: alm }),
          ]),
        (c) => comoUsuario(c, U.aux),
      );

      // El lider si.
      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
      ).rows[0].id;

      // Capturar: el auxiliar SI puede, y es su trabajo.
      await comoUsuario(cli, U.aux);
      await cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 97]);
      const conteo = (
        await cli.query(
          'select conteo_fisico, contado_por from toma_inventario_linea where id = $1',
          [linea],
        )
      ).rows[0];

      // Grabar y cancelar: el auxiliar no puede ninguna de las dos.
      const alGrabar = await esperarFallo(
        cli,
        () => cli.query('select public.grabar_toma_inventario($1)', [toma]),
        (c) => comoUsuario(c, U.aux),
      );
      const alCancelar = await esperarFallo(
        cli,
        () =>
          cli.query('select public.cancelar_toma_inventario($1, $2::jsonb)', [
            toma,
            JSON.stringify({ motivo: 'Intento del auxiliar, debe ser rechazado.' }),
          ]),
        (c) => comoUsuario(c, U.aux),
      );

      // Y el lider graba lo que el auxiliar conto: no se exige que sean personas distintas.
      await comoUsuario(cli, U.lider);
      const doc = (
        await cli.query('select public.grabar_toma_inventario($1) as c', [toma])
      ).rows[0].c;
      await comoPostgres(cli);
      const s = await saldo(cli, prod, 'M10-PER', alm);

      return {
        ok:
          alIniciar?.code === 'MDPER' &&
          alGrabar?.code === 'MDPER' &&
          alCancelar?.code === 'MDPER' &&
          Number(conteo.conteo_fisico) === 97 &&
          conteo.contado_por === U.aux &&
          !!doc &&
          s === 97,
        detalle:
          'El auxiliar fue rechazado al iniciar (' +
          alIniciar?.code +
          '), al grabar (' +
          alGrabar?.code +
          ') y al cancelar (' +
          alCancelar?.code +
          '), las tres con MDPER, y SI pudo registrar el conteo (' +
          conteo.conteo_fisico +
          ', quedando como quien conto). El lider grabo el documento ' +
          doc +
          ' y el saldo quedo en ' +
          s +
          ' (97): no se exige que quien cuenta y quien graba sean personas distintas, porque el ' +
          'soporte es la hoja de conteo firmada.',
      };
    },
  );

  await prueba(
    cli,
    'M10-12. Un usuario sin el almacen asignado no opera la toma: MDPER aunque tenga el permiso',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-AJE', alm, 100, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
      ).rows[0].id;

      // U.ajeno es auxiliar_almacen -tiene toma_inventario/crear- pero esta asignado SOLO al 02.
      const alCapturar = await esperarFallo(
        cli,
        () => cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 50]),
        (c) => comoUsuario(c, U.ajeno),
      );
      const alAgregar = await esperarFallo(
        cli,
        () =>
          cli.query('select public.agregar_linea_toma($1::jsonb)', [
            JSON.stringify({ toma_id: toma, producto_codigo: prod, lote: 'M10-AJE' }),
          ]),
        (c) => comoUsuario(c, U.ajeno),
      );

      // Y tampoco LEE la toma: la politica de lectura filtra por almacen asignado.
      await comoUsuario(cli, U.ajeno);
      const quever = (
        await cli.query('select count(*)::int as n from toma_inventario where id = $1', [
          toma,
        ])
      ).rows[0].n;
      await comoPostgres(cli);

      return {
        ok: alCapturar?.code === 'MDPER' && alAgregar?.code === 'MDPER' && quever === 0,
        detalle:
          'Un auxiliar con el permiso toma_inventario/crear pero asignado a otro almacen fue ' +
          'rechazado al registrar el conteo (' +
          alCapturar?.code +
          ') y al agregar una linea (' +
          alAgregar?.code +
          '), las dos con MDPER: el permiso dice QUE puede hacer y el almacen asignado dice DONDE. ' +
          'Y la politica de lectura le oculta la toma por completo: ve ' +
          quever +
          ' de 1.',
      };
    },
  );

  // M10-13. NO SE AGREGA UNA LINEA DE UN LOTE SIN HISTORIA VIVA EN EL KARDEX (decision D2). Un lote
  //         que nunca entro no se crea contandolo: naceria sin fecha de vencimiento -porque
  //         vencimiento_de_lote no tendria de donde tomarla- y un lote sin fecha queda FUERA del
  //         bloqueo automatico por vencimiento, que solo alcanza al lote con fecha conocida. Es el
  //         mismo agujero que el Paso 14 cerro para el ajuste de entrada (M09-27 y M09-29) y se cierra
  //         con el mismo predicado. La prueba trae su control positivo: el balde que SI tiene historia
  //         viva con saldo cero -que es el caso legitimo y el que da sentido a la funcion- se agrega.
  await prueba(
    cli,
    'M10-13. Una linea de un lote sin historia viva en el kardex se rechaza; con saldo cero pero historia viva, se agrega',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      // Un balde con existencia, para que la toma tenga al menos una linea.
      await sembrarStock(cli, prod, 'M10-H1', alm, 10, '2028-05-01');
      // Un balde con historia viva y saldo CERO: entro y salio por completo.
      await sembrarStock(cli, prod, 'M10-H0', alm, 25, '2028-05-01');
      await cli.query(
        'insert into documento (consecutivo, tipo, almacen_origen, estado, usuario_id) ' +
          "values ('M10-VACIA','acta_entrega',$1,'cerrada',$2)",
        [alm, U.lider],
      );
      await cli.query(
        'insert into movimiento_kardex (documento_consecutivo, producto_codigo, lote, ' +
          'fecha_vencimiento, almacen_codigo, signo, cantidad, clase, usuario_id) ' +
          "values ('M10-VACIA',$1,'M10-H0','2028-05-01',$2,'salida',25,'salida_consumo',$3)",
        [prod, alm, U.lider],
      );

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const lineasFoto = (
        await cli.query(
          'select count(*)::int as n from toma_inventario_linea where toma_id = $1',
          [toma],
        )
      ).rows[0].n;

      // El lote que nunca existio: rechazado.
      const inventado = await esperarFallo(
        cli,
        () =>
          cli.query('select public.agregar_linea_toma($1::jsonb)', [
            JSON.stringify({
              toma_id: toma,
              producto_codigo: prod,
              lote: 'M10-NUNCA-EXISTIO',
            }),
          ]),
        (c) => comoUsuario(c, U.lider),
      );

      // CONTROL POSITIVO: el lote con historia viva y saldo cero SI se agrega, con saldo teorico
      // cero, que es el caso que la funcion existe para atender.
      await comoUsuario(cli, U.lider);
      const linea = (
        await cli.query('select public.agregar_linea_toma($1::jsonb) as l', [
          JSON.stringify({ toma_id: toma, producto_codigo: prod, lote: 'M10-H0' }),
        ])
      ).rows[0].l;
      // La fecha, convertida a texto por la base. Misma razon que en M10-1.
      const agregada = (
        await cli.query(
          'select saldo_teorico, fecha_vencimiento::text as vence ' +
            'from toma_inventario_linea where id = $1',
          [linea],
        )
      ).rows[0];
      await comoPostgres(cli);

      return {
        ok:
          lineasFoto === 1 &&
          inventado?.code === 'MDVAL' &&
          inventado.message.includes('M10-NUNCA-EXISTIO') &&
          inventado.message.includes('recepción') &&
          Number(agregada.saldo_teorico) === 0 &&
          agregada.vence === '2028-05-01',
        detalle:
          'La fotografia trajo ' +
          lineasFoto +
          ' linea (solo el balde con saldo). El lote inventado fue rechazado con ' +
          inventado?.code +
          ' (MDVAL), nombrandolo y remitiendo a la recepcion: "' +
          primeraLinea(inventado?.message ?? '') +
          '". Y el lote con historia viva y saldo cero SI se agrego, con saldo teorico ' +
          agregada.saldo_teorico +
          ' y heredando el vencimiento ' +
          agregada.vence +
          ' (se esperaba 2028-05-01): ese es el caso legitimo, encontrar unidades de un lote que el ' +
          'sistema tiene en cero.',
      };
    },
  );

  // M10-14. LA CANCELACION EXIGE JUSTIFICACION, NO GENERA MOVIMIENTOS Y DEJA LA TOMA VISIBLE
  //         (decision D1). Nada se borra (regla innegociable 5): un auditor que pregunte por que el
  //         almacen no tiene toma de marzo encuentra la respuesta escrita. Se comprueba por los dos
  //         caminos: la funcion sin motivo y la escritura directa como dueno de la tabla, que la
  //         restriccion ck_toma_cancelada_con_motivo tiene que negar.
  await prueba(
    cli,
    'M10-14. Cancelar exige justificacion, no mueve existencia y la toma queda visible como cancelada',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-CAN', alm, 60, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
      ).rows[0].id;
      await cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 55]);

      const sinMotivo = await esperarFallo(
        cli,
        () =>
          cli.query('select public.cancelar_toma_inventario($1, $2::jsonb)', [
            toma,
            JSON.stringify({ motivo: '   ' }),
          ]),
        (c) => comoUsuario(c, U.lider),
      );

      // Como DUENO de la tabla, saltando la funcion: la restriccion de verificacion se niega igual.
      await comoPostgres(cli);
      const porRestriccion = await esperarFallo(cli, () =>
        cli.query(
          "update toma_inventario set estado = 'cancelada', cancelada_en = now(), " +
            'cancelada_por = $2 where id = $1',
          [toma, U.lider],
        ),
      );

      await comoUsuario(cli, U.lider);
      await cli.query('select public.cancelar_toma_inventario($1, $2::jsonb)', [
        toma,
        JSON.stringify({
          motivo: 'El almacen cerro antes de terminar el conteo del pasillo 3.',
        }),
      ]);
      const cab = (
        await cli.query(
          'select estado, motivo_cancelacion, cancelada_por, documento_consecutivo ' +
            'from vw_toma_inventario where id = $1',
          [toma],
        )
      ).rows[0];
      const lineasVivas = (
        await cli.query(
          'select count(*)::int as n from toma_inventario_linea where toma_id = $1',
          [toma],
        )
      ).rows[0].n;
      await comoPostgres(cli);
      const s = await saldo(cli, prod, 'M10-CAN', alm);
      const movs = (
        await cli.query(
          'select count(*)::int as n from movimiento_kardex where almacen_codigo = $1 and clase = $2',
          [alm, 'ajuste'],
        )
      ).rows[0].n;

      return {
        ok:
          sinMotivo?.code === 'MDVAL' &&
          porRestriccion?.code === '23514' &&
          cab.estado === 'cancelada' &&
          cab.motivo_cancelacion.includes('pasillo 3') &&
          cab.cancelada_por === U.lider &&
          cab.documento_consecutivo === null &&
          lineasVivas === 1 &&
          s === 60 &&
          movs === 0,
        detalle:
          'Sin motivo, la funcion rechazo con ' +
          sinMotivo?.code +
          ' (MDVAL) y la escritura directa como dueno con ' +
          porRestriccion?.code +
          ' (23514, la restriccion de la tabla). Con motivo, la toma quedo en estado ' +
          cab.estado +
          ' con su justificacion y su responsable, SIN documento (' +
          cab.documento_consecutivo +
          '), conservando sus ' +
          lineasVivas +
          ' linea(s). El saldo no se movio: ' +
          s +
          ' (60), con ' +
          movs +
          ' movimientos de ajuste en el almacen (0).',
      };
    },
  );

  // M10-15. LAS CANTIDADES NEGATIVAS, NaN E INFINITY SE RECHAZAN EN LA FUNCION Y EN LA TABLA
  //         (restriccion 10 del motor). Una columna numeric acepta 'NaN' e 'Infinity' y los ORDENA
  //         por encima de cualquier numero, de modo que una validacion escrita como «>= 0» los deja
  //         pasar a los tres. Un conteo NaN se convertiria en un ajuste NaN y eso envenena el saldo
  //         de ese balde PARA SIEMPRE: toda suma que lo incluya devuelve NaN, el balde deja de tener
  //         saldo calculable y no hay anulacion que lo arregle, porque la reversion tambien sumaria
  //         NaN. Es el mismo cierre por dos caminos que M09-26.
  await prueba(
    cli,
    'M10-15. Conteo negativo, NaN e Infinity: rechazados por la funcion con MDVAL y por la tabla con 23514',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-NAN', alm, 100, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
      ).rows[0].id;

      // LA TERCERA CANTIDAD ES UN NUMERO FINITO ENORME Y NO EL INFINITO, y la distincion la hizo la
      // auditoria del Paso 15. El literal 'Infinity' en numeric solo existe desde PostgreSQL 14, y
      // escribirlo aqui romperia el banco en un servidor anterior, que es la misma razon por la que
      // las validaciones usan «abs(x) < 1e15» en lugar de nombrarlo (restriccion 10 del motor). Lo
      // que esta prueba demuestra, entonces, es la mitad del guardado que SI es portable: que la cota
      // de magnitud rechaza una cantidad absurda. El NaN, que es el valor que de verdad envenena un
      // saldo, se ejercita con su literal real en la segunda fila.
      const porFuncion = {};
      for (const [etiqueta, expresion] of [
        ['negativo', '-5'],
        ['NaN', "'NaN'::numeric"],
        ['magnitud absurda', "'1e400'::numeric"],
      ]) {
        porFuncion[etiqueta] = await esperarFallo(
          cli,
          () =>
            cli.query('select public.registrar_conteo_toma($1, ' + expresion + ')', [
              linea,
            ]),
          (c) => comoUsuario(c, U.lider),
        );
      }

      // Y como DUENO de la tabla, saltando la funcion: la restriccion ck_toma_linea_conteo_finito.
      await comoPostgres(cli);
      const porTabla = {};
      for (const [etiqueta, expresion] of [
        ['negativo', '-5'],
        ['NaN', "'NaN'::numeric"],
      ]) {
        porTabla[etiqueta] = await esperarFallo(cli, () =>
          cli.query(
            'update toma_inventario_linea set conteo_fisico = ' +
              expresion +
              ', contado_por = $2, contado_en = now(), marca_kardex_linea = 0 where id = $1',
            [linea, U.lider],
          ),
        );
      }

      const todas = [
        porFuncion.negativo?.code,
        porFuncion.NaN?.code,
        porFuncion['magnitud absurda']?.code,
      ];
      return {
        ok:
          todas.every((c) => c === 'MDVAL') &&
          porTabla.negativo?.code === '23514' &&
          porTabla.NaN?.code === '23514',
        detalle:
          'La funcion rechazo las tres cantidades con MDVAL: negativo ' +
          porFuncion.negativo?.code +
          ', NaN ' +
          porFuncion.NaN?.code +
          ', magnitud absurda (1e400, numero finito: el literal Infinity no es portable antes de ' +
          'PostgreSQL 14) ' +
          porFuncion['magnitud absurda']?.code +
          '. Y escribiendo como dueno de la tabla, la restriccion se nego igual: negativo ' +
          porTabla.negativo?.code +
          ', NaN ' +
          porTabla.NaN?.code +
          ' (23514). Un NaN en el kardex volveria incalculable el saldo de ese balde para siempre.',
      };
    },
  );

  // M10-16. LAS TABLAS DE LA TOMA NO ADMITEN ESCRITURA DIRECTA, EN LAS CUATRO OPERACIONES Y PARA
  //         CADA ROL (Parte 4 de la orden de etapa, numeral critico 4). Hasta el Paso 14 la cabecera
  //         admitia insercion y las lineas insercion y actualizacion, porque la captura no toca el
  //         kardex. Este paso lo cierra, y el motivo no es simetria: una escritura directa podia
  //         escribir un conteo SIN la marca de agua -con lo cual MDTOM se queda sin con que
  //         compararse-, inventar la fotografia contra la que se firma la hoja, o agregar una linea de
  //         un lote que nunca existio. Con la clave publica que cualquiera lee en la pagina, las tres
  //         estaban al alcance de cualquiera. Se prueba como lo haria quien tomara esa clave.
  await prueba(
    cli,
    'M10-16. Escritura directa en las tablas de la toma: rechazada en insercion, actualizacion y eliminacion, para los cuatro roles',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-RLS', alm, 10, '2028-05-01');
      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
      ).rows[0].id;

      const fallos = [];
      const leen = {};
      for (const [rol, id] of [
        ['auxiliar', U.aux],
        ['lider', U.lider],
        ['tecnico', U.tecnico],
        ['superadministrador', U.super],
      ]) {
        // Las cuatro operaciones sobre la CABECERA y sobre las LINEAS.
        const intentos = [
          [
            'insertar cabecera',
            () =>
              cli.query(
                "insert into toma_inventario (almacen_codigo, estado) values ($1,'en_conteo')",
                [alm],
              ),
          ],
          [
            'actualizar cabecera',
            () =>
              cli.query("update toma_inventario set estado = 'cerrada' where id = $1", [
                toma,
              ]),
          ],
          [
            'eliminar cabecera',
            () => cli.query('delete from toma_inventario where id = $1', [toma]),
          ],
          [
            'insertar linea',
            () =>
              cli.query(
                'insert into toma_inventario_linea (toma_id, producto_codigo, lote, saldo_teorico) ' +
                  "values ($1,$2,'M10-RLS',999)",
                [toma, prod],
              ),
          ],
          [
            'actualizar linea',
            () =>
              cli.query(
                'update toma_inventario_linea set conteo_fisico = 999 where id = $1',
                [linea],
              ),
          ],
          [
            'eliminar linea',
            () => cli.query('delete from toma_inventario_linea where id = $1', [linea]),
          ],
        ];
        for (const [que, ejecutar] of intentos) {
          const e = await esperarFallo(cli, ejecutar, (c) => comoUsuario(c, id));
          if (e === null) {
            fallos.push(rol + ' pudo ' + que);
          }
        }
        // La LECTURA si funciona para quien tiene el almacen asignado, que es lo que la pantalla
        // necesita. Sin este control positivo, las afirmaciones de arriba pasarian igual con una
        // tabla inaccesible por completo.
        await comoUsuario(cli, id);
        leen[rol] = (
          await cli.query(
            'select count(*)::int as n from toma_inventario where id = $1',
            [toma],
          )
        ).rows[0].n;
        await comoPostgres(cli);
      }

      return {
        ok:
          fallos.length === 0 &&
          leen.lider === 1 &&
          leen.auxiliar === 1 &&
          leen.superadministrador === 1,
        detalle:
          'Veinticuatro intentos de escritura directa -insercion, actualizacion y eliminacion, ' +
          'sobre la cabecera y sobre las lineas, para los cuatro roles- y ninguno fue aceptado (' +
          fallos.length +
          ' aceptados). La lectura si funciona: el lider ve ' +
          leen.lider +
          ', el auxiliar ' +
          leen.auxiliar +
          ' y el superadministrador ' +
          leen.superadministrador +
          ' (control positivo: la tabla no esta simplemente inaccesible).',
      };
    },
  );

  // M10-17. ANULAR EL DOCUMENTO DE LA TOMA REVIERTE SUS AJUSTES (decision D8). La anulacion generica
  //         del Paso 14 no mira el tipo del documento: recorre los movimientos que dejo en el kardex
  //         y escribe uno de signo contrario por cada uno. Lo que hacia falta no era generalizarla:
  //         era demostrar que alcanza tambien al documento de toma, y que el vinculo queda en la
  //         columna anula_consecutivo y no dentro de un texto libre (asunto P28).
  await prueba(
    cli,
    'M10-17. Anular el documento de una toma revierte sus ajustes y queda enlazado por anula_consecutivo',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-ANU', alm, 100, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
      ).rows[0].id;
      await cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 85]);
      const docToma = (
        await cli.query('select public.grabar_toma_inventario($1) as c', [toma])
      ).rows[0].c;
      await comoPostgres(cli);
      const saldoTrasToma = await saldo(cli, prod, 'M10-ANU', alm);

      // La anulacion es facultad del superadministrador (documentos/anular, regla R16).
      await comoUsuario(cli, U.super);
      const anulacion = (
        await cli.query('select public.anular_documento($1, $2::jsonb) as c', [
          docToma,
          JSON.stringify({
            justificacion:
              'El conteo se registro sobre el almacen equivocado; se anula el arqueo.',
          }),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const saldoTrasAnular = await saldo(cli, prod, 'M10-ANU', alm);
      const cab = (
        await cli.query(
          'select tipo, anula_consecutivo, justificacion from documento where consecutivo = $1',
          [anulacion],
        )
      ).rows[0];
      const original = (
        await cli.query('select estado from documento where consecutivo = $1', [docToma])
      ).rows[0].estado;
      const reversion = (
        await cli.query(
          'select signo, cantidad, clase from movimiento_kardex where documento_consecutivo = $1',
          [anulacion],
        )
      ).rows;

      return {
        ok:
          saldoTrasToma === 85 &&
          saldoTrasAnular === 100 &&
          cab.tipo === 'anulacion' &&
          cab.anula_consecutivo === docToma &&
          !cab.justificacion.startsWith('Anula el documento') &&
          original === 'anulada' &&
          reversion.length === 1 &&
          reversion[0].clase === 'reversion' &&
          reversion[0].signo === 'entrada' &&
          Number(reversion[0].cantidad) === 15,
        detalle:
          'La toma dejo el saldo en ' +
          saldoTrasToma +
          ' (85). La anulacion ' +
          anulacion +
          ' lo devolvio a ' +
          saldoTrasAnular +
          ' (100) con un movimiento de clase ' +
          reversion[0]?.clase +
          ' y signo ' +
          reversion[0]?.signo +
          ' por ' +
          reversion[0]?.cantidad +
          '. El documento de toma quedo en estado ' +
          original +
          ' y el vinculo vive en la columna anula_consecutivo (' +
          cab.anula_consecutivo +
          '), no dentro de la justificacion, que es solo lo que escribio la persona.',
      };
    },
  );

  // M10-18. UNA TOMA CANCELADA NO CONSUME NUMERACION (decision D1). Es la mitad practica de que la
  //         toma abierta no tenga consecutivo: si lo tomara al abrirse, cada cancelacion dejaria un
  //         numero quemado y la serie TI- tendria huecos que ninguna auditoria podria explicar. Es el
  //         mismo razonamiento del contador transaccional del Paso 7 (asunto P16) y del borrador que
  //         no es un estado de documento (asunto P22).
  await prueba(
    cli,
    'M10-18. Una toma cancelada no consume numeracion de la serie TI-',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-NUM', alm, 10, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const antes = (
        await cli.query(
          "select proximo from public.consecutivos_estado() where tipo = 'toma_inventario'",
        )
      ).rows[0].proximo;

      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const trasIniciar = (
        await cli.query(
          "select proximo from public.consecutivos_estado() where tipo = 'toma_inventario'",
        )
      ).rows[0].proximo;

      await cli.query('select public.cancelar_toma_inventario($1, $2::jsonb)', [
        toma,
        JSON.stringify({
          motivo: 'Se cancela para comprobar que no consume numeracion.',
        }),
      ]);
      const trasCancelar = (
        await cli.query(
          "select proximo from public.consecutivos_estado() where tipo = 'toma_inventario'",
        )
      ).rows[0].proximo;

      // Y la siguiente toma que SI se graba toma ese mismo numero: la serie no tiene hueco.
      const segunda = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [
          segunda,
        ])
      ).rows[0].id;
      await cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 9]);
      const doc = (
        await cli.query('select public.grabar_toma_inventario($1) as c', [segunda])
      ).rows[0].c;
      await comoPostgres(cli);

      return {
        ok: antes === trasIniciar && trasIniciar === trasCancelar && doc === trasCancelar,
        detalle:
          'El proximo consecutivo de la serie era ' +
          antes +
          ', seguia siendo ' +
          trasIniciar +
          ' tras iniciar la toma -una toma abierta no tiene consecutivo- y ' +
          trasCancelar +
          ' tras cancelarla. La toma siguiente que si se grabo tomo ese mismo numero: ' +
          doc +
          '. La serie no quedo con huecos.',
      };
    },
  );

  // M10-19. LAS TRES VISTAS DEL MODULO SE PUEDEN LEER CON LA IDENTIDAD DE LA API, NO SOLO COMO
  //         DUENO DE LA BASE. Esta prueba nace de un defecto que la auditoria del Paso 15 encontro y
  //         que NINGUNA prueba de este banco podia ver, porque todas leian las vistas despues de
  //         comoPostgres.
  //
  //         EL DEFECTO. vw_toma_inventario_linea invocaba una funcion del esquema «interno». En
  //         PostgreSQL, los privilegios sobre las TABLAS de una vista se resuelven segun su dueno (o
  //         segun quien consulta, con security_invoker), pero las FUNCIONES que la vista invoca se
  //         tratan como si se hubieran llamado directamente desde la consulta: quien lee la vista
  //         necesita EXECUTE sobre ellas y USAGE sobre su esquema. «authenticated» no tiene ninguno
  //         de los dos sobre «interno» -la migracion 0001 lo revoca entero-, de modo que la pantalla
  //         de la toma habria fallado con 42501 y no habria cargado ni cabecera ni detalle, con
  //         TODAS las barreras en verde. Es el numeral 7 de la seccion 4 de CLAUDE.md en su forma
  //         mas pura: un defecto que solo aparece con la identidad real del operario.
  //
  //         Por eso esta prueba lee las tres vistas como USUARIO y no como dueno, y por eso
  //         comprueba ademas el contenido: una vista que devolviera cero filas por un recorte
  //         inesperado pasaria una prueba que solo mirara que no hay error.
  await prueba(
    cli,
    'M10-19. Las tres vistas de la toma se leen con la identidad de la API (no solo como dueno)',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-V1', alm, 100, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm, nombre: 'Prueba de vistas' }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
      ).rows[0].id;
      await cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 95]);

      // TODAS las lecturas que siguen se hacen como «authenticated», igual que la pantalla.
      const cab = (
        await cli.query(
          'select lineas_total, lineas_pendientes, lineas_faltante, unidades_netas, ' +
            'unidades_ajuste, responsable_nombre from vw_toma_inventario where id = $1',
          [toma],
        )
      ).rows[0];
      const det = (
        await cli.query(
          'select clasificacion, diferencia_calculada, saldo_actual, ajuste_previsto, ' +
            'ajuste_difiere, desactualizada, contado_por_nombre ' +
            'from vw_toma_inventario_linea where toma_id = $1',
          [toma],
        )
      ).rows[0];
      const posteriores = (
        await cli.query(
          'select count(*)::int as n from vw_toma_movimiento_posterior where toma_id = $1',
          [toma],
        )
      ).rows[0].n;
      // Y la funcion que la vista invoca tiene que ser invocable por el usuario, que es la causa
      // raiz del defecto: si no lo fuera, las dos consultas de arriba ya habrian fallado.
      const predicado = (
        await cli.query(
          'select public.linea_toma_desactualizada($1, $2, $3, $4, $5) as d',
          [95, 0, prod, 'M10-V1', alm],
        )
      ).rows[0].d;
      await comoPostgres(cli);

      return {
        ok:
          Number(cab.lineas_total) === 1 &&
          Number(cab.lineas_pendientes) === 0 &&
          Number(cab.lineas_faltante) === 1 &&
          Number(cab.unidades_netas) === -5 &&
          Number(cab.unidades_ajuste) === -5 &&
          cab.responsable_nombre === 'Lider de prueba' &&
          det.clasificacion === 'faltante' &&
          Number(det.diferencia_calculada) === -5 &&
          Number(det.saldo_actual) === 100 &&
          Number(det.ajuste_previsto) === -5 &&
          det.ajuste_difiere === false &&
          det.desactualizada === false &&
          det.contado_por_nombre === 'Lider de prueba' &&
          posteriores === 0 &&
          predicado === true,
        detalle:
          'Leyendo como authenticated -no como dueno de la base-: la cabecera trae ' +
          cab.lineas_total +
          ' linea(s), ' +
          cab.lineas_faltante +
          ' con faltante, ' +
          cab.unidades_netas +
          ' unidades netas y ' +
          cab.unidades_ajuste +
          ' por ajustar, con el responsable resuelto (' +
          cab.responsable_nombre +
          '); el detalle trae clasificacion ' +
          det.clasificacion +
          ', saldo vigente ' +
          det.saldo_actual +
          ', ajuste previsto ' +
          det.ajuste_previsto +
          ' y desactualizada ' +
          det.desactualizada +
          '; la vista de movimientos posteriores responde (' +
          posteriores +
          ' filas) y la funcion que esas vistas invocan es ejecutable por el usuario (' +
          predicado +
          '). Antes de la correccion, las dos primeras consultas habrian fallado con 42501.',
      };
    },
  );

  // M10-20. UNA TOMA SIN LINEAS NO PRODUCE DOCUMENTO (decision D4). Ocurre al iniciar la toma de un
  //         almacen sin existencia alguna. Grabarla emitiria un documento de la serie TI- con cero
  //         movimientos, que en el historico sugiere que se conto algo. La prueba la senalo la
  //         auditoria del Paso 15 como rechazo sin cobertura.
  await prueba(
    cli,
    'M10-20. Una toma sin lineas no se graba: MDVAL, y no consume numeracion',
    async () => {
      await sembrarUsuarios(cli);
      // Un almacen recien creado y SIN existencia: la fotografia no trae ninguna linea.
      const alm = await crearAlmacenAislado(cli);

      await comoUsuario(cli, U.lider);
      const antes = (
        await cli.query(
          "select proximo from public.consecutivos_estado() where tipo = 'toma_inventario'",
        )
      ).rows[0].proximo;
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const lineas = (
        await cli.query(
          'select count(*)::int as n from toma_inventario_linea where toma_id = $1',
          [toma],
        )
      ).rows[0].n;

      const err = await esperarFallo(
        cli,
        () => cli.query('select public.grabar_toma_inventario($1)', [toma]),
        (c) => comoUsuario(c, U.lider),
      );

      await comoUsuario(cli, U.lider);
      const despues = (
        await cli.query(
          "select proximo from public.consecutivos_estado() where tipo = 'toma_inventario'",
        )
      ).rows[0].proximo;
      await comoPostgres(cli);

      return {
        ok:
          lineas === 0 &&
          err?.code === 'MDVAL' &&
          err.message.includes('ninguna línea') &&
          antes === despues,
        detalle:
          'La toma de un almacen sin existencia quedo con ' +
          lineas +
          ' lineas y el grabado se rechazo con ' +
          err?.code +
          ' (MDVAL): "' +
          primeraLinea(err?.message ?? '') +
          '". El proximo consecutivo de la serie no se movio (' +
          antes +
          ' antes, ' +
          despues +
          ' despues).',
      };
    },
  );

  // M10-21. EL ALMACEN ASIGNADO SE EXIGE TAMBIEN EN INICIAR, CANCELAR Y GRABAR, no solo al capturar.
  //         M10-12 cubre la captura con un usuario sin el almacen; esta cubre las tres operaciones de
  //         CIERRE con un usuario que SI tiene la facultad (toma_inventario/cerrar) y NO tiene el
  //         almacen. Es la distincion que la decision D5 obliga a sostener: el permiso dice QUE puede
  //         hacer el rol y el almacen asignado dice DONDE. La senalo la auditoria del Paso 15 como
  //         cobertura parcial.
  await prueba(
    cli,
    'M10-21. Con la facultad de cerrar pero sin el almacen asignado: MDPER al iniciar, cancelar y grabar',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      // Un almacen que NO se asigna a nadie, creado por el MISMO ayudante con { asignar: false }.
      // La primera version lo insertaba a mano con el codigo 'Z9' y eso incumplia
      // chk_almacen_codigo_dos_digitos: el codigo de un almacen son dos digitos. Dejarlo en manos
      // del ayudante evita que una prueba vuelva a inventar un formato que la tabla no admite.
      const alm = await crearAlmacenAislado(cli, 'general', { asignar: false });
      await sembrarStock(cli, prod, 'M10-Z9', alm, 50, '2028-05-01');

      // El lider tiene toma_inventario/cerrar, y no tiene este almacen asignado.
      const alIniciar = await esperarFallo(
        cli,
        () =>
          cli.query('select public.iniciar_toma_inventario($1::jsonb)', [
            JSON.stringify({ almacen_codigo: alm }),
          ]),
        (c) => comoUsuario(c, U.lider),
      );

      // Para ejercitar cancelar y grabar hace falta una toma de ese almacen, que se crea como DUENO
      // base -saltando la funcion- porque ningun usuario de la API puede crearla.
      await comoPostgres(cli);
      const toma = (
        await cli.query(
          'insert into toma_inventario (almacen_codigo, estado, responsable_id, marca_kardex) ' +
            "values ($1,'en_conteo',$2,0) returning id",
          [alm, U.lider],
        )
      ).rows[0].id;
      await cli.query(
        'insert into toma_inventario_linea (toma_id, producto_codigo, lote, saldo_teorico, ' +
          'conteo_fisico, contado_por, contado_en, marca_kardex_linea) ' +
          "values ($1,$2,'M10-Z9',50,48,$3,now(),0)",
        [toma, prod, U.lider],
      );

      const alGrabar = await esperarFallo(
        cli,
        () => cli.query('select public.grabar_toma_inventario($1)', [toma]),
        (c) => comoUsuario(c, U.lider),
      );
      const alCancelar = await esperarFallo(
        cli,
        () =>
          cli.query('select public.cancelar_toma_inventario($1, $2::jsonb)', [
            toma,
            JSON.stringify({ motivo: 'Intento sobre un almacen que no tiene asignado.' }),
          ]),
        (c) => comoUsuario(c, U.lider),
      );

      // Y tampoco la ve: la politica de lectura filtra por almacen asignado.
      await comoUsuario(cli, U.lider);
      const quever = (
        await cli.query(
          'select count(*)::int as n from vw_toma_inventario where id = $1',
          [toma],
        )
      ).rows[0].n;
      await comoPostgres(cli);
      const s = await saldo(cli, prod, 'M10-Z9', alm);

      return {
        ok:
          alIniciar?.code === 'MDPER' &&
          alGrabar?.code === 'MDPER' &&
          alCancelar?.code === 'MDPER' &&
          quever === 0 &&
          s === 50,
        detalle:
          'El lider, que SI tiene toma_inventario/cerrar, fue rechazado en el almacen ' +
          alm +
          ', que no tiene asignado, al iniciar (' +
          alIniciar?.code +
          '), al grabar (' +
          alGrabar?.code +
          ') y al cancelar (' +
          alCancelar?.code +
          '), las tres con MDPER: la facultad no alcanza sin el almacen asignado. Tampoco ve la toma ' +
          'por la vista (' +
          quever +
          ' de 1) y el saldo quedo intacto en ' +
          s +
          ' (50).',
      };
    },
  );

  // M10-22. EL AJUSTE SE CALCULA CONTRA EL SALDO VIGENTE, Y LA BASE LO ANUNCIA ANTES DE GRABAR.
  //         Es el hallazgo GRAVE de la auditoria del Paso 15, y el caso es contraintuitivo, de modo
  //         que conviene que quede fijado por una prueba.
  //
  //         EL CASO. Fotografia 100. Entra una recepcion de 734 ANTES de que el operario registre el
  //         conteo. El operario cuenta 100, porque la mercancia no llego al estante. Esa linea NO
  //         esta desactualizada -y con razon: la marca de agua se guarda al contar, de modo que el
  //         movimiento es ANTERIOR al conteo y el conteo es verdadero-, pero el saldo del sistema ya
  //         es 834. El ajuste correcto es -734 y es lo que la base aplica; lo que estaba mal era la
  //         pantalla, que mostraba «Sin diferencia» porque comparaba contra la fotografia. Ahora la
  //         vista anuncia las dos cifras y marca la discrepancia.
  await prueba(
    cli,
    'M10-22. El ajuste se calcula contra el saldo vigente, la vista lo anuncia y el saldo final es el conteo',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const prod = await crearProductoAislado(cli);
      await sembrarStock(cli, prod, 'M10-AJ', alm, 100, '2028-05-01');

      await comoUsuario(cli, U.lider);
      const toma = (
        await cli.query('select public.iniciar_toma_inventario($1::jsonb) as t', [
          JSON.stringify({ almacen_codigo: alm }),
        ])
      ).rows[0].t;
      const linea = (
        await cli.query('select id from toma_inventario_linea where toma_id = $1', [toma])
      ).rows[0].id;

      // La recepcion entra ANTES del conteo.
      await comoPostgres(cli);
      await cli.query(
        'insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, usuario_id) ' +
          "values ('M10-AJ-REC','recepcion','F-M10-AJ',$1,'cerrada',$2)",
        [alm, U.lider],
      );
      await cli.query(
        'insert into movimiento_kardex (documento_consecutivo, producto_codigo, lote, ' +
          'fecha_vencimiento, almacen_codigo, signo, cantidad, clase, usuario_id) ' +
          "values ('M10-AJ-REC',$1,'M10-AJ','2028-05-01',$2,'entrada',734,'recepcion',$3)",
        [prod, alm, U.lider],
      );

      // Y el operario cuenta 100 DESPUES, de modo que su conteo es posterior al movimiento.
      await comoUsuario(cli, U.lider);
      await cli.query('select public.registrar_conteo_toma($1, $2)', [linea, 100]);

      const v = (
        await cli.query(
          'select clasificacion, diferencia_calculada, saldo_actual, ajuste_previsto, ' +
            'ajuste_difiere, desactualizada from vw_toma_inventario_linea where id = $1',
          [linea],
        )
      ).rows[0];
      const cab = (
        await cli.query(
          'select unidades_netas, unidades_ajuste, lineas_ajuste_distinto, ' +
            'lineas_desactualizadas from vw_toma_inventario where id = $1',
          [toma],
        )
      ).rows[0];

      const doc = (
        await cli.query('select public.grabar_toma_inventario($1) as c', [toma])
      ).rows[0].c;
      await comoPostgres(cli);
      const s = await saldo(cli, prod, 'M10-AJ', alm);
      const mov = (
        await cli.query(
          'select signo, cantidad from movimiento_kardex where documento_consecutivo = $1',
          [doc],
        )
      ).rows;
      const fila = (
        await cli.query(
          'select diferencia, ajuste_aplicado from toma_inventario_linea where id = $1',
          [linea],
        )
      ).rows[0];

      return {
        ok:
          // La linea NO esta desactualizada: el conteo es posterior al movimiento.
          v.desactualizada === false &&
          // Contra la fotografia no hay diferencia...
          v.clasificacion === 'sin_diferencia' &&
          Number(v.diferencia_calculada) === 0 &&
          // ...pero el saldo vigente es 834 y el ajuste real es -734, y la vista lo dice.
          Number(v.saldo_actual) === 834 &&
          Number(v.ajuste_previsto) === -734 &&
          v.ajuste_difiere === true &&
          Number(cab.unidades_netas) === 0 &&
          Number(cab.unidades_ajuste) === -734 &&
          Number(cab.lineas_ajuste_distinto) === 1 &&
          Number(cab.lineas_desactualizadas) === 0 &&
          // Y el grabado deja el saldo EXACTAMENTE en el conteo.
          mov.length === 1 &&
          mov[0].signo === 'salida' &&
          Number(mov[0].cantidad) === 734 &&
          s === 100 &&
          // Las dos cifras quedan escritas en la linea del documento.
          Number(fila.diferencia) === 0 &&
          Number(fila.ajuste_aplicado) === -734,
        detalle:
          'Fotografia 100, entra una recepcion de 734 y DESPUES el operario cuenta 100. La linea no ' +
          'esta desactualizada (' +
          v.desactualizada +
          ') porque el conteo es posterior al movimiento, y contra la fotografia se clasifica como ' +
          v.clasificacion +
          ' con diferencia ' +
          v.diferencia_calculada +
          '. Pero el saldo vigente es ' +
          v.saldo_actual +
          ' y el ajuste real es ' +
          v.ajuste_previsto +
          ', y la vista lo marca (ajuste_difiere ' +
          v.ajuste_difiere +
          ', ' +
          cab.lineas_ajuste_distinto +
          ' linea en la cabecera, ' +
          cab.unidades_ajuste +
          ' unidades por ajustar frente a ' +
          cab.unidades_netas +
          ' contadas). El grabado escribio una salida de ' +
          mov[0]?.cantidad +
          ' y el saldo quedo en ' +
          s +
          ' (100), exactamente el conteo; la linea guarda diferencia ' +
          fila.diferencia +
          ' y ajuste aplicado ' +
          fila.ajuste_aplicado +
          '.',
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // Paso 16. Designacion de los firmantes del acta de recepcion (migracion 0043), prefijo M16.
  //
  // El defecto que cierra la funcion public.firmantes_acta_recepcion es el del numeral 7 de la
  // seccion 4 de CLAUDE.md: el acta leia los firmantes de la tabla usuario, cuya politica deja ver
  // a cada usuario solo su propia fila, y salia con nombres para el superadministrador y sin ellos
  // para el auxiliar. Las pruebas M16-01 y M16-02 van juntas a proposito: la respuesta se calcula
  // en la base Y la tabla sigue cerrada.
  //
  // Identificadores fabricados: el almacen con crearAlmacenAislado (codigo de dos digitos buscado
  // libre en la tabla viva, restriccion 12 del motor); el consecutivo del documento con un prefijo
  // propio PRUEBA-M16-n (documento.consecutivo es text libre, sin restriccion de formato, migracion
  // 0006); los usuarios son los de sembrarUsuarios. Ningun producto hace falta: la funcion no mira
  // lineas. La fila de configuracion_institucion la crea la propia prueba si no existe, para dar el
  // mismo conteo sobre una base reconstruida y sobre una con datos (restriccion 6 del motor).
  // -----------------------------------------------------------------------------------------
  console.log('\n=== Pruebas del Paso 16: firmantes del acta de recepcion ===\n');

  let secuenciaActaM16 = 0;

  // Garantiza que exista la fila unica (id = 1) y deja las dos designaciones en nulo. Los datos
  // obligatorios son los de la tabla (migracion 0004); on conflict do nothing respeta la fila real.
  const prepararConfiguracionM16 = async () => {
    await cli.query(
      `insert into configuracion_institucion
         (id, razon_social, tipo_identificacion, numero_identificacion, sigla_institucional)
       values (1, 'Institucion de prueba', 'NIT', '900000000', 'PRB')
       on conflict (id) do nothing`,
    );
    await cli.query(
      `update configuracion_institucion
          set firmante_responsable_tecnico_id = null, firmante_lider_biomedico_id = null
        where id = 1`,
    );
  };

  // Crea un documento registrado por U.lider. Para recepcion lleva factura y almacen de destino.
  // Devuelve el consecutivo.
  const crearActaM16 = async (almacen, tipo = 'recepcion') => {
    secuenciaActaM16 += 1;
    const consecutivo = `PRUEBA-M16-${secuenciaActaM16}`;
    if (tipo === 'recepcion') {
      await cli.query(
        `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado, usuario_id)
         values ($1, 'recepcion', 'F-M16', $2, 'cerrada', $3)`,
        [consecutivo, almacen, U.lider],
      );
    } else {
      await cli.query(
        `insert into documento (consecutivo, tipo, almacen_origen, estado, usuario_id)
         values ($1, $2::tipo_documento, $3, 'cerrada', $4)`,
        [consecutivo, tipo, almacen, U.lider],
      );
    }
    return consecutivo;
  };

  // Siembra completa: usuarios, almacen, designaciones con cargo, acta registrada por U.lider.
  // Responsable tecnico = U.tecnico, lider biomedico = U.ajeno; ninguno es quien consulta (U.aux).
  const sembrarActaM16 = async () => {
    await sembrarUsuarios(cli);
    await prepararConfiguracionM16();
    const alm = await crearAlmacenAislado(cli);
    await cli.query(`update usuario set cargo = 'Lider de almacen' where id = $1`, [
      U.lider,
    ]);
    await cli.query(`update usuario set cargo = 'Quimico farmaceutico' where id = $1`, [
      U.tecnico,
    ]);
    await cli.query(`update usuario set cargo = 'Ingeniero biomedico' where id = $1`, [
      U.ajeno,
    ]);
    await cli.query(
      `update configuracion_institucion
          set firmante_responsable_tecnico_id = $1, firmante_lider_biomedico_id = $2
        where id = 1`,
      [U.tecnico, U.ajeno],
    );
    const consecutivo = await crearActaM16(alm);
    return { alm, consecutivo };
  };

  const firmantesComo = async (usuario, consecutivo) => {
    await comoUsuario(cli, usuario);
    const r = await cli.query(
      'select rol_firmante, nombre, cargo, designado from public.firmantes_acta_recepcion($1)',
      [consecutivo],
    );
    await comoPostgres(cli);
    return r.rows;
  };

  // M16-01. REGLA: CLAUDE.md numeral 7. Un auxiliar que NO grabo el acta ve los tres firmantes con
  //         nombre y cargo, los mismos que ve el superadministrador. Es la prueba que impide que el
  //         defecto vuelva sin que nadie lo note.
  await prueba(
    cli,
    'M16-01. El auxiliar que no grabo el acta recibe los tres firmantes con nombre y cargo, igual que el superadministrador',
    async () => {
      const { consecutivo } = await sembrarActaM16();
      const comoAux = await firmantesComo(U.aux, consecutivo);
      const comoSuper = await firmantesComo(U.super, consecutivo);
      const esperado = [
        ['auxiliar_registro', 'Lider de prueba', 'Lider de almacen', true],
        ['responsable_tecnico', 'Tecnico de prueba', 'Quimico farmaceutico', true],
        ['lider_biomedico', 'Ajeno de prueba', 'Ingeniero biomedico', true],
      ];
      const coincide = (filas) =>
        filas.length === 3 &&
        esperado.every(
          (e, i) =>
            filas[i].rol_firmante === e[0] &&
            filas[i].nombre === e[1] &&
            filas[i].cargo === e[2] &&
            filas[i].designado === e[3],
        );
      return {
        ok: coincide(comoAux) && coincide(comoSuper),
        detalle:
          'Leida con la identidad del auxiliar (que no registro el acta ni es firmante) la funcion ' +
          'devuelve ' +
          comoAux.map((f) => `${f.rol_firmante}=${f.nombre}/${f.cargo}`).join('; ') +
          '; con la del superadministrador devuelve lo mismo. Antes del Paso 16 el auxiliar recibia ' +
          'los bloques sin nombre.',
      };
    },
  );

  // M16-02. REGLA: numeral 7, reverso. La tabla usuario NO se abrio: el mismo auxiliar, con un select
  //         directo, no obtiene la fila del responsable tecnico. Control positivo: si ve la propia.
  await prueba(
    cli,
    'M16-02. El mismo auxiliar no puede leer la fila del responsable tecnico en la tabla usuario (la lectura no se abrio)',
    async () => {
      await sembrarActaM16();
      await comoUsuario(cli, U.aux);
      const ajena = await cli.query('select id from usuario where id = $1', [U.tecnico]);
      const todas = await cli.query('select id from usuario');
      const propia = await cli.query('select id from usuario where id = $1', [U.aux]);
      await comoPostgres(cli);
      return {
        ok: ajena.rowCount === 0 && todas.rowCount === 1 && propia.rowCount === 1,
        detalle:
          `Select directo sobre usuario como auxiliar: la fila del responsable tecnico devuelve ` +
          `${ajena.rowCount} fila(s), el listado completo ${todas.rowCount} (solo la propia) y la ` +
          `propia ${propia.rowCount}. La tabla sigue cerrada; el nombre llega por la funcion.`,
      };
    },
  );

  // M16-03. REGLA: la funcion devuelve SIEMPRE tres filas en el orden declarado, aun sin ninguna
  //         designacion.
  await prueba(
    cli,
    'M16-03. La funcion devuelve siempre tres filas, en el orden declarado, incluso sin designaciones',
    async () => {
      await sembrarUsuarios(cli);
      await prepararConfiguracionM16();
      const alm = await crearAlmacenAislado(cli);
      const consecutivo = await crearActaM16(alm);
      const filas = await firmantesComo(U.aux, consecutivo);
      const orden = filas.map((f) => f.rol_firmante).join(',');
      return {
        ok: orden === 'auxiliar_registro,responsable_tecnico,lider_biomedico',
        detalle: `Sin ninguna designacion la funcion devuelve ${filas.length} fila(s) en el orden: ${orden}.`,
      };
    },
  );

  // M16-04. REGLA: sin designacion, los dos bloques designables llegan con designado = false y
  //         nombre nulo; el del auxiliar de registro si trae nombre (quien grabo el acta).
  await prueba(
    cli,
    'M16-04. Sin designacion, responsable tecnico y lider biomedico llegan con designado en false y nombre nulo',
    async () => {
      await sembrarUsuarios(cli);
      await prepararConfiguracionM16();
      const alm = await crearAlmacenAislado(cli);
      const consecutivo = await crearActaM16(alm);
      const f = await firmantesComo(U.aux, consecutivo);
      return {
        ok:
          f.length === 3 &&
          f[0].designado === true &&
          f[0].nombre === 'Lider de prueba' &&
          f[1].designado === false &&
          f[1].nombre === null &&
          f[1].cargo === null &&
          f[2].designado === false &&
          f[2].nombre === null &&
          f[2].cargo === null,
        detalle:
          `Sin designacion: responsable tecnico designado=${f[1]?.designado} nombre=${f[1]?.nombre}; ` +
          `lider biomedico designado=${f[2]?.designado} nombre=${f[2]?.nombre}; el auxiliar de ` +
          `registro conserva su nombre (${f[0]?.nombre}).`,
      };
    },
  );

  // M16-05. REGLA: un designado inactivo se trata como no designado, pero la designacion NO se borra
  //         y reactivarlo la restituye (decision sujeta a revision del propietario, migracion 0043).
  await prueba(
    cli,
    'M16-05. Un designado inactivo se devuelve como no designado y la designacion se conserva',
    async () => {
      const { consecutivo } = await sembrarActaM16();
      await cli.query(`update usuario set estado = 'inactivo' where id = $1`, [
        U.tecnico,
      ]);
      const inactivo = await firmantesComo(U.aux, consecutivo);
      const guardada = (
        await cli.query(
          'select firmante_responsable_tecnico_id as id from configuracion_institucion where id = 1',
        )
      ).rows[0].id;
      await cli.query(`update usuario set estado = 'activo' where id = $1`, [U.tecnico]);
      const reactivado = await firmantesComo(U.aux, consecutivo);
      return {
        ok:
          inactivo[1].designado === false &&
          inactivo[1].nombre === null &&
          inactivo[1].cargo === null &&
          guardada === U.tecnico &&
          reactivado[1].designado === true &&
          reactivado[1].nombre === 'Tecnico de prueba',
        detalle:
          `Inactivo: designado=${inactivo[1].designado}, nombre=${inactivo[1].nombre}; la columna ` +
          `conserva el valor (${guardada === U.tecnico ? 'si' : 'no'}); reactivado vuelve a ` +
          `${reactivado[1].nombre} (control positivo).`,
      };
    },
  );

  // M16-06. REGLA: integridad referencial. La clave foranea rechaza designar a un usuario que no
  //         existe.
  await prueba(
    cli,
    'M16-06. No se puede designar a un usuario que no existe (clave foranea, 23503)',
    async () => {
      await sembrarUsuarios(cli);
      await prepararConfiguracionM16();
      const e1 = await esperarFallo(cli, () =>
        cli.query(
          `update configuracion_institucion
              set firmante_responsable_tecnico_id = gen_random_uuid() where id = 1`,
        ),
      );
      const e2 = await esperarFallo(cli, () =>
        cli.query(
          `update configuracion_institucion
              set firmante_lider_biomedico_id = gen_random_uuid() where id = 1`,
        ),
      );
      return {
        ok: e1 !== null && e1.code === '23503' && e2 !== null && e2.code === '23503',
        detalle:
          `Designar un identificador inexistente como responsable tecnico: ${e1?.code ?? 'aceptado'}; ` +
          `como lider biomedico: ${e2?.code ?? 'aceptado'} (se esperaba 23503 en ambos).`,
      };
    },
  );

  // M16-07. REGLA: solo el superadministrador escribe la designacion. Sin politica de update que lo
  //         admita, la RLS NO lanza error: el update afecta cero filas. Se afirma lo que ocurre (cero
  //         filas, valor intacto) y se contrasta con el superadministrador (una fila, valor cambiado).
  await prueba(
    cli,
    'M16-07. Solo el superadministrador escribe la designacion: el update del auxiliar no modifica ninguna fila',
    async () => {
      await sembrarUsuarios(cli);
      await prepararConfiguracionM16();
      await comoUsuario(cli, U.aux);
      const aux = await cli.query(
        'update configuracion_institucion set firmante_responsable_tecnico_id = $1 where id = 1',
        [U.aux],
      );
      await comoPostgres(cli);
      const tras = (
        await cli.query(
          'select firmante_responsable_tecnico_id as id from configuracion_institucion where id = 1',
        )
      ).rows[0].id;
      await comoUsuario(cli, U.super);
      const sup = await cli.query(
        'update configuracion_institucion set firmante_responsable_tecnico_id = $1 where id = 1',
        [U.tecnico],
      );
      await comoPostgres(cli);
      const despues = (
        await cli.query(
          'select firmante_responsable_tecnico_id as id from configuracion_institucion where id = 1',
        )
      ).rows[0].id;
      return {
        ok:
          aux.rowCount === 0 &&
          tras === null &&
          sup.rowCount === 1 &&
          despues === U.tecnico,
        detalle:
          `Update del auxiliar: ${aux.rowCount} fila(s) afectadas, columna ${tras === null ? 'intacta' : 'CAMBIADA'}; ` +
          `update del superadministrador: ${sup.rowCount} fila(s), columna ${despues === U.tecnico ? 'cambiada' : 'intacta'}.`,
      };
    },
  );

  // M16-08. REGLA: sin sesion la funcion se niega con MDSES. Dos casos: claims sin sub, y un sub
  //         que no corresponde a ningun usuario.
  await prueba(
    cli,
    'M16-08. Sin sesion, o con un usuario inexistente, la funcion se niega con MDSES',
    async () => {
      await sembrarUsuarios(cli);
      await prepararConfiguracionM16();
      const alm = await crearAlmacenAislado(cli);
      const consecutivo = await crearActaM16(alm);
      const consulta = () =>
        cli.query('select * from public.firmantes_acta_recepcion($1)', [consecutivo]);
      const sinSub = await esperarFallo(cli, consulta, async (c) => {
        await c.query(`select set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({ role: 'authenticated' }),
        ]);
        await c.query('set role authenticated');
      });
      const desconocido = await esperarFallo(cli, consulta, (c) =>
        comoUsuario(c, '99999999-0000-0000-0000-000000000016'),
      );
      return {
        ok:
          sinSub !== null &&
          sinSub.code === 'MDSES' &&
          desconocido !== null &&
          desconocido.code === 'MDSES',
        detalle:
          `Sin sub en el token: ${sinSub?.code ?? 'aceptado'}; con un sub inexistente: ` +
          `${desconocido?.code ?? 'aceptado'} (se esperaba MDSES en ambos).`,
      };
    },
  );

  // M16-09. REGLA: dato de entrada invalido. Consecutivo inexistente, vacio o de un documento que
  //         no es recepcion: MDVAL. Control positivo: el acta de recepcion si se resuelve.
  await prueba(
    cli,
    'M16-09. Un consecutivo inexistente, vacio o que no es de recepcion se niega con MDVAL',
    async () => {
      await sembrarUsuarios(cli);
      await prepararConfiguracionM16();
      const alm = await crearAlmacenAislado(cli);
      const recepcion = await crearActaM16(alm);
      const otro = await crearActaM16(alm, 'acta_entrega');
      const llamar = (valor) => () =>
        cli.query('select * from public.firmantes_acta_recepcion($1)', [valor]);
      const como = (c) => comoUsuario(c, U.aux);
      const eNoExiste = await esperarFallo(cli, llamar('PRUEBA-M16-NO-EXISTE'), como);
      const eVacio = await esperarFallo(cli, llamar('  '), como);
      const eTipo = await esperarFallo(cli, llamar(otro), como);
      const control = await firmantesComo(U.aux, recepcion);
      return {
        ok:
          [eNoExiste, eVacio, eTipo].every((e) => e !== null && e.code === 'MDVAL') &&
          control.length === 3,
        detalle:
          `Inexistente: ${eNoExiste?.code ?? 'aceptado'}; vacio: ${eVacio?.code ?? 'aceptado'}; ` +
          `acta de entrega: ${eTipo?.code ?? 'aceptado'} (se esperaba MDVAL); el acta de recepcion ` +
          `si se resuelve (${control.length} filas).`,
      };
    },
  );

  // M16-10. REGLA: alcance por almacen. El acta de un almacen no asignado al usuario se niega con
  //         MDPER (mismo predicado almacen_asignado que las politicas). Control positivo: el
  //         superadministrador, que no necesita asignacion, si la lee.
  await prueba(
    cli,
    'M16-10. El acta de un almacen no asignado al usuario se niega con MDPER (acotada con almacen_asignado)',
    async () => {
      await sembrarUsuarios(cli);
      await prepararConfiguracionM16();
      // Almacen sin asignar a nadie: ni el auxiliar ni el usuario ajeno lo alcanzan.
      const alm = await crearAlmacenAislado(cli, 'general', { asignar: false });
      const consecutivo = await crearActaM16(alm);
      const llamar = () =>
        cli.query('select * from public.firmantes_acta_recepcion($1)', [consecutivo]);
      const eAjeno = await esperarFallo(cli, llamar, (c) => comoUsuario(c, U.ajeno));
      const eAux = await esperarFallo(cli, llamar, (c) => comoUsuario(c, U.aux));
      const delSuper = await firmantesComo(U.super, consecutivo);
      return {
        ok:
          eAjeno !== null &&
          eAjeno.code === 'MDPER' &&
          eAux !== null &&
          eAux.code === 'MDPER' &&
          delSuper.length === 3,
        detalle:
          `Almacen sin asignar: usuario ajeno ${eAjeno?.code ?? 'aceptado'}, auxiliar ` +
          `${eAux?.code ?? 'aceptado'} (se esperaba MDPER); el superadministrador recibe ` +
          `${delSuper.length} filas.`,
      };
    },
  );

  // M16-11. REGLA: numeral 8 de la seccion 4 (hermana de M10-19). La funcion es EJECUTABLE por la
  //         identidad de la API: se invoca como authenticated, y se comprueba en el catalogo que
  //         authenticated puede ejecutarla y que anon y PUBLIC no. Una prueba escrita como dueno
  //         de la base no veria que falta el grant execute.
  await prueba(
    cli,
    'M16-11. La funcion es ejecutable por authenticated y no por anon (identidad de la API, no del dueno)',
    async () => {
      const { consecutivo } = await sembrarActaM16();
      const filas = await firmantesComo(U.aux, consecutivo);
      const p = (
        await cli.query(
          `select has_function_privilege('authenticated', f.oid, 'EXECUTE') as auth,
                  has_function_privilege('anon', f.oid, 'EXECUTE') as anon,
                  f.prosecdef as definer
             from (select to_regprocedure('public.firmantes_acta_recepcion(text)')::oid as oid) r
             join pg_proc f on f.oid = r.oid`,
        )
      ).rows[0];
      return {
        ok:
          filas.length === 3 && p.auth === true && p.anon === false && p.definer === true,
        detalle:
          `Invocada como authenticated devuelve ${filas.length} filas; en el catalogo, ejecutable por ` +
          `authenticated=${p.auth}, por anon=${p.anon}; security definer=${p.definer}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // Paso 16, segunda parte: acta de entrega y orden de pedido (migracion 0043, M16-12 en adelante).
  //
  // La auditoria del paso encontro el defecto del numeral 7 en dos documentos mas: el acta de
  // entrega y la orden de pedido imprimian nombres leidos de la tabla usuario. Las cierran
  // public.firmantes_acta_entrega y public.firmantes_orden_pedido, ambas apoyadas en el ayudante
  // interno.documento_para_impresion. Mismos principios de siembra que el bloque anterior: almacen
  // con crearAlmacenAislado (codigo buscado libre), consecutivos propios PRUEBA-M16-E-n y
  // PRUEBA-M16-O-n, y un usuario propio sin almacenes que crea la prueba.
  // -----------------------------------------------------------------------------------------
  console.log(
    '\n=== Pruebas del Paso 16: firmantes del acta de entrega y la orden de pedido ===\n',
  );

  const U_SIN_ALMACEN = '77777777-7777-7777-7777-777777777716';
  let secuenciaDocM16b = 0;

  // Crea un usuario activo SIN ningun almacen asignado (auxiliar_almacen).
  const crearUsuarioSinAlmacenM16 = async () => {
    await cli.query(
      `insert into auth.users (id, email) values ($1, 'sinalmacen@prueba.medirix')`,
      [U_SIN_ALMACEN],
    );
    await cli.query(
      `insert into usuario (id, correo, nombre_completo, rol)
       values ($1, 'sinalmacen@prueba.medirix', 'Sin almacen de prueba', 'auxiliar_almacen')`,
      [U_SIN_ALMACEN],
    );
  };

  // Acta de entrega (tipo acta_entrega) grabada por `autor`, con almacen de origen.
  const crearEntregaM16 = async (almacen, autor) => {
    secuenciaDocM16b += 1;
    const consecutivo = `PRUEBA-M16-E-${secuenciaDocM16b}`;
    await cli.query(
      `insert into documento (consecutivo, tipo, almacen_origen, estado, usuario_id)
       values ($1, 'acta_entrega', $2, 'cerrada', $3)`,
      [consecutivo, almacen, autor],
    );
    return consecutivo;
  };

  // Orden de pedido (sin almacen) creada por `autor`; con cierre a mano si se indica `cerradaPor`.
  const crearOrdenM16 = async (autor, cerradaPor = null) => {
    secuenciaDocM16b += 1;
    const consecutivo = `PRUEBA-M16-O-${secuenciaDocM16b}`;
    if (cerradaPor === null) {
      await cli.query(
        `insert into documento (consecutivo, tipo, estado, usuario_id)
         values ($1, 'orden_pedido', 'abierta', $2)`,
        [consecutivo, autor],
      );
    } else {
      await cli.query(
        `insert into documento (consecutivo, tipo, estado, usuario_id, cierre_manual,
                                justificacion_cierre, cerrada_por)
         values ($1, 'orden_pedido', 'cerrada', $2, true, $3, $4)`,
        [consecutivo, autor, MOTIVO_LARGO, cerradaPor],
      );
    }
    return consecutivo;
  };

  const firmantesDocComo = async (funcion, usuario, consecutivo) => {
    await comoUsuario(cli, usuario);
    const r = await cli.query(
      `select rol_firmante, nombre, cargo, designado from public.${funcion}($1)`,
      [consecutivo],
    );
    await comoPostgres(cli);
    return r.rows;
  };

  // Siembra: usuarios, cargos, almacen aislado (asignado a aux, lider y tecnico) y una salida grabada
  // por U.aux. Devuelve el almacen y el consecutivo del acta de entrega.
  const sembrarEntregaM16 = async () => {
    await sembrarUsuarios(cli);
    await cli.query(`update usuario set cargo = 'Auxiliar de almacen' where id = $1`, [
      U.aux,
    ]);
    await cli.query(`update usuario set cargo = 'Lider de almacen' where id = $1`, [
      U.lider,
    ]);
    const alm = await crearAlmacenAislado(cli);
    const consecutivo = await crearEntregaM16(alm, U.aux);
    return { alm, consecutivo };
  };

  // M16-12. REGLA: CLAUDE.md numeral 7 en el acta de entrega. Una salida grabada por el auxiliar,
  //         leida por OTRO usuario con el mismo almacen asignado, devuelve nombre y cargo de quien
  //         entrego. Antes de la correccion devolvia nulo.
  await prueba(
    cli,
    'M16-12. Otro usuario del mismo almacen recibe el nombre y el cargo de quien entrego (acta de entrega)',
    async () => {
      const { consecutivo } = await sembrarEntregaM16();
      const comoLider = await firmantesDocComo(
        'firmantes_acta_entrega',
        U.lider,
        consecutivo,
      );
      const comoSuper = await firmantesDocComo(
        'firmantes_acta_entrega',
        U.super,
        consecutivo,
      );
      const bien = (f) =>
        f.length === 1 &&
        f[0].rol_firmante === 'responsable_entrega' &&
        f[0].nombre === 'Auxiliar de prueba' &&
        f[0].cargo === 'Auxiliar de almacen' &&
        f[0].designado === true;
      return {
        ok: bien(comoLider) && bien(comoSuper),
        detalle:
          `La salida la grabo el auxiliar; leida por el lider (otro usuario, mismo almacen) devuelve ` +
          `${comoLider[0]?.nombre}/${comoLider[0]?.cargo}, y por el superadministrador lo mismo. ` +
          `Antes del cierre devolvia nulo.`,
      };
    },
  );

  // M16-13. REGLA: numeral 7 en la orden de pedido. Una orden leida por un usuario distinto de su
  //         autor devuelve el nombre de quien autoriza; y, como la orden no pertenece a ningun
  //         almacen, tambien la lee un usuario sin ningun almacen asignado (politica documento_lectura).
  await prueba(
    cli,
    'M16-13. Una orden leida por otro usuario, incluso sin almacenes asignados, devuelve el nombre de quien autoriza',
    async () => {
      await sembrarUsuarios(cli);
      await crearUsuarioSinAlmacenM16();
      await cli.query(`update usuario set cargo = 'Lider de almacen' where id = $1`, [
        U.lider,
      ]);
      const orden = await crearOrdenM16(U.lider);
      const comoAux = await firmantesDocComo('firmantes_orden_pedido', U.aux, orden);
      const comoSin = await firmantesDocComo(
        'firmantes_orden_pedido',
        U_SIN_ALMACEN,
        orden,
      );
      const bien = (f) =>
        f.length === 2 &&
        f[0].rol_firmante === 'responsable_orden' &&
        f[0].nombre === 'Lider de prueba' &&
        f[0].cargo === 'Lider de almacen' &&
        f[0].designado === true;
      return {
        ok: bien(comoAux) && bien(comoSin),
        detalle:
          `La orden la creo el lider; el auxiliar recibe "${comoAux[0]?.nombre}" y el usuario sin ` +
          `ningun almacen asignado recibe "${comoSin[0]?.nombre}": la orden no tiene almacen y la ve ` +
          `todo usuario activo.`,
      };
    },
  );

  // M16-14. REGLA: numeral 7, reverso. La tabla usuario NO se abrio: el usuario sin almacenes, con un
  //         select directo, no ve la fila del autor de la orden. Control positivo: ve la propia.
  await prueba(
    cli,
    'M16-14. El usuario sin almacenes no puede leer la fila del autor de la orden en la tabla usuario (la lectura no se abrio)',
    async () => {
      await sembrarUsuarios(cli);
      await crearUsuarioSinAlmacenM16();
      await crearOrdenM16(U.lider);
      await comoUsuario(cli, U_SIN_ALMACEN);
      const autor = await cli.query('select id from usuario where id = $1', [U.lider]);
      const todas = await cli.query('select id from usuario');
      const propia = await cli.query('select id from usuario where id = $1', [
        U_SIN_ALMACEN,
      ]);
      await comoPostgres(cli);
      return {
        ok: autor.rowCount === 0 && todas.rowCount === 1 && propia.rowCount === 1,
        detalle:
          `Select directo sobre usuario: la fila del autor devuelve ${autor.rowCount} fila(s), el ` +
          `listado ${todas.rowCount} (solo la propia) y la propia ${propia.rowCount}. La tabla sigue ` +
          `cerrada; el nombre llega por la funcion.`,
      };
    },
  );

  // M16-15. REGLA: la orden devuelve SIEMPRE dos filas, en orden. La segunda llega con designado en
  //         false y nombre nulo si no se cerro a mano, y con nombre y cargo si se cerro a mano.
  await prueba(
    cli,
    'M16-15. La orden devuelve siempre dos filas en orden; la segunda sin designado salvo cierre manual',
    async () => {
      await sembrarUsuarios(cli);
      await cli.query(`update usuario set cargo = 'Quimico farmaceutico' where id = $1`, [
        U.tecnico,
      ]);
      const abierta = await crearOrdenM16(U.lider);
      const cerrada = await crearOrdenM16(U.lider, U.tecnico);
      const a = await firmantesDocComo('firmantes_orden_pedido', U.aux, abierta);
      const c = await firmantesDocComo('firmantes_orden_pedido', U.aux, cerrada);
      const orden = (f) => f.map((x) => x.rol_firmante).join(',');
      return {
        ok:
          orden(a) === 'responsable_orden,cerrada_por' &&
          orden(c) === 'responsable_orden,cerrada_por' &&
          a[1].designado === false &&
          a[1].nombre === null &&
          a[1].cargo === null &&
          c[1].designado === true &&
          c[1].nombre === 'Tecnico de prueba' &&
          c[1].cargo === 'Quimico farmaceutico',
        detalle:
          `Orden sin cierre a mano: ${a.length} filas (${orden(a)}), segunda designado=${a[1]?.designado} ` +
          `nombre=${a[1]?.nombre}. Orden cerrada a mano: ${c.length} filas, segunda designado=` +
          `${c[1]?.designado} nombre=${c[1]?.nombre}/${c[1]?.cargo}.`,
      };
    },
  );

  // M16-16. REGLA: el acta de entrega devuelve exactamente UNA fila ("Recibido por" queda en blanco
  //         a proposito, no se resuelve en la base).
  await prueba(
    cli,
    'M16-16. El acta de entrega devuelve exactamente una fila',
    async () => {
      const { consecutivo } = await sembrarEntregaM16();
      const f = await firmantesDocComo('firmantes_acta_entrega', U.aux, consecutivo);
      return {
        ok: f.length === 1 && f[0].rol_firmante === 'responsable_entrega',
        detalle: `La funcion devuelve ${f.length} fila(s): ${f.map((x) => x.rol_firmante).join(',')}.`,
      };
    },
  );

  // M16-17. REGLA: comprobacion de tipo del ayudante. Cada funcion se niega con MDVAL si el
  //         consecutivo es de OTRO tipo. Control positivo: con el consecutivo de su tipo si responde.
  await prueba(
    cli,
    'M16-17. Cada funcion se niega con MDVAL ante un consecutivo de otro tipo (orden a entrega, entrega a orden)',
    async () => {
      const { consecutivo: entrega } = await sembrarEntregaM16();
      const orden = await crearOrdenM16(U.lider);
      const como = (c) => comoUsuario(c, U.aux);
      const eEntrega = await esperarFallo(
        cli,
        () => cli.query('select * from public.firmantes_acta_entrega($1)', [orden]),
        como,
      );
      const eOrden = await esperarFallo(
        cli,
        () => cli.query('select * from public.firmantes_orden_pedido($1)', [entrega]),
        como,
      );
      const okEntrega = await firmantesDocComo('firmantes_acta_entrega', U.aux, entrega);
      const okOrden = await firmantesDocComo('firmantes_orden_pedido', U.aux, orden);
      return {
        ok:
          eEntrega !== null &&
          eEntrega.code === 'MDVAL' &&
          eOrden !== null &&
          eOrden.code === 'MDVAL' &&
          okEntrega.length === 1 &&
          okOrden.length === 2,
        detalle:
          `Orden pedida a firmantes_acta_entrega: ${eEntrega?.code ?? 'aceptado'}; salida pedida a ` +
          `firmantes_orden_pedido: ${eOrden?.code ?? 'aceptado'} (se esperaba MDVAL en ambos); con su ` +
          `propio tipo responden ${okEntrega.length} y ${okOrden.length} fila(s).`,
      };
    },
  );

  // M16-18. REGLA: sin sesion, o con un usuario inexistente, las dos funciones se niegan con MDSES.
  await prueba(
    cli,
    'M16-18. Sin sesion, o con un usuario inexistente, las dos funciones se niegan con MDSES',
    async () => {
      const { consecutivo: entrega } = await sembrarEntregaM16();
      const orden = await crearOrdenM16(U.lider);
      const sinSesion = async (c) => {
        await c.query(`select set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({ role: 'authenticated' }),
        ]);
        await c.query('set role authenticated');
      };
      const resultados = [];
      for (const [funcion, consecutivo] of [
        ['firmantes_acta_entrega', entrega],
        ['firmantes_orden_pedido', orden],
      ]) {
        const consulta = () =>
          cli.query(`select * from public.${funcion}($1)`, [consecutivo]);
        const e1 = await esperarFallo(cli, consulta, sinSesion);
        const e2 = await esperarFallo(cli, consulta, (c) =>
          comoUsuario(c, '99999999-0000-0000-0000-000000000116'),
        );
        resultados.push([funcion, e1?.code ?? 'aceptado', e2?.code ?? 'aceptado']);
      }
      return {
        ok: resultados.every(([, a, b]) => a === 'MDSES' && b === 'MDSES'),
        detalle:
          resultados
            .map(([f, a, b]) => `${f}: sin sub ${a}, usuario inexistente ${b}`)
            .join('; ') + ' (se esperaba MDSES en los cuatro casos).',
      };
    },
  );

  // M16-19. REGLA: alcance por almacen y guardado contra nulos. La salida de un almacen que el
  //         usuario no tiene asignado se niega con MDPER; en cambio la orden de pedido NO se niega por
  //         esa via, porque no tiene almacen. Si se negara, el guardado contra nulos del predicado de
  //         documento_lectura estaria mal copiado: seria un defecto grave. Control positivo: el
  //         superadministrador si lee la salida.
  await prueba(
    cli,
    'M16-19. La salida de un almacen no asignado se niega con MDPER y la orden de pedido NO se niega por esa via',
    async () => {
      await sembrarUsuarios(cli);
      await crearUsuarioSinAlmacenM16();
      const alm = await crearAlmacenAislado(cli, 'general', { asignar: false });
      const entrega = await crearEntregaM16(alm, U.lider);
      const orden = await crearOrdenM16(U.lider);
      const llamar = () =>
        cli.query('select * from public.firmantes_acta_entrega($1)', [entrega]);
      const eAjeno = await esperarFallo(cli, llamar, (c) => comoUsuario(c, U.ajeno));
      const eSin = await esperarFallo(cli, llamar, (c) => comoUsuario(c, U_SIN_ALMACEN));
      const ordenAjeno = await firmantesDocComo('firmantes_orden_pedido', U.ajeno, orden);
      const ordenSin = await firmantesDocComo(
        'firmantes_orden_pedido',
        U_SIN_ALMACEN,
        orden,
      );
      const entregaSuper = await firmantesDocComo(
        'firmantes_acta_entrega',
        U.super,
        entrega,
      );
      return {
        ok:
          eAjeno !== null &&
          eAjeno.code === 'MDPER' &&
          eSin !== null &&
          eSin.code === 'MDPER' &&
          ordenAjeno.length === 2 &&
          ordenSin.length === 2 &&
          entregaSuper.length === 1,
        detalle:
          `Salida de un almacen sin asignar: usuario ajeno ${eAjeno?.code ?? 'aceptado'}, usuario sin ` +
          `almacenes ${eSin?.code ?? 'aceptado'} (se esperaba MDPER). La orden de pedido, que no tiene ` +
          `almacen, responde ${ordenAjeno.length} filas al ajeno y ${ordenSin.length} al usuario sin ` +
          `almacenes (se esperaban 2). El superadministrador lee la salida (${entregaSuper.length} fila).`,
      };
    },
  );

  // M16-20. REGLA: numeral 8 de la seccion 4 (hermana de M10-19 y M16-11). Las dos funciones son
  //         EJECUTABLES por la identidad de la API: se invocan como authenticated y se comprueba en
  //         el catalogo que authenticated puede ejecutarlas y que anon no. Una prueba escrita como
  //         dueno de la base no veria que falta el grant execute.
  await prueba(
    cli,
    'M16-20. Las dos funciones nuevas son ejecutables por authenticated y no por anon (identidad de la API)',
    async () => {
      const { consecutivo: entrega } = await sembrarEntregaM16();
      const orden = await crearOrdenM16(U.lider);
      const fe = await firmantesDocComo('firmantes_acta_entrega', U.lider, entrega);
      const fo = await firmantesDocComo('firmantes_orden_pedido', U.lider, orden);
      const p = (
        await cli.query(
          `select to_regprocedure(n) is not null as existe,
                  has_function_privilege('authenticated', to_regprocedure(n), 'EXECUTE') as auth,
                  has_function_privilege('anon', to_regprocedure(n), 'EXECUTE') as anon
             from unnest(array['public.firmantes_acta_entrega(text)',
                               'public.firmantes_orden_pedido(text)']) as n`,
        )
      ).rows;
      return {
        ok:
          fe.length === 1 &&
          fo.length === 2 &&
          p.length === 2 &&
          p.every((x) => x.existe && x.auth === true && x.anon === false),
        detalle:
          `Invocadas como authenticated devuelven ${fe.length} y ${fo.length} fila(s); en el catalogo ` +
          p
            .map((x, i) => `funcion ${i + 1}: authenticated=${x.auth}, anon=${x.anon}`)
            .join('; ') +
          '.',
      };
    },
  );

  // M16-21. REGLA: el ayudante interno NO se abre a nadie. interno.documento_para_impresion no es
  //         ejecutable por authenticated ni por anon, y invocarlo como authenticated falla con 42501.
  //         Control positivo: la funcion publica que lo invoca si responde (lo ejecuta con el
  //         privilegio de su dueno).
  await prueba(
    cli,
    'M16-21. El ayudante interno.documento_para_impresion no es ejecutable por authenticated ni por anon',
    async () => {
      const { consecutivo: entrega } = await sembrarEntregaM16();
      const firma = 'interno.documento_para_impresion(text, tipo_documento)';
      const p = (
        await cli.query(
          `select to_regprocedure($1) is not null as existe,
                  has_function_privilege('authenticated', to_regprocedure($1), 'EXECUTE') as auth,
                  has_function_privilege('anon', to_regprocedure($1), 'EXECUTE') as anon`,
          [firma],
        )
      ).rows[0];
      const directo = await esperarFallo(
        cli,
        () =>
          cli.query(
            `select * from interno.documento_para_impresion($1, 'acta_entrega')`,
            [entrega],
          ),
        (c) => comoUsuario(c, U.lider),
      );
      const control = await firmantesDocComo('firmantes_acta_entrega', U.lider, entrega);
      return {
        ok:
          p.existe === true &&
          p.auth === false &&
          p.anon === false &&
          directo !== null &&
          directo.code === '42501' &&
          control.length === 1,
        detalle:
          `Catalogo: existe=${p.existe}, authenticated=${p.auth}, anon=${p.anon}; invocado directo ` +
          `como authenticated: ${directo?.code ?? 'aceptado'} (se esperaba 42501); la funcion publica ` +
          `que lo usa si responde (${control.length} fila).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // Pruebas del propio sello de seguridad. El sello es la pieza de la que depende que TODAS las
  // pruebas anteriores signifiquen algo: el banco solo corre si el sello existe y coincide con el
  // codigo. Estas tres pruebas comprueban a ese juez. No pueden reejecutar la puerta de entrada
  // (exigirSelloDeSeguridad llama a process.exit y mataria el banco), de modo que ejercen la MISMA
  // funcion de decision que esa puerta usa -evaluarSello, que devuelve un veredicto sin salir- y
  // confirman que decide bien en los tres casos. Cada prueba corre dentro de la transaccion de
  // `prueba`, que SIEMPRE se revierte, por lo que el sello real queda intacto.
  // =========================================================================================
  // PRUEBAS DEL PASO 17A: TABLERO DE INDICADORES (M11) Y LOS DOS PENDIENTES DE PRIORIDAD ALTA
  // =========================================================================================
  // TODAS CREAN SUS PROPIOS DATOS, en un almacen y un producto aislados, por la restriccion 6 del
  // banco: una prueba que depende de datos que no creo ella misma no es una prueba. El tablero es
  // especialmente sensible a esto, porque sus cifras son AGREGADOS: una prueba que sumara sobre el
  // almacen 01 arrastraria consigo cuanto haya sembrado la semilla, bd:demo o el recorrido manual
  // del propietario, y el conteo cambiaria segun el estado de la base.
  console.log('\n=== Pruebas del Paso 17A: tablero de indicadores (M11) ===\n');

  let secuenciaM11 = 0;
  function docM11(prefijo) {
    secuenciaM11 += 1;
    return `M11-${prefijo}-${secuenciaM11}`;
  }

  // Entrada en el kardex con la antiguedad que la prueba necesite. No usa sembrarStock porque ese
  // ayudante sella la hora con now(), y varios indicadores del tablero -el historico, el
  // inmovilizado, el consumo del periodo- dependen precisamente de QUE TAN VIEJO es el movimiento.
  async function entradaM11(
    cli,
    producto,
    lote,
    almacen,
    cantidad,
    vencimiento,
    diasAtras,
  ) {
    const doc = docM11('ENT');
    await cli.query(
      `insert into documento (consecutivo, tipo, fecha_documento, numero_factura,
                              almacen_destino, estado, usuario_id)
       values ($1,'recepcion', (current_date - ($2 || ' days')::interval)::date,
               'F-M11', $3, 'cerrada', $4)`,
      [doc, String(diasAtras), almacen, U.lider],
    );
    await cli.query(
      `insert into movimiento_kardex
         (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
          signo, cantidad, clase, fecha_hora, usuario_id)
       values ($1,$2,$3,$4,$5,'entrada',$6,'recepcion',
               now() - ($7 || ' days')::interval, $8)`,
      [doc, producto, lote, vencimiento, almacen, cantidad, String(diasAtras), U.lider],
    );
    return doc;
  }

  // Salida A CONSUMO de un acta de entrega, que es lo UNICO que el tablero cuenta como consumo
  // (decision T6). Se siembra el acta y su movimiento directamente, sin pasar por registrar_salida,
  // para poder fijar la fecha del movimiento: el consumo promedio diario y la tendencia mensual
  // dependen de en que dia cae cada salida.
  //
  // LA SALIDA LLEVA LA FECHA DE VENCIMIENTO DEL LOTE, RESUELTA CON LA MISMA FUNCION QUE USA EL
  // NEGOCIO, Y OMITIRLA NO ERA UN DETALLE COSMETICO: PARTIA EL BALDE EN DOS Y FALSEABA EL SALDO.
  // vw_saldo agrupa por producto, lote, almacen Y FECHA DE VENCIMIENTO, de modo que una entrada de
  // 100 con vencimiento y una salida de 10 sin vencimiento no son el mismo balde: son dos, uno de
  // +100 y otro de -10. Y como el tablero solo cuenta los baldes de saldo positivo
  // -interno.existencia_tablero filtra saldo > 0-, el de -10 se descarta y el saldo informado es 100
  // en lugar de 90. La prueba M11-12 murio exactamente asi: la cobertura salia de 100 dias y no de
  // 90, y el defecto estaba en esta siembra y no en la funcion del tablero.
  // registrar_salida (supabase/funciones/0007) resuelve el vencimiento con
  // public.vencimiento_de_lote y lo escribe en el movimiento de salida, de modo que en produccion el
  // balde nunca se parte. La siembra invoca LA MISMA funcion en lugar de recibir la fecha por
  // parametro: asi no existen dos definiciones de cual es el vencimiento de un lote, y una prueba
  // futura no puede sembrar una fecha incoherente con la de la entrada.
  async function consumoM11(cli, producto, lote, almacen, area, cantidad, diasAtras) {
    const doc = docM11('AE');
    await cli.query(
      `insert into documento (consecutivo, tipo, fecha_documento, area_id, almacen_origen,
                              estado, usuario_id)
       values ($1,'acta_entrega', (current_date - ($2 || ' days')::interval)::date,
               $3, $4, 'cerrada', $5)`,
      [doc, String(diasAtras), area, almacen, U.lider],
    );
    await cli.query(
      `insert into movimiento_kardex
         (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
          signo, cantidad, clase, fecha_hora, usuario_id)
       values ($1,$2,$3,public.vencimiento_de_lote($2,$3,$4),$4,'salida',$5,'salida_consumo',
               now() - ($6 || ' days')::interval, $7)`,
      [doc, producto, lote, almacen, cantidad, String(diasAtras), U.lider],
    );
    return doc;
  }

  // Solicitud de aprobacion PENDIENTE sobre un balde. La crea el solicitante indicado, para poder
  // comprobar con DOS usuarios distintos que la alerta la ve quien decide y no quien la creo.
  async function solicitudPendienteM11(cli, producto, lote, almacen, solicitante) {
    const consecutivo = docM11('SOL');
    await cli.query(
      `insert into solicitud_aprobacion
         (consecutivo, tipo, producto_codigo, lote, almacen_codigo, cantidad, motivo,
          solicitante_id, estado)
       values ($1,'baja_vencimiento',$2,$3,$4,$5,$6,$7,'pendiente')`,
      [consecutivo, producto, lote, almacen, 5, MOTIVO_LARGO, solicitante],
    );
    return consecutivo;
  }

  // Producto de categoria insumo, para las pruebas del filtro de categoria. crearProductoAislado
  // produce siempre un dispositivo medico, y para demostrar que el filtro CAMBIA el resultado hacen
  // falta dos categorias distintas. Los campos son los que la restriccion de aplicabilidad exige
  // para un insumo: marca y vida util presentes, unidad normativa presente, y los de medicamento y
  // los de dispositivo ausentes.
  let secuenciaInsumoM11 = 0;
  async function crearInsumoAislado(cli) {
    secuenciaInsumoM11 += 1;
    const codigo = `PR-8${String(secuenciaInsumoM11).padStart(5, '0')}`;
    await cli.query(
      `insert into producto
         (codigo_interno, descripcion, categoria, fabricante, marca, vida_util,
          unidad_base_id, presentacion_comercial_id, factor_conversion,
          unidad_medida_normativa_id, condicion_conservacion)
       values ($1, 'Insumo aislado de prueba', 'insumo', 'Fabricante prueba',
               'Marca prueba', '3 anos', $2, $3, 1, $4, $5::condicion_conservacion)`,
      [codigo, UM.base, UM.comercial, UM.normativa, CONDICION_CONSERVACION_DEFECTO],
    );
    return codigo;
  }

  // -----------------------------------------------------------------------------------------
  // M11-1. REGLA: ningun resultado del tablero contiene una columna monetaria (decision T9,
  //        regla innegociable 9, criterio de aceptacion 1 de la ficha M11).
  // -----------------------------------------------------------------------------------------
  // SE REVISA EL CATALOGO Y NO UNA RESPUESTA, porque una respuesta vacia no tendria columnas que
  // revisar y la prueba daria verde sin haber mirado nada. El catalogo declara el tipo de retorno
  // de cada funcion exista o no un dato que devolver.
  // TRAE SU PROPIO CONTROL: exige encontrar las NUEVE funciones. Un detector que no encuentra nada
  // no puede decir «todo bien»; si alguien renombrara las funciones, esta prueba debe fallar.
  await prueba(
    cli,
    'M11-1. Ninguna funcion del tablero devuelve una columna con nombre o tipo monetario',
    async () => {
      const r = await cli.query(
        `select p.proname as nombre, pg_get_function_result(p.oid) as resultado
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'public'
            and p.proname like 'tablero\\_%'
          order by p.proname`,
      );
      const PROHIBIDO =
        /\b(money|valor_unitario|valor_total|costo|costos|precio|precios|importe|subtotal|iva|tarifa|moneda|monto)\b/i;
      const sospechosas = r.rows.filter((f) => PROHIBIDO.test(f.resultado));
      return {
        ok: r.rowCount === 9 && sospechosas.length === 0,
        detalle:
          `Se revisaron ${r.rowCount} funciones del tablero (se esperaban 9) y ` +
          `${sospechosas.length} declaran una columna monetaria (se esperaban 0)` +
          (sospechosas.length > 0
            ? ': ' + sospechosas.map((f) => f.nombre).join(', ')
            : '. El inventario no se valoriza: no existe valor unitario en el modelo del que ' +
              'pudiera salir una cifra monetaria.'),
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-2. REGLA: la advertencia de historico insuficiente (R19) aparece con menos de tres meses
  //        de historia y NO aparece con mas. Se siembran movimientos antiguos para las dos ramas.
  // -----------------------------------------------------------------------------------------
  // LA DECIDE LA BASE Y NO LA PANTALLA: la comparacion necesita saber que dia es hoy en la
  // institucion (hoy_institucional, asunto P42). Calculada en la pantalla, la advertencia aparecera
  // o no segun la zona horaria del equipo de quien mira.
  await prueba(
    cli,
    'M11-2. La advertencia de historico insuficiente sigue la regla de los tres meses, en sus dos ramas',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);

      const almCorto = await crearAlmacenAislado(cli);
      await entradaM11(cli, prod, 'M11-H1', almCorto, 50, '2029-01-01', 40);

      const almLargo = await crearAlmacenAislado(cli);
      await entradaM11(cli, prod, 'M11-H2', almLargo, 50, '2029-01-01', 200);

      await comoUsuario(cli, U.lider);
      const corto = (
        await cli.query('select * from public.tablero_historico($1)', [almCorto])
      ).rows[0];
      const largo = (
        await cli.query('select * from public.tablero_historico($1)', [almLargo])
      ).rows[0];
      return {
        ok:
          corto.historico_insuficiente === true && largo.historico_insuficiente === false,
        detalle:
          `Con 40 dias de historia: insuficiente=${corto.historico_insuficiente} ` +
          `(${corto.dias_historico} dias, ${corto.meses_historico} meses); con 200 dias: ` +
          `insuficiente=${largo.historico_insuficiente} (${largo.dias_historico} dias). Se ` +
          `esperaba true y false. Es el control positivo de la regla R19: la advertencia no ` +
          `aparece siempre.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-3. REGLA: cada tipo de alerta trae su enlace, y el orden de criticidad es el de T4.
  // -----------------------------------------------------------------------------------------
  // SE SIEMBRAN LOS SEIS TIPOS A LA VEZ, en un almacen general y uno de cuarentena aislados, y se
  // comprueba que los seis llegan con ruta no vacia. UNA ALERTA SIN ENLACE ES RUIDO: la ficha M11 lo
  // dice y la decision T4 lo repite, de modo que la ausencia de ruta es un defecto, no un detalle.
  await prueba(
    cli,
    'M11-3. Los seis tipos de alerta llegan con su enlace y en el orden de criticidad de T4',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const alm = await crearAlmacenAislado(cli);
      const cuar = await crearAlmacenAislado(cli, 'cuarentena');

      // 1. Lote vencido con existencia.
      await entradaM11(cli, prod, 'M11-VENC', alm, 10, '2020-01-01', 10);
      // 4. Proximo a vencer, en rojo: vence dentro de un mes.
      await entradaM11(
        cli,
        prod,
        'M11-PROX',
        alm,
        10,
        (
          await cli.query(
            "select (public.hoy_institucional() + interval '1 month')::date::text as f",
          )
        ).rows[0].f,
        5,
      );
      // 3. Existencia en cuarentena, no vencida.
      await entradaM11(cli, prod, 'M11-CUAR', cuar, 7, '2029-01-01', 5);
      // 2. Solicitud pendiente, creada por el auxiliar para que la decida otro.
      await solicitudPendienteM11(cli, prod, 'M11-VENC', alm, U.aux);
      // 6. Bajo stock minimo: se eleva el minimo del producto por encima de su existencia.
      await cli.query(
        'update producto set stock_minimo = 100000 where codigo_interno = $1',
        [prod],
      );
      // 7. Solicitud de area con saldo pendiente: acta entregada a medias.
      const acta = await consumoM11(cli, prod, 'M11-VENC', alm, AREA_PRUEBA, 3, 2);
      const sol = await cli.query(
        `insert into solicitud (area_id, estado, acta_entrega_ref) values ($1,'parcial',$2)
         returning id`,
        [AREA_PRUEBA, acta],
      );
      await cli.query(
        `insert into solicitud_linea (solicitud_id, producto_codigo, cantidad_solicitada,
                                      cantidad_entregada)
         values ($1,$2,20,3)`,
        [sol.rows[0].id, prod],
      );
      await cli.query(
        `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                      cantidad_solicitada, cantidad_recibida)
         values ($1,1,$2,20,3)`,
        [acta, prod],
      );

      // SE CONSULTA CON EL SUPERADMINISTRADOR, Y ES LA UNICA IDENTIDAD QUE PUEDE VER LOS SEIS
      // TIPOS A LA VEZ. Dos alertas estan condicionadas a una facultad distinta y ningun rol
      // operativo tiene las dos: la de solicitudes pendientes exige solicitudes/decidir, que tiene
      // el responsable tecnico, y la de bajo stock minimo exige ordenes/crear, que tienen el
      // auxiliar y el lider. El superadministrador pasa las dos por la fila comodin (todos, todas)
      // de la matriz de permisos, de modo que es con el con quien se puede comprobar en una sola
      // respuesta que los seis tipos traen su enlace y que la columna de orden no retrocede. Que
      // cada una de esas dos alertas se le NIEGUE a quien no tiene la facultad lo demuestran M11-7
      // y M11-21, cada una con su control positivo.
      //
      // SE PREGUNTA SIN FILTRO DE ALMACEN, y no es un descuido: la existencia retenida vive en el
      // almacen de CUARENTENA, que es otro, de modo que filtrando por el almacen general esa
      // alerta quedaria fuera del alcance y la prueba acusaria a la funcion de no producirla.
      // A cambio, la respuesta puede traer alertas de otros datos de la base -los de la semilla,
      // los de bd:demo, los del recorrido manual del propietario-, y por eso TODAS las
      // comprobaciones se acotan al producto aislado que esta prueba creo (restriccion 6 del
      // banco: una prueba que depende de datos que no creo ella misma no es una prueba).
      await comoUsuario(cli, U.super);
      const r = await cli.query(
        `select orden, tipo, ruta, contexto, producto_codigo, lote
           from public.tablero_alertas(null, null, null)
          where producto_codigo = $1`,
        [prod],
      );
      const porTipo = new Map();
      for (const f of r.rows) {
        if (!porTipo.has(f.tipo)) porTipo.set(f.tipo, f);
      }
      const ESPERADOS = [
        ['lote_vencido', 1, '/bajas'],
        ['solicitud_pendiente', 2, '/aprobaciones'],
        ['cuarentena', 3, '/cuarentena'],
        ['por_vencer', 4, '/salidas'],
        ['bajo_minimo', 6, '/ordenes'],
        ['solicitud_area', 7, '/salidas'],
      ];
      const faltan = [];
      for (const [tipo, orden, ruta] of ESPERADOS) {
        const f = porTipo.get(tipo);
        if (!f) {
          faltan.push(`${tipo}: ausente`);
        } else if (!f.ruta || f.ruta === '') {
          faltan.push(`${tipo}: sin ruta`);
        } else if (f.ruta !== ruta) {
          faltan.push(`${tipo}: ruta ${f.ruta} en lugar de ${ruta}`);
        } else if (
          tipo === 'por_vencer' ? f.orden < 4 || f.orden > 5 : f.orden !== orden
        ) {
          faltan.push(`${tipo}: orden ${f.orden} en lugar de ${orden}`);
        }
      }
      // El orden que devuelve la funcion no puede retroceder: la columna `orden` es creciente.
      const ordenes = r.rows.map((f) => Number(f.orden));
      const creciente = ordenes.every((v, i) => i === 0 || v >= ordenes[i - 1]);
      const conContexto = porTipo.get('lote_vencido')?.contexto ?? null;
      return {
        ok:
          faltan.length === 0 &&
          creciente &&
          conContexto !== null &&
          conContexto.producto === prod,
        detalle:
          `Tipos presentes para el producto aislado: ${[...porTipo.keys()].join(', ')}. ` +
          (faltan.length > 0 ? `Problemas: ${faltan.join('; ')}. ` : '') +
          `Orden creciente: ${creciente}. Contexto del lote vencido: ` +
          `${JSON.stringify(conContexto)} (se esperaba el producto, el lote y el almacen, ` +
          `porque la pantalla de bajas y ajustes sabe recibirlos).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-4. REGLA: el filtro de ALMACEN cambia el resultado de los cuatro bloques.
  // -----------------------------------------------------------------------------------------
  // Se siembran DOS almacenes aislados con existencia distinta y una recepcion con lineas en el
  // primero. Si un bloque devolviera lo mismo para los dos, su filtro no estaria aplicando y el
  // operario leeria cifras de un almacen creyendolas de otro.
  await prueba(
    cli,
    'M11-4. El filtro de almacen cambia el resultado de los cuatro bloques',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const rsId = await crearRegistroAislado(cli, prod);
      const almA = await crearAlmacenAislado(cli);
      const almB = await crearAlmacenAislado(cli);

      await entradaM11(cli, prod, 'M11-FA', almA, 40, '2020-01-01', 10);
      await entradaM11(cli, prod, 'M11-FB', almB, 9, '2029-01-01', 10);

      // Recepcion con lineas en A, para que el bloque de desempeno tenga denominador en A y no en B.
      const rec = docM11('REC');
      await cli.query(
        `insert into documento (consecutivo, tipo, fecha_documento, numero_factura,
                                almacen_destino, estado, usuario_id)
         values ($1,'recepcion', public.hoy_institucional(), 'F-M11-FA', $2, 'cerrada', $3)`,
        [rec, almA, U.lider],
      );
      await cli.query(
        `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                      lote, fecha_vencimiento, registro_sanitario_id,
                                      cantidad_solicitada, cantidad_recibida,
                                      cumple_administrativa, cumple_tecnica, almacen_destino)
         values ($1,1,$2,'M11-FA','2029-01-01',$3,40,40,true,true,$4)`,
        [rec, prod, rsId, almA],
      );

      const desde = (
        await cli.query(
          "select (public.hoy_institucional() - interval '30 days')::date as f",
        )
      ).rows[0].f;
      const hasta = (await cli.query('select public.hoy_institucional() as f')).rows[0].f;

      await comoUsuario(cli, U.lider);
      const cuenta = async (sql, args) => (await cli.query(sql, args)).rowCount;
      const resumen = async (alm) => ({
        alertas: await cuenta(
          `select 1 from public.tablero_alertas($1, null, null) where tipo <> 'bajo_minimo'`,
          [alm],
        ),
        existencias: (
          await cli.query(
            `select coalesce(sum(unidades),0) as u from public.tablero_existencias($1, null)
              where dimension = 'total' and clave = 'total'`,
            [alm],
          )
        ).rows[0].u,
        rotacion: (
          await cli.query(
            `select coalesce(sum(saldo),0) as s from public.tablero_rotacion($1,$2,$3,null,null)`,
            [desde, hasta, alm],
          )
        ).rows[0].s,
        desempeno: (
          await cli.query(
            `select denominador from public.tablero_desempeno($1,$2,$3,null,null)
              where indicador = 'cumplimiento_proveedor_cantidad'`,
            [desde, hasta, alm],
          )
        ).rows[0].denominador,
      });
      const a = await resumen(almA);
      const b = await resumen(almB);
      const distintos = [
        a.alertas !== b.alertas,
        Number(a.existencias) !== Number(b.existencias),
        Number(a.rotacion) !== Number(b.rotacion),
        Number(a.desempeno) !== Number(b.desempeno),
      ];
      return {
        ok: distintos.every(Boolean),
        detalle:
          `Almacen A: alertas=${a.alertas}, unidades=${a.existencias}, saldo de rotacion=` +
          `${a.rotacion}, denominador de desempeno=${a.desempeno}. Almacen B: alertas=` +
          `${b.alertas}, unidades=${b.existencias}, saldo de rotacion=${b.rotacion}, ` +
          `denominador de desempeno=${b.desempeno}. Bloques que cambian: ` +
          `${distintos.filter(Boolean).length} de 4.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-5. REGLA: el filtro de CATEGORIA cambia el resultado de los cuatro bloques.
  // -----------------------------------------------------------------------------------------
  await prueba(
    cli,
    'M11-5. El filtro de categoria cambia el resultado de los cuatro bloques',
    async () => {
      await sembrarUsuarios(cli);
      const disp = await crearProductoAislado(cli);
      const rsId = await crearRegistroAislado(cli, disp);
      const insumo = await crearInsumoAislado(cli);
      const alm = await crearAlmacenAislado(cli);

      await entradaM11(cli, disp, 'M11-CD', alm, 40, '2020-01-01', 10);
      await entradaM11(cli, insumo, 'M11-CI', alm, 7, '2029-01-01', 10);

      const rec = docM11('REC');
      await cli.query(
        `insert into documento (consecutivo, tipo, fecha_documento, numero_factura,
                                almacen_destino, estado, usuario_id)
         values ($1,'recepcion', public.hoy_institucional(), 'F-M11-CAT', $2, 'cerrada', $3)`,
        [rec, alm, U.lider],
      );
      await cli.query(
        `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                      lote, fecha_vencimiento, registro_sanitario_id,
                                      cantidad_solicitada, cantidad_recibida,
                                      cumple_administrativa, cumple_tecnica, almacen_destino)
         values ($1,1,$2,'M11-CD','2029-01-01',$3,40,40,true,true,$4)`,
        [rec, disp, rsId, alm],
      );

      const desde = (
        await cli.query(
          "select (public.hoy_institucional() - interval '30 days')::date as f",
        )
      ).rows[0].f;
      const hasta = (await cli.query('select public.hoy_institucional() as f')).rows[0].f;

      await comoUsuario(cli, U.lider);
      const resumen = async (cat) => ({
        alertas: (
          await cli.query(
            `select count(*)::int as n
               from public.tablero_alertas($1, $2::categoria_producto, null)
              where tipo <> 'bajo_minimo'`,
            [alm, cat],
          )
        ).rows[0].n,
        existencias: (
          await cli.query(
            `select coalesce(sum(unidades),0) as u
               from public.tablero_existencias($1, $2::categoria_producto)
              where dimension = 'total' and clave = 'total'`,
            [alm, cat],
          )
        ).rows[0].u,
        rotacion: (
          await cli.query(
            `select coalesce(sum(saldo),0) as s
               from public.tablero_rotacion($1,$2,$3,$4::categoria_producto,null)`,
            [desde, hasta, alm, cat],
          )
        ).rows[0].s,
        desempeno: (
          await cli.query(
            `select denominador from public.tablero_desempeno($1,$2,$3,$4::categoria_producto,null)
              where indicador = 'cumplimiento_proveedor_cantidad'`,
            [desde, hasta, alm, cat],
          )
        ).rows[0].denominador,
      });
      const d = await resumen('dispositivo_medico');
      const i = await resumen('insumo');
      const distintos = [
        d.alertas !== i.alertas,
        Number(d.existencias) !== Number(i.existencias),
        Number(d.rotacion) !== Number(i.rotacion),
        Number(d.desempeno) !== Number(i.desempeno),
      ];
      return {
        ok: distintos.every(Boolean),
        detalle:
          `Dispositivo medico: alertas=${d.alertas}, unidades=${d.existencias}, rotacion=` +
          `${d.rotacion}, denominador=${d.desempeno}. Insumo: alertas=${i.alertas}, unidades=` +
          `${i.existencias}, rotacion=${i.rotacion}, denominador=${i.desempeno}. Bloques que ` +
          `cambian: ${distintos.filter(Boolean).length} de 4.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-6. REGLA: un usuario solo ve los almacenes que tiene asignados, y pedir uno ajeno se
  //        rechaza con MDPER en lugar de devolver cifras en cero.
  // -----------------------------------------------------------------------------------------
  // CERO Y «NO TIENE ACCESO» SON HECHOS DISTINTOS. Un tablero que devolviera cero para un almacen
  // ajeno le diria al operario que ese almacen esta vacio, lo cual es falso y puede llevarlo a pedir
  // mercancia que ya existe. SE COMPRUEBA CON DOS USUARIOS: el lider, que tiene el almacen asignado,
  // y U.ajeno, que no; sin el control positivo del lider la prueba no distinguiria «no ve nada» de
  // «no hay nada».
  await prueba(
    cli,
    'M11-6. El tablero se acota a los almacenes asignados y niega con MDPER el ajeno',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const alm = await crearAlmacenAislado(cli);
      await entradaM11(cli, prod, 'M11-ALC', alm, 33, '2029-01-01', 10);

      await comoUsuario(cli, U.lider);
      const delLider = (
        await cli.query(
          `select coalesce(sum(unidades),0) as u from public.tablero_existencias(null, null)
            where dimension = 'total' and clave = 'total'`,
        )
      ).rows[0].u;
      const delLiderFiltrado = (
        await cli.query(
          `select coalesce(sum(unidades),0) as u from public.tablero_existencias($1, null)
            where dimension = 'total' and clave = 'total'`,
          [alm],
        )
      ).rows[0].u;

      await comoUsuario(cli, U.ajeno);
      const delAjeno = (
        await cli.query(
          `select count(*)::int as n from public.tablero_existencias(null, null)
            where etiqueta = 'Total'`,
        )
      ).rows[0].n;
      const negado = await esperarFallo(
        cli,
        () => cli.query('select * from public.tablero_existencias($1, null)', [alm]),
        (c) => comoUsuario(c, U.ajeno),
      );

      // El ajeno no debe VER la existencia del almacen que no tiene asignado. Se comprueba sobre el
      // producto aislado, que solo existe en ese almacen.
      await comoUsuario(cli, U.ajeno);
      const veElProducto = (
        await cli.query(
          `select count(*)::int as n from public.tablero_rotacion(
             (public.hoy_institucional() - interval '30 days')::date,
             public.hoy_institucional(), null, null, null)
            where producto_codigo = $1`,
          [prod],
        )
      ).rows[0].n;

      return {
        ok:
          Number(delLiderFiltrado) === 33 &&
          Number(delLider) >= 33 &&
          negado !== null &&
          negado.code === 'MDPER' &&
          veElProducto === 0,
        detalle:
          `El lider ve ${delLiderFiltrado} unidades en su almacen asignado (se esperaban 33) y ` +
          `${delLider} en todo su alcance. El ajeno, al pedir ese almacen, recibe ` +
          `${negado?.code ?? 'ninguna negativa'} (se esperaba MDPER) y en su propio alcance ve el ` +
          `producto en ${veElProducto} filas de rotacion (se esperaban 0). Filas de total que ve ` +
          `el ajeno en su alcance: ${delAjeno}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-7. REGLA: la alerta de solicitudes pendientes solo se calcula para quien puede decidir.
  // -----------------------------------------------------------------------------------------
  // ES EL NUMERAL 7 DEL CONTRATO EN SU FORMA MAS PELIGROSA, y por eso se prueba con DOS USUARIOS
  // DISTINTOS. La politica de solicitud_aprobacion deja ver a cada usuario SOLO LAS SUYAS, y la
  // aprobacion dual (MDDUA, regla R13) exige que decida OTRO: de modo que las solicitudes que le
  // interesan a quien decide son justamente las que la politica le oculta. Si esta alerta se
  // calculara leyendo la tabla con la identidad del consultante, el responsable tecnico no veria
  // NINGUNA de las que debe decidir y veria las que no puede decidir. Una alerta sin accion para
  // ese usuario tampoco se muestra: el auxiliar, que no decide, no la recibe.
  await prueba(
    cli,
    'M11-7. La alerta de solicitudes pendientes la ve quien decide y no quien la creo',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const alm = await crearAlmacenAislado(cli);
      await entradaM11(cli, prod, 'M11-SOL', alm, 20, '2029-01-01', 10);
      const consecutivo = await solicitudPendienteM11(cli, prod, 'M11-SOL', alm, U.aux);

      // El tecnico tiene solicitudes/decidir y NO la creo: debe verla.
      await comoUsuario(cli, U.tecnico);
      const delTecnico = (
        await cli.query(
          `select count(*)::int as n from public.tablero_alertas($1, null, null)
            where tipo = 'solicitud_pendiente' and detalle like '%' || $2 || '%'`,
          [alm, consecutivo],
        )
      ).rows[0].n;
      // El auxiliar la creo pero NO decide: no debe verla, porque no tiene accion que tomar.
      await comoUsuario(cli, U.aux);
      const delAuxiliar = (
        await cli.query(
          `select count(*)::int as n from public.tablero_alertas($1, null, null)
            where tipo = 'solicitud_pendiente'`,
          [alm],
        )
      ).rows[0].n;
      // Y el auxiliar SIGUE SIN VER la tabla de solicitudes de otros: la alerta no abrio la lectura.
      const filasVisibles = (
        await cli.query(
          'select count(*)::int as n from solicitud_aprobacion where consecutivo = $1',
          [consecutivo],
        )
      ).rows[0].n;
      return {
        ok: delTecnico === 1 && delAuxiliar === 0 && filasVisibles === 1,
        detalle:
          `El responsable tecnico ve ${delTecnico} alerta de la solicitud ${consecutivo} (se ` +
          `esperaba 1, porque la decide el y la politica se la oculta); el auxiliar ve ` +
          `${delAuxiliar} (se esperaban 0, porque no tiene la facultad de decidir). El auxiliar, ` +
          `que la creo, sigue viendo su propia fila en la tabla: ${filasVisibles} (se esperaba 1, ` +
          `de modo que la alerta no abrio ni cerro la lectura de la tabla).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-8. REGLA: la alerta del encabezado sigue al parametro dias_alerta_sin_exportar.
  // -----------------------------------------------------------------------------------------
  // SE VACIA exportacion DENTRO DE LA TRANSACCION para que la prueba no dependa de lo que haya
  // sembrado bd:demo ni el recorrido manual (restriccion 6 del banco). El borrado se revierte al
  // cerrar la prueba, como todo lo demas.
  await prueba(
    cli,
    'M11-8. La alerta de exportacion del encabezado sigue al parametro, en sus tres ramas',
    async () => {
      await sembrarUsuarios(cli);
      await cli.query('delete from exportacion');

      // Rama 1: sin ninguna exportacion, la alerta esta ACTIVA. Una institucion que nunca ha
      // exportado es precisamente la que debe verlo.
      await comoUsuario(cli, U.lider);
      const sinNinguna = (await cli.query('select * from public.tablero_encabezado()'))
        .rows[0];

      // Rama 2: con una exportacion de hace cinco dias y el parametro en siete, NO alerta.
      await comoPostgres(cli);
      await cli.query(
        `insert into exportacion (fecha_hora, usuario_id) values (now() - interval '5 days', $1)`,
        [U.lider],
      );
      await cli.query(
        "update parametro set valor = '7' where clave = 'dias_alerta_sin_exportar'",
      );
      await comoUsuario(cli, U.lider);
      const conMargen = (await cli.query('select * from public.tablero_encabezado()'))
        .rows[0];

      // Rama 3: el mismo dato con el parametro en tres, SI alerta. Es lo que demuestra que la
      // alerta sigue al parametro y no a un numero cableado.
      await comoPostgres(cli);
      await cli.query(
        "update parametro set valor = '3' where clave = 'dias_alerta_sin_exportar'",
      );
      await comoUsuario(cli, U.lider);
      const sinMargen = (await cli.query('select * from public.tablero_encabezado()'))
        .rows[0];

      return {
        ok:
          sinNinguna.alerta === true &&
          sinNinguna.ultima_exportacion === null &&
          conMargen.alerta === false &&
          Number(conMargen.dias_sin_exportar) === 5 &&
          sinMargen.alerta === true,
        detalle:
          `Sin exportaciones: alerta=${sinNinguna.alerta} (se esperaba true). Con una de hace ` +
          `${conMargen.dias_sin_exportar} dias y parametro 7: alerta=${conMargen.alerta} (se ` +
          `esperaba false). El mismo dato con parametro 3: alerta=${sinMargen.alerta} (se ` +
          `esperaba true). La alerta sigue al parametro, no a un numero cableado.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-9. REGLA: la aritmetica de meses del tablero es la MISMA que la de la interfaz.
  // -----------------------------------------------------------------------------------------
  // POR QUE ESTA PRUEBA EXISTE. La escala de semaforizacion (R17) se calcula en dos sitios a la vez:
  // en la interfaz, para el chip de cada lote, y en la base, para los AGREGADOS del tablero, que por
  // la decision T1 no se pueden calcular en el navegador. Dos aritmeticas distintas para la misma
  // regla significan que un lote que vence a fin de mes puede salir amarillo en el chip del kardex y
  // rojo en el tablero, sobre la misma base y el mismo dia.
  // EL MOTOR Y JAVASCRIPT NO COINCIDEN: PostgreSQL RECORTA (31 de enero mas un mes = 28 de febrero)
  // y JavaScript DESBORDA (= 3 de marzo). interno.sumar_meses_a_dia reproduce la de la interfaz, y
  // esta prueba lo fija con el caso de fin de mes y con el control positivo de que el motor, por su
  // cuenta, responde otra cosa.
  await prueba(
    cli,
    'M11-9. La suma de meses del tablero desborda el fin de mes igual que la interfaz',
    async () => {
      const r = await cli.query(
        `select interno.sumar_meses_a_dia(date '2026-01-31', 1)::text as desbordada,
                (date '2026-01-31' + interval '1 month')::date::text as del_motor,
                interno.sumar_meses_a_dia(date '2026-01-15', 6)::text as normal,
                interno.sumar_meses_a_dia(date '2026-12-31', 2)::text as cruza_ano`,
      );
      const f = r.rows[0];
      const iso = (v) => String(v).slice(0, 10);
      return {
        ok:
          iso(f.desbordada) === '2026-03-03' &&
          iso(f.del_motor) === '2026-02-28' &&
          iso(f.normal) === '2026-07-15' &&
          iso(f.cruza_ano) === '2027-03-03',
        detalle:
          `31/01/2026 mas un mes: la funcion da ${iso(f.desbordada)} (se esperaba 2026-03-03, la ` +
          `aritmetica de la interfaz) y el motor por su cuenta da ${iso(f.del_motor)} (2026-02-28, ` +
          `que es la que NO se usa). 15/01 mas seis meses: ${iso(f.normal)}. 31/12/2026 mas dos ` +
          `meses: ${iso(f.cruza_ano)}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-10. REGLA: los limites de la escala de vencimiento pertenecen al estado MAS URGENTE (R17).
  // -----------------------------------------------------------------------------------------
  // A los seis meses exactos el lote es de alerta (amarillo) y a los tres meses exactos es critico
  // (rojo). Es la precision que el propietario ratifico en la revision del paquete de contexto, y
  // prevalece sobre el texto del Paso 7 de la guia de prompts.
  await prueba(
    cli,
    'M11-10. La franja de vencimiento del tablero pone cada limite en el estado mas urgente (R17)',
    async () => {
      const r = await cli.query(
        `with hoy as (select date '2026-10-16' as d)
         select
           interno.franja_vencimiento(interno.sumar_meses_a_dia((select d from hoy), 6),
                                      (select d from hoy), 6, 3) as seis_exactos,
           interno.franja_vencimiento(interno.sumar_meses_a_dia((select d from hoy), 6) + 1,
                                      (select d from hoy), 6, 3) as mas_de_seis,
           interno.franja_vencimiento(interno.sumar_meses_a_dia((select d from hoy), 3),
                                      (select d from hoy), 6, 3) as tres_exactos,
           interno.franja_vencimiento((select d from hoy), (select d from hoy), 6, 3) as hoy_mismo,
           interno.franja_vencimiento(null, (select d from hoy), 6, 3) as sin_fecha`,
      );
      const f = r.rows[0];
      return {
        ok:
          f.seis_exactos === 'alerta' &&
          f.mas_de_seis === 'vigente' &&
          f.tres_exactos === 'critico' &&
          f.hoy_mismo === 'vencido' &&
          f.sin_fecha === 'sin-vencimiento',
        detalle:
          `A seis meses exactos: ${f.seis_exactos} (alerta); un dia mas: ${f.mas_de_seis} ` +
          `(vigente); a tres meses exactos: ${f.tres_exactos} (critico); venciendo hoy: ` +
          `${f.hoy_mismo} (vencido, regla innegociable 3); sin fecha: ${f.sin_fecha}. Los nombres ` +
          `son los mismos que usa EstadoVencimiento en la interfaz.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-11. REGLA: el inventario inmovilizado sigue al parametro, y los dias de un balde que nunca
  //         tuvo salida se cuentan desde su PRIMERA ENTRADA.
  // -----------------------------------------------------------------------------------------
  // SI SE CONTARAN DESDE UNA FECHA FIJA, un lote recibido ayer figuraria como inmovilizado desde el
  // primer dia y el almacen veria toda su existencia nueva marcada como dormida, con lo cual el
  // indicador dejaria de servir.
  await prueba(
    cli,
    'M11-11. El inmovilizado sigue al parametro y cuenta desde la primera entrada si nunca hubo salida',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const alm = await crearAlmacenAislado(cli);
      await entradaM11(cli, prod, 'M11-VIEJO', alm, 10, '2029-01-01', 120);
      await entradaM11(cli, prod, 'M11-NUEVO', alm, 10, '2029-01-01', 3);

      await cli.query(
        "update parametro set valor = '90' where clave = 'dias_inventario_inmovilizado'",
      );
      await comoUsuario(cli, U.lider);
      const con90 = (
        await cli.query(
          'select lote, dias_sin_salida from public.tablero_inmovilizado($1, null) order by lote',
          [alm],
        )
      ).rows;

      await comoPostgres(cli);
      await cli.query(
        "update parametro set valor = '150' where clave = 'dias_inventario_inmovilizado'",
      );
      await comoUsuario(cli, U.lider);
      const con150 = (
        await cli.query('select lote from public.tablero_inmovilizado($1, null)', [alm])
      ).rows;

      const viejo = con90.find((f) => f.lote === 'M11-VIEJO');
      return {
        ok:
          con90.length === 1 &&
          viejo !== undefined &&
          Number(viejo.dias_sin_salida) >= 119 &&
          Number(viejo.dias_sin_salida) <= 121 &&
          con150.length === 0,
        detalle:
          `Con el parametro en 90 dias, el inmovilizado trae ${con90.length} lote(s): ` +
          `${con90.map((f) => f.lote + ' (' + f.dias_sin_salida + ' dias)').join(', ')} (se ` +
          `esperaba solo M11-VIEJO, con unos 120 dias contados desde su entrada; el lote recibido ` +
          `hace tres dias NO debe figurar). Con el parametro en 150 dias: ${con150.length} (se ` +
          `esperaban 0, de modo que el indicador sigue al parametro).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-12. REGLA: un producto sin consumo en el periodo NO divide por cero: la cobertura llega
  //         nula y la marca sin_consumo en verdadero.
  // -----------------------------------------------------------------------------------------
  // CERO DIAS DE COBERTURA Y «NO SE PUEDE CALCULAR» SON HECHOS DISTINTOS. Un cero invitaria a comprar
  // de urgencia un producto que simplemente no se consumio en el periodo.
  await prueba(
    cli,
    'M11-12. Sin consumo en el periodo la cobertura es nula y no cero, y con consumo si se calcula',
    async () => {
      await sembrarUsuarios(cli);
      const quieto = await crearProductoAislado(cli);
      const movido = await crearProductoAislado(cli);
      const alm = await crearAlmacenAislado(cli);
      await entradaM11(cli, quieto, 'M11-Q', alm, 100, '2029-01-01', 20);
      await entradaM11(cli, movido, 'M11-M', alm, 100, '2029-01-01', 20);
      // Diez unidades consumidas hace cinco dias: con un periodo de diez dias, un promedio diario
      // de uno y un saldo de noventa, la cobertura es de noventa dias.
      await consumoM11(cli, movido, 'M11-M', alm, AREA_PRUEBA, 10, 5);

      const desde = (
        await cli.query(
          "select (public.hoy_institucional() - interval '9 days')::date as f",
        )
      ).rows[0].f;
      const hasta = (await cli.query('select public.hoy_institucional() as f')).rows[0].f;

      await comoUsuario(cli, U.lider);
      const filas = (
        await cli.query(
          `select producto_codigo, consumo, consumo_diario, saldo, cobertura_dias, sin_consumo,
                  dias_periodo
             from public.tablero_rotacion($1,$2,$3,null,null)
            where producto_codigo in ($4,$5)`,
          [desde, hasta, alm, quieto, movido],
        )
      ).rows;
      // EL SALDO QUE INFORMA LA ROTACION TIENE QUE COINCIDIR CON LA SUMA DE vw_saldo PARA ESE
      // BALDE, SIN FILTRO DE POSITIVOS, y esa es la afirmacion que faltaba. La rotacion suma los
      // baldes de saldo POSITIVO (interno.existencia_tablero filtra saldo > 0), de modo que
      // cualquier cosa que parta un balde en dos -una salida sembrada sin la fecha de vencimiento
      // de su lote, que es lo que ocurrio aqui- esconde el trozo negativo y devuelve un saldo
      // inflado. Comparar contra la suma SIN ese filtro es lo unico que delata el reparto: 90 por
      // los dos caminos solo puede ocurrir si el balde es uno. Si se comparara con el filtro
      // puesto, las dos cifras coincidirian en 100 y la prueba daria verde sobre el defecto.
      const saldoBalde = Number(
        (
          await cli.query(
            `select coalesce(sum(v.saldo), 0) as saldo
               from vw_saldo v
              where v.producto_codigo = $1 and v.lote = $2 and v.almacen_codigo = $3`,
            [movido, 'M11-M', alm],
          )
        ).rows[0].saldo,
      );
      const baldes = Number(
        (
          await cli.query(
            `select count(*) as n
               from vw_saldo v
              where v.producto_codigo = $1 and v.lote = $2 and v.almacen_codigo = $3`,
            [movido, 'M11-M', alm],
          )
        ).rows[0].n,
      );

      const q = filas.find((f) => f.producto_codigo === quieto);
      const m = filas.find((f) => f.producto_codigo === movido);
      return {
        ok:
          q !== undefined &&
          q.sin_consumo === true &&
          q.cobertura_dias === null &&
          Number(q.consumo) === 0 &&
          m !== undefined &&
          m.sin_consumo === false &&
          Number(m.consumo) === 10 &&
          Number(m.dias_periodo) === 10 &&
          Number(m.cobertura_dias) === 90 &&
          Number(m.saldo) === 90 &&
          saldoBalde === 90 &&
          Number(m.saldo) === saldoBalde &&
          baldes === 1,
        detalle:
          `Producto quieto: consumo=${q?.consumo}, cobertura=${q?.cobertura_dias} (se esperaba ` +
          `nula), sin_consumo=${q?.sin_consumo}. Producto con consumo: consumo=${m?.consumo} en ` +
          `${m?.dias_periodo} dias, promedio diario=${m?.consumo_diario}, saldo=${m?.saldo}, ` +
          `cobertura=${m?.cobertura_dias} (se esperaban 90 dias). Es el control positivo: la ` +
          `cobertura si se calcula cuando hay con que. Y el saldo del balde en vw_saldo, sumado ` +
          `SIN filtro de positivos, es ${saldoBalde} repartido en ${baldes} balde(s): tiene que ` +
          `ser 90 en uno solo, porque la entrada y la salida comparten lote y vencimiento. Si la ` +
          `salida se hubiera sembrado sin vencimiento habria dos baldes, +100 y -10, la rotacion ` +
          `informaria 100 y la cobertura saldria de 100 dias.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-13. REGLA: el consumo del tablero son SOLO las salidas a consumo de actas de entrega.
  // -----------------------------------------------------------------------------------------
  // NI TRASLADOS, NI BAJAS, NI AJUSTES, NI DEVOLUCIONES (decision T6). Contar cualquiera de esos
  // como consumo infla la rotacion y, con ella, la cobertura en dias que alguien va a usar para
  // decidir una compra. Se siembran las cuatro clases y se comprueba que el consumo es el del acta.
  await prueba(
    cli,
    'M11-13. Solo la salida a consumo de un acta de entrega cuenta como consumo',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const alm = await crearAlmacenAislado(cli);
      await entradaM11(cli, prod, 'M11-CL', alm, 200, '2029-01-01', 20);
      await consumoM11(cli, prod, 'M11-CL', alm, AREA_PRUEBA, 11, 3);

      // Un traslado y una baja, con sus movimientos de salida, en el mismo balde y el mismo periodo.
      for (const [tipo, clase] of [
        ['traslado', 'traslado'],
        ['baja', 'baja'],
        ['ajuste', 'ajuste'],
      ]) {
        const doc = docM11('OTRO');
        await cli.query(
          `insert into documento (consecutivo, tipo, fecha_documento, almacen_origen, estado,
                                  usuario_id)
           values ($1,$2::tipo_documento, public.hoy_institucional(), $3, 'cerrada', $4)`,
          [doc, tipo, alm, U.lider],
        );
        // CON LA FECHA DE VENCIMIENTO DEL LOTE, por la misma razon que consumoM11: una salida sin
        // vencimiento parte el balde de vw_saldo en dos y el saldo de ese producto deja de ser el
        // real. Aqui la prueba solo mira el consumo, de modo que el defecto no la habria hecho
        // fallar, y por eso conviene decirlo: la siembra se escribe como escribe el negocio aunque
        // la afirmacion de esta prueba no dependa de ello, para que la base no quede con un estado
        // que ninguna operacion real podria producir.
        await cli.query(
          `insert into movimiento_kardex
             (documento_consecutivo, producto_codigo, lote, fecha_vencimiento, almacen_codigo,
              signo, cantidad, clase, usuario_id)
           values ($1,$2,'M11-CL',public.vencimiento_de_lote($2,'M11-CL',$3),$3,'salida',7,
                   $4::clase_movimiento,$5)`,
          [doc, prod, alm, clase, U.lider],
        );
      }

      const desde = (
        await cli.query(
          "select (public.hoy_institucional() - interval '9 days')::date as f",
        )
      ).rows[0].f;
      const hasta = (await cli.query('select public.hoy_institucional() as f')).rows[0].f;

      await comoUsuario(cli, U.lider);
      const f = (
        await cli.query(
          `select consumo from public.tablero_rotacion($1,$2,$3,null,null)
            where producto_codigo = $4`,
          [desde, hasta, alm, prod],
        )
      ).rows[0];
      return {
        ok: Number(f.consumo) === 11,
        detalle:
          `El consumo del periodo es ${f.consumo} (se esperaban 11, las del acta de entrega). En ` +
          `el mismo balde y el mismo periodo hay ademas 7 unidades de traslado, 7 de baja y 7 de ` +
          `ajuste: si alguna se contara, la cifra seria 18, 25 o 32 y la cobertura en dias saldria ` +
          `mas corta de lo real.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-14. REGLA: un documento ANULADO no cuenta, ni como consumo ni como existencia.
  // -----------------------------------------------------------------------------------------
  // Un acta anulada tiene sus movimientos de reversion en el kardex, pero su consumo NO OCURRIO.
  await prueba(cli, 'M11-14. El consumo de un acta anulada no se cuenta', async () => {
    await sembrarUsuarios(cli);
    const prod = await crearProductoAislado(cli);
    const alm = await crearAlmacenAislado(cli);
    await entradaM11(cli, prod, 'M11-AN', alm, 100, '2029-01-01', 20);
    const acta = await consumoM11(cli, prod, 'M11-AN', alm, AREA_PRUEBA, 9, 3);

    const desde = (
      await cli.query(
        "select (public.hoy_institucional() - interval '9 days')::date as f",
      )
    ).rows[0].f;
    const hasta = (await cli.query('select public.hoy_institucional() as f')).rows[0].f;

    await comoUsuario(cli, U.lider);
    const antes = (
      await cli.query(
        `select consumo from public.tablero_rotacion($1,$2,$3,null,null)
            where producto_codigo = $4`,
        [desde, hasta, alm, prod],
      )
    ).rows[0];

    await comoPostgres(cli);
    await cli.query("update documento set estado = 'anulada' where consecutivo = $1", [
      acta,
    ]);
    await comoUsuario(cli, U.lider);
    const despues = (
      await cli.query(
        `select consumo from public.tablero_rotacion($1,$2,$3,null,null)
            where producto_codigo = $4`,
        [desde, hasta, alm, prod],
      )
    ).rows[0];
    return {
      ok: Number(antes.consumo) === 9 && Number(despues.consumo) === 0,
      detalle:
        `Con el acta cerrada el consumo es ${antes.consumo} (se esperaban 9); con el acta ` +
        `anulada es ${despues.consumo} (se esperaban 0). El control positivo es la primera ` +
        `medicion: sin ella, una funcion que devolviera siempre cero pasaria en verde.`,
    };
  });

  // -----------------------------------------------------------------------------------------
  // M11-15. REGLA: la oportunidad del proveedor se cuenta SOLO sobre las ordenes que declararon
  //         fecha de entrega esperada (asunto P21), y no medible no es cero por ciento.
  // -----------------------------------------------------------------------------------------
  // El campo es OPCIONAL por decision del propietario: sobre una orden que no lo declaro no se puede
  // medir puntualidad, y contarla como cumplida o incumplida seria inventar el dato.
  await prueba(
    cli,
    'M11-15. La oportunidad del proveedor solo cuenta las ordenes que declararon la fecha (P21)',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const rsId = await crearRegistroAislado(cli, prod);
      const alm = await crearAlmacenAislado(cli);

      const desde = (
        await cli.query(
          "select (public.hoy_institucional() - interval '30 days')::date as f",
        )
      ).rows[0].f;
      const hasta = (await cli.query('select public.hoy_institucional() as f')).rows[0].f;

      // Orden SIN fecha comprometida, con su recepcion. No entra en el denominador.
      const ordenSin = docM11('OPS');
      await cli.query(
        `insert into documento (consecutivo, tipo, fecha_documento, estado, usuario_id)
         values ($1,'orden_pedido', public.hoy_institucional() - 10, 'cerrada', $2)`,
        [ordenSin, U.lider],
      );
      const recSin = docM11('RPS');
      await cli.query(
        `insert into documento (consecutivo, tipo, fecha_documento, numero_factura,
                                almacen_destino, orden_pedido_ref, estado, usuario_id)
         values ($1,'recepcion', public.hoy_institucional() - 1, 'F-SIN', $2, $3, 'cerrada', $4)`,
        [recSin, alm, ordenSin, U.lider],
      );
      await cli.query(
        `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                      registro_sanitario_id, cantidad_solicitada,
                                      cantidad_recibida, cumple_administrativa, cumple_tecnica)
         values ($1,1,$2,$3,10,10,true,true)`,
        [recSin, prod, rsId],
      );

      await comoUsuario(cli, U.lider);
      const soloSin = (
        await cli.query(
          `select valor, denominador, aplicable, nota
             from public.tablero_desempeno($1,$2,$3,null,null)
            where indicador = 'cumplimiento_proveedor_oportunidad'`,
          [desde, hasta, alm],
        )
      ).rows[0];

      // Ahora una orden CON fecha comprometida y su recepcion a tiempo.
      await comoPostgres(cli);
      const ordenCon = docM11('OPC');
      await cli.query(
        `insert into documento (consecutivo, tipo, fecha_documento, fecha_entrega_esperada,
                                estado, usuario_id)
         values ($1,'orden_pedido', public.hoy_institucional() - 10,
                 public.hoy_institucional(), 'cerrada', $2)`,
        [ordenCon, U.lider],
      );
      const recCon = docM11('RPC');
      await cli.query(
        `insert into documento (consecutivo, tipo, fecha_documento, numero_factura,
                                almacen_destino, orden_pedido_ref, estado, usuario_id)
         values ($1,'recepcion', public.hoy_institucional() - 1, 'F-CON', $2, $3, 'cerrada', $4)`,
        [recCon, alm, ordenCon, U.lider],
      );
      await cli.query(
        `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                      registro_sanitario_id, cantidad_solicitada,
                                      cantidad_recibida, cumple_administrativa, cumple_tecnica)
         values ($1,1,$2,$3,10,10,true,true)`,
        [recCon, prod, rsId],
      );
      await comoUsuario(cli, U.lider);
      const conUna = (
        await cli.query(
          `select valor, denominador, aplicable
             from public.tablero_desempeno($1,$2,$3,null,null)
            where indicador = 'cumplimiento_proveedor_oportunidad'`,
          [desde, hasta, alm],
        )
      ).rows[0];

      return {
        ok:
          soloSin !== undefined &&
          soloSin.aplicable === false &&
          soloSin.valor === null &&
          Number(soloSin.denominador) === 0 &&
          typeof soloSin.nota === 'string' &&
          soloSin.nota.length > 0 &&
          conUna.aplicable === true &&
          Number(conUna.denominador) === 1 &&
          Number(conUna.valor) === 100,
        detalle:
          `Con una sola orden SIN fecha comprometida: aplicable=${soloSin?.aplicable}, ` +
          `valor=${soloSin?.valor}, denominador=${soloSin?.denominador} y la nota explica por que ` +
          `no se puede medir (no se devuelve «cero por ciento», que seria falso). Agregando una ` +
          `orden CON fecha y su recepcion a tiempo: aplicable=${conUna.aplicable}, ` +
          `denominador=${conUna.denominador}, valor=${conUna.valor} (se esperaba 100).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-16. REGLA: el tablero exige sesion. Sin token, o con un usuario inexistente, MDSES.
  // -----------------------------------------------------------------------------------------
  await prueba(
    cli,
    'M11-16. Sin sesion, o con un usuario inexistente, el tablero se niega con MDSES',
    async () => {
      await sembrarUsuarios(cli);
      const consulta = () =>
        cli.query('select * from public.tablero_alertas(null, null, null)');
      const sinSub = await esperarFallo(cli, consulta, async (c) => {
        await c.query(`select set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({ role: 'authenticated' }),
        ]);
        await c.query('set role authenticated');
      });
      const desconocido = await esperarFallo(cli, consulta, (c) =>
        comoUsuario(c, '99999999-0000-0000-0000-000000000017'),
      );
      const encabezado = await esperarFallo(
        cli,
        () => cli.query('select * from public.tablero_encabezado()'),
        (c) => comoUsuario(c, '99999999-0000-0000-0000-000000000017'),
      );
      return {
        ok:
          sinSub !== null &&
          sinSub.code === 'MDSES' &&
          desconocido !== null &&
          desconocido.code === 'MDSES' &&
          encabezado !== null &&
          encabezado.code === 'MDSES',
        detalle:
          `Sin sub en el token: ${sinSub?.code ?? 'aceptado'}; con un sub inexistente: ` +
          `${desconocido?.code ?? 'aceptado'}; el encabezado con un sub inexistente: ` +
          `${encabezado?.code ?? 'aceptado'} (se esperaba MDSES en los tres).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-17. REGLA: el periodo es obligatorio en los bloques que promedian sobre dias, y un periodo
  //         invertido se rechaza.
  // -----------------------------------------------------------------------------------------
  // Un consumo promedio diario exige saber sobre cuantos dias se promedia. Sin periodo la funcion se
  // niega con MDVAL en lugar de promediar sobre un intervalo que nadie declaro.
  await prueba(
    cli,
    'M11-17. La rotacion exige el periodo y rechaza el periodo invertido con MDVAL',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.lider);
      const sinPeriodo = await esperarFallo(cli, () =>
        cli.query('select * from public.tablero_rotacion(null, null, null, null, null)'),
      );
      const invertido = await esperarFallo(cli, () =>
        cli.query(
          "select * from public.tablero_rotacion(date '2026-10-16', date '2026-07-19', null, null, null)",
        ),
      );
      return {
        ok:
          sinPeriodo !== null &&
          sinPeriodo.code === 'MDVAL' &&
          invertido !== null &&
          invertido.code === 'MDVAL',
        detalle:
          `Sin periodo: ${sinPeriodo?.code ?? 'aceptado'}; con el periodo invertido: ` +
          `${invertido?.code ?? 'aceptado'} (se esperaba MDVAL en ambos).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-18. REGLA: ninguna cifra de unidades mezcla unidades de medida distintas (decision T2).
  // -----------------------------------------------------------------------------------------
  // SE SIEMBRAN DOS PRODUCTOS CON UNIDADES BASE DISTINTAS en el mismo almacen y se comprueba que el
  // total llega DESGLOSADO: dos filas, una por unidad, y ninguna que sume las dos. Una cifra que
  // sumara ampollas con cajas no significa nada y el tablero no la produce.
  await prueba(
    cli,
    'M11-18. El total de existencias llega desglosado por unidad de medida base y no sumado',
    async () => {
      await sembrarUsuarios(cli);
      const alm = await crearAlmacenAislado(cli);
      const uno = await crearProductoAislado(cli);
      const dos = await crearProductoAislado(cli);
      // Una unidad base distinta para el segundo producto. Si la semilla solo tuviera una unidad de
      // tipo base, la prueba lo dice en lugar de dar un verde que no demuestra nada.
      const otra = await cli.query(
        `select id from unidad_medida where tipo = 'base' and id <> $1 order by id limit 1`,
        [UM.base],
      );
      if (otra.rowCount !== 1) {
        return {
          ok: false,
          detalle:
            'La base no tiene una segunda unidad de medida de tipo base, de modo que no se puede ' +
            'demostrar el desglose por unidad. Revise supabase/semillas/0001_unidades_medida.sql.',
        };
      }
      await cli.query(
        'update producto set unidad_base_id = $1 where codigo_interno = $2',
        [otra.rows[0].id, dos],
      );
      await entradaM11(cli, uno, 'M11-U1', alm, 10, '2029-01-01', 10);
      await entradaM11(cli, dos, 'M11-U2', alm, 5, '2029-01-01', 10);

      await comoUsuario(cli, U.lider);
      const filas = (
        await cli.query(
          `select unidad_base, unidades from public.tablero_existencias($1, null)
            where dimension = 'total' and clave = 'total' order by unidad_base`,
          [alm],
        )
      ).rows;
      const sumadas = filas.some((f) => Number(f.unidades) === 15);
      return {
        ok: filas.length === 2 && !sumadas,
        detalle:
          `El total llega en ${filas.length} fila(s) (se esperaban 2, una por unidad base): ` +
          `${filas.map((f) => f.unidad_base + '=' + f.unidades).join(', ')}. Ninguna suma las dos ` +
          `en 15 unidades: ${!sumadas}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-19. REGLA: la existencia con la que se compara el stock minimo es la de TODA LA
  //         INSTITUCION, de modo que dos usuarios con almacenes asignados distintos obtienen la
  //         MISMA cifra para el mismo producto (migracion 0046).
  // -----------------------------------------------------------------------------------------
  // SE PRUEBA CON DOS USUARIOS Y DOS ALMACENES CRUZADOS, Y NO HAY OTRA FORMA DE VER ESTE DEFECTO.
  // La version anterior de la alerta sumaba la existencia dentro del alcance del usuario, de modo
  // que con un solo usuario la cifra parecia correcta: el defecto solo aparece cuando se le hace la
  // MISMA pregunta a dos identidades que ven almacenes distintos y las respuestas no coinciden. Cada
  // almacen se asigna a UN solo usuario a proposito; si los dos vieran los dos almacenes, la prueba
  // pasaria en verde con la implementacion defectuosa.
  // EL STOCK MINIMO SE PONE MUY ALTO para que la alerta exista en los dos casos: lo que se compara
  // es la CIFRA de existencia que la alerta informa, no su presencia.
  await prueba(
    cli,
    'M11-19. La existencia del bajo minimo es institucional: dos usuarios con almacenes distintos ' +
      'obtienen la misma cifra',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const almA = await crearAlmacenAislado(cli, 'general', { asignar: false });
      const almB = await crearAlmacenAislado(cli, 'general', { asignar: false });
      await cli.query(
        `insert into usuario_almacen (usuario_id, almacen_codigo) values ($1,$2), ($3,$4)`,
        [U.aux, almA, U.lider, almB],
      );
      await entradaM11(cli, prod, 'M11-I1', almA, 40, '2029-01-01', 10);
      await entradaM11(cli, prod, 'M11-I2', almB, 60, '2029-01-01', 10);
      await cli.query(
        'update producto set stock_minimo = 1000 where codigo_interno = $1',
        [prod],
      );

      const comoQuien = async (usuario) => {
        await comoUsuario(cli, usuario);
        return (
          await cli.query(
            `select cantidad, lote, almacen_codigo, detalle
               from public.tablero_alertas(null, null, null)
              where tipo = 'bajo_minimo' and producto_codigo = $1`,
            [prod],
          )
        ).rows;
      };
      const delAuxiliar = await comoQuien(U.aux);
      const delLider = await comoQuien(U.lider);

      return {
        ok:
          delAuxiliar.length === 1 &&
          delLider.length === 1 &&
          Number(delAuxiliar[0].cantidad) === 100 &&
          Number(delLider[0].cantidad) === 100 &&
          // SIN DETALLE DE ALMACENES AJENOS: la fila es del producto y no de un balde, de modo que
          // el auxiliar no se entera por aqui de cuanto hay en el almacen del lider.
          delAuxiliar[0].lote === null &&
          delAuxiliar[0].almacen_codigo === null,
        detalle:
          `El auxiliar, asignado solo al almacen ${almA} con 40 unidades, informa ` +
          `${delAuxiliar[0]?.cantidad}; el lider, asignado solo al almacen ${almB} con 60, ` +
          `informa ${delLider[0]?.cantidad}. Las dos tienen que ser 100, la existencia de la ` +
          `institucion; con la suma acotada al alcance del usuario serian 40 y 60. La fila no trae ` +
          `lote (${delAuxiliar[0]?.lote}) ni almacen (${delAuxiliar[0]?.almacen_codigo}): es el ` +
          `agregado del producto y no revela el detalle del almacen ajeno.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-20. REGLA: la existencia retenida en cuarentena y la de un lote vencido NO cuentan como
  //         existencia disponible frente al stock minimo (migracion 0046).
  // -----------------------------------------------------------------------------------------
  // ES EXISTENCIA FISICA QUE NO SE PUEDE ENTREGAR, y contarla produce el peor error posible en esta
  // alerta: callar una carencia real. Lo retenido en cuarentena no se puede despachar ni trasladar
  // -la base lo niega con MDCUA- y un lote vencido esta bloqueado para dispensacion por la regla
  // innegociable 3. Un minimo cubierto con cualquiera de los dos es un minimo descubierto.
  // EL CONTROL ES LA CIFRA Y TAMBIEN LA PRESENCIA DE LA ALERTA: el minimo se fija en 100 y las tres
  // existencias suman 120, de modo que si las dos contaran la alerta DESAPARECERIA. Se comprueba a
  // la vez que existe y que informa 30.
  await prueba(
    cli,
    'M11-20. La cuarentena y el lote vencido no cuentan en la existencia del bajo minimo',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const general = await crearAlmacenAislado(cli, 'general');
      const cuar = await crearAlmacenAislado(cli, 'cuarentena');
      await entradaM11(cli, prod, 'M11-D1', general, 30, '2029-01-01', 10);
      await entradaM11(cli, prod, 'M11-D2', cuar, 50, '2029-01-01', 10);
      await entradaM11(cli, prod, 'M11-D3', general, 40, '2020-01-01', 10);
      await cli.query(
        'update producto set stock_minimo = 100 where codigo_interno = $1',
        [prod],
      );

      await comoUsuario(cli, U.aux);
      const filas = (
        await cli.query(
          `select cantidad from public.tablero_alertas(null, null, null)
            where tipo = 'bajo_minimo' and producto_codigo = $1`,
          [prod],
        )
      ).rows;
      return {
        ok: filas.length === 1 && Number(filas[0].cantidad) === 30,
        detalle:
          `La alerta informa ${filas[0]?.cantidad} unidades disponibles frente a un minimo de 100 ` +
          `(se esperaban 30, las del almacen general no vencidas). El mismo producto tiene ademas ` +
          `50 retenidas en el almacen de cuarentena ${cuar} y 40 de un lote vencido en ` +
          `${general}: si contara una de las dos la cifra seria 80 o 70, y si contaran las dos ` +
          `seria 120, con lo cual la alerta no existiria. Filas recibidas: ${filas.length}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-21. REGLA: la alerta de bajo stock minimo solo se calcula para quien puede crear ordenes de
  //         pedido, que es la accion que propone (decision T4, migracion 0046).
  // -----------------------------------------------------------------------------------------
  // UNA ALERTA SIN ACCION PARA ESE USUARIO NO SE MUESTRA, y es el mismo criterio con el que M11-7
  // demuestra que las solicitudes pendientes solo las ve quien decide. El responsable tecnico no
  // tiene ordenes/crear: el aviso le diria que falta existencia sin ofrecerle nada que hacer, y le
  // mostraria ademas una cifra de toda la institucion sobre la que no puede actuar.
  // CON CONTROL POSITIVO EN LAS DOS DIRECCIONES. Que el tecnico no reciba la alerta no basta: una
  // funcion que devolviera cero filas por cualquier otra razon pasaria igual. De modo que se
  // comprueba que el auxiliar SI la recibe, y que el tecnico SI recibe las demas alertas del mismo
  // producto, con lo cual su ausencia es la de esta alerta y no la de la respuesta entera.
  await prueba(
    cli,
    'M11-21. La alerta de bajo minimo la ve quien puede crear ordenes y no el responsable tecnico',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const alm = await crearAlmacenAislado(cli);
      // Un lote vencido, para que el tecnico tenga al menos una alerta de este producto.
      await entradaM11(cli, prod, 'M11-P1', alm, 10, '2020-01-01', 10);
      await cli.query(
        'update producto set stock_minimo = 500 where codigo_interno = $1',
        [prod],
      );

      const alertasDe = async (usuario) => {
        await comoUsuario(cli, usuario);
        return (
          await cli.query(
            `select tipo from public.tablero_alertas(null, null, null)
              where producto_codigo = $1`,
            [prod],
          )
        ).rows.map((f) => f.tipo);
      };
      const delAuxiliar = await alertasDe(U.aux);
      const delTecnico = await alertasDe(U.tecnico);

      return {
        ok:
          delAuxiliar.includes('bajo_minimo') &&
          !delTecnico.includes('bajo_minimo') &&
          delTecnico.includes('lote_vencido'),
        detalle:
          `El auxiliar, que tiene ordenes/crear, recibe: ${delAuxiliar.join(', ')} (tiene que ` +
          `incluir bajo_minimo). El responsable tecnico, que no lo tiene, recibe: ` +
          `${delTecnico.join(', ')} (no puede incluir bajo_minimo, y SI tiene que incluir ` +
          `lote_vencido, que es el control positivo: su respuesta no esta vacia por otra causa).`,
      };
    },
  );

  // =========================================================================================
  // PRUEBAS DEL PASO 17B: EXPORTACION TOTAL DE LOS DATOS Y CARGA INVERSA (M11-22 a M11-36)
  // =========================================================================================
  // TODAS CREAN SUS PROPIOS DATOS (usuarios, producto y almacen aislados, un documento con su
  // movimiento y varias numeraciones) y comparan contra lo que la base contiene EN ESE INSTANTE, no
  // contra cifras fijas: la exportacion es de la base entera, de modo que su contenido depende de
  // lo que haya sembrado bd:demo o dejado el recorrido manual, y el banco debe dar el mismo conteo
  // en una base recien reconstruida y en una con datos. Por eso ninguna prueba afirma "hay N filas":
  // afirma que el archivo reproduce lo que la base tiene, tabla por tabla.
  //
  // EL ARCHIVO SE MANEJA COMO TEXTO. Se pide a la base con `::text` y se entrega a la carga con
  // `$1::jsonb`, sin pasar por JSON.parse y JSON.stringify de JavaScript, que cambiarian la escala de
  // los numericos (1.50 pasaria a 1.5) y harian que la huella de la ida y vuelta difiriera por una
  // causa que no es de la base. Las alteraciones del archivo (version, conteo) se hacen con jsonb_set
  // dentro de la base por la misma razon.
  //
  // UN AVISO SOBRE LAS SECUENCIAS: setval no es transaccional. Las pruebas de carga ajustan las
  // secuencias al maximo cargado y el rollback de `prueba` no las devuelve. Es inocuo -el maximo
  // cargado incluye todo lo confirmado, de modo que la secuencia nunca queda por debajo de una fila
  // real; solo puede quedar por debajo de numeros consumidos por filas que ya se revirtieron-, y se
  // deja dicho para que nadie lo descubra con sorpresa.
  console.log(
    '\n=== Pruebas del Paso 17B: exportacion total y carga inversa (M11) ===\n',
  );

  // La lista de tablas del archivo, la misma que usan la exportacion y la carga.
  async function listaExportacionM11(cli) {
    return (
      await cli.query(
        `select orden, esquema, tabla, orden_filas, esquema || '.' || tabla as clave
           from interno.tablas_exportacion() order by orden`,
      )
    ).rows;
  }

  // count(*) real de cada tabla de la lista, como postgres.
  async function conteosM11(cli) {
    const conteos = {};
    for (const t of await listaExportacionM11(cli)) {
      const r = await cli.query(`select count(*)::int as n from ${t.esquema}.${t.tabla}`);
      conteos[t.clave] = r.rows[0].n;
    }
    return conteos;
  }

  // Huella por tabla: conteo y md5 del contenido ordenado por la clave de la lista.
  async function huellasM11(cli) {
    const huellas = {};
    for (const t of await listaExportacionM11(cli)) {
      const r = await cli.query(
        `select count(*)::int as n,
                md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by ${t.orden_filas}), '')) as h
           from ${t.esquema}.${t.tabla} t`,
      );
      huellas[t.clave] = `${r.rows[0].n}:${r.rows[0].h}`;
    }
    return huellas;
  }

  // Disparadores de usuario que quedaron desactivados en las tablas de la lista (debe ser cero).
  async function disparadoresApagadosM11(cli) {
    const r = await cli.query(
      `select count(*)::int as n
         from pg_trigger g
         join pg_class c on c.oid = g.tgrelid
         join pg_namespace s on s.oid = c.relnamespace
         join interno.tablas_exportacion() x on x.esquema = s.nspname and x.tabla = c.relname
        where not g.tgisinternal and g.tgenabled <> 'O'`,
    );
    return r.rows[0].n;
  }

  // Vacia TODAS las tablas de la lista en una sola sentencia, como postgres: es el "despliegue
  // vacio" que la carga exige. Las tablas operativas son lo que la carga vigila, y las demas se
  // vacian para que el estado de partida sea el mismo en cualquier base.
  async function vaciarExportadasM11(cli) {
    const lista = await listaExportacionM11(cli);
    await cli.query(
      `truncate table ${lista.map((t) => `${t.esquema}.${t.tabla}`).join(', ')}`,
    );
  }

  // Exporta con la identidad de `usuario` y devuelve el archivo como TEXTO, ya de vuelta como postgres.
  async function exportarComoM11(cli, usuario) {
    await comoUsuario(cli, usuario);
    const r = await cli.query('select public.exportar_datos()::text as archivo');
    await comoPostgres(cli);
    return r.rows[0].archivo;
  }

  // Siembra los datos propios de las pruebas de carga: usuarios, un producto y un almacen aislados,
  // un documento con su movimiento y tres numeraciones. Devuelve el ultimo consecutivo entregado.
  async function sembrarOperacionM11(cli) {
    await sembrarUsuarios(cli);
    const prod = await crearProductoAislado(cli);
    const alm = await crearAlmacenAislado(cli);
    await entradaM11(cli, prod, 'M11-L1', alm, 7, '2031-01-01', 3);
    let ultimo = null;
    for (let i = 0; i < 3; i++) {
      ultimo = (
        await cli.query("select public.siguiente_consecutivo('acta_entrega') as c")
      ).rows[0].c;
    }
    return { prod, alm, ultimo };
  }

  // Ida y vuelta completa: exporta, calcula huellas, vacia todo, carga y vuelve a calcular.
  async function idaYVueltaM11(cli) {
    const sembrado = await sembrarOperacionM11(cli);
    const texto = await exportarComoM11(cli, U.lider);
    const antes = await huellasM11(cli);
    await vaciarExportadasM11(cli);
    const vacias = await conteosM11(cli);
    const carga = (
      await cli.query('select * from interno.cargar_exportacion($1::jsonb)', [texto])
    ).rows;
    const despues = await huellasM11(cli);
    return { ...sembrado, texto, antes, vacias, carga, despues };
  }

  // -----------------------------------------------------------------------------------------
  // M11-22. REGLA: exportar exige el permiso exportacion/ejecutar, que el auxiliar no tiene.
  // -----------------------------------------------------------------------------------------
  // La funcion lee la base ENTERA como propietaria, sin recorte de la seguridad de fila, de modo que
  // el permiso es su unica puerta. Se prueba en las DOS funciones y se comprueba ademas que el
  // rechazo no dejo nada escrito: ni fila de historial ni asiento de bitacora.
  await prueba(
    cli,
    'M11-22. El auxiliar recibe MDPER al exportar y al pedir el historial, sin dejar nada escrito',
    async () => {
      await sembrarUsuarios(cli);
      const antes = await conteosM11(cli);
      const eExportar = await esperarFallo(
        cli,
        () => cli.query('select public.exportar_datos()'),
        (c) => comoUsuario(c, U.aux),
      );
      const eHistorial = await esperarFallo(
        cli,
        () => cli.query('select * from public.historial_exportaciones()'),
        (c) => comoUsuario(c, U.aux),
      );
      const despues = await conteosM11(cli);
      return {
        ok:
          eExportar?.code === 'MDPER' &&
          eHistorial?.code === 'MDPER' &&
          JSON.stringify(antes) === JSON.stringify(despues),
        detalle:
          `exportar_datos como auxiliar: ${eExportar ? eExportar.code : 'ACEPTADA'}; ` +
          `historial_exportaciones como auxiliar: ${eHistorial ? eHistorial.code : 'ACEPTADA'} ` +
          `(se esperaba MDPER en las dos). Conteos de todas las tablas antes y despues ` +
          `${JSON.stringify(antes) === JSON.stringify(despues) ? 'identicos' : 'DISTINTOS'}: el ` +
          `rechazo no dejo fila de historial ni asiento de bitacora.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-23. REGLA: quien tiene el permiso SI exporta. Es el control positivo de M11-22.
  // -----------------------------------------------------------------------------------------
  await prueba(
    cli,
    'M11-23. El lider de almacen y el superadministrador exportan: el archivo trae manifiesto y datos',
    async () => {
      await sembrarUsuarios(cli);
      const clave = (await listaExportacionM11(cli)).map((t) => t.clave);
      const completo = (a, usuario) =>
        a.manifiesto?.formato === 'medirix-exportacion' &&
        a.manifiesto.usuario?.id === usuario &&
        Number(a.manifiesto.exportacion_id) > 0 &&
        Number(a.manifiesto.total_registros) > 0 &&
        /^\d{8}-\d{4}$/.test(a.manifiesto.marca_archivo ?? '') &&
        Object.keys(a.datos ?? {}).length === clave.length &&
        clave.every((k) => Array.isArray(a.datos[k])) &&
        a.datos['public.usuario'].some((f) => f.id === usuario);
      const delLider = JSON.parse(await exportarComoM11(cli, U.lider));
      const delSuper = JSON.parse(await exportarComoM11(cli, U.super));
      return {
        ok: completo(delLider, U.lider) && completo(delSuper, U.super),
        detalle:
          `Lider: manifiesto ${delLider.manifiesto?.formato}, ${Object.keys(delLider.datos ?? {}).length} ` +
          `tablas de ${clave.length}, total ${delLider.manifiesto?.total_registros}, marca ` +
          `${delLider.manifiesto?.marca_archivo}. Superadministrador: ` +
          `${Object.keys(delSuper.datos ?? {}).length} tablas, total ${delSuper.manifiesto?.total_registros}. ` +
          `Cada archivo nombra a su exportador y trae su propia fila de usuario.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-24. REGLA: sin sesion no se exporta ni se lee el historial.
  // -----------------------------------------------------------------------------------------
  await prueba(
    cli,
    'M11-24. Anon recibe 42501 en exportar_datos y en historial_exportaciones',
    async () => {
      const eExportar = await esperarFallo(
        cli,
        () => cli.query('select public.exportar_datos()'),
        (c) => comoAnon(c),
      );
      const eHistorial = await esperarFallo(
        cli,
        () => cli.query('select * from public.historial_exportaciones()'),
        (c) => comoAnon(c),
      );
      return {
        ok: eExportar?.code === '42501' && eHistorial?.code === '42501',
        detalle:
          `Sin sesion, exportar_datos: ${eExportar ? eExportar.code : 'ACEPTADA'}; ` +
          `historial_exportaciones: ${eHistorial ? eHistorial.code : 'ACEPTADA'} (se esperaba 42501 ` +
          `en las dos: la funcion esta cerrada a anon antes de llegar a evaluar ningun permiso).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-25. REGLA: la exportacion se registra con la hora del SERVIDOR y su autor, y deja asiento.
  // -----------------------------------------------------------------------------------------
  // Regla innegociable 4: la hora la decide la base. fecha_hora se compara con now() DENTRO de la
  // base, no con el reloj de este proceso. Ademas el archivo incluye su propia fila de historial
  // y su propio asiento, que es lo que hace que el conteo del manifiesto coincida con las filas.
  await prueba(
    cli,
    'M11-25. La exportacion deja su fila con hora del servidor y su asiento en la bitacora, y viaja en el archivo',
    async () => {
      await sembrarUsuarios(cli);
      const texto = await exportarComoM11(cli, U.lider);
      const a = JSON.parse(texto);
      const id = String(a.manifiesto.exportacion_id);
      const fila = (
        await cli.query(
          `select e.usuario_id, e.creado_por, (e.fecha_hora = now()) as hora_servidor
             from exportacion e where e.id = $1::bigint`,
          [id],
        )
      ).rows[0];
      const asientos = (
        await cli.query(
          `select count(*)::int as n, coalesce(bool_and(b.usuario_id = $2::uuid), false) as autor
             from bitacora b
            where b.accion = 'exportar_datos' and b.entidad = 'exportacion' and b.entidad_id = $1::text`,
          [id, U.lider],
        )
      ).rows[0];
      const enArchivo =
        a.datos['public.exportacion'].some((f) => String(f.id) === id) &&
        a.datos['public.bitacora'].some(
          (f) => f.accion === 'exportar_datos' && f.entidad_id === id,
        );
      return {
        ok:
          !!fila &&
          fila.usuario_id === U.lider &&
          fila.creado_por === U.lider &&
          fila.hora_servidor === true &&
          asientos.n === 1 &&
          asientos.autor === true &&
          enArchivo,
        detalle:
          `Fila de exportacion ${id}: usuario ${fila?.usuario_id === U.lider ? 'el exportador' : 'OTRO'}, ` +
          `fecha_hora igual a now() de la base: ${fila?.hora_servidor}. Asientos 'exportar_datos' con ` +
          `entidad_id ${id}: ${asientos.n} (se esperaba 1), autor el exportador: ${asientos.autor}. ` +
          `El archivo trae su propia fila de exportacion y su propio asiento: ${enArchivo}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-26. REGLA: el conteo del manifiesto es el de las tablas y el de lo que el archivo trae.
  // -----------------------------------------------------------------------------------------
  // La carga rechaza el archivo cuyo conteo no se reproduce, de modo que el conteo tiene que ser
  // exacto desde el origen: contra count(*) real y contra la longitud de cada arreglo.
  await prueba(
    cli,
    'M11-26. Los conteos del manifiesto coinciden con count(*) y con el largo de cada arreglo; el total es la suma',
    async () => {
      await sembrarOperacionM11(cli);
      const a = JSON.parse(await exportarComoM11(cli, U.lider));
      const reales = await conteosM11(cli);
      const claves = Object.keys(reales);
      const conteo = a.manifiesto.conteo_por_tabla ?? {};
      const malas = claves.filter(
        (k) => Number(conteo[k]) !== reales[k] || (a.datos[k] ?? []).length !== reales[k],
      );
      const suma = claves.reduce((s, k) => s + Number(conteo[k] ?? 0), 0);
      return {
        ok:
          claves.length > 0 &&
          malas.length === 0 &&
          Object.keys(conteo).length === claves.length &&
          Number(a.manifiesto.total_registros) === suma,
        detalle:
          `${claves.length} tablas; con conteo o arreglo distinto de count(*): ` +
          `${malas.length === 0 ? 'ninguna' : malas.join(', ')}. Total del manifiesto ` +
          `${a.manifiesto.total_registros} frente a la suma de los conteos ${suma}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-27. REGLA: el archivo no contiene nada del esquema auth (decision E5).
  // -----------------------------------------------------------------------------------------
  // CON CONTROL POSITIVO DEL DETECTOR. Un detector que nunca encontrara nada pasaria igual, de modo
  // que se le entrega una copia del archivo con una clave de auth plantada y se comprueba que la
  // delata. El conjunto prohibido es el de las columnas de auth.users que NO existen en ninguna
  // tabla exportada: las que se llaman igual (id, creado_en) son legitimas en las tablas de la
  // institucion. Es mas estricto que comparar contra la tabla de cada fila, que no excluiria nada
  // porque toda clave de una fila es, por definicion, columna de su tabla.
  await prueba(
    cli,
    'M11-27. El archivo no trae ninguna columna ni tabla del esquema auth',
    async () => {
      await sembrarUsuarios(cli);
      const texto = await exportarComoM11(cli, U.lider);
      const a = JSON.parse(texto);
      const lista = await listaExportacionM11(cli);
      const columnasAuth = (
        await cli.query(
          `select column_name from information_schema.columns
            where table_schema = 'auth' and table_name = 'users'`,
        )
      ).rows.map((f) => f.column_name);
      const propias = new Set(
        (
          await cli.query(
            `select c.column_name from information_schema.columns c
              join interno.tablas_exportacion() x
                on x.esquema = c.table_schema and x.tabla = c.table_name`,
          )
        ).rows.map((f) => f.column_name),
      );
      const prohibidas = new Set(columnasAuth.filter((c) => !propias.has(c)));
      const violaciones = (archivo) => {
        const malas = [];
        for (const k of Object.keys(archivo.datos)) {
          if (k.startsWith('auth.')) malas.push(k);
          for (const fila of archivo.datos[k]) {
            for (const campo of Object.keys(fila)) {
              if (prohibidas.has(campo)) malas.push(`${k}.${campo}`);
            }
          }
        }
        return [...new Set(malas)];
      };
      const reales = violaciones(a);
      const plantado = JSON.parse(texto);
      plantado.datos['public.usuario'][0].encrypted_password = 'x';
      plantado.datos['auth.users'] = [];
      const delatadas = violaciones(plantado);
      return {
        ok:
          prohibidas.has('encrypted_password') &&
          lista.length > 0 &&
          reales.length === 0 &&
          delatadas.includes('public.usuario.encrypted_password') &&
          delatadas.includes('auth.users'),
        detalle:
          `auth.users tiene ${columnasAuth.length} columnas, ${prohibidas.size} de ellas sin equivalente ` +
          `en las tablas exportadas (entre ellas encrypted_password: ${prohibidas.has('encrypted_password')}). ` +
          `Violaciones en el archivo real: ${reales.length === 0 ? 'ninguna' : reales.join(', ')}. ` +
          `Control positivo: el detector delata ${delatadas.length} en la copia con claves plantadas ` +
          `(se esperaban 2).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-28. REGLA: la carga y la lista de tablas estan cerradas a la API.
  // -----------------------------------------------------------------------------------------
  await prueba(
    cli,
    'M11-28. anon y authenticated no pueden ejecutar interno.cargar_exportacion ni interno.tablas_exportacion',
    async () => {
      const q = async (rol, funcion) =>
        (
          await cli.query("select has_function_privilege($1, $2, 'execute') as p", [
            rol,
            funcion,
          ])
        ).rows[0].p;
      const cerradas = [];
      for (const f of [
        'interno.cargar_exportacion(jsonb)',
        'interno.tablas_exportacion()',
      ]) {
        for (const rol of ['anon', 'authenticated']) {
          cerradas.push(`${rol} en ${f}: ${await q(rol, f)}`);
        }
      }
      // Controles positivos: el dueno SI las ejecuta y las dos funciones publicas SI estan abiertas
      // a authenticated, de modo que "falso" arriba no es un error de la consulta.
      const dueno = await q('postgres', 'interno.cargar_exportacion(jsonb)');
      const abiertaExportar = await q('authenticated', 'public.exportar_datos()');
      const abiertaHistorial = await q(
        'authenticated',
        'public.historial_exportaciones()',
      );
      return {
        ok:
          cerradas.every((c) => c.endsWith('false')) &&
          dueno === true &&
          abiertaExportar === true &&
          abiertaHistorial === true,
        detalle:
          `${cerradas.join('; ')} (se esperaba falso en las cuatro). Controles: postgres ejecuta ` +
          `cargar_exportacion: ${dueno}; authenticated ejecuta exportar_datos: ${abiertaExportar} ` +
          `e historial_exportaciones: ${abiertaHistorial}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-29. REGLA: la carga se niega si el destino tiene operacion, y no deja nada escrito.
  // -----------------------------------------------------------------------------------------
  await prueba(
    cli,
    'M11-29. La carga se niega con tablas operativas no vacias, nombra la tabla y no deja nada escrito',
    async () => {
      await sembrarOperacionM11(cli);
      const texto = await exportarComoM11(cli, U.lider);
      const antes = await conteosM11(cli);
      const error = await esperarFallo(cli, () =>
        cli.query('select * from interno.cargar_exportacion($1::jsonb)', [texto]),
      );
      const despues = await conteosM11(cli);
      const apagados = await disparadoresApagadosM11(cli);
      return {
        ok:
          error?.code === 'MDVAL' &&
          /documento \(\d+ filas\)/.test(error.message) &&
          /movimiento_kardex \(\d+ filas\)/.test(error.message) &&
          JSON.stringify(antes) === JSON.stringify(despues) &&
          apagados === 0,
        detalle:
          `Con documentos y movimientos en el destino la carga responde ` +
          `${error ? error.code : 'ACEPTADA'}: ${primeraLinea(error?.message ?? '')}. Conteos de ` +
          `las ${Object.keys(antes).length} tablas antes y despues ` +
          `${JSON.stringify(antes) === JSON.stringify(despues) ? 'identicos' : 'DISTINTOS'}; ` +
          `disparadores de usuario apagados despues del rechazo: ${apagados} (se esperaba 0).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-30. REGLA: la carga se niega si la version del esquema no coincide.
  // -----------------------------------------------------------------------------------------
  // El destino NO esta vacio en esta prueba, a proposito: el rechazo por version tiene que llegar
  // ANTES que el de tablas operativas, que es el orden de la decision E4.
  await prueba(
    cli,
    'M11-30. La carga se niega con una version de esquema distinta y no deja nada escrito',
    async () => {
      await sembrarOperacionM11(cli);
      const texto = await exportarComoM11(cli, U.lider);
      const alterado = (
        await cli.query(
          `select jsonb_set($1::jsonb, '{manifiesto,version_esquema}', '"0000_otra_version.sql"')::text as a`,
          [texto],
        )
      ).rows[0].a;
      const antes = await conteosM11(cli);
      const error = await esperarFallo(cli, () =>
        cli.query('select * from interno.cargar_exportacion($1::jsonb)', [alterado]),
      );
      const despues = await conteosM11(cli);
      return {
        ok:
          error?.code === 'MDVAL' &&
          /version de esquema/i.test(error.message) &&
          JSON.stringify(antes) === JSON.stringify(despues),
        detalle:
          `Con version_esquema alterada la carga responde ${error ? error.code : 'ACEPTADA'}: ` +
          `${primeraLinea(error?.message ?? '')}. Conteos antes y despues ` +
          `${JSON.stringify(antes) === JSON.stringify(despues) ? 'identicos' : 'DISTINTOS'}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-31. REGLA: un conteo del manifiesto que no se reproduce aborta la carga ENTERA.
  // -----------------------------------------------------------------------------------------
  // Es la ultima comprobacion y la unica que ocurre DESPUES de escribir, de modo que es la que
  // demuestra que el rechazo deshace lo ya insertado. Se vacia el destino para llegar hasta ella.
  await prueba(
    cli,
    'M11-31. Un conteo alterado del manifiesto aborta la carga y revierte todo lo insertado',
    async () => {
      await sembrarOperacionM11(cli);
      const texto = await exportarComoM11(cli, U.lider);
      const esperado = Number(
        JSON.parse(texto).manifiesto.conteo_por_tabla['public.usuario'],
      );
      const alterado = (
        await cli.query(
          `select jsonb_set($1::jsonb, '{manifiesto,conteo_por_tabla,public.usuario}',
                            to_jsonb((($1::jsonb) #>> '{manifiesto,conteo_por_tabla,public.usuario}')::bigint + 1))::text as a`,
          [texto],
        )
      ).rows[0].a;
      await vaciarExportadasM11(cli);
      const antes = await conteosM11(cli);
      const error = await esperarFallo(cli, () =>
        cli.query('select * from interno.cargar_exportacion($1::jsonb)', [alterado]),
      );
      const despues = await conteosM11(cli);
      const apagados = await disparadoresApagadosM11(cli);
      return {
        ok:
          esperado > 0 &&
          error?.code === 'MDVAL' &&
          /no reproduce el conteo/.test(error.message) &&
          /public\.usuario/.test(error.message) &&
          JSON.stringify(antes) === JSON.stringify(despues) &&
          apagados === 0,
        detalle:
          `Con el conteo de public.usuario subido de ${esperado} a ${esperado + 1}, la carga llega ` +
          `hasta la comprobacion final y responde ${error ? error.code : 'ACEPTADA'}: ` +
          `${primeraLinea(error?.message ?? '')}. Conteos de todas las tablas antes y despues ` +
          `${JSON.stringify(antes) === JSON.stringify(despues) ? 'identicos' : 'DISTINTOS'} (lo ` +
          `insertado se revirtio); disparadores apagados: ${apagados}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-32. REGLA: ida y vuelta identica, tabla por tabla.
  // -----------------------------------------------------------------------------------------
  await prueba(
    cli,
    'M11-32. Ida y vuelta: exportar, vaciar y cargar reproduce el conteo y el contenido de cada tabla',
    async () => {
      const r = await idaYVueltaM11(cli);
      const claves = Object.keys(r.antes);
      const difieren = claves.filter((k) => r.antes[k] !== r.despues[k]);
      const noVacias = claves.filter((k) => r.vacias[k] !== 0);
      const apagados = await disparadoresApagadosM11(cli);
      const conMovimientos =
        Number(r.antes['public.movimiento_kardex'].split(':')[0]) > 0;
      return {
        ok:
          claves.length > 0 &&
          difieren.length === 0 &&
          noVacias.length === 0 &&
          r.carga.length === claves.length &&
          r.carga.every((f) => Number(f.esperado) === Number(f.cargado)) &&
          apagados === 0 &&
          conMovimientos,
        detalle:
          `${claves.length} tablas; tablas que no quedaron vacias antes de cargar: ` +
          `${noVacias.length === 0 ? 'ninguna' : noVacias.join(', ')}; con conteo o huella md5 ` +
          `distintos despues de cargar: ${difieren.length === 0 ? 'ninguna' : difieren.join(', ')}. ` +
          `La carga informo ${r.carga.length} tablas con esperado igual a cargado; disparadores de ` +
          `usuario apagados al terminar: ${apagados} (se esperaba 0); el kardex traia movimientos: ` +
          `${conMovimientos}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-33. REGLA: tras cargar, la numeracion y los identificadores continuan donde iban.
  // -----------------------------------------------------------------------------------------
  // Si el contador de actas volviera a cero se reutilizaria un numero ya emitido, y si una secuencia
  // quedara en su inicio la primera insercion chocaria con una fila cargada.
  await prueba(
    cli,
    'M11-33. Despues de cargar, el consecutivo y los identificadores continuan sin reiniciar ni chocar',
    async () => {
      const r = await idaYVueltaM11(cli);
      const siguiente = (
        await cli.query("select public.siguiente_consecutivo('acta_entrega') as c")
      ).rows[0].c;
      const numero = (c) => Number(String(c).split('-').pop());
      const repetido = (
        await cli.query(
          'select count(*)::int as n from documento where consecutivo = $1',
          [siguiente],
        )
      ).rows[0].n;
      const maxArchivo = async (tabla) =>
        Number(
          (
            await cli.query(
              `select coalesce(max((e ->> 'id')::bigint), 0) as m
                 from jsonb_array_elements($1::jsonb #> $2::text[]) e`,
              [r.texto, ['datos', tabla]],
            )
          ).rows[0].m,
        );
      const maxExportacion = await maxArchivo('public.exportacion');
      const maxBitacora = await maxArchivo('public.bitacora');
      const idExportacion = Number(
        (
          await cli.query(
            'insert into exportacion (usuario_id, creado_por) values ($1, $1) returning id',
            [U.lider],
          )
        ).rows[0].id,
      );
      const idBitacora = Number(
        (
          await cli.query(
            `insert into bitacora (usuario_id, accion, entidad, entidad_id, creado_por)
             values ($1, 'prueba_m11', 'prueba', 'x', $1) returning id`,
            [U.lider],
          )
        ).rows[0].id,
      );
      // seq_producto: solo se lee, sin llamar a nextval, para no consumir un numero real.
      const codigoMayor = Number(
        (
          await cli.query(
            `select max(substring(codigo_interno from '^PR-([0-9]+)$')::bigint) as m from producto`,
          )
        ).rows[0].m,
      );
      const seq = (
        await cli.query(
          'select last_value::bigint as v, is_called from public.seq_producto',
        )
      ).rows[0];
      const siguienteProducto = seq.is_called ? Number(seq.v) + 1 : Number(seq.v);
      return {
        ok:
          numero(siguiente) === numero(r.ultimo) + 1 &&
          repetido === 0 &&
          maxExportacion > 0 &&
          idExportacion > maxExportacion &&
          idBitacora > maxBitacora &&
          siguienteProducto > codigoMayor,
        detalle:
          `Ultimo acta entregado antes de exportar ${r.ultimo}; el siguiente despues de cargar es ` +
          `${siguiente} (se esperaba el numero ${numero(r.ultimo) + 1}), y ${repetido} documentos ` +
          `ya lo tenian. Una fila nueva de exportacion recibe id ${idExportacion} frente a un maximo ` +
          `cargado de ${maxExportacion}, y una de bitacora ${idBitacora} frente a ${maxBitacora}. ` +
          `El proximo codigo de producto seria ${siguienteProducto}, por encima del mayor cargado ` +
          `${codigoMayor}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-34. REGLA: nadie registra una exportacion por fuera de la funcion.
  // -----------------------------------------------------------------------------------------
  // Con la insercion directa abierta, quien tuviera el permiso podia registrar una exportacion sin
  // descargar nada y apagar la alerta de respaldo del tablero. Se prueba la insercion y el uso de la
  // secuencia, con el control positivo de que la funcion SI deja su fila visible al propio lider.
  await prueba(
    cli,
    'M11-34. La insercion directa en exportacion como lider de almacen es rechazada con 42501',
    async () => {
      await sembrarUsuarios(cli);
      const eInsertar = await esperarFallo(
        cli,
        () =>
          cli.query('insert into exportacion (usuario_id, creado_por) values ($1, $1)', [
            U.lider,
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const eSecuencia = await esperarFallo(
        cli,
        () => cli.query("select nextval('exportacion_id_seq')"),
        (c) => comoUsuario(c, U.lider),
      );
      const texto = await exportarComoM11(cli, U.lider);
      const id = String(JSON.parse(texto).manifiesto.exportacion_id);
      await comoUsuario(cli, U.lider);
      const visibles = (
        await cli.query(
          'select count(*)::int as n from exportacion where id = $1::bigint',
          [id],
        )
      ).rows[0].n;
      await comoPostgres(cli);
      return {
        ok: eInsertar?.code === '42501' && eSecuencia?.code === '42501' && visibles === 1,
        detalle:
          `Insertar directo en exportacion: ${eInsertar ? eInsertar.code : 'ACEPTADA'}; usar ` +
          `exportacion_id_seq: ${eSecuencia ? eSecuencia.code : 'ACEPTADA'} (se esperaba 42501 en las ` +
          `dos). Control positivo: la exportacion hecha por la funcion SI es visible para su autor ` +
          `(${visibles} fila).`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-35. REGLA (numeral critico 7): el historial muestra lo que la politica de lectura oculta.
  // -----------------------------------------------------------------------------------------
  // CON DOS USUARIOS DISTINTOS, que es la unica forma de ver el defecto: la tabla recorta el historial
  // de cada usuario a lo suyo, y la funcion devuelve el institucional. Las dos mitades hacen falta.
  await prueba(
    cli,
    'M11-35. El historial que ve el lider incluye la exportacion del superadministrador, con su autor y su total',
    async () => {
      await sembrarUsuarios(cli);
      const delSuper = JSON.parse(await exportarComoM11(cli, U.super));
      const id = String(delSuper.manifiesto.exportacion_id);
      await comoUsuario(cli, U.lider);
      const historial = (
        await cli.query('select * from public.historial_exportaciones()')
      ).rows;
      const tablaAjena = (
        await cli.query(
          'select count(*)::int as n from exportacion where usuario_id = $1::uuid',
          [U.super],
        )
      ).rows[0].n;
      await comoPostgres(cli);
      const fila = historial.find((f) => String(f.id) === id);
      return {
        ok:
          !!fila &&
          fila.usuario_id === U.super &&
          fila.usuario_nombre === 'Super de prueba' &&
          Number(fila.total_registros) === Number(delSuper.manifiesto.total_registros) &&
          tablaAjena === 0,
        detalle:
          `El lider recibe ${historial.length} filas del historial y la ${id}, hecha por el ` +
          `superadministrador, ${fila ? 'figura' : 'NO figura'} con autor "${fila?.usuario_nombre}" y ` +
          `total ${fila?.total_registros} (el del archivo es ${delSuper.manifiesto.total_registros}). ` +
          `Leyendo la tabla directamente, ese mismo lider ve ${tablaAjena} filas del superadministrador ` +
          `(se esperaba 0): la politica de lectura sigue cerrada y no se abrio para lograrlo.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // M11-36. REGLA: la lista de tablas del archivo es EXACTAMENTE la del catalogo.
  // -----------------------------------------------------------------------------------------
  // Una tabla nueva que se agregue al esquema public y no entre en la lista quedaria fuera de la
  // copia institucional sin que nadie lo note. Se comprueba ademas que el orden de la lista
  // respeta las llaves foraneas y que toda clave de orden de filas existe.
  await prueba(
    cli,
    'M11-36. La lista de tablas de la exportacion coincide con las tablas del esquema public e incluye el control de consecutivos',
    async () => {
      const lista = await listaExportacionM11(cli);
      const delCatalogo = (
        await cli.query(
          `select c.relname from pg_class c
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relispartition`,
        )
      ).rows.map((f) => f.relname);
      const publicas = lista.filter((t) => t.esquema === 'public').map((t) => t.tabla);
      const sobran = publicas.filter((t) => !delCatalogo.includes(t));
      const faltan = delCatalogo.filter((t) => !publicas.includes(t));
      const conControl = lista.some(
        (t) => t.esquema === 'interno' && t.tabla === 'consecutivo_control',
      );
      const ordenMal = (
        await cli.query(
          `select hijo.tabla as hijo, padre.tabla as padre
             from pg_constraint k
             join pg_class ch on ch.oid = k.conrelid
             join pg_namespace nh on nh.oid = ch.relnamespace
             join pg_class cp on cp.oid = k.confrelid
             join pg_namespace np on np.oid = cp.relnamespace
             join interno.tablas_exportacion() hijo on hijo.esquema = nh.nspname and hijo.tabla = ch.relname
             join interno.tablas_exportacion() padre on padre.esquema = np.nspname and padre.tabla = cp.relname
            where k.contype = 'f' and padre.orden > hijo.orden`,
        )
      ).rows.map((f) => `${f.hijo}->${f.padre}`);
      const ordenesUnicos = new Set(lista.map((t) => t.orden)).size === lista.length;
      const sinClave = [];
      for (const t of lista) {
        try {
          await cli.query(
            `select 1 from ${t.esquema}.${t.tabla} t order by ${t.orden_filas} limit 1`,
          );
        } catch {
          sinClave.push(t.clave);
          break;
        }
      }
      return {
        ok:
          lista.length > 0 &&
          sobran.length === 0 &&
          faltan.length === 0 &&
          conControl &&
          ordenMal.length === 0 &&
          ordenesUnicos &&
          sinClave.length === 0,
        detalle:
          `${publicas.length} tablas de public en la lista frente a ${delCatalogo.length} en el ` +
          `catalogo; sobran: ${sobran.join(', ') || 'ninguna'}; faltan: ${faltan.join(', ') || 'ninguna'}. ` +
          `Incluye interno.consecutivo_control: ${conControl}. Llaves foraneas contra el orden de la ` +
          `lista: ${ordenMal.join(', ') || 'ninguna mal ordenada'}. Ordenes unicos: ${ordenesUnicos}. ` +
          `Clave de orden de filas inexistente: ${sinClave.join(', ') || 'ninguna'}.`,
      };
    },
  );

  // =========================================================================================
  // PENDIENTE B (asunto P48): el nombre del usuario que no es el autor del dato
  // =========================================================================================
  // -----------------------------------------------------------------------------------------
  // P48-1. REGLA: nombres_de_usuario devuelve el nombre de OTRO usuario, y la tabla `usuario` sigue
  //        mostrando a cada identidad solo su propia fila.
  // -----------------------------------------------------------------------------------------
  // SE PRUEBA CON DOS USUARIOS DISTINTOS porque es la unica forma de ver este defecto: con el dato
  // propio la tabla SI devuelve el nombre, de modo que con un solo usuario todo parece correcto. Las
  // dos mitades hacen falta: que el nombre ajeno SI se obtenga por la funcion, y que la lectura de
  // la tabla siga cerrada, es decir que la correccion no se haya hecho abriendo la politica.
  await prueba(
    cli,
    'P48-1. nombres_de_usuario devuelve el nombre ajeno sin abrir la lectura de la tabla usuario',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.aux);
      const porLaFuncion = (
        await cli.query(
          'select id, nombre, cargo from public.nombres_de_usuario($1::uuid[])',
          [[U.lider, U.tecnico, U.aux]],
        )
      ).rows;
      const porLaTabla = (
        await cli.query('select id, nombre_completo from usuario order by correo')
      ).rows;
      const nombres = new Map(porLaFuncion.map((f) => [f.id, f.nombre]));
      return {
        ok:
          porLaFuncion.length === 3 &&
          nombres.get(U.lider) === 'Lider de prueba' &&
          nombres.get(U.tecnico) === 'Tecnico de prueba' &&
          nombres.get(U.aux) === 'Auxiliar de prueba' &&
          porLaTabla.length === 1 &&
          porLaTabla[0].id === U.aux,
        detalle:
          `El auxiliar obtiene ${porLaFuncion.length} nombres por la funcion (se esperaban 3, ` +
          `incluidos los de otros), y por la tabla usuario sigue viendo ${porLaTabla.length} fila ` +
          `(se esperaba 1, la suya). La correccion del asunto P48 no abrio la politica: le pide a ` +
          `la base la respuesta ya calculada.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // P48-2. REGLA: nombres_de_usuario no devuelve nada mas que nombre y cargo, y esta abierta solo a
  //        la identidad autenticada.
  // -----------------------------------------------------------------------------------------
  // LO QUE NO DEVUELVE IMPORTA TANTO COMO LO QUE DEVUELVE: la politica de `usuario` reserva el
  // correo, el rol y el estado, y una funcion de conveniencia que los filtrara seria una via para
  // leer lo que la politica protege.
  await prueba(
    cli,
    'P48-2. nombres_de_usuario entrega solo nombre y cargo, y solo a la identidad autenticada',
    async () => {
      const columnas = (
        await cli.query(
          `select pg_get_function_result(p.oid) as resultado
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'nombres_de_usuario'`,
        )
      ).rows[0];
      const privilegios = (
        await cli.query(
          `select has_function_privilege('anon', p.oid, 'EXECUTE') as anon,
                  has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'nombres_de_usuario'`,
        )
      ).rows[0];
      const r = String(columnas?.resultado ?? '');
      const reservado = /\b(correo|rol|estado|ultimo_ingreso)\b/i.test(r);
      // Un identificador inexistente no produce fila, en lugar de una fila con nombre nulo.
      await comoUsuario(cli, U.aux);
      const inexistente = (
        await cli.query(
          'select count(*)::int as n from public.nombres_de_usuario($1::uuid[])',
          [['99999999-0000-0000-0000-000000000048']],
        )
      ).rows[0].n;
      const vacio = (
        await cli.query(
          'select count(*)::int as n from public.nombres_de_usuario(null::uuid[])',
        )
      ).rows[0].n;
      return {
        ok:
          !reservado &&
          privilegios.anon === false &&
          privilegios.auth === true &&
          inexistente === 0 &&
          vacio === 0,
        detalle:
          `Tipo de retorno: ${r}. Declara alguna columna reservada por la politica: ${reservado} ` +
          `(se esperaba false). Abierta a anon: ${privilegios.anon} (se esperaba false); a ` +
          `authenticated: ${privilegios.auth} (se esperaba true). Un identificador inexistente ` +
          `produce ${inexistente} filas y un arreglo nulo ${vacio} (se esperaban 0 en ambos: asi ` +
          `el navegador distingue «no existe» de «existe y no tiene nombre»).`,
      };
    },
  );

  // =========================================================================================
  // PENDIENTE C (asunto P49): la verificacion administrativa y la tecnica son obligatorias
  // =========================================================================================
  // -----------------------------------------------------------------------------------------
  // P49-1. REGLA: registrar_recepcion rechaza con MDVAL una linea sin cumple_administrativa o sin
  //        cumple_tecnica, y acepta la que trae las dos.
  // -----------------------------------------------------------------------------------------
  // LA FICHA M05 LO DICE SIN MATICES: «Los campos Cumple Administrativa y Cumple Tecnica son de tipo
  // Si o No». La funcion los escribia sin comprobar nada, y de ahi salio el acta de la demostracion
  // que imprimia «Cumple adm. Sin dato». NO SE RELLENA EL DATO AUSENTE CON «No»: eso afirmaria una no
  // conformidad que nadie declaro, desviaria el lote a cuarentena por la regla R11 y exigiria un
  // motivo escrito que no existe.
  await prueba(
    cli,
    'P49-1. registrar_recepcion exige las dos marcas de verificacion y rechaza la ausencia con MDVAL',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const rsId = await crearRegistroAislado(cli, prod);
      const alm = await crearAlmacenAislado(cli);
      const cab = JSON.stringify({ almacen_destino: alm, numero_factura: 'F-P49-1' });
      const base = {
        producto_codigo: prod,
        lote: 'P49-L1',
        fecha_vencimiento: '2029-01-01',
        cantidad_recibida: 10,
        registro_sanitario_id: rsId,
      };

      const sinAdmin = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            cab,
            JSON.stringify([{ ...base, cumple_tecnica: true }]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const sinTecnica = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            cab,
            JSON.stringify([{ ...base, cumple_administrativa: true }]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const sinNinguna = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            cab,
            JSON.stringify([base]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );
      const nulaExplicita = await esperarFallo(
        cli,
        () =>
          cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb)', [
            cab,
            JSON.stringify([
              { ...base, cumple_administrativa: null, cumple_tecnica: true },
            ]),
          ]),
        (c) => comoUsuario(c, U.lider),
      );

      // Control positivo: con las dos marcas, la recepcion SI se graba y las dos quedan escritas.
      await comoUsuario(cli, U.lider);
      const consecutivo = (
        await cli.query('select public.registrar_recepcion($1::jsonb,$2::jsonb) as c', [
          cab,
          JSON.stringify([
            { ...base, cumple_administrativa: true, cumple_tecnica: true },
          ]),
        ])
      ).rows[0].c;
      await comoPostgres(cli);
      const grabada = (
        await cli.query(
          `select cumple_administrativa, cumple_tecnica from documento_linea
            where documento_consecutivo = $1`,
          [consecutivo],
        )
      ).rows[0];

      return {
        ok:
          sinAdmin !== null &&
          sinAdmin.code === 'MDVAL' &&
          sinTecnica !== null &&
          sinTecnica.code === 'MDVAL' &&
          sinNinguna !== null &&
          sinNinguna.code === 'MDVAL' &&
          nulaExplicita !== null &&
          nulaExplicita.code === 'MDVAL' &&
          grabada.cumple_administrativa === true &&
          grabada.cumple_tecnica === true,
        detalle:
          `Sin la administrativa: ${sinAdmin?.code ?? 'aceptado'}; sin la tecnica: ` +
          `${sinTecnica?.code ?? 'aceptado'}; sin ninguna: ${sinNinguna?.code ?? 'aceptado'}; con ` +
          `la administrativa en nulo explicito: ${nulaExplicita?.code ?? 'aceptado'} (se esperaba ` +
          `MDVAL en los cuatro). Control positivo: con las dos marcas el acta ${consecutivo} se ` +
          `graba con administrativa=${grabada.cumple_administrativa} y ` +
          `tecnica=${grabada.cumple_tecnica}.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // P49-2. REGLA: la barrera esta en la TABLA y no solo en la funcion. Una escritura directa de una
  //        linea de recepcion sin las dos marcas se rechaza aunque no pase por la interfaz.
  // -----------------------------------------------------------------------------------------
  // ES EL NUMERAL 4 DEL CONTRATO: una regla que vive solo en la funcion de grabado la eludiria una
  // funcion nueva mal escrita. Se prueba DESDE FUERA DE LA INTERFAZ, escribiendo la fila como
  // postgres, que es el caso mas desfavorable: ni la politica de fila ni los privilegios estorban, y
  // el disparador debe negarse igual.
  // LA MISMA PRUEBA CUBRE EL REVES: una marca de verificacion en una linea que NO es de recepcion se
  // rechaza tambien, porque un acta de entrega con «Cumple adm.: Si» afirmaria una verificacion
  // administrativa que en una entrega no existe.
  await prueba(
    cli,
    'P49-2. El disparador de la tabla exige las marcas en la recepcion y las prohibe fuera de ella',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const alm = await crearAlmacenAislado(cli);

      const rec = docM11('P49');
      await cli.query(
        `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado,
                                usuario_id)
         values ($1,'recepcion','F-P49-2',$2,'cerrada',$3)`,
        [rec, alm, U.lider],
      );
      const sinMarcas = await esperarFallo(cli, () =>
        cli.query(
          `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                        cantidad_recibida)
           values ($1,1,$2,5)`,
          [rec, prod],
        ),
      );
      const soloUna = await esperarFallo(cli, () =>
        cli.query(
          `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                        cantidad_recibida, cumple_tecnica)
           values ($1,2,$2,5,true)`,
          [rec, prod],
        ),
      );

      // Control positivo: con las dos marcas la fila SI entra.
      await cli.query(
        `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                      cantidad_recibida, cumple_administrativa, cumple_tecnica)
         values ($1,3,$2,5,true,false)`,
        [rec, prod],
      );

      // Un acta de entrega: sus lineas NO llevan marcas y deben poder escribirse sin ellas.
      const ae = docM11('P49AE');
      await cli.query(
        `insert into documento (consecutivo, tipo, area_id, almacen_origen, estado, usuario_id)
         values ($1,'acta_entrega',$2,$3,'cerrada',$4)`,
        [ae, AREA_PRUEBA, alm, U.lider],
      );
      await cli.query(
        `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                      cantidad_solicitada, cantidad_recibida)
         values ($1,1,$2,5,5)`,
        [ae, prod],
      );
      const marcaFueraDeLugar = await esperarFallo(cli, () =>
        cli.query(
          `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                        cantidad_recibida, cumple_administrativa)
           values ($1,2,$2,5,true)`,
          [ae, prod],
        ),
      );

      const entraron = (
        await cli.query(
          'select count(*)::int as n from documento_linea where documento_consecutivo in ($1,$2)',
          [rec, ae],
        )
      ).rows[0].n;

      return {
        ok:
          sinMarcas !== null &&
          sinMarcas.code === 'MDVAL' &&
          soloUna !== null &&
          soloUna.code === 'MDVAL' &&
          marcaFueraDeLugar !== null &&
          marcaFueraDeLugar.code === 'MDVAL' &&
          entraron === 2,
        detalle:
          `Linea de recepcion sin ninguna marca: ${sinMarcas?.code ?? 'aceptada'}; con una sola: ` +
          `${soloUna?.code ?? 'aceptada'}; marca de verificacion en una linea de acta de entrega: ` +
          `${marcaFueraDeLugar?.code ?? 'aceptada'} (se esperaba MDVAL en los tres). Control ` +
          `positivo: entraron ${entraron} lineas legitimas (se esperaban 2, la de recepcion con ` +
          `las dos marcas y la de entrega sin ninguna). La escritura fue directa, como postgres: ` +
          `la barrera no depende de la interfaz ni de los privilegios.`,
      };
    },
  );

  // -----------------------------------------------------------------------------------------
  // P49-3. REGLA: el disparador NO es retroactivo. Una linea historica con el dato vacio se puede
  //        seguir corrigiendo en lo que no son las marcas.
  // -----------------------------------------------------------------------------------------
  // UNA REGLA QUE CASTIGA EL PASADO NO PROTEGE NADA: SOLO BLOQUEA EL ARREGLO. Es el mismo
  // razonamiento que la migracion 0034 dejo escrito para el motivo de retencion. En la base de
  // desarrollo hay diez lineas de recepcion con la marca administrativa vacia, grabadas por bd:demo
  // antes de esta correccion; no se les inventa un valor (regla innegociable 5) y deben poder
  // corregirse en sus otras columnas.
  await prueba(
    cli,
    'P49-3. El disparador no es retroactivo: una linea historica sin marcas se puede corregir',
    async () => {
      await sembrarUsuarios(cli);
      const prod = await crearProductoAislado(cli);
      const alm = await crearAlmacenAislado(cli);
      const rec = docM11('P49H');
      await cli.query(
        `insert into documento (consecutivo, tipo, numero_factura, almacen_destino, estado,
                                usuario_id)
         values ($1,'recepcion','F-P49-3',$2,'cerrada',$3)`,
        [rec, alm, U.lider],
      );
      // Se desactiva el disparador para simular la linea historica, se vuelve a activar y se
      // comprueba que la fila sigue ahi y que se puede corregir lo que no son las marcas.
      await cli.query(
        'alter table documento_linea disable trigger trg_validar_verificacion_linea_recepcion',
      );
      await cli.query(
        `insert into documento_linea (documento_consecutivo, numero_linea, producto_codigo,
                                      cantidad_recibida, observaciones)
         values ($1,1,$2,5,'historica')`,
        [rec, prod],
      );
      await cli.query(
        'alter table documento_linea enable trigger trg_validar_verificacion_linea_recepcion',
      );

      let corregible = true;
      let mensaje = '';
      try {
        await cli.query(
          `update documento_linea set observaciones = 'corregida'
            where documento_consecutivo = $1 and numero_linea = 1`,
          [rec],
        );
      } catch (e) {
        corregible = false;
        mensaje = primeraLinea(e.message);
      }
      // Pero tocar una marca SI exige las dos: la regla rige cuando alguien escribe el dato.
      const tocarLaMarca = await esperarFallo(cli, () =>
        cli.query(
          `update documento_linea set cumple_tecnica = true
            where documento_consecutivo = $1 and numero_linea = 1`,
          [rec],
        ),
      );
      const sigue = (
        await cli.query(
          `select cumple_administrativa, observaciones from documento_linea
            where documento_consecutivo = $1 and numero_linea = 1`,
          [rec],
        )
      ).rows[0];
      return {
        ok:
          corregible &&
          sigue.observaciones === 'corregida' &&
          sigue.cumple_administrativa === null &&
          tocarLaMarca !== null &&
          tocarLaMarca.code === 'MDVAL',
        detalle:
          `La linea historica se corrigio en observaciones: ${corregible}${mensaje ? ' (' + mensaje + ')' : ''}, ` +
          `y su marca administrativa sigue vacia (${sigue.cumple_administrativa}), sin que nadie le ` +
          `invente un valor. Al intentar escribir UNA de las dos marcas: ` +
          `${tocarLaMarca?.code ?? 'aceptado'} (se esperaba MDVAL, porque quien toca el dato debe ` +
          `declararlo completo).`,
      };
    },
  );

  console.log('\n=== Pruebas del sello de seguridad ===\n');

  await prueba(cli, 'Sello: con el sello real evaluarSello acepta (ok)', async () => {
    const v = await evaluarSello(cli);
    return {
      ok: v.estado === 'ok',
      detalle:
        `Con el sello que grabo bd-aplicar-seguridad, evaluarSello devuelve "${v.estado}" (se ` +
        `esperaba "ok"): el banco corre porque la seguridad aplicada coincide con el codigo. Este ` +
        `es el control positivo que demuestra que el juez no responde siempre lo mismo.`,
    };
  });

  await prueba(cli, 'Sello: sin sello el banco se niega a correr', async () => {
    // Dentro de esta transaccion se borra el sello; al cerrar, el rollback de `prueba` lo repone.
    await cli.query('delete from interno.sello_seguridad');
    const v = await evaluarSello(cli);
    return {
      ok: v.estado === 'sin_sello',
      detalle:
        `Sin fila en interno.sello_seguridad (como cuando la aplicacion fallo a medias y la ` +
        `invalido), evaluarSello devuelve "${v.estado}" (se esperaba "sin_sello"): la puerta de ` +
        `entrada habria detenido el banco. El borrado se revierte al cerrar la prueba.`,
    };
  });

  await prueba(
    cli,
    'Sello: con huella que no coincide el banco se niega a correr',
    async () => {
      // Se fuerza una huella distinta de la del codigo; el rollback de `prueba` repone la real.
      await cli.query(
        "update interno.sello_seguridad set huella = 'huella-que-no-corresponde-al-codigo' where id = 1",
      );
      const v = await evaluarSello(cli);
      return {
        ok: v.estado === 'huella_difiere',
        detalle:
          `Con una huella distinta de la del codigo (como cuando se cambia una politica o funcion ` +
          `y no se reaplica la seguridad), evaluarSello devuelve "${v.estado}" (se esperaba ` +
          `"huella_difiere"): la puerta de entrada habria detenido el banco. El cambio se revierte al cerrar.`,
      };
    },
  );

  console.log(
    '\n=== Pruebas del Paso 18A: seguridad previa a la publicacion (M18) ===\n',
  );

  // M18-01. REGLA: el logotipo solo se admite en PNG (migracion 0047). Un SVG puede llevar codigo, y
  //         la barrera es de la tabla: se rechaza aunque lo inserte directo el superadministrador.
  //         Control positivo: un PNG valido SI se inserta en la misma prueba, de modo que el rechazo no
  //         se debe a que el insert estuviera mal armado.
  await prueba(
    cli,
    'M18-01. La base rechaza un logotipo SVG aunque lo inserte el superadministrador (CHECK)',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.super);
      const pngValido =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const svgConScript = Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
          '<script>alert(document.cookie)</script></svg>',
        'utf8',
      ).toString('base64');

      await cli.query('savepoint sp_png');
      const png = await cli.query(
        "insert into logotipo_version (contenido, tipo_mime) values ($1, 'image/png') returning id",
        [pngValido],
      );
      const insertoPng = png.rowCount === 1;
      await cli.query('rollback to savepoint sp_png');

      const eSvg = await esperarFallo(cli, () =>
        cli.query(
          "insert into logotipo_version (contenido, tipo_mime) values ($1, 'image/svg+xml')",
          [svgConScript],
        ),
      );
      await comoPostgres(cli);
      const codigo = eSvg?.code ?? null;
      const nombraLaRestriccion =
        (eSvg?.constraint ?? '') === 'chk_logotipo_solo_png' ||
        String(eSvg?.message ?? '').includes('chk_logotipo_solo_png');
      return {
        ok: insertoPng && codigo === '23514' && nombraLaRestriccion,
        detalle:
          `El PNG valido se inserto (${insertoPng}). El SVG con elemento script fue ` +
          `${eSvg ? 'rechazado' : 'ACEPTADO'} con el codigo ${codigo} (se esperaba 23514) y ` +
          `${nombraLaRestriccion ? 'nombra' : 'NO nombra'} chk_logotipo_solo_png.`,
      };
    },
  );

  // M18-02. REGLA: un token valido de la API cuyo sub no tiene fila en public.usuario NO ve nada.
  //         M16-08 y M11-16 cubren solo funciones (MDSES); aqui se leen TABLAS Y VISTAS, que son las
  //         que la API expone directamente. La lista sale del catalogo y no de una lista cableada:
  //         toda relacion de public con select para authenticated, incluida la que se cree manana.
  //         Cuenta como no visible una relacion con cero filas, o que falle con 42501 o con MDSES; se
  //         reportan las que fallan. Cualquier otro error, o cualquier fila, es FALLO. Control
  //         positivo: como superadministrador varias de esas mismas relaciones devuelven filas.
  await prueba(
    cli,
    'M18-02. Un usuario autenticado sin fila en usuario no lee ninguna fila de ninguna tabla ni vista',
    async () => {
      await sembrarUsuarios(cli);
      await crearProductoAislado(cli);
      const catalogo = await cli.query(
        `select c.relname
           from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'public'
            and c.relkind in ('r','p','v','m','f')
            and has_table_privilege('authenticated', c.oid, 'select')
          order by c.relname`,
      );
      const relaciones = catalogo.rows.map((f) => f.relname);
      const citar = (nombre) => `"${nombre.replace(/"/g, '""')}"`;
      const leerComo = async (idUsuario) => {
        const visibles = [];
        const cerradas = [];
        const otrosErrores = [];
        for (const nombre of relaciones) {
          await cli.query('savepoint sp_lectura');
          try {
            await comoUsuario(cli, idUsuario);
            const r = await cli.query(
              `select count(*)::int as n from public.${citar(nombre)}`,
            );
            if (r.rows[0].n > 0) visibles.push(`${nombre}=${r.rows[0].n}`);
          } catch (e) {
            if (e.code === '42501' || e.code === 'MDSES')
              cerradas.push(`${nombre}:${e.code}`);
            else otrosErrores.push(`${nombre}:${e.code ?? primeraLinea(e.message)}`);
          }
          await cli.query('rollback to savepoint sp_lectura');
        }
        return { visibles, cerradas, otrosErrores };
      };
      const inexistente = await leerComo('99999999-0000-0000-0000-000000000018');
      const superadmin = await leerComo(U.super);
      await comoPostgres(cli);
      const conCatalogo = relaciones.length >= 20;
      const control = superadmin.visibles.length >= 5;
      return {
        ok:
          conCatalogo &&
          control &&
          inexistente.visibles.length === 0 &&
          inexistente.otrosErrores.length === 0,
        detalle:
          `Relaciones de public con select para authenticated: ${relaciones.length} (se esperaban ` +
          `20 o mas). Con un sub sin fila en usuario: ${inexistente.visibles.length} con filas ` +
          `${inexistente.visibles.join(', ') || '(ninguna)'}; ${inexistente.cerradas.length} ` +
          `negadas con 42501 o MDSES${
            inexistente.cerradas.length
              ? ' (' + inexistente.cerradas.join(', ') + ')'
              : ''
          }; otros errores: ${inexistente.otrosErrores.join(', ') || '(ninguno)'}. Control ` +
          `positivo, superadministrador: ${superadmin.visibles.length} relaciones con filas ` +
          `(se esperaban 5 o mas).`,
      };
    },
  );

  console.log(
    '\n=== Pruebas de la orden 18B: cambio obligatorio de contrasena en el primer ingreso (M18B) ===\n',
  );

  // Ayudantes del bloque M18B. Todo se lee como postgres, para ver lo que la API no ve.
  const marcaM18B = async (id) =>
    (
      await cli.query('select debe_cambiar_contrasena as m from usuario where id = $1', [
        id,
      ])
    ).rows[0]?.m;
  const huellasM18B = async (id) =>
    (
      await cli.query(
        'select count(*)::int as n from interno.huella_contrasena_pendiente where usuario_id = $1',
        [id],
      )
    ).rows[0].n;

  // M18B-01. REGLA: todo perfil nuevo nace obligado a cambiar la contrasena, por cualquier via.
  //          Control positivo: el dueno SI puede quitar y volver a poner la marca con la funcion
  //          interna, de modo que el valor leido no es una columna inerte.
  await prueba(
    cli,
    'M18B-01. Un perfil nuevo nace con debe_cambiar_contrasena = true (valor por omision verdadero)',
    async () => {
      await sembrarUsuarios(cli);
      const marcas = [];
      for (const id of [U.aux, U.lider, U.tecnico, U.super, U.ajeno])
        marcas.push(await marcaM18B(id));
      const def = await cli.query(
        `select pg_get_expr(d.adbin, d.adrelid) as v
           from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
          where d.adrelid = 'public.usuario'::regclass and a.attname = 'debe_cambiar_contrasena'`,
      );
      await cli.query('select interno.fijar_cambio_contrasena($1, false)', [U.aux]);
      const quitada = await marcaM18B(U.aux);
      await cli.query('select interno.fijar_cambio_contrasena($1, true)', [U.aux]);
      const repuesta = await marcaM18B(U.aux);
      return {
        ok:
          marcas.every((m) => m === true) &&
          def.rows[0]?.v === 'true' &&
          quitada === false &&
          repuesta === true,
        detalle:
          `Marcas de los cinco perfiles sembrados: ${marcas.join(',')}; valor por omision de la ` +
          `columna: ${def.rows[0]?.v}. Control positivo: tras fijar false la marca es ${quitada} y ` +
          `tras fijar true es ${repuesta}.`,
      };
    },
  );

  // M18B-02. REGLA: la API no escribe la marca por ningun camino, ni siquiera el superadministrador,
  //          porque el grant de usuario es por columna y la deja fuera.
  //          Control positivo: el mismo superadministrador SI actualiza nombre_completo y cargo e
  //          inserta un perfil sin la marca, de modo que el rechazo es de la columna y no de la fila.
  await prueba(
    cli,
    'M18B-02. La API, incluido el superadministrador, no puede escribir debe_cambiar_contrasena (42501) pero si otras columnas',
    async () => {
      await sembrarUsuarios(cli);
      const nuevo = '77777777-7777-7777-7777-777777777718';
      await cli.query(
        `insert into auth.users (id, email) values ($1, 'nuevo18b@prueba.medirix')`,
        [nuevo],
      );
      const eUpdSuper = await esperarFallo(
        cli,
        () =>
          cli.query('update usuario set debe_cambiar_contrasena = false where id = $1', [
            U.aux,
          ]),
        (c) => comoUsuario(c, U.super),
      );
      const eUpdPropio = await esperarFallo(
        cli,
        () =>
          cli.query('update usuario set debe_cambiar_contrasena = false where id = $1', [
            U.aux,
          ]),
        (c) => comoUsuario(c, U.aux),
      );
      const eIns = await esperarFallo(
        cli,
        () =>
          cli.query(
            `insert into usuario (id, correo, nombre_completo, rol, debe_cambiar_contrasena)
             values ($1, 'nuevo18b@prueba.medirix', 'Nuevo', 'auxiliar_almacen', false)`,
            [nuevo],
          ),
        (c) => comoUsuario(c, U.super),
      );
      await comoUsuario(cli, U.super);
      const upd = await cli.query(
        `update usuario set nombre_completo = 'Auxiliar renombrado', cargo = 'Cargo nuevo' where id = $1`,
        [U.aux],
      );
      const ins = await cli.query(
        `insert into usuario (id, correo, nombre_completo, rol)
         values ($1, 'nuevo18b@prueba.medirix', 'Nuevo', 'auxiliar_almacen')`,
        [nuevo],
      );
      await comoPostgres(cli);
      const marcaAux = await marcaM18B(U.aux);
      const marcaNuevo = await marcaM18B(nuevo);
      return {
        ok:
          eUpdSuper?.code === '42501' &&
          eUpdPropio?.code === '42501' &&
          eIns?.code === '42501' &&
          upd.rowCount === 1 &&
          ins.rowCount === 1 &&
          marcaAux === true &&
          marcaNuevo === true,
        detalle:
          `Update de la marca por el superadministrador: ${eUpdSuper?.code ?? 'ACEPTADO'}; por el ` +
          `propio usuario: ${eUpdPropio?.code ?? 'ACEPTADO'}; insert con la marca: ` +
          `${eIns?.code ?? 'ACEPTADO'} (se esperaba 42501 en los tres). Control positivo: update de ` +
          `nombre_completo y cargo ${upd.rowCount} fila(s), insert sin la marca ${ins.rowCount} fila; ` +
          `la marca sigue en ${marcaAux} y el perfil nuevo nace con ${marcaNuevo}.`,
      };
    },
  );

  // M18B-03. REGLA: cambio_contrasena_pendiente() con la identidad de la API devuelve la marca y
  //          guarda la huella de la contrasena vigente; una segunda llamada no la sobrescribe.
  await prueba(
    cli,
    'M18B-03. cambio_contrasena_pendiente() devuelve true con la identidad de la API y guarda la huella',
    async () => {
      await sembrarUsuarios(cli);
      const antes = await huellasM18B(U.aux);
      await comoUsuario(cli, U.aux);
      const r1 = await cli.query('select public.cambio_contrasena_pendiente() as v');
      await comoPostgres(cli);
      const h1 = await cli.query(
        'select huella from interno.huella_contrasena_pendiente where usuario_id = $1',
        [U.aux],
      );
      await cli.query(
        `update auth.users set encrypted_password = 'otro-resumen' where id = $1`,
        [U.aux],
      );
      await comoUsuario(cli, U.aux);
      const r2 = await cli.query('select public.cambio_contrasena_pendiente() as v');
      await comoPostgres(cli);
      const h2 = await cli.query(
        'select huella from interno.huella_contrasena_pendiente where usuario_id = $1',
        [U.aux],
      );
      return {
        ok:
          antes === 0 &&
          r1.rows[0].v === true &&
          r2.rows[0].v === true &&
          h1.rowCount === 1 &&
          /^[0-9a-f]{64}$/.test(h1.rows[0].huella) &&
          h2.rows[0].huella === h1.rows[0].huella,
        detalle:
          `Sin llamada previa habia ${antes} huella(s). Devuelve ${r1.rows[0].v} y guarda ` +
          `${h1.rowCount} huella de ${h1.rows[0]?.huella?.length} caracteres hex. Tras cambiar el ` +
          `resumen y llamar de nuevo devuelve ${r2.rows[0].v} y la huella guardada ` +
          `${h2.rows[0].huella === h1.rows[0].huella ? 'no cambia' : 'CAMBIO'} (la primera manda).`,
      };
    },
  );

  // M18B-04. REGLA: confirmar sin que la contrasena haya cambiado se niega con MDVAL y deja la marca.
  //          Control positivo en la misma prueba: tras cambiar el resumen como dueno, la MISMA llamada
  //          borra la marca y la huella, de modo que la negativa era por la contrasena y no por otra cosa.
  await prueba(
    cli,
    'M18B-04. confirmar_cambio_contrasena() se niega con MDVAL si la contrasena no cambio y, si cambio, borra la marca y la huella',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.aux);
      await cli.query('select public.cambio_contrasena_pendiente()');
      await comoPostgres(cli);
      const eSin = await esperarFallo(
        cli,
        () => cli.query('select public.confirmar_cambio_contrasena()'),
        (c) => comoUsuario(c, U.aux),
      );
      const marcaTras = await marcaM18B(U.aux);
      const huellaTras = await huellasM18B(U.aux);
      await cli.query(
        `update auth.users set encrypted_password = 'resumen-nuevo-18b' where id = $1`,
        [U.aux],
      );
      await comoUsuario(cli, U.aux);
      await cli.query('select public.confirmar_cambio_contrasena()');
      const pendiente = await cli.query(
        'select public.cambio_contrasena_pendiente() as v',
      );
      await comoPostgres(cli);
      const marcaFin = await marcaM18B(U.aux);
      const huellaFin = await huellasM18B(U.aux);
      return {
        ok:
          eSin?.code === 'MDVAL' &&
          marcaTras === true &&
          huellaTras === 1 &&
          marcaFin === false &&
          huellaFin === 0 &&
          pendiente.rows[0].v === false,
        detalle:
          `Sin cambiar la contrasena: ${eSin?.code ?? 'ACEPTADO'} (se esperaba MDVAL), marca ` +
          `${marcaTras}, huellas ${huellaTras}. Control positivo, tras cambiar el resumen como dueno: ` +
          `marca ${marcaFin}, huellas ${huellaFin} y cambio_contrasena_pendiente() devuelve ` +
          `${pendiente.rows[0].v}.`,
      };
    },
  );

  // M18B-05. REGLA: confirmar sin huella previa se niega con MDVAL, aunque la contrasena sea otra,
  //          porque no hay contra que comparar. Esto cubre quien llama a la API sin pasar por la pantalla.
  await prueba(
    cli,
    'M18B-05. confirmar_cambio_contrasena() sin huella previa falla con MDVAL y deja la marca',
    async () => {
      await sembrarUsuarios(cli);
      const huellas = await huellasM18B(U.aux);
      await cli.query(
        `update auth.users set encrypted_password = 'resumen-sin-huella' where id = $1`,
        [U.aux],
      );
      const e = await esperarFallo(
        cli,
        () => cli.query('select public.confirmar_cambio_contrasena()'),
        (c) => comoUsuario(c, U.aux),
      );
      const marca = await marcaM18B(U.aux);
      return {
        ok: huellas === 0 && e?.code === 'MDVAL' && marca === true,
        detalle:
          `Huellas previas: ${huellas}. Confirmar con la contrasena ya distinta pero sin huella: ` +
          `${e?.code ?? 'ACEPTADO'} (se esperaba MDVAL); la marca sigue en ${marca}.`,
      };
    },
  );

  // M18B-06. REGLA: quien no tiene la marca obtiene false, no deja huella y confirmar es inocuo.
  //          Control positivo: el usuario con la marca, en la misma prueba, obtiene true.
  await prueba(
    cli,
    'M18B-06. Un usuario sin marca obtiene false, no deja huella y confirmar no hace nada ni falla',
    async () => {
      await sembrarUsuarios(cli);
      await cli.query('select interno.fijar_cambio_contrasena($1, false)', [U.lider]);
      await comoUsuario(cli, U.lider);
      const r = await cli.query('select public.cambio_contrasena_pendiente() as v');
      await cli.query('select public.confirmar_cambio_contrasena()');
      await comoPostgres(cli);
      const huellaLider = await huellasM18B(U.lider);
      const marcaLider = await marcaM18B(U.lider);
      await comoUsuario(cli, U.tecnico);
      const control = await cli.query('select public.cambio_contrasena_pendiente() as v');
      await comoPostgres(cli);
      return {
        ok:
          r.rows[0].v === false &&
          huellaLider === 0 &&
          marcaLider === false &&
          control.rows[0].v === true,
        detalle:
          `Sin marca: devuelve ${r.rows[0].v}, huellas ${huellaLider}, marca ${marcaLider} tras ` +
          `confirmar sin error. Control positivo, usuario con marca: devuelve ${control.rows[0].v}.`,
      };
    },
  );

  // M18B-07. REGLA: las dos funciones publicas son de authenticated y de nadie mas; la funcion interna
  //          y la tabla de huellas no son alcanzables desde la API. Se prueba con has_function_privilege
  //          y con intentos reales.
  await prueba(
    cli,
    'M18B-07. Las dos funciones son ejecutables por authenticated y no por anon; fijar_cambio_contrasena y la tabla de huellas estan cerradas',
    async () => {
      await sembrarUsuarios(cli);
      const priv = await cli.query(
        `select
           has_function_privilege('authenticated','public.cambio_contrasena_pendiente()','execute') as a1,
           has_function_privilege('authenticated','public.confirmar_cambio_contrasena()','execute') as a2,
           has_function_privilege('anon','public.cambio_contrasena_pendiente()','execute')          as n1,
           has_function_privilege('anon','public.confirmar_cambio_contrasena()','execute')          as n2,
           has_function_privilege('authenticated','interno.fijar_cambio_contrasena(uuid,boolean)','execute') as f1,
           has_function_privilege('anon','interno.fijar_cambio_contrasena(uuid,boolean)','execute')          as f2,
           has_function_privilege('postgres','interno.fijar_cambio_contrasena(uuid,boolean)','execute')      as f3`,
      );
      const p = priv.rows[0];
      const eAnon1 = await esperarFallo(
        cli,
        () => cli.query('select public.cambio_contrasena_pendiente()'),
        (c) => c.query('set role anon'),
      );
      const eAnon2 = await esperarFallo(
        cli,
        () => cli.query('select public.confirmar_cambio_contrasena()'),
        (c) => c.query('set role anon'),
      );
      const eFijar = await esperarFallo(
        cli,
        () => cli.query('select interno.fijar_cambio_contrasena($1, false)', [U.aux]),
        (c) => comoUsuario(c, U.super),
      );
      const eTabla = await esperarFallo(
        cli,
        () => cli.query('select * from interno.huella_contrasena_pendiente'),
        (c) => comoUsuario(c, U.super),
      );
      return {
        ok:
          p.a1 === true &&
          p.a2 === true &&
          p.n1 === false &&
          p.n2 === false &&
          p.f1 === false &&
          p.f2 === false &&
          p.f3 === true &&
          eAnon1?.code === '42501' &&
          eAnon2?.code === '42501' &&
          eFijar?.code === '42501' &&
          eTabla?.code === '42501',
        detalle:
          `authenticated ejecuta pendiente/confirmar: ${p.a1}/${p.a2}; anon: ${p.n1}/${p.n2}; ` +
          `fijar_cambio_contrasena para authenticated: ${p.f1}, anon: ${p.f2}, dueno: ${p.f3} ` +
          `(control positivo). Intentos reales: anon ${eAnon1?.code ?? 'ACEPTADO'}/` +
          `${eAnon2?.code ?? 'ACEPTADO'}, superadministrador sobre fijar ${eFijar?.code ?? 'ACEPTADO'}, ` +
          `sobre la tabla de huellas ${eTabla?.code ?? 'ACEPTADO'} (se esperaba 42501).`,
      };
    },
  );

  // M18B-08. REGLA: la funcion interna rechaza datos incompletos o un perfil inexistente con MDVAL, y
  //          al exigir de nuevo descarta la huella vieja. Control positivo: con un perfil real funciona.
  await prueba(
    cli,
    'M18B-08. interno.fijar_cambio_contrasena rechaza con MDVAL un perfil inexistente o nulos y descarta la huella vieja',
    async () => {
      await sembrarUsuarios(cli);
      await comoUsuario(cli, U.aux);
      await cli.query('select public.cambio_contrasena_pendiente()');
      await comoPostgres(cli);
      const conHuella = await huellasM18B(U.aux);
      await cli.query('select interno.fijar_cambio_contrasena($1, true)', [U.aux]);
      const sinHuella = await huellasM18B(U.aux);
      const eNoExiste = await esperarFallo(cli, () =>
        cli.query('select interno.fijar_cambio_contrasena($1, true)', [
          '99999999-0000-0000-0000-000000000188',
        ]),
      );
      const eNulo = await esperarFallo(cli, () =>
        cli.query('select interno.fijar_cambio_contrasena($1, null)', [U.aux]),
      );
      return {
        ok:
          conHuella === 1 &&
          sinHuella === 0 &&
          eNoExiste?.code === 'MDVAL' &&
          eNulo?.code === 'MDVAL',
        detalle:
          `Huellas antes de fijar: ${conHuella}, despues: ${sinHuella} (se esperaba 1 y 0). Perfil ` +
          `inexistente: ${eNoExiste?.code ?? 'ACEPTADO'}; exigir nulo: ${eNulo?.code ?? 'ACEPTADO'} ` +
          `(se esperaba MDVAL en los dos).`,
      };
    },
  );
  console.log(
    `\nResultado (pruebas de la base de datos): ${pasaron} prueba(s) OK, ${fallaron} con FALLO, de ${pasaron + fallaron} en total.`,
  );
} catch (error) {
  console.error('\nError general del banco de pruebas: ' + primeraLinea(error.message));
  fallaron += 1;
} finally {
  await cli.query('reset role').catch(() => {});
  await cli.query('rollback').catch(() => {});
  await cli.end().catch(() => {});
}

process.exit(fallaron === 0 ? 0 : 1);
