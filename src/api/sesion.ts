import { cliente, configuracionPresente } from './cliente';

// Autenticacion contra Supabase Auth. El sistema no almacena contrasenas ni implementa
// ningun mecanismo propio de credenciales: el identificador de acceso es el correo
// institucional y la verificacion la hace por completo el servicio de autenticacion.

function exigirConfiguracion(): void {
  if (!configuracionPresente) {
    throw new Error(
      'Sin configuracion de base de datos. Defina VITE_URL_BASE_DATOS y VITE_CLAVE_PUBLICA.',
    );
  }
}

// Inicia sesion con correo y contrasena. Devuelve el identificador del usuario
// autenticado. Traduce el error tecnico del servicio a un mensaje accionable.
export async function iniciarSesion(correo: string, contrasena: string): Promise<string> {
  exigirConfiguracion();
  const { data, error } = await cliente.auth.signInWithPassword({
    email: correo.trim(),
    password: contrasena,
  });
  if (error) {
    throw new Error('Correo o contrasena incorrectos, o el usuario no tiene acceso.');
  }
  if (!data.user) {
    throw new Error('No se pudo establecer la sesion. Intente de nuevo.');
  }
  return data.user.id;
}

// Cierra la sesion actual en el navegador.
export async function cerrarSesion(): Promise<void> {
  exigirConfiguracion();
  const { error } = await cliente.auth.signOut();
  if (error) {
    throw new Error(error.message);
  }
}

// Devuelve el identificador del usuario de la sesion vigente, o null si no hay sesion.
export async function usuarioDeSesion(): Promise<string | null> {
  if (!configuracionPresente) {
    return null;
  }
  const { data } = await cliente.auth.getSession();
  return data.session?.user.id ?? null;
}
