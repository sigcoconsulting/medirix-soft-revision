import { cliente } from './cliente';
import type { TipoSolicitud } from './solicitudes';
// La clave del balde es logica pura y vive en el dominio, de donde la toman tanto esta capa como las
// pantallas: si viviera aqui, un modulo de dominio tendria que importar la capa de datos -y con ella
// el cliente de la base- solo para componer una cadena.
import { claveBalde } from '../dominio/bloqueos';

// Baldes bloqueados por una solicitud de aprobacion pendiente (Paso 14, M09).
//
// POR QUE ESTE MODULO EXISTE, Y POR QUE TODAS LAS PANTALLAS TIENEN QUE USARLO. El numeral 17 de
// CLAUDE.md exige que un lote en tramite no se ofrezca para una operacion que el bloqueo impide y
// que figure entre los bloqueados con su motivo. Hasta este paso cada pantalla lo deducia leyendo
// solicitud_aprobacion por su cuenta, y eso dejo de funcionar en este mismo paso: la politica de
// lectura de esa tabla deja ver a cada usuario UNICAMENTE sus propias solicitudes, de modo que el
// bloqueo producido por la solicitud de OTRA persona era invisible para la pantalla. El operario veia
// el lote ofrecido como disponible y la base se lo rechazaba al grabar, con razon, con MDBLQ.
//
// La lectura no se abrio: expondria el motivo escrito y el solicitante de cada tramite, que es
// informacion del tramite y no del inventario. En su lugar la base publica
// baldes_bloqueados_por_solicitud (supabase/funciones/0022), que devuelve el balde y el tipo de
// tramite y nada mas, acotado a los almacenes que el usuario tiene asignados, y que se apoya en el
// MISMO predicado con el que la base impone el bloqueo. Aqui no se decide nada: se transporta.
//
// AQUI NO HAY UNA SEGUNDA DEFINICION DE "LOTE BLOQUEADO". Este modulo no mira estados ni fechas: la
// pregunta la responde la base. Si alguna pantalla volviera a deducirlo leyendo solicitudes, volveria
// el defecto, y por eso el modulo existe aparte y no dentro de la capa de una sola pantalla.

export interface BaldeBloqueado {
  producto_codigo: string;
  lote: string | null;
  almacen_codigo: string;
  // Tipo del tramite que bloquea. Puede llegar nulo: en ese caso la pantalla dice que hay un
  // tramite en curso sin calificarlo, antes que afirmar un tipo equivocado.
  tipo_tramite: TipoSolicitud | null;
}

export async function listarBaldesBloqueados(): Promise<BaldeBloqueado[]> {
  const { data, error } = await cliente.rpc('baldes_bloqueados_por_solicitud');
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as Record<string, unknown>[]).map((f) => ({
    producto_codigo: f.producto_codigo as string,
    lote: (f.lote as string | null) ?? null,
    almacen_codigo: f.almacen_codigo as string,
    tipo_tramite: (f.tipo_tramite as TipoSolicitud | null) ?? null,
  }));
}

// Mapa de clave de balde al tipo de tramite que lo bloquea, que es la forma en la que las pantallas
// lo consultan. El valor puede ser nulo aunque la clave exista: eso significa "bloqueado, tipo no
// disponible", y no debe confundirse con "no bloqueado", que es la ausencia de la clave.
export async function mapaBaldesBloqueados(): Promise<Map<string, TipoSolicitud | null>> {
  const mapa = new Map<string, TipoSolicitud | null>();
  for (const b of await listarBaldesBloqueados()) {
    mapa.set(claveBalde(b.producto_codigo, b.lote, b.almacen_codigo), b.tipo_tramite);
  }
  return mapa;
}
