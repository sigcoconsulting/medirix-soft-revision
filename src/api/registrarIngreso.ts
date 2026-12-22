import { cliente } from './cliente';

// Sella la hora de ingreso del propio usuario invocando la funcion registrar_ingreso de la
// base. La funcion no recibe parametros: sella siempre la fila del usuario de la sesion,
// con el reloj del servidor. Es el unico camino por el que un usuario corriente actualiza
// su propia marca de ultimo ingreso, ya que la politica de usuario reserva la escritura al
// superadministrador. Un fallo aqui no debe impedir el ingreso: se registra y se continua.
export async function registrarIngreso(): Promise<void> {
  const { error } = await cliente.rpc('registrar_ingreso');
  if (error) {
    console.warn('No se pudo sellar la hora de ingreso:', error.message);
  }
}
