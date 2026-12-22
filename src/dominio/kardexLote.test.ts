import { describe, expect, it } from 'vitest';
import {
  registroSanitarioDeLaEntrada,
  vencimientoDeLaEntrada,
  type DatosEntradaDelLote,
} from './kardexLote';

// Pruebas de que amparaba un lote cuando entro (Paso 14, M09).
//
// QUE SE VIGILA. El propietario encontro en el recorrido manual del cierre que la tarjeta "Registro
// sanitario" del kardex decia "Sin registro sanitario" para un MEDICAMENTO cuya recepcion exige
// registro sanitario con MDR01. La causa, comprobada funcion por funcion: la unica que graba
// registro_sanitario_id en movimiento_kardex es registrar_recepcion. registrar_salida,
// registrar_traslado, registrar_devolucion_proveedor, grabar_toma_inventario y decidir_solicitud
// escriben sus movimientos SIN ese dato, y con razon, porque el registro sanitario ampara una
// ENTRADA de mercancia y no una salida ni una correccion. La tarjeta leia el ULTIMO movimiento del
// lote, de modo que se quedaba en blanco en cuanto ese ultimo movimiento no era la recepcion: el
// caso de casi cualquier lote en uso. La baja aprobada del recorrido solo lo hizo visible.
//
// La primera prueba reproduce exactamente ese escenario y falla con la version anterior.

function mov(parcial: Partial<DatosEntradaDelLote>): DatosEntradaDelLote {
  return {
    signo: 'entrada',
    clase: 'recepcion',
    documento_estado: 'cerrada',
    registro_sanitario_id: null,
    fecha_vencimiento: null,
    ...parcial,
  };
}

describe('registroSanitarioDeLaEntrada', () => {
  // EL ESCENARIO DEL DEFECTO. Recepcion con registro, despues un despacho y una baja aprobada, que
  // no lo llevan. Leyendo el ultimo movimiento el resultado era nulo; leyendo la entrada es 7.
  it('devuelve el registro de la entrada aunque el ultimo movimiento no lo lleve', () => {
    const movimientos = [
      mov({
        signo: 'entrada',
        registro_sanitario_id: 7,
        fecha_vencimiento: '2027-01-30',
      }),
      mov({ signo: 'salida' }),
      mov({ signo: 'salida' }),
    ];
    expect(registroSanitarioDeLaEntrada(movimientos)).toBe(7);
  });

  // Si el registro se renovo entre dos entradas, vale el mas reciente. Era la intencion original de
  // la tarjeta y se conserva: lo que cambia es que ahora solo miran las ENTRADAS.
  it('con dos entradas devuelve el registro de la mas reciente', () => {
    const movimientos = [
      mov({ signo: 'entrada', registro_sanitario_id: 7 }),
      mov({ signo: 'salida' }),
      mov({ signo: 'entrada', registro_sanitario_id: 9 }),
      mov({ signo: 'salida' }),
    ];
    expect(registroSanitarioDeLaEntrada(movimientos)).toBe(9);
  });

  // UN REGISTRO QUE LLEGO EN UNA RECEPCION ANULADA NO AMPARA NADA. Es el mismo criterio con el que
  // vencimiento_de_lote descarta lo anulado en la base para el bloqueo por vencimiento.
  it('descarta la entrada de un documento anulado', () => {
    const movimientos = [
      mov({ signo: 'entrada', registro_sanitario_id: 7, documento_estado: 'anulada' }),
      mov({ signo: 'salida', documento_estado: 'anulada' }),
    ];
    expect(registroSanitarioDeLaEntrada(movimientos)).toBeNull();
  });

  it('prefiere la entrada viva cuando conviven con una anulada', () => {
    const movimientos = [
      mov({ signo: 'entrada', registro_sanitario_id: 7, documento_estado: 'anulada' }),
      mov({ signo: 'entrada', registro_sanitario_id: 9 }),
    ];
    expect(registroSanitarioDeLaEntrada(movimientos)).toBe(9);
  });

  // Un insumo entra sin registro sanitario con toda legitimidad, y entonces la tarjeta lo dice en
  // lugar de inventar uno.
  it('devuelve nulo cuando ninguna entrada trae registro', () => {
    expect(registroSanitarioDeLaEntrada([mov({ signo: 'entrada' })])).toBeNull();
  });

  it('devuelve nulo sin movimientos', () => {
    expect(registroSanitarioDeLaEntrada([])).toBeNull();
  });

  // LA REVERSION DE UNA SALIDA NO ES UNA ENTRADA DEL LOTE, aunque su signo lo sea. Lo senalo la
  // auditoria de este paso: anular una salida produce un movimiento de signo entrada y clase
  // reversion, en un documento de anulacion que NO queda en estado anulada, y que COPIA el registro
  // del movimiento original. Sin el filtro de clase contaria como entrada, y el criterio dejaria de
  // ser el que aplica la base en vencimiento_de_lote.
  it('descarta la reversion de una salida, que tiene signo entrada pero no es una entrada', () => {
    const movimientos = [
      mov({ signo: 'salida', clase: 'salida_consumo', documento_estado: 'anulada' }),
      mov({ signo: 'entrada', clase: 'reversion', registro_sanitario_id: 7 }),
    ];
    expect(registroSanitarioDeLaEntrada(movimientos)).toBeNull();
  });

  // Caso que la version anterior resolvia por casualidad: si lo unico que hay es la recepcion, el
  // ultimo movimiento Y la entrada son el mismo. La prueba lo fija para que la correccion no se
  // lea como un cambio de comportamiento donde no lo hay.
  it('coincide con el ultimo movimiento cuando el lote solo tiene su recepcion', () => {
    expect(
      registroSanitarioDeLaEntrada([mov({ signo: 'entrada', registro_sanitario_id: 7 })]),
    ).toBe(7);
  });
});

describe('vencimientoDeLaEntrada', () => {
  // El mismo defecto alcanzaba a la fecha de vencimiento de la cabecera. Hoy la baja y el ajuste si
  // copian la fecha, pero la cabecera no debe depender de que la copien.
  it('devuelve el vencimiento de la entrada aunque el ultimo movimiento no lo lleve', () => {
    const movimientos = [
      mov({ signo: 'entrada', fecha_vencimiento: '2027-01-30' }),
      mov({ signo: 'salida' }),
    ];
    expect(vencimientoDeLaEntrada(movimientos)).toBe('2027-01-30');
  });

  it('descarta la entrada anulada, que es la que pudo traer la fecha equivocada', () => {
    const movimientos = [
      mov({
        signo: 'entrada',
        fecha_vencimiento: '2029-12-31',
        documento_estado: 'anulada',
      }),
      mov({ signo: 'entrada', fecha_vencimiento: '2028-01-01' }),
    ];
    expect(vencimientoDeLaEntrada(movimientos)).toBe('2028-01-01');
  });

  it('devuelve nulo para un lote sin fecha, que es el caso legitimo de un insumo', () => {
    expect(vencimientoDeLaEntrada([mov({ signo: 'entrada' })])).toBeNull();
  });

  // EL CASO DE LA RECEPCION ANULADA, que es el que justifica haber quitado el respaldo al ultimo
  // movimiento en la capa de datos. El balde conserva dos movimientos -la entrada anulada y su
  // reversion, que copia la fecha equivocada- y la base devuelve NULO para ese lote, de modo que el
  // bloqueo por vencimiento no rige. Si esta funcion devolviera la fecha copiada, la cabecera
  // afirmaria un vencimiento que la base ignora.
  it('devuelve nulo cuando la recepcion se anulo, igual que la base', () => {
    const movimientos = [
      mov({
        signo: 'entrada',
        clase: 'recepcion',
        fecha_vencimiento: '2029-12-31',
        documento_estado: 'anulada',
      }),
      mov({ signo: 'salida', clase: 'reversion', fecha_vencimiento: '2029-12-31' }),
    ];
    expect(vencimientoDeLaEntrada(movimientos)).toBeNull();
    expect(registroSanitarioDeLaEntrada(movimientos)).toBeNull();
  });
});
