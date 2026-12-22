/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { generarArchivoEncabezados } from './src/publicacion/encabezadosSeguridad';

// NOTA DE IMPLEMENTACION. 2026-11-27. Orden 18A. Escribe dist/_headers con los encabezados de
// seguridad de Cloudflare Pages, tomando la direccion de la base de la misma variable que usa el
// cliente (VITE_URL_BASE_DATOS). config.env ya trae las variables VITE_ leidas del entorno de
// construccion -en Cloudflare, las del panel- o del archivo .env local. Solo actua al construir
// (apply: 'build'), de modo que ni el servidor de desarrollo ni Vitest exigen la variable. Si falta
// o no es valida, generarArchivoEncabezados lanza y la construccion se detiene nombrandola.
function encabezadosDeSeguridad(): Plugin {
  let urlBaseDatos: string | undefined;
  return {
    name: 'medirix-encabezados-seguridad',
    apply: 'build',
    configResolved(config) {
      urlBaseDatos = config.env.VITE_URL_BASE_DATOS as string | undefined;
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: generarArchivoEncabezados(urlBaseDatos),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), encabezadosDeSeguridad()],
  server: {
    port: 5173,
  },
  build: {
    outDir: 'dist',
    // Ningun recurso se incrusta como data: URL. Asi las fuentes salen siempre como archivos del
    // propio sitio (font-src 'self' en la politica de seguridad de contenido) y la politica no
    // depende del tamano de cada archivo.
    assetsInlineLimit: 0,
  },
  test: {
    // Nombre del banco, para que su salida no se confunda con el banco de pruebas de la base de
    // datos (scripts/bd-probar-sql.mjs): ambos pueden reportar la misma cantidad de pruebas.
    name: 'pruebas de interfaz',
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
