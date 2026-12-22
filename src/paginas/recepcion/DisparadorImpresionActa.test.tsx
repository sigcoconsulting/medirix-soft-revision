import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DisparadorImpresionActa from './DisparadorImpresionActa';
import type { RecepcionDetalle } from '../../api/recepcion';
import type { ConfiguracionInstitucion } from '../../api/configuracion';

// Prueba de interfaz del disparador del acta de recepcion impresa (Paso 10, M05).
//
// POR QUE EXISTE. Replica la cobertura que el Paso 9 tuvo que agregar tras un defecto real: con los
// datos ya en memoria, React en StrictMode ejecuta el efecto dos veces (montar, limpiar, montar) y
// la limpieza cancela el temporizador que llama a window.print; si la marca "ya imprimio" se
// encendiera al entrar al efecto, la segunda corrida saldria sin reprogramar la impresion y el boton
// no haria nada, sin dejar rastro en consola. Aqui la marca se enciende DENTRO del temporizador, y
// esta prueba falla si esa decision se revierte.
//
// Importa de verdad: el acta se firma de puno y letra sobre el impreso (CLAUDE.md numeral 7). Un
// boton Imprimir que no abre el dialogo deja el tramite de recepcion sin su soporte documental.
//
// Como el disparador es el unico camino de impresion del modulo -el boton de la fila del listado y
// el de la ficha de detalle montan este mismo componente-, probarlo cubre ambos.
//
// SEGUNDA RAZON, AGREGADA EL 2026-11-02. La ultima prueba de este banco vigila el defecto que mando
// al papel un acta sin UNA SOLA palabra en negrita: el documento se compone oculto, el navegador no
// pide sus caras tipograficas hasta el instante de imprimir y window.print calcula el diseno de
// forma sincrona, de modo que la descarga no cabe dentro de esa llamada. La correccion es esperar
// las caras ANTES de llamar a imprimir; esa prueba falla si el disparador vuelve a imprimir sin
// esperarlas. El porque completo esta en src/documentos/esperarFuentes.ts.

const CONSECUTIVO = '2026-LV-000148';

const CONFIG: ConfiguracionInstitucion = {
  id: 1,
  razon_social: 'IPS Ficticia de Pruebas MEDIRIX S.A.S.',
  tipo_identificacion: 'NIT',
  numero_identificacion: '900999999',
  direccion: 'Calle Ejemplo 00-00',
  ciudad: 'Ciudad Demostración',
  telefono: '600 000 0000',
  correo: 'contacto@ips-ficticia.example',
  sigla_institucional: 'LV',
  // Sin logotipo: la consulta del logo queda inhabilitada y no hace falta cachearla.
  logotipo_version_id: null,
  firmante_responsable_tecnico_id: null,
  firmante_lider_biomedico_id: null,
};

// Acta con una linea no conforme en la verificacion tecnica y un dispositivo medico de clase IIa,
// de modo que el documento producido ejercita de paso el recuadro de observaciones derivado y el
// bloque de firma del lider biomedico.
const ACTA: RecepcionDetalle = {
  consecutivo: CONSECUTIVO,
  fecha_documento: '2026-10-16',
  fecha_registro: '2026-10-16T14:42:00.000Z',
  numero_factura: 'FV-8821',
  numero_remision: 'REM-4410',
  fecha_remision: '2026-10-14',
  orden_pedido_ref: 'OP-2026-000091',
  almacen_destino: '01',
  almacen_destino_nombre: 'Almacén central',
  estado: 'cerrada',
  no_conformidad: 'tecnica',
  total_solicitado: 4,
  total_recibido: 4,
  proveedor: {
    id: 'prov-1',
    razon_social: 'Distribuidora Ficticia Alfa S.A.S.',
    tipo_identificacion: 'NIT',
    numero_identificacion: '900100001',
    digito_verificacion: '7',
    direccion: 'Calle Falsa 123',
    ciudad: 'Bogotá D.C.',
    telefono: '601 555 0101',
    correo: 'contacto@alfa-ficticia.example',
    estado_vigencia: 'aprobado',
    es_interno: false,
  },
  responsable_nombre: 'Laura Gómez',
  responsable_cargo: 'Auxiliar de almacén',
  firmantes: [
    {
      rol: 'responsable_tecnico',
      nombre: 'Sofía Marcela Cárdenas',
      cargo: 'Bacterióloga, responsable técnico',
      designado: true,
    },
    {
      rol: 'lider_biomedico',
      nombre: 'Julián Restrepo Montoya',
      cargo: 'Líder biomédico',
      designado: true,
    },
  ],
  lineas: [
    {
      numero_linea: 1,
      producto_codigo: 'PR-000005',
      descripcion: 'Lector de glucometría portátil',
      categoria: 'dispositivo_medico',
      presentacion: 'Unidad',
      unidad_base: 'Unidad',
      clase_riesgo: 'IIa',
      marca: 'AccuLab',
      fabricante: 'AccuLab Diagnostics',
      lote: 'GL-6620',
      fecha_fabricacion: '2026-02-12',
      fecha_vencimiento: null,
      registro_sanitario_id: 9,
      registro_sanitario_numero: 'INVIMA 2019DM-0008877',
      registro_sanitario_estado: 'vigente',
      registro_sanitario_vence: '2029-02-12',
      cantidad_solicitada: 4,
      cantidad_recibida: 4,
      cumple_administrativa: true,
      cumple_tecnica: false,
      almacen_destino: '03',
      almacen_destino_nombre: 'Cuarentena',
      observaciones: 'Carcasa fisurada en dos unidades.',
      condicion_conservacion: 'ambiente_menor_25',
    },
  ],
};

// Monta el disparador en StrictMode con un cliente de consultas cuyo cache ya trae el acta y la
// configuracion (staleTime infinito para que no se dispare ninguna consulta de red). Asi se
// reproduce el escenario del defecto: los datos estan listos en el primer montaje.
function montarConDatosEnCache() {
  const clienteConsultas = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false, gcTime: Infinity } },
  });
  clienteConsultas.setQueryData(['recepcion', CONSECUTIVO], ACTA);
  clienteConsultas.setQueryData(['configuracion'], CONFIG);

  const contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  const raiz = createRoot(contenedor);
  const alTerminar = vi.fn();

  act(() => {
    raiz.render(
      <StrictMode>
        <QueryClientProvider client={clienteConsultas}>
          <DisparadorImpresionActa consecutivo={CONSECUTIVO} alTerminar={alTerminar} />
        </QueryClientProvider>
      </StrictMode>,
    );
  });

  return { raiz, contenedor, alTerminar };
}

// Suplanta el conjunto de caras tipograficas del documento por uno gobernable, y declara el token
// --fuente por el mismo camino por el que lo lee la pieza. Devuelve la lista de caras pedidas, el
// gatillo que las hace llegar y la restauracion del entorno. jsdom no descarga fuentes, de modo que
// sin esto la espera resolveria de inmediato por falta de soporte y la prueba no observaria nada.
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

describe('DisparadorImpresionActa', () => {
  let raices: Root[] = [];

  beforeEach(() => {
    // React exige declarar el entorno como apto para act() cuando se usa fuera de una libreria de
    // pruebas de componentes.
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    // window.print no esta implementado en jsdom: se reemplaza por un espia para observar la llamada.
    window.print = vi.fn();
    document.body.className = '';
  });

  afterEach(() => {
    for (const raiz of raices) {
      act(() => raiz.unmount());
    }
    raices = [];
    document.body.className = '';
    vi.restoreAllMocks();
  });

  it('con los datos en memoria, produce el acta y abre la impresion una sola vez', async () => {
    const { raiz } = montarConDatosEnCache();
    raices.push(raiz);

    // El documento se monta por portal en el body y debe contener el acta ya resuelta.
    expect(document.body.querySelector('.documento-impresion')).not.toBeNull();
    expect(document.body.textContent).toContain(
      'ACTA DE RECEPCIÓN TÉCNICA Y ADMINISTRATIVA',
    );
    expect(document.body.textContent).toContain(CONSECUTIVO);
    // La factura, que toda recepcion exige sin excepcion (regla innegociable 2).
    expect(document.body.textContent).toContain('FV-8821');
    // La constancia derivada de la linea que no cumple la tecnica y su destino en cuarentena.
    expect(document.body.textContent).toContain('no cumple la verificación técnica');
    expect(document.body.textContent).toContain('03 Cuarentena');
    // El bloque de firma biomedico, incluido por los datos de la linea y no por una marca manual.
    expect(document.body.textContent).toContain(
      'Recepción técnica, tecnología biomédica',
    );

    // La impresion se dispara tras el respiro de 60 ms. Se deja pasar el tiempo real bajo act para
    // que el temporizador corra. Si la marca "ya imprimio" volviera a encenderse al entrar al
    // efecto, StrictMode cancelaria la impresion y este conteo quedaria en cero.
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 150));
    });
    expect(window.print).toHaveBeenCalledTimes(1);

    // Mientras se imprime, el body lleva la marca que la hoja de impresion exige para mostrar solo
    // el documento (y evitar la primera pagina en blanco).
    expect(document.body.classList.contains('imprimiendo-documento')).toBe(true);
    // Y el atributo que pone html, body y el contenedor del portal en el MISMO contexto de
    // pagina que el documento (Paso 17A). Sin el, la hoja de impresion no puede evitar el
    // salto al contexto por omision, que es lo que producia la hoja final en blanco.
    expect(document.documentElement.getAttribute('data-papel')).toBe('acta');

    // Guard contra una regresion simetrica: el acta no debe quedar duplicada en el body.
    expect(document.body.querySelectorAll('.documento-impresion')).toHaveLength(1);
  });

  // Un acta que la RLS no deja leer, o que no existe, no debe dejar la pantalla colgada esperando
  // un dialogo de impresion que nunca se abrira: el flujo se cancela avisando a quien lo monto.
  it('cancela el flujo sin imprimir cuando el acta no se puede leer', async () => {
    const clienteConsultas = new QueryClient({
      defaultOptions: {
        queries: { staleTime: Infinity, retry: false, gcTime: Infinity },
      },
    });
    clienteConsultas.setQueryData(['recepcion', CONSECUTIVO], null);
    clienteConsultas.setQueryData(['configuracion'], CONFIG);

    const contenedor = document.createElement('div');
    document.body.appendChild(contenedor);
    const raiz = createRoot(contenedor);
    raices.push(raiz);
    const alTerminar = vi.fn();

    act(() => {
      raiz.render(
        <StrictMode>
          <QueryClientProvider client={clienteConsultas}>
            <DisparadorImpresionActa consecutivo={CONSECUTIVO} alTerminar={alTerminar} />
          </QueryClientProvider>
        </StrictMode>,
      );
    });

    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 150));
    });

    expect(alTerminar).toHaveBeenCalled();
    expect(window.print).not.toHaveBeenCalled();
    expect(document.body.querySelector('.documento-impresion')).toBeNull();
  });

  // ESTA ES LA PRUEBA QUE SI HABRIA DETECTADO EL DEFECTO DEL 2026-11-02: el acta salio impresa sin
  // una sola palabra en negrita porque el documento se compone oculto -.documento-impresion es
  // display:none en pantalla, y un subarbol oculto no genera cajas-, de modo que el navegador nunca
  // pidio la cara de peso 700. Al destapar el documento para imprimir la necesitaba por primera
  // vez, pero window.print calcula el diseno de forma SINCRONA y la descarga no cabe en esa
  // llamada. Las diecinueve pruebas del acta pasaron en verde porque el texto SI estaba en el
  // documento: lo que faltaba era el glifo.
  //
  // Lo que se vigila aqui es la decision de esperar las caras ANTES de imprimir. Si alguien
  // restituye el window.print() desnudo dentro del temporizador, la impresion ocurriria con las
  // caras todavia pendientes y el primer expect de abajo falla.
  it('no abre la impresion mientras una cara tipografica sigue pendiente, y la abre cuando llega', async () => {
    const caras = suplantarCarasPendientes();
    try {
      const { raiz } = montarConDatosEnCache();
      raices.push(raiz);

      // Se deja correr mucho mas que el respiro de 60 ms del temporizador, y bastante menos que el
      // tope de espera de las caras: el temporizador ya disparo y la espera esta en curso.
      await act(async () => {
        await new Promise((resolver) => setTimeout(resolver, 150));
      });

      // El peso 700 es el que se fue en blanco al papel: se exige que se haya pedido.
      expect(caras.pedidas.some((cara) => cara.startsWith('700 '))).toBe(true);
      // Y mientras no llegue, el acta NO se manda al papel.
      expect(window.print).not.toHaveBeenCalled();

      // Llegan las caras: ahora si se imprime, y una sola vez.
      caras.hacerLlegar();
      await act(async () => {
        await new Promise((resolver) => setTimeout(resolver, 0));
      });
      expect(window.print).toHaveBeenCalledTimes(1);
    } finally {
      caras.restaurar();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// PASO 16: ADVERTENCIA DE FIRMANTE NO DESIGNADO (decision D1).
// ---------------------------------------------------------------------------------------------
// Montaje con un acta propia de cada prueba: los firmantes se reciben por parametro. Mismo patron
// que montarConDatosEnCache: cache con staleTime infinito, StrictMode y window.print espiado.
function montarConActa(acta: RecepcionDetalle) {
  const clienteConsultas = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false, gcTime: Infinity } },
  });
  clienteConsultas.setQueryData(['recepcion', CONSECUTIVO], acta);
  clienteConsultas.setQueryData(['configuracion'], CONFIG);
  const contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  const raiz = createRoot(contenedor);
  const alTerminar = vi.fn();
  act(() => {
    raiz.render(
      <StrictMode>
        <QueryClientProvider client={clienteConsultas}>
          <DisparadorImpresionActa consecutivo={CONSECUTIVO} alTerminar={alTerminar} />
        </QueryClientProvider>
      </StrictMode>,
    );
  });
  return { raiz, alTerminar };
}

const AUXILIAR = {
  rol: 'auxiliar_registro' as const,
  nombre: 'Laura Gómez',
  cargo: 'Auxiliar de almacén',
  designado: true,
};

// Acta con el responsable tecnico SIN designar (nombre vacio, como lo devuelve la base) y el lider
// biomedico designado.
const ACTA_SIN_DESIGNAR: RecepcionDetalle = {
  ...ACTA,
  firmantes: [
    AUXILIAR,
    { rol: 'responsable_tecnico', nombre: '', cargo: '', designado: false },
    {
      rol: 'lider_biomedico',
      nombre: 'Julián Restrepo Montoya',
      cargo: 'Líder biomédico',
      designado: true,
    },
  ],
};

const ACTA_DESIGNADA: RecepcionDetalle = {
  ...ACTA,
  firmantes: [
    AUXILIAR,
    {
      rol: 'responsable_tecnico',
      nombre: 'Sofía Marcela Cárdenas',
      cargo: 'Bacterióloga, responsable técnico',
      designado: true,
    },
    {
      rol: 'lider_biomedico',
      nombre: 'Julián Restrepo Montoya',
      cargo: 'Líder biomédico',
      designado: true,
    },
  ],
};

function botonPorTexto(texto: string): HTMLButtonElement | undefined {
  return [...document.body.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === texto,
  );
}

async function esperar(ms: number) {
  await act(async () => {
    await new Promise((resolver) => setTimeout(resolver, ms));
  });
}

describe('DisparadorImpresionActa, firmante no designado (Paso 16)', () => {
  let raices: Root[] = [];

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    window.print = vi.fn();
    document.body.className = '';
  });

  afterEach(() => {
    for (const raiz of raices) {
      act(() => raiz.unmount());
    }
    raices = [];
    document.body.innerHTML = '';
    document.body.className = '';
    vi.restoreAllMocks();
  });

  // Regla de la decision D1: un acta que saldria con una linea de firma en blanco no se imprime en
  // silencio. Se advierte primero, y mientras no se confirme NO se llama a window.print.
  it('con un firmante sin designar muestra el modal y no llama a window.print', async () => {
    const { raiz } = montarConActa(ACTA_SIN_DESIGNAR);
    raices.push(raiz);
    await esperar(200);

    expect(document.body.textContent).toContain('Falta un firmante designado');
    expect(botonPorTexto('Cancelar')).toBeDefined();
    expect(botonPorTexto('Imprimir de todos modos')).toBeDefined();
    expect(window.print).not.toHaveBeenCalled();
    // El documento tampoco se monta mientras la advertencia sigue abierta.
    expect(document.body.querySelector('.documento-impresion')).toBeNull();
  });

  // Regla de la decision D1: la advertencia NO es una barrera. Quien la acepta imprime el acta.
  it('al pulsar Imprimir de todos modos continua el flujo y si imprime', async () => {
    const { raiz } = montarConActa(ACTA_SIN_DESIGNAR);
    raices.push(raiz);
    await esperar(100);
    expect(window.print).not.toHaveBeenCalled();

    act(() => {
      botonPorTexto('Imprimir de todos modos')?.click();
    });
    await esperar(200);

    expect(window.print).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('Falta un firmante designado');
    expect(document.body.querySelector('.documento-impresion')).not.toBeNull();
  });

  // Regla de la decision D1: Cancelar cierra el flujo sin imprimir y avisa a quien lo monto.
  it('al pulsar Cancelar termina el flujo sin imprimir', async () => {
    const { raiz, alTerminar } = montarConActa(ACTA_SIN_DESIGNAR);
    raices.push(raiz);
    await esperar(100);

    act(() => {
      botonPorTexto('Cancelar')?.click();
    });
    await esperar(200);

    expect(alTerminar).toHaveBeenCalled();
    expect(window.print).not.toHaveBeenCalled();
  });

  // Regla de la decision D1: con los dos firmantes designados no hay nada que advertir, de modo
  // que no aparece modal alguno y el acta se imprime directo.
  it('con los dos firmantes designados no muestra modal y imprime directo', async () => {
    const { raiz } = montarConActa(ACTA_DESIGNADA);
    raices.push(raiz);
    await esperar(200);

    expect(document.body.textContent).not.toContain('Falta un firmante designado');
    expect(botonPorTexto('Imprimir de todos modos')).toBeUndefined();
    expect(window.print).toHaveBeenCalledTimes(1);
  });
});
