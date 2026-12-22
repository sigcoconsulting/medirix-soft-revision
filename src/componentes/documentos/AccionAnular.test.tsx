import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Prueba de interfaz de la accion de anular un documento (Paso 14, M09).
//
// QUE DEMUESTRA, Y POR QUE HACE FALTA. La decision D12 exige que la anulacion "no exista en pantalla
// para quien no puede". La facultad documentos/anular la tiene solo el superadministrador, y esta
// accion se dibuja en cuatro listados distintos -recepcion, salidas, traslados y devoluciones-, de
// modo que una comprobacion olvidada en uno de ellos pondria un boton de anular delante de un
// auxiliar. Al vivir la comprobacion DENTRO del componente compartido, basta probarla una vez y los
// cuatro listados quedan cubiertos; esta prueba falla si alguien la quita.
//
// LO QUE ESTA PRUEBA NO DEMUESTRA. No demuestra que un auxiliar no PUEDA anular: eso lo impone
// anular_documento con el codigo MDPER, y lo demuestra la prueba M09-19 del banco de base invocando
// la funcion directamente. Esconder el boton es comodidad y coherencia visual con la matriz, nunca
// la barrera (CLAUDE.md, numeral critico 4).
//
// La segunda afirmacion es del todo distinta y tambien importa: el boton tampoco aparece sobre un
// documento que YA esta anulado, aunque quien mire sea el superadministrador. Anular dos veces el
// mismo documento no tiene sentido y la base lo rechaza con MDR16; ofrecerlo seria mandar al
// operario a un error evitable.

let permisoAnular = false;

vi.mock('../../api/solicitudes', () => ({
  anularDocumento: vi.fn(async () => 'AN-2026-000001'),
}));

vi.mock('../../contexto/SesionContexto', () => ({
  usePermiso: (modulo: string, accion: string) =>
    modulo === 'documentos' && accion === 'anular' ? permisoAnular : false,
}));

const { default: AccionAnular } = await import('./AccionAnular');

let contenedor: HTMLDivElement;
let raiz: Root;

function montar(estado: string) {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  act(() => {
    raiz.render(
      <QueryClientProvider client={cliente}>
        <AccionAnular
          consecutivo="AE-2026-000031"
          tipoLegible="el acta de entrega"
          estado={estado}
        />
      </QueryClientProvider>,
    );
  });
}

beforeEach(() => {
  // React exige declarar el entorno como apto para act() cuando se usa fuera de una libreria de
  // pruebas de componentes. Mismo criterio que las pruebas de los disparadores de impresion.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
});

afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
});

describe('AccionAnular, visibilidad', () => {
  it('no se renderiza para quien no tiene documentos/anular', () => {
    permisoAnular = false;
    montar('cerrada');

    expect(contenedor.textContent).toBe('');
    expect(contenedor.querySelector('button')).toBeNull();
  });

  // Control positivo. Sin el, la prueba anterior pasaria igual si el componente estuviera roto y no
  // dibujara nunca nada.
  it('se renderiza para quien si tiene la facultad, sobre un documento cerrado', () => {
    permisoAnular = true;
    montar('cerrada');

    const boton = contenedor.querySelector('button');
    expect(boton).not.toBeNull();
    expect(boton?.textContent).toContain('Anular');
  });

  it('no se ofrece sobre un documento que ya esta anulado, ni al superadministrador', () => {
    permisoAnular = true;
    montar('anulada');

    expect(contenedor.querySelector('button')).toBeNull();
  });

  it('al abrirse advierte que la anulacion no borra nada y exige la justificacion', () => {
    permisoAnular = true;
    montar('cerrada');

    const boton = contenedor.querySelector('button');
    act(() => {
      boton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    // El dialogo se monta en un portal al body, no dentro del contenedor del componente.
    const texto = document.body.textContent ?? '';
    expect(texto).toContain('La anulación no borra nada');
    expect(texto).toContain('movimientos de reversión');
    expect(texto).toContain('Justificación de la anulación');
    // Y nombra el documento concreto, de modo que no se pueda anular uno creyendo anular otro.
    expect(texto).toContain('AE-2026-000031');
  });
});
