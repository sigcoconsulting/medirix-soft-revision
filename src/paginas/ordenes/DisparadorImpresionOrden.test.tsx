import { StrictMode, act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DisparadorImpresionOrden } from './Ordenes';
import type { OrdenDetalle } from '../../api/ordenes';
import type { ConfiguracionInstitucion } from '../../api/configuracion';

// Prueba de interfaz del disparador del documento impreso de la orden de pedido (Paso 9, M04).
//
// POR QUE EXISTE ESTA PRUEBA. El boton Imprimir de la fila del listado dejaba de abrir el documento
// cuando los datos de la orden ya estaban en memoria (por ejemplo tras haber abierto antes el
// detalle, que cachea la orden, la configuracion y el proveedor). No emitia consulta, no abria el
// cuadro de impresion y no dejaba rastro en consola: un manejador que terminaba sin efecto. La causa
// era que, con los datos ya listos al montar, React en StrictMode ejecuta el efecto dos veces
// (montar, limpiar, montar); la limpieza cancelaba el temporizador que llama a window.print y la
// marca "ya imprimio", encendida al entrar al efecto, hacia que la segunda corrida saliera sin
// reprogramar la impresion. Un boton que no hace nada y no deja rastro es justo lo que ninguna
// prueba miraba; esta lo cubre: reproduce ese escenario -StrictMode y datos ya cacheados- y falla si
// el disparador deja de producir el documento o de abrir la impresion.
//
// Como DisparadorImpresionOrden es el unico camino de impresion de la pantalla (tanto el boton de la
// fila como el del modal de detalle lo montan), probarlo cubre ambos botones.
//
// SEGUNDA RAZON, AGREGADA EL 2026-11-02. La ultima prueba de este banco vigila un defecto que se
// encontro en el acta de recepcion (M05) y que esta pieza compartia por entero, porque el patron de
// impresion es el mismo: el documento se compone oculto, el navegador no pide sus caras tipograficas
// hasta el instante de imprimir y window.print calcula el diseno de forma sincrona, de modo que la
// descarga no cabe dentro de esa llamada y el texto en negrita se va al papel en blanco. La orden
// no habia llegado a manifestarlo porque su plantilla usa menos peso 700 que el acta, pero la causa
// estaba igual de presente. El porque completo esta en src/documentos/esperarFuentes.ts.

const CONSECUTIVO = 'OP-2026-000001';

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

const ORDEN: OrdenDetalle = {
  consecutivo: CONSECUTIVO,
  fecha_documento: '2026-10-16',
  // Campo opcional agregado por el Paso 10 (migracion 0026). Nulo a proposito: esta prueba no
  // cambia con el Paso 10; el tipo es lo unico que obliga a escribirlo.
  fecha_entrega_esperada: null,
  estado_derivado: 'cerrada',
  cierre_manual: true,
  justificacion_cierre:
    'La orden se cierra de forma manual porque el proveedor no entregara el saldo pendiente ' +
    'dentro del plazo requerido y se gestionara con otro proveedor.',
  total_solicitado: 500,
  total_pendiente: 120,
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
  cerrada_por_nombre: 'Carlos Lider',
  lineas: [
    {
      numero_linea: 1,
      producto_codigo: 'PR-000088',
      descripcion: 'Acetaminofén 500 mg tableta',
      categoria: 'medicamento',
      presentacion: 'Caja',
      cantidad_solicitada: 500,
    },
  ],
};

// Monta el disparador en StrictMode con un cliente de consultas cuyo cache ya trae la orden y la
// configuracion (staleTime infinito para que no se dispare ninguna consulta de red). Asi se reproduce
// el escenario del defecto: los datos estan listos en el primer montaje.
function montarConDatosEnCache() {
  const clienteConsultas = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false, gcTime: Infinity } },
  });
  clienteConsultas.setQueryData(['orden', CONSECUTIVO], ORDEN);
  clienteConsultas.setQueryData(['configuracion'], CONFIG);

  const contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  const raiz = createRoot(contenedor);
  const alTerminar = vi.fn();

  act(() => {
    raiz.render(
      <StrictMode>
        <QueryClientProvider client={clienteConsultas}>
          <DisparadorImpresionOrden consecutivo={CONSECUTIVO} alTerminar={alTerminar} />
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

describe('DisparadorImpresionOrden', () => {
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

  it('con los datos en memoria, produce el documento y abre la impresion una sola vez', async () => {
    const { raiz, contenedor } = montarConDatosEnCache();
    raices.push(raiz);

    // El documento se monta por portal en el body y debe contener la orden ya resuelta.
    const documento = document.body.querySelector('.documento-impresion');
    expect(documento).not.toBeNull();
    expect(document.body.textContent).toContain('ORDEN DE PEDIDO');
    expect(document.body.textContent).toContain(CONSECUTIVO);
    // El cierre manual se imprime como soporte auditable.
    expect(document.body.textContent).toContain('Cierre manual de la orden');
    expect(document.body.textContent).toContain('Carlos Lider');

    // La impresion se dispara tras el respiro de 60 ms. Se deja pasar el tiempo real bajo act para
    // que el temporizador corra. Antes de la correccion, StrictMode cancelaba la impresion y este
    // conteo quedaba en cero: la prueba falla si el boton vuelve a no hacer nada.
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 150));
    });
    expect(window.print).toHaveBeenCalledTimes(1);

    // Mientras se imprime, el body lleva la marca que la hoja de impresion exige para mostrar solo el
    // documento (y evitar la primera pagina en blanco).
    expect(document.body.classList.contains('imprimiendo-documento')).toBe(true);
    // Y el atributo que pone html, body y el contenedor del portal en el MISMO contexto de
    // pagina que el documento (Paso 17A). Sin el, la hoja de impresion no puede evitar el
    // salto al contexto por omision, que es lo que producia la hoja final en blanco.
    expect(document.documentElement.getAttribute('data-papel')).toBe('orden');

    // Guard contra una regresion simetrica: el documento no debe quedar duplicado en el body.
    expect(document.body.querySelectorAll('.documento-impresion')).toHaveLength(1);
    void contenedor;
  });

  // Vigila la mitad de la correccion del 2026-11-02 que vive en esta pieza: la orden no se manda al
  // papel hasta que la tipografia que usa este disponible. El defecto se encontro en el acta de
  // recepcion -salio impresa sin una sola palabra en negrita- y esta pantalla lo compartia, porque
  // tambien compone el documento oculto y tambien llamaba a window.print sin esperar las caras. Si
  // alguien restituye el window.print() desnudo dentro del temporizador, el primer expect de abajo
  // falla.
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

      // El peso 700 es el que se fue en blanco al papel en el acta: se exige que se haya pedido.
      expect(caras.pedidas.some((cara) => cara.startsWith('700 '))).toBe(true);
      // Y mientras no llegue, la orden NO se manda al papel.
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
