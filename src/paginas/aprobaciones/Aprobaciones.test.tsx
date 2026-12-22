import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Prueba de interfaz de la bandeja de aprobaciones (Paso 14, M09).
//
// QUE DEMUESTRA, Y POR QUE HACE FALTA. La decision D12 de la orden de etapa exige que la bandeja NO
// sea visible para quien no tiene el permiso solicitudes/decidir: ni en el menu, ni como ruta, ni
// como seccion. El menu lo resuelve el modelo de navegacion, pero la RUTA se puede escribir a mano,
// y en ese caso lo unico que lo impide es esta pantalla. Esta prueba falla si alguien quita esa
// comprobacion: la bandeja mostraria a un auxiliar las solicitudes de baja de toda la institucion,
// con el nombre de quien las pidio.
//
// LO QUE ESTA PRUEBA NO DEMUESTRA, Y CONVIENE DECIRLO. No demuestra que el auxiliar no PUEDA
// decidir: eso no lo decide ninguna pantalla. Lo impone decidir_solicitud con el codigo MDPER, y lo
// demuestra la prueba M09-4 del banco de base invocando la funcion directamente, sin pasar por la
// interfaz. Ocultar la pantalla es coherencia visual con la matriz; la barrera es la base
// (CLAUDE.md, numeral critico 4).
//
// Las capas de datos se sustituyen por dobles para que la prueba no toque la red ni el cliente de
// Supabase. Lo que se ejercita es la decision de la pantalla, no la consulta.

const listarPendientes = vi.fn();
const listarDecididas = vi.fn();
let permisoDecidir = false;

vi.mock('../../api/solicitudes', () => ({
  listarPendientes: (...args: unknown[]) => listarPendientes(...args),
  listarDecididas: (...args: unknown[]) => listarDecididas(...args),
  decidirSolicitud: vi.fn(),
}));

vi.mock('../../api/maestros', () => ({
  listarAlmacenes: vi.fn(async () => []),
}));

vi.mock('../../api/horaServidor', () => ({
  obtenerHoraServidor: vi.fn(async () => '2026-10-16T09:42:00+00:00'),
}));

// zonaHoraria y parametros en la sesion los necesita useHoyInstitucional, que es por donde la
// pantalla obtiene desde el Paso 15 el dia de hoy EN LA INSTITUCION (asunto P42). El doble entrega
// la zona del cliente piloto para que el semaforo del dialogo se comporte como en la aplicacion
// real; sin ella el dia seria nulo y el chip no se dibujaria.
vi.mock('../../api/parametros', () => ({
  obtenerParametros: vi.fn(async () => ({})),
  mesesSemaforoVerde: () => 6,
  mesesSemaforoAmarillo: () => 3,
  zonaHoraria: () => 'America/Bogota',
}));

vi.mock('../../contexto/SesionContexto', () => ({
  usePermiso: (modulo: string, accion: string) =>
    modulo === 'solicitudes' && accion === 'decidir' ? permisoDecidir : false,
  useSesion: () => ({
    almacenActivo: null,
    perfil: null,
    parametros: { zona_horaria: 'America/Bogota' },
  }),
}));

const { default: Aprobaciones } = await import('./Aprobaciones');

const PENDIENTE = {
  consecutivo: 'SB-2026-000022',
  tipo: 'baja_vencimiento' as const,
  estado: 'pendiente' as const,
  producto_codigo: 'PR-000088',
  producto_descripcion: 'Dipirona sódica 1 g / 2 mL',
  categoria: 'medicamento',
  unidad_base: 'ampolla',
  lote: 'L-24871',
  almacen_codigo: '01',
  almacen_nombre: 'Almacén central',
  almacen_tipo: 'general',
  cantidad: 120,
  sentido_efectivo: 'salida' as const,
  motivo: 'El lote venció el 30 de septiembre y permanece en el almacén central.',
  solicitante_id: '00000000-0000-0000-0000-000000000001',
  solicitante_nombre: 'Laura Gómez',
  fecha_solicitud: '2026-10-16T06:35:00+00:00',
  decisor_id: null,
  decisor_nombre: null,
  fecha_decision: null,
  observacion_decision: null,
  motivo_rechazo: null,
  documento_generado: null,
  saldo_actual: 120,
  fecha_vencimiento: '2026-09-30',
  minutos_espera: 180,
};

let contenedor: HTMLDivElement;
let raiz: Root;

function montar() {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  act(() => {
    raiz.render(
      <QueryClientProvider client={cliente}>
        <Aprobaciones />
      </QueryClientProvider>,
    );
  });
}

// Espera hasta que un fragmento de texto aparezca en la pantalla, o falla nombrando lo que si habia.
//
// POR QUE NO SE ESPERA UN NUMERO FIJO DE CICLOS. La primera version de esta prueba hacia dos
// `await Promise.resolve()` y fallaba una vez de cada dos o tres corridas: cuantos ciclos de
// microtarea necesita TanStack Query para pasar de "cargando" a "con datos" no es algo que la prueba
// pueda fijar, y una prueba que pasa a veces no sirve de nada -es la misma leccion que la
// restriccion 6 del banco de pruebas de base-. Aqui se espera por la CONDICION, con un tope: si el
// texto aparece, la prueba sigue de inmediato; si no aparece nunca, falla con el texto que si se
// dibujo, que es lo que hace falta para diagnosticar. No se afloja ninguna afirmacion: las de abajo
// se evaluan igual.
async function esperarTexto(fragmento: string, intentos = 50) {
  for (let i = 0; i < intentos; i += 1) {
    if ((contenedor.textContent ?? '').includes(fragmento)) {
      return;
    }
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 0));
    });
  }
  throw new Error(
    `La pantalla nunca mostro "${fragmento}". Texto dibujado: ${contenedor.textContent}`,
  );
}

beforeEach(() => {
  // React exige declarar el entorno como apto para act() cuando se usa fuera de una libreria de
  // pruebas de componentes. Mismo criterio que las pruebas de los disparadores de impresion.
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  listarPendientes.mockReset();
  listarDecididas.mockReset();
  listarPendientes.mockResolvedValue([PENDIENTE]);
  listarDecididas.mockResolvedValue([]);
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
});

afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
});

describe('Aprobaciones, visibilidad de la bandeja', () => {
  it('no se renderiza para un usuario sin el permiso solicitudes/decidir', async () => {
    permisoDecidir = false;
    montar();
    await act(async () => {
      await Promise.resolve();
    });

    const texto = contenedor.textContent ?? '';
    // Lo que SI se ve: el aviso de que la bandeja no le corresponde, y a donde ir.
    expect(texto).toContain('Acceso no permitido');
    expect(texto).toContain('bajas y ajustes');
    // Lo que NO se ve: ni la bandeja, ni el contenido de una solicitud ajena. Que no aparezca el
    // consecutivo ni el nombre de quien solicito es la afirmacion que de verdad importa: son los
    // datos que se filtrarian si alguien quitara la comprobacion.
    expect(texto).not.toContain('Pendientes de mi aprobación');
    expect(texto).not.toContain('SB-2026-000022');
    expect(texto).not.toContain('Laura Gómez');
    expect(contenedor.querySelector('table')).toBeNull();
    // Y no se consulta nada: las lecturas quedan inhabilitadas, de modo que una ruta escrita a mano
    // no dispara ni un viaje a la base.
    expect(listarPendientes).not.toHaveBeenCalled();
    expect(listarDecididas).not.toHaveBeenCalled();
  });

  // Control positivo. Sin el, la prueba anterior pasaria igual si la pantalla estuviera rota y no
  // mostrara nunca la bandeja.
  it('se renderiza con la solicitud pendiente para quien si puede decidir', async () => {
    permisoDecidir = true;
    montar();
    // Se espera por la aparicion de la fila, no por un numero de ciclos (ver esperarTexto).
    await esperarTexto('SB-2026-000022');

    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('Pendientes de mi aprobación');
    expect(texto).toContain('SB-2026-000022');
    expect(texto).toContain('Laura Gómez');
    expect(texto).toContain('Baja por vencimiento');
    // El tiempo en espera se escribe a partir de los minutos que entrego la BASE, no de una resta
    // contra el reloj del equipo (decision D10): 180 minutos son tres horas a cualquier hora.
    expect(texto).toContain('3 horas');
    expect(texto).not.toContain('Acceso no permitido');
    expect(listarPendientes).toHaveBeenCalled();
  });
});
