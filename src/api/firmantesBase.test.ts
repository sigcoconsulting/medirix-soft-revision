import { beforeEach, describe, expect, it, vi } from 'vitest';

// Pruebas del cierre del numeral 7 de CLAUDE.md en obtenerActaEntrega y obtenerOrden (Paso 16).
// No existian pruebas de las funciones de src/api: se monta la simulacion mas sencilla que
// funciona. `cliente.from(tabla)` devuelve un constructor encadenable y a la vez esperable, que
// responde con lo que la prueba siembre para esa tabla y REGISTRA cada tabla consultada;
// `cliente.rpc` es un vi.fn. Esto demuestra la INVOCACION y el trato de la respuesta; que la
// funcion de la base devuelva de verdad lo que la pantalla necesita lo demuestran las pruebas SQL.

type Resp = { data: unknown; error: { message: string } | null };

const estado = vi.hoisted(() => ({
  tablas: {} as Record<string, unknown>,
  consultadas: [] as string[],
  rpc: (() => undefined) as (...args: unknown[]) => unknown,
}));

vi.mock('./cliente', () => {
  function constructor(tabla: string) {
    const resp: Resp = { data: estado.tablas[tabla] ?? null, error: null };
    const cadena: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'order', 'in', 'gt']) {
      cadena[m] = () => cadena;
    }
    cadena.maybeSingle = () => Promise.resolve(resp);
    cadena.then = (ok: (r: Resp) => unknown, ko: (e: unknown) => unknown) =>
      Promise.resolve(resp).then(ok, ko);
    return cadena;
  }
  return {
    cliente: {
      from: (tabla: string) => {
        estado.consultadas.push(tabla);
        return constructor(tabla);
      },
      rpc: (...args: unknown[]) => estado.rpc(...args),
    },
  };
});

import { obtenerActaEntrega } from './salida';
import { obtenerOrden } from './ordenes';

const rpc = vi.fn();

beforeEach(() => {
  estado.rpc = rpc;
  rpc.mockReset();
  estado.consultadas.length = 0;
  estado.tablas = {
    vw_acta_entrega: {
      consecutivo: 'AE-2026-000900',
      fecha_documento: '2026-10-16',
      fecha_registro: '2026-10-16T15:24:00.000Z',
      almacen_origen: '01',
      estado: 'cerrada',
    },
    vw_orden_pedido: {
      consecutivo: 'OP-2026-000900',
      fecha_documento: '2026-10-16',
      proveedor_id: null,
      estado_derivado: 'abierta',
    },
    documento_linea: [],
    unidad_medida: [],
  };
});

describe('obtenerActaEntrega, firmante resuelto por la base', () => {
  // Regla (numeral 7): nombre y cargo de quien entrega salen de la respuesta de
  // firmantes_acta_entrega, con el rpc y el parametro correctos, y NUNCA de la tabla usuario.
  it('toma nombre y cargo del rpc y no consulta la tabla usuario', async () => {
    rpc.mockResolvedValue({
      data: [
        { rol_firmante: 'otro_rol', nombre: 'Persona Ajena', cargo: 'Otro cargo' },
        {
          rol_firmante: 'responsable_entrega',
          nombre: 'Elena Prueba',
          cargo: 'Auxiliar X',
        },
      ],
      error: null,
    });
    const acta = await obtenerActaEntrega('AE-2026-000900');
    expect(rpc).toHaveBeenCalledWith('firmantes_acta_entrega', {
      p_consecutivo: 'AE-2026-000900',
    });
    expect(acta?.responsable_nombre).toBe('Elena Prueba');
    expect(acta?.responsable_cargo).toBe('Auxiliar X');
    expect(estado.consultadas).not.toContain('usuario');
  });

  // Regla: un error de la base NO se traga; un acta con la firma en blanco por un fallo
  // silencioso es peor que no imprimir.
  it('lanza cuando el rpc devuelve error, en lugar de devolver un acta sin firma', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'fallo simulado' } });
    await expect(obtenerActaEntrega('AE-2026-000900')).rejects.toThrow('fallo simulado');
  });
});

describe('obtenerOrden, firmantes resueltos por la base', () => {
  // Regla (numeral 7): responsable y quien cerro salen de firmantes_orden_pedido por rol, y la
  // tabla usuario no se consulta.
  it('toma responsable y cerrada_por del rpc y no consulta la tabla usuario', async () => {
    rpc.mockResolvedValue({
      data: [
        { rol_firmante: 'cerrada_por', nombre: 'Carlos Cierre', cargo: null },
        { rol_firmante: 'responsable_orden', nombre: 'Rosa Responsable', cargo: 'Jefe' },
      ],
      error: null,
    });
    const orden = await obtenerOrden('OP-2026-000900');
    expect(rpc).toHaveBeenCalledWith('firmantes_orden_pedido', {
      p_consecutivo: 'OP-2026-000900',
    });
    expect(orden?.responsable_nombre).toBe('Rosa Responsable');
    expect(orden?.cerrada_por_nombre).toBe('Carlos Cierre');
    expect(estado.consultadas).not.toContain('usuario');
  });

  // Regla: sin fila de un rol el nombre queda nulo (la pantalla muestra guion), sin inventar dato.
  it('deja en nulo el rol que la base no devuelve', async () => {
    rpc.mockResolvedValue({
      data: [
        { rol_firmante: 'responsable_orden', nombre: 'Rosa Responsable', cargo: null },
      ],
      error: null,
    });
    const orden = await obtenerOrden('OP-2026-000900');
    expect(orden?.cerrada_por_nombre).toBeNull();
  });

  // Regla: un error de la base lanza; no se imprime una orden sin la firma que la soporta.
  it('lanza cuando el rpc devuelve error, en lugar de devolver una orden sin firma', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'fallo simulado' } });
    await expect(obtenerOrden('OP-2026-000900')).rejects.toThrow('fallo simulado');
  });
});
