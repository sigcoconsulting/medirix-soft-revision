// Libro de Excel armado EN EL NAVEGADOR (Paso 11, M06). Escribe un archivo .xlsx real -un paquete
// OOXML comprimido en zip- sin servidor, sin dependencias y sin dejar copia en ninguna parte: los
// bytes nacen en la memoria de la pestana, el navegador los ofrece como descarga y ahi termina su
// vida. No hay carga a la base, no hay archivo temporal y no se registra en la tabla exportacion,
// que lleva el registro de la exportacion de respaldo de TODA la base (migracion 0009) y es un
// asunto distinto del que un operario se lleve el kardex que acaba de consultar.
//
// POR QUE SE ESCRIBE A MANO Y NO CON UNA BIBLIOTECA. La alternativa seria un archivo de valores
// separados por comas, que Excel abre pero no es una hoja de calculo: pierde el formato, parte mal
// las cifras segun la configuracion regional del equipo y convierte en fecha cualquier texto que se
// le parezca -un lote "03-2027" se vuelve marzo de 2027 y la evidencia queda alterada-. Como el
// kardex es evidencia en visita de habilitacion (ficha M06), el archivo tiene que ser un .xlsx de
// verdad. Las bibliotecas que lo producen pesan cientos de kilobytes y traen un historial de
// vulnerabilidades que no queremos cargar por cuatro columnas; el formato, en cambio, es
// perfectamente alcanzable: lo que sigue son seis partes XML y un zip sin compresion.
//
// EL ARCHIVO ES DETERMINISTA. La fecha interna de cada entrada del zip se fija en el origen del
// calendario de MS-DOS en lugar del reloj del equipo, de modo que el mismo kardex produce el mismo
// archivo byte a byte. Dos descargas de la misma consulta se pueden comparar, y de paso se respeta
// la regla innegociable 4: la hora que importa -la de cada movimiento- viene del reloj de la base y
// va escrita en las celdas, no en los metadatos del archivo.
//
// El inventario no se valoriza: este modulo no conoce ningun formato de moneda (regla 9).

// ===================================================================================
// Modelo de una hoja
// ===================================================================================
// Una celda es texto, numero o vacio. El vacio se escribe como celda ausente y no como cero: en un
// kardex la diferencia entre "no hubo salida" y "salio cero" importa.
// =================================================================================================
// UNA FECHA VIAJA COMO FECHA Y NO COMO TEXTO (asunto P31, cerrado en el Paso 17A)
// =================================================================================================
// EL DEFECTO QUE CIERRA. Este generador escribia solo dos clases de celda: numero (`<v>`) y texto
// en linea (`t="inlineStr"`). Una fecha llegaba a la hoja ya convertida a cadena, de modo que Excel
// la recibia como TEXTO. Dos consecuencias: ordenar por la columna de fecha ordena alfabeticamente
// y no cronologicamente, y ninguna funcion de fecha de la hoja opera sobre esas celdas. El formato
// AAAA-MM-DD atenuaba lo primero por coincidencia -en ese formato el orden alfabetico coincide con
// el cronologico mientras todas las filas lleven el mismo patron-, pero una celda vacia, un «sin
// fecha» o una fecha escrita de otro modo lo rompen. Lo advirtio el propietario en el Paso 11 y
// pidio dejarlo anotado sin corregirlo entonces.
//
// COMO SE REPRESENTA UNA FECHA EN UNA HOJA DE CALCULO. Como un NUMERO -los dias transcurridos desde
// el 30 de diciembre de 1899- al que un formato de celda le da apariencia de fecha. Dos piezas
// inseparables: el numero de serie y el formato. Con el numero y sin formato la celda muestra 46200;
// con formato y sin numero, nada.
//
// EL ORIGEN ES EL 30 DE DICIEMBRE DE 1899 Y NO EL 1 DE ENERO DE 1900, y eso no es un error: es la
// compensacion del defecto historico que el formato arrastra. La hoja de calculo considera que 1900
// fue ano bisiesto -no lo fue- y por tanto cuenta un dia que no existio, el 29 de febrero de 1900.
// Tomando el 30 de diciembre de 1899 como dia cero, toda fecha POSTERIOR al 1 de marzo de 1900 sale
// correcta. Las anteriores quedarian corridas un dia, y este sistema no maneja ninguna: el
// inventario de una IPS no tiene fechas del siglo XIX.
//
// LA CONVERSION ES LA PARTE QUE SE PUEDE EQUIVOCAR EN SILENCIO: un desfase de un dia no rompe el
// archivo, solo lo vuelve mentiroso. De ahi que tenga prueba propia con fechas conocidas y sus
// numeros de serie, incluido el borde del defecto de 1900.
export interface CeldaFecha {
  // Numero de serie de la hoja de calculo. Nulo si el valor no se pudo convertir: entonces se
  // escribe el texto original, porque una celda invalida impediria abrir el archivo entero.
  serie: number | null;
  // Texto de respaldo, el que se escribe cuando la conversion no fue posible.
  texto: string;
  // `dia` muestra solo la fecha; `instante` muestra fecha y hora.
  clase: 'dia' | 'instante';
}

// Dia cero del calendario de las hojas de calculo, en milisegundos UTC.
const ORIGEN_HOJA_UTC = Date.UTC(1899, 11, 30);
const MS_POR_DIA = 86400000;

// Numero de serie de un dia de calendario AAAA-MM-DD. Se parten las partes en lugar de construir
// una fecha a partir de la cadena para no arrastrar ningun desfase de zona horaria: un
// 'AAAA-MM-DD' interpretado como instante UTC y leido en un huso al oeste de Greenwich cae el dia
// anterior, que es el mismo defecto que `formatearFecha` evita partiendo la cadena.
export function serieExcelDeDia(dia: string | null | undefined): number | null {
  if (!dia) {
    return null;
  }
  const partes = dia.slice(0, 10).split('-');
  if (partes.length !== 3) {
    return null;
  }
  const anio = Number(partes[0]);
  const mes = Number(partes[1]);
  const diaMes = Number(partes[2]);
  if (!Number.isInteger(anio) || !Number.isInteger(mes) || !Number.isInteger(diaMes)) {
    return null;
  }
  if (mes < 1 || mes > 12 || diaMes < 1 || diaMes > 31) {
    return null;
  }
  const utc = Date.UTC(anio, mes - 1, diaMes);
  if (Number.isNaN(utc)) {
    return null;
  }
  return Math.round((utc - ORIGEN_HOJA_UTC) / MS_POR_DIA);
}

// Numero de serie de un instante ISO, con su parte fraccionaria de dia. SE LEE CON LOS CAMPOS
// LOCALES, exactamente como lo hace `formatearFechaHora` en la pantalla, para que la celda del
// archivo y el texto de la pantalla no digan dos horas distintas. Que esa hora sea la del equipo y
// no la declarada por la institucion es el asunto P44, abierto para las dos a la vez.
export function serieExcelDeInstante(iso: string | null | undefined): number | null {
  if (!iso) {
    return null;
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return null;
  }
  const dias = serieExcelDeDia(
    `${String(d.getFullYear()).padStart(4, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  );
  if (dias === null) {
    return null;
  }
  const fraccion = (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400;
  return dias + fraccion;
}

// Celda de fecha sin hora. El texto de respaldo es el que se veria en pantalla.
export function celdaFecha(dia: string | null | undefined): CeldaFecha {
  return {
    serie: serieExcelDeDia(dia),
    texto: dia ? dia.slice(0, 10) : '',
    clase: 'dia',
  };
}

// Celda de fecha con hora.
export function celdaFechaHora(iso: string | null | undefined): CeldaFecha {
  return {
    serie: serieExcelDeInstante(iso),
    texto: iso ?? '',
    clase: 'instante',
  };
}

export function esCeldaFecha(valor: ValorCelda): valor is CeldaFecha {
  return (
    typeof valor === 'object' && valor !== null && 'clase' in valor && 'serie' in valor
  );
}

export type ValorCelda = string | number | null | CeldaFecha;

export interface FilaLibro {
  celdas: ValorCelda[];
  // Resalta la fila completa. Se usa en el encabezado institucional y en los rotulos de columna.
  negrita?: boolean;
}

export interface HojaLibro {
  nombre: string;
  filas: FilaLibro[];
  // Ancho de cada columna en caracteres. Sin esto Excel abre todas las columnas al mismo ancho y la
  // fecha y hora o la descripcion del producto se ven como almohadillas.
  anchos?: number[];
}

// ===================================================================================
// Suma de verificacion de las entradas del zip
// ===================================================================================
// CRC-32 con el polinomio reflejado 0xEDB88320, el que exige el formato zip. Si este numero no
// coincide con los datos, el archivo se abre con el aviso de que esta danado.
const TABLA_CRC: Uint32Array = (() => {
  const tabla = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tabla[n] = c >>> 0;
  }
  return tabla;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) {
    // El indice va enmascarado con 0xff y la tabla tiene 256 entradas, de modo que la rama del ?? 0
    // no se alcanza nunca; esta solo porque el compilador no puede demostrarlo.
    c = (TABLA_CRC[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// ===================================================================================
// Texto a XML
// ===================================================================================
// Escapa lo que no puede viajar literal dentro de un elemento o de un atributo. Hace falta de
// verdad: una razon social con "&" o una justificacion con "<" romperian el paquete y el archivo no
// abriria. Tambien se retiran los caracteres de control, que XML 1.0 prohibe y que pueden llegar
// pegados en un texto copiado de otro sistema.
export function escaparXml(texto: string): string {
  const limpio = texto.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return limpio
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ===================================================================================
// Neutralizacion de formulas (inyeccion de formulas en hojas de calculo)
// ===================================================================================
// NOTA DE IMPLEMENTACION. 2026-11-27. Orden 18A. Un texto escrito por un operario -una
// justificacion, una razon social, un nombre de lote- viaja a la hoja tal cual. Si empieza por "=",
// "+", "-" o "@", Excel puede tomarlo por formula: no al abrir esta hoja, porque la celda va
// declarada como cadena en linea, pero si cuando el auditor la edita (F2 y Enter), la copia a otra
// hoja o la guarda como CSV y la vuelve a abrir. Una formula asi puede abrir enlaces o, en versiones
// viejas, ejecutar ordenes del sistema. La tabulacion y el retorno iniciales se tratan igual porque
// Excel los descarta al importar y deja expuesto el caracter que sigue.
//
// LA DEFENSA ES LA RECOMENDADA DE FORMA GENERAL: anteponer un apostrofo, que para Excel significa
// "esto es texto". Se ve en la celda, y es deliberado: sobrevive a copiar, pegar y guardar como CSV,
// cosa que no hace el atributo de estilo equivalente. Solo se aplica a TEXTO: los numeros y las
// fechas viajan como numero y no se tocan, de modo que una cantidad negativa sigue siendo numero.
//
// Los caracteres de control que XML prohibe se retiran ANTES de mirar el primer caracter, igual que
// en escaparXml: de lo contrario "\u0001=..." pasaria la revision y, ya limpio, quedaria empezando
// por "=".
const CONTROL_PROHIBIDO_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g;
const INICIO_DE_FORMULA = /^[=+\-@\t\r\n]/;

export function neutralizarFormula(texto: string): string {
  const limpio = texto.replace(CONTROL_PROHIBIDO_XML, '');
  return INICIO_DE_FORMULA.test(limpio) ? `'${limpio}` : limpio;
}

// Texto listo para la celda: neutralizado y escapado, en ese orden.
function textoDeCelda(texto: string): string {
  return escaparXml(neutralizarFormula(texto));
}

// ===================================================================================
// Referencia de celda
// ===================================================================================
// Nombre de la columna numero indice, contando desde cero: 0 es A, 25 es Z, 26 es AA. Excel exige la
// referencia en cada celda y una numeracion mal hecha corre los datos de columna.
export function nombreColumna(indice: number): string {
  let n = indice;
  let nombre = '';
  while (n >= 0) {
    nombre = String.fromCharCode(65 + (n % 26)) + nombre;
    n = Math.floor(n / 26) - 1;
  }
  return nombre;
}

// ===================================================================================
// La hoja
// ===================================================================================
// Las cadenas se escriben en linea (t="inlineStr") y no en una tabla de cadenas compartidas. Para
// doscientas referencias y cincuenta movimientos al mes (CLAUDE.md, numeral 3) la tabla compartida
// solo ahorraria unos kilobytes a cambio de una septima parte XML y de un indice que hay que mantener
// en orden; el archivo en linea es mas simple y, sobre todo, mas facil de verificar leyendolo.
export function hojaXml(hoja: HojaLibro): string {
  const columnas =
    hoja.anchos && hoja.anchos.length > 0
      ? `<cols>${hoja.anchos
          .map(
            (ancho, i) =>
              `<col min="${i + 1}" max="${i + 1}" width="${ancho}" customWidth="1"/>`,
          )
          .join('')}</cols>`
      : '';
  const filas = hoja.filas
    .map((fila, indiceFila) => {
      const numero = indiceFila + 1;
      const celdas = fila.celdas
        .map((valor, indiceColumna) => {
          if (valor === null || valor === '') {
            return '';
          }
          const ref = `${nombreColumna(indiceColumna)}${numero}`;
          const estilo = fila.negrita ? ' s="1"' : '';
          // UNA FECHA SE ESCRIBE COMO NUMERO DE SERIE CON SU FORMATO DE FECHA (asunto P31). Si la
          // conversion no fue posible -una cadena que no es una fecha, un valor ausente- se escribe
          // el texto de respaldo: una celda invalida no impediria leer esa fila, impediria ABRIR EL
          // ARCHIVO, y perder la ordenacion cronologica de una celda es incomparablemente menos
          // grave que entregar al auditor un archivo que no abre.
          if (esCeldaFecha(valor)) {
            if (valor.serie === null) {
              if (valor.texto === '') {
                return '';
              }
              return `<c r="${ref}"${estilo} t="inlineStr"><is><t xml:space="preserve">${textoDeCelda(valor.texto)}</t></is></c>`;
            }
            const indice = fila.negrita
              ? ESTILO_FECHA[valor.clase].negrita
              : ESTILO_FECHA[valor.clase].normal;
            return `<c r="${ref}" s="${indice}"><v>${valor.serie}</v></c>`;
          }
          if (typeof valor === 'number') {
            // Un numero que no se puede escribir como numero se escribe como texto antes que
            // producir una celda invalida que impida abrir el archivo.
            if (!Number.isFinite(valor)) {
              return `<c r="${ref}"${estilo} t="inlineStr"><is><t>${textoDeCelda(String(valor))}</t></is></c>`;
            }
            return `<c r="${ref}"${estilo}><v>${valor}</v></c>`;
          }
          return `<c r="${ref}"${estilo} t="inlineStr"><is><t xml:space="preserve">${textoDeCelda(valor)}</t></is></c>`;
        })
        .join('');
      return `<row r="${numero}">${celdas}</row>`;
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${columnas}<sheetData>${filas}</sheetData></worksheet>`;
}

// Nombre de hoja admisible para Excel: hasta treinta y un caracteres y sin los que el formato
// reserva. Un nombre invalido no da error al escribir: da un archivo que no abre.
export function nombreHojaSeguro(nombre: string): string {
  const limpio = nombre.replace(/[[\]:*?/\\]/g, ' ').trim();
  const recortado = limpio.slice(0, 31);
  return recortado.length > 0 ? recortado : 'Hoja1';
}

// ===================================================================================
// Las partes fijas del paquete
// ===================================================================================
const TIPOS_CONTENIDO = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;

const RELACIONES_RAIZ = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

const RELACIONES_LIBRO = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

// Dos formatos de celda: el corriente y el de negrita. No hay formato de moneda ni de color de
// fondo. El estado de vencimiento NO se comunica por color (docs/06, accesibilidad): en la hoja va
// escrito en una columna de texto, que ademas es la unica forma de poder filtrar por el.
const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy-mm-dd"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

// Indice del formato de celda que corresponde a cada clase de fecha, con y sin negrita. Los dos
// formatos de fecha se declaran en ESTILOS, arriba: el 164 muestra solo la fecha y el 165 la fecha
// con la hora. Un numero de serie escrito con el estilo 0 se veria como 46200 en la hoja.
const ESTILO_FECHA: Record<'dia' | 'instante', { normal: number; negrita: number }> = {
  dia: { normal: 2, negrita: 3 },
  instante: { normal: 4, negrita: 5 },
};

function libroXml(nombreHoja: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${escaparXml(nombreHoja)}" sheetId="1" r:id="rId1"/></sheets></workbook>`;
}

// ===================================================================================
// El contenedor zip
// ===================================================================================
// Entradas ALMACENADAS, sin comprimir (metodo 0). Un kardex de un ano cabe en unas decenas de
// kilobytes y comprimir exigiria implementar deflate, que es la parte dificil del formato y la que
// mas se puede equivocar. Sin compresion el archivo es un poco mas grande y perfectamente valido.
interface EntradaZip {
  nombre: string;
  datos: Uint8Array;
}

// Origen del calendario de MS-DOS (1 de enero de 1980). Fija la fecha de las entradas para que el
// archivo sea determinista; ver la nota del encabezado.
const FECHA_DOS = 0x0021;
const HORA_DOS = 0x0000;

function textoABytes(texto: string): Uint8Array {
  return new TextEncoder().encode(texto);
}

function escribirEntero16(destino: Uint8Array, posicion: number, valor: number): void {
  destino[posicion] = valor & 0xff;
  destino[posicion + 1] = (valor >>> 8) & 0xff;
}

function escribirEntero32(destino: Uint8Array, posicion: number, valor: number): void {
  destino[posicion] = valor & 0xff;
  destino[posicion + 1] = (valor >>> 8) & 0xff;
  destino[posicion + 2] = (valor >>> 16) & 0xff;
  destino[posicion + 3] = (valor >>> 24) & 0xff;
}

// El tipo de retorno fija el respaldo en ArrayBuffer y no en el ArrayBufferLike generico: Blob, que
// es por donde sale el archivo al disco, no admite una vista sobre SharedArrayBuffer.
function construirZip(entradas: EntradaZip[]): Uint8Array<ArrayBuffer> {
  const locales: Uint8Array[] = [];
  const centrales: Uint8Array[] = [];
  let desplazamiento = 0;

  for (const entrada of entradas) {
    const nombre = textoABytes(entrada.nombre);
    const suma = crc32(entrada.datos);
    const tamano = entrada.datos.length;

    const cabeceraLocal = new Uint8Array(30 + nombre.length);
    escribirEntero32(cabeceraLocal, 0, 0x04034b50); // firma de cabecera local
    escribirEntero16(cabeceraLocal, 4, 20); // version necesaria para extraer
    escribirEntero16(cabeceraLocal, 6, 0x0800); // nombres en UTF-8
    escribirEntero16(cabeceraLocal, 8, 0); // metodo 0, almacenado
    escribirEntero16(cabeceraLocal, 10, HORA_DOS);
    escribirEntero16(cabeceraLocal, 12, FECHA_DOS);
    escribirEntero32(cabeceraLocal, 14, suma);
    escribirEntero32(cabeceraLocal, 18, tamano); // tamano comprimido
    escribirEntero32(cabeceraLocal, 22, tamano); // tamano original
    escribirEntero16(cabeceraLocal, 26, nombre.length);
    escribirEntero16(cabeceraLocal, 28, 0); // sin campo extra
    cabeceraLocal.set(nombre, 30);

    const central = new Uint8Array(46 + nombre.length);
    escribirEntero32(central, 0, 0x02014b50); // firma del directorio central
    escribirEntero16(central, 4, 20); // version con la que se escribio
    escribirEntero16(central, 6, 20); // version necesaria para extraer
    escribirEntero16(central, 8, 0x0800);
    escribirEntero16(central, 10, 0);
    escribirEntero16(central, 12, HORA_DOS);
    escribirEntero16(central, 14, FECHA_DOS);
    escribirEntero32(central, 16, suma);
    escribirEntero32(central, 20, tamano);
    escribirEntero32(central, 24, tamano);
    escribirEntero16(central, 28, nombre.length);
    escribirEntero16(central, 30, 0); // sin campo extra
    escribirEntero16(central, 32, 0); // sin comentario
    escribirEntero16(central, 34, 0); // numero de disco
    escribirEntero16(central, 36, 0); // atributos internos
    escribirEntero32(central, 38, 0); // atributos externos
    escribirEntero32(central, 42, desplazamiento); // donde empieza la cabecera local
    central.set(nombre, 46);

    locales.push(cabeceraLocal, entrada.datos);
    centrales.push(central);
    desplazamiento += cabeceraLocal.length + tamano;
  }

  const tamanoCentral = centrales.reduce((suma, c) => suma + c.length, 0);
  const fin = new Uint8Array(22);
  escribirEntero32(fin, 0, 0x06054b50); // firma de fin del directorio central
  escribirEntero16(fin, 4, 0); // numero de disco
  escribirEntero16(fin, 6, 0); // disco donde empieza el directorio
  escribirEntero16(fin, 8, entradas.length);
  escribirEntero16(fin, 10, entradas.length);
  escribirEntero32(fin, 12, tamanoCentral);
  escribirEntero32(fin, 16, desplazamiento); // donde empieza el directorio central
  escribirEntero16(fin, 20, 0); // sin comentario

  const partes = [...locales, ...centrales, fin];
  const total = partes.reduce((suma, p) => suma + p.length, 0);
  const salida = new Uint8Array(total);
  let posicion = 0;
  for (const parte of partes) {
    salida.set(parte, posicion);
    posicion += parte.length;
  }
  return salida;
}

// ===================================================================================
// Punto de entrada
// ===================================================================================
// Arma el paquete completo de una hoja y devuelve sus bytes. No toca el documento ni descarga nada:
// eso lo hace descargarLibro, aparte, para que esta parte se pueda probar sin navegador.
export function construirLibro(hoja: HojaLibro): Uint8Array<ArrayBuffer> {
  const nombre = nombreHojaSeguro(hoja.nombre);
  return construirZip([
    { nombre: '[Content_Types].xml', datos: textoABytes(TIPOS_CONTENIDO) },
    { nombre: '_rels/.rels', datos: textoABytes(RELACIONES_RAIZ) },
    { nombre: 'xl/workbook.xml', datos: textoABytes(libroXml(nombre)) },
    { nombre: 'xl/_rels/workbook.xml.rels', datos: textoABytes(RELACIONES_LIBRO) },
    { nombre: 'xl/styles.xml', datos: textoABytes(ESTILOS) },
    {
      nombre: 'xl/worksheets/sheet1.xml',
      datos: textoABytes(hojaXml({ ...hoja, nombre })),
    },
  ]);
}

export const TIPO_MIME_XLSX =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// Ofrece los bytes como descarga. La direccion temporal se libera siempre: sin eso, cada exportacion
// dejaria el archivo completo retenido en memoria hasta recargar la pestana.
export function descargarLibro(
  bytes: Uint8Array<ArrayBuffer>,
  nombreArchivo: string,
): void {
  const blob = new Blob([bytes], { type: TIPO_MIME_XLSX });
  const direccion = URL.createObjectURL(blob);
  try {
    const enlace = document.createElement('a');
    enlace.href = direccion;
    enlace.download = nombreArchivo;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
  } finally {
    URL.revokeObjectURL(direccion);
  }
}
