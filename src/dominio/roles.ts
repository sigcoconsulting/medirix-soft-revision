// Etiquetas legibles de los roles. El rol es un tipo enumerado fijo de la base de datos
// (rol_usuario); estas etiquetas son solo su presentacion en la interfaz y no cablean
// ninguna regla de negocio. El orden es el que la pantalla de usuarios usa en columnas.

export type Rol =
  | 'auxiliar_almacen'
  | 'lider_almacen'
  | 'responsable_tecnico'
  | 'lider_biomedico'
  | 'superadministrador';

export const ETIQUETA_ROL: Record<Rol, string> = {
  auxiliar_almacen: 'Auxiliar de almacén',
  lider_almacen: 'Líder de almacén',
  responsable_tecnico: 'Responsable técnico',
  lider_biomedico: 'Líder biomédico',
  superadministrador: 'Superadministrador',
};

// Roles distintos del superadministrador, en el orden de columnas de la matriz. El
// superadministrador se trata aparte: su permiso es el comodin ('todos', 'todas').
export const ROLES_OPERATIVOS: Rol[] = [
  'auxiliar_almacen',
  'lider_almacen',
  'responsable_tecnico',
  'lider_biomedico',
];

export function etiquetaRol(rol: string): string {
  return ETIQUETA_ROL[rol as Rol] ?? rol;
}
