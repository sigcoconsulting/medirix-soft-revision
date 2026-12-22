import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LineaToma, TomaListado } from '../../api/toma';
import type { ConfiguracionInstitucion } from '../../api/configuracion';

// Prueba de interfaz del disparador de la hoja de conteo impresa (Paso 15, M10).
//
// POR QUE EXISTE. La restriccion 1 de documentos impresos de CLAUDE.md dice que todo documento nuevo
// debe esperar las caras tipograficas que usa ANTES de llamar a imprimir, y que el incumplimiento no
// se ve en el DOM: el texto SI esta en el documento y lo que falta es el glifo. Eso costo un acta de
// recepcion impresa sin UNA SOLA palabra en negrita el 2026-11-02, con sus diecinueve pruebas en
// verde. La auditoria del Paso 15 senalo que la hoja de conteo cumplia la restriccion EN EL CODIGO
// pero no tenia prueba que lo vigilara, igual que el acta de entrega. Esta es esa prueba.
//
// QUE VIGILA, en una frase: que window.print NO se llame mientras las caras no hayan llegado, y que
// se llame UNA SOLA VEZ cuando llegan, incluso en StrictMode, que ejecuta el efecto dos veces
// (montar, limpiar, montar) y es donde el disparador de la orden de pedido ya fallo una vez.
//
// Las capas de datos se sustituyen por dobles: la prueba no toca la red ni el cliente de Supabase.

const CONFIG: ConfiguracionInstitucion = {
  id: 1,
  razon_social: 'IPS EJEMPLO SALUD',
  tipo_identificacion: 'NIT',
  numero_identificacion: '900123456',
  direccion: 'Calle 10 # 20-30',
  ciudad: 'Ibagué',
  telefono: '(608) 2600000',
  correo: 'contacto@ipsejemplo.co',
  sigla_institucional: 'LV',
  // Sin logotipo: la consulta del logo queda inhabilitada y no hace falta cachearla.
  logotipo_version_id: null,
  firmante_responsable_tecnico_id: null,
  firmante_lider_biomedico_id: null,
};

vi.mock('../../api/configuracion', () => ({
  obtenerConfiguracion: vi.fn(async () => CONFIG),
  obtenerContenidoLogotipo: vi.fn(),
}));

vi.mock('../../api/horaServidor', () => ({
  obtenerHoraServidor: vi.fn(async () => '2026-11-18T07:35:00-05:00'),
}));

vi.mock('../../api/parametros', () => ({
  obtenerParametros: vi.fn(async () => ({})),
  zonaHoraria: () => 'America/Bogota',
}));

vi.mock('../../contexto/SesionContexto', () => ({
  useSesion: () => ({ parametros: { zona_horaria: 'America/Bogota' } }),
}));

const { default: DisparadorImpresionHojaConteo } =
  await import('./DisparadorImpresionHojaConteo');

const TOMA: TomaListado = {
  id: 7,
  almacen_codigo: '01',
  almacen_nombre: 'Almacén central',
  almacen_tipo: 'general',
  nombre: 'Arqueo trimestral',
  estado: 'en_conteo',
  fecha_inicio: '2026-11-18T07:30:00-05:00',
  fecha_cierre: null,
  responsable_id: 'u-1',
  responsable_nombre: 'Andrés Torres',
  grabada_por: null,
  grabada_por_nombre: null,
  cancelada_en: null,
  cancelada_por: null,
  cancelada_por_nombre: null,
  motivo_cancelacion: null,
  marca_kardex: 1200,
  documento_consecutivo: null,
  lineas_total: 1,
  lineas_pendientes: 1,
  lineas_sin_diferencia: 0,
  lineas_faltante: 0,
  lineas_sobrante: 0,
  lineas_desactualizadas: 0,
  lineas_ajuste_distinto: 0,
  unidades_netas: 0,
  unidades_ajuste: 0,
};

const LINEAS: LineaToma[] = [
  {
    id: 101,
    toma_id: 7,
    almacen_codigo: '01',
    toma_estado: 'en_conteo',
    producto_codigo: 'PR-000088',
    producto_descripcion: 'Acetaminofén 500 mg tableta',
    categoria: 'medicamento',
    unidad_base: 'tableta',
    lote: 'DEMO-A1',
    fecha_vencimiento: '2028-06-30',
    saldo_teorico: 200,
    conteo_fisico: null,
    diferencia: null,
    ajuste_aplicado: null,
    contado_por: null,
    contado_por_nombre: null,
    contado_en: null,
    marca_kardex_linea: null,
    saldo_actual: 200,
    diferencia_calculada: null,
    clasificacion: 'pendiente',
    ajuste_previsto: null,
    ajuste_difiere: false,
    desactualizada: false,
  },
];

// Suplanta el conjunto de caras tipograficas por uno gobernable, y declara el token --fuente por el
// mismo camino por el que lo lee la pieza. jsdom no descarga fuentes, de modo que sin esto la espera
// resolveria de inmediato por falta de soporte y la prueba no observaria nada. Es el mismo doble que
// usa la prueba del disparador de la orden de pedido.
function suplantarCarasPendientes() {
  document.documentElement.style.setProperty('--fuente', "'Inter', sans-serif");
  const pedidas: string[] = [];
  let hacerLlegar: () => void = () => {};
  const pendiente = new Promise<unknown>((resolver) => {
    hacerLlegar = () => resolver([]);
  });
  const anterior = Object.getOwnPropertyDescriptor(document, 'fonts');
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: {
      load: (cara: string) => {
        pedidas.push(cara);
        return pendiente;
      },
    },
  });
  const restaurar = () => {
    document.documentElement.style.removeProperty('--fuente');
    if (anterior) {
      Object.defineProperty(document, 'fonts', anterior);
    } else {
      delete (document as unknown as { fonts?: unknown }).fonts;
    }
  };
  return { pedidas, hacerLlegar, restaurar };
}

function montar(alTerminar = vi.fn()) {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  const raiz = createRoot(contenedor);
  act(() => {
    raiz.render(
      <StrictMode>
        <QueryClientProvider client={cliente}>
          <DisparadorImpresionHojaConteo
            toma={TOMA}
            lineas={LINEAS}
            alTerminar={alTerminar}
          />
        </QueryClientProvider>
      </StrictMode>,
    );
  });
  return { raiz, contenedor, alTerminar };
}

async function dejarCorrer(ciclos = 12) {
  for (let i = 0; i < ciclos; i += 1) {
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 1));
    });
  }
}

describe('DisparadorImpresionHojaConteo', () => {
  let raices: Root[] = [];
  let restaurarCaras: () => void = () => {};

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    // window.print no esta implementado en jsdom: se reemplaza por un espia.
    window.print = vi.fn();
    document.body.className = '';
  });

  afterEach(() => {
    for (const raiz of raices) {
      act(() => raiz.unmount());
    }
    raices = [];
    restaurarCaras();
    restaurarCaras = () => {};
    document.body.className = '';
    vi.restoreAllMocks();
  });

  it('NO imprime mientras las caras tipograficas no hayan llegado', async () => {
    // ES LA AFIRMACION CENTRAL. Si el disparador llamara a window.print sin esperar, el papel
    // saldria con el texto en negrita en BLANCO, y ninguna prueba del documento lo veria porque el
    // texto si esta en el DOM.
    const caras = suplantarCarasPendientes();
    restaurarCaras = caras.restaurar;
    const { raiz } = montar();
    raices.push(raiz);

    await dejarCorrer();

    expect(window.print).not.toHaveBeenCalled();
    // Y sin embargo ya pidio las caras: la espera esta en marcha, no es que no haga nada.
    expect(caras.pedidas.length).toBeGreaterThan(0);
  });

  it('pide los cuatro pesos que usan los documentos', async () => {
    const caras = suplantarCarasPendientes();
    restaurarCaras = caras.restaurar;
    const { raiz } = montar();
    raices.push(raiz);

    await dejarCorrer();

    for (const peso of ['400', '500', '600', '700']) {
      expect(caras.pedidas.some((c) => c.startsWith(peso))).toBe(true);
    }
  });

  it('imprime una sola vez cuando las caras llegan, incluso en StrictMode', async () => {
    // StrictMode ejecuta el efecto dos veces (montar, limpiar, montar). Es el escenario en el que el
    // disparador de la orden de pedido dejo de imprimir una vez, y por eso se reproduce aqui.
    const caras = suplantarCarasPendientes();
    restaurarCaras = caras.restaurar;
    const { raiz } = montar();
    raices.push(raiz);

    await dejarCorrer();
    expect(window.print).not.toHaveBeenCalled();

    await act(async () => {
      caras.hacerLlegar();
      await Promise.resolve();
    });
    await dejarCorrer();

    expect(window.print).toHaveBeenCalledTimes(1);
  });

  it('monta la hoja en el portal con el modo de impresion de documento activo', async () => {
    const caras = suplantarCarasPendientes();
    restaurarCaras = caras.restaurar;
    const { raiz } = montar();
    raices.push(raiz);

    await dejarCorrer();

    // El documento vive en un portal al body, dentro de .documento-impresion, y el body lleva la
    // clase que la hoja de impresion usa para ocultar todo lo demas.
    const portal = document.body.querySelector('.documento-impresion .doc-conteo');
    expect(portal).not.toBeNull();
    expect(portal?.textContent).toContain('HOJA DE CONTEO DE INVENTARIO FÍSICO');
    expect(portal?.textContent).toContain('Acetaminofén 500 mg tableta');
    expect(document.body.classList.contains('imprimiendo-documento')).toBe(true);
    // Y el atributo que pone html, body y el contenedor del portal en el MISMO contexto de
    // pagina que el documento (Paso 17A). Sin el, la hoja de impresion no puede evitar el
    // salto al contexto por omision, que es lo que producia la hoja final en blanco.
    expect(document.documentElement.getAttribute('data-papel')).toBe('conteo');
  });

  it('imprime la fecha de inicio resuelta en la zona de la institucion', async () => {
    // La toma empieza a las 07:30 de Colombia; el dia institucional es el 18. Que la hoja no recorte
    // la marca de tiempo es lo que impide imprimir el dia siguiente cuando la base entrega la marca
    // en el calendario de Greenwich (asunto P42 sobre papel).
    const caras = suplantarCarasPendientes();
    restaurarCaras = caras.restaurar;
    const { raiz } = montar();
    raices.push(raiz);

    await dejarCorrer();

    const portal = document.body.querySelector('.documento-impresion .doc-conteo');
    expect(portal?.textContent).toContain('Fecha de inicio: 18/11/2026');
  });
});
