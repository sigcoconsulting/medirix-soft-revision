import type { ConfiguracionInstitucion } from '../../api/configuracion';
import type {
  AlertaTablero,
  BloqueTablero,
  FilaConsumoArea,
  FilaDesempeno,
  FilaExistencias,
  FilaInmovilizado,
  FilaRotacion,
  FilaTendencia,
  FiltrosTablero,
  HistoricoTablero,
} from '../../api/tablero';
import { FILTROS_NO_APLICABLES } from '../../api/tablero';
import { ETIQUETA_CATEGORIA } from '../../componentes/IconosCategoria';
import { formatearFecha, formatearFechaHora } from '../../dominio/fechas';
import { ubicarRuta } from '../../dominio/navegacion';
import type { FilaLibro, HojaLibro, ValorCelda } from '../../exportacion/libroExcel';
import { celdaFecha, construirLibro, descargarLibro } from '../../exportacion/libroExcel';

// =================================================================================================
// EXPORTACION A EXCEL DE CADA BLOQUE DEL TABLERO (decision T8, Paso 17A)
// =================================================================================================
// REUTILIZA EL GENERADOR EXISTENTE -src/exportacion/libroExcel.ts-, el mismo que produce el archivo
// del kardex. No se escribe un segundo generador: un .xlsx mal armado no falla a medias, Excel lo
// rechaza entero, y la validez del contenedor ya esta probada en un solo sitio.
//
// LAS FECHAS VAN COMO FECHAS DE HOJA DE CALCULO Y NO COMO TEXTO (asunto P31, cerrado en este paso).
// Se usan las celdas de fecha del generador, de modo que ordenar por una columna de fecha ordena
// cronologicamente y las funciones de fecha de la hoja operan sobre ella.
//
// EL ARCHIVO NO RECALCULA NADA. Transcribe exactamente las filas que la base devolvio y que la
// pantalla ya muestra. Si sumara por su cuenta habria una tercera definicion de cada indicador -la
// de la base, la de la pantalla y la del archivo- y el que se lleve el auditor seria el que nadie
// prueba. Es el mismo criterio que la hoja del kardex dejo escrito.
//
// CADA HOJA DICE QUE FILTRO SE APLICO Y CUAL NO APLICA A ESE BLOQUE (decision T3). Un archivo que
// callara el filtro aplicado seria un listado sin contexto que nadie podria repetir para
// comprobarlo; y un archivo que callara que el area se ignoro en el bloque de existencias dejaria a
// quien lo lea creyendo que las cifras son de su area.
//
// NINGUNA HOJA LLEVA UNA CIFRA MONETARIA (decision T9, regla innegociable 9): el inventario no se
// valoriza y no existe valor unitario en el modelo del que pudiera salir una.

const SIN_DATO = '—';

// NINGUNA CELDA DE ESTAS HOJAS MUESTRA UN IDENTIFICADOR INTERNO. Es la misma exigencia que la
// pantalla, y aqui pesa mas: el Excel es el archivo que se lleva un auditor, y seis meses despues
// nadie va a traducir «baja_deterioro», «info» o «/ordenes». La base devuelve esos valores porque
// son claves estables -no dependen del idioma ni de la redaccion, y de eso vive la prueba del banco
// que verifica el contrato de cada bloque-, y es esta capa la que los nombra con palabras.
// LOS ROTULOS DE PANTALLA NO SE ESCRIBEN DOS VECES: se leen de src/dominio/navegacion.tsx, que es
// donde vive el nombre de cada modulo y de donde salen el menu lateral y las migas de pan. Una
// segunda lista aqui se desincronizaria el dia en que un modulo cambie de nombre.
const ROTULO_SEVERIDAD: Record<string, string> = {
  negro: 'Negra, vencido',
  rojo: 'Roja, crítica',
  amarillo: 'Amarilla, atención',
  info: 'Informativa',
};

const ROTULO_DIMENSION: Record<string, string> = {
  total: 'Total',
  categoria: 'Por categoría',
  almacen: 'Por almacén',
  vencimiento: 'Por franja de vencimiento',
};

function rotuloPantalla(ruta: string): string {
  return ubicarRuta(ruta)?.etiqueta ?? ruta;
}

// EL VENCIMIENTO DE UNA ALERTA: TRES CASOS Y NO DOS. «No aplica» solo es cierto para un lote que de
// verdad no tiene vencimiento, que es el del insumo sin control de lote. Una fila que no es de un
// lote -el bajo stock minimo, que es del producto- no tiene nada a lo que la fecha pudiera aplicar,
// y escribir «No aplica» alli afirma algo sobre un lote inexistente; lleva un guion, que es lo que
// esta hoja usa para «este dato no existe en esta fila».
function vencimientoDeAlerta(a: AlertaTablero): ValorCelda {
  if (a.fecha_vencimiento) {
    return celdaFecha(a.fecha_vencimiento);
  }
  return a.lote ? 'No aplica' : SIN_DATO;
}

function texto(valor: string | null | undefined): string {
  return valor && valor.length > 0 ? valor : SIN_DATO;
}

function etiquetaCategoria(valor: string | null): string {
  if (!valor) {
    return SIN_DATO;
  }
  return ETIQUETA_CATEGORIA[valor as keyof typeof ETIQUETA_CATEGORIA] ?? valor;
}

// Rotulo legible de cada franja de semaforizacion, el mismo que usa la pantalla.
export const ETIQUETA_FRANJA: Record<string, string> = {
  vigente: 'Verde, vigente',
  alerta: 'Amarillo, próximo a vencer',
  critico: 'Rojo, crítico',
  vencido: 'Negro, vencido',
  'sin-vencimiento': 'Sin vencimiento',
};

export const TITULO_BLOQUE: Record<BloqueTablero, string> = {
  alertas: 'Alertas accionables',
  existencias: 'Existencias y composición',
  rotacion: 'Rotación y consumo',
  desempeno: 'Desempeño del proceso',
};

export interface DatosExportacionTablero {
  bloque: BloqueTablero;
  configuracion: ConfiguracionInstitucion | null;
  filtros: FiltrosTablero;
  // Nombre legible del almacen y del area seleccionados, para que la hoja no muestre un codigo
  // suelto que nadie pueda interpretar seis meses despues.
  almacenNombre: string | null;
  areaNombre: string | null;
  // Instante del reloj de la BASE, nunca del equipo (regla innegociable 4). Sella la generacion.
  horaServidor: string;
  // La advertencia de historico insuficiente, tal como la decidio la base. Se escribe en la hoja del
  // bloque de rotacion, por la decision T6: la advertencia aparece en pantalla Y en el Excel.
  historico: HistoricoTablero | null;
  alertas?: AlertaTablero[];
  existencias?: FilaExistencias[];
  inmovilizado?: FilaInmovilizado[];
  rotacion?: FilaRotacion[];
  consumoPorArea?: FilaConsumoArea[];
  tendencia?: FilaTendencia[];
  desempeno?: FilaDesempeno[];
}

// Encabezado comun: quien es la institucion, que bloque es, con que filtro y con que reloj.
function encabezado(datos: DatosExportacionTablero): FilaLibro[] {
  const { configuracion, filtros, bloque } = datos;
  const filas: FilaLibro[] = [];
  filas.push({
    celdas: [configuracion?.razon_social ?? 'Identidad institucional sin configurar'],
    negrita: true,
  });
  if (configuracion) {
    filas.push({
      celdas: [
        `${configuracion.tipo_identificacion} ${configuracion.numero_identificacion}`,
      ],
    });
  }
  filas.push({
    celdas: [`Tablero de indicadores — ${TITULO_BLOQUE[bloque]}`],
    negrita: true,
  });
  filas.push({
    celdas: ['Generado', `${formatearFechaHora(datos.horaServidor)} (hora del servidor)`],
  });
  filas.push({
    celdas: [
      'Periodo',
      `${formatearFecha(filtros.desde)} a ${formatearFecha(filtros.hasta)}`,
    ],
  });
  filas.push({
    celdas: [
      'Almacén',
      filtros.almacen
        ? `${filtros.almacen} ${datos.almacenNombre ?? ''}`.trim()
        : 'Todos los almacenes asignados',
    ],
  });
  filas.push({
    celdas: [
      'Categoría',
      filtros.categoria ? etiquetaCategoria(filtros.categoria) : 'Todas',
    ],
  });
  filas.push({
    celdas: [
      'Área o servicio',
      filtros.area ? (datos.areaNombre ?? filtros.area) : 'Todas',
    ],
  });

  // LOS FILTROS QUE NO APLICAN A ESTE BLOQUE SE DICEN, no se ignoran en silencio (decision T3).
  const noAplican = FILTROS_NO_APLICABLES[bloque];
  for (const aviso of Object.values(noAplican)) {
    if (aviso) {
      filas.push({ celdas: ['Filtro no aplicable', aviso] });
    }
  }

  filas.push({
    celdas: [
      'Nota',
      'El inventario no se valoriza: este archivo no contiene ninguna cifra monetaria.',
    ],
  });
  filas.push({ celdas: [] });
  return filas;
}

// Advertencia de historico insuficiente (R19). Va en la hoja del bloque de rotacion porque es el
// bloque cuyas cifras no son confiables sin tres meses de historia. La decide la BASE, no esta hoja.
function advertenciaHistorico(h: HistoricoTablero | null): FilaLibro[] {
  if (!h || !h.historico_insuficiente) {
    return [];
  }
  const cuanto =
    h.primer_movimiento === null
      ? 'no hay ningún movimiento registrado en el alcance consultado'
      : `el primer movimiento registrado es del ${formatearFecha(h.primer_movimiento)}, ` +
        `es decir ${h.meses_historico ?? 0} meses de historia`;
  return [
    {
      celdas: [
        'ADVERTENCIA',
        `Histórico inferior a tres meses: ${cuanto}. La cobertura en días y el consumo promedio ` +
          'se muestran como referencia preliminar y no deben usarse para decidir una compra ' +
          '(regla R19).',
      ],
      negrita: true,
    },
    { celdas: [] },
  ];
}

function filaVacia(): FilaLibro {
  return { celdas: [] };
}

function seccion(titulo: string, rotulos: string[]): FilaLibro[] {
  return [
    { celdas: [titulo], negrita: true },
    { celdas: [...rotulos], negrita: true },
  ];
}

// -------------------------------------------------------------------------------------------------
// Las cuatro hojas
// -------------------------------------------------------------------------------------------------
export const COLUMNAS_ALERTAS = [
  'Orden de criticidad',
  'Tipo de alerta',
  'Severidad',
  'Producto',
  'Descripción',
  'Categoría',
  'Lote',
  'Almacén',
  'Vence',
  'Días restantes',
  'Cantidad',
  'Unidad base',
  'Detalle',
  'Acción sugerida',
  'Pantalla que la resuelve',
] as const;

const ETIQUETA_TIPO_ALERTA: Record<string, string> = {
  lote_vencido: 'Lote vencido con existencia',
  solicitud_pendiente: 'Solicitud de baja o ajuste pendiente',
  cuarentena: 'Existencia en cuarentena',
  por_vencer: 'Próximo a vencer',
  bajo_minimo: 'Bajo stock mínimo',
  solicitud_area: 'Solicitud de área con saldo pendiente',
};

function hojaAlertas(datos: DatosExportacionTablero): HojaLibro {
  const filas = [...encabezado(datos), ...seccion('Alertas', [...COLUMNAS_ALERTAS])];
  const alertas = datos.alertas ?? [];
  for (const a of alertas) {
    filas.push({
      celdas: [
        a.orden,
        ETIQUETA_TIPO_ALERTA[a.tipo] ?? a.tipo,
        ROTULO_SEVERIDAD[a.severidad] ?? a.severidad,
        texto(a.producto_codigo),
        texto(a.producto_descripcion),
        etiquetaCategoria(a.categoria),
        texto(a.lote),
        a.almacen_codigo
          ? `${a.almacen_codigo} ${a.almacen_nombre ?? ''}`.trim()
          : 'Todo el alcance consultado',
        vencimientoDeAlerta(a),
        a.dias_restantes,
        a.cantidad,
        texto(a.unidad_base),
        texto(a.detalle),
        a.accion,
        rotuloPantalla(a.ruta),
      ] as ValorCelda[],
    });
  }
  if (alertas.length === 0) {
    filas.push({ celdas: ['Sin alertas en el alcance consultado'] });
  }
  return {
    nombre: 'Alertas',
    filas,
    anchos: [8, 34, 12, 14, 42, 22, 16, 26, 14, 14, 14, 16, 60, 20, 18],
  };
}

function hojaExistencias(datos: DatosExportacionTablero): HojaLibro {
  const filas = [
    ...encabezado(datos),
    // SIN LA COLUMNA «CLAVE», QUE ERA UN IDENTIFICADOR INTERNO EN UNA HOJA VISIBLE
    // («inactivas_con_existencia», «sin-vencimiento»). No se pierde informacion: la columna
    // Etiqueta nombra con palabras exactamente la misma fila, y es la que ya se leia.
    ...seccion('Existencias por dimensión', [
      'Dimensión',
      'Etiqueta',
      'Unidad base',
      'Unidades',
      'Referencias',
      'Lotes',
    ]),
  ];
  const existencias = datos.existencias ?? [];
  for (const e of existencias) {
    filas.push({
      celdas: [
        ROTULO_DIMENSION[e.dimension] ?? e.dimension,
        e.dimension === 'vencimiento'
          ? (ETIQUETA_FRANJA[e.clave] ?? e.etiqueta)
          : e.dimension === 'categoria'
            ? etiquetaCategoria(e.clave)
            : e.etiqueta,
        e.unidad_base,
        e.unidades,
        e.referencias,
        e.lotes,
      ],
    });
  }
  if (existencias.length === 0) {
    filas.push({ celdas: ['Sin existencia en el alcance consultado'] });
  }

  filas.push(filaVacia());
  filas.push({
    celdas: [
      'Nota de unidades',
      'Ninguna cifra de unidades suma unidades de medida distintas: cada fila lleva su unidad base.',
    ],
  });
  filas.push(filaVacia());

  filas.push(
    ...seccion('Inventario inmovilizado', [
      'Producto',
      'Descripción',
      'Categoría',
      'Lote',
      'Almacén',
      'Saldo',
      'Unidad base',
      'Última salida a consumo',
      'Primera entrada',
      'Días sin salida',
      'Parámetro de días',
    ]),
  );
  const inmovilizado = datos.inmovilizado ?? [];
  for (const i of inmovilizado) {
    filas.push({
      celdas: [
        i.producto_codigo,
        i.producto_descripcion,
        etiquetaCategoria(i.categoria),
        texto(i.lote),
        `${i.almacen_codigo} ${i.almacen_nombre}`.trim(),
        i.saldo,
        i.unidad_base,
        i.fecha_ultima_salida ? celdaFecha(i.fecha_ultima_salida) : 'Nunca',
        i.fecha_primera_entrada ? celdaFecha(i.fecha_primera_entrada) : SIN_DATO,
        i.dias_sin_salida,
        i.dias_parametro,
      ],
    });
  }
  if (inmovilizado.length === 0) {
    filas.push({
      celdas: ['Ningún lote supera los días del parámetro sin salidas a consumo'],
    });
  }
  // LA PRIMERA COLUMNA SE ENSANCHA A 26 porque esta hoja lleva DOS secciones de forma distinta y
  // el ancho es por indice de columna: la primera es «Dimensión» en la seccion de existencias, cuyo
  // rotulo mas largo es «Por franja de vencimiento», y «Producto» en la de inmovilizado, que cabe
  // sobrado. Se dimensiona por el rotulo largo, que es el que quedaria cortado.
  return {
    nombre: 'Existencias',
    filas,
    anchos: [26, 34, 18, 14, 14, 14, 24, 18, 16, 16],
  };
}

function hojaRotacion(datos: DatosExportacionTablero): HojaLibro {
  const filas = [
    ...encabezado(datos),
    ...advertenciaHistorico(datos.historico),
    ...seccion('Consumo y cobertura por producto', [
      'Producto',
      'Descripción',
      'Categoría',
      'Unidad base',
      'Consumo del periodo',
      'Consumo promedio diario',
      'Saldo actual',
      'Cobertura en días',
      'Días del periodo',
    ]),
  ];
  const rotacion = datos.rotacion ?? [];
  for (const r of rotacion) {
    filas.push({
      celdas: [
        r.producto_codigo,
        r.producto_descripcion,
        etiquetaCategoria(r.categoria),
        r.unidad_base,
        r.consumo,
        r.consumo_diario,
        r.saldo,
        // SIN CONSUMO NO ES CERO NI INFINITO: no es calculable, y la celda lo dice con palabras en
        // lugar de un numero que invitaria a decidir una compra con el.
        r.sin_consumo ? 'Sin consumo en el periodo' : r.cobertura_dias,
        r.dias_periodo,
      ],
    });
  }
  if (rotacion.length === 0) {
    filas.push({ celdas: ['Sin consumo ni existencia en el alcance consultado'] });
  }

  filas.push(filaVacia());
  filas.push(
    ...seccion('Consumo por área o servicio', [
      'Área o servicio',
      'Unidad base',
      'Consumo del periodo',
      'Referencias',
    ]),
  );
  const areas = datos.consumoPorArea ?? [];
  for (const a of areas) {
    filas.push({ celdas: [a.area_nombre, a.unidad_base, a.consumo, a.referencias] });
  }
  if (areas.length === 0) {
    filas.push({ celdas: ['Sin consumo por área en el periodo'] });
  }

  filas.push(filaVacia());
  filas.push(
    ...seccion('Tendencia mensual del consumo', [
      'Mes',
      'Unidad base',
      'Consumo',
      'Referencias',
    ]),
  );
  const tendencia = datos.tendencia ?? [];
  for (const t of tendencia) {
    filas.push({ celdas: [celdaFecha(t.mes), t.unidad_base, t.consumo, t.referencias] });
  }
  if (tendencia.length === 0) {
    filas.push({ celdas: ['Sin consumo mensual en el periodo'] });
  }
  return {
    nombre: 'Rotación',
    filas,
    anchos: [16, 42, 24, 16, 20, 24, 14, 20, 16],
  };
}

const ROTULO_FORMATO: Record<string, string> = {
  porcentaje: 'Porcentaje',
  dias: 'Días',
  unidades: 'Unidades',
  conteo: 'Conteo',
};

function hojaDesempeno(datos: DatosExportacionTablero): HojaLibro {
  const filas = [
    ...encabezado(datos),
    ...seccion('Indicadores de desempeño', [
      'Indicador',
      'Unidad base',
      'Valor',
      'Formato',
      'Numerador',
      'Denominador',
      'Medible',
      'Nota',
    ]),
  ];
  const desempeno = datos.desempeno ?? [];
  for (const d of desempeno) {
    filas.push({
      celdas: [
        d.etiqueta,
        texto(d.unidad_base),
        // UN INDICADOR NO MEDIBLE NO SE ESCRIBE COMO CERO: se escribe «No medible» y la nota dice
        // por que. Cero por ciento de cumplimiento y «ninguna orden declaro fecha comprometida»
        // son hechos distintos, y confundirlos en una hoja que va a una visita es grave.
        d.aplicable ? d.valor : 'No medible',
        ROTULO_FORMATO[d.formato] ?? d.formato,
        d.numerador,
        d.denominador,
        d.aplicable ? 'Sí' : 'No',
        texto(d.nota),
      ] as ValorCelda[],
    });
  }
  if (desempeno.length === 0) {
    filas.push({ celdas: ['Sin datos de desempeño en el periodo consultado'] });
  }
  return {
    nombre: 'Desempeño',
    filas,
    anchos: [42, 16, 14, 14, 14, 16, 10, 70],
  };
}

export function hojaDelBloque(datos: DatosExportacionTablero): HojaLibro {
  switch (datos.bloque) {
    case 'alertas':
      return hojaAlertas(datos);
    case 'existencias':
      return hojaExistencias(datos);
    case 'rotacion':
      return hojaRotacion(datos);
    case 'desempeno':
      return hojaDesempeno(datos);
  }
}

export function nombreArchivoBloque(bloque: BloqueTablero, horaServidor: string): string {
  const sello = horaServidor.slice(0, 10);
  return `tablero-${bloque}-${sello}.xlsx`.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

export function exportarBloqueTablero(datos: DatosExportacionTablero): void {
  const bytes = construirLibro(hojaDelBloque(datos));
  descargarLibro(bytes, nombreArchivoBloque(datos.bloque, datos.horaServidor));
}
