// Verificador de una invariante que nos costo una cadena de pruebas en rojo el 2026-11-09: TODO
// PARAMETRO QUE UNA FUNCION DE LA BASE EXIGE DEBE EXISTIR EN LA TABLA parametro.
//
// NOTA DE IMPLEMENTACION. 2026-11-09. Nace del defecto del parametro zona_horaria. La migracion
// 0029 creo las funciones que leen ese parametro y el trigger que lo valida, pero dejo su valor
// inicial solo en la semilla; y como las semillas NO corren al actualizar un despliegue existente,
// la fila nunca se inserto sobre la base con datos del propietario. Resultado: 61 de 90 pruebas de
// base en rojo con el codigo MDZON. En la base de un cliente en operacion habria sido el sistema
// entero sin poder grabar un documento.
//
// La leccion no es "acordarse de sembrar el parametro", porque eso es justamente lo que falla. La
// leccion es que la condicion se tiene que comprobar sola. Este modulo la comprueba leyendo el
// CATALOGO REAL de la base -no el repositorio-, de modo que vigila lo que la base tiene de verdad,
// venga el cambio por donde venga: lee el cuerpo de cada funcion de los esquemas public e interno,
// extrae de el los nombres de parametro que consulta, y comprueba que cada uno exista.
//
// Lo ejecutan bd-migrar (es el momento en que el defecto NACE: la migracion quedo aplicada y el
// dato no esta) y bd-aplicar-seguridad (cuando ya existe la capa de funciones completa, que es
// cuando el conjunto de parametros exigidos esta entero). La prueba P27-5 del banco lo demuestra
// ademas con su propio control, como exige el contrato de no dar nada por terminado sin prueba.
//
// LIMITE CONOCIDO, dicho de frente. La extraccion reconoce la forma literal `clave = 'nombre'`, que
// es como las seis funciones existentes consultan la tabla. Una funcion que armara el nombre del
// parametro de forma dinamica -concatenandolo o recibiendolo como argumento- no seria detectada. No
// se cubre porque hoy ninguna lo hace y porque un detector que intentara resolver nombres
// calculados daria falsos positivos; si alguna vez se escribe una asi, esta nota es el aviso de que
// hay que declararla a mano aqui.

// Quita comentarios y normaliza, para no confundir una MENCION del parametro en un comentario con
// una lectura real. Varias funciones explican en su encabezado que parametros usan, y un detector
// que leyera esas frases exigiria parametros que el codigo no consulta.
export function cuerpoSinComentarios(fuente) {
  return String(fuente ?? '')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

// Devuelve { exigidos, faltantes, existentes }:
//   exigidos   lista de { clave, funciones } con los parametros que el codigo de la base consulta
//   faltantes  los exigidos que no tienen fila en parametro
//   existentes todas las claves presentes hoy en la tabla
export async function revisarParametrosExigidos(cliente) {
  const funciones = await cliente.query(`
    select n.nspname as esquema, p.proname as nombre,
           pg_get_functiondef(p.oid) as definicion
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public','interno')
       and p.prokind = 'f'
     order by n.nspname, p.proname`);

  // `clave = 'xxx'` y `clave='xxx'`, con o sin espacios, con o sin alias de tabla delante. Se
  // exige que la clave empiece por letra para no capturar una cadena vacia ni un comodin.
  //
  // Se excluyen `new.clave = '...'` y `old.clave = '...'`: ahi la funcion es un disparador que
  // pregunta QUE FILA le acaban de escribir, no un lector que EXIGE que el parametro exista. Si no
  // se excluyeran, interno.proteger_sigla_institucional e interno.validar_zona_horaria figurarian
  // como consumidores de un parametro que en realidad solo custodian.
  const patron = /(?<!\bnew\.)(?<!\bold\.)\bclave\s*=\s*'([a-z][a-z0-9_]*)'/g;
  const porClave = new Map();
  for (const f of funciones.rows) {
    const cuerpo = cuerpoSinComentarios(f.definicion);
    for (const hallazgo of cuerpo.matchAll(patron)) {
      const clave = hallazgo[1];
      if (!porClave.has(clave)) {
        porClave.set(clave, new Set());
      }
      porClave.get(clave).add(`${f.esquema}.${f.nombre}`);
    }
  }

  const presentes = await cliente.query('select clave from parametro');
  const existentes = new Set(presentes.rows.map((r) => r.clave));

  const exigidos = [...porClave.entries()]
    .map(([clave, fns]) => ({ clave, funciones: [...fns].sort() }))
    .sort((a, b) => a.clave.localeCompare(b.clave));

  return {
    exigidos,
    faltantes: exigidos.filter((e) => !existentes.has(e.clave)),
    existentes: [...existentes].sort(),
    funcionesRevisadas: funciones.rows.length,
  };
}

// Describe cada falta en una linea legible para los mensajes de error de los runners.
export function describirParametrosFaltantes(faltantes) {
  return faltantes
    .map(
      (f) =>
        `  - falta el parametro "${f.clave}", que consulta ${f.funciones.join(', ')}`,
    )
    .join('\n');
}
