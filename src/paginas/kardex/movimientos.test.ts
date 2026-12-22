import { describe, expect, it } from 'vitest';
import type { MovimientoKardex } from '../../api/kardex';
import { detalleDelMovimiento, documentoDeOrigen, tipoDeMovimiento } from './movimientos';

// Pruebas de la presentacion de una fila del kardex. Lo que se vigila aqui no es estetica: es que la
// pantalla no confunda dos hechos distintos. El propietario lo pidio en estos terminos: el kardex debe
// distinguir con claridad el documento de apertura del inventario inicial frente a una entrada por
// compra real, y la anulacion frente al documento que anula. Las dos distinciones viven en la clase
// del movimiento, no en el tipo del documento, y esa es la trampa que estas pruebas cierran.

function fila(parcial: Partial<MovimientoKardex>): MovimientoKardex {
  return {
    id: 1,
    fecha_hora: '2026-10-16T09:42:00+00:00',
    documento_consecutivo: '2026-LV-000148',
    documento_tipo: 'recepcion',
    documento_estado: 'cerrada',
    fecha_documento: '2026-10-16',
    numero_factura: 'FV-9001',
    numero_remision: null,
    justificacion: null,
    orden_pedido_ref: null,
    // Columna agregada por la migracion 0037 (asunto P28). Nula salvo en un movimiento de
    // reversion nacido de una anulacion; cada prueba que la necesite la fija en su parcial.
    anula_consecutivo: null,
    proveedor_razon_social: 'IBC IMPORTACIONES LTDA',
    area_nombre: null,
    almacen_origen: null,
    almacen_origen_nombre: null,
    almacen_destino: '01',
    almacen_destino_nombre: 'Almacén central',
    producto_codigo: 'MED-0001',
    lote: 'CF-41007',
    fecha_vencimiento: '2027-01-30',
    registro_sanitario_id: 7,
    almacen_codigo: '01',
    almacen_nombre: 'Almacén central',
    signo: 'entrada',
    clase: 'recepcion',
    cantidad: 120,
    entrada: 120,
    salida: 0,
    saldo_acumulado: 205,
    usuario_id: '00000000-0000-0000-0000-000000000001',
    usuario_nombre: 'Laura Gómez',
    ...parcial,
  };
}

describe('tipoDeMovimiento', () => {
  // ESTA ES LA PRUEBA CENTRAL DEL ROTULO. Las dos filas comparten tipo de documento ('recepcion'),
  // porque las dos nacen de registrar_recepcion y quedan en un acta de recepcion; lo unico que las
  // separa es la clase. Si alguien hiciera que esta columna leyera el tipo del documento, las dos
  // dirian lo mismo y el inventario inicial se contaria como una compra.
  it('distingue el inventario inicial de una compra real aunque el documento sea del mismo tipo', () => {
    const compra = fila({ clase: 'recepcion', documento_tipo: 'recepcion' });
    const apertura = fila({ clase: 'apertura', documento_tipo: 'recepcion' });
    expect(tipoDeMovimiento(compra)).toBe('Entrada por recepción');
    expect(tipoDeMovimiento(apertura)).toBe('Entrada por inventario inicial');
    expect(tipoDeMovimiento(apertura)).not.toBe(tipoDeMovimiento(compra));
  });

  it('anuncia la reversion de una anulacion como lo que es y no como una operacion de almacen', () => {
    const reversion = fila({
      clase: 'reversion',
      signo: 'salida',
      documento_tipo: 'anulacion',
    });
    expect(tipoDeMovimiento(reversion)).toBe('Reversión por anulación');
  });

  it('dice el sentido del traslado, porque genera dos movimientos de la misma cantidad', () => {
    const salida = fila({
      clase: 'traslado',
      signo: 'salida',
      documento_tipo: 'traslado',
    });
    const entrada = fila({
      clase: 'traslado',
      signo: 'entrada',
      documento_tipo: 'traslado',
    });
    expect(tipoDeMovimiento(salida)).toBe('Traslado de salida');
    expect(tipoDeMovimiento(entrada)).toBe('Traslado de entrada');
  });

  it('separa el ajuste de la toma fisica del ajuste aprobado, con el mismo rotulo en ambos sentidos', () => {
    const faltante = fila({
      clase: 'ajuste',
      signo: 'salida',
      documento_tipo: 'toma_inventario',
    });
    const sobrante = fila({
      clase: 'ajuste',
      signo: 'entrada',
      documento_tipo: 'toma_inventario',
    });
    const aprobado = fila({
      clase: 'ajuste',
      signo: 'entrada',
      documento_tipo: 'ajuste',
    });
    expect(tipoDeMovimiento(faltante)).toBe('Ajuste por toma de inventario');
    expect(tipoDeMovimiento(sobrante)).toBe('Ajuste por toma de inventario');
    expect(tipoDeMovimiento(aprobado)).toBe('Ajuste de entrada');
  });

  it('rotula el consumo, la baja y la devolucion', () => {
    expect(
      tipoDeMovimiento(
        fila({
          clase: 'salida_consumo',
          signo: 'salida',
          documento_tipo: 'acta_entrega',
        }),
      ),
    ).toBe('Salida a consumo');
    expect(
      tipoDeMovimiento(fila({ clase: 'baja', signo: 'salida', documento_tipo: 'baja' })),
    ).toBe('Baja de inventario');
    expect(
      tipoDeMovimiento(
        fila({ clase: 'devolucion', signo: 'salida', documento_tipo: 'ajuste' }),
      ),
    ).toBe('Devolución entregada');
    expect(
      tipoDeMovimiento(
        fila({ clase: 'devolucion', signo: 'entrada', documento_tipo: 'ajuste' }),
      ),
    ).toBe('Devolución recibida');
  });

  // Ninguna clase del enum de la base puede dejar la celda en blanco: una celda vacia en la columna
  // que dice que paso es peor que un rotulo generico.
  it('no deja vacia ninguna clase del enum de la base', () => {
    const clases = [
      'recepcion',
      'apertura',
      'salida_consumo',
      'traslado',
      'ajuste',
      'baja',
      'devolucion',
      'reversion',
    ] as const;
    for (const clase of clases) {
      expect(tipoDeMovimiento(fila({ clase })).length).toBeGreaterThan(0);
    }
  });
});

describe('detalleDelMovimiento', () => {
  it('explica la entrada con el proveedor y cae a la factura si no puede leerlo', () => {
    expect(detalleDelMovimiento(fila({}))).toBe('Proveedor: IBC IMPORTACIONES LTDA');
    expect(
      detalleDelMovimiento(
        fila({ proveedor_razon_social: null, numero_factura: 'FV-9001' }),
      ),
    ).toBe('Factura: FV-9001');
  });

  // El detalle de la apertura dice en palabras lo que el rotulo dice en clave: no fue una compra.
  it('advierte que la apertura no corresponde a una compra', () => {
    const apertura = fila({ clase: 'apertura', documento_tipo: 'recepcion' });
    expect(detalleDelMovimiento(apertura)).toContain('no corresponde a una compra');
  });

  it('explica la salida a consumo con el area solicitante', () => {
    const salida = fila({
      clase: 'salida_consumo',
      signo: 'salida',
      documento_tipo: 'acta_entrega',
      area_nombre: 'Consulta externa',
      proveedor_razon_social: null,
    });
    expect(detalleDelMovimiento(salida)).toBe('Área solicitante: Consulta externa');
  });

  it('nombra el otro extremo del traslado segun el sentido de la fila', () => {
    const salida = fila({
      clase: 'traslado',
      signo: 'salida',
      documento_tipo: 'traslado',
      almacen_origen: '01',
      almacen_origen_nombre: 'Almacén central',
      almacen_destino: '02',
      almacen_destino_nombre: 'Almacén laboratorio',
    });
    expect(detalleDelMovimiento(salida)).toBe('Destino: 02 Almacén laboratorio');
    expect(detalleDelMovimiento({ ...salida, signo: 'entrada' })).toBe(
      'Origen: 01 Almacén central',
    );
  });

  it('muestra el codigo del almacen cuando no puede leer su nombre', () => {
    const salida = fila({
      clase: 'traslado',
      signo: 'salida',
      documento_tipo: 'traslado',
      almacen_destino: '02',
      almacen_destino_nombre: null,
    });
    expect(detalleDelMovimiento(salida)).toBe('Destino: 02');
  });

  it('lleva al detalle la justificacion del ajuste de toma fisica', () => {
    const ajuste = fila({
      clase: 'ajuste',
      signo: 'salida',
      documento_tipo: 'toma_inventario',
      justificacion: 'Ajuste por toma de inventario fisico TI-2026-000006',
    });
    expect(detalleDelMovimiento(ajuste)).toContain('TI-2026-000006');
  });

  // La justificacion de la anulacion nace con la referencia al documento anulado por delante
  // (anular_documento la escribe asi), de modo que el detalle alcanza para saber que se deshizo.
  it('deja ver cual documento anula la reversion', () => {
    const reversion = fila({
      clase: 'reversion',
      signo: 'salida',
      documento_tipo: 'anulacion',
      justificacion: 'Anula el documento 2026-LV-000148. Factura equivocada.',
    });
    expect(detalleDelMovimiento(reversion)).toContain('2026-LV-000148');
  });

  // Un detalle que no se puede leer se deja vacio. Es el caso de la cabecera que la RLS de documento
  // oculta a quien si ve el movimiento: afirmar algo ahi seria afirmar lo que no se sabe.
  it('devuelve vacio cuando la cabecera del documento no se puede leer', () => {
    const sinCabecera = fila({
      documento_tipo: null,
      documento_estado: null,
      proveedor_razon_social: null,
      numero_factura: null,
    });
    expect(detalleDelMovimiento(sinCabecera)).toBe('');
  });
});

describe('documentoDeOrigen', () => {
  it('nombra la clase de documento que origino el movimiento', () => {
    expect(documentoDeOrigen(fila({ documento_tipo: 'acta_entrega' }))).toBe(
      'Acta de entrega',
    );
  });

  // Los movimientos de un documento anulado siguen en el kardex porque ningun registro grabado se
  // borra. Si la fila no dijera que el documento esta anulado, el mismo hecho se contaria dos veces.
  it('advierte que el documento esta anulado', () => {
    expect(
      documentoDeOrigen(
        fila({ documento_tipo: 'recepcion', documento_estado: 'anulada' }),
      ),
    ).toBe('Acta de recepción · anulado');
  });

  it('devuelve vacio cuando la cabecera no se puede leer', () => {
    expect(
      documentoDeOrigen(fila({ documento_tipo: null, documento_estado: null })),
    ).toBe('');
  });
});
