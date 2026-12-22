// Guardian de las semillas contra el esquema real de la base. Su unico proposito es atrapar, ANTES
// de ejecutar una sola semilla, el defecto que rompio la reconstruccion: un archivo de semilla que
// escribe en una columna que una migracion ya elimino (por ejemplo tipos_producto, codigo_ciiu u
// observaciones de proveedor, que la migracion 0020 quito por habeas data). Ese error solo se veia
// al correr la semilla y arrastraba todo lo que venia despues; aqui se detecta de entrada y se
// nombra el archivo, la tabla y la columna culpables.
//
// POR QUE CONTRA EL ESQUEMA VIVO Y NO CONTRA LAS MIGRACIONES. Se comprueba cada columna de cada
// INSERT contra information_schema.columns de la base ya migrada, no interpretando el texto de las
// migraciones. La base migrada es la fuente exacta: refleja todas las altas, bajas y renombrados de
// columna sin que haya que reimplementar un analizador de SQL que entienda "alter table ... drop
// column" repartido por veinte migraciones. Por eso el guardian recibe un cliente ya conectado y se
// ejecuta al principio de la fase de semilla, cuando las migraciones ya corrieron y nada se ha
// sembrado todavia: si algo no cuadra, la base no queda a medio construir.

import { leerSql, semillasDeLaSiembra } from './_bd-util.mjs';

// Quita comentarios de linea (--) y de bloque (/* */) de un texto SQL, respetando las cadenas entre
// comillas simples (donde '' es una comilla escapada). Asi un "--" dentro de una direccion o un
// correo no se confunde con el inicio de un comentario, y un INSERT comentado no se toma por real.
function quitarComentarios(sql) {
  let salida = '';
  let i = 0;
  const n = sql.length;
  let enCadena = false;
  while (i < n) {
    const c = sql[i];
    const d = i + 1 < n ? sql[i + 1] : '';
    if (enCadena) {
      salida += c;
      if (c === "'") {
        if (d === "'") {
          // Comilla escapada dentro de la cadena: se conservan ambas y se avanza dos.
          salida += d;
          i += 2;
          continue;
        }
        enCadena = false;
      }
      i += 1;
      continue;
    }
    if (c === "'") {
      enCadena = true;
      salida += c;
      i += 1;
      continue;
    }
    if (c === '-' && d === '-') {
      // Comentario de linea: se descarta hasta el salto de linea, que se conserva.
      while (i < n && sql[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && d === '*') {
      // Comentario de bloque: se descarta hasta el cierre.
      i += 2;
      while (i < n && !(sql[i] === '*' && sql[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    salida += c;
    i += 1;
  }
  return salida;
}

// Extrae de un texto SQL (ya sin comentarios) la lista de INSERT con su tabla y sus columnas. Solo
// se admite la forma explicita "insert into <tabla> ( col1, col2, ... )", que es la que usan todas
// las semillas del proyecto: nombrar las columnas es obligatorio para que esta comprobacion tenga
// sentido. La lista de columnas nunca contiene parentesis, de modo que [^)]* la captura completa
// aunque abarque varias lineas. El nombre de tabla puede venir calificado con esquema (public.tabla).
function insertsDe(sql) {
  const expresion =
    /insert\s+into\s+(?:([a-z_][a-z0-9_]*)\.)?([a-z_][a-z0-9_]*)\s*\(([^)]*)\)/gi;
  const inserts = [];
  let coincidencia;
  while ((coincidencia = expresion.exec(sql)) !== null) {
    const esquema = (coincidencia[1] || 'public').toLowerCase();
    const tabla = coincidencia[2].toLowerCase();
    const columnas = coincidencia[3]
      .split(',')
      .map((c) => c.trim().toLowerCase())
      .filter((c) => c.length > 0);
    inserts.push({ esquema, tabla, columnas });
  }
  return inserts;
}

// Lee el esquema real de la base: por cada tabla, el conjunto de sus columnas. Se consulta
// information_schema.columns, que es la radiografia exacta de la base ya migrada.
async function columnasReales(cliente) {
  const r = await cliente.query(
    `select table_schema, table_name, column_name
       from information_schema.columns
      where table_schema not in ('pg_catalog', 'information_schema')`,
  );
  const mapa = new Map();
  for (const fila of r.rows) {
    const clave = `${fila.table_schema}.${fila.table_name}`;
    if (!mapa.has(clave)) mapa.set(clave, new Set());
    mapa.get(clave).add(fila.column_name);
  }
  return mapa;
}

// Recorre todas las semillas y devuelve la lista de incumplimientos: cada INSERT que apunta a una
// tabla inexistente o a una columna que la tabla ya no tiene. Devuelve un arreglo vacio si todo
// cuadra. No ejecuta ninguna semilla ni modifica la base: solo lee information_schema.
export async function columnasInvalidasEnSemillas(cliente) {
  const mapa = await columnasReales(cliente);
  const violaciones = [];
  // Se revisan SIEMPRE todas, minimas y de prueba, aunque la corrida sea minima: una semilla de
  // prueba rota tambien es un defecto del repositorio y conviene verlo en cualquier corrida.
  for (const { directorio, nombre, etiqueta: archivo } of semillasDeLaSiembra()) {
    const sql = quitarComentarios(leerSql(directorio, nombre));
    for (const { esquema, tabla, columnas } of insertsDe(sql)) {
      const clave = `${esquema}.${tabla}`;
      const existentes = mapa.get(clave);
      if (!existentes) {
        violaciones.push({
          archivo,
          tabla: clave,
          columna: null,
          motivo: 'tabla_inexistente',
        });
        continue;
      }
      for (const columna of columnas) {
        if (!existentes.has(columna)) {
          violaciones.push({
            archivo,
            tabla: clave,
            columna,
            motivo: 'columna_inexistente',
          });
        }
      }
    }
  }
  return violaciones;
}

// Redacta en texto claro los incumplimientos encontrados, para que el operario sepa que archivo
// corregir y por que, sin leer el codigo del guardian.
export function describirViolacionesSemillas(violaciones) {
  return violaciones
    .map((v) => {
      if (v.motivo === 'tabla_inexistente') {
        return `  - ${v.archivo}: inserta en la tabla "${v.tabla}", que no existe en la base migrada.`;
      }
      return `  - ${v.archivo}: inserta en "${v.tabla}" la columna "${v.columna}", que no existe (una migracion la elimino o nunca la creo).`;
    })
    .join('\n');
}
