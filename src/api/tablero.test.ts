import { beforeEach, describe, expect, it, vi } from 'vitest';

// =================================================================================================
// PRUEBAS DE LA CAPA DE DATOS DEL TABLERO (Paso 17A, M11)
// =================================================================================================
// QUE SE VIGILA AQUI Y QUE NO. Esta capa no calcula ningun indicador -de eso responde la base, por
// la decision T1-, de modo que no hay aritmetica que probar. Lo que SI puede equivocarse y romper el
// tablero en silencio es la frontera: que los filtros viajen como la base los espera (una cadena
// vacia es AUSENCIA de filtro, no un valor que no coincide con nada), que los numeros que PostgREST
// serializa como texto se conviertan, y que el enlace de cada alerta se componga con el contexto que
// la base decidio. Que las cifras sean correctas lo demuestran las pruebas SQL del banco.

const estado = vi.hoisted(() => ({
  rpc: (() => undefined) as (...args: unknown[]) => unknown,
  consultadas: [] as string[],
}));

vi.mock('./cliente', () => ({
  cliente: {
    from: (tabla: string) => {
      estado.consultadas.push(tabla);
      const cadena: Record<string, unknown> = {};
      for (const m of ['select', 'eq', 'order', 'in']) {
        cadena[m] = () => cadena;
      }
      cadena.then = (ok: (r: unknown) => unknown) =>
        Promise.resolve({ data: null, error: null }).then(ok);
      return cadena;
    },
    rpc: (...args: unknown[]) => estado.rpc(...args),
  },
}));

import {
  FILTROS_NO_APLICABLES,
  enlaceDeAlerta,
  listarAlertasTablero,
  listarExistenciasTablero,
  listarRotacionTablero,
  obtenerEncabezadoTablero,
  obtenerHistoricoTablero,
} from './tablero';
import type { AlertaTablero, FiltrosTablero } from './tablero';

const rpc = vi.fn();

const FILTROS: FiltrosTablero = {
  desde: '2026-07-19',
  hasta: '2026-10-16',
  almacen: '',
  categoria: '',
  area: '',
};

function alerta(parcial: Partial<AlertaTablero>): AlertaTablero {
  return {
    orden: 1,
    tipo: 'lote_vencido',
    severidad: 'negro',
    producto_codigo: 'PR-000001',
    producto_descripcion: 'Dipirona sódica 1 g / 2 mL',
    categoria: 'medicamento',
    lote: 'L-24871',
    almacen_codigo: '01',
    almacen_nombre: 'Almacén central',
    fecha_vencimiento: '2026-09-30',
    dias_restantes: -12,
    cantidad: 120,
    unidad_base: 'Ampolla',
    detalle: 'Bloqueado para salida por vencimiento.',
    accion: 'Solicitar baja',
    ruta: '/bajas',
    contexto: { producto: 'PR-000001', lote: 'L-24871', almacen: '01' },
    ...parcial,
  };
}

beforeEach(() => {
  estado.rpc = rpc;
  estado.consultadas.length = 0;
  rpc.mockReset();
  rpc.mockResolvedValue({ data: [], error: null });
});

describe('los filtros viajan como la base los espera', () => {
  // UNA CADENA VACIA ES AUSENCIA DE FILTRO, NO UN VALOR. Si viajara como cadena vacia, la base
  // compararia el codigo de almacen contra '' y el tablero saldria sin una sola fila. Es el error
  // que se ve como «no hay datos» y manda a buscar la causa al lugar equivocado.
  it('convierte el filtro vacío en nulo', async () => {
    await listarAlertasTablero(FILTROS);
    expect(rpc).toHaveBeenCalledWith('tablero_alertas', {
      p_almacen: null,
      p_categoria: null,
      p_area: null,
    });
  });

  it('envía el filtro cuando sí está puesto', async () => {
    await listarAlertasTablero({
      ...FILTROS,
      almacen: '01',
      categoria: 'medicamento',
      area: 'area-1',
    });
    expect(rpc).toHaveBeenCalledWith('tablero_alertas', {
      p_almacen: '01',
      p_categoria: 'medicamento',
      p_area: 'area-1',
    });
  });

  it('el bloque de rotación recibe además el periodo', async () => {
    await listarRotacionTablero(FILTROS);
    expect(rpc).toHaveBeenCalledWith('tablero_rotacion', {
      p_desde: '2026-07-19',
      p_hasta: '2026-10-16',
      p_almacen: null,
      p_categoria: null,
      p_area: null,
    });
  });

  // EL PERIODO Y EL AREA NO LLEGAN A LAS EXISTENCIAS, y eso no es un olvido: la existencia es el
  // estado de hoy y un area no tiene existencia (decision T3). La funcion de la base ni los recibe,
  // y el bloque lo DICE en pantalla y en el Excel en lugar de ignorarlos en silencio.
  it('el bloque de existencias no recibe periodo ni área', async () => {
    await listarExistenciasTablero({ ...FILTROS, area: 'area-1' });
    expect(rpc).toHaveBeenCalledWith('tablero_existencias', {
      p_almacen: null,
      p_categoria: null,
    });
  });

  it('declara qué filtro no aplica a cada bloque, en un solo sitio', () => {
    expect(FILTROS_NO_APLICABLES.existencias.periodo).toBeTruthy();
    expect(FILTROS_NO_APLICABLES.existencias.area).toBeTruthy();
    expect(FILTROS_NO_APLICABLES.alertas.periodo).toBeTruthy();
    expect(FILTROS_NO_APLICABLES.rotacion.periodo).toBeUndefined();
    expect(FILTROS_NO_APLICABLES.desempeno.periodo).toBeUndefined();
  });

  it('ninguna de estas funciones lee una tabla directamente', async () => {
    await listarAlertasTablero(FILTROS);
    await listarExistenciasTablero(FILTROS);
    await listarRotacionTablero(FILTROS);
    expect(estado.consultadas).toEqual([]);
  });
});

describe('conversión de los números que llegan como texto', () => {
  // PostgREST serializa `numeric` como TEXTO para no perder precision. Sin convertir, '120' y 120 se
  // mezclarian y una comparacion o una suma en la pantalla daria un resultado sorprendente.
  it('convierte a número las cifras que llegan como cadena', async () => {
    rpc.mockResolvedValue({
      data: [
        {
          dimension: 'total',
          clave: 'total',
          etiqueta: 'Total',
          unidad_base: 'Ampolla',
          unidades: '14820.5',
          referencias: '196',
          lotes: '318',
        },
      ],
      error: null,
    });
    const filas = await listarExistenciasTablero(FILTROS);
    expect(filas[0]?.unidades).toBe(14820.5);
    expect(filas[0]?.referencias).toBe(196);
  });

  // SIN CONSUMO NO ES CERO: la cobertura llega nula y debe seguir siendo nula. Convertirla a cero
  // haria que la pantalla mostrara «0 días de cobertura», que invita a comprar de urgencia un
  // producto que simplemente no se consumio.
  it('conserva en nulo la cobertura de un producto sin consumo', async () => {
    rpc.mockResolvedValue({
      data: [
        {
          producto_codigo: 'PR-000001',
          producto_descripcion: 'Gasa estéril',
          categoria: 'insumo',
          unidad_base: 'Unidad',
          consumo: '0',
          consumo_diario: '0',
          saldo: '35',
          cobertura_dias: null,
          sin_consumo: true,
          dias_periodo: '90',
        },
      ],
      error: null,
    });
    const filas = await listarRotacionTablero(FILTROS);
    expect(filas[0]?.cobertura_dias).toBeNull();
    expect(filas[0]?.sin_consumo).toBe(true);
  });
});

describe('el encabezado y la advertencia ante una respuesta vacía', () => {
  // SIN RESPUESTA SE INFORMA EL PEOR CASO. Decir que no hay exportaciones y dejar la alerta activa
  // es lo unico honesto cuando no se sabe: afirmar que todo esta al dia seria tranquilizar sin
  // fundamento sobre la custodia de los datos de la institucion.
  it('sin fila de encabezado deja la alerta activa', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const enc = await obtenerEncabezadoTablero();
    expect(enc.alerta).toBe(true);
    expect(enc.ultima_exportacion).toBeNull();
  });

  it('sin fila de histórico considera el histórico insuficiente', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const h = await obtenerHistoricoTablero(FILTROS);
    expect(h.historico_insuficiente).toBe(true);
  });

  it('transcribe la advertencia tal como la decidió la base', async () => {
    rpc.mockResolvedValue({
      data: [
        {
          primer_movimiento: '2026-09-01',
          dias_historico: '45',
          meses_historico: '1.5',
          historico_insuficiente: true,
        },
      ],
      error: null,
    });
    const h = await obtenerHistoricoTablero(FILTROS);
    expect(h.historico_insuficiente).toBe(true);
    expect(h.meses_historico).toBe(1.5);
    expect(h.primer_movimiento).toBe('2026-09-01');
  });

  it('un error de la base se propaga en lugar de devolver cifras en cero', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'MDPER' } });
    await expect(listarAlertasTablero(FILTROS)).rejects.toThrow('MDPER');
  });
});

describe('el enlace de cada alerta', () => {
  // EL ENLACE Y SU CONTEXTO LOS DECIDE LA BASE (decision T4): la ruta que resuelve la alerta y los
  // datos que esa pantalla sabe recibir. Aqui solo se comprueba la composicion. Que cada TIPO de
  // alerta traiga su enlace lo demuestra una prueba del banco, que es donde se generan las alertas.
  it('compone la ruta con el contexto como parámetros', () => {
    expect(enlaceDeAlerta(alerta({}))).toBe(
      '/bajas?producto=PR-000001&lote=L-24871&almacen=01',
    );
  });

  it('sin contexto deja la ruta sola', () => {
    expect(enlaceDeAlerta(alerta({ ruta: '/cuarentena', contexto: null }))).toBe(
      '/cuarentena',
    );
  });

  it('descarta del contexto los valores vacíos', () => {
    expect(
      enlaceDeAlerta(
        alerta({ ruta: '/bajas', contexto: { producto: 'PR-000001', lote: '' } }),
      ),
    ).toBe('/bajas?producto=PR-000001');
  });

  it('un contexto sin ningún valor utilizable deja la ruta sola', () => {
    expect(enlaceDeAlerta(alerta({ ruta: '/salidas', contexto: {} }))).toBe('/salidas');
  });

  it('la alerta de stock mínimo lleva la carga del pedido en el enlace', () => {
    expect(
      enlaceDeAlerta(
        alerta({
          tipo: 'bajo_minimo',
          ruta: '/ordenes',
          contexto: { cargar: 'stock_minimo' },
        }),
      ),
    ).toBe('/ordenes?cargar=stock_minimo');
  });
});
