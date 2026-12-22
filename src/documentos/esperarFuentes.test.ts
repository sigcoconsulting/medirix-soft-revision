import { describe, it, expect, vi } from 'vitest';
import {
  esperarFuentesDelDocumento,
  familiaDeLosDocumentos,
  PESOS_DE_LOS_DOCUMENTOS,
  TOPE_ESPERA_FUENTES_MS,
} from './esperarFuentes';

// POR QUE EXISTE ESTE BANCO. Vigila el defecto que llego al papel el 2026-11-02: el acta de
// recepcion salio impresa sin UNA SOLA palabra en negrita, y las diecinueve pruebas del acta
// pasaron en verde porque el texto SI estaba en el documento; lo que faltaba era el glifo. Los
// documentos se componen ocultos y el navegador no pide sus fuentes hasta el instante de imprimir,
// cuando ya no hay tiempo de descargarlas. Estas pruebas fallan si se deja de pedir alguna cara
// -en particular la de peso 700, que es la que se perdio-, si la espera deja de tener tope, o si
// una cara que no responde vuelve a poder dejar la impresion colgada.
//
// Esta es la prueba que SI habria detectado el defecto. La del titulo, los encabezados y las
// etiquetas, en ActaRecepcionImpresa.test.tsx, cubre otra clase de perdida y no habria atrapado
// esta: el contenido estaba presente.

// Documento de prueba. Se le da el token --fuente por el mismo camino por el que lo lee la pieza,
// y un conjunto de caras gobernable para poder observar que se pide y cuando se resuelve.
function documentoDePrueba({
  familia = "'Inter', 'IBM Plex Sans', sans-serif",
  caras,
}: {
  familia?: string;
  caras?: { load: (f: string) => Promise<unknown> };
}) {
  document.documentElement.style.setProperty('--fuente', familia);
  return { documentElement: document.documentElement, fonts: caras };
}

describe('espera de las caras tipograficas antes de imprimir', () => {
  it('pide todas las caras que usan los documentos, incluida la negrita que se perdio', async () => {
    const pedidas: string[] = [];
    const doc = documentoDePrueba({
      caras: {
        load: (f: string) => {
          pedidas.push(f);
          return Promise.resolve([]);
        },
      },
    });

    const resultado = await esperarFuentesDelDocumento(TOPE_ESPERA_FUENTES_MS, doc);

    expect(resultado).toBe('cargadas');
    // La familia se lee del token, no va cableada en el codigo.
    expect(pedidas.every((f) => f.endsWith(' 12pt Inter'))).toBe(true);
    // El peso 700 es el que se fue en blanco al papel. Si alguien lo saca de la lista, aqui falla.
    expect(pedidas.some((f) => f.startsWith('700 '))).toBe(true);
    expect(pedidas).toHaveLength(PESOS_DE_LOS_DOCUMENTOS.length);
    for (const peso of PESOS_DE_LOS_DOCUMENTOS) {
      expect(pedidas.some((f) => f.startsWith(`${peso} `))).toBe(true);
    }
  });

  it('no se queda colgada cuando una cara no responde nunca: agota el tope y deja imprimir', async () => {
    vi.useFakeTimers();
    try {
      const doc = documentoDePrueba({
        // La cara de peso 700 nunca llega, como con una red caida o un archivo corrupto.
        caras: {
          load: (f: string) =>
            f.startsWith('700 ') ? new Promise(() => {}) : Promise.resolve([]),
        },
      });

      const espera = esperarFuentesDelDocumento(40, doc);
      await vi.advanceTimersByTimeAsync(41);

      // Se imprime igual. Con font-display: swap el papel sale con tipografia sustituta en lugar
      // de salir sin texto: perder fidelidad tipografica es recuperable, perder palabras no.
      expect(await espera).toBe('tope_agotado');
    } finally {
      vi.useRealTimers();
    }
  });

  it('una cara que falla no impide imprimir las demas', async () => {
    const doc = documentoDePrueba({
      caras: {
        load: (f: string) =>
          f.startsWith('500 ')
            ? Promise.reject(new Error('no llego'))
            : Promise.resolve([]),
      },
    });

    await expect(esperarFuentesDelDocumento(TOPE_ESPERA_FUENTES_MS, doc)).resolves.toBe(
      'cargadas',
    );
  });

  it('un navegador sin conjunto de caras no bloquea la impresion', async () => {
    const doc = documentoDePrueba({ caras: undefined });

    await expect(esperarFuentesDelDocumento(TOPE_ESPERA_FUENTES_MS, doc)).resolves.toBe(
      'sin_soporte',
    );
  });

  it('lee la primera familia del token --fuente, sin comillas', () => {
    const doc = documentoDePrueba({ familia: "'Otra Familia', Arial, sans-serif" });

    expect(familiaDeLosDocumentos(doc)).toBe('Otra Familia');
  });

  it('el tope es holgado frente a la descarga y corto frente a la paciencia del operario', () => {
    // Una cara servida desde el mismo origen tarda unos milisegundos; el tope no debe quedar tan
    // corto que la espera sea inutil ni tan largo que el boton parezca no responder.
    expect(TOPE_ESPERA_FUENTES_MS).toBeGreaterThanOrEqual(500);
    expect(TOPE_ESPERA_FUENTES_MS).toBeLessThanOrEqual(3000);
  });

  // LA OTRA MITAD DE LA CORRECCION NO SE VIGILA AQUI, Y CONVIENE SABER POR QUE. La espera de arriba
  // evita que el documento se mande al papel antes de tener la tipografia, pero si una cara no llega
  // NUNCA se imprime igual al agotarse el tope, y en ese instante lo unico que decide si el papel
  // sale con texto o en blanco es la declaracion font-display de las caras. Esa decision vive en
  // src/estilos/fuentes.css y Vitest no puede observarla: jsdom no aplica @font-face, y una
  // importacion de CSS bajo Vitest devuelve cadena vacia incluso con el sufijo ?raw -se comprobo-.
  // Por eso la vigila scripts/verificar-fuentes-documentos.mjs, que corre dentro de
  // npm run verificar igual que el guardian de la matriz de aplicabilidad.
});
