import { describe, it, expect } from 'vitest';
import {
  calcularIndicadoresCuarentena,
  pieReferenciasRetenidas,
  pieUnidadesInmovilizadas,
  piePermanenciaPromedio,
  pieLiberadosEnElMes,
  estadoReferenciasRetenidas,
} from './indicadores';
import type { ExistenciaRetenida, LiberacionEjecutada } from '../../api/cuarentena';

// Pruebas de los cuatro indicadores de la pantalla de cuarentena (Paso 13, M08).
//
// LO QUE DEMUESTRAN: que las cuatro cifras se calculan sobre los datos y no sobre constantes, que
// una referencia con varios lotes cuenta como UNA referencia, que el promedio de permanencia se
// calcula solo sobre los lotes que traen el dato, y que ningun pie afirma un hecho que no ocurrio
// (que es el defecto del asunto P35).
//
// LO QUE NO DEMUESTRAN, dicho de frente: no demuestran que los dias de permanencia ni el mes de una
// liberacion esten bien calculados. Ese calculo no vive aqui: lo hace la BASE con la zona horaria de
// la institucion (vistas vw_cuarentena y vw_cuarentena_liberacion, decision D10) y quien lo
// demuestra es la prueba M08-13 del banco SQL, que cambia el parametro de zona y comprueba que la
// respuesta cambia con el. Este modulo recibe esos datos ya resueltos y solo promedia y cuenta: si
// tambien los recalculara, habria dos definiciones de "hoy" y podrian separarse.

function retenida(parcial: Partial<ExistenciaRetenida> = {}): ExistenciaRetenida {
  return {
    producto_codigo: 'PR-000088',
    producto_descripcion: 'Producto de prueba',
    categoria: 'medicamento',
    unidad_base: 'tableta',
    lote: 'L1',
    fecha_vencimiento: '2028-01-01',
    almacen_codigo: '03',
    almacen_nombre: 'Cuarentena',
    cantidad: 10,
    documento_origen: 'TR-2026-000001',
    documento_origen_tipo: 'traslado',
    clase_ingreso: 'traslado',
    fecha_ingreso: '2026-11-10T08:00:00-05:00',
    motivo_retencion: 'alerta_sanitaria',
    justificacion_retencion: 'Alerta del Invima',
    dias_permanencia: 6,
    solicitud_pendiente: null,
    ...parcial,
  };
}

function liberacion(parcial: Partial<LiberacionEjecutada> = {}): LiberacionEjecutada {
  return {
    documento: 'TR-2026-000010',
    fecha_documento: '2026-11-15',
    fecha_registro: '2026-11-15T09:00:00-05:00',
    almacen_origen: '03',
    almacen_origen_nombre: 'Cuarentena',
    almacen_destino: '01',
    almacen_destino_nombre: 'Almacén central',
    numero_linea: 1,
    producto_codigo: 'PR-000088',
    producto_descripcion: 'Producto de prueba',
    lote: 'L1',
    fecha_vencimiento: '2028-01-01',
    cantidad: 5,
    responsable_id: null,
    mes_institucional: '2026-11',
    del_mes_actual: true,
    ...parcial,
  };
}

describe('calcularIndicadoresCuarentena', () => {
  it('con cuarentena vacia devuelve ceros y promedio nulo, sin inventar cifras', () => {
    const c = calcularIndicadoresCuarentena([], []);
    expect(c.referenciasRetenidas).toBe(0);
    expect(c.lotesRetenidos).toBe(0);
    expect(c.unidadesInmovilizadas).toBe(0);
    expect(c.permanenciaPromedioDias).toBeNull();
    expect(c.liberadosEnElMes).toBe(0);
  });

  it('cuenta REFERENCIAS distintas, no filas: un producto con tres lotes es una referencia', () => {
    const c = calcularIndicadoresCuarentena(
      [
        retenida({ lote: 'L1', cantidad: 10 }),
        retenida({ lote: 'L2', cantidad: 20 }),
        retenida({ lote: 'L3', cantidad: 30 }),
        retenida({ producto_codigo: 'PR-000099', lote: 'X1', cantidad: 4 }),
      ],
      [],
    );
    expect(c.referenciasRetenidas).toBe(2);
    expect(c.lotesRetenidos).toBe(4);
    expect(c.unidadesInmovilizadas).toBe(64);
  });

  it('promedia la permanencia solo sobre los lotes que traen el dato', () => {
    const c = calcularIndicadoresCuarentena(
      [
        retenida({ lote: 'L1', dias_permanencia: 10 }),
        retenida({ lote: 'L2', dias_permanencia: 20 }),
        // Sin dato de ingreso: no se cuenta ni como cero, porque contarlo como cero bajaria el
        // promedio con un dato que no existe.
        retenida({ lote: 'L3', dias_permanencia: null }),
      ],
      [],
    );
    expect(c.permanenciaPromedioDias).toBe(15);
    expect(c.lotesConPermanencia).toBe(2);
  });

  it('redondea el promedio de permanencia a un decimal', () => {
    const c = calcularIndicadoresCuarentena(
      [
        retenida({ lote: 'L1', dias_permanencia: 1 }),
        retenida({ lote: 'L2', dias_permanencia: 2 }),
        retenida({ lote: 'L3', dias_permanencia: 2 }),
      ],
      [],
    );
    expect(c.permanenciaPromedioDias).toBe(1.7);
  });

  it('si ningun lote trae permanencia, el promedio es nulo y no cero', () => {
    const c = calcularIndicadoresCuarentena([retenida({ dias_permanencia: null })], []);
    expect(c.permanenciaPromedioDias).toBeNull();
    expect(c.lotesConPermanencia).toBe(0);
  });

  it('cuenta liberados solo del mes en curso, segun lo que decidio la base', () => {
    const c = calcularIndicadoresCuarentena(
      [],
      [
        liberacion({ del_mes_actual: true, cantidad: 5 }),
        liberacion({ documento: 'TR-2026-000011', del_mes_actual: true, cantidad: 7 }),
        // Mes anterior: la base ya decidio que no pertenece al mes en curso, y esta funcion no
        // vuelve a decidirlo con el calendario del equipo.
        liberacion({
          documento: 'TR-2026-000002',
          mes_institucional: '2026-10',
          del_mes_actual: false,
          cantidad: 100,
        }),
      ],
    );
    expect(c.liberadosEnElMes).toBe(2);
    expect(c.unidadesLiberadasEnElMes).toBe(12);
  });
});

describe('pies de los indicadores', () => {
  it('el pie de referencias no afirma lotes cuando no hay existencias retenidas', () => {
    const c = calcularIndicadoresCuarentena([], []);
    expect(pieReferenciasRetenidas(c)).toBe('Sin existencias retenidas');
  });

  it('el pie de referencias concuerda en singular y en plural con el numero de lotes', () => {
    const uno = calcularIndicadoresCuarentena([retenida()], []);
    expect(pieReferenciasRetenidas(uno)).toContain('1 lote,');
    const dos = calcularIndicadoresCuarentena(
      [retenida({ lote: 'L1' }), retenida({ lote: 'L2' })],
      [],
    );
    expect(pieReferenciasRetenidas(dos)).toContain('2 lotes,');
  });

  it('el pie de unidades no nombra ningun concepto monetario', () => {
    // Se comprueba la AUSENCIA y no una frase concreta: la regla innegociable 9 dice que el
    // inventario no se valoriza, de modo que lo que el pie no debe hacer es nombrar valor, precio o
    // costo. Exigir la palabra "valorización" era peor: obligaba al pie a mencionarle al operario un
    // concepto que el sistema no tiene.
    const c = calcularIndicadoresCuarentena([retenida()], []);
    const pie = pieUnidadesInmovilizadas(c).toLowerCase();
    for (const palabra of ['valor', 'precio', 'costo', 'peso', 'moneda', 'total $']) {
      expect(pie).not.toContain(palabra);
    }
    expect(pie).toContain('unidad base');
    const vacio = calcularIndicadoresCuarentena([], []);
    expect(pieUnidadesInmovilizadas(vacio)).toBe('Sin unidades inmovilizadas');
  });

  it('el pie de permanencia dice sobre cuantos lotes se calculo, y lo advierte si no hay dato', () => {
    const c = calcularIndicadoresCuarentena(
      [retenida({ lote: 'L1', dias_permanencia: 4 })],
      [],
    );
    expect(piePermanenciaPromedio(c)).toContain('sobre 1 lote');
    const sinDato = calcularIndicadoresCuarentena(
      [retenida({ dias_permanencia: null })],
      [],
    );
    expect(piePermanenciaPromedio(sinDato)).toContain('Sin datos de ingreso');
  });

  it('el pie de liberados no afirma liberaciones cuando no hubo ninguna', () => {
    const c = calcularIndicadoresCuarentena([], []);
    expect(pieLiberadosEnElMes(c)).toBe('Ninguna liberación en el mes en curso');
  });

  it('el pie de liberados informa las unidades realmente liberadas en el mes', () => {
    const c = calcularIndicadoresCuarentena([], [liberacion({ cantidad: 9 })]);
    expect(pieLiberadosEnElMes(c)).toContain('9 unidades');
  });

  it('el pie de liberados afirma la aprobacion solo cuando hay alguna liberacion', () => {
    // El pie SI puede afirmar la aprobacion, porque desde el cierre del asunto P38 la liberacion
    // tiene una sola via y toda liberacion nace de una solicitud aprobada. Lo que esta prueba vigila
    // es que la afirmacion no aparezca cuando no hay nada que afirmar: con cero liberaciones el pie
    // no debe mencionar ninguna aprobacion, porque no hubo ninguna. Que la afirmacion sea verdadera
    // cuando si hay liberaciones no se puede comprobar desde aqui -depende de la base- y lo
    // demuestra la prueba M08-20 del banco, que compara la cuenta de la vista contra las solicitudes
    // aprobadas.
    const conLiberaciones = calcularIndicadoresCuarentena(
      [],
      [liberacion({ cantidad: 9 })],
    );
    expect(pieLiberadosEnElMes(conLiberaciones)).toContain('aprobación registrada');

    const sinLiberaciones = calcularIndicadoresCuarentena([], []);
    expect(pieLiberadosEnElMes(sinLiberaciones).toLowerCase()).not.toContain(
      'aprobación',
    );
  });
});

describe('estadoReferenciasRetenidas', () => {
  it('marca alerta mientras exista existencia retenida y ok cuando no hay ninguna', () => {
    expect(
      estadoReferenciasRetenidas(calcularIndicadoresCuarentena([retenida()], [])),
    ).toBe('alerta');
    expect(estadoReferenciasRetenidas(calcularIndicadoresCuarentena([], []))).toBe('ok');
  });
});
