import { cliente } from './cliente';

// Cambio obligatorio de contrasena en el primer ingreso (orden 18B). La marca que lo exige vive
// en la base (usuario.debe_cambiar_contrasena, migracion 0048) y solo la escriben funciones
// (supabase/funciones/0025). La contrasena la cambia el servicio de autenticacion; la base solo
// comprueba, comparando huellas, que de verdad cambio antes de borrar la marca.

// Consulta si el usuario de la sesion debe cambiar su contrasena. La funcion de la base toma en
// ese momento la huella de la contrasena con la que entro, para poder comprobar despues el cambio.
export async function cambioContrasenaPendiente(): Promise<boolean> {
  const { data, error } = await cliente.rpc('cambio_contrasena_pendiente');
  if (error) {
    throw new Error(error.message);
  }
  return data === true;
}

// Traduce los rechazos del servicio de autenticacion a un mensaje accionable. Se lee el codigo
// estable del error y no su redaccion, que el servicio puede cambiar.
function mensajeDeAutenticacion(codigo: string | undefined, mensaje: string): string {
  switch (codigo) {
    case 'same_password':
      return 'La contraseña nueva debe ser distinta de la inicial.';
    case 'weak_password':
      return 'La contraseña es demasiado débil. Use una más larga, que combine letras, números y símbolos.';
    case 'reauthentication_needed':
      return 'Por seguridad debe ingresar de nuevo antes de cambiar la contraseña.';
    default:
      return `No se pudo cambiar la contraseña: ${mensaje}`;
  }
}

// Cambia la contrasena con el servicio de autenticacion y despues pide a la base que borre la
// marca. Si el segundo paso fallara, la marca sigue puesta y la pantalla lo vuelve a pedir: la
// contrasena ya cambio, de modo que el reintento con otra contrasena nueva la deja coherente.
export async function cambiarContrasena(nueva: string): Promise<void> {
  const { error: errorAuth } = await cliente.auth.updateUser({ password: nueva });
  if (errorAuth) {
    throw new Error(
      mensajeDeAutenticacion((errorAuth as { code?: string }).code, errorAuth.message),
    );
  }
  const { error } = await cliente.rpc('confirmar_cambio_contrasena');
  if (error) {
    throw new Error(error.message);
  }
}
