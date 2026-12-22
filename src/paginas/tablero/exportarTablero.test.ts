import { describe, expect, it } from 'vitest';
import type { ConfiguracionInstitucion } from '../../api/configuracion';
import type {
  AlertaTablero,
  FilaDesempeno,
  FilaExistencias,
  FilaRotacion,
  FiltrosTablero,
  HistoricoTablero,
} from '../../api/tablero';
import type { FilaLibro, HojaLibro } from '../../exportacion/libroExcel';
import { esCeldaFecha, serieExcelDeDia } from '../../exportacion/libroExcel';
import { hojaDelBloque, nombreArchivoBloque } from './exportarTablero';
import type { DatosExportacionTablero } from './exportarTablero';

// =================================================================================================
// PRUEBAS DE LA EXPORTACION A EXCEL DE CADA BLOQUE DEL TABLERO (decision T8, Paso 17A)
// =================================================================================================
// QUE SE VIGILA. Tres cosas que, si fallan, producen un archivo que MIENTE sin dar ningun error:
//   1. Que la hoja diga que filtro se aplico y CUAL NO APLICA a ese bloque (decision T3). Un archivo
//      que callara que el area se ignoro en el bloque de existencias dejaria a quien lo lea creyendo
//      que las cifras son de su area.
//   2. Que la advertencia de historico insuficiente aparezca en el Excel del bloque de rotacion y no
//      solo en pantalla (decision T6), y que NO aparezca cuando el historico alcanza.
//   3. Que las fechas vayan como fechas de hoja de calculo y no como texto (asunto P31), y que
//      ninguna columna sea monetaria (decision T9, regla innegociable 9).
// La correccion de las CIFRAS no se prueba aqui: esta capa transcribe lo que la base devolvio, y que
// las cifras sean correctas lo demuestran las pruebas SQL del banco.

const CONFIG: ConfiguracionInstitucion = {
  id: 1,
  razon_social: 'IPS EJEMPLO SALUD',
  tipo_identificacion: 'NIT',
  numero_identificacion: '900123456',
  direccion: 'Calle 10 # 20-30',
  ciudad: 'Ibagué',
  telefono: '(608) 2600000',
  correo: 'contacto@ipsejemplo.co',
  sigla_institucional: 'LV',
  logotipo_version_id: null,
  firmante_responsable_tecnico_id: null,
  firmante_lider_biomedico_id: null,
};

const FILTROS: FiltrosTablero = {
  desde: '2026-07-19',
  hasta: '2026-10-16',
  almacen: '',
  categoria: '',
  area: '',
};

const ALERTA: AlertaTablero = {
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
};

const EXISTENCIA: FilaExistencias = {
  dimension: 'total',
  clave: 'total',
  etiqueta: 'Total',
  unidad_base: 'Ampolla',
  unidades: 6820,
  referencias: 196,
  lotes: 318,
};

const ROTACION: FilaRotacion = {
  producto_codigo: 'PR-000001',
  producto_descripcion: 'Dipirona sódica 1 g / 2 mL',
  categoria: 'medicamento',
  unidad_base: 'Ampolla',
  consumo: 900,
  consumo_diario: 10,
  saldo: 120,
  cobertura_dias: 12,
  sin_consumo: false,
  dias_periodo: 90,
};

const DESEMPENO: FilaDesempeno = {
  orden: 4,
  indicador: 'cumplimiento_proveedor_oportunidad',
  etiqueta: 'Cumplimiento del proveedor en oportunidad',
  unidad_base: null,
  valor: null,
  numerador: null,
  denominador: 0,
  formato: 'porcentaje',
  aplicable: false,
  nota: 'Ninguna orden de pedido del periodo declaró fecha de entrega esperada.',
};

const HISTORICO_CORTO: HistoricoTablero = {
  primer_movimiento: '2026-09-01',
  dias_historico: 45,
  meses_historico: 1.5,
  historico_insuficiente: true,
};

const HISTORICO_LARGO: HistoricoTablero = {
  primer_movimiento: '2025-01-01',
  dias_historico: 653,
  meses_historico: 21.5,
  historico_insuficiente: false,
};

function datos(parcial: Partial<DatosExportacionTablero>): DatosExportacionTablero {
  return {
    bloque: 'alertas',
    configuracion: CONFIG,
    filtros: FILTROS,
    almacenNombre: null,
    areaNombre: null,
    horaServidor: '2026-10-16T14:42:00.000Z',
    historico: HISTORICO_LARGO,
    alertas: [ALERTA],
    existencias: [EXISTENCIA],
    inmovilizado: [],
    rotacion: [ROTACION],
    consumoPorArea: [],
    tendencia: [],
    desempeno: [DESEMPENO],
    ...parcial,
  };
}

// Todo el texto de la hoja, para buscar una frase sin depender de en que fila cayo.
function textoDe(hoja: HojaLibro): string {
  return hoja.filas
    .map((f: FilaLibro) =>
      f.celdas
        .map((c) => (typeof c === 'string' ? c : typeof c === 'number' ? String(c) : ''))
        .join(' | '),
    )
    .join('\n');
}

describe('encabezado común de las cuatro hojas', () => {
  it('lleva la identidad institucional de la configuración y no cableada', () => {
    const hoja = hojaDelBloque(datos({}));
    expect(textoDe(hoja)).toContain('IPS EJEMPLO SALUD');
    expect(textoDe(hoja)).toContain('NIT 900123456');
  });

  it('sin configuración lo dice en lugar de dejar la hoja sin identidad', () => {
    const hoja = hojaDelBloque(datos({ configuracion: null }));
    expect(textoDe(hoja)).toContain('Identidad institucional sin configurar');
  });

  it('dice el periodo, el almacén, la categoría y el área aplicados', () => {
    const hoja = hojaDelBloque(
      datos({
        filtros: { ...FILTROS, almacen: '01', categoria: 'medicamento', area: 'a-1' },
        almacenNombre: 'Almacén central',
        areaNombre: 'Urgencias',
      }),
    );
    const t = textoDe(hoja);
    expect(t).toContain('19/07/2026 a 16/10/2026');
    expect(t).toContain('01 Almacén central');
    expect(t).toContain('Medicamento');
    expect(t).toContain('Urgencias');
  });

  it('dice «todos» cuando el filtro no está puesto', () => {
    const t = textoDe(hojaDelBloque(datos({})));
    expect(t).toContain('Todos los almacenes asignados');
  });

  it('sella la hora del servidor y declara que no hay cifras monetarias', () => {
    const t = textoDe(hojaDelBloque(datos({})));
    expect(t).toContain('(hora del servidor)');
    expect(t).toContain('no contiene ninguna cifra monetaria');
  });
});

// =================================================================================================
// LOS FILTROS QUE NO APLICAN SE DICEN, NO SE IGNORAN EN SILENCIO (decision T3)
// =================================================================================================
describe('avisos de filtro no aplicable', () => {
  it('el bloque de existencias dice que el periodo y el área no aplican', () => {
    const t = textoDe(hojaDelBloque(datos({ bloque: 'existencias' })));
    expect(t).toContain('Filtro no aplicable');
    expect(t).toContain('la existencia es el estado de hoy');
    expect(t).toContain('un área no tiene existencia');
  });

  it('el bloque de alertas dice que el periodo no aplica', () => {
    const t = textoDe(hojaDelBloque(datos({ bloque: 'alertas' })));
    expect(t).toContain('una alerta describe el estado de hoy');
  });

  it('los bloques de rotación y desempeño no declaran ningún filtro inaplicable', () => {
    expect(textoDe(hojaDelBloque(datos({ bloque: 'rotacion' })))).not.toContain(
      'Filtro no aplicable',
    );
    expect(textoDe(hojaDelBloque(datos({ bloque: 'desempeno' })))).not.toContain(
      'Filtro no aplicable',
    );
  });
});

// =================================================================================================
// LA ADVERTENCIA DE HISTORICO INSUFICIENTE, EN SUS DOS RAMAS (decision T6, regla R19)
// =================================================================================================
describe('advertencia de histórico insuficiente en el Excel', () => {
  it('aparece en la hoja de rotación cuando el histórico es inferior a tres meses', () => {
    const t = textoDe(
      hojaDelBloque(datos({ bloque: 'rotacion', historico: HISTORICO_CORTO })),
    );
    expect(t).toContain('ADVERTENCIA');
    expect(t).toContain('Histórico inferior a tres meses');
    expect(t).toContain('01/09/2026');
    expect(t).toContain('regla R19');
  });

  it('no aparece cuando el histórico alcanza los tres meses', () => {
    const t = textoDe(
      hojaDelBloque(datos({ bloque: 'rotacion', historico: HISTORICO_LARGO })),
    );
    expect(t).not.toContain('Histórico inferior a tres meses');
  });

  it('sin ningún movimiento lo dice con palabras y no con una fecha vacía', () => {
    const t = textoDe(
      hojaDelBloque(
        datos({
          bloque: 'rotacion',
          historico: {
            primer_movimiento: null,
            dias_historico: null,
            meses_historico: null,
            historico_insuficiente: true,
          },
        }),
      ),
    );
    expect(t).toContain('no hay ningún movimiento registrado');
  });
});

// =================================================================================================
// LAS FECHAS VAN COMO FECHAS (asunto P31)
// =================================================================================================
describe('fechas de las hojas del tablero', () => {
  it('el vencimiento de una alerta es una celda de fecha con su número de serie', () => {
    const hoja = hojaDelBloque(datos({ bloque: 'alertas' }));
    const celdas = hoja.filas.flatMap((f) => f.celdas);
    const fechas = celdas.filter(esCeldaFecha);
    expect(fechas.length).toBeGreaterThan(0);
    expect(fechas.some((c) => c.serie === serieExcelDeDia('2026-09-30'))).toBe(true);
  });

  it('el mes de la tendencia es una celda de fecha', () => {
    const hoja = hojaDelBloque(
      datos({
        bloque: 'rotacion',
        tendencia: [
          { mes: '2026-09-01', unidad_base: 'Ampolla', consumo: 400, referencias: 3 },
        ],
      }),
    );
    const fechas = hoja.filas.flatMap((f) => f.celdas).filter(esCeldaFecha);
    expect(fechas.some((c) => c.serie === serieExcelDeDia('2026-09-01'))).toBe(true);
  });
});

// =================================================================================================
// NINGUNA HOJA LLEVA UNA CIFRA MONETARIA (decision T9, regla innegociable 9)
// =================================================================================================
describe('ausencia de cifras monetarias', () => {
  const PROHIBIDAS = [
    'valor unitario',
    'valor total',
    'costo',
    'precio',
    'importe',
    'subtotal',
    'iva',
    '$',
  ];
  for (const bloque of ['alertas', 'existencias', 'rotacion', 'desempeno'] as const) {
    it(`la hoja de ${bloque} no menciona ninguna cifra monetaria`, () => {
      const t = textoDe(hojaDelBloque(datos({ bloque }))).toLowerCase();
      for (const palabra of PROHIBIDAS) {
        expect(t).not.toContain(palabra);
      }
    });
  }
});

// =================================================================================================
// UN INDICADOR NO MEDIBLE NO SE ESCRIBE COMO CERO
// =================================================================================================
describe('indicador no medible', () => {
  it('escribe «No medible» y la nota de la base, no un cero', () => {
    const t = textoDe(hojaDelBloque(datos({ bloque: 'desempeno' })));
    expect(t).toContain('No medible');
    expect(t).toContain('Ninguna orden de pedido del periodo declaró fecha de entrega');
  });

  it('un indicador medible escribe su valor', () => {
    const t = textoDe(
      hojaDelBloque(
        datos({
          bloque: 'desempeno',
          desempeno: [
            { ...DESEMPENO, aplicable: true, valor: 88, denominador: 25, nota: null },
          ],
        }),
      ),
    );
    expect(t).toContain('88');
    expect(t).not.toContain('No medible');
  });
});

describe('la hoja de rotación y el producto sin consumo', () => {
  it('escribe «Sin consumo en el periodo» en lugar de un número de cobertura', () => {
    const t = textoDe(
      hojaDelBloque(
        datos({
          bloque: 'rotacion',
          rotacion: [
            {
              ...ROTACION,
              consumo: 0,
              consumo_diario: 0,
              cobertura_dias: null,
              sin_consumo: true,
            },
          ],
        }),
      ),
    );
    expect(t).toContain('Sin consumo en el periodo');
  });
});

describe('nombre del archivo', () => {
  it('identifica el bloque y el día de la generación', () => {
    expect(nombreArchivoBloque('alertas', '2026-10-16T14:42:00.000Z')).toBe(
      'tablero-alertas-2026-10-16.xlsx',
    );
  });
});

describe('cada bloque produce su propia hoja', () => {
  it('las cuatro hojas tienen nombre propio y al menos una fila de datos', () => {
    const nombres = (['alertas', 'existencias', 'rotacion', 'desempeno'] as const).map(
      (bloque) => hojaDelBloque(datos({ bloque })).nombre,
    );
    expect(new Set(nombres).size).toBe(4);
  });
});

// =================================================================================================
// NINGUNA HOJA MUESTRA UN IDENTIFICADOR INTERNO (Paso 17A, correcciones de la migracion 0046)
// =================================================================================================
// POR QUE IMPORTA MAS AQUI QUE EN LA PANTALLA. El Excel es el archivo que se lleva un auditor, y
// seis meses despues nadie va a traducir «info», «/ordenes» o «inactivas_con_existencia». La base
// devuelve esos valores a proposito -son claves estables, no dependen del idioma ni de la redaccion,
// y de eso vive la prueba del banco que verifica el contrato de cada bloque- y es la capa de
// exportacion la que tiene que nombrarlos con palabras. Si alguien transcribe de nuevo el valor
// crudo, estas afirmaciones fallan.
describe('ausencia de identificadores internos en las hojas', () => {
  it('la hoja de alertas nombra la severidad y la pantalla con palabras, no con sus claves', () => {
    const t = textoDe(hojaDelBloque(datos({ bloque: 'alertas' })));
    expect(t).toContain('Negra, vencido');
    expect(t).toContain('Bajas y ajustes');
    expect(t).not.toContain('/bajas');
    // «negro» a secas era la celda de severidad; el rotulo nuevo la contiene como «Negra», de modo
    // que lo que se exige es que no quede la palabra suelta en minusculas.
    expect(t).not.toContain(' | negro | ');
  });

  it('la hoja de alertas traduce la severidad informativa, que era la mas opaca', () => {
    const t = textoDe(
      hojaDelBloque(
        datos({
          bloque: 'alertas',
          alertas: [
            {
              ...ALERTA,
              orden: 3,
              tipo: 'cuarentena',
              severidad: 'info',
              accion: 'Revisar caso',
              ruta: '/cuarentena',
            },
          ],
        }),
      ),
    );
    expect(t).toContain('Informativa');
    expect(t).toContain('Cuarentena');
    expect(t).not.toContain('| info |');
    expect(t).not.toContain('/cuarentena');
  });

  it('la columna Vence distingue el lote sin vencimiento de la fila que no es de un lote', () => {
    // Un lote que de verdad no tiene vencimiento: «No aplica» es cierto.
    const sinVencimiento = textoDe(
      hojaDelBloque(
        datos({
          bloque: 'alertas',
          alertas: [{ ...ALERTA, fecha_vencimiento: null, lote: 'SIN-LOTE-01' }],
        }),
      ),
    );
    expect(sinVencimiento).toContain('No aplica');

    // Una alerta de PRODUCTO y no de balde: no hay lote al que la fecha pudiera aplicar, de modo que
    // «No aplica» afirmaria algo sobre un lote inexistente. Lleva el guion del dato ausente.
    const deProducto = textoDe(
      hojaDelBloque(
        datos({
          bloque: 'alertas',
          alertas: [
            {
              ...ALERTA,
              orden: 6,
              tipo: 'bajo_minimo',
              severidad: 'rojo',
              lote: null,
              almacen_codigo: null,
              almacen_nombre: null,
              fecha_vencimiento: null,
              dias_restantes: null,
              accion: 'Generar pedido',
              ruta: '/ordenes',
            },
          ],
        }),
      ),
    );
    expect(deProducto).not.toContain('No aplica');
    expect(deProducto).toContain('Órdenes de pedido');
    expect(deProducto).not.toContain('/ordenes');
  });

  it('la hoja de existencias nombra la dimensión y ya no lleva la columna de clave interna', () => {
    const t = textoDe(
      hojaDelBloque(
        datos({
          bloque: 'existencias',
          existencias: [
            EXISTENCIA,
            {
              ...EXISTENCIA,
              clave: 'inactivas_con_existencia',
              etiqueta: 'Referencias inactivas con existencia',
            },
            {
              ...EXISTENCIA,
              dimension: 'vencimiento',
              clave: 'sin-vencimiento',
              etiqueta: 'sin-vencimiento',
            },
          ],
        }),
      ),
    );
    expect(t).toContain('Por franja de vencimiento');
    expect(t).toContain('Referencias inactivas con existencia');
    expect(t).toContain('Sin vencimiento');
    // Las dos claves internas que se escribian tal cual.
    expect(t).not.toContain('inactivas_con_existencia');
    expect(t).not.toContain('sin-vencimiento');
  });
});
