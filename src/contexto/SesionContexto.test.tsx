import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Pruebas de interfaz de la sesion (orden 18B): cambio obligatorio de contrasena en el primer
// ingreso y bloqueo por inactividad a nivel de contexto.
//
// QUE SE SUSTITUYE Y QUE NO. Solo el cliente de Supabase (src/api/cliente) y las lecturas del perfil
// y de los parametros, para que nada toque la red. Lo demas corre de verdad: ProveedorSesion,
// RutaProtegida, PantallaCambioContrasena, PantallaBloqueo, src/api/contrasena y src/api/sesion. Las
// afirmaciones son sobre lo que queda en el documento compuesto y sobre las llamadas que recibe el
// doble del cliente, no sobre el estado interno de React.
//
// LO QUE ESTAS PRUEBAS NO DEMUESTRAN. Que la base borre la marca solo si la contrasena cambio de
// verdad: eso lo demuestran las pruebas M18B-01 a M18B-08 del banco SQL. Aqui se prueba que la
// interfaz no ofrece el contenido mientras la base diga que hay un cambio pendiente. La barrera real
// es la base (CLAUDE.md, numeral 4).

const dobles = vi.hoisted(() => ({
  getSession: vi.fn(),
  signOut: vi.fn(),
  updateUser: vi.fn(),
  rpc: vi.fn(),
  obtenerParametros: vi.fn(),
}));

vi.mock('../api/cliente', () => ({
  configuracionPresente: true,
  cliente: {
    auth: {
      getSession: dobles.getSession,
      signOut: dobles.signOut,
      updateUser: dobles.updateUser,
    },
    rpc: dobles.rpc,
  },
}));

vi.mock('../api/perfil', async (importarOriginal) => ({
  ...(await importarOriginal<typeof import('../api/perfil')>()),
  obtenerPerfil: vi.fn(async (uid: string) => ({
    id: uid,
    correo: 'lider@prueba.medirix',
    nombre_completo: 'Líder de prueba',
    cargo: null,
    rol: 'lider_almacen',
    estado: 'activo',
    ultimo_ingreso: null,
    almacenes: [],
    permisos: [],
    esSuperadministrador: false,
  })),
}));

vi.mock('../api/parametros', async (importarOriginal) => ({
  ...(await importarOriginal<typeof import('../api/parametros')>()),
  obtenerParametros: dobles.obtenerParametros,
}));

vi.mock('../api/horaServidor', () => ({
  obtenerHoraServidor: vi.fn(async () => '2026-11-28T09:00:00+00:00'),
}));

vi.mock('../api/registrarIngreso', () => ({
  registrarIngreso: vi.fn(async () => undefined),
}));

const { ProveedorSesion } = await import('./SesionContexto');
const { default: RutaProtegida } = await import('../rutas/RutaProtegida');
const { default: Aplicacion } = await import('../componentes/estructura/Aplicacion');

const CONTENIDO = 'CONTENIDO PROTEGIDO DE LA APLICACION';
const TITULO_CAMBIO = 'Cambiar contraseña';

let contenedor: HTMLDivElement;
let raiz: Root;

// La base responde a las dos funciones del cambio de contrasena. `pendiente` es lo que devuelve
// cambio_contrasena_pendiente; `confirmar` es lo que devuelve confirmar_cambio_contrasena.
function prepararBase(
  pendiente: boolean,
  confirmar: { error: { message: string } | null } = { error: null },
) {
  dobles.rpc.mockImplementation(async (nombre: string) => {
    if (nombre === 'cambio_contrasena_pendiente') return { data: pendiente, error: null };
    if (nombre === 'confirmar_cambio_contrasena') return { data: null, ...confirmar };
    return { data: null, error: { message: `rpc inesperada: ${nombre}` } };
  });
}

function montar() {
  const clienteConsultas = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  act(() => {
    raiz.render(
      <QueryClientProvider client={clienteConsultas}>
        <ProveedorSesion>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route path="/ingreso" element={<div>PANTALLA DE INGRESO</div>} />
              <Route element={<RutaProtegida />}>
                <Route element={<Aplicacion />}>
                  <Route path="/" element={<div>{CONTENIDO}</div>} />
                </Route>
              </Route>
            </Routes>
          </MemoryRouter>
        </ProveedorSesion>
      </QueryClientProvider>,
    );
  });
}

// Deja correr las microtareas y los temporizadores de 0 ms que la carga de la sesion necesita.
async function asentar(vueltas = 6) {
  for (let i = 0; i < vueltas; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function esperarTexto(fragmento: string, intentos = 60) {
  for (let i = 0; i < intentos; i += 1) {
    if (document.body.textContent?.includes(fragmento)) return;
    await asentar(1);
  }
  throw new Error(
    `No apareció «${fragmento}». Texto presente: ${(document.body.textContent ?? '').slice(0, 300)}`,
  );
}

function texto(): string {
  return document.body.textContent ?? '';
}

function escribir(id: string, valor: string) {
  const campo = document.getElementById(id) as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value',
  )!.set!;
  act(() => {
    setter.call(campo, valor);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function enviarFormulario() {
  const boton = [
    ...document.querySelectorAll('button[type="submit"]'),
  ][0] as HTMLButtonElement;
  await act(async () => {
    boton.click();
  });
  await asentar();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  dobles.getSession.mockReset();
  dobles.signOut.mockReset();
  dobles.updateUser.mockReset();
  dobles.rpc.mockReset();
  dobles.obtenerParametros.mockReset();
  dobles.getSession.mockResolvedValue({
    data: { session: { user: { id: '11111111-1111-1111-1111-111111111111' } } },
  });
  dobles.signOut.mockResolvedValue({ error: null });
  dobles.updateUser.mockResolvedValue({ data: {}, error: null });
  dobles.obtenerParametros.mockResolvedValue({ minutos_bloqueo_sesion: '15' });
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
});

afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
  vi.useRealTimers();
});

describe('Cambio obligatorio de contraseña en el primer ingreso', () => {
  it('con la marca puesta muestra la pantalla de cambio y no el contenido protegido', async () => {
    prepararBase(true);
    montar();
    await esperarTexto(TITULO_CAMBIO);

    expect(texto()).toContain('Primer ingreso');
    expect(texto()).not.toContain(CONTENIDO);
    expect(document.getElementById('contrasena-nueva')).not.toBeNull();
    expect(dobles.rpc).toHaveBeenCalledWith('cambio_contrasena_pendiente');
  });

  it('con la marca en falso entra directo al contenido, sin pantalla de cambio', async () => {
    prepararBase(false);
    montar();
    await esperarTexto(CONTENIDO);

    expect(texto()).not.toContain('Primer ingreso');
    expect(document.getElementById('contrasena-nueva')).toBeNull();
  });

  it('con contraseñas que no coinciden no llama al servicio de autenticación ni a la base', async () => {
    prepararBase(true);
    montar();
    await esperarTexto(TITULO_CAMBIO);

    escribir('contrasena-nueva', 'ClaveNueva-2026!');
    escribir('contrasena-confirmacion', 'OtraClave-2026!');
    await enviarFormulario();

    expect(dobles.updateUser).not.toHaveBeenCalled();
    expect(dobles.rpc).not.toHaveBeenCalledWith('confirmar_cambio_contrasena');
    expect(texto()).toContain('Las contraseñas no coinciden.');
    expect(texto()).toContain(
      'Escriba la contraseña nueva y repítala igual en la confirmación.',
    );
    expect(texto()).not.toContain(CONTENIDO);
  });

  it('un cambio exitoso llama a updateUser, luego a confirmar_cambio_contrasena y deja pasar', async () => {
    prepararBase(true);
    montar();
    await esperarTexto(TITULO_CAMBIO);

    escribir('contrasena-nueva', 'ClaveNueva-2026!');
    escribir('contrasena-confirmacion', 'ClaveNueva-2026!');
    await enviarFormulario();
    await esperarTexto(CONTENIDO);

    expect(dobles.updateUser).toHaveBeenCalledTimes(1);
    expect(dobles.updateUser).toHaveBeenCalledWith({ password: 'ClaveNueva-2026!' });
    expect(dobles.rpc).toHaveBeenCalledWith('confirmar_cambio_contrasena');
    const ordenUpdate = dobles.updateUser.mock.invocationCallOrder[0];
    const llamadaConfirmar = dobles.rpc.mock.calls.findIndex(
      (c) => c[0] === 'confirmar_cambio_contrasena',
    );
    const ordenConfirmar = dobles.rpc.mock.invocationCallOrder[llamadaConfirmar];
    expect(ordenUpdate!).toBeLessThan(ordenConfirmar!);
    expect(texto()).not.toContain(TITULO_CAMBIO);
    expect(document.getElementById('contrasena-nueva')).toBeNull();
  });

  it('un rechazo same_password se muestra traducido y no deja pasar ni confirma', async () => {
    prepararBase(true);
    dobles.updateUser.mockResolvedValue({
      data: null,
      error: {
        code: 'same_password',
        message: 'New password should be different from the old password.',
      },
    });
    montar();
    await esperarTexto(TITULO_CAMBIO);

    escribir('contrasena-nueva', 'ClaveInicial-1');
    escribir('contrasena-confirmacion', 'ClaveInicial-1');
    await enviarFormulario();

    expect(texto()).toContain('La contraseña nueva debe ser distinta de la inicial.');
    expect(texto()).not.toContain('New password should be different');
    expect(dobles.rpc).not.toHaveBeenCalledWith('confirmar_cambio_contrasena');
    expect(texto()).not.toContain(CONTENIDO);
    expect(texto()).toContain(TITULO_CAMBIO);
  });

  it('si la base rechaza la confirmación, la pantalla sigue y muestra el mensaje de la base', async () => {
    prepararBase(true, {
      error: { message: 'La contrasena no ha cambiado. Escriba una contrasena nueva.' },
    });
    montar();
    await esperarTexto(TITULO_CAMBIO);

    escribir('contrasena-nueva', 'ClaveNueva-2026!');
    escribir('contrasena-confirmacion', 'ClaveNueva-2026!');
    await enviarFormulario();

    expect(dobles.updateUser).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('La contrasena no ha cambiado.');
    expect(texto()).not.toContain(CONTENIDO);
  });
});

describe('Bloqueo por inactividad a nivel de contexto', () => {
  it('con minutos_bloqueo_sesion = 1 cierra la sesión y muestra la pantalla bloqueada al cumplirse el minuto', async () => {
    vi.useFakeTimers();
    dobles.obtenerParametros.mockResolvedValue({ minutos_bloqueo_sesion: '1' });
    prepararBase(false);
    montar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    await asentar();

    expect(texto()).toContain(CONTENIDO);
    expect(texto()).not.toContain('Sesión bloqueada');

    // A los 59 segundos todavía no ha ocurrido nada.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_000);
    });
    expect(dobles.signOut).not.toHaveBeenCalled();
    expect(texto()).toContain(CONTENIDO);

    // Al cumplirse el minuto se cierra la sesión en el servicio y se bloquea la pantalla.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    await asentar();

    expect(dobles.signOut).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('Sesión bloqueada');
    expect(texto()).toContain('1 minuto de inactividad');
    expect(texto()).not.toContain(CONTENIDO);
  });

  it('la actividad del usuario reinicia la cuenta y evita el bloqueo', async () => {
    vi.useFakeTimers();
    dobles.obtenerParametros.mockResolvedValue({ minutos_bloqueo_sesion: '1' });
    prepararBase(false);
    montar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    await asentar();
    expect(texto()).toContain(CONTENIDO);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(50_000);
    });
    act(() => {
      window.dispatchEvent(new Event('keydown'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50_000);
    });

    expect(dobles.signOut).not.toHaveBeenCalled();
    expect(texto()).toContain(CONTENIDO);
    expect(texto()).not.toContain('Sesión bloqueada');
  });

  it('también bloquea a quien está en la pantalla de cambio de contraseña', async () => {
    vi.useFakeTimers();
    dobles.obtenerParametros.mockResolvedValue({ minutos_bloqueo_sesion: '1' });
    prepararBase(true);
    montar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    await asentar();
    expect(texto()).toContain(TITULO_CAMBIO);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });
    await asentar();

    expect(dobles.signOut).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('Sesión bloqueada');
    expect(texto()).not.toContain(TITULO_CAMBIO);
  });
});
