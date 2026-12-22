import { cliente } from './cliente';
import type { Rol } from '../dominio/roles';

// Perfil de la aplicacion del usuario autenticado: su fila en usuario, los almacenes que
// tiene asignados y la lista de permisos que las politicas le reconocen. Todo se lee bajo
// las politicas de seguridad: cada consulta devuelve unicamente lo que el usuario puede
// ver, de modo que esta capa no decide nada, solo refleja lo que la base autoriza.

export interface Almacen {
  codigo: string;
  nombre: string;
  tipo: string;
  estado: string;
}

export interface PermisoConcedido {
  modulo: string;
  accion: string;
  permitido: boolean;
}

export interface Perfil {
  id: string;
  correo: string;
  nombre_completo: string;
  cargo: string | null;
  rol: Rol;
  estado: string;
  ultimo_ingreso: string | null;
  almacenes: Almacen[];
  permisos: PermisoConcedido[];
  esSuperadministrador: boolean;
}

// Carga el perfil completo del usuario de la sesion. Lanza error si no hay fila de usuario
// (cuenta de autenticacion sin perfil de aplicacion) para que la interfaz lo trate como
// acceso no habilitado.
export async function obtenerPerfil(uid: string): Promise<Perfil> {
  const { data: fila, error: errUsuario } = await cliente
    .from('usuario')
    .select('id, correo, nombre_completo, cargo, rol, estado, ultimo_ingreso')
    .eq('id', uid)
    .maybeSingle();

  if (errUsuario) {
    throw new Error(errUsuario.message);
  }
  if (!fila) {
    throw new Error('Su cuenta de acceso no tiene un perfil habilitado en el sistema.');
  }

  const esSuperadministrador = fila.rol === 'superadministrador';

  const { data: asignaciones, error: errAlmacen } = await cliente
    .from('usuario_almacen')
    .select('almacen:almacen_codigo(codigo, nombre, tipo, estado)')
    .eq('usuario_id', uid);

  if (errAlmacen) {
    throw new Error(errAlmacen.message);
  }

  let almacenes: Almacen[] = (asignaciones ?? [])
    .map((a) => a.almacen as unknown as Almacen)
    .filter((a): a is Almacen => Boolean(a));

  // El superadministrador sin asignaciones explicitas opera sobre todos los almacenes
  // activos: la politica de lectura de almacen se lo permite por ser usuario activo.
  if (esSuperadministrador && almacenes.length === 0) {
    const { data: todos, error: errTodos } = await cliente
      .from('almacen')
      .select('codigo, nombre, tipo, estado')
      .eq('estado', 'activo')
      .order('codigo');
    if (errTodos) {
      throw new Error(errTodos.message);
    }
    almacenes = (todos ?? []) as Almacen[];
  }

  const { data: permisos, error: errPermiso } = await cliente
    .from('permiso')
    .select('modulo, accion, permitido');

  if (errPermiso) {
    throw new Error(errPermiso.message);
  }

  return {
    id: fila.id,
    correo: fila.correo,
    nombre_completo: fila.nombre_completo,
    cargo: fila.cargo,
    rol: fila.rol as Rol,
    estado: fila.estado,
    ultimo_ingreso: fila.ultimo_ingreso,
    almacenes,
    permisos: (permisos ?? []) as PermisoConcedido[],
    esSuperadministrador,
  };
}

// Decide si el perfil puede ejecutar una accion sobre un modulo. El superadministrador lo
// puede todo (comodin 'todos'/'todas'); los demas, solo si existe una fila de permiso
// concedida. Es una comodidad de interfaz para ocultar controles: la barrera real son las
// politicas de la base, que repiten esta misma comprobacion al escribir.
export function tienePermiso(perfil: Perfil, modulo: string, accion: string): boolean {
  if (perfil.esSuperadministrador) {
    return true;
  }
  return perfil.permisos.some(
    (p) => p.modulo === modulo && p.accion === accion && p.permitido,
  );
}
