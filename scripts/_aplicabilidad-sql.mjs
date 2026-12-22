// Fuente unica de la matriz de aplicabilidad, cara de generacion.
//
// La matriz se declara UNA sola vez en src/dominio/aplicabilidad.matriz.json. De ese JSON se
// derivan dos artefactos que no pueden divergir: la logica de dominio del front
// (src/dominio/aplicabilidad.ts, que importa el JSON) y la funcion de base
// public.validar_aplicabilidad (supabase/funciones/0003_validar_aplicabilidad.sql). Este modulo
// genera el texto exacto de esa funcion SQL a partir del JSON, y verifica que el archivo
// comiteado coincida. Lo usan dos scripts: generar-aplicabilidad-sql.mjs (reescribe el SQL) y
// el verificador cableado en bd-migrar, bd-aplicar-seguridad y bd-probar-sql.
//
// Por que generar y no escribir a mano: el riesgo es que alguien edite la matriz en un lado y
// olvide el otro, dejando la base y la interfaz discrepando sobre que campo es obligatorio. Al
// generar el SQL del mismo JSON que consume el front, esa discrepancia no puede existir; el
// verificador la convierte en un fallo ruidoso si alguien edita el SQL a mano.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const AQUI = dirname(fileURLToPath(import.meta.url));
export const RUTA_JSON = join(AQUI, '..', 'src', 'dominio', 'aplicabilidad.matriz.json');
export const RUTA_SQL = join(
  AQUI,
  '..',
  'supabase',
  'funciones',
  '0003_validar_aplicabilidad.sql',
);

// Normaliza saltos de linea (CRLF/CR a LF) y espacios al final de linea antes de comparar o
// escribir. En Windows, git puede devolver el archivo con CRLF aunque el generador escriba LF;
// sin esta normalizacion la comparacion fallaria por un detalle de formato, no de contenido.
export function normalizar(texto) {
  return texto.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n');
}

function cargarMatriz() {
  return JSON.parse(readFileSync(RUTA_JSON, 'utf8'));
}

function literalArreglo(ids) {
  if (ids.length === 0) return 'array[]::text[]';
  return `array[${ids.map((id) => `'${id}'`).join(', ')}]`;
}

// Devuelve, para una categoria, los ids de los campos condicionados (mecanismo
// validar_aplicabilidad) que son obligatorios y los que no aplican, en el orden del JSON. Los
// opcionales no figuran en ninguno de los dos, igual que la serie del dispositivo.
function arreglosDeCategoria(campos, categoria) {
  const condicionados = campos.filter((c) => c.mecanismo === 'validar_aplicabilidad');
  const obligatorios = condicionados
    .filter((c) => c.aplicabilidad[categoria] === 'obligatorio')
    .map((c) => c.id);
  const noAplica = condicionados
    .filter((c) => c.aplicabilidad[categoria] === 'no_aplica')
    .map((c) => c.id);
  return { obligatorios, noAplica };
}

function bloqueCase(matriz) {
  return matriz.categorias
    .map((categoria) => {
      const { obligatorios, noAplica } = arreglosDeCategoria(matriz.campos, categoria);
      return (
        `    when '${categoria}' then\n` +
        `      v_obligatorios := ${literalArreglo(obligatorios)};\n` +
        `      v_no_aplica := ${literalArreglo(noAplica)};`
      );
    })
    .join('\n');
}

// Texto completo del archivo 0003. Se genera, no se edita a mano.
export function generarSql() {
  const matriz = cargarMatriz();
  const cuerpo = `-- Funciones, archivo 0003. validar_aplicabilidad.
--
-- ARCHIVO GENERADO. No editar a mano. Se genera desde src/dominio/aplicabilidad.matriz.json con
-- \`npm run generar:aplicabilidad\`. El verificador scripts/_aplicabilidad-sql.mjs (cableado en
-- bd-migrar, bd-aplicar-seguridad y bd-probar-sql) falla de forma ruidosa si este archivo no
-- coincide con lo que ese JSON genera. Cualquier cambio a la matriz se hace en el JSON.
--
-- Materializa en la base la matriz de aplicabilidad de docs/04_matriz_aplicabilidad.md para los
-- campos del maestro de producto condicionados por la categoria. Es el equivalente de la
-- funcion de dominio validarAplicabilidad del front: recibe la categoria y un objeto de valores
-- y devuelve si es valido, que campos obligatorios faltan y que campos que no aplican llegaron
-- con valor. Un campo que no aplica y que trae dato indica un error de integracion que debe
-- rechazarse, no ignorarse.
--
-- Esta funcion da un mensaje preciso (que campo falta o sobra). La barrera dura es la
-- restriccion chk_producto_aplicabilidad de la tabla, que rechaza igual cualquier ruta de
-- escritura; esta funcion existe para explicar el rechazo antes de llegar a la restriccion.
-- La correspondencia de tipo de las unidades (base, comercial, normativa) no se valida aqui:
-- la impone de forma declarativa la clave foranea compuesta de la migracion 0012.
--
-- Es una funcion pura, sin efectos ni lectura de tablas, de modo que la interfaz puede
-- invocarla para validar en linea. Se concede ejecucion a authenticated.

create or replace function public.validar_aplicabilidad(
  p_categoria categoria_producto, p_valores jsonb
)
returns jsonb
language plpgsql
immutable
set search_path = public
as $$
declare
  v_obligatorios text[];
  v_no_aplica text[];
  v_faltantes text[] := '{}';
  v_sobrantes text[] := '{}';
  v_campo text;
begin
  -- Campos obligatorios y campos que no aplican por categoria. Los opcionales (la serie del
  -- dispositivo, obligatoria solo cuando el dispositivo tiene numero de serie rastreable) no
  -- figuran ni en obligatorios ni en no_aplica. Generado desde la matriz.
  case p_categoria
${bloqueCase(matriz)}
  end case;

  -- Falta un obligatorio si la llave no viene, o viene nula, o viene como cadena vacia.
  foreach v_campo in array v_obligatorios loop
    if not (p_valores ? v_campo)
       or nullif(btrim(coalesce(p_valores ->> v_campo, '')), '') is null then
      v_faltantes := v_faltantes || v_campo;
    end if;
  end loop;

  -- Sobra un no_aplica si viene con un valor distinto de nulo o vacio.
  foreach v_campo in array v_no_aplica loop
    if (p_valores ? v_campo)
       and nullif(btrim(coalesce(p_valores ->> v_campo, '')), '') is not null then
      v_sobrantes := v_sobrantes || v_campo;
    end if;
  end loop;

  return jsonb_build_object(
    'valido', (array_length(v_faltantes, 1) is null and array_length(v_sobrantes, 1) is null),
    'faltantes', to_jsonb(v_faltantes),
    'no_aplicables_con_valor', to_jsonb(v_sobrantes)
  );
end;
$$;

grant execute on function public.validar_aplicabilidad(categoria_producto, jsonb) to authenticated;
`;
  return normalizar(cuerpo);
}

// Compara el SQL comiteado contra el generado del JSON. Devuelve { ok, mensaje }. No toca la
// base de datos: es una comparacion de archivos, barata y sin contrasena.
export function verificarAplicabilidad() {
  const esperado = generarSql();
  let actual;
  try {
    actual = normalizar(readFileSync(RUTA_SQL, 'utf8'));
  } catch {
    return {
      ok: false,
      mensaje:
        'No se encontro supabase/funciones/0003_validar_aplicabilidad.sql. ' +
        'Genera la funcion con: npm run generar:aplicabilidad',
    };
  }
  if (actual === esperado) {
    return {
      ok: true,
      mensaje: 'La funcion SQL coincide con la matriz de aplicabilidad.',
    };
  }
  return {
    ok: false,
    mensaje:
      'supabase/funciones/0003_validar_aplicabilidad.sql NO coincide con ' +
      'src/dominio/aplicabilidad.matriz.json. La matriz se edita SOLO en el JSON; la funcion ' +
      'SQL se regenera. Corrige con: npm run generar:aplicabilidad',
  };
}
