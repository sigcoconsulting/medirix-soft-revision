import { cliente } from './cliente';
import type { Rol } from '../dominio/roles';

// Lecturas de la pantalla de usuarios y permisos. Todo pasa por las politicas: un usuario
// corriente solo se vera a si mismo y solo vera su propio rol; el superadministrador vera
// la lista completa, la matriz entera y la bitacora. La capa no filtra: deja que la base
// decida que filas entrega.

export interface UsuarioListado {
  id: string;
  correo: string;
  nombre_completo: string;
  cargo: string | null;
  rol: Rol;
  estado: string;
  ultimo_ingreso: string | null;
  almacenes: string[];
}

export interface FilaPermiso {
  rol: string;
  modulo: string;
  accion: string;
  permitido: boolean;
}

export interface AsientoBitacora {
  id: number;
  fecha_hora: string;
  usuario_id: string | null;
  accion: string;
  entidad: string;
  entidad_id: string | null;
}

// Lista de usuarios con sus almacenes asignados. Se combinan dos consultas en el cliente
// porque la asignacion vive en una tabla aparte; ambas quedan acotadas por sus politicas.
export async function listarUsuarios(): Promise<UsuarioListado[]> {
  const { data: usuarios, error: errUsuarios } = await cliente
    .from('usuario')
    .select('id, correo, nombre_completo, cargo, rol, estado, ultimo_ingreso')
    .order('nombre_completo');
  if (errUsuarios) {
    throw new Error(errUsuarios.message);
  }

  const { data: asignaciones, error: errAsignaciones } = await cliente
    .from('usuario_almacen')
    .select('usuario_id, almacen_codigo');
  if (errAsignaciones) {
    throw new Error(errAsignaciones.message);
  }

  const porUsuario = new Map<string, string[]>();
  for (const a of asignaciones ?? []) {
    const lista = porUsuario.get(a.usuario_id) ?? [];
    lista.push(a.almacen_codigo);
    porUsuario.set(a.usuario_id, lista);
  }

  return (usuarios ?? []).map((u) => ({
    id: u.id,
    correo: u.correo,
    nombre_completo: u.nombre_completo,
    cargo: u.cargo,
    rol: u.rol as Rol,
    estado: u.estado,
    ultimo_ingreso: u.ultimo_ingreso,
    almacenes: (porUsuario.get(u.id) ?? []).sort(),
  }));
}

// Matriz completa de permisos. El superadministrador la ve entera; un usuario corriente
// solo ve las filas de su propio rol.
export async function listarMatrizPermisos(): Promise<FilaPermiso[]> {
  const { data, error } = await cliente
    .from('permiso')
    .select('rol, modulo, accion, permitido');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as FilaPermiso[];
}

// Fija el valor de un permiso (rol/modulo/accion) a permitido o no. La barrera real es la
// politica de la tabla permiso: solo el superadministrador puede insertar o actualizar, de
// modo que si otro rol llamara a esta funcion la base rechazaria la escritura. El upsert
// resuelve el conflicto por la clave unica (rol, modulo, accion): si la fila existe la
// actualiza, si no, la crea. El disparador de auditoria (migracion 0014) deja el asiento en
// la bitacora de forma automatica, con el autor tomado de la sesion.
export async function fijarPermiso(
  rol: string,
  modulo: string,
  accion: string,
  permitido: boolean,
): Promise<void> {
  const { error } = await cliente
    .from('permiso')
    .upsert({ rol, modulo, accion, permitido }, { onConflict: 'rol,modulo,accion' });
  if (error) {
    throw new Error(error.message);
  }
}

// Ultimos asientos de la bitacora de auditoria, del mas reciente al mas antiguo. Solo el
// superadministrador obtiene filas; para el resto la politica devuelve una lista vacia.
export async function listarBitacora(limite = 50): Promise<AsientoBitacora[]> {
  const { data, error } = await cliente
    .from('bitacora')
    .select('id, fecha_hora, usuario_id, accion, entidad, entidad_id')
    .order('fecha_hora', { ascending: false })
    .limit(limite);
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as AsientoBitacora[];
}
