import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import HojaConteoImpresa from './HojaConteoImpresa';
import type { LineaToma, TomaListado } from '../api/toma';
import type { ConfiguracionInstitucion } from '../api/configuracion';

// Prueba de interfaz de la hoja de conteo de inventario fisico impresa (Paso 15, M10). Se renderiza
// a HTML estatico con react-dom/server, sin montar en el DOM: basta inspeccionar el marcado.
//
// LO QUE ESTA PRUEBA DEMUESTRA Y LO QUE NO. Demuestra lo que el DOM puede decir: que el papel lleva
// los rotulos, los datos institucionales, las columnas que docs/07 y la decision D7 enumeran, el
// N/A en lo que no aplica a la categoria, los dos bloques de firma, y que NO imprime el saldo
// teorico. NO demuestra que ninguna celda desborde su columna ni que la negrita llegue al papel:
// eso es maquetacion, exige un motor que calcule cajas, y jsdom no calcula ninguna (offsetWidth y
// scrollWidth valen cero y @media print no se aplica). Esas dos cosas las vigilan los guardianes de
// npm run verificar -las DECLARACIONES- y se revisan A OJO sobre la hoja, como manda la restriccion
// 5 de documentos impresos de CLAUDE.md.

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

const TOMA: TomaListado = {
  id: 7,
  almacen_codigo: '01',
  almacen_nombre: 'Almacén central',
  almacen_tipo: 'general',
  nombre: 'Arqueo trimestral',
  estado: 'en_conteo',
  fecha_inicio: '2026-11-18T07:30:00-05:00',
  fecha_cierre: null,
  responsable_id: 'u-1',
  responsable_nombre: 'Andrés Torres',
  grabada_por: null,
  grabada_por_nombre: null,
  cancelada_en: null,
  cancelada_por: null,
  cancelada_por_nombre: null,
  motivo_cancelacion: null,
  marca_kardex: 1200,
  documento_consecutivo: null,
  lineas_total: 2,
  lineas_pendientes: 2,
  lineas_sin_diferencia: 0,
  lineas_faltante: 0,
  lineas_sobrante: 0,
  lineas_desactualizadas: 0,
  lineas_ajuste_distinto: 0,
  unidades_netas: 0,
  unidades_ajuste: 0,
};

// Un medicamento con lote y vencimiento, y un insumo sin lote ni vencimiento: las dos categorias
// que la hoja tiene que imprimir distinto.
const LINEAS: LineaToma[] = [
  {
    id: 101,
    toma_id: 7,
    almacen_codigo: '01',
    toma_estado: 'en_conteo',
    producto_codigo: 'PR-000088',
    producto_descripcion: 'Acetaminofén 500 mg tableta',
    categoria: 'medicamento',
    unidad_base: 'tableta',
    lote: 'DEMO-A1',
    fecha_vencimiento: '2028-06-30',
    // Cifras DELIBERADAMENTE improbables. La primera version de esta prueba usaba 200 y 500 y
    // fallo por una razon instructiva: «500» aparece en la descripcion «Acetaminofén 500 mg
    // tableta», de modo que la afirmacion no distinguia el saldo teorico de un numero legitimo del
    // nombre del producto. Con cifras que no pueden salir de ninguna otra parte del papel, la
    // afirmacion vuelve a significar lo que dice.
    saldo_teorico: 90731,
    conteo_fisico: null,
    diferencia: null,
    ajuste_aplicado: null,
    contado_por: null,
    contado_por_nombre: null,
    contado_en: null,
    marca_kardex_linea: null,
    saldo_actual: 90731,
    diferencia_calculada: null,
    clasificacion: 'pendiente',
    ajuste_previsto: null,
    ajuste_difiere: false,
    desactualizada: false,
  },
  {
    id: 102,
    toma_id: 7,
    almacen_codigo: '01',
    toma_estado: 'en_conteo',
    producto_codigo: 'PR-000401',
    producto_descripcion: 'Gasa estéril 10 x 10 cm',
    categoria: 'insumo',
    unidad_base: 'unidad',
    lote: null,
    fecha_vencimiento: null,
    saldo_teorico: 41822,
    conteo_fisico: null,
    diferencia: null,
    ajuste_aplicado: null,
    contado_por: null,
    contado_por_nombre: null,
    contado_en: null,
    marca_kardex_linea: null,
    saldo_actual: 41822,
    diferencia_calculada: null,
    clasificacion: 'pendiente',
    ajuste_previsto: null,
    ajuste_difiere: false,
    desactualizada: false,
  },
];

function papel(
  parcial: {
    toma?: TomaListado;
    lineas?: LineaToma[];
    configuracion?: ConfiguracionInstitucion | null;
    horaServidor?: string | null;
    fechaInicioDia?: string | null;
  } = {},
) {
  return renderToStaticMarkup(
    <HojaConteoImpresa
      toma={parcial.toma ?? TOMA}
      lineas={parcial.lineas ?? LINEAS}
      configuracion={parcial.configuracion === undefined ? CONFIG : parcial.configuracion}
      logoDataUrl={null}
      horaServidor={
        parcial.horaServidor === undefined
          ? '2026-11-18T07:35:00-05:00'
          : parcial.horaServidor
      }
      fechaInicioDia={
        parcial.fechaInicioDia === undefined ? '2026-11-18' : parcial.fechaInicioDia
      }
    />,
  );
}

describe('HojaConteoImpresa, encabezado y formato', () => {
  it('usa la pagina con nombre de la hoja de conteo, que es carta vertical', () => {
    // La clase es lo que ata el documento a su regla @page conteo (size: letter portrait) en
    // src/estilos/impresion.css. Sin ella, la hoja saldria con la orientacion de otro documento.
    expect(papel()).toContain('doc-conteo');
    expect(papel()).toContain('para-imprimir');
  });

  it('imprime el titulo del documento', () => {
    expect(papel()).toContain('HOJA DE CONTEO DE INVENTARIO FÍSICO');
  });

  it('toma la identidad institucional de la configuracion, nunca cableada', () => {
    const html = papel();
    expect(html).toContain('IPS EJEMPLO SALUD');
    expect(html).toContain('NIT 900123456');
  });

  it('declara de forma expresa que falta la identidad en lugar de dejar rayas', () => {
    // Es la correccion que el propietario pidio en el Paso 9 para la orden de pedido: un encabezado
    // en blanco se confunde con un error de impresion.
    expect(papel({ configuracion: null })).toContain(
      'Identidad institucional sin configurar',
    );
  });

  it('imprime el almacen, la fecha de inicio y el nombre de la toma', () => {
    const html = papel();
    expect(html).toContain('01 Almacén central');
    expect(html).toContain('18/11/2026');
    expect(html).toContain('Arqueo trimestral');
  });

  it('sella la hoja con la hora del servidor', () => {
    expect(papel()).toContain('(hora del servidor)');
  });

  it('imprime la fecha de inicio que le dan resuelta, no la que recorta de la marca', () => {
    // La fecha de inicio llega ya resuelta en la zona de la INSTITUCION. Antes la hoja recortaba los
    // diez primeros caracteres de fecha_inicio, y con una marca entregada en el calendario de
    // Greenwich -lo que hace un proyecto recien creado- una toma iniciada a las siete de la noche en
    // Colombia se imprimia con la fecha del dia siguiente. En papel eso no se corrige recargando.
    // Lo encontro la auditoria del Paso 15.
    const html = papel({
      toma: { ...TOMA, fecha_inicio: '2026-11-19T00:30:00+00:00' },
      fechaInicioDia: '2026-11-18',
    });
    expect(html).toContain('Fecha de inicio: 18/11/2026');
    expect(html).not.toContain('19/11/2026');
  });

  it('no inventa una fecha de inicio cuando no se pudo resolver', () => {
    expect(papel({ fechaInicioDia: null })).toContain('Fecha de inicio: —');
  });
});

describe('HojaConteoImpresa, las columnas de la decision D7', () => {
  it('lleva las ocho columnas que la decision enumera', () => {
    const html = papel();
    for (const rotulo of [
      'Producto',
      'Categoría',
      'Lote',
      'Vence',
      'Unidad',
      'Cantidad contada',
      'Observaciones',
    ]) {
      expect(html).toContain(rotulo);
    }
  });

  it('imprime el codigo y la descripcion del producto', () => {
    const html = papel();
    expect(html).toContain('PR-000088');
    expect(html).toContain('Acetaminofén 500 mg tableta');
  });

  it('imprime la unidad de medida base de cada linea', () => {
    const html = papel();
    expect(html).toContain('tableta');
    expect(html).toContain('unidad');
  });

  it('deja en blanco las casillas de cantidad contada y de observaciones', () => {
    // La casilla vacia es el punto de la hoja: se llena a mano en el piso. Se comprueba que la celda
    // existe y no trae contenido.
    const html = papel();
    expect(html).toContain('doc-casilla');
    expect(html).toContain('<td class="doc-casilla"></td>');
  });
});

describe('HojaConteoImpresa, N/A en lo que no aplica a la categoria', () => {
  it('el insumo imprime N/A en vencimiento y en lote, no una raya ni un blanco', () => {
    // Es la regla de docs/07 y la razon es el auditor: tiene que distinguir un campo NO APLICABLE de
    // uno omitido por descuido. El insumo no lleva fecha de vencimiento por su categoria.
    const html = papel({ lineas: [LINEAS[1] as LineaToma] });
    expect(html).toContain('N/A');
    expect(html).not.toContain('—</td>');
  });

  it('el medicamento imprime su vencimiento y su lote, no N/A', () => {
    const html = papel({ lineas: [LINEAS[0] as LineaToma] });
    expect(html).toContain('30/06/2028');
    expect(html).toContain('DEMO-A1');
    expect(html).not.toContain('N/A');
  });
});

describe('HojaConteoImpresa, conteo ciego: el saldo teorico NO se imprime', () => {
  it('no imprime la cifra del saldo teorico de ninguna linea', () => {
    // ES LA DECISION D7, propuesta por Claude y sujeta a revision del propietario. Si el papel dice
    // «200» al lado de la casilla, quien cuenta tiende a confirmar esa cifra en lugar de contar, y
    // la toma deja de ser una medicion independiente. Las dos cifras de saldo teorico del juego de
    // prueba son 90731 y 41822 -cifras improbables a proposito, para que la afirmacion no choque con
    // un numero que forma parte del nombre de un producto- y ninguna puede aparecer.
    const html = papel();
    expect(html).not.toContain('90731');
    expect(html).not.toContain('41822');
  });

  it('no imprime ningun rotulo de saldo, diferencia ni conteo del sistema', () => {
    const html = papel();
    expect(html).not.toContain('Saldo teórico');
    expect(html).not.toContain('Diferencia');
  });

  it('explica en el papel que el saldo no esta impreso a proposito', () => {
    // Sin esta frase, un operario podria tomar la hoja por incompleta y pedir que se reimprima.
    expect(papel()).toContain('no se imprime a propósito');
  });

  it('no afirma quien digita las cantidades, porque el sistema no lo impone', () => {
    // La version anterior decia «Entregue la hoja firmada al líder de almacén, que registra las
    // cantidades», y eso CONTRADECIA a la pantalla: quien captura el conteo es quien tiene
    // toma_inventario/crear, que por la semilla es el auxiliar. El papel no puede afirmar un reparto
    // de trabajo que la matriz de permisos no impone. Lo encontro la auditoria del Paso 15.
    const html = papel();
    expect(html).not.toContain('al líder de almacén, que registra');
    expect(html).toContain('para que las cantidades se registren en el sistema');
    // Lo que SI es cierto y el papel conserva: grabar la toma es facultad del lider.
    expect(html).toContain('la toma la graba el líder de almacén');
  });

  it('dice cuantas referencias hay que contar, que no es el saldo de ninguna', () => {
    // El total de LINEAS si se imprime: le dice a quien cuenta cuanto le falta y no revela ninguna
    // cantidad de existencia.
    expect(papel()).toContain('Referencias por contar: 2');
  });
});

describe('HojaConteoImpresa, firmas y pie', () => {
  it('lleva los dos bloques de firma fisica que exige la decision D7', () => {
    const html = papel();
    expect(html).toContain('Contado por');
    expect(html).toContain('Verificado por');
    expect(html).toContain('doc-fz-ln');
  });

  it('pide nombre, cargo y fecha junto a cada rubrica', () => {
    expect(papel()).toContain('Nombre, cargo y fecha');
  });

  it('el pie declara la naturaleza del documento y el generador', () => {
    expect(papel()).toContain('Documento de uso interno · MEDIRIX Soft');
  });

  it('no transporta ningun dato de valor (regla innegociable 9)', () => {
    const html = papel();
    for (const prohibido of [
      '$',
      'valor unitario',
      'Valor',
      'precio',
      'Precio',
      'costo',
    ]) {
      expect(html).not.toContain(prohibido);
    }
  });
});

// =================================================================================================
// LOS ANCHOS DE COLUMNA, TRAS EL DEFECTO DEL 2026-11-20
// =================================================================================================
// En el papel, la columna «Categoría» partia «Medicamento» como «Medicament» y «o», y la columna
// «Vence» partia las fechas como «30/06/20» y «28». Un dato partido a mitad de palabra es ilegible,
// y en una hoja que se llena a mano y luego se transcribe es ademas una fuente de error de captura.
//
// LO QUE ESTAS PRUEBAS VIGILAN Y LO QUE NO. Vigilan la ESTRUCTURA que sostiene la correccion: que
// los anchos vivan en un colgroup -con table-layout: fixed el ancho es de la columna, y ponerlo en
// el th invita a calcularlo mirando el rotulo en lugar del dato mas largo-, que las dos columnas
// afectadas lleven su clase para que la hoja de impresion les prohiba partir a mitad de palabra, y
// que la holgura se haya tomado de «Producto» y no de otra columna. NO vigilan que en el papel nada
// se parta: eso es una medicion de cajas y jsdom no calcula ninguna (restriccion 5 de documentos
// impresos). Se midio reproduciendo la tabla con las hojas reales en el navegador.
describe('HojaConteoImpresa, anchos de columna', () => {
  it('los anchos viven en un colgroup y no en los encabezados', () => {
    const html = papel();
    expect(html).toContain('<colgroup>');
    // Ningun th lleva ancho propio: si alguien vuelve a ponerlo ahi, el colgroup deja de mandar.
    expect(html).not.toMatch(/<th[^>]*style="[^"]*width/);
  });

  it('la columna de la fecha y la de la categoria tienen el ancho redistribuido', () => {
    const html = papel();
    // 92px para la categoria y 78px para la fecha: con 70 y 56 el papel partia los datos.
    expect(html).toContain('width:92px');
    expect(html).toContain('width:78px');
  });

  it('las celdas de categoria y fecha llevan la clase que les prohibe partirse a mitad de palabra', () => {
    const html = papel();
    expect(html).toContain('class="doc-cat"');
    expect(html).toContain('class="doc-fecha"');
  });

  it('la holgura se tomo de la columna Producto, que no declara ancho fijo', () => {
    const html = papel();
    const colgroup = html.slice(html.indexOf('<colgroup>'), html.indexOf('</colgroup>'));
    // El (?!group) hace falta: sin el, la propia etiqueta <colgroup> cuenta como una columna.
    const cols = colgroup.match(/<col(?!group)[^>]*>/g) ?? [];
    expect(cols).toHaveLength(8);
    // La segunda columna es «Producto» y es la unica flexible de las ocho.
    expect(cols[1]).not.toContain('width');
    expect(cols.filter((c) => !c.includes('width'))).toHaveLength(1);
  });
});

describe('HojaConteoImpresa, numeración y cierre indivisible (Paso 16, 2026-11-21)', () => {
  function enDom(): HTMLElement {
    const c = document.createElement('div');
    c.innerHTML = papel();
    return c;
  }

  it('emite la regla de @page conteo con el número interno de la toma, con el rótulo del encabezado', () => {
    const c = enDom();
    const rotulo = `Toma n.º ${TOMA.id}`;
    // El rótulo es el mismo que imprime el encabezado.
    expect(c.textContent).toContain(rotulo);
    const regla = c.querySelector('style[data-numeracion="conteo"]')?.textContent ?? '';
    expect(regla).toContain('@page conteo{');
    expect(regla).toContain(rotulo);
    expect(regla).toContain('counter(page)');
  });

  it('las firmas están ANIDADAS en .doc-conjunto-cierre', () => {
    const c = enDom();
    const conjunto = c.querySelector('.doc-conjunto-cierre');
    expect(conjunto).not.toBeNull();
    expect(conjunto?.contains(c.querySelector('.doc-firmas'))).toBe(true);
    expect(conjunto?.querySelectorAll('.doc-fz')).toHaveLength(2);
  });
});
