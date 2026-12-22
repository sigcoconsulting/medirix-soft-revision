import type { ConfiguracionInstitucion } from '../../api/configuracion';
import type { CabeceraKardex, FiltroKardex, MovimientoKardex } from '../../api/kardex';
import { formatearFecha, formatearFechaHora } from '../../dominio/fechas';
import { META_SEMAFORO, calcularSemaforo } from '../../dominio/semaforo';
import type { DiaIso } from '../../dominio/hoyInstitucional';
import type { HojaLibro } from '../../exportacion/libroExcel';
import {
  celdaFecha,
  celdaFechaHora,
  construirLibro,
  descargarLibro,
} from '../../exportacion/libroExcel';
import { detalleDelMovimiento, documentoDeOrigen, tipoDeMovimiento } from './movimientos';

// Armado de la hoja de Excel del kardex consultado (Paso 11, M06). El kardex es evidencia en visita
// de habilitacion (ficha M06), y por eso el archivo no es un volcado de columnas: lleva el
// encabezado institucional tomado de la configuracion, dice que consulta lo produjo y con que reloj,
// y repite en texto todo lo que en pantalla se apoya en color.
//
// EL ARCHIVO NO AGREGA NI RECALCULA NADA. Las filas son las que la pantalla ya tiene, con el saldo
// acumulado tal como lo calculo vw_kardex. Si esta funcion sumara por su cuenta habria una tercera
// definicion del saldo -la de la base, la de la pantalla y la del archivo- y el que un auditor se
// lleve seria justamente el que nadie prueba. Aqui solo se transcribe.
//
// EL ESTADO DE VENCIMIENTO VA ESCRITO, NO PINTADO (docs/06, R17). En la hoja es una columna de texto
// con el estado del lote. No se usa color de fondo: un archivo coloreado no se puede filtrar por
// estado, no sirve a quien no distingue colores y se pierde al copiar las celdas a otro documento.
//
// El inventario no se valoriza: la hoja no lleva valor unitario, total ni ninguna cifra monetaria
// (regla innegociable 9).

export interface DatosExportacionKardex {
  configuracion: ConfiguracionInstitucion | null;
  cabecera: CabeceraKardex | null;
  filtro: FiltroKardex;
  movimientos: MovimientoKardex[];
  // Instante del reloj de la BASE, nunca del equipo (regla innegociable 4). Sella la generacion del
  // archivo. YA NO decide el estado de vencimiento: eso lo decide `hoy`.
  horaServidor: string;
  // DIA DE CALENDARIO EN LA INSTITUCION (AAAA-MM-DD) con el que se juzga el vencimiento de cada
  // lote. Antes se usaba `horaServidor` y la escala lo normalizaba a dia con los campos locales del
  // EQUIPO, de modo que la hoja exportada podia declarar un estado de vencimiento calculado con el
  // calendario del computador del operario y no con el de la institucion (asunto P42). Nulo si no
  // se pudo establecer: la columna queda en blanco antes que afirmar un estado equivocado.
  hoy: DiaIso | null;
  umbralVerdeMeses: number;
  umbralAmarilloMeses: number;
  // Saldo de la seleccion, tal como lo devolvio saldo_a_fecha. Nulo cuando no hubo consulta.
  saldoCalculado: number | null;
  // Fecha de corte con la que se pidio el saldo, cuando el operario reconstruyo una fecha pasada.
  fechaCorte: string | null;
}

// Rotulos de las columnas de movimientos. Son los nueve de la maqueta aprobada mas tres que en
// pantalla viven en la cabecera y en el chip: el lote, su vencimiento y su estado. En la hoja hacen
// falta en cada fila porque una consulta sin filtro de lote mezcla varios, y una fila suelta copiada
// a otro documento debe seguir diciendo de que lote habla.
export const COLUMNAS_KARDEX = [
  'Fecha y hora',
  'Documento',
  'Documento de origen',
  'Tipo de movimiento',
  'Detalle',
  'Entrada',
  'Salida',
  'Saldo',
  'Almacén',
  'Usuario',
  'Lote',
  'Vencimiento del lote',
  'Estado del lote',
] as const;

const ANCHOS_KARDEX = [18, 18, 20, 24, 42, 10, 10, 10, 22, 22, 16, 16, 16];

function texto(valor: string | null | undefined): string {
  return valor && valor.length > 0 ? valor : '—';
}

// Describe la consulta que produjo el archivo. Sin esto la hoja seria un listado sin contexto y
// nadie podria repetir la consulta para comprobarla.
function descripcionDelFiltro(filtro: FiltroKardex): string {
  const partes = [`Producto ${filtro.producto}`];
  partes.push(filtro.lote ? `lote ${filtro.lote}` : 'todos los lotes');
  partes.push(
    filtro.almacen ? `almacén ${filtro.almacen}` : 'todos los almacenes asignados',
  );
  if (filtro.desde && filtro.hasta) {
    partes.push(`del ${formatearFecha(filtro.desde)} al ${formatearFecha(filtro.hasta)}`);
  } else if (filtro.desde) {
    partes.push(`desde el ${formatearFecha(filtro.desde)}`);
  } else if (filtro.hasta) {
    partes.push(`hasta el ${formatearFecha(filtro.hasta)}`);
  } else {
    partes.push('sin límite de fechas');
  }
  return partes.join(', ');
}

// ===================================================================================
// La hoja
// ===================================================================================
export function hojaDelKardex(datos: DatosExportacionKardex): HojaLibro {
  const {
    configuracion,
    cabecera,
    filtro,
    movimientos,
    horaServidor,
    hoy,
    umbralVerdeMeses,
    umbralAmarilloMeses,
    saldoCalculado,
    fechaCorte,
  } = datos;

  const filas: HojaLibro['filas'] = [];

  // Encabezado institucional, tomado de la configuracion y no cableado (CLAUDE.md, numeral 8).
  filas.push({ celdas: [texto(configuracion?.razon_social)], negrita: true });
  if (configuracion) {
    filas.push({
      celdas: [
        `${configuracion.tipo_identificacion} ${configuracion.numero_identificacion}`,
      ],
    });
    const lugar = [configuracion.direccion, configuracion.ciudad]
      .filter((p) => p && p.length > 0)
      .join(', ');
    if (lugar.length > 0) {
      filas.push({ celdas: [lugar] });
    }
  }
  filas.push({ celdas: ['Kardex de inventario'], negrita: true });
  filas.push({ celdas: ['Consulta', descripcionDelFiltro(filtro)] });
  // La hora de generacion es la del servidor. Queda escrita para que el archivo diga cuando se saco
  // y contra que reloj, que es lo que permite confrontarlo con el sistema despues.
  filas.push({
    celdas: ['Generado', `${formatearFechaHora(horaServidor)} (hora del servidor)`],
  });

  if (cabecera) {
    filas.push({
      celdas: ['Producto', `${cabecera.producto_codigo} ${cabecera.descripcion}`],
    });
    filas.push({ celdas: ['Unidad de medida base', texto(cabecera.unidad_base)] });
    filas.push({
      celdas: ['Registro sanitario del lote', texto(cabecera.registro_sanitario_numero)],
    });
  }

  // El saldo se declara con su procedencia. No es un campo editable y no se almacena en ninguna
  // parte: es la suma de los movimientos que siguen (regla innegociable 7).
  filas.push({
    celdas: [
      fechaCorte ? `Saldo calculado al ${formatearFecha(fechaCorte)}` : 'Saldo calculado',
      saldoCalculado === null ? '—' : saldoCalculado,
      'Suma de entradas menos salidas. No es un campo editable y no se almacena.',
    ],
    negrita: true,
  });

  // Fila en blanco para separar el encabezado de la tabla.
  filas.push({ celdas: [] });

  filas.push({ celdas: [...COLUMNAS_KARDEX], negrita: true });

  for (const m of movimientos) {
    const estado = calcularSemaforo(
      m.fecha_vencimiento,
      hoy,
      umbralVerdeMeses,
      umbralAmarilloMeses,
    );
    filas.push({
      celdas: [
        // LA FECHA VIAJA COMO FECHA DE HOJA DE CALCULO Y NO COMO TEXTO (asunto P31, cerrado en
        // el Paso 17A). Antes era `formatearFechaHora(m.fecha_hora)`, una cadena: ordenar por
        // esta columna ordenaba alfabeticamente y ninguna funcion de fecha de la hoja operaba
        // sobre ella. El porque de la conversion esta en src/exportacion/libroExcel.ts.
        celdaFechaHora(m.fecha_hora),
        m.documento_consecutivo,
        texto(documentoDeOrigen(m)),
        tipoDeMovimiento(m),
        texto(detalleDelMovimiento(m)),
        // La cantidad va en la columna de su signo y la otra queda vacia, igual que el kardex en
        // papel. Vacia, no en cero: un cero en la columna de salidas se lee como un movimiento.
        m.signo === 'entrada' ? m.cantidad : null,
        m.signo === 'salida' ? m.cantidad : null,
        m.saldo_acumulado,
        texto(
          m.almacen_nombre ? `${m.almacen_codigo} ${m.almacen_nombre}` : m.almacen_codigo,
        ),
        texto(m.usuario_nombre),
        texto(m.lote),
        m.fecha_vencimiento ? celdaFecha(m.fecha_vencimiento) : '—',
        META_SEMAFORO[estado].etiqueta,
      ],
    });
  }

  if (movimientos.length === 0) {
    filas.push({ celdas: ['Sin movimientos en el rango consultado'] });
  }

  return { nombre: 'Kardex', filas, anchos: ANCHOS_KARDEX };
}

// ===================================================================================
// Nombre del archivo
// ===================================================================================
// Identifica la consulta sin ambiguedad para que dos descargas distintas no se pisen en la carpeta
// de descargas. Se reduce a lo que un sistema de archivos admite en cualquier plataforma.
export function nombreArchivoKardex(filtro: FiltroKardex, horaServidor: string): string {
  const sello = horaServidor.slice(0, 10);
  const partes = ['kardex', filtro.producto, filtro.lote ?? 'todos-los-lotes', sello];
  const limpio = partes
    .join('-')
    .normalize('NFD')
    .replace(/[\u0300-\u036F]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return `${limpio}.xlsx`;
}

// Punto de entrada de la pantalla: arma la hoja, la empaqueta y la ofrece como descarga. No deja
// copia en ninguna parte.
export function exportarKardex(datos: DatosExportacionKardex): void {
  const bytes = construirLibro(hojaDelKardex(datos));
  descargarLibro(bytes, nombreArchivoKardex(datos.filtro, datos.horaServidor));
}
