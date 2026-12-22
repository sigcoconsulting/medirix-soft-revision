// Guardian ejecutable: ninguna funcion del esquema public creada en una migracion queda abierta a
// la API. No necesita conexion a la base.
//
// Corre dentro de "npm run verificar" y tambien al inicio de scripts/bd-migrar.mjs, antes de tocar
// la base, con el mismo reparto de trabajo que el guardian de la matriz de aplicabilidad: detener la
// cadena ANTES de aplicar nada es mejor que detenerla a mitad de camino, que es lo que paso al
// cerrar el Paso 14 y dejo una reconstruccion sin sembrar.
//
// El porque de la regla, la excepcion que admite y sus limites estan en el encabezado de
// _verificar-funciones-migraciones.mjs.

import {
  autocontrol,
  leerMigraciones,
  funcionesDeMigracionSinCerrar,
  describirViolacionesFunciones,
  leerCierreGeneral,
  desajustesDeAperturas,
  describirDesajustes,
} from './_verificar-funciones-migraciones.mjs';

// 1. El guardian se comprueba a si mismo antes de juzgar al repositorio. Un detector averiado pasa
//    en verde igual que un repositorio limpio, y en la consola las dos cosas se leen igual.
const fallosDelAutocontrol = autocontrol();
if (fallosDelAutocontrol.length > 0) {
  console.error(
    '\nATENCION. El AUTOCONTROL de este guardian fallo, de modo que su veredicto sobre el\n' +
      'repositorio no significa nada. No es un problema del repositorio: es un problema de este\n' +
      'archivo o de la lista blanca que importa.\n' +
      fallosDelAutocontrol.map((f) => `  - ${f}`).join('\n') +
      '\n\nRevise scripts/_verificar-funciones-migraciones.mjs.',
  );
  process.exit(1);
}

// 2. El repositorio.
const violaciones = funcionesDeMigracionSinCerrar(leerMigraciones());
if (violaciones.length > 0) {
  console.error(
    '\nATENCION. Hay funciones del esquema public creadas en una migracion que ninguna migracion\n' +
      'cierra a la API:\n' +
      describirViolacionesFunciones(violaciones) +
      '\n\nToda funcion de public NACE ABIERTA: PostgreSQL concede la ejecucion al rol PUBLIC y\n' +
      'Supabase la agrega a anon y a authenticated. La ausencia de un grant no protege nada, y el\n' +
      'cierre general de supabase/funciones/9999 se aplica DESPUES de todas las migraciones, de modo\n' +
      'que no alcanza a protegerla durante la fase de migraciones: bd:migrar se detendra al terminar,\n' +
      'y en una reconstruccion se detendra ANTES DE LA SIEMBRA, dejando la base inservible.\n\n' +
      'Agregue en esa misma migracion, o en una nueva si ya esta aplicada:\n' +
      '  revoke all on function <esquema>.<nombre>(<tipos>) from public, anon, authenticated;\n' +
      'y, si la funcion debe ser invocable desde la interfaz, el grant que corresponda a continuacion.\n' +
      'El precedente bien hecho es la migracion 0029; la reparacion de uno mal hecho, la 0039.',
  );
  process.exit(1);
}

// 3. Segunda regla: lo concedido en los archivos y lo autorizado en la lista blanca dicen lo mismo,
//    en los dos sentidos y rol por rol. Esta es la comprobacion que habria evitado la corrida
//    detenida del 2026-11-21, y la hace sin conexion a la base.
const cierre = leerCierreGeneral();
const desajustes = desajustesDeAperturas({ cierre, migraciones: leerMigraciones() });
if (desajustes.length > 0) {
  console.error(
    '\nATENCION. Las concesiones de ejecucion escritas en los archivos y la lista blanca\n' +
      'FUNCIONES_ABIERTAS_AUTORIZADAS no dicen lo mismo:\n' +
      describirDesajustes(desajustes) +
      '\n\nLa regla exige los DOS sitios: el "grant execute" en ' +
      `supabase/funciones/${cierre.nombre}\n` +
      'y la autorizacion con su alcance exacto en scripts/_verificar-cierre-funciones.mjs. Escribir\n' +
      'solo uno de los dos no deja el repositorio a medias: deja la CADENA a medias. El verificador\n' +
      'de catalogo denuncia la funcion como abierta de mas, bd:aplicar-seguridad no graba el sello de\n' +
      'seguridad y bd:probar-sql se niega a correr por falta de sello, de modo que el ultimo comando\n' +
      'falla por una causa que su mensaje no nombra y reaplicar la seguridad no lo arregla.\n' +
      'Si la funcion NO debe estar abierta, quite su grant en lugar de autorizarla.\n',
  );
  process.exit(1);
}

console.log(
  `OK: ${leerMigraciones().length} migracion(es) revisada(s); ninguna deja una funcion de public ` +
    `abierta a la API, y las concesiones de ${cierre.nombre} coinciden con la lista blanca en los ` +
    'dos sentidos (autocontrol del guardian en verde).',
);
