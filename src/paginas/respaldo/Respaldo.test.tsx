import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// =================================================================================================
// PRUEBAS DE INTERFAZ DE LA PANTALLA «EXPORTAR DATOS» (Paso 17B, M11)
// =================================================================================================
// QUE DEMUESTRAN. Que el boton solo se dibuja para quien tiene exportacion/ejecutar, que el historial
// que devuelve la base se lista, y que exportar descarga el archivo y vuelve a pedir el historial.
//
// LO QUE NO DEMUESTRAN. Que la base niegue la exportacion a quien no tiene la facultad: eso lo impone
// public.exportar_datos con MDPER y lo demuestran las pruebas M11-22 a M11-24 del banco. Ocultar el
// boton es coherencia visual con la matriz; la barrera es la base (CLAUDE.md, numeral critico 4).

let permisoExportar = false;
const exportarDatos = vi.fn();
const listarHistorialExportaciones = vi.fn();
const descargarExportacion = vi.fn();

vi.mock('../../api/exportacion', async () => {
  const real = await vi.importActual<typeof import('../../api/exportacion')>(
    '../../api/exportacion',
  );
  return {
    ...real,
    exportarDatos: (...a: unknown[]) => exportarDatos(...a),
    listarHistorialExportaciones: (...a: unknown[]) => listarHistorialExportaciones(...a),
    // La descarga real usa URL.createObjectURL, que jsdom no implementa; se comprueba el nombre con
    // la funcion real de nombre del archivo.
    descargarExportacion: (archivo: Parameters<typeof real.descargarExportacion>[0]) => {
      descargarExportacion(archivo);
      return real.nombreArchivoExportacion(archivo.manifiesto);
    },
  };
});

vi.mock('../../api/cliente', () => ({ cliente: { rpc: vi.fn() } }));

vi.mock('../../api/tablero', () => ({
  obtenerEncabezadoTablero: vi.fn(async () => ({
    ultima_exportacion: null,
    ultima_exportacion_dia: null,
    dias_sin_exportar: null,
    dias_parametro: 7,
    alerta: true,
    total_exportaciones: 0,
  })),
}));

vi.mock('../../contexto/SesionContexto', () => ({
  usePermiso: (modulo: string, accion: string) =>
    modulo === 'exportacion' && accion === 'ejecutar' ? permisoExportar : false,
}));

const { default: Respaldo } = await import('./Respaldo');

const HISTORIAL = [
  {
    id: 2,
    fecha_hora: '2026-11-25T21:40:00+00:00',
    usuario_id: 'u-super',
    usuario_nombre: 'Administrador del sistema',
    total_registros: 8412,
    conteo_por_tabla: { 'public.movimiento_kardex': 6240, 'public.usuario': 3 },
  },
  {
    id: 1,
    fecha_hora: '2026-11-18T14:15:00+00:00',
    usuario_id: 'u-lider',
    usuario_nombre: 'Andrés Torres',
    total_registros: 8190,
    conteo_por_tabla: { 'public.movimiento_kardex': 6100 },
  },
];

const ARCHIVO = {
  manifiesto: {
    formato: 'medirix-exportacion',
    version_formato: 1,
    exportacion_id: 3,
    fecha_hora: '2026-11-26T19:05:00+00:00',
    zona_horaria: 'America/Bogota',
    fecha_hora_institucional: '2026-11-26T14:05:00',
    marca_archivo: '20261126-1405',
    usuario: {
      id: 'u-lider',
      nombre_completo: 'Andrés Torres',
      correo: 'c@ips.co',
      rol: 'lider_almacen',
    },
    institucion: { sigla: 'LV', razon_social: 'Ejemplo Salud' },
    version_esquema: '0046_stock_minimo_institucional.sql',
    conteo_por_tabla: {},
    total_registros: 8420,
  },
  datos: {},
};

let contenedor: HTMLDivElement;
let raiz: Root;

function montar() {
  const consultas = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  act(() => {
    raiz.render(
      <QueryClientProvider client={consultas}>
        <Respaldo />
      </QueryClientProvider>,
    );
  });
}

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
const botonExportar = () =>
  [...contenedor.querySelectorAll('button')].find((b) =>
    (b.textContent ?? '').includes('Exportar datos'),
  );

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  permisoExportar = false;
  exportarDatos.mockReset();
  listarHistorialExportaciones.mockReset();
  descargarExportacion.mockReset();
  listarHistorialExportaciones.mockResolvedValue(HISTORIAL);
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
});

afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
});

describe('botón Exportar datos', () => {
  it('no se dibuja sin el permiso exportacion/ejecutar, y no se consulta el historial', async () => {
    montar();
    await esperar(() => texto().includes('Exportación reservada'), 'aviso sin permiso');
    expect(botonExportar()).toBeUndefined();
    expect(texto()).not.toContain('Historial de exportaciones');
    expect(listarHistorialExportaciones).not.toHaveBeenCalled();
  });

  it('se dibuja y está habilitado con el permiso', async () => {
    permisoExportar = true;
    montar();
    await esperar(() => botonExportar() !== undefined, 'boton visible');
    expect(botonExportar()?.disabled).toBe(false);
    expect(texto()).not.toContain('Exportación reservada');
  });
});

describe('historial de exportaciones', () => {
  it('lista fecha, usuario y total de registros de cada exportación que devuelve la base', async () => {
    permisoExportar = true;
    montar();
    await esperar(() => texto().includes('Andrés Torres'), 'historial dibujado');
    const filas = [...contenedor.querySelectorAll('table')]
      .find((t) => (t.textContent ?? '').includes('Fecha y hora'))
      ?.querySelectorAll('tbody tr');
    expect(filas?.length).toBe(2);
    expect(filas?.[0]?.textContent).toContain('Administrador del sistema');
    expect(filas?.[0]?.textContent).toContain(
      new Intl.NumberFormat('es-CO').format(8412),
    );
    expect(filas?.[1]?.textContent).toContain('Andrés Torres');
    expect(filas?.[1]?.textContent).toContain(
      new Intl.NumberFormat('es-CO').format(8190),
    );
  });
});

describe('exportar', () => {
  it('descarga el archivo con el nombre del patrón y vuelve a pedir el historial a la base', async () => {
    permisoExportar = true;
    exportarDatos.mockResolvedValue(ARCHIVO);
    montar();
    await esperar(() => texto().includes('Andrés Torres'), 'historial inicial');
    const llamadasAntes = listarHistorialExportaciones.mock.calls.length;
    await act(async () => {
      botonExportar()?.click();
    });
    await esperar(
      () => texto().includes('medirix-exportacion-LV-20261126-1405.json'),
      'aviso con el nombre del archivo',
    );
    expect(exportarDatos).toHaveBeenCalledTimes(1);
    expect(descargarExportacion).toHaveBeenCalledWith(ARCHIVO);
    expect(texto()).toContain('acceso controlado');
    await esperar(
      () => listarHistorialExportaciones.mock.calls.length > llamadasAntes,
      'historial pedido de nuevo',
    );
  });
});
