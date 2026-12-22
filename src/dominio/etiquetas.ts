// Etiquetas legibles de modulos, acciones y entidades. Como los roles (dominio/roles.ts),
// estos son mapas de presentacion: traducen un identificador tecnico de la base -que va en
// minusculas, sin tildes y con guion bajo por las convenciones del numeral 8- al texto con
// tildes y acentos que ve el operario. No cablean ninguna regla de negocio; solo deciden
// como se escribe en pantalla lo que la base ya decidio. Si aparece un identificador que no
// esta en el mapa, se humaniza por defecto (se quita el guion bajo y se pone mayuscula
// inicial) para no mostrar nunca un hueco.

function humanizarFallback(texto: string): string {
  const limpio = texto.replace(/_/g, ' ');
  return limpio.charAt(0).toUpperCase() + limpio.slice(1);
}

// Modulos de la matriz de permisos.
export const ETIQUETA_MODULO: Record<string, string> = {
  ordenes: 'Órdenes de pedido',
  recepcion: 'Recepción',
  salidas: 'Salidas',
  traslados: 'Traslados',
  kardex: 'Kardex',
  solicitudes: 'Solicitudes',
  maestros: 'Maestros',
  documentos: 'Documentos',
  exportacion: 'Exportación',
  cuarentena: 'Cuarentena',
  toma_inventario: 'Toma de inventario',
};

// Acciones de la matriz de permisos y de los asientos de la bitacora.
export const ETIQUETA_ACCION: Record<string, string> = {
  crear: 'Crear',
  consultar: 'Consultar',
  decidir: 'Decidir',
  editar: 'Editar',
  anular: 'Anular',
  ejecutar: 'Ejecutar',
  liberar: 'Liberar',
  devolver: 'Devolver al proveedor',
  actualizar: 'Actualizar',
  eliminar: 'Eliminar',
};

// Entidades que registra la bitacora. Incluye las tablas de administracion que audita el
// disparador (migracion 0014) y las tablas de negocio que escriben las funciones.
export const ETIQUETA_ENTIDAD: Record<string, string> = {
  usuario: 'Usuario',
  permiso: 'Permiso',
  usuario_almacen: 'Asignación de almacén',
  parametro: 'Parámetro',
  configuracion_institucion: 'Configuración institucional',
  logotipo_version: 'Versión de logotipo',
  documento: 'Documento',
  producto: 'Producto',
  proveedor: 'Proveedor',
  solicitud_aprobacion: 'Solicitud de aprobación',
};

// Tipos de documento (enum tipo_documento de la migracion 0002). El kardex los muestra para que se
// vea de que documento nacio cada movimiento.
export const ETIQUETA_TIPO_DOCUMENTO: Record<string, string> = {
  recepcion: 'Acta de recepción',
  orden_pedido: 'Orden de pedido',
  acta_entrega: 'Acta de entrega',
  traslado: 'Traslado',
  // Agregado al enumerado por la migracion 0033 (Paso 13, M08). La devolucion saca existencia de la
  // institucion hacia el proveedor y por eso no tiene almacen de destino.
  devolucion: 'Devolución al proveedor',
  ajuste: 'Ajuste',
  baja: 'Baja',
  toma_inventario: 'Toma de inventario físico',
  anulacion: 'Anulación',
};

// Motivos acotados de la retencion en cuarentena (columna documento_linea.motivo_retencion,
// migracion 0034). Mapa de presentacion: la base guarda el identificador tecnico y aqui se decide
// como se escribe en pantalla. No cablea ninguna regla; la lista de valores validos la impone la
// restriccion ck_motivo_retencion_valores de la base.
export const ETIQUETA_MOTIVO_RETENCION: Record<string, string> = {
  no_conformidad_tecnica: 'No conformidad técnica',
  alerta_sanitaria: 'Alerta sanitaria',
  recall_proveedor: 'Recall del proveedor',
  registro_sanitario_no_vigente: 'Registro sanitario no vigente',
  otro: 'Otro motivo',
};

export function etiquetaMotivoRetencion(motivo: string | null): string {
  if (!motivo) {
    return 'Sin motivo declarado';
  }
  return ETIQUETA_MOTIVO_RETENCION[motivo] ?? humanizarFallback(motivo);
}

// Clases de movimiento (enum clase_movimiento de la migracion 0002). La clase es el dato que
// distingue hechos que de otro modo se confundirian: 'apertura' es el inventario inicial con el que
// arranco el sistema y 'recepcion' es una compra real a un proveedor (docs/03, R19); 'reversion' es
// el movimiento que deshace otro por anulacion y no una operacion de almacen (regla innegociable 5,
// que prohibe borrar). Confundir una apertura con una compra falsearia cualquier medicion de
// consumo, y confundir una reversion con un movimiento propio contaria dos veces el mismo hecho.
export const ETIQUETA_CLASE_MOVIMIENTO: Record<string, string> = {
  recepcion: 'Recepción',
  apertura: 'Inventario inicial',
  salida_consumo: 'Consumo',
  traslado: 'Traslado',
  ajuste: 'Ajuste',
  baja: 'Baja',
  devolucion: 'Devolución',
  reversion: 'Reversión por anulación',
};

export function etiquetaTipoDocumento(tipo: string | null): string {
  if (!tipo) {
    return '—';
  }
  return ETIQUETA_TIPO_DOCUMENTO[tipo] ?? humanizarFallback(tipo);
}

export function etiquetaClaseMovimiento(clase: string): string {
  return ETIQUETA_CLASE_MOVIMIENTO[clase] ?? humanizarFallback(clase);
}

export function etiquetaModulo(modulo: string): string {
  return ETIQUETA_MODULO[modulo] ?? humanizarFallback(modulo);
}

export function etiquetaAccion(accion: string): string {
  return ETIQUETA_ACCION[accion] ?? humanizarFallback(accion);
}

export function etiquetaEntidad(entidad: string): string {
  return ETIQUETA_ENTIDAD[entidad] ?? humanizarFallback(entidad);
}

// Estados de usuario (activo / inactivo / suspendido). Reutiliza el humanizado por defecto;
// se expone como helper propio para que la pantalla no dependa de humanizarFallback directo.
export function etiquetaEstado(estado: string): string {
  return humanizarFallback(estado);
}
