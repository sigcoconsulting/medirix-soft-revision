import { describe, expect, it } from 'vitest';
import {
  celdaFecha,
  celdaFechaHora,
  construirLibro,
  crc32,
  escaparXml,
  hojaXml,
  nombreColumna,
  neutralizarFormula,
  nombreHojaSeguro,
  serieExcelDeDia,
  serieExcelDeInstante,
} from './libroExcel';

// Pruebas del libro de Excel armado en el navegador. Lo que se vigila aqui es que el archivo sea
// VALIDO, porque un .xlsx mal escrito no falla a medias: Excel lo rechaza entero y el operario se
// queda sin la evidencia que iba a llevar a la visita. Las tres piezas que pueden invalidarlo son la
// suma de verificacion de cada entrada del zip, el escape del XML y la estructura del contenedor; las
// tres se prueban por separado.
//
// Lo que estas pruebas NO pueden demostrar es que Excel abra el archivo: eso exige Excel. Se verifica
// a ojo abriendo la descarga, y asi queda dicho en la entrega del paso.

const texto = (s: string) => new TextEncoder().encode(s);

describe('crc32', () => {
  // Vectores publicados del CRC-32 del formato zip. Si la tabla o el polinomio se tocaran, estos
  // numeros cambiarian y el archivo saldria "danado" sin ningun otro sintoma.
  it('reproduce los vectores conocidos del CRC-32', () => {
    expect(crc32(texto(''))).toBe(0);
    expect(crc32(texto('a'))).toBe(0xe8b7be43);
    expect(crc32(texto('abc'))).toBe(0x352441c2);
    expect(crc32(texto('123456789'))).toBe(0xcbf43926);
  });

  it('entrega siempre un entero sin signo de 32 bits', () => {
    const suma = crc32(texto('MEDIRIX Soft, kardex de evidencia'));
    expect(Number.isInteger(suma)).toBe(true);
    expect(suma).toBeGreaterThanOrEqual(0);
    expect(suma).toBeLessThanOrEqual(0xffffffff);
  });
});

describe('escaparXml', () => {
  // Una razon social con "&" o una justificacion con "<" romperian el paquete. Es el caso real: la
  // institucion piloto se llama "IPS Ejemplo Salud" pero un proveedor cualquiera
  // puede llamarse "Fresenius Kabi & Cia".
  it('escapa los cinco caracteres que XML reserva', () => {
    expect(escaparXml('Fresenius Kabi & Cia')).toBe('Fresenius Kabi &amp; Cia');
    expect(escaparXml('a<b>c')).toBe('a&lt;b&gt;c');
    expect(escaparXml('cita "doble" y \'simple\'')).toBe(
      'cita &quot;doble&quot; y &apos;simple&apos;',
    );
  });

  it('conserva las tildes y la enie, que viajan literales en UTF-8', () => {
    expect(escaparXml('Recepción · Almacén · Peña')).toBe('Recepción · Almacén · Peña');
  });

  // Un texto copiado de otro sistema puede traer caracteres de control pegados. XML 1.0 los prohibe
  // y bastaria uno para que el archivo no abra, de modo que se retiran.
  it('retira los caracteres de control que XML prohibe', () => {
    expect(escaparXml('lote\u0000CF\u001F-41007')).toBe('loteCF-41007');
  });

  it('conserva el salto de linea y la tabulacion, que si son validos', () => {
    expect(escaparXml('linea 1\nlinea 2\tfin')).toBe('linea 1\nlinea 2\tfin');
  });
});

describe('nombreColumna', () => {
  it('numera las columnas como Excel', () => {
    expect(nombreColumna(0)).toBe('A');
    expect(nombreColumna(8)).toBe('I');
    expect(nombreColumna(25)).toBe('Z');
    expect(nombreColumna(26)).toBe('AA');
    expect(nombreColumna(27)).toBe('AB');
    expect(nombreColumna(51)).toBe('AZ');
    expect(nombreColumna(52)).toBe('BA');
  });
});

describe('nombreHojaSeguro', () => {
  it('recorta a treinta y un caracteres y retira lo que el formato reserva', () => {
    expect(nombreHojaSeguro('Kardex')).toBe('Kardex');
    expect(nombreHojaSeguro('Kardex/2026:lote[CF]')).toBe('Kardex 2026 lote CF');
    expect(nombreHojaSeguro('K'.repeat(40)).length).toBe(31);
  });

  it('nunca devuelve un nombre vacio', () => {
    expect(nombreHojaSeguro('   ')).toBe('Hoja1');
    expect(nombreHojaSeguro('///')).toBe('Hoja1');
  });
});

describe('hojaXml', () => {
  it('escribe los numeros como numeros y los textos como cadena en linea', () => {
    const xml = hojaXml({
      nombre: 'Kardex',
      filas: [{ celdas: ['Entrada', 120] }],
    });
    expect(xml).toContain(
      '<c r="A1" t="inlineStr"><is><t xml:space="preserve">Entrada</t>',
    );
    expect(xml).toContain('<c r="B1"><v>120</v></c>');
  });

  // La celda vacia se omite en lugar de escribirse como cero. En un kardex, "no hubo salida" y
  // "salio cero" no son lo mismo, y un cero en la columna de salidas se lee como un movimiento.
  it('omite la celda vacia en lugar de escribir un cero', () => {
    const xml = hojaXml({
      nombre: 'Kardex',
      filas: [{ celdas: [null, '', 5] }],
    });
    expect(xml).not.toContain('r="A1"');
    expect(xml).not.toContain('r="B1"');
    expect(xml).toContain('<c r="C1"><v>5</v></c>');
  });

  it('marca con el estilo de negrita las filas que lo piden', () => {
    const xml = hojaXml({
      nombre: 'Kardex',
      filas: [{ celdas: ['Rotulo'], negrita: true }, { celdas: ['Dato'] }],
    });
    expect(xml).toContain('<c r="A1" s="1"');
    expect(xml).toContain('<c r="A2" t="inlineStr"');
    expect(xml).not.toContain('<c r="A2" s="1"');
  });

  it('numera las filas desde uno y declara los anchos de columna', () => {
    const xml = hojaXml({
      nombre: 'Kardex',
      filas: [{ celdas: ['a'] }, { celdas: ['b'] }, { celdas: ['c'] }],
      anchos: [18, 20],
    });
    expect(xml).toContain('<row r="1">');
    expect(xml).toContain('<row r="3">');
    expect(xml).toContain('<col min="1" max="1" width="18" customWidth="1"/>');
    expect(xml).toContain('<col min="2" max="2" width="20" customWidth="1"/>');
  });

  it('escapa el contenido de las celdas', () => {
    const xml = hojaXml({
      nombre: 'Kardex',
      filas: [{ celdas: ['Kabi & Cia <S.A.S.>'] }],
    });
    expect(xml).toContain('Kabi &amp; Cia &lt;S.A.S.&gt;');
    expect(xml).not.toContain('Kabi & Cia');
  });
});

// ===================================================================================
// El contenedor
// ===================================================================================
// Se inspecciona el zip a mano, sin descomprimirlo: basta leer las firmas y el directorio central
// para saber si un lector lo va a aceptar. No se usa ninguna biblioteca de descompresion porque
// introducirla como dependencia de prueba contradiria el motivo de haber escrito el formato a mano.
// Se leen con DataView en lugar de componer los bytes a mano: el zip guarda sus enteros en orden de
// byte menor primero, que es justo lo que pide el segundo argumento, y una posicion fuera del
// archivo levanta excepcion en lugar de devolver un numero inventado.
function vista(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function leerEntero16(bytes: Uint8Array, posicion: number): number {
  return vista(bytes).getUint16(posicion, true);
}

function leerEntero32(bytes: Uint8Array, posicion: number): number {
  return vista(bytes).getUint32(posicion, true);
}

function aTexto(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

describe('construirLibro', () => {
  const hoja = {
    nombre: 'Kardex',
    filas: [
      { celdas: ['IPS Ejemplo Salud'], negrita: true },
      { celdas: ['Fecha y hora', 'Entrada', 'Salida', 'Saldo'], negrita: true },
      { celdas: ['16/10/2026 09:42', 120, null, 205] },
    ],
    anchos: [18, 10, 10, 10],
  };

  it('empieza con la firma de un archivo zip', () => {
    const bytes = construirLibro(hoja);
    expect(leerEntero32(bytes, 0)).toBe(0x04034b50);
  });

  // Las seis partes son las que exige el formato: sin [Content_Types].xml o sin las relaciones, el
  // paquete no es un libro y Excel no lo reconoce.
  it('contiene las seis partes del paquete OOXML y las declara en el directorio central', () => {
    const bytes = construirLibro(hoja);
    const completo = aTexto(bytes);
    for (const parte of [
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ]) {
      // Dos veces: en la cabecera local y en el directorio central.
      expect(completo.split(parte).length - 1).toBeGreaterThanOrEqual(2);
    }
  });

  it('cierra con un directorio central coherente', () => {
    const bytes = construirLibro(hoja);
    const fin = bytes.length - 22;
    expect(leerEntero32(bytes, fin)).toBe(0x06054b50);
    expect(leerEntero16(bytes, fin + 8)).toBe(6);
    expect(leerEntero16(bytes, fin + 10)).toBe(6);
    const tamanoCentral = leerEntero32(bytes, fin + 12);
    const inicioCentral = leerEntero32(bytes, fin + 16);
    // El directorio central debe empezar donde terminan los datos y terminar donde empieza el fin.
    expect(inicioCentral + tamanoCentral).toBe(fin);
    expect(leerEntero32(bytes, inicioCentral)).toBe(0x02014b50);
  });

  // Cada entrada declara su propia suma de verificacion y su tamano. Si alguno de los dos no
  // coincidiera con los datos que siguen, el archivo se abriria con el aviso de danado.
  it('declara en cada entrada la suma y el tamano reales de sus datos', () => {
    const bytes = construirLibro(hoja);
    let posicion = 0;
    let entradas = 0;
    while (leerEntero32(bytes, posicion) === 0x04034b50) {
      const sumaDeclarada = leerEntero32(bytes, posicion + 14);
      const tamanoDeclarado = leerEntero32(bytes, posicion + 18);
      const largoNombre = leerEntero16(bytes, posicion + 26);
      const inicioDatos = posicion + 30 + largoNombre;
      const datos = bytes.slice(inicioDatos, inicioDatos + tamanoDeclarado);
      expect(datos.length).toBe(tamanoDeclarado);
      expect(crc32(datos)).toBe(sumaDeclarada);
      posicion = inicioDatos + tamanoDeclarado;
      entradas += 1;
    }
    expect(entradas).toBe(6);
  });

  it('lleva los datos de la hoja dentro del paquete', () => {
    const completo = aTexto(construirLibro(hoja));
    expect(completo).toContain('IPS Ejemplo Salud');
    expect(completo).toContain('<v>205</v>');
    expect(completo).toContain('<sheet name="Kardex"');
  });

  // El archivo es determinista a proposito: la fecha de las entradas no sale del reloj del equipo.
  // Dos descargas de la misma consulta se pueden comparar byte a byte, que es lo que permite afirmar
  // que una evidencia no se altero.
  it('produce el mismo archivo byte a byte para la misma hoja', () => {
    const primero = construirLibro(hoja);
    const segundo = construirLibro(hoja);
    expect(primero.length).toBe(segundo.length);
    expect(Array.from(primero)).toEqual(Array.from(segundo));
  });

  it('no escribe ningun formato de moneda, porque el inventario no se valoriza', () => {
    const completo = aTexto(construirLibro(hoja));
    expect(completo).not.toContain('numFmtId="44"');
    expect(completo).not.toContain('$');
  });
});

// =================================================================================================
// UNA FECHA VIAJA COMO FECHA Y NO COMO TEXTO (asunto P31, cerrado en el Paso 17A)
// =================================================================================================
// LA CONVERSION ES LA PARTE QUE SE PUEDE EQUIVOCAR EN SILENCIO: un desfase de un dia no rompe el
// archivo, solo lo vuelve mentiroso, y nadie lo nota hasta que alguien resta dos fechas en la hoja.
// De ahi que estas pruebas comparen FECHAS CONOCIDAS contra sus numeros de serie, calculados a mano
// y no con la misma funcion que se esta probando -eso no probaria nada-, incluido el borde del
// defecto historico de 1900 que el formato arrastra.
describe('fechas de hoja de calculo', () => {
  // Numeros de serie verificables a mano. El 1 de marzo de 1900 es 61 porque el formato cuenta un
  // 29 de febrero de 1900 que no existio; de ahi que el dia cero sea el 30 de diciembre de 1899 y
  // no el 31, que es la compensacion de ese defecto para toda fecha posterior.
  const CONOCIDAS: [string, number][] = [
    ['1900-03-01', 61],
    ['1970-01-01', 25569],
    ['2000-01-01', 36526],
    ['2024-01-01', 45292],
    ['2026-01-01', 46023],
    ['2026-10-16', 46311],
    ['2027-01-30', 46417],
  ];

  for (const [dia, serie] of CONOCIDAS) {
    it(`convierte ${dia} al número de serie ${serie}`, () => {
      expect(serieExcelDeDia(dia)).toBe(serie);
    });
  }

  it('recorta la hora de una marca de tiempo y conserva solo el día', () => {
    expect(serieExcelDeDia('2026-10-16T23:59:00.000Z')).toBe(46311);
  });

  it('devuelve nulo ante un valor que no es una fecha', () => {
    expect(serieExcelDeDia(null)).toBeNull();
    expect(serieExcelDeDia('')).toBeNull();
    expect(serieExcelDeDia('sin fecha')).toBeNull();
    expect(serieExcelDeDia('2026-13-01')).toBeNull();
  });

  it('la celda de fecha lleva su número de serie y su texto de respaldo', () => {
    expect(celdaFecha('2026-10-16')).toEqual({
      clase: 'dia',
      serie: 46311,
      texto: '2026-10-16',
    });
  });

  // El número de serie de un instante lleva la fracción del día. Se construye con los campos
  // LOCALES, igual que formatearFechaHora en la pantalla, para que la celda y el texto de la
  // pantalla no digan dos horas distintas.
  it('el instante lleva la fracción del día y su parte entera es el día', () => {
    const serie = serieExcelDeInstante('2026-10-16T06:00:00.000Z');
    expect(serie).not.toBeNull();
    const dia = Math.floor(serie as number);
    const fraccion = (serie as number) - dia;
    expect(fraccion).toBeGreaterThanOrEqual(0);
    expect(fraccion).toBeLessThan(1);
    expect(Math.abs(dia - 46311)).toBeLessThanOrEqual(1);
  });

  it('el mediodía exacto en hora local es media jornada', () => {
    const d = new Date(2026, 9, 16, 12, 0, 0);
    const serie = serieExcelDeInstante(d.toISOString());
    expect(serie).toBe(46311.5);
  });

  // LAS DOS PIEZAS SON INSEPARABLES: el número y el formato. Con el número y sin formato la celda
  // muestra 46311; con formato y sin número, nada. La hoja declara los dos formatos de fecha y la
  // celda apunta al estilo que le corresponde.
  it('escribe la fecha como número con el estilo de formato de fecha', () => {
    const xml = hojaXml({
      nombre: 'H',
      filas: [
        { celdas: [celdaFecha('2026-10-16'), celdaFechaHora('2026-10-16T12:00:00Z')] },
      ],
    });
    expect(xml).toContain('<c r="A1" s="2"><v>46311</v></c>');
    expect(xml).toContain('s="4"');
    expect(xml).not.toContain('t="inlineStr"');
  });

  it('en una fila en negrita la fecha usa el estilo de fecha en negrita', () => {
    const xml = hojaXml({
      nombre: 'H',
      filas: [{ celdas: [celdaFecha('2026-10-16')], negrita: true }],
    });
    expect(xml).toContain('<c r="A1" s="3"><v>46311</v></c>');
  });

  it('la hoja de estilos declara los dos formatos de fecha y seis formatos de celda', () => {
    const completo = aTexto(construirLibro({ nombre: 'H', filas: [{ celdas: ['x'] }] }));
    expect(completo).toContain('numFmtId="164" formatCode="yyyy-mm-dd"');
    expect(completo).toContain('numFmtId="165" formatCode="yyyy-mm-dd hh:mm"');
    expect(completo).toContain('<cellXfs count="6">');
  });

  // UNA CELDA INVALIDA NO IMPIDE LEER UNA FILA: IMPIDE ABRIR EL ARCHIVO. De modo que una fecha que
  // no se pudo convertir se escribe como texto, que es lo que hacia antes de este cambio.
  it('una fecha que no se pudo convertir se escribe como texto y no como celda inválida', () => {
    const xml = hojaXml({
      nombre: 'H',
      filas: [{ celdas: [celdaFecha('sin fecha')] }],
    });
    expect(xml).toContain('t="inlineStr"');
    expect(xml).toContain('sin fecha');
  });

  it('una fecha ausente deja la celda vacía y no un cero', () => {
    const xml = hojaXml({ nombre: 'H', filas: [{ celdas: [celdaFecha(null), 1] }] });
    expect(xml).not.toContain('r="A1"');
    expect(xml).toContain('r="B1"');
  });
});

// Neutralizacion de formulas (orden 18A). Un texto que Excel pueda tomar por formula sale con un
// apostrofo delante, que para la hoja de calculo significa "esto es texto". Los numeros y las fechas
// no son texto y no se tocan. La afirmacion se hace tambien sobre el XML compuesto, no solo sobre la
// funcion.
describe('neutralizarFormula', () => {
  it.each([
    ['=', '=SUMA(A1:A2)'],
    ['+', '+1234'],
    ['-', '-1+1'],
    ['@', '@SUMA(1)'],
    ['tabulacion', '\t=1+1'],
    ['retorno de carro', '\r=1+1'],
    ['salto de linea', '\n=1+1'],
  ])('antepone apostrofo a un texto que empieza por %s', (_nombre, entrada) => {
    expect(neutralizarFormula(entrada)).toBe(`'${entrada}`);
  });

  it('no se deja eludir por un caracter de control prohibido antes del =', () => {
    expect(neutralizarFormula('\u0001=1+1')).toBe("'=1+1");
    expect(neutralizarFormula('\u0000\u0008@x')).toBe("'@x");
  });

  it('no toca el texto normal, el guion largo ni el = en medio', () => {
    expect(neutralizarFormula('Cefazolina 1 g')).toBe('Cefazolina 1 g');
    expect(neutralizarFormula('—')).toBe('—');
    expect(neutralizarFormula('Lote A=B')).toBe('Lote A=B');
    expect(neutralizarFormula('')).toBe('');
  });
});

describe('hojaXml y las formulas', () => {
  const celdaTexto = (ref: string, contenido: string) =>
    `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${contenido}</t></is></c>`;

  it('escribe con apostrofo todo texto que empieza como formula, y nunca como formula', () => {
    const xml = hojaXml({
      nombre: 'Kardex',
      filas: [{ celdas: ['=1+1', '+1', '-1', '@x', '\t=1', '\r=1', '\n=1'] }],
    });
    expect(xml).toContain(celdaTexto('A1', '&apos;=1+1'));
    expect(xml).toContain(celdaTexto('B1', '&apos;+1'));
    expect(xml).toContain(celdaTexto('C1', '&apos;-1'));
    expect(xml).toContain(celdaTexto('D1', '&apos;@x'));
    expect(xml).toContain(celdaTexto('E1', '&apos;\t=1'));
    expect(xml).toContain(celdaTexto('F1', '&apos;\r=1'));
    expect(xml).toContain(celdaTexto('G1', '&apos;\n=1'));
    expect(xml).not.toContain('<f>');
  });

  it('un caracter de control prohibido antes del = no elude la neutralizacion en el XML', () => {
    const xml = hojaXml({ nombre: 'Kardex', filas: [{ celdas: ['\u0001=1+1'] }] });
    expect(xml).toContain(celdaTexto('A1', '&apos;=1+1'));
  });

  it('no altera el texto normal, el guion largo ni un = en medio', () => {
    const xml = hojaXml({
      nombre: 'Kardex',
      filas: [{ celdas: ['Cefazolina', '—', 'Lote A=B'] }],
    });
    expect(xml).toContain(celdaTexto('A1', 'Cefazolina'));
    expect(xml).toContain(celdaTexto('B1', '—'));
    expect(xml).toContain(celdaTexto('C1', 'Lote A=B'));
    expect(xml).not.toContain('&apos;');
  });

  it('escribe un numero negativo y una fecha como numero, sin apostrofo', () => {
    const xml = hojaXml({
      nombre: 'Kardex',
      filas: [{ celdas: [-5, celdaFecha('2026-10-16')] }],
    });
    expect(xml).toContain('<c r="A1"><v>-5</v></c>');
    expect(xml).toContain(`<c r="B1" s="2"><v>${serieExcelDeDia('2026-10-16')}</v></c>`);
    expect(xml).not.toContain('&apos;');
    expect(xml).not.toContain('inlineStr');
  });
});
