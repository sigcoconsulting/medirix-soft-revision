// Encabezados de seguridad del sitio publicado en Cloudflare Pages (orden 18A).
//
// NOTA DE IMPLEMENTACION. 2026-11-27. Orden 18A. Este modulo NO entra al empaquetado del navegador:
// lo importa unicamente vite.config.ts, que lo invoca al construir para escribir dist/_headers. Vive
// en src/ solo para que Vitest lo pruebe (el banco de interfaz incluye src/**/*.test.ts).
//
// POR QUE SE GENERA Y NO SE ESCRIBE A MANO. La politica de seguridad de contenido tiene que nombrar
// la direccion de la base de datos a la que el navegador puede conectarse, y esa direccion es
// distinta en cada despliegue (CLAUDE.md, numeral 3: una base por institucion, un solo repositorio).
// Escribirla a mano en un archivo versionado obligaria a mantener una copia del repositorio por
// institucion, o -peor- a que un despliegue se publique con la direccion de otro. Por eso se toma
// de la MISMA variable de entorno que usa el cliente (VITE_URL_BASE_DATOS, src/api/cliente.ts): la
// direccion que el codigo usa y la que la politica autoriza no pueden divergir.
//
// SI LA VARIABLE FALTA O NO ES VALIDA, LA CONSTRUCCION SE DETIENE. Un sitio publicado sin direccion
// de base no funciona, y uno publicado con una politica que no la autoriza tampoco: en los dos casos
// el operario ve una pantalla que no carga y nadie sabe por que. Es mejor que el despliegue falle en
// Cloudflare, con un mensaje que nombra la variable, que publicar un sitio roto.

// Directivas de la politica de seguridad de contenido. Cada una con su razon:
//   default-src 'self'      todo lo que no se nombre abajo, solo del propio sitio.
//   script-src 'self'       ningun script en linea ni de terceros (CLAUDE.md, numeral 8: nada de CDN).
//   style-src 'self' 'unsafe-inline'
//                           'unsafe-inline' NO es descuido y es la unica concesion de la politica.
//                           La necesitan dos piezas que crean un elemento <style> en tiempo de
//                           ejecucion, cuyo contenido es dinamico y por tanto no admite huella:
//                           src/documentos/NumeracionPagina.tsx, que escribe la regla @page con la
//                           numeracion de los cuatro documentos impresos (sin ella saldrian sin
//                           numerar), y el bloqueo de desplazamiento de las ventanas modales
//                           (react-remove-scroll, dependencia de @radix-ui/react-dialog). En un sitio
//                           estatico no hay servidor que firme cada respuesta con un nonce. El riesgo
//                           residual es inyeccion de CSS, no de codigo: los scripts siguen cerrados.
//   img-src 'self' data:    data: hace falta para el logotipo institucional, que vive en la base y se
//                           pinta como data URL (migracion 0015). blob: no se autoriza: ninguna
//                           imagen se crea asi (los blob de las exportaciones son descargas).
//   font-src 'self'         las caras tipograficas van empaquetadas con el sitio.
//   connect-src             el propio sitio y la base, por https (consultas y autenticacion) y wss
//                           (canal en tiempo real del cliente de la base).
//   object-src 'none'       ningun complemento embebido.
//   base-uri 'self'         impide que un <base> inyectado redirija las rutas relativas.
//   form-action 'self'      ningun formulario envia a otro sitio.
//   frame-ancestors 'none'  nadie puede incrustar la aplicacion en un marco (secuestro de clics).

export interface OrigenBaseDatos {
  // Origen https de la base, sin ruta: https://<proyecto>.supabase.co
  https: string;
  // Mismo host por el protocolo del canal en tiempo real: wss://<proyecto>.supabase.co
  wss: string;
}

const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '[::1]']);

// Valida la direccion de la base y devuelve sus dos origenes. Lanza un error que nombra la variable
// cuando falta o no es una direccion admisible, para que la construccion se detenga.
export function origenDeBaseDatos(url: string | undefined | null): OrigenBaseDatos {
  const texto = (url ?? '').trim();
  if (texto === '') {
    throw new Error(
      'Falta la variable de entorno VITE_URL_BASE_DATOS. Declarela en Cloudflare Pages ' +
        '(Configuracion > Variables y secretos) con la direccion del proyecto de base de datos; ' +
        'sin ella no se pueden generar los encabezados de seguridad ni conectar la aplicacion.',
    );
  }
  let direccion: URL;
  try {
    direccion = new URL(texto);
  } catch {
    throw new Error(
      `VITE_URL_BASE_DATOS no es una direccion valida: debe tener la forma https://<proyecto>.supabase.co.`,
    );
  }
  const local = HOSTS_LOCALES.has(direccion.hostname);
  if (direccion.protocol !== 'https:' && !(local && direccion.protocol === 'http:')) {
    throw new Error(
      'VITE_URL_BASE_DATOS debe usar https. Solo una base local de desarrollo puede usar http.',
    );
  }
  if (direccion.username !== '' || direccion.password !== '') {
    throw new Error(
      'VITE_URL_BASE_DATOS no puede llevar usuario ni contrasena dentro de la direccion.',
    );
  }
  if (
    (direccion.pathname !== '/' && direccion.pathname !== '') ||
    direccion.search !== '' ||
    direccion.hash !== ''
  ) {
    throw new Error(
      'VITE_URL_BASE_DATOS debe ser solo el origen del proyecto, sin ruta ni parametros: ' +
        'https://<proyecto>.supabase.co.',
    );
  }
  const seguro = direccion.protocol === 'https:';
  return {
    https: `${direccion.protocol}//${direccion.host}`,
    wss: `${seguro ? 'wss' : 'ws'}://${direccion.host}`,
  };
}

export function politicaSeguridadContenido(origen: OrigenBaseDatos): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src 'self' ${origen.https} ${origen.wss}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

// Permisos del navegador que la aplicacion no usa. Se niegan todos de forma explicita. Si un modulo
// diferido los necesita (la lectura de codigo de barras pediria la camara), se habilita aqui con
// (self) y no antes.
const PERMISOS_DENEGADOS = [
  'accelerometer',
  'autoplay',
  'camera',
  'display-capture',
  'geolocation',
  'gyroscope',
  'hid',
  'magnetometer',
  'microphone',
  'midi',
  'payment',
  'serial',
  'usb',
];

export function encabezadosDeSeguridad(origen: OrigenBaseDatos): Array<[string, string]> {
  return [
    // Un ano de HTTPS obligatorio. Sin preload: esa lista es una decision por dominio que no se
    // toma desde el repositorio.
    ['Strict-Transport-Security', 'max-age=31536000; includeSubDomains'],
    ['Content-Security-Policy', politicaSeguridadContenido(origen)],
    ['X-Content-Type-Options', 'nosniff'],
    // La aplicacion no necesita contarle a nadie desde que pagina se llego.
    ['Referrer-Policy', 'no-referrer'],
    ['Permissions-Policy', PERMISOS_DENEGADOS.map((p) => `${p}=()`).join(', ')],
    // Complemento de frame-ancestors para navegadores antiguos.
    ['X-Frame-Options', 'DENY'],
    ['Cross-Origin-Opener-Policy', 'same-origin'],
  ];
}

// Contenido del archivo _headers de Cloudflare Pages. La regla /* cubre tambien las rutas internas
// de la aplicacion de una sola pagina, que Pages resuelve sirviendo index.html.
export function generarArchivoEncabezados(
  urlBaseDatos: string | undefined | null,
): string {
  const origen = origenDeBaseDatos(urlBaseDatos);
  const lineas = encabezadosDeSeguridad(origen).map(
    ([nombre, valor]) => `  ${nombre}: ${valor}`,
  );
  return [
    '# Generado por vite.config.ts al construir, a partir de VITE_URL_BASE_DATOS.',
    '# No se edita a mano: ver src/publicacion/encabezadosSeguridad.ts.',
    '/*',
    ...lineas,
    '',
  ].join('\n');
}
