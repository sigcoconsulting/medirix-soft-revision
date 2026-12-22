import { describe, expect, it } from 'vitest';
import type { ConfiguracionInstitucion } from '../../api/configuracion';
import type { CabeceraKardex, FiltroKardex, MovimientoKardex } from '../../api/kardex';
import type { FilaLibro } from '../../exportacion/libroExcel';
import { hojaXml, serieExcelDeDia } from '../../exportacion/libroExcel';
import { COLUMNAS_KARDEX, hojaDelKardex, nombreArchivoKardex } from './exportarKardex';
import type { DatosExportacionKardex } from './exportarKardex';

// Pruebas de la hoja de Excel del kardex. El archivo es evidencia en visita de habilitacion, de modo
// que lo que se vigila es que diga la verdad y la diga completa: que el encabezado institucional
// venga de la configuracion y no este cableado, que el saldo sea el que calculo la base y no uno
// recalculado aqui, que el estado de vencimiento vaya escrito y no solo pintado, y que no aparezca
// ninguna cifra de valor.

const CONFIGURACION: ConfiguracionInstitucion = {
  id: 1,
  razon_social: 'IPS Ejemplo Salud',
  tipo_identificacion: 'NIT',
  numero_identificacion: '900123456-7',
  direccion: 'Calle 10 # 5-20',
  ciudad: 'Neiva',
  telefono: '6088712345',
  correo: 'calidad@ipsejemplo.co',
  sigla_institucional: 'LV',
  logotipo_version_id: null,
  firmante_responsable_tecnico_id: null,
  firmante_lider_biomedico_id: null,
};

const CABECERA: CabeceraKardex = {
  producto_codigo: 'MED-0001',
  descripcion: 'Cefazolina 1 g polvo para inyección',
  categoria: 'medicamento',
  unidad_base: 'Vial',
  condicion_conservacion: 'ambiente_menor_25',
  lote: 'CF-41007',
  fecha_vencimiento: '2027-01-30',
  registro_sanitario_numero: 'INVIMA 2019M-0019876',
  registro_sanitario_estado: 'vigente',
  registro_sanitario_vence: '2029-02-11',
};

const FILTRO: FiltroKardex = {
  producto: 'MED-0001',
  lote: 'CF-41007',
  almacen: '01',
  desde: '2026-09-01',
  hasta: '2026-10-16',
};

function movimiento(parcial: Partial<MovimientoKardex>): MovimientoKardex {
  return {
    id: 1,
    fecha_hora: '2026-10-16T14:42:00.000Z',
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

function datos(parcial: Partial<DatosExportacionKardex> = {}): DatosExportacionKardex {
  return {
    configuracion: CONFIGURACION,
    cabecera: CABECERA,
    filtro: FILTRO,
    movimientos: [movimiento({})],
    horaServidor: '2026-10-16T14:42:00.000Z',
    // Dia institucional del mismo instante en America/Bogota. Antes la hoja derivaba el dia de la
    // marca de tiempo; desde el asunto P42 lo recibe resuelto (Paso 15, Tarea B).
    hoy: '2026-10-16',
    umbralVerdeMeses: 6,
    umbralAmarilloMeses: 3,
    saldoCalculado: 205,
    fechaCorte: null,
    ...parcial,
  };
}

// Devuelve el indice de la fila de rotulos de columna, que es la que inicia la tabla.
function filaDeRotulos(hoja: ReturnType<typeof hojaDelKardex>): number {
  return hoja.filas.findIndex((f) => f.celdas[0] === COLUMNAS_KARDEX[0]);
}

// Las filas se piden por indice a traves de este ayudante y no con hoja.filas[n] directo: una fila
// que no existe tiene que romper la prueba ahi mismo, porque afirmar sobre una fila ausente la
// dejaria pasar en verde por el motivo equivocado.
function filaEn(hoja: ReturnType<typeof hojaDelKardex>, indice: number): FilaLibro {
  const fila = hoja.filas[indice];
  if (!fila) {
    throw new Error(`La hoja no tiene fila en el índice ${indice}`);
  }
  return fila;
}

function celdasDeTexto(hoja: ReturnType<typeof hojaDelKardex>): string[] {
  return hoja.filas.flatMap((f) =>
    f.celdas.filter((c): c is string => typeof c === 'string'),
  );
}

describe('hojaDelKardex', () => {
  it('abre con el encabezado institucional tomado de la configuracion', () => {
    const hoja = hojaDelKardex(datos());
    expect(filaEn(hoja, 0).celdas[0]).toBe('IPS Ejemplo Salud');
    expect(filaEn(hoja, 0).negrita).toBe(true);
    const textos = celdasDeTexto(hoja);
    expect(textos).toContain('NIT 900123456-7');
    expect(textos).toContain('Calle 10 # 5-20, Neiva');
  });

  // El encabezado NO esta cableado: si la institucion cambia, el archivo cambia con ella.
  it('no cablea el nombre de ninguna institucion', () => {
    const otra = { ...CONFIGURACION, razon_social: 'Clínica del Norte S.A.S.' };
    const hoja = hojaDelKardex(datos({ configuracion: otra }));
    expect(filaEn(hoja, 0).celdas[0]).toBe('Clínica del Norte S.A.S.');
    expect(celdasDeTexto(hoja).join(' ')).not.toContain('Ejemplo Salud');
  });

  it('deja constancia de la consulta que produjo el archivo', () => {
    const texto = celdasDeTexto(hojaDelKardex(datos())).join(' | ');
    expect(texto).toContain('Producto MED-0001');
    expect(texto).toContain('lote CF-41007');
    expect(texto).toContain('almacén 01');
    expect(texto).toContain('del 01/09/2026 al 16/10/2026');
  });

  it('dice cuando se genero y que ese reloj es el del servidor', () => {
    const texto = celdasDeTexto(hojaDelKardex(datos())).join(' | ');
    expect(texto).toContain('hora del servidor');
  });

  // El saldo viaja con su procedencia escrita. Es la misma advertencia que la pantalla muestra en el
  // aviso: el numero no es un campo editable y no esta almacenado en ninguna parte.
  it('declara el saldo calculado y advierte que no se almacena', () => {
    const hoja = hojaDelKardex(datos());
    const fila = hoja.filas.find((f) => f.celdas[0] === 'Saldo calculado');
    expect(fila).toBeDefined();
    expect(fila?.celdas[1]).toBe(205);
    expect(String(fila?.celdas[2])).toContain('no se almacena');
  });

  it('nombra la fecha de corte cuando se reconstruyo una fecha pasada', () => {
    const hoja = hojaDelKardex(datos({ fechaCorte: '2026-09-30', saldoCalculado: 125 }));
    const fila = hoja.filas.find((f) =>
      String(f.celdas[0]).startsWith('Saldo calculado'),
    );
    expect(fila?.celdas[0]).toBe('Saldo calculado al 30/09/2026');
    expect(fila?.celdas[1]).toBe(125);
  });

  it('escribe los trece rotulos de columna en una sola fila resaltada', () => {
    const hoja = hojaDelKardex(datos());
    const indice = filaDeRotulos(hoja);
    expect(indice).toBeGreaterThan(0);
    expect(filaEn(hoja, indice).celdas).toEqual([...COLUMNAS_KARDEX]);
    expect(filaEn(hoja, indice).negrita).toBe(true);
    expect(hoja.anchos?.length).toBe(COLUMNAS_KARDEX.length);
  });

  // ESTA ES LA PRUEBA QUE IMPORTA DEL ARCHIVO. El saldo de cada fila es el que calculo la base y se
  // transcribe sin tocar. Se le pasan a proposito valores que una suma hecha aqui NO reproduciria:
  // si alguien pusiera a este modulo a acumular por su cuenta, estos numeros cambiarian.
  it('transcribe el saldo acumulado de la base sin recalcularlo', () => {
    const hoja = hojaDelKardex(
      datos({
        movimientos: [
          movimiento({ id: 1, signo: 'entrada', cantidad: 220, saldo_acumulado: 220 }),
          movimiento({ id: 2, signo: 'salida', cantidad: 60, saldo_acumulado: 160 }),
          movimiento({ id: 3, signo: 'entrada', cantidad: 120, saldo_acumulado: 280 }),
        ],
      }),
    );
    const indice = filaDeRotulos(hoja);
    const columnaSaldo = COLUMNAS_KARDEX.indexOf('Saldo');
    expect(filaEn(hoja, indice + 1).celdas[columnaSaldo]).toBe(220);
    expect(filaEn(hoja, indice + 2).celdas[columnaSaldo]).toBe(160);
    expect(filaEn(hoja, indice + 3).celdas[columnaSaldo]).toBe(280);
  });

  // La columna del signo contrario queda VACIA, no en cero. Un cero en la columna de salidas se lee
  // como una salida de cero unidades, que es un hecho que no ocurrio.
  it('deja vacia la columna del signo contrario en lugar de escribir un cero', () => {
    const hoja = hojaDelKardex(
      datos({ movimientos: [movimiento({ signo: 'salida', cantidad: 40 })] }),
    );
    const fila = filaEn(hoja, filaDeRotulos(hoja) + 1);
    expect(fila.celdas[COLUMNAS_KARDEX.indexOf('Entrada')]).toBeNull();
    expect(fila.celdas[COLUMNAS_KARDEX.indexOf('Salida')]).toBe(40);
  });

  // El estado del lote va ESCRITO. En la hoja no hay color, de modo que si no estuviera esta columna
  // el archivo no comunicaria el vencimiento a nadie (docs/06, R17).
  it('escribe el estado de vencimiento del lote en texto', () => {
    const hoja = hojaDelKardex(
      datos({
        // Vence dentro de poco mas de tres meses, con umbrales de seis y tres: alerta.
        movimientos: [movimiento({ fecha_vencimiento: '2027-01-30' })],
        horaServidor: '2026-10-16T14:42:00.000Z',
      }),
    );
    const fila = filaEn(hoja, filaDeRotulos(hoja) + 1);
    expect(fila.celdas[COLUMNAS_KARDEX.indexOf('Estado del lote')]).toBe('Alerta');
    // EL VENCIMIENTO DEJO DE SER TEXTO Y PASO A SER UNA FECHA DE HOJA DE CALCULO (asunto P31,
    // cerrado en el Paso 17A). La afirmacion es la misma -la columna dice de que fecha habla- pero
    // ahora se comprueba sobre la celda de fecha: su numero de serie y su texto de respaldo. El
    // archivo gana lo que antes no tenia: ordenar por esta columna ordena cronologicamente.
    expect(fila.celdas[COLUMNAS_KARDEX.indexOf('Vencimiento del lote')]).toEqual({
      clase: 'dia',
      serie: serieExcelDeDia('2027-01-30'),
      texto: '2027-01-30',
    });
  });

  it('marca el lote vencido, que es el que queda bloqueado', () => {
    const hoja = hojaDelKardex(
      datos({ movimientos: [movimiento({ fecha_vencimiento: '2026-01-10' })] }),
    );
    const fila = filaEn(hoja, filaDeRotulos(hoja) + 1);
    expect(fila.celdas[COLUMNAS_KARDEX.indexOf('Estado del lote')]).toBe('Vencido');
  });

  // El inventario no se valoriza (regla innegociable 9): ninguna columna ni celda puede hablar de
  // dinero.
  it('no lleva ninguna columna ni celda de valor', () => {
    const hoja = hojaDelKardex(datos());
    const texto = celdasDeTexto(hoja).join(' ').toLowerCase();
    for (const prohibido of ['valor', 'precio', 'costo', 'unitario', 'total $', '$']) {
      expect(texto).not.toContain(prohibido);
    }
  });

  it('distingue el inventario inicial de una compra tambien en el archivo', () => {
    const hoja = hojaDelKardex(
      datos({
        movimientos: [
          movimiento({ id: 1, clase: 'apertura', documento_tipo: 'recepcion' }),
          movimiento({ id: 2, clase: 'recepcion', documento_tipo: 'recepcion' }),
        ],
      }),
    );
    const indice = filaDeRotulos(hoja);
    const columna = COLUMNAS_KARDEX.indexOf('Tipo de movimiento');
    expect(filaEn(hoja, indice + 1).celdas[columna]).toBe(
      'Entrada por inventario inicial',
    );
    expect(filaEn(hoja, indice + 2).celdas[columna]).toBe('Entrada por recepción');
  });

  // Orden 18A. La justificacion de una baja la escribe una persona y viaja al archivo. Si empieza como
  // formula, la hoja debe recibirla como TEXTO con apostrofo y no como celda con formula.
  it('escribe como texto con apostrofo una justificacion que empieza como formula', () => {
    const maliciosa = '=HYPERLINK("http://ejemplo.invalid","clic")';
    const hoja = hojaDelKardex(
      datos({
        movimientos: [
          movimiento({ clase: 'baja', signo: 'salida', justificacion: maliciosa }),
        ],
      }),
    );
    const xml = hojaXml(hoja);
    const escapada =
      '&apos;=HYPERLINK(&quot;http://ejemplo.invalid&quot;,&quot;clic&quot;)';
    expect(xml).toContain(
      `t="inlineStr"><is><t xml:space="preserve">${escapada}</t></is></c>`,
    );
    // En ningun sitio aparece como formula, ni con el signo igual pegado al inicio de un texto.
    expect(xml).not.toContain('<f>');
    expect(xml).not.toContain('<f ');
    expect(xml).not.toContain('preserve">=');
  });

  it('avisa cuando la consulta no devolvio movimientos', () => {
    const hoja = hojaDelKardex(datos({ movimientos: [], saldoCalculado: 0 }));
    expect(celdasDeTexto(hoja)).toContain('Sin movimientos en el rango consultado');
  });

  // Sin configuracion la hoja sale igual, con un guion donde iria la razon social. Perder el
  // encabezado es preferible a que la exportacion falle y el operario se quede sin evidencia.
  it('se arma aunque la configuracion no se pueda leer', () => {
    const hoja = hojaDelKardex(datos({ configuracion: null, cabecera: null }));
    expect(filaEn(hoja, 0).celdas[0]).toBe('—');
    expect(filaDeRotulos(hoja)).toBeGreaterThan(0);
  });
});

describe('nombreArchivoKardex', () => {
  it('identifica la consulta y lleva la extension de Excel', () => {
    expect(nombreArchivoKardex(FILTRO, '2026-10-16T14:42:00.000Z')).toBe(
      'kardex-MED-0001-CF-41007-2026-10-16.xlsx',
    );
  });

  it('dice cuando la consulta abarco todos los lotes', () => {
    expect(
      nombreArchivoKardex({ ...FILTRO, lote: null }, '2026-10-16T14:42:00.000Z'),
    ).toBe('kardex-MED-0001-todos-los-lotes-2026-10-16.xlsx');
  });

  // Un codigo de producto con tildes o espacios no puede producir un nombre que el sistema de
  // archivos rechace.
  it('reduce el nombre a lo que cualquier sistema de archivos admite', () => {
    const nombre = nombreArchivoKardex(
      { ...FILTRO, producto: 'MÉD 0002/á', lote: 'LOTE #1' },
      '2026-10-16T14:42:00.000Z',
    );
    expect(nombre).toBe('kardex-MED-0002-a-LOTE-1-2026-10-16.xlsx');
    expect(nombre).toMatch(/^[A-Za-z0-9._-]+\.xlsx$/);
  });
});
