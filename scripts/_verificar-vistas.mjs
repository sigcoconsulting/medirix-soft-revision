// Verificador del cierre de VISTAS del esquema public, hermano de _verificar-cierre-funciones.mjs.
//
// POR QUE EXISTE. Para las funciones hay una invariante que se impone sola: toda funcion nace
// cerrada a la API (supabase/funciones/9999) y un verificador confirma que ninguna quedo abierta
// de mas. Las VISTAS no tenian equivalente, y son igual de peligrosas: una vista del esquema public
// con privilegio de lectura es una puerta a datos, y si ademas se declara sin security_invoker
// corre con los privilegios de su dueno y SALTA la RLS de las tablas base. Dos defectos posibles,
// entonces, y este modulo vigila ambos contra el catalogo real, venga por donde venga el cambio.
//
// QUE VIGILA (sobre el esquema public):
//   1. SOBREexposicion: que ninguna vista este legible por un rol de la API (anon o authenticated)
//      mas alla de lo autorizado en la lista blanca de abajo. Es el riesgo de fuga.
//   2. FALTA DE security_invoker: que toda vista AUTORIZADA se haya declarado con
//      security_invoker = true. Una vista autorizada que corre como su dueno expondria filas que la
//      RLS debia ocultar (por ejemplo, saldos de almacenes ajenos), aunque su privilegio este bien.
//
// Lo ejecutan los mismos tres runners que al verificador de funciones: bd-migrar (una migracion
// puede crear o reemplazar una vista), bd-aplicar-seguridad (autoverificacion al terminar, con
// PARADA obligatoria, igual que una funcion abierta de mas) y bd-probar-sql (malla de confirmacion
// antes de comitear). Al estar cableado en los runners, la regla no depende de que nadie la recuerde.
//
// NOTA DE IMPLEMENTACION. 2026-10-27. Paso 8 (M03). Propuesta por Claude; sujeta a revision del
// propietario. No forma parte del contrato original.

// Lista blanca: las UNICAS vistas del esquema public que pueden estar legibles por la API, y a que
// roles. DEBE COINCIDIR con los "grant select on <vista>" de supabase/politicas/0002. Toda vista
// aqui autorizada DEBE ademas declararse con security_invoker = true (se comprueba). Si la lista y
// los grant divergen, este verificador falla de forma ruidosa y obliga a corregir.
export const VISTAS_LECTURA_AUTORIZADAS = [
  { nombre: 'vw_saldo', anon: false, auth: true }, // saldos por almacen; recorta por RLS del kardex
  { nombre: 'vw_proveedor_seleccionable', anon: false, auth: true }, // proveedores aprobados (M03)
  { nombre: 'vw_orden_pedido', anon: false, auth: true }, // estado derivado de la orden de pedido (M04)
  { nombre: 'vw_recepcion', anon: false, auth: true }, // agregados del acta de recepcion (M05)
  { nombre: 'vw_kardex', anon: false, auth: true }, // kardex con saldo acumulado (M06)
  { nombre: 'vw_acta_entrega', anon: false, auth: true }, // acta de entrega con solicitud (M07)
  { nombre: 'vw_cuarentena', anon: false, auth: true }, // existencias retenidas en cuarentena (M08)
  { nombre: 'vw_cuarentena_liberacion', anon: false, auth: true }, // liberaciones ejecutadas (M08)
  { nombre: 'vw_solicitud_aprobacion', anon: false, auth: true }, // bandeja e historial de solicitudes (M09)
  { nombre: 'vw_toma_inventario', anon: false, auth: true }, // cabecera y resumen de la toma (M10)
  { nombre: 'vw_toma_inventario_linea', anon: false, auth: true }, // detalle con su clasificacion (M10)
  { nombre: 'vw_toma_movimiento_posterior', anon: false, auth: true }, // documentos entrados tras la fotografia (M10)
];

function clausulaValues() {
  return VISTAS_LECTURA_AUTORIZADAS.map(
    (v) => `('${v.nombre}', ${v.anon}, ${v.auth})`,
  ).join(',\n    ');
}

// Devuelve las vistas del esquema public que incumplen alguna de las dos reglas. Cada fila trae el
// motivo en el campo `motivo`: 'sobreexpuesta' (legible mas alla de lo autorizado) o 'sin_invoker'
// (autorizada pero declarada sin security_invoker). Una lista vacia significa que todo esta en regla.
export async function vistasExpuestasDeMas(cliente) {
  const sql = `
    with autorizadas(nombre, anon_ok, auth_ok) as (
      values
        ${clausulaValues()}
    ),
    estado as (
      select c.relname as nombre,
             has_table_privilege('anon', c.oid, 'SELECT') as anon_real,
             has_table_privilege('authenticated', c.oid, 'SELECT') as auth_real,
             coalesce('security_invoker=true' = any(c.reloptions), false) as es_invoker
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'v'
    )
    select e.nombre, e.anon_real, e.auth_real, e.es_invoker,
           coalesce(a.anon_ok, false) as anon_autorizado,
           coalesce(a.auth_ok, false) as auth_autorizado,
           (a.nombre is not null) as autorizada,
           case
             when (e.anon_real and not coalesce(a.anon_ok, false))
               or (e.auth_real and not coalesce(a.auth_ok, false)) then 'sobreexpuesta'
             when a.nombre is not null and not e.es_invoker then 'sin_invoker'
             else null
           end as motivo
    from estado e
    left join autorizadas a on a.nombre = e.nombre
    where (e.anon_real and not coalesce(a.anon_ok, false))
       or (e.auth_real and not coalesce(a.auth_ok, false))
       or (a.nombre is not null and not e.es_invoker)
    order by e.nombre;`;
  const r = await cliente.query(sql);
  return r.rows;
}

// Describe cada violacion en una linea legible para los mensajes de error de los runners.
export function describirViolacionesVistas(filas) {
  return filas
    .map((f) => {
      if (f.motivo === 'sin_invoker') {
        return `  - ${f.nombre} esta autorizada pero NO se declaro con security_invoker = true: correria como su dueno y saltaria la RLS de las tablas base`;
      }
      const abiertaA = [f.anon_real ? 'anon' : null, f.auth_real ? 'authenticated' : null]
        .filter(Boolean)
        .join(' y ');
      return `  - ${f.nombre} esta legible por ${abiertaA} sin estar autorizada para ese alcance`;
    })
    .join('\n');
}
