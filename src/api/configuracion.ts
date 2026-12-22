import { cliente } from './cliente';

// Lecturas y escrituras de la pantalla de configuracion institucional (Paso 7, M02). Todo pasa
// por las politicas de la base: la lectura la puede hacer cualquier usuario activo -la interfaz
// necesita la razon social, la sigla y los umbrales para funcionar-, pero la escritura la reservan
// las politicas de configuracion_institucion, logotipo_version y parametro al superadministrador.
// La capa no decide quien escribe: si otro rol llamara a estas funciones, la base rechazaria la
// operacion. Los botones que se muestran al superadministrador son comodidad, no la barrera.

export interface ConfiguracionInstitucion {
  id: number;
  razon_social: string;
  tipo_identificacion: string;
  numero_identificacion: string;
  direccion: string | null;
  ciudad: string | null;
  telefono: string | null;
  correo: string | null;
  sigla_institucional: string;
  logotipo_version_id: number | null;
  // Designacion de quien firma el acta de recepcion como responsable tecnico y como lider
  // biomedico (Paso 16, migracion 0043). Nulo mientras no se designe. ESTAS DOS COLUMNAS NO SIRVEN
  // PARA IMPRIMIR EL NOMBRE: son identificadores, y la fila del usuario al que apuntan es
  // invisible para quien no sea ese usuario o el superadministrador. El nombre y el cargo los
  // resuelve la base con firmantes_acta_recepcion (ver src/api/recepcion.ts). Aqui estan para que
  // la pantalla de configuracion sepa a quien tiene designado y para que el disparador de
  // impresion pueda advertir que falta una designacion antes de imprimir.
  firmante_responsable_tecnico_id: string | null;
  firmante_lider_biomedico_id: string | null;
}

// Un usuario que puede ser designado como firmante del acta. Solo el superadministrador lee la
// tabla usuario, de modo que esta lista solo devuelve filas para el: la pantalla de configuracion
// es suya. No es un listado de usuarios de proposito general; existe para poblar los dos
// selectores de designacion.
export interface CandidatoFirmante {
  id: string;
  nombre_completo: string;
  cargo: string | null;
  rol: string;
}

// Designacion de los dos firmantes. Un nulo retira la designacion, que es una operacion legitima:
// la institucion puede quedarse sin responsable tecnico designado mientras nombra a otro, y el
// acta se imprime igual con la linea en blanco.
export interface DesignacionFirmantes {
  firmante_responsable_tecnico_id: string | null;
  firmante_lider_biomedico_id: string | null;
}

// Datos que captura la pestana de identidad institucional. La sigla NO se incluye aqui: se edita
// en la pestana de parametros de operacion (guardarSigla) porque su fuente de verdad para la
// numeracion es el parametro sigla_institucional, protegido por un trigger. La tabla
// configuracion_institucion conserva una columna sigla_institucional heredada de la migracion 0004
// que se mantiene en espejo de ese parametro; no es la que usa el consecutivo. Esta duplicacion se
// deja anotada para el propietario (docs/13).
export interface DatosIdentidad {
  razon_social: string;
  tipo_identificacion: string;
  numero_identificacion: string;
  direccion: string | null;
  ciudad: string | null;
  telefono: string | null;
  correo: string | null;
}

// Metadatos de una version del logotipo. El contenido en base64 se pide aparte (puede ser grande)
// solo cuando hace falta mostrar la imagen.
export interface VersionLogotipo {
  id: number;
  tipo_mime: string;
  bytes: number | null;
  ancho: number | null;
  alto: number | null;
  nombre_archivo: string | null;
  cargado_en: string;
}

export interface ContenidoLogotipo {
  id: number;
  tipo_mime: string;
  contenido: string;
}

export interface NuevaVersionLogotipo {
  contenido: string; // base64 sin el prefijo data:
  tipo_mime: string;
  bytes: number | null;
  ancho: number | null;
  alto: number | null;
  nombre_archivo: string | null;
}

export interface FilaConsecutivo {
  tipo: string;
  anio: number;
  ultimo_numero: number | null;
  proximo: string;
  formato: string;
}

export interface ParametroEditable {
  clave: string;
  valor: string;
  tipo: string;
  descripcion: string | null;
}

// Fila unica de configuracion. Devuelve null si aun no se ha guardado ninguna: la tabla nace
// vacia (ninguna semilla la carga) y la primera grabacion la crea con id = 1.
export async function obtenerConfiguracion(): Promise<ConfiguracionInstitucion | null> {
  const { data, error } = await cliente
    .from('configuracion_institucion')
    .select(
      'id, razon_social, tipo_identificacion, numero_identificacion, direccion, ciudad, telefono, correo, sigla_institucional, logotipo_version_id, firmante_responsable_tecnico_id, firmante_lider_biomedico_id',
    )
    .eq('id', 1)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return (data as ConfiguracionInstitucion | null) ?? null;
}

// Usuarios que pueden designarse como firmantes del acta. Se ofrecen los que tienen el rol que
// corresponde y estan activos: designar a alguien sin la facultad dejaria un acta firmada por quien
// no puede dar el concepto. La lista es comodidad de la pantalla; la barrera de quien puede
// ESCRIBIR la designacion es la politica de configuracion_institucion, que la reserva al
// superadministrador, y la de la tabla usuario, que a cualquier otro rol le devolveria cero filas.
export async function listarCandidatosFirmantes(): Promise<CandidatoFirmante[]> {
  const { data, error } = await cliente
    .from('usuario')
    .select('id, nombre_completo, cargo, rol')
    .in('rol', ['responsable_tecnico', 'lider_biomedico', 'superadministrador'])
    .eq('estado', 'activo')
    .order('nombre_completo');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as CandidatoFirmante[];
}

// Guarda la designacion de firmantes. No es un upsert: la fila de configuracion ya existe cuando se
// llega a esta pestana -no se puede designar firmantes de una institucion sin identidad- y un upsert
// con solo estas dos columnas violaria las columnas NOT NULL de identidad.
export async function guardarDesignacionFirmantes(
  designacion: DesignacionFirmantes,
): Promise<void> {
  const { error } = await cliente
    .from('configuracion_institucion')
    .update(designacion)
    .eq('id', 1);
  if (error) {
    throw new Error(error.message);
  }
}

// Guarda los datos de identidad en la fila unica de configuracion (upsert con id = 1: la primera
// vez la crea). La columna sigla_institucional de esta tabla es NOT NULL pero no se edita aqui: se
// rellena con el valor actual del parametro sigla_institucional, que es la fuente de verdad de la
// numeracion, para mantener ambas en espejo sin pedirsela al operario en esta pantalla.
export async function guardarIdentidad(datos: DatosIdentidad): Promise<void> {
  const { data: filaSigla, error: errorLeerSigla } = await cliente
    .from('parametro')
    .select('valor')
    .eq('clave', 'sigla_institucional')
    .maybeSingle();
  if (errorLeerSigla) {
    throw new Error(errorLeerSigla.message);
  }
  const sigla = (filaSigla as { valor: string } | null)?.valor ?? 'LV';

  const { error } = await cliente
    .from('configuracion_institucion')
    .upsert({ id: 1, ...datos, sigla_institucional: sigla }, { onConflict: 'id' });
  if (error) {
    throw new Error(error.message);
  }
}

// Fija la sigla institucional. Escribe primero el parametro, que es la fuente de verdad del
// consecutivo de recepcion; si la institucion ya emitio actas, el trigger proteger_sigla_institucional
// rechaza el cambio con el codigo MDSIG y esta funcion lanza el error sin tocar la configuracion.
// Si pasa, refleja el mismo valor en la columna heredada de configuracion_institucion para que
// ambas no queden en desacuerdo (si la fila de configuracion aun no existe, el espejo no afecta
// ninguna fila y se sincroniza cuando se guarde la identidad).
export async function guardarSigla(valor: string): Promise<void> {
  const { error: errorParametro } = await cliente
    .from('parametro')
    .update({ valor })
    .eq('clave', 'sigla_institucional');
  if (errorParametro) {
    throw new Error(errorParametro.message);
  }
  const { error: errorEspejo } = await cliente
    .from('configuracion_institucion')
    .update({ sigla_institucional: valor })
    .eq('id', 1);
  if (errorEspejo) {
    throw new Error(errorEspejo.message);
  }
}

// Registra una nueva version del logotipo y la deja como vigente. Inserta la version (la base
// verifica formato, tamano y firma) y luego apunta la configuracion a ella. El historial de
// versiones se conserva: nada se borra (regla R5). Si todavia no existe la fila de configuracion,
// el puntero no se actualiza y la version queda registrada a la espera de que se guarde la
// identidad; la interfaz exige guardar la identidad antes de habilitar la carga del logotipo.
export async function subirLogotipo(version: NuevaVersionLogotipo): Promise<number> {
  const { data, error } = await cliente
    .from('logotipo_version')
    .insert({
      contenido: version.contenido,
      tipo_mime: version.tipo_mime,
      bytes: version.bytes,
      ancho: version.ancho,
      alto: version.alto,
      nombre_archivo: version.nombre_archivo,
    })
    .select('id')
    .single();
  if (error) {
    throw new Error(error.message);
  }
  const nuevoId = (data as { id: number }).id;

  const { error: errorPuntero } = await cliente
    .from('configuracion_institucion')
    .update({ logotipo_version_id: nuevoId })
    .eq('id', 1);
  if (errorPuntero) {
    throw new Error(errorPuntero.message);
  }
  return nuevoId;
}

// Historial de versiones del logotipo, de la mas reciente a la mas antigua. No trae el contenido,
// solo los metadatos, para no transportar las imagenes completas en la lista.
export async function listarVersionesLogotipo(): Promise<VersionLogotipo[]> {
  const { data, error } = await cliente
    .from('logotipo_version')
    .select('id, tipo_mime, bytes, ancho, alto, nombre_archivo, cargado_en')
    .order('id', { ascending: false });
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as VersionLogotipo[];
}

// Contenido en base64 de una version, para mostrarla. La interfaz arma el data URL como
// `data:${tipo_mime};base64,${contenido}`.
export async function obtenerContenidoLogotipo(
  id: number,
): Promise<ContenidoLogotipo | null> {
  const { data, error } = await cliente
    .from('logotipo_version')
    .select('id, tipo_mime, contenido')
    .eq('id', id)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return (data as ContenidoLogotipo | null) ?? null;
}

// Todos los parametros del sistema, para las pestanas de semaforizacion y de operacion. Se
// ordenan por clave para una presentacion estable.
export async function listarParametros(): Promise<ParametroEditable[]> {
  const { data, error } = await cliente
    .from('parametro')
    .select('clave, valor, tipo, descripcion')
    .order('clave');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as ParametroEditable[];
}

// Fija el valor de un parametro. La fila existe desde la semilla; esto actualiza su valor. La
// barrera real es la politica parametro_actualizacion: solo el superadministrador escribe. El
// disparador de auditoria (migracion 0014) deja el asiento en la bitacora con el autor de la
// sesion. Para la sigla, el trigger de proteccion puede rechazar el cambio (codigo MDSIG).
export async function fijarParametro(clave: string, valor: string): Promise<void> {
  const { error } = await cliente.from('parametro').update({ valor }).eq('clave', clave);
  if (error) {
    throw new Error(error.message);
  }
}

// Estado de la numeracion por tipo de documento: ultimo consecutivo emitido y proximo que se
// formaria, leyendo el contador de la fila de control sin avanzarlo. Lo entrega la funcion de
// solo lectura consecutivos_estado (supabase/funciones/0016), abierta a authenticated en 9999.
export async function obtenerConsecutivos(): Promise<FilaConsecutivo[]> {
  const { data, error } = await cliente.rpc('consecutivos_estado');
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as FilaConsecutivo[];
}
