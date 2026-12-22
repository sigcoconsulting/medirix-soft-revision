import { beforeEach, describe, expect, it, vi } from 'vitest';

// =================================================================================================
// EL NOMBRE DEL RESPONSABLE AJENO SE RESUELVE POR LA BASE Y NO LEYENDO LA TABLA `usuario`
// =================================================================================================
// Prueba del cierre del asunto P48 (Paso 17A). Lo que demuestra, y que es exactamente la forma del
// defecto: el listado resuelve el nombre de un usuario QUE NO ES EL QUE MIRA, y para hacerlo NO
// consulta la tabla `usuario`, cuya politica de lectura deja ver a cada identidad solo su propia
// fila. La prueba registra cada tabla consultada, de modo que una vuelta atras -alguien que
// reintroduzca el `select id, nombre_completo`- la pone en rojo aunque el nombre siga saliendo en
// el entorno de pruebas, donde no hay RLS que recorte nada. Que la funcion de la base entregue de
// verdad el nombre ajeno sin abrir la tabla lo demuestran las pruebas del banco con dos usuarios.
// Se reutiliza la simulacion de cliente de src/api/firmantesBase.test.ts.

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
    for (const m of ['select', 'eq', 'order', 'in', 'gt', 'gte', 'lt']) {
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

import { mapaNombresDeUsuario, mapaNombresSolos } from './nombresUsuario';
import { listarRecepciones } from './recepcion';

const rpc = vi.fn();

// Dos identidades distintas: QUIEN MIRA y EL AUTOR del documento. La politica de `usuario` solo
// dejaria ver la primera; el nombre que la prueba exige es el de la segunda.
const QUIEN_MIRA = '11111111-1111-1111-1111-111111111111';
const EL_AUTOR = '22222222-2222-2222-2222-222222222222';

beforeEach(() => {
  estado.rpc = rpc;
  rpc.mockReset();
  estado.consultadas.length = 0;
  estado.tablas = {};
  rpc.mockImplementation((nombre: string) => {
    if (nombre === 'nombres_de_usuario') {
      return Promise.resolve({
        data: [
          { id: QUIEN_MIRA, nombre: 'Laura Gómez', cargo: 'Auxiliar de almacén' },
          {
            id: EL_AUTOR,
            nombre: 'Sofía Marcela Cárdenas',
            cargo: 'Responsable técnico',
          },
        ],
        error: null,
      });
    }
    return Promise.resolve({ data: null, error: null });
  });
});

describe('mapaNombresDeUsuario', () => {
  it('invoca la función de la base con los identificadores sin repetir', async () => {
    await mapaNombresDeUsuario([EL_AUTOR, EL_AUTOR, QUIEN_MIRA, null, undefined]);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('nombres_de_usuario', {
      p_ids: [EL_AUTOR, QUIEN_MIRA],
    });
  });

  it('no consulta la tabla usuario en ningún caso', async () => {
    await mapaNombresDeUsuario([EL_AUTOR]);
    expect(estado.consultadas).not.toContain('usuario');
  });

  it('devuelve nombre y cargo de cada identificador resuelto', async () => {
    const mapa = await mapaNombresDeUsuario([EL_AUTOR]);
    expect(mapa.get(EL_AUTOR)).toEqual({
      nombre: 'Sofía Marcela Cárdenas',
      cargo: 'Responsable técnico',
    });
  });

  it('con el conjunto vacío no hace ninguna llamada', async () => {
    const mapa = await mapaNombresDeUsuario([null, undefined, '']);
    expect(rpc).not.toHaveBeenCalled();
    expect(mapa.size).toBe(0);
  });

  // Un fallo al resolver un nombre no puede dejar el listado en blanco: el nombre es accesorio y el
  // contenido del listado son los documentos. Vuelve al guion, que es lo que mostraba antes.
  it('ante un error devuelve el mapa vacío y no lanza', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'sin privilegio' } });
    const mapa = await mapaNombresSolos([EL_AUTOR]);
    expect(mapa.size).toBe(0);
  });
});

describe('listarRecepciones, nombre del responsable ajeno (P48)', () => {
  beforeEach(() => {
    estado.tablas = {
      vw_recepcion: [
        {
          consecutivo: '2026-LV-000148',
          fecha_documento: '2026-10-16',
          fecha_registro: '2026-10-16T14:42:00.000Z',
          estado: 'cerrada',
          responsable_id: EL_AUTOR,
          numero_lineas: 2,
          total_solicitado: 200,
          total_recibido: 200,
          lineas_no_conformes_tecnica: 0,
          lineas_no_conformes_admin: 0,
          no_conformidad: 'ninguna',
          dias_desde_orden: 2,
        },
      ],
    };
  });

  it('muestra el nombre del autor aunque no sea quien mira, sin leer la tabla usuario', async () => {
    const filas = await listarRecepciones();
    expect(filas).toHaveLength(1);
    expect(filas[0]?.responsable_nombre).toBe('Sofía Marcela Cárdenas');
    expect(estado.consultadas).toContain('vw_recepcion');
    expect(estado.consultadas).not.toContain('usuario');
  });

  it('pide a la base solo el identificador que el listado trae', async () => {
    await listarRecepciones();
    expect(rpc).toHaveBeenCalledWith('nombres_de_usuario', { p_ids: [EL_AUTOR] });
  });
});
