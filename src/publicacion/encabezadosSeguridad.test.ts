import { describe, expect, it } from 'vitest';
import { generarArchivoEncabezados } from './encabezadosSeguridad';

// Pruebas del archivo _headers que se genera al construir (orden 18A). Lo que se vigila es lo que el
// archivo CONTIENE de verdad: que la politica nombre la base de ESTE despliegue y no la de otro, y que
// una direccion invalida detenga la construccion en lugar de publicar un sitio roto o desprotegido.
// Que Cloudflare Pages aplique los encabezados al servir no se puede probar aqui: se comprueba con
// una peticion al sitio publicado.

const URL_A = 'https://abcdefgh.supabase.co';
const URL_B = 'https://zyxwvuts.supabase.co';

describe('generarArchivoEncabezados', () => {
  it('produce la regla /* con los siete encabezados de seguridad', () => {
    const archivo = generarArchivoEncabezados(URL_A);
    const lineas = archivo.split('\n');
    expect(lineas).toContain('/*');
    expect(archivo).toContain(
      '  Strict-Transport-Security: max-age=31536000; includeSubDomains',
    );
    expect(archivo).toContain('  X-Content-Type-Options: nosniff');
    expect(archivo).toContain('  Referrer-Policy: no-referrer');
    expect(archivo).toMatch(/^ {2}Permissions-Policy: .*camera=\(\).*microphone=\(\)/m);
    expect(archivo).toContain('  X-Frame-Options: DENY');
    expect(archivo).toContain('  Cross-Origin-Opener-Policy: same-origin');
    // Los encabezados van indentados bajo la regla, no antes de ella.
    expect(lineas.indexOf('/*')).toBeLessThan(
      lineas.findIndex((l) => l.startsWith('  Content-Security-Policy:')),
    );
  });

  it('la politica de contenido autoriza solo al propio sitio y a la base indicada', () => {
    const archivo = generarArchivoEncabezados(URL_A);
    const csp =
      archivo.split('\n').find((l) => l.startsWith('  Content-Security-Policy:')) ?? '';
    expect(csp).toContain(
      "connect-src 'self' https://abcdefgh.supabase.co wss://abcdefgh.supabase.co",
    );
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");
    // Ningun script en linea ni de terceros: script-src no concede 'unsafe-inline' ni comodines.
    const scripts = csp.split('; ').find((d) => d.startsWith('script-src')) ?? '';
    expect(scripts).toBe("script-src 'self'");
  });

  it('cambia con el argumento y no deja restos de otro proyecto', () => {
    const a = generarArchivoEncabezados(URL_A);
    const b = generarArchivoEncabezados(URL_B);
    expect(a).not.toBe(b);
    expect(a).toContain('abcdefgh.supabase.co');
    expect(a).not.toContain('zyxwvuts');
    expect(b).toContain('wss://zyxwvuts.supabase.co');
    expect(b).not.toContain('abcdefgh');
  });

  it.each([
    ['indefinida', undefined],
    ['nula', null],
    ['vacia', ''],
    ['solo espacios', '   '],
  ])(
    'se detiene nombrando VITE_URL_BASE_DATOS cuando la variable esta %s',
    (_n, valor) => {
      expect(() => generarArchivoEncabezados(valor)).toThrow(/VITE_URL_BASE_DATOS/);
    },
  );

  it('rechaza http que no sea local, con mensaje que nombra la variable', () => {
    expect(() => generarArchivoEncabezados('http://abcdefgh.supabase.co')).toThrow(
      /VITE_URL_BASE_DATOS debe usar https/,
    );
  });

  it('rechaza una direccion con ruta, parametros o ancla', () => {
    expect(() =>
      generarArchivoEncabezados('https://abcdefgh.supabase.co/rest/v1'),
    ).toThrow(/VITE_URL_BASE_DATOS/);
    expect(() => generarArchivoEncabezados('https://abcdefgh.supabase.co/?a=1')).toThrow(
      /VITE_URL_BASE_DATOS/,
    );
  });

  it('rechaza una direccion con usuario o contrasena', () => {
    expect(() =>
      generarArchivoEncabezados('https://usuario@abcdefgh.supabase.co'),
    ).toThrow(/usuario ni contrasena/);
    expect(() =>
      generarArchivoEncabezados('https://usuario:secreta@abcdefgh.supabase.co'),
    ).toThrow(/usuario ni contrasena/);
  });

  it('rechaza un texto que no es una direccion', () => {
    expect(() => generarArchivoEncabezados('no es una url')).toThrow(
      /VITE_URL_BASE_DATOS/,
    );
  });

  it('admite http://localhost y usa ws:// para el canal en tiempo real', () => {
    const archivo = generarArchivoEncabezados('http://localhost:54321');
    expect(archivo).toContain(
      "connect-src 'self' http://localhost:54321 ws://localhost:54321",
    );
    expect(archivo).not.toContain('wss://');
  });
});
