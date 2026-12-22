// Guardian estatico: las cuatro pantallas que ofrecen lotes para una operacion que un tramite
// pendiente impide tienen que preguntarle a la base por los baldes bloqueados Y advertir cuando esa
// consulta falla.
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 14 (M09). Propuesto por Claude; sujeto a revision del
// propietario.
//
// =========================================================================================
// POR QUE EXISTE
// =========================================================================================
// El propietario confirmo dos veces, en el recorrido manual del cierre del paso, que un lote con una
// solicitud de baja pendiente se ofrecia como disponible cuando la solicitud la habia creado OTRO
// usuario. La barrera de la base nunca fallo -rechaza al grabar con MDBLQ- pero ofrecer una operacion
// condenada va contra el numeral 17 y le hace perder el trabajo al operario. La correccion fue
// preguntarle el bloqueo a la base con baldes_bloqueados_por_solicitud, y aplicarla en las CUATRO
// pantallas que ofrecen lotes: salidas, traslados, cuarentena -que ofrece liberacion, devolucion y
// baja- y el propio formulario de bajas y ajustes.
//
// Una correccion repetida en cuatro archivos tiene un modo de fallar propio: que una pantalla nueva,
// o una pantalla reescrita, se quede atras. Y se quedaria atras en silencio, porque la pantalla
// seguiria funcionando: simplemente volveria a ofrecer lotes bloqueados, que es el defecto original.
// Ninguna prueba de interfaz lo atrapa, porque cada pantalla se prueba por separado y lo que falta es
// una relacion entre todas.
//
// Lo segundo que vigila nace de la auditoria de barreras del mismo lote. Mientras la consulta no
// responde, el mapa de bloqueos es nulo y la decision de src/dominio/bloqueos.ts no oculta nada, a
// proposito: ocultar sin saber es peor que ofrecer. Pero ese estado tambien ocurre cuando la consulta
// FALLA, y entonces no dura un instante sino toda la sesion, con la pantalla devuelta al
// comportamiento del defecto y sin nada que lo explique. De ahi el aviso, y de ahi que este guardian
// exija las dos cosas: mirar isError y mostrar el texto comun.
//
// POR QUE UN GUARDIAN SOBRE EL ARCHIVO Y NO UNA PRUEBA. Comprobar el aviso renderizado exigiria
// montar cada pantalla completa -con su enrutador, su cliente de datos y su sesion- y hacer fallar una
// consulta concreta en cada una. Es el mismo reparto de trabajo que el proyecto ya usa para lo que no
// es observable desde el DOM (CLAUDE.md, restriccion 3 de los documentos impresos): el guardian lee
// la declaracion, la prueba comprueba el comportamiento que si puede observar. Aqui la prueba de
// src/dominio/bloqueos.test.ts fija QUE dice el aviso, y este archivo vigila QUIEN lo muestra.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RAIZ } from './_bd-util.mjs';

// Las pantallas que ofrecen lotes para una operacion que el bloqueo impide. La lista es la del
// comentario de src/dominio/bloqueos.ts y se mantiene al dia con ella: una pantalla nueva que ofrezca
// lotes se agrega aqui el mismo dia que se escribe.
export const PANTALLAS_QUE_OFRECEN_LOTES = [
  'src/paginas/salidas/NuevaSalida.tsx',
  'src/paginas/traslados/NuevoTraslado.tsx',
  'src/paginas/cuarentena/Cuarentena.tsx',
  'src/paginas/bajas/BajasAjustes.tsx',
  // Paso 15 (M10). La toma de inventario entra en la lista aunque no «ofrezca lotes» en el sentido
  // de las otras cuatro: lo que ofrece es GRABAR, y la base rechaza el grabado con MDBLQ si algun
  // balde de la toma tiene un tramite pendiente (decision D4). La pregunta que tiene que hacerse es
  // exactamente la misma, y el modo de fallar tambien: si no consultara los baldes bloqueados,
  // ofreceria grabar una toma condenada; y si no advirtiera cuando esa consulta falla, volveria en
  // silencio a ofrecerla.
  'src/paginas/inventario/TomaInventario.tsx',
];

// Lo que cada una tiene que contener, y el por que de cada exigencia en el mensaje de falla.
const EXIGENCIAS = [
  {
    marca: 'baldes-bloqueados',
    falta:
      'no consulta los baldes bloqueados con la clave de consulta ["baldes-bloqueados"] ni ["lotes-bloqueados"]',
    alterna: 'lotes-bloqueados',
  },
  {
    marca: 'bloqueados.isError',
    falta:
      'no mira el estado de error de esa consulta, de modo que un fallo de la consulta la devuelve en silencio a ofrecer lotes bloqueados',
  },
  {
    marca: 'AVISO_BLOQUEOS_NO_VERIFICADOS',
    falta:
      'no muestra el aviso comun de src/dominio/bloqueos.ts cuando la consulta falla',
  },
];

export function pantallasSinAviso(leer) {
  const faltas = [];
  for (const ruta of PANTALLAS_QUE_OFRECEN_LOTES) {
    const fuente = leer(ruta);
    for (const e of EXIGENCIAS) {
      const tiene =
        fuente.includes(e.marca) || (e.alterna ? fuente.includes(e.alterna) : false);
      if (!tiene) {
        faltas.push({ ruta, detalle: e.falta });
      }
    }
  }
  return faltas;
}

// AUTOCONTROL. Un detector que no detecta nada pasa en verde igual que un repositorio limpio. El caso
// 2 es el control positivo: una pantalla que consulta los bloqueos pero no advierte del fallo tiene
// que delatarse, que es el defecto concreto que este guardian vino a impedir.
function autocontrol() {
  const fallos = [];

  const completa =
    "const bloqueados = useQuery({ queryKey: ['baldes-bloqueados'] });\n" +
    '{bloqueados.isError && <Aviso>{AVISO_BLOQUEOS_NO_VERIFICADOS}</Aviso>}';
  const caso1 = pantallasSinAviso(() => completa);
  if (caso1.length !== 0) {
    fallos.push(
      `caso 1: una pantalla completa no deberia reportar faltas y reporto ${JSON.stringify(caso1)}`,
    );
  }

  const sinAviso = "const bloqueados = useQuery({ queryKey: ['baldes-bloqueados'] });";
  const caso2 = pantallasSinAviso(() => sinAviso);
  if (caso2.length !== PANTALLAS_QUE_OFRECEN_LOTES.length * 2) {
    fallos.push(
      'caso 2: una pantalla que consulta los bloqueos pero no advierte del fallo debe delatarse ' +
        `por las dos exigencias que le faltan; se obtuvo ${JSON.stringify(caso2)}`,
    );
  }

  const vacia = pantallasSinAviso(() => '');
  if (vacia.length !== PANTALLAS_QUE_OFRECEN_LOTES.length * 3) {
    fallos.push(
      `caso 3: una pantalla vacia debe faltar en las tres exigencias; se obtuvo ${JSON.stringify(vacia)}`,
    );
  }

  return fallos;
}

const fallosDelControl = autocontrol();
if (fallosDelControl.length > 0) {
  console.error('FALLO EL AUTOCONTROL del guardian del aviso de bloqueos:');
  for (const f of fallosDelControl) console.error(`  - ${f}`);
  console.error(
    '\nEl guardian no se puede dar por valido, de modo que tampoco su veredicto sobre el\n' +
      'repositorio. Corrija scripts/verificar-aviso-bloqueos.mjs.',
  );
  process.exit(1);
}

const faltas = pantallasSinAviso((ruta) => readFileSync(join(RAIZ, ruta), 'utf8'));
if (faltas.length > 0) {
  console.error('PANTALLAS QUE OFRECEN LOTES SIN VERIFICAR EL BLOQUEO:');
  for (const f of faltas) console.error(`  - ${f.ruta} ${f.detalle}`);
  console.error(
    '\nUn lote con un tramite de aprobacion pendiente no se debe ofrecer (numeral 17), y\n' +
      'cuando no se puede saber si lo tiene, la pantalla lo tiene que decir. Ver\n' +
      'src/dominio/bloqueos.ts y supabase/funciones/0022_baldes_bloqueados.sql.',
  );
  process.exit(1);
}

console.log(
  `OK: ${PANTALLAS_QUE_OFRECEN_LOTES.length} pantalla(s) que ofrecen lotes consultan los baldes ` +
    'bloqueados y advierten cuando esa consulta falla (autocontrol del guardian en verde).',
);
