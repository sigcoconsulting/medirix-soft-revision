import { describe, it, expect } from 'vitest';
import { validarLinea, exigeMotivoRetencion } from './validacion';
import type { EntradaValidacionLinea } from './validacion';

// Pruebas de la validacion de linea del traslado (Paso 13, M08).
//
// LO QUE ESTAS PRUEBAS NO DEMUESTRAN, dicho de frente: no demuestran que las reglas se impongan.
// Las reglas viven en la base (registrar_traslado) y quien las demuestra es el banco de pruebas SQL
// invocando la base directamente, sin pasar por la interfaz. Lo que se prueba aqui es que la
// PANTALLA le diga al operario lo mismo que la base va a responderle, y en particular que no le
// ofrezca confirmar una linea que la base rechazaria. Una pantalla que promete lo que la base niega
// es un defecto de uso, aunque el inventario quede protegido.
//
// Por eso cada caso comprueba tambien el codigo de error que la base devolveria: si alguien cambia
// un codigo en la base y no aqui, o al contrario, la divergencia queda a la vista.

// Dia de calendario EN LA INSTITUCION, que es lo que validarLinea recibe desde el asunto P42: la
// marca de tiempo completa que esta constante tenia antes la resolvia la escala con los campos
// locales del equipo. Las afirmaciones de las pruebas no cambian; cambia de donde sale el dia.
const HOY = '2026-11-16';

function entrada(parcial: Partial<EntradaValidacionLinea> = {}): EntradaValidacionLinea {
  return {
    productoCodigo: 'PR-000088',
    lote: 'L1',
    cantidad: '10',
    saldoDisponible: 50,
    fechaVencimiento: '2028-01-01',
    tipoOrigen: 'general',
    tipoDestino: 'subalmacen_area',
    mismoAlmacen: false,
    bloqueadoPorSolicitud: false,
    hoy: HOY,
    umbralVerdeMeses: 6,
    umbralAmarilloMeses: 3,
    ...parcial,
  };
}

describe('validarLinea', () => {
  it('acepta un traslado corriente entre dos almacenes distintos', () => {
    const e = validarLinea(entrada());
    expect(e.codigo).toBe('permitido');
    expect(e.permitido).toBe(true);
    expect(e.codigoBase).toBeNull();
    // El estado nunca se comunica solo con color: siempre trae etiqueta de texto (regla R17).
    expect(e.etiqueta.length).toBeGreaterThan(0);
  });

  it('rechaza la linea cuyo origen es un almacen de cuarentena, con el codigo MDCUA', () => {
    const e = validarLinea(entrada({ tipoOrigen: 'cuarentena' }));
    expect(e.codigo).toBe('origen_cuarentena');
    expect(e.permitido).toBe(false);
    expect(e.codigoBase).toBe('MDCUA');
  });

  it('el origen en cuarentena manda sobre cualquier otro defecto de la linea', () => {
    // Una linea con origen en cuarentena Y cantidad excesiva debe reportar el origen: es el motivo
    // que el operario no puede arreglar cambiando la cantidad.
    const e = validarLinea(
      entrada({ tipoOrigen: 'cuarentena', cantidad: '9999', saldoDisponible: 1 }),
    );
    expect(e.codigo).toBe('origen_cuarentena');
  });

  it('rechaza origen y destino iguales', () => {
    const e = validarLinea(entrada({ mismoAlmacen: true }));
    expect(e.codigo).toBe('mismo_almacen');
    expect(e.permitido).toBe(false);
    expect(e.codigoBase).toBe('MDVAL');
  });

  it('marca como incompleta la linea sin producto o sin cantidad, sin tratarla como error', () => {
    const sinProducto = validarLinea(entrada({ productoCodigo: '' }));
    expect(sinProducto.codigo).toBe('incompleta');
    expect(sinProducto.color).toBe('gris');
    expect(sinProducto.codigoBase).toBeNull();

    const sinCantidad = validarLinea(entrada({ cantidad: '' }));
    expect(sinCantidad.codigo).toBe('incompleta');
  });

  it('rechaza una cantidad que no es un numero positivo', () => {
    expect(validarLinea(entrada({ cantidad: '0' })).codigo).toBe('cantidad_invalida');
    expect(validarLinea(entrada({ cantidad: '-5' })).codigo).toBe('cantidad_invalida');
    expect(validarLinea(entrada({ cantidad: 'abc' })).codigo).toBe('cantidad_invalida');
    expect(validarLinea(entrada({ cantidad: '0' })).codigoBase).toBe('MDVAL');
  });

  it('rechaza el lote con solicitud de aprobacion pendiente, con el codigo MDBLQ', () => {
    const e = validarLinea(entrada({ bloqueadoPorSolicitud: true }));
    expect(e.codigo).toBe('bloqueado_por_solicitud');
    expect(e.permitido).toBe(false);
    expect(e.codigoBase).toBe('MDBLQ');
  });

  it('rechaza el lote vencido hacia un destino que lo dejaria disponible, con MDR03', () => {
    const e = validarLinea(
      entrada({ fechaVencimiento: '2026-11-01', tipoDestino: 'subalmacen_area' }),
    );
    expect(e.codigo).toBe('vencido_a_disponible');
    expect(e.permitido).toBe(false);
    expect(e.codigoBase).toBe('MDR03');
  });

  it('acepta el lote vencido hacia cuarentena, porque es retirarlo y no distribuirlo', () => {
    const e = validarLinea(
      entrada({ fechaVencimiento: '2026-11-01', tipoDestino: 'cuarentena' }),
    );
    expect(e.codigo).toBe('permitido_retiro_vencido');
    expect(e.permitido).toBe(true);
    expect(e.codigoBase).toBeNull();
  });

  it('trata como vencido el lote que vence hoy, igual que la regla R3', () => {
    const e = validarLinea(
      entrada({ fechaVencimiento: '2026-11-16', tipoDestino: 'general' }),
    );
    expect(e.codigo).toBe('vencido_a_disponible');
  });

  it('rechaza la cantidad que supera el saldo del balde, con MDR08, y nombra el saldo', () => {
    const e = validarLinea(entrada({ cantidad: '51', saldoDisponible: 50 }));
    expect(e.codigo).toBe('excede_saldo');
    expect(e.codigoBase).toBe('MDR08');
    expect(e.etiqueta).toContain('50');
  });

  it('acepta la cantidad exactamente igual al saldo', () => {
    const e = validarLinea(entrada({ cantidad: '50', saldoDisponible: 50 }));
    expect(e.codigo).toBe('permitido');
  });

  it('acepta el producto sin fecha de vencimiento, que no participa de la escala', () => {
    const e = validarLinea(entrada({ fechaVencimiento: null }));
    expect(e.codigo).toBe('permitido');
  });

  it('no decide el vencimiento cuando todavia no se conoce el dia institucional', () => {
    // La fecha del equipo del operario NUNCA decide una regla (regla innegociable 4). Mientras no
    // se sepa que dia es hoy en la institucion, un lote vencido no se marca como vencido: la base
    // lo rechazara igual si lo es.
    const e = validarLinea(entrada({ hoy: null, fechaVencimiento: '2020-01-01' }));
    expect(e.codigo).toBe('permitido');
  });
});

describe('exigeMotivoRetencion', () => {
  it('exige el motivo acotado solo cuando el destino es un almacen de cuarentena', () => {
    expect(exigeMotivoRetencion('cuarentena')).toBe(true);
    expect(exigeMotivoRetencion('general')).toBe(false);
    expect(exigeMotivoRetencion('subalmacen_area')).toBe(false);
    expect(exigeMotivoRetencion(null)).toBe(false);
  });
});
