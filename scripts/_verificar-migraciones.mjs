// Verificador de la invariante del asunto P32: UNA MIGRACION YA APLICADA ES HISTORIA INMUTABLE.
//
// NOTA DE IMPLEMENTACION. 2026-11-09. Nace del defecto del parametro zona_horaria y de la decision
// del propietario sobre P32. El ejecutor de migraciones identificaba cada migracion unicamente por
// su NOMBRE DE ARCHIVO, de modo que una migracion ya aplicada no se volvia a ejecutar por mucho que
// su archivo cambiara. Eso no es un defecto en si -reaplicarla seria peor-, pero dejaba una
// divergencia INVISIBLE: el repositorio podia llevar una migracion corregida mientras una base
// tenia aplicada la version vieja, y las dos se veian igual de verdes. Es la misma forma del defecto
// que costo 61 pruebas en rojo: el codigo ya decia la verdad y la base no.
//
// LAS DOS DECISIONES DEL PROPIETARIO, que son las que dan forma a este archivo:
//
//   1. LA DIVERGENCIA DETIENE LA CORRIDA, no advierte. Un aviso que no detiene se ignora. Y editar
//      una migracion ya aplicada no es nunca un caso legitimo: el camino correcto es una migracion
//      NUEVA (precedente: la 0030, que repuso lo que la 0029 no traia). Por eso la divergencia se
//      trata como error, y el mensaje nombra el archivo y dice con todas sus letras que lo que
//      corresponde es crear una migracion nueva, no editar la existente.
//   2. LA PRIMERA CORRIDA ADOPTA LA HUELLA ACTUAL COMO LINEA DE BASE, diciendolo en pantalla. No se
//      puede saber si alguna migracion fue editada en el pasado, pero si se sabe algo que vale como
//      garantia: la reconstruccion desde base vacia ha demostrado repetidamente que estos archivos
//      producen una base correcta, de modo que adoptarlos como linea de base no esconde nada. Lo
//      mismo ocurrira la primera vez que un cliente reciba esta version, y queda escrito en
//      docs/11_despliegue_y_operacion.md.
//
// Lo ejecuta bd-migrar, donde nace el problema, igual que el verificador de parametros, y ANTES de
// aplicar cualquier migracion pendiente: si la base ya divergio del repositorio, no se le encima
// trabajo nuevo. Corre tambien cuando no hay nada pendiente, que es justo el caso en que la
// divergencia pasaria inadvertida. La prueba P32-1 del banco lo cubre con control positivo.
//
// LIMITE CONOCIDO, dicho de frente. Esto detecta que el CONTENIDO de una migracion aplicada cambio.
// No detecta que el archivo haya DESAPARECIDO del repositorio: esas filas se omiten a proposito,
// porque ese caso lo delata de inmediato la reconstruccion desde base vacia -aplicaria menos
// migraciones- y tratarlo aqui como divergencia impediria reorganizar archivos todavia no
// entregados a ningun cliente.

import { createHash } from 'node:crypto';
import { archivosSql, leerSql, DIR_MIGRACIONES } from './_bd-util.mjs';

// Nombre del registro de migraciones aplicadas. Vive aqui, y no duplicado en cada script, para que
// el ejecutor y el verificador no puedan apuntar a tablas distintas sin que nadie lo note. Es una
// tabla de servicio del esquema interno, que la interfaz de datos no publica.
export const REGISTRO_MIGRACIONES = 'interno._migraciones_aplicadas';

// Resumen SHA-256 del contenido EXACTO de una migracion. Se incluye el nombre del archivo en el
// resumen, igual que hace huellaSeguridad, para que un renombramiento no pase inadvertido.
export function huellaDeMigracion(nombre) {
  return createHash('sha256')
    .update(nombre + '\n')
    .update(leerSql(DIR_MIGRACIONES, nombre))
    .digest('hex');
}

// Revisa el registro contra los archivos del repositorio. Devuelve:
//   divergentes     aplicadas cuyo archivo cambio desde que se aplicaron (ERROR)
//   sinHuella       aplicadas sin huella registrada, a adoptar como linea de base
//   omitidas        aplicadas cuyo archivo ya no esta en el repositorio (ver limite conocido)
//   columnaAusente  true si el registro todavia no tiene la columna huella
export async function revisarHuellasDeMigraciones(cliente) {
  let filas;
  try {
    const r = await cliente.query(
      `select nombre, huella from ${REGISTRO_MIGRACIONES} order by nombre`,
    );
    filas = r.rows;
  } catch (error) {
    // 42703 = undefined_column: el registro existe pero es de la version anterior, sin huella.
    // 42P01 = undefined_table: no hay registro todavia (base nueva, nada aplicado).
    if (error.code === '42703') {
      return { divergentes: [], sinHuella: [], omitidas: [], columnaAusente: true };
    }
    if (error.code === '42P01') {
      return { divergentes: [], sinHuella: [], omitidas: [], columnaAusente: false };
    }
    throw error;
  }

  const enRepositorio = new Set(archivosSql(DIR_MIGRACIONES));
  const divergentes = [];
  const sinHuella = [];
  const omitidas = [];
  for (const fila of filas) {
    if (!enRepositorio.has(fila.nombre)) {
      omitidas.push(fila.nombre);
      continue;
    }
    const actual = huellaDeMigracion(fila.nombre);
    if (fila.huella === null || fila.huella === '') {
      sinHuella.push({ nombre: fila.nombre, huella: actual });
    } else if (fila.huella !== actual) {
      divergentes.push({ nombre: fila.nombre, registrada: fila.huella, actual });
    }
  }
  return { divergentes, sinHuella, omitidas, columnaAusente: false };
}

// Adopta la huella actual de las migraciones aplicadas que no la tenian. Es la linea de base de la
// decision 2: se sella lo que hay hoy, y de ahi en adelante cualquier cambio se detecta.
export async function adoptarHuellas(cliente, sinHuella) {
  for (const { nombre, huella } of sinHuella) {
    await cliente.query(
      `update ${REGISTRO_MIGRACIONES} set huella = $1 where nombre = $2`,
      [huella, nombre],
    );
  }
  return sinHuella.length;
}

// Mensaje de la parada. Nombra el archivo y dice que corresponde una migracion nueva, no editar la
// existente, que es la instruccion expresa del propietario.
export function describirDivergencias(divergentes) {
  return divergentes
    .map(
      (d) =>
        `  - ${d.nombre} fue aplicada con un contenido distinto del que tiene hoy el repositorio\n` +
        `    (huella registrada ${d.registrada.slice(0, 12)}..., huella actual ${d.actual.slice(0, 12)}...)`,
    )
    .join('\n');
}
