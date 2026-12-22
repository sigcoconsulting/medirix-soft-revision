/** @type {import('tailwindcss').Config} */
// Toda la escala de color, tipografia, espaciado y geometria proviene de
// src/estilos/tokens.css. No se usa la paleta por defecto de Tailwind: el objeto
// theme reemplaza (no extiende) colors, fontSize, spacing y borderRadius.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      inherit: 'inherit',

      'azul-ejecutivo': 'var(--azul-ejecutivo)',
      'azul-institucional': 'var(--azul-institucional)',
      'verde-azulado': 'var(--verde-azulado)',
      'gris-grafito': 'var(--gris-grafito)',
      'gris-claro': 'var(--gris-claro)',
      'verde-suave': 'var(--verde-suave)',
      blanco: 'var(--blanco)',
      'naranja-acento': 'var(--naranja-acento)',

      exito: 'var(--exito)',
      advertencia: 'var(--advertencia)',
      error: 'var(--error)',
      informacion: 'var(--informacion)',

      'semaforo-verde': 'var(--semaforo-verde)',
      'semaforo-amarillo': 'var(--semaforo-amarillo)',
      'semaforo-rojo': 'var(--semaforo-rojo)',
      'semaforo-negro': 'var(--semaforo-negro)',

      superficie: 'var(--superficie)',
      'superficie-apoyo': 'var(--superficie-apoyo)',
      fondo: 'var(--fondo)',
      borde: 'var(--borde)',
      'borde-fuerte': 'var(--borde-fuerte)',

      texto: 'var(--texto)',
      'texto-secundario': 'var(--texto-secundario)',
      'texto-deshabilitado': 'var(--texto-deshabilitado)',
    },
    fontSize: {
      micro: 'var(--tam-micro)',
      etiqueta: 'var(--tam-etiqueta)',
      'cuerpo-denso': 'var(--tam-cuerpo-denso)',
      cuerpo: 'var(--tam-cuerpo)',
      'titulo-3': 'var(--tam-titulo-3)',
      'titulo-2': 'var(--tam-titulo-2)',
      'titulo-1': 'var(--tam-titulo-1)',
    },
    spacing: {
      0: '0px',
      px: '1px',
      1: 'var(--espacio-1)',
      2: 'var(--espacio-2)',
      3: 'var(--espacio-3)',
      4: 'var(--espacio-4)',
      5: 'var(--espacio-5)',
    },
    borderRadius: {
      none: '0px',
      full: '9999px',
      DEFAULT: 'var(--radio)',
      control: 'var(--radio-control)',
    },
    fontWeight: {
      regular: 'var(--peso-regular)',
      medio: 'var(--peso-medio)',
      semi: 'var(--peso-semi)',
      negrita: 'var(--peso-negrita)',
    },
    extend: {
      fontFamily: {
        sans: [
          'Inter',
          'IBM Plex Sans',
          'Segoe UI',
          'Roboto',
          'Helvetica',
          'Arial',
          'sans-serif',
        ],
      },
      lineHeight: {
        base: 'var(--interlineado)',
      },
      height: {
        control: 'var(--alto-control)',
        'barra-superior': 'var(--alto-barra-superior)',
      },
      width: {
        'barra-lateral': 'var(--ancho-barra-lateral)',
      },
    },
  },
  plugins: [],
};
