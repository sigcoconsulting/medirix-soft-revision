import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AlertaTablero } from '../../api/tablero';

// =================================================================================================
// PRUEBAS DE INTERFAZ DEL TABLERO DE INDICADORES (Paso 17A, correcciones de la migracion 0046)
// =================================================================================================
// QUE DEMUESTRAN, Y POR QUE NINGUNA PRUEBA DE BASE PUEDE DEMOSTRARLO. Dos decisiones son de la
// PANTALLA y no de la base, de modo que el banco de pruebas SQL no las alcanza:
//
//   1. LA COLUMNA «VENCE» TIENE TRES CASOS Y NO DOS. «No aplica» solo es cierto para un lote que de
//      verdad no tiene fecha de vencimiento -el insumo sin control de lote-; una fila que no es de
//      un lote, como el bajo stock minimo, que es una alerta de PRODUCTO, no tiene nada a lo que la
//      fecha pudiera aplicar y lleva un guion. La base devuelve nulo en los dos casos: distinguirlos
//      es cosa de la pantalla, y escribir «No aplica» en una fila de producto afirma algo sobre un
//      lote inexistente.
//
//   2. LA TARJETA DE BAJO STOCK MINIMO NO SE DIBUJA PARA QUIEN NO PUEDE CREAR ORDENES DE PEDIDO.
//      Aqui la base ya hace su parte -no le envia esa alerta a quien no tiene ordenes/crear- pero
//      eso NO BASTA, y es justamente el defecto que esta prueba vigila: la tarjeta CUENTA las filas
//      que la base devolvio, de modo que sin esta comprobacion mostraria un CERO, y un cero afirma
//      que ningun producto esta bajo minimo, que es falso. Ocultar la tarjeta es la unica forma de
//      no afirmar nada sobre una pregunta que a ese usuario no le corresponde.
//
// LO QUE ESTAS PRUEBAS NO DEMUESTRAN. No demuestran que la alerta se le niegue a quien no tiene la
// facultad: eso no lo decide ninguna pantalla, lo impone public.tablero_alertas y lo demuestra la
// prueba M11-21 del banco invocando la funcion directamente, con dos identidades. Ocultar la tarjeta
// es coherencia visual con esa decision; la barrera es la base (CLAUDE.md, numeral critico 4).
//
// Las capas de datos se sustituyen por dobles: lo que se ejercita es la decision de la pantalla.

const listarAlertasTablero = vi.fn();
let permisoCrearOrdenes = false;
let permisoDecidir = false;

vi.mock('../../api/tablero', async () => {
  const real =
    await vi.importActual<typeof import('../../api/tablero')>('../../api/tablero');
  return {
    ...real,
    listarAlertasTablero: (...args: unknown[]) => listarAlertasTablero(...args),
    obtenerEncabezadoTablero: vi.fn(async () => ({
      ultima_exportacion: null,
      ultima_exportacion_usuario: null,
      dias_sin_exportar: null,
      dias_alerta: 30,
      alerta_exportacion: true,
    })),
    obtenerHistoricoTablero: vi.fn(async () => ({
      primer_movimiento: '2025-01-01',
      dias_historico: 600,
      meses_historico: 20,
      historico_insuficiente: false,
    })),
    listarExistenciasTablero: vi.fn(async () => []),
    listarInmovilizadoTablero: vi.fn(async () => []),
    listarRotacionTablero: vi.fn(async () => []),
    listarConsumoPorAreaTablero: vi.fn(async () => []),
    listarTendenciaConsumoTablero: vi.fn(async () => []),
    listarDesempenoTablero: vi.fn(async () => []),
  };
});

vi.mock('../../api/maestros', () => ({
  listarAreas: vi.fn(async () => []),
}));

vi.mock('../../api/configuracion', () => ({
  obtenerConfiguracion: vi.fn(async () => null),
}));

vi.mock('../../contexto/SesionContexto', () => ({
  usePermiso: (modulo: string, accion: string) => {
    if (modulo === 'ordenes' && accion === 'crear') {
      return permisoCrearOrdenes;
    }
    if (modulo === 'solicitudes' && accion === 'decidir') {
      return permisoDecidir;
    }
    return false;
  },
  useSesion: () => ({
    perfil: { almacenes: [{ codigo: '01', nombre: 'Almacén central' }] },
    parametros: { zona_horaria: 'America/Bogota' },
    almacenActivo: null,
  }),
}));

// El dia institucional llega resuelto. La pantalla no dispara ninguna consulta mientras no sepa que
// dia es hoy EN LA INSTITUCION (asunto P42), de modo que el doble tiene que entregarlo o la tabla de
// alertas no se llenaria nunca y las dos pruebas fallarian por la razon equivocada.
vi.mock('../../hooks/useHoyInstitucional', () => ({
  useHoyInstitucional: () => ({
    hoy: '2026-11-25',
    horaServidor: '2026-11-25T14:00:00+00:00',
    cargando: false,
    fallo: false,
  }),
}));

// La tabla de alertas compone un enlace por fila con Link, que exige un enrutador. Se sustituye por
// un ancla: esta prueba no navega, solo lee texto.
vi.mock('react-router-dom', () => ({
  Link: ({ children, to }: { children: unknown; to: string }) => (
    <a href={to}>{children as never}</a>
  ),
}));

const { default: Tablero } = await import('./Tablero');

function alerta(parcial: Partial<AlertaTablero>): AlertaTablero {
  return {
    orden: 1,
    tipo: 'lote_vencido',
    severidad: 'negro',
    producto_codigo: 'PR-000088',
    producto_descripcion: 'Dipirona sódica 1 g / 2 mL',
    categoria: 'medicamento',
    lote: 'L-24871',
    almacen_codigo: '01',
    almacen_nombre: 'Almacén central',
    fecha_vencimiento: '2026-09-30',
    dias_restantes: -56,
    cantidad: 120,
    unidad_base: 'ampolla',
    detalle: 'Bloqueado para salida por vencimiento.',
    accion: 'Solicitar baja',
    ruta: '/bajas',
    contexto: null,
    ...parcial,
  };
}

// Las tres filas que ejercitan los tres casos de la columna «Vence».
const SOLICITUD_PENDIENTE = alerta({
  orden: 2,
  tipo: 'solicitud_pendiente',
  severidad: 'info',
  lote: 'L-24871',
  // La base la resuelve con vencimiento_de_lote (migracion 0046): el lote de una baja por
  // vencimiento SI tiene fecha, y es la razon del tramite.
  fecha_vencimiento: '2026-09-30',
  dias_restantes: null,
  detalle: 'Solicitud SB-2026-000022 de baja por vencimiento pendiente de decisión.',
  accion: 'Revisar solicitud',
  ruta: '/aprobaciones',
});

const INSUMO_SIN_VENCIMIENTO = alerta({
  orden: 3,
  tipo: 'cuarentena',
  severidad: 'info',
  producto_codigo: 'PR-000509',
  producto_descripcion: 'Gasa estéril 10 x 10 cm',
  categoria: 'insumo',
  lote: 'SIN-LOTE-01',
  fecha_vencimiento: null,
  dias_restantes: null,
  detalle: 'Existencia retenida en cuarentena, no disponible para consumo.',
  accion: 'Revisar caso',
  ruta: '/cuarentena',
});

const BAJO_MINIMO = alerta({
  orden: 6,
  tipo: 'bajo_minimo',
  severidad: 'rojo',
  producto_codigo: 'PR-000118',
  producto_descripcion: 'Solución salina 0,9% 500 mL',
  // Una alerta de producto: ni lote, ni almacen, ni vencimiento.
  lote: null,
  almacen_codigo: null,
  almacen_nombre: null,
  fecha_vencimiento: null,
  dias_restantes: null,
  cantidad: 120,
  detalle:
    'Existencia disponible 120 frente a un mínimo de 150, medida en toda la institución sin ' +
    'la cuarentena ni los lotes vencidos: el mínimo es del maestro de producto y no se reparte ' +
    'por almacén.',
  accion: 'Generar pedido',
  ruta: '/ordenes',
});

let contenedor: HTMLDivElement;
let raiz: Root;

function montar() {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  act(() => {
    raiz.render(
      <QueryClientProvider client={cliente}>
        <Tablero />
      </QueryClientProvider>,
    );
  });
}

// Se espera por la CONDICION y no por un numero fijo de ciclos de microtarea, por la misma razon que
// la prueba de la bandeja de aprobaciones: cuantos ciclos necesita TanStack Query para pasar de
// «cargando» a «con datos» no es algo que la prueba pueda fijar, y una prueba que pasa a veces no
// sirve de nada.
async function esperarTexto(fragmento: string, intentos = 60) {
  for (let i = 0; i < intentos; i += 1) {
    if ((contenedor.textContent ?? '').includes(fragmento)) {
      return;
    }
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 0));
    });
  }
  throw new Error(
    `El tablero nunca mostro "${fragmento}". Texto dibujado: ${contenedor.textContent}`,
  );
}

// Celdas de la columna «Vence» de la tabla de alertas, en el orden de las filas. Se localiza por el
// INDICE del encabezado y no por una posicion cableada, para que agregar una columna a la izquierda
// no convierta esta prueba en una que mira otra cosa sin avisar.
function celdasVence(): string[] {
  const tabla = [...contenedor.querySelectorAll('table')].find((t) =>
    [...t.querySelectorAll('th')].some((th) => th.textContent?.trim() === 'Vence'),
  );
  if (!tabla) {
    throw new Error('no se encontro la tabla con la columna Vence');
  }
  const encabezados = [...tabla.querySelectorAll('th')].map((th) =>
    th.textContent?.trim(),
  );
  const i = encabezados.indexOf('Vence');
  return [...tabla.querySelectorAll('tbody tr')].map(
    (tr) => tr.querySelectorAll('td')[i]?.textContent?.trim() ?? '',
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  listarAlertasTablero.mockReset();
  permisoCrearOrdenes = false;
  permisoDecidir = false;
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
});

afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
});

// =================================================================================================
// LA COLUMNA «VENCE»: TRES CASOS DISTINTOS
// =================================================================================================
describe('columna Vence de la tabla de alertas', () => {
  it('escribe la fecha real del lote en la solicitud pendiente, «No aplica» solo en el lote sin vencimiento y un guion en la fila que no es de un lote', async () => {
    permisoCrearOrdenes = true;
    permisoDecidir = true;
    listarAlertasTablero.mockResolvedValue([
      SOLICITUD_PENDIENTE,
      INSUMO_SIN_VENCIMIENTO,
      BAJO_MINIMO,
    ]);
    montar();
    await esperarTexto('SB-2026-000022');

    expect(celdasVence()).toEqual(['30/09/2026', 'No aplica', '—']);

    // Y el detalle de la solicitud llega con palabras, no con el identificador del enumerado. Lo
    // compone la base (migracion 0046); la pantalla lo transcribe, y esta afirmacion falla si
    // alguien volviera a escribir alli el valor crudo.
    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('baja por vencimiento');
    expect(texto).not.toContain('baja_deterioro');
    expect(texto).not.toContain('baja_vencimiento');
  });

  it('no escribe «No aplica» cuando ninguna fila es de un lote', async () => {
    permisoCrearOrdenes = true;
    listarAlertasTablero.mockResolvedValue([BAJO_MINIMO]);
    montar();
    await esperarTexto('Solución salina');

    expect(celdasVence()).toEqual(['—']);
    // La afirmacion que de verdad importa: el defecto corregido escribia «No aplica» en esta fila,
    // afirmando algo sobre un lote que no existe.
    expect(contenedor.textContent ?? '').not.toContain('No aplica');
  });
});

// =================================================================================================
// LA TARJETA DE BAJO STOCK MINIMO SIGUE LA MISMA REGLA QUE LA ALERTA
// =================================================================================================
describe('tarjeta de bajo stock mínimo', () => {
  it('no se dibuja para quien no puede crear órdenes de pedido', async () => {
    permisoCrearOrdenes = false;
    // La base no le enviaria la alerta a este usuario; el doble reproduce esa respuesta.
    listarAlertasTablero.mockResolvedValue([alerta({})]);
    montar();
    await esperarTexto('Lotes vencidos');

    const texto = contenedor.textContent ?? '';
    expect(texto).not.toContain('Bajo stock mínimo');
    // Las demas tarjetas si estan: la ausencia es de esta y no de la fila entera.
    expect(texto).toContain('Lotes vencidos');
    expect(texto).toContain('Próximos a vencer');
    expect(texto).toContain('Entregas pendientes');
  });

  // Control positivo. Sin el, la prueba anterior pasaria igual si la tarjeta hubiera desaparecido
  // para todo el mundo.
  it('se dibuja con su cifra para quien sí puede crear órdenes de pedido', async () => {
    permisoCrearOrdenes = true;
    listarAlertasTablero.mockResolvedValue([BAJO_MINIMO, alerta({})]);
    montar();
    await esperarTexto('Bajo stock mínimo');

    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('Bajo stock mínimo');
    // El pie dice de que esta hecha la cifra, para que nadie la lea como la del almacen filtrado.
    expect(texto).toContain('En toda la institución');
  });
});
