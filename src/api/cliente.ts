import { createClient } from '@supabase/supabase-js';

// Cliente unico de acceso a la base de datos. Se inicializa con la direccion del
// proyecto y la clave publica anonima, ambas tomadas de las variables de entorno.
// La clave publica es visible en el navegador por diseno; la clave privilegiada del
// servicio nunca se usa aqui. Toda la seguridad real vive en las politicas y
// funciones de la base de datos, no en este cliente.

const url = import.meta.env.VITE_URL_BASE_DATOS;
const clavePublica = import.meta.env.VITE_CLAVE_PUBLICA;

export const configuracionPresente = Boolean(url && clavePublica);

if (!configuracionPresente) {
  console.warn(
    'Faltan VITE_URL_BASE_DATOS o VITE_CLAVE_PUBLICA. Copie .env.ejemplo como .env y ' +
      'complete los valores de su proyecto de base de datos.',
  );
}

export const cliente = createClient(url ?? '', clavePublica ?? '');
