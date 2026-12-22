import type { QueryClient } from '@tanstack/react-query';
import { cliente } from './cliente';

// =================================================================================================
// EXPORTACION TOTAL DE LOS DATOS (M11, Paso 17B)
// =================================================================================================
// La copia institucional la arma la BASE, no el navegador: public.exportar_datos lee la totalidad de
// las tablas como propietaria, registra la exportacion en el historial con la hora del servidor y el
// usuario, deja su asiento en la bitacora y devuelve un unico documento JSON, todo en la misma
// transaccion. Esta capa solo lo invoca, lo serializa y lo ofrece como descarga.
//
// El permiso `exportacion/ejecutar` lo exige la funcion en su primera linea (MDPER). Ocultar el boton
// a quien no lo tiene es comodidad; la barrera es la base.
//
// NOTA DE IMPLEMENTACION. 2026-11-26. Paso 17B. Se retiro `ultimaExportacion`, que leia la tabla
// `exportacion` directamente. Esa lectura pasa por la politica de fila, que a un lider de almacen le
// deja ver solo sus propias exportaciones, de modo que la fecha que devolvia no era la institucional
// (numeral critico 7). La fecha del encabezado del tablero viene de public.tablero_encabezado y el
// historial de public.historial_exportaciones, que la base calcula viendo todas.

export interface ManifiestoExportacion {
  formato: string;
  version_formato: number;
  exportacion_id: number;
  fecha_hora: string;
  zona_horaria: string;
  fecha_hora_institucional: string;
  // Fecha y hora de la institucion en formato AAAAMMDD-HHMM, calculada por la base. Con ella se arma
  // el nombre del archivo: el reloj del equipo no lo decide (regla innegociable 4).
  marca_archivo: string;
  usuario: { id: string; nombre_completo: string; correo: string; rol: string };
  institucion: { sigla: string | null; razon_social: string | null };
  version_esquema: string;
  conteo_por_tabla: Record<string, number>;
  total_registros: number;
}

export interface ArchivoExportacion {
  manifiesto: ManifiestoExportacion;
  datos: Record<string, unknown[]>;
}

export interface FilaHistorialExportacion {
  id: number;
  fecha_hora: string;
  usuario_id: string | null;
  usuario_nombre: string | null;
  total_registros: number;
  conteo_por_tabla: Record<string, number> | null;
}

// Error con el codigo estable de la base, para que la pantalla distinga MDPER de un fallo de red.
export class ErrorExportacion extends Error {
  codigo: string | null;
  constructor(mensaje: string, codigo: string | null) {
    super(mensaje);
    this.codigo = codigo;
  }
}

export async function exportarDatos(): Promise<ArchivoExportacion> {
  const { data, error } = await cliente.rpc('exportar_datos');
  if (error) {
    throw new ErrorExportacion(error.message, error.code ?? null);
  }
  const archivo = data as ArchivoExportacion | null;
  if (!archivo || !archivo.manifiesto || !archivo.datos) {
    throw new ErrorExportacion(
      'La base no devolvió el archivo de exportación. Intente de nuevo.',
      null,
    );
  }
  return archivo;
}

export async function listarHistorialExportaciones(): Promise<
  FilaHistorialExportacion[]
> {
  const { data, error } = await cliente.rpc('historial_exportaciones');
  if (error) {
    throw new ErrorExportacion(error.message, error.code ?? null);
  }
  return ((data ?? []) as Record<string, unknown>[]).map((f) => ({
    id: Number(f.id),
    fecha_hora: String(f.fecha_hora),
    usuario_id: f.usuario_id == null ? null : String(f.usuario_id),
    usuario_nombre: f.usuario_nombre == null ? null : String(f.usuario_nombre),
    total_registros: Number(f.total_registros ?? 0),
    conteo_por_tabla: (f.conteo_por_tabla as Record<string, number> | null) ?? null,
  }));
}

// Nombre del archivo: medirix-exportacion-SIGLA-AAAAMMDD-HHMM.json (decision E3). La sigla se
// normaliza a letras y digitos ASCII en mayuscula para que el nombre sea valido en cualquier sistema
// de archivos; si la institucion no tiene sigla declarada se escribe SINSIGLA en lugar de omitirla.
export function nombreArchivoExportacion(manifiesto: ManifiestoExportacion): string {
  const sigla =
    (manifiesto.institucion?.sigla ?? '')
      .normalize('NFD')
      .replace(/[^A-Za-z0-9]/g, '')
      .toUpperCase() || 'SINSIGLA';
  const marca = /^\d{8}-\d{4}$/.test(manifiesto.marca_archivo ?? '')
    ? manifiesto.marca_archivo
    : '00000000-0000';
  return `medirix-exportacion-${sigla}-${marca}.json`;
}

// Serializa el archivo con el manifiesto AL INICIO y sangria legible (decision E3). La base devuelve
// jsonb, que ordena las claves a su manera; aqui se reconstruye el objeto en el orden del contrato.
export function serializarExportacion(archivo: ArchivoExportacion): string {
  return JSON.stringify(
    { manifiesto: archivo.manifiesto, datos: archivo.datos },
    null,
    2,
  );
}

export function descargarExportacion(archivo: ArchivoExportacion): string {
  const nombre = nombreArchivoExportacion(archivo.manifiesto);
  const blob = new Blob([serializarExportacion(archivo)], {
    type: 'application/json;charset=utf-8',
  });
  const direccion = URL.createObjectURL(blob);
  try {
    const enlace = document.createElement('a');
    enlace.href = direccion;
    enlace.download = nombre;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
  } finally {
    URL.revokeObjectURL(direccion);
  }
  return nombre;
}

// Tras exportar, el historial y el encabezado del tablero se vuelven a pedir a la base: asi la nueva
// fecha aparece y la alerta de respaldo desaparece sin que la pantalla la deduzca por su cuenta.
export async function refrescarTrasExportar(consultas: QueryClient): Promise<void> {
  await Promise.all([
    consultas.invalidateQueries({ queryKey: ['historial-exportaciones'] }),
    consultas.invalidateQueries({ queryKey: ['tablero-encabezado'] }),
  ]);
}
