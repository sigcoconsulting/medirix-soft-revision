import { describe, it, expect, afterEach } from 'vitest';
import {
  activarModoImpresion,
  desactivarModoImpresion,
  ATRIBUTO_PAPEL,
  CLASE_MODO_IMPRESION,
  PAPELES_DOCUMENTO,
} from './modoImpresion';

// Prueba del modo de impresion de un documento (Paso 17A). LO QUE ESTA PRUEBA PUEDE Y LO QUE NO:
// jsdom no calcula cajas ni aplica `@media print`, de modo que NINGUNA prueba de interfaz puede
// demostrar que el documento sale en una sola hoja -eso se cuenta sobre el PDF, restriccion 5 y 6
// de documentos impresos de CLAUDE.md-. Lo que si se puede demostrar, y es la mitad del mecanismo
// que depende del codigo, es que el atributo que pone el arbol entero en un solo contexto de pagina
// se enciende con el papel correcto y SE APAGA al terminar. El apagado es lo que mas importa: un
// atributo olvidado impondria el papel de un documento a la impresion siguiente.

afterEach(() => {
  desactivarModoImpresion();
});

describe('modoImpresion', () => {
  it('enciende la clase del cuerpo y el atributo de papel en el elemento raíz', () => {
    activarModoImpresion('acta');
    expect(document.body.classList.contains(CLASE_MODO_IMPRESION)).toBe(true);
    expect(document.documentElement.getAttribute(ATRIBUTO_PAPEL)).toBe('acta');
  });

  it('apaga las dos marcas al desactivarlo', () => {
    activarModoImpresion('entrega');
    desactivarModoImpresion();
    expect(document.body.classList.contains(CLASE_MODO_IMPRESION)).toBe(false);
    expect(document.documentElement.hasAttribute(ATRIBUTO_PAPEL)).toBe(false);
  });

  it('admite los cuatro papeles de los documentos y escribe cada uno tal cual', () => {
    for (const papel of PAPELES_DOCUMENTO) {
      activarModoImpresion(papel);
      expect(document.documentElement.getAttribute(ATRIBUTO_PAPEL)).toBe(papel);
    }
    expect(PAPELES_DOCUMENTO).toHaveLength(4);
  });

  // Desactivar sin haber activado no debe fallar: los disparadores llaman a la limpieza del efecto
  // tambien en la corrida que StrictMode cancela antes de imprimir.
  it('desactivarlo sin haberlo activado no falla', () => {
    expect(() => desactivarModoImpresion()).not.toThrow();
    expect(document.documentElement.hasAttribute(ATRIBUTO_PAPEL)).toBe(false);
  });
});
