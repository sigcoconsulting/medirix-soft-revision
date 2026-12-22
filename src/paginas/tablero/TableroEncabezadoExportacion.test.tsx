import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EncabezadoTablero } from '../../api/tablero';

// =================================================================================================
// EL ENCABEZADO DEL TABLERO PASA DE ALERTA A FECHA TRAS UNA EXPORTACION (Paso 17B, criterio 6)
// =================================================================================================
// La pantalla de respaldo, al terminar una exportacion, llama a refrescarTrasExportar, que invalida la
// consulta ['tablero-encabezado']. Esta prueba usa esa MISMA funcion sobre el cliente de consultas del
// tablero y comprueba que el encabezado vuelve a preguntarle a la base y deja de alertar. La fecha y
// la alerta las calcula public.tablero_encabezado (M11-8 del banco); aqui se vigila que la pantalla
// no se quede con la respuesta vieja.

let encabezadoActual: EncabezadoTablero;

vi.mock('../../api/tablero', async () => {
  const real =
    await vi.importActual<typeof import('../../api/tablero')>('../../api/tablero');
  return {
    ...real,
    obtenerEncabezadoTablero: vi.fn(async () => encabezadoActual),
    obtenerHistoricoTablero: vi.fn(async () => ({
      primer_movimiento: '2025-01-01',
      dias_historico: 600,
      meses_historico: 20,
      historico_insuficiente: false,
    })),
    listarAlertasTablero: vi.fn(async () => []),
    listarExistenciasTablero: vi.fn(async () => []),
    listarInmovilizadoTablero: vi.fn(async () => []),
    listarRotacionTablero: vi.fn(async () => []),
    listarConsumoPorAreaTablero: vi.fn(async () => []),
    listarTendenciaConsumoTablero: vi.fn(async () => []),
    listarDesempenoTablero: vi.fn(async () => []),
  };
});

vi.mock('../../api/maestros', () => ({ listarAreas: vi.fn(async () => []) }));
vi.mock('../../api/configuracion', () => ({
  obtenerConfiguracion: vi.fn(async () => null),
}));

vi.mock('../../contexto/SesionContexto', () => ({
  usePermiso: (modulo: string, accion: string) =>
    modulo === 'exportacion' && accion === 'ejecutar',
  useSesion: () => ({
    perfil: { almacenes: [{ codigo: '01', nombre: 'Almacén central' }] },
    parametros: { zona_horaria: 'America/Bogota' },
    almacenActivo: null,
  }),
}));

vi.mock('../../hooks/useHoyInstitucional', () => ({
  useHoyInstitucional: () => ({
    hoy: '2026-11-26',
    horaServidor: '2026-11-26T14:00:00+00:00',
    cargando: false,
    fallo: false,
  }),
}));

vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children: unknown; to: string }) => (
    <a href={to}>{children as never}</a>
  ),
}));

const { default: Tablero } = await import('./Tablero');
const { refrescarTrasExportar } = await import('../../api/exportacion');

let contenedor: HTMLDivElement;
let raiz: Root;
let consultas: QueryClient;

async function esperar(condicion: () => boolean, descripcion: string, intentos = 60) {
  for (let i = 0; i < intentos; i += 1) {
    if (condicion()) return;
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
  throw new Error(`Nunca se cumplio: ${descripcion}. Texto: ${contenedor.textContent}`);
}

const texto = () => contenedor.textContent ?? '';

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  encabezadoActual = {
    ultima_exportacion: null,
    ultima_exportacion_dia: null,
    dias_sin_exportar: null,
    dias_parametro: 7,
    alerta: true,
    total_exportaciones: 0,
  };
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
  consultas = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
});

describe('encabezado del tablero tras una exportación', () => {
  it('cambia de la alerta de respaldo a la fecha de la nueva exportación', async () => {
    act(() => {
      raiz.render(
        <QueryClientProvider client={consultas}>
          <Tablero />
        </QueryClientProvider>,
      );
    });
    await esperar(
      () => texto().includes('Sin exportaciones registradas'),
      'alerta inicial',
    );
    expect(texto()).toContain('Sin exportación de respaldo reciente');
    expect(contenedor.querySelector('a[href="/exportar"]')).not.toBeNull();

    // La base ya registro la exportacion: el encabezado que devolvera es el nuevo.
    encabezadoActual = {
      ultima_exportacion: '2026-11-26T19:05:00+00:00',
      ultima_exportacion_dia: '2026-11-26',
      dias_sin_exportar: 0,
      dias_parametro: 7,
      alerta: false,
      total_exportaciones: 1,
    };
    await act(async () => {
      await refrescarTrasExportar(consultas);
    });

    await esperar(
      () => texto().includes('Última exportación:'),
      'fecha en el encabezado',
    );
    expect(texto()).not.toContain('Sin exportaciones registradas');
    expect(texto()).not.toContain('Sin exportación de respaldo reciente');
  });
});
