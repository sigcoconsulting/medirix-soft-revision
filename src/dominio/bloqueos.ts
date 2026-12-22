import type { TipoSolicitud } from '../api/solicitudes';

// Decision de que lotes puede ofrecer una pantalla, dado el conjunto de baldes que la base reporta
// bloqueados por un tramite pendiente.
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 14 (M09). Nace del defecto que el propietario confirmo
// dos veces en el recorrido manual del cierre: un lote con solicitud de baja pendiente se ofrecia
// como disponible en la pantalla de salidas cuando la solicitud la habia creado OTRO usuario. La
// barrera de la base nunca fallo -rechazaba al grabar con MDBLQ- pero la pantalla ofrecia una
// operacion condenada, contra el numeral 17 de CLAUDE.md.
//
// POR QUE ESTA DECISION VIVE AQUI Y NO DENTRO DE CADA PANTALLA. Son SEIS las pantallas que dependen
// de ella -salidas, traslados, liberacion y devolucion de cuarentena, el formulario de bajas y
// ajustes, y desde el Paso 15 la toma de inventario fisico-, y la pregunta que tienen que hacerse es
// la misma. Escrita seis veces, basta que una se quede atras para que vuelva el defecto; escrita
// aqui, se prueba una vez y se usa seis. No decide QUE esta bloqueado -eso lo responde la base con
// baldes_bloqueados_por_solicitud- sino que hace la pantalla con esa respuesta.
//
// LA SEXTA NO «OFRECE LOTES» EN EL MISMO SENTIDO, y conviene decirlo para que nadie la saque de la
// lista por eso: la toma de inventario no ofrece un lote para despacharlo, ofrece GRABAR la toma, y
// la base rechaza el grabado con MDBLQ cuando algun balde de la toma tiene un tramite pendiente
// (decision D4 del Paso 15). El modo de fallar es identico al de las otras cinco.
//
// EL MAPA PUEDE SER NULO, y eso significa "la consulta todavia no respondio". En ese caso NO se
// oculta nada: ocultar lotes sin saber si estan bloqueados dejaria al operario sin entender por que
// falta un lote que si puede usar, y la barrera real sigue siendo la base. Es la misma decision que
// se tomo con los parametros que la pantalla no pudo leer: no afirmar lo que no se sabe.

// QUE DICE LA PANTALLA CUANDO ESA CONSULTA FALLA, y por que hace falta decirlo. Un mapa nulo cubre
// dos situaciones que para el filtro son la misma -no se sabe- pero que para el operario no lo son:
// la consulta todavia va en camino, que dura un instante, y la consulta FALLO, que dura toda la
// sesion. En el segundo caso la pantalla volveria a ofrecer en silencio los lotes bloqueados, es
// decir reproduciria exactamente el defecto que el propietario reporto dos veces, y sin nada en la
// pantalla que lo explique. Lo senalo la auditoria de barreras de este lote. No se cambia el filtro
// -seguir ofreciendo es lo correcto, porque ocultar sin saber es peor-: se dice en voz alta que no se
// pudo verificar, de modo que un rechazo posterior de la base no parezca arbitrario. El texto vive
// aqui, con la decision, para que las cuatro pantallas digan lo mismo.
export const AVISO_BLOQUEOS_NO_VERIFICADOS =
  'No se pudo consultar qué lotes tienen un trámite de aprobación pendiente, de modo que ' +
  'la lista puede incluir alguno bloqueado. Puede continuar: la base rechaza la operación ' +
  'si el lote está en trámite. Vuelva a cargar la página y, si persiste, informe a soporte.';

// Clave de un balde (producto, lote, almacen), que es la forma en la que todas las pantallas y la
// capa de datos lo buscan en el mapa. El lote nulo se representa con cadena vacia, igual que en el
// resto de la aplicacion. Vive aqui, con la decision que la usa, y no en la capa de datos: asi un
// modulo de dominio no necesita importar el cliente de la base para componer una cadena.
export function claveBalde(
  productoCodigo: string,
  lote: string | null,
  almacenCodigo: string,
): string {
  return `${productoCodigo}|${lote ?? ''}|${almacenCodigo}`;
}

export type MapaBloqueos = Map<string, TipoSolicitud | null>;

// Verdadero si ese balde tiene un tramite pendiente, propio o de otra persona. Un mapa nulo
// -consulta sin responder- se trata como "no se sabe", y por tanto como no bloqueado.
export function estaBloqueado(
  mapa: MapaBloqueos | null | undefined,
  productoCodigo: string,
  lote: string | null,
  almacenCodigo: string,
): boolean {
  if (!mapa) {
    return false;
  }
  return mapa.has(claveBalde(productoCodigo, lote, almacenCodigo));
}

// Tipo del tramite que bloquea ese balde, o nulo. Nulo significa dos cosas distintas y la pantalla
// no necesita distinguirlas: que no esta bloqueado, o que esta bloqueado y la base no pudo resolver
// el tipo. Para lo segundo, motivoDelBloqueo escribe "trámite de aprobación en curso".
export function tipoQueBloquea(
  mapa: MapaBloqueos | null | undefined,
  productoCodigo: string,
  lote: string | null,
  almacenCodigo: string,
): TipoSolicitud | null {
  if (!mapa) {
    return null;
  }
  return mapa.get(claveBalde(productoCodigo, lote, almacenCodigo)) ?? null;
}

// Los lotes que SI se pueden ofrecer, de una lista de lotes de un mismo almacen. Es la mitad del
// numeral 17 que mas facil se olvida: no basta con advertir del bloqueo, el lote no se debe ofrecer.
export function lotesSinBloqueo<
  T extends { producto_codigo: string; lote: string | null },
>(lotes: T[], almacenCodigo: string, mapa: MapaBloqueos | null | undefined): T[] {
  if (!mapa) {
    return lotes;
  }
  return lotes.filter(
    (l) => !estaBloqueado(mapa, l.producto_codigo, l.lote, almacenCodigo),
  );
}
