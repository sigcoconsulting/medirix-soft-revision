import { cliente, configuracionPresente } from './cliente';

// Obtiene la fecha y hora del reloj de la base de datos invocando la funcion
// hora_servidor. Nunca usa el reloj del navegador: toda marca temporal del sistema
// proviene del servidor. Si la configuracion falta o la llamada falla, lanza un
// error para que la interfaz muestre el estado de conexion fallida.
export async function obtenerHoraServidor(): Promise<string> {
  if (!configuracionPresente) {
    throw new Error(
      'Sin configuracion de base de datos. Defina VITE_URL_BASE_DATOS y VITE_CLAVE_PUBLICA.',
    );
  }

  const { data, error } = await cliente.rpc('hora_servidor');

  if (error) {
    throw new Error(error.message);
  }
  if (typeof data !== 'string') {
    throw new Error('La funcion hora_servidor no devolvio una marca temporal valida.');
  }
  return data;
}
