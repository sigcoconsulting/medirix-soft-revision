import { describe, it, expect } from 'vitest';
import {
  validarLogotipo,
  ANCHO_MINIMO_LOGOTIPO,
  LONGITUD_BASE64_MAXIMA,
  type MetadatosLogotipo,
} from './logotipo';

// Pruebas del juicio del logotipo institucional (Paso 7, M02). La funcion es pura: recibe
// metadatos ya medidos y devuelve los requisitos incumplidos, cada uno con su gravedad. Las
// pruebas vigilan que la distincion entre barrera (integridad, que la base tambien impone) y
// recomendacion (calidad, solo de la interfaz) quede bien marcada, porque de ella depende que
// el operario entienda si el problema lo rechazaria la base o solo la pantalla.

// Un PNG apto de referencia: formato admitido, tamano dentro del tope, ancho holgado y con
// transparencia. Partimos de el y alteramos un solo atributo en cada prueba.
const PNG_APTO: MetadatosLogotipo = {
  tipoMime: 'image/png',
  longitudBase64: 50000,
  ancho: 800,
  alto: 300,
  transparente: true,
};

describe('validarLogotipo', () => {
  it('no senala ningun problema cuando la imagen es apta', () => {
    expect(validarLogotipo(PNG_APTO)).toEqual([]);
  });

  it('rechaza un SVG como barrera de formato, aunque no traiga medidas (migracion 0047)', () => {
    const svg: MetadatosLogotipo = {
      tipoMime: 'image/svg+xml',
      longitudBase64: 12000,
      ancho: null,
      alto: null,
      transparente: null,
    };
    const problemas = validarLogotipo(svg);
    const formato = problemas.find((p) => p.requisito === 'formato');
    expect(formato).toBeDefined();
    expect(formato?.gravedad).toBe('barrera');
    // Es el unico problema: un SVG sin medidas no produce avisos de ancho, transparencia ni tamano.
    expect(problemas).toHaveLength(1);
  });

  it('marca el formato como barrera cuando no es PNG', () => {
    const jpg = { ...PNG_APTO, tipoMime: 'image/jpeg' };
    const problemas = validarLogotipo(jpg);
    const formato = problemas.find((p) => p.requisito === 'formato');
    expect(formato).toBeDefined();
    expect(formato?.gravedad).toBe('barrera');
  });

  it('marca el tamano como barrera cuando supera el tope de la base', () => {
    const grande = { ...PNG_APTO, longitudBase64: LONGITUD_BASE64_MAXIMA + 1 };
    const problemas = validarLogotipo(grande);
    const tamano = problemas.find((p) => p.requisito === 'tamano');
    expect(tamano).toBeDefined();
    expect(tamano?.gravedad).toBe('barrera');
  });

  it('marca el archivo vacio como barrera de tamano', () => {
    const vacio = { ...PNG_APTO, longitudBase64: 0 };
    const problemas = validarLogotipo(vacio);
    const tamano = problemas.find((p) => p.requisito === 'tamano');
    expect(tamano).toBeDefined();
    expect(tamano?.gravedad).toBe('barrera');
  });

  it('un PNG de 300 px senala el ancho como recomendacion y nombra el minimo de 400 px', () => {
    const angosto = { ...PNG_APTO, ancho: 300 };
    const problemas = validarLogotipo(angosto);
    const ancho = problemas.find((p) => p.requisito === 'ancho');
    expect(ancho).toBeDefined();
    expect(ancho?.gravedad).toBe('recomendacion');
    // El mensaje nombra tanto el ancho medido como el minimo recomendado.
    expect(ancho?.mensaje).toContain('300');
    expect(ancho?.mensaje).toContain(String(ANCHO_MINIMO_LOGOTIPO));
  });

  it('no senala el ancho cuando es nulo, y un SVG sigue siendo barrera de formato', () => {
    const svgAngosto: MetadatosLogotipo = {
      tipoMime: 'image/svg+xml',
      longitudBase64: 5000,
      ancho: null,
      alto: null,
      transparente: null,
    };
    const problemas = validarLogotipo(svgAngosto);
    expect(problemas.some((p) => p.requisito === 'ancho')).toBe(false);
    expect(
      problemas.some((p) => p.requisito === 'formato' && p.gravedad === 'barrera'),
    ).toBe(true);
    // Control positivo: un PNG con ancho nulo tampoco produce aviso de ancho y queda apto.
    expect(validarLogotipo({ ...PNG_APTO, ancho: null, alto: null })).toEqual([]);
  });

  it('marca el fondo opaco como recomendacion', () => {
    const opaco = { ...PNG_APTO, transparente: false };
    const problemas = validarLogotipo(opaco);
    const transp = problemas.find((p) => p.requisito === 'transparencia');
    expect(transp).toBeDefined();
    expect(transp?.gravedad).toBe('recomendacion');
  });

  it('no senala transparencia cuando no se pudo determinar (null)', () => {
    const indeterminado = { ...PNG_APTO, transparente: null };
    expect(
      validarLogotipo(indeterminado).some((p) => p.requisito === 'transparencia'),
    ).toBe(false);
  });

  it('acumula barreras y recomendaciones a la vez', () => {
    // JPG (barrera de formato), angosto (recomendacion de ancho) y opaco (recomendacion de
    // transparencia): tres problemas de dos gravedades.
    const malo: MetadatosLogotipo = {
      tipoMime: 'image/jpeg',
      longitudBase64: 50000,
      ancho: 200,
      alto: 100,
      transparente: false,
    };
    const problemas = validarLogotipo(malo);
    expect(problemas.map((p) => p.requisito).sort()).toEqual([
      'ancho',
      'formato',
      'transparencia',
    ]);
    expect(problemas.filter((p) => p.gravedad === 'barrera')).toHaveLength(1);
    expect(problemas.filter((p) => p.gravedad === 'recomendacion')).toHaveLength(2);
  });
});
