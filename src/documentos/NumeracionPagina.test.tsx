import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import NumeracionPagina, {
  LARGO_MAXIMO_IDENTIFICADOR,
  identificadorParaCajaDeMargen,
  reglaNumeracionPagina,
} from './NumeracionPagina';

// Pruebas de la numeracion de pagina (Paso 16). La regla se inyecta como texto CSS dentro del
// documento, de modo que la prueba mas importante es la de inyeccion: un identificador hostil no
// puede romper la regla ni escribir otra. Cada prueba crea sus propios datos.

const CARACTERES_PELIGROSOS = ["'", '{', '}', ';', '<', '>'];

describe('reglaNumeracionPagina', () => {
  it('queda dentro de @media print y nombra la pagina que se le pasa', () => {
    const regla = reglaNumeracionPagina('acta', 'AR-2026-LV-000042');
    expect(regla.startsWith('@media print{')).toBe(true);
    expect(regla).toContain('@page acta{');
    expect(regla).toContain('@bottom-right{');
    const otra = reglaNumeracionPagina('conteo', 'Toma n.º 7');
    expect(otra).toContain('@page conteo{');
    expect(otra).not.toContain('@page acta');
  });

  it('declara content con counter(page) y counter(pages)', () => {
    const regla = reglaNumeracionPagina('orden', 'OP-2026-000091');
    expect(regla).toContain('content:');
    expect(regla).toContain('counter(page)');
    expect(regla).toContain('counter(pages)');
  });

  it('pone el identificador antes de la palabra Página', () => {
    const regla = reglaNumeracionPagina('acta', 'AR-2026-LV-000042');
    const iId = regla.indexOf('AR-2026-LV-000042');
    const iPagina = regla.indexOf('Página');
    expect(iId).toBeGreaterThan(-1);
    expect(iPagina).toBeGreaterThan(iId);
  });

  it.each([
    ["con apostrofo: x'}@page acta{content:'hack", 'apostrofo'],
    ['con llaves: x}}{{', 'llaves'],
    ['con punto y coma: x;color:red', 'punto y coma'],
    ["con etiqueta: </style><script>alert('x')</script>", 'etiqueta style'],
  ])('sanea un identificador %s (%s): no quedan caracteres de inyeccion', (hostil) => {
    const id = identificadorParaCajaDeMargen(hostil);
    for (const c of CARACTERES_PELIGROSOS) {
      expect(id).not.toContain(c);
    }
    // En la regla completa solo pueden quedar los apostrofos que delimitan el propio content:
    // los cuatro que delimitan 'ID · Página ' y ' de ', y ninguna llave extra.
    const regla = reglaNumeracionPagina('acta', hostil);
    expect(regla.match(/'/g)?.length).toBe(4);
    expect(regla.match(/\{/g)?.length).toBe(3);
    expect(regla.match(/\}/g)?.length).toBe(3);
    expect(regla.match(/;/g)?.length).toBe(1);
    expect(regla).not.toContain('<');
    expect(regla).not.toContain('>');
  });

  it('control positivo: un consecutivo legitimo pasa intacto', () => {
    expect(identificadorParaCajaDeMargen('AR-2026-LV-000042')).toBe('AR-2026-LV-000042');
    expect(identificadorParaCajaDeMargen('Toma n.º 7')).toBe('Toma n.º 7');
  });

  it.each([[''], ['   '], [null], [undefined], ["';{}"]])(
    'un identificador vacío o inutilizable (%s) devuelve la numeración sola, sin separador suelto',
    (valor) => {
      const regla = reglaNumeracionPagina('orden', valor as string | null | undefined);
      expect(regla).toContain("content:'Página ' counter(page) ' de ' counter(pages);");
      expect(regla).not.toContain('·');
    },
  );

  it('recorta un identificador más largo que el máximo', () => {
    const largo = 'A'.repeat(LARGO_MAXIMO_IDENTIFICADOR + 25);
    const id = identificadorParaCajaDeMargen(largo);
    expect(id).toHaveLength(LARGO_MAXIMO_IDENTIFICADOR);
    expect(id).toBe('A'.repeat(LARGO_MAXIMO_IDENTIFICADOR));
  });
});

describe('NumeracionPagina (componente)', () => {
  it('emite un <style> cuyo textContent es la misma regla, en el DOM del cliente', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    act(() => {
      root.render(<NumeracionPagina pagina="acta" identificador="AR-2026-LV-000042" />);
    });
    const estilo = container.querySelector('style');
    expect(estilo).not.toBeNull();
    expect(estilo?.getAttribute('data-numeracion')).toBe('acta');
    expect(estilo?.textContent).toBe(reglaNumeracionPagina('acta', 'AR-2026-LV-000042'));
    act(() => root.unmount());
    container.remove();
  });

  it('el texto NO viene escapado: apostrofo literal y nunca &#x27;', () => {
    // Es el camino que escapaba antes (renderToStaticMarkup, el de los PDF del banco).
    const html = renderToStaticMarkup(
      <NumeracionPagina pagina="orden" identificador="OP-2026-000091" />,
    );
    expect(html).not.toContain('&#x27;');
    expect(html).not.toContain('&#39;');
    expect(html).toContain("content:'OP-2026-000091 · Página '");
    const container = document.createElement('div');
    container.innerHTML = html;
    const estilo = container.querySelector('style');
    expect(estilo?.textContent).toBe(reglaNumeracionPagina('orden', 'OP-2026-000091'));
    expect(estilo?.textContent).toContain("'");
  });
});
