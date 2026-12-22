// DATOS FICTICIOS DE LOS CUATRO DOCUMENTOS IMPRESOS. Fuente unica, 2026-11-25, Paso 16.
//
// POR QUE VIVEN AQUI Y NO EN EL GENERADOR, QUE ES DONDE NACIERON. Hacen falta en DOS sitios y no en
// uno: el generador de los ejemplos y del banco de impresion -que compone los documentos sueltos,
// sin aplicacion ni base- y la pantalla de prueba de impresion, que los monta DENTRO del armazon
// real de la aplicacion. Ese segundo camino se agrego porque el primero demostro ser CIEGO a un
// defecto real: los cuatro documentos impresos desde la aplicacion salian con una segunda hoja en
// blanco, y el documento suelto nunca la exhibia. Con los datos en dos copias, los dos caminos
// podrian divergir y la evidencia dejaria de comparar lo mismo; de ahi una sola fuente.
//
// Los tipos son los que consumen los componentes de impresion, de modo que el compilador comprueba
// que estos datos ficticios siguen correspondiendo al dato real que entrega la base. Cuando una
// consulta cambie de forma, estos datos dejaran de compilar, que es justo lo que se quiere.
//
// Ningun dato de valor monetario, en ninguna parte: el inventario no se valoriza (regla innegociable
// 9). Ningun dato de paciente (CLAUDE.md numeral 8). Las personas y el proveedor son inventados.
//
// Se importa desde codigo que SOLO corre en desarrollo (la pantalla de prueba, detras de
// import.meta.env.DEV) y desde un guion de node, de modo que no entra al empaquetado de produccion.

import type { Categoria } from '../dominio/aplicabilidad';
import type { ConfiguracionInstitucion } from '../api/configuracion';
import type {
  FirmanteActa,
  LineaRecepcionDetalle,
  RecepcionDetalle,
} from '../api/recepcion';
import type { LineaOrdenDetalle, OrdenDetalle } from '../api/ordenes';
import type { ActaEntregaDetalle, LineaActaEntrega, ReglaAplicada } from '../api/salida';
import type { LineaToma, TomaListado } from '../api/toma';

// Lo que cambia de una linea del acta a otra. Se declara para que el ayudante de abajo no reciba un
// objeto sin forma: siete lineas con veinte campos cada una esconderian un error de nombre.
interface DatosLineaActa {
  codigo: string;
  descripcion: string;
  categoria: Categoria;
  presentacion?: string | null;
  unidad?: string;
  clase_riesgo?: string | null;
  marca?: string | null;
  fabricante?: string | null;
  conservacion?: string | null;
  lote: string;
  fabricacion?: string | null;
  vencimiento?: string | null;
  registro?: string | null;
  estadoRegistro?: 'vigente' | 'vencido' | 'na_rs';
  solicitada?: number | null;
  recibida: number;
  cumpleAdmin?: boolean;
  cumpleTecnica?: boolean;
  almacen?: string;
  almacenNombre?: string;
  observaciones?: string | null;
}

interface DatosLineaEntrega {
  codigo: string;
  descripcion: string;
  lote: string;
  vencimiento?: string | null;
  unidad?: string;
  solicitada: number;
  entregada: number;
  regla?: ReglaAplicada;
}
// =============================================================================================
// DATOS FICTICIOS
// =============================================================================================
// Ningun dato de valor monetario, en ninguna parte: el inventario no se valoriza (regla
// innegociable 9). Ningun dato de paciente (CLAUDE.md numeral 8).

export const CONFIG: ConfiguracionInstitucion = {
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
  firmante_responsable_tecnico_id: 'usr-rt',
  firmante_lider_biomedico_id: 'usr-lb',
};

export const PROVEEDOR: NonNullable<RecepcionDetalle['proveedor']> = {
  id: 'prov-1',
  razon_social: 'SUMINISTROS HOSPITALARIOS S.A.',
  tipo_identificacion: 'NIT',
  numero_identificacion: '830009988',
  digito_verificacion: '7',
  direccion: 'Carrera 50 # 100-15',
  ciudad: 'Bogotá',
  telefono: '(601) 4440000',
  correo: 'ventas@suministroshosp.co',
  estado_vigencia: 'aprobado',
  es_interno: false,
};

// Los tres firmantes del acta, tal como los devuelve public.firmantes_acta_recepcion: siempre tres,
// en este orden, con `designado` en false cuando no hay persona detras.
export const FIRMANTES: FirmanteActa[] = [
  {
    rol: 'auxiliar_registro',
    nombre: 'Laura Gómez',
    cargo: 'Auxiliar de almacén',
    designado: true,
  },
  {
    rol: 'responsable_tecnico',
    nombre: 'Natalia Suárez',
    cargo: 'Regente de farmacia',
    designado: true,
  },
  {
    rol: 'lider_biomedico',
    nombre: 'Andrés Parra',
    cargo: 'Líder de tecnología biomédica',
    designado: true,
  },
];

// Linea del acta de recepcion. Se escribe como ayudante porque el acta de ejemplo lleva siete, una
// por cada caso que hay que ver en el papel, y repetir veinte campos siete veces esconderia lo que
// cambia entre una y otra.
function lineaActa(numero: number, datos: DatosLineaActa): LineaRecepcionDetalle {
  return {
    numero_linea: numero,
    producto_codigo: datos.codigo,
    descripcion: datos.descripcion,
    categoria: datos.categoria,
    presentacion: datos.presentacion ?? null,
    unidad_base: datos.unidad ?? 'Unidad',
    clase_riesgo: datos.clase_riesgo ?? null,
    marca: datos.marca ?? null,
    fabricante: datos.fabricante ?? null,
    condicion_conservacion: datos.conservacion ?? 'ambiente_menor_25',
    lote: datos.lote,
    fecha_fabricacion: datos.fabricacion ?? null,
    fecha_vencimiento: datos.vencimiento ?? null,
    registro_sanitario_id: datos.registro ? 1 : null,
    registro_sanitario_numero: datos.registro ?? null,
    registro_sanitario_estado: datos.registro
      ? (datos.estadoRegistro ?? 'vigente')
      : null,
    registro_sanitario_vence: datos.registro ? '2029-12-31' : null,
    cantidad_solicitada: datos.solicitada ?? null,
    cantidad_recibida: datos.recibida,
    cumple_administrativa: datos.cumpleAdmin ?? true,
    cumple_tecnica: datos.cumpleTecnica ?? true,
    almacen_destino: datos.almacen ?? '01',
    almacen_destino_nombre: datos.almacenNombre ?? 'Almacén general',
    observaciones: datos.observaciones ?? null,
  };
}

// Acta de recepcion con TODOS los casos que la etapa pide ver en una sola hoja: un faltante frente
// a la orden, una linea que no cumple la verificacion tecnica, las cuatro categorias y un producto
// refrigerado, que es el que saca las casillas de temperatura y hora en blanco.
export const ACTA_RECEPCION: RecepcionDetalle = {
  consecutivo: 'AR-2026-LV-000042',
  fecha_documento: '2026-11-18',
  fecha_registro: '2026-11-18T15:42:00-05:00',
  numero_factura: 'FV-88213',
  numero_remision: 'REM-4410',
  fecha_remision: '2026-11-17',
  orden_pedido_ref: 'OP-2026-000091',
  almacen_destino: '01',
  almacen_destino_nombre: 'Almacén general',
  estado: 'cerrada',
  no_conformidad: 'tecnica',
  total_solicitado: 620,
  total_recibido: 560,
  proveedor: PROVEEDOR,
  responsable_nombre: 'Laura Gómez',
  responsable_cargo: 'Auxiliar de almacén',
  firmantes: FIRMANTES,
  lineas: [
    lineaActa(1, {
      codigo: 'PR-000101',
      descripcion: 'Acetaminofén tableta 500 mg',
      categoria: 'medicamento',
      presentacion: 'Caja por 100 tabletas',
      fabricante: 'LABORATORIOS GENFAR S.A.',
      lote: 'L-2291',
      fabricacion: '2026-02-10',
      vencimiento: '2028-06-30',
      registro: 'INVIMA 2019M-0012345',
      solicitada: 200,
      recibida: 160,
    }),
    lineaActa(2, {
      codigo: 'PR-000102',
      descripcion: 'Jeringa desechable 5 mL con aguja 21G',
      categoria: 'dispositivo_medico',
      presentacion: 'Caja por 100 unidades',
      marca: 'NIPRO',
      fabricante: 'NIPRO MEDICAL CORPORATION',
      clase_riesgo: 'IIa',
      lote: 'JD-5541',
      fabricacion: '2026-05-02',
      vencimiento: '2031-05-01',
      registro: 'INVIMA 2021DM-0009876',
      solicitada: 200,
      recibida: 200,
    }),
    lineaActa(3, {
      codigo: 'PR-000103',
      descripcion: 'Gasa estéril 10 x 10 cm',
      categoria: 'insumo',
      presentacion: 'Paquete por 100',
      marca: 'TEXPRO',
      fabricante: 'TEXTILES PROFESIONALES LTDA.',
      lote: 'GS-7730',
      solicitada: 100,
      recibida: 100,
    }),
    lineaActa(4, {
      codigo: 'PR-000104',
      descripcion: 'Reactivo para hemograma automatizado, diluyente isotónico',
      categoria: 'reactivo_diagnostico',
      presentacion: 'Frasco por 20 L',
      marca: 'MINDRAY',
      fabricante: 'SHENZHEN MINDRAY BIO-MEDICAL ELECTRONICS',
      clase_riesgo: 'II',
      conservacion: 'refrigerado_2_8',
      lote: 'RX-3390',
      fabricacion: '2026-08-14',
      vencimiento: '2027-08-13',
      registro: 'INVIMA 2022RD-0004411',
      solicitada: 20,
      recibida: 20,
    }),
    lineaActa(5, {
      codigo: 'PR-000105',
      descripcion: 'Vacuna antitetánica suspensión inyectable',
      categoria: 'medicamento',
      presentacion: 'Vial unidosis',
      fabricante: 'INSTITUTO BIOLÓGICO NACIONAL',
      conservacion: 'refrigerado_2_8',
      lote: 'VT-1180',
      fabricacion: '2026-09-01',
      vencimiento: '2027-03-31',
      registro: 'INVIMA 2020M-0098765',
      solicitada: 50,
      recibida: 50,
    }),
    lineaActa(6, {
      codigo: 'PR-000106',
      descripcion: 'Plasma control de coagulación, congelado',
      categoria: 'reactivo_diagnostico',
      presentacion: 'Vial por 1 mL',
      marca: 'STAGO',
      fabricante: 'DIAGNOSTICA STAGO S.A.S.',
      clase_riesgo: 'III',
      conservacion: 'congelado',
      lote: 'PC-0071',
      vencimiento: '2027-01-31',
      registro: 'INVIMA 2023RD-0007722',
      solicitada: 10,
      recibida: 10,
    }),
    lineaActa(7, {
      codigo: 'PR-000107',
      descripcion: 'Tensiómetro digital de brazo',
      categoria: 'dispositivo_medico',
      presentacion: 'Unidad',
      marca: 'OMRON',
      fabricante: 'OMRON HEALTHCARE CO. LTD.',
      clase_riesgo: 'IIb',
      lote: 'TD-0012',
      vencimiento: '2032-12-31',
      registro: 'INVIMA 2021DM-0003311',
      estadoRegistro: 'vencido',
      solicitada: 40,
      recibida: 30,
      cumpleTecnica: false,
      almacen: '09',
      almacenNombre: 'Cuarentena',
      observaciones:
        'El empaque llegó con humedad visible y el registro sanitario que amparaba el lote está vencido.',
    }),
  ],
};

// Orden de pedido con cierre manual. LA JUSTIFICACION TRAE A PROPOSITO UNA CADENA LARGA SIN
// ESPACIOS, que es el asunto P20: sin la regla de corte del recuadro, esa cadena no tiene donde
// partir, desborda el recuadro y se imprime sobre el borde o se pierde en el margen.
export const ORDEN: OrdenDetalle = {
  consecutivo: 'OP-2026-000091',
  fecha_documento: '2026-10-16',
  fecha_entrega_esperada: '2026-10-30',
  estado_derivado: 'cerrada',
  cierre_manual: true,
  justificacion_cierre:
    'El proveedor informó desabastecimiento nacional del principio activo y la orden se cierra ' +
    'con saldo pendiente para emitir una nueva a otro proveedor aprobado. Soporte documental: ' +
    'OFICIO-2026-DIRECCIONADMINISTRATIVAYFINANCIERA-RADICADO-000000000012345678901234567890-SUMINISTROS-DESABASTECIMIENTO',
  total_solicitado: 500,
  total_pendiente: 140,
  proveedor: PROVEEDOR,
  responsable_nombre: 'Laura Gómez',
  cerrada_por_nombre: 'Natalia Suárez',
  lineas: [
    {
      numero_linea: 1,
      producto_codigo: 'PR-000101',
      descripcion: 'Acetaminofén tableta 500 mg',
      categoria: 'medicamento',
      presentacion: 'Caja por 100 tabletas',
      cantidad_solicitada: 200,
    },
    {
      numero_linea: 2,
      producto_codigo: 'PR-000103',
      descripcion: 'Gasa estéril 10 x 10 cm',
      categoria: 'insumo',
      presentacion: 'Paquete por 100',
      cantidad_solicitada: 100,
    },
    {
      numero_linea: 3,
      producto_codigo: 'PR-000102',
      descripcion: 'Jeringa desechable 5 mL con aguja 21G',
      categoria: 'dispositivo_medico',
      presentacion: null,
      cantidad_solicitada: 200,
    },
  ],
};

function lineaEntrega(numero: number, datos: DatosLineaEntrega): LineaActaEntrega {
  return {
    numero_linea: numero,
    producto_codigo: datos.codigo,
    descripcion: datos.descripcion,
    lote: datos.lote,
    fecha_vencimiento: datos.vencimiento ?? null,
    unidad_nombre: datos.unidad ?? 'Unidad',
    cantidad_solicitada: datos.solicitada,
    cantidad_entregada: datos.entregada,
    saldo_pendiente: datos.solicitada - datos.entregada,
    regla_aplicada: datos.regla ?? 'fefo',
  };
}

export const ENTREGA_COMPLETA: ActaEntregaDetalle = {
  consecutivo: 'AE-2026-LV-000118',
  fecha_documento: '2026-11-19',
  fecha_registro: '2026-11-19T09:15:00-05:00',
  almacen_origen: '01',
  almacen_nombre: 'Almacén general',
  area_nombre: 'Consulta externa',
  persona_solicita: 'Mónica Herrera',
  estado_solicitud: 'atendida',
  estado: 'cerrada',
  responsable_nombre: 'Laura Gómez',
  responsable_cargo: 'Auxiliar de almacén',
  lineas: [
    lineaEntrega(1, {
      codigo: 'PR-000101',
      descripcion: 'Acetaminofén tableta 500 mg',
      lote: 'L-2291',
      vencimiento: '2028-06-30',
      unidad: 'Tableta',
      solicitada: 60,
      entregada: 60,
    }),
    lineaEntrega(2, {
      codigo: 'PR-000103',
      descripcion: 'Gasa estéril 10 x 10 cm',
      lote: 'GS-7730',
      unidad: 'Paquete',
      solicitada: 10,
      entregada: 10,
    }),
  ],
};

export const ENTREGA_PARCIAL: ActaEntregaDetalle = {
  ...ENTREGA_COMPLETA,
  consecutivo: 'AE-2026-LV-000119',
  estado_solicitud: 'parcial',
  lineas: [
    lineaEntrega(1, {
      codigo: 'PR-000101',
      descripcion: 'Acetaminofén tableta 500 mg',
      lote: 'L-2291',
      vencimiento: '2028-06-30',
      unidad: 'Tableta',
      solicitada: 100,
      entregada: 60,
    }),
    lineaEntrega(2, {
      codigo: 'PR-000102',
      descripcion: 'Jeringa desechable 5 mL con aguja 21G',
      lote: 'JD-5541',
      vencimiento: '2031-05-01',
      unidad: 'Unidad',
      solicitada: 40,
      entregada: 25,
      regla: 'excepcion',
    }),
  ],
};

// Hoja de conteo con SESENTA LINEAS, para que ocupe mas de una pagina: es el documento que mas
// hojas ocupa y el unico cuya numeracion de pagina se puede quedar corta de verdad. Las categorias
// y las fechas se alternan a proposito, porque son los dos datos que la restriccion 7 de documentos
// impresos vio partirse a mitad de palabra.
const CATEGORIAS_CONTEO: Categoria[] = [
  'medicamento',
  'dispositivo_medico',
  'reactivo_diagnostico',
  'insumo',
];

export const TOMA: TomaListado = {
  id: 7,
  almacen_codigo: '01',
  almacen_nombre: 'Almacén general',
  almacen_tipo: 'general',
  nombre: 'Toma de inventario físico de noviembre',
  estado: 'en_conteo',
  fecha_inicio: '2026-11-20T08:00:00-05:00',
  fecha_cierre: null,
  responsable_id: 'usr-rt',
  responsable_nombre: 'Natalia Suárez',
  grabada_por: null,
  grabada_por_nombre: null,
  cancelada_en: null,
  cancelada_por: null,
  cancelada_por_nombre: null,
  motivo_cancelacion: null,
  marca_kardex: 41822,
  documento_consecutivo: null,
  lineas_total: 60,
  lineas_pendientes: 60,
  lineas_sin_diferencia: 0,
  lineas_faltante: 0,
  lineas_sobrante: 0,
  lineas_desactualizadas: 0,
  lineas_ajuste_distinto: 0,
  unidades_netas: 0,
  unidades_ajuste: 0,
};

export const LINEAS_CONTEO: LineaToma[] = Array.from(
  { length: 60 },
  (_, i): LineaToma => {
    const n = i + 1;
    // El indice esta acotado por el resto, de modo que la posicion existe siempre; la asercion
    // evita un ?? con una categoria por omision, que taparia un error de datos en lugar de verlo.
    const categoria = CATEGORIAS_CONTEO[i % CATEGORIAS_CONTEO.length] as Categoria;
    return {
      id: 1000 + n,
      toma_id: 7,
      almacen_codigo: '01',
      toma_estado: 'en_conteo',
      producto_codigo: 'PR-' + String(100 + n).padStart(6, '0'),
      producto_descripcion:
        categoria === 'medicamento'
          ? `Acetaminofén tableta 500 mg, presentación ${n}`
          : categoria === 'dispositivo_medico'
            ? `Jeringa desechable 5 mL con aguja 21G, referencia ${n}`
            : categoria === 'reactivo_diagnostico'
              ? `Reactivo para hemograma automatizado, diluyente ${n}`
              : `Gasa estéril 10 x 10 cm, calibre ${n}`,
      categoria,
      unidad_base: 'Unidad',
      lote: 'L-' + String(2000 + n),
      // El insumo no lleva vencimiento; el resto si, y en el formato de cuatro cifras de ano, que es
      // el que se partia en dos renglones.
      fecha_vencimiento: categoria === 'insumo' ? null : `2028-0${(n % 9) + 1}-28`,
      saldo_teorico: 100 + n,
      conteo_fisico: null,
      diferencia: null,
      ajuste_aplicado: null,
      contado_por: null,
      contado_por_nombre: null,
      contado_en: null,
      marca_kardex_linea: null,
      saldo_actual: 100 + n,
      diferencia_calculada: null,
      clasificacion: 'pendiente',
      ajuste_previsto: null,
      ajuste_difiere: false,
      desactualizada: false,
    };
  },
);

// una para que ninguna sea indistinguible de otra en el papel. No reemplaza al acta de siete lineas
// -que es el caso que el propietario revisa- sino que se agrega al banco junto a ella.
export const ACTA_RECEPCION_LARGA: RecepcionDetalle = {
  ...ACTA_RECEPCION,
  consecutivo: 'AR-2026-LV-000043',
  lineas: Array.from({ length: 21 }, (_, i) => {
    const base = ACTA_RECEPCION.lineas[
      i % ACTA_RECEPCION.lineas.length
    ] as LineaRecepcionDetalle;
    return {
      ...base,
      numero_linea: i + 1,
      lote: `${base.lote}-${String(i + 1).padStart(2, '0')}`,
    };
  }),
};

// Una orden de pedido de muchas lineas, por la misma razon que el acta larga: la orden del banco
// cabe en una hoja y con ella no se puede comprobar ni que la fila de encabezados se repita en la
// hoja siguiente ni que el total de unidades se imprima UNA sola vez y no al pie de cada hoja, que
// es lo que haria un tfoot sin la declaracion table-row-group. 2026-11-21, Paso 16.
export const ORDEN_LARGA: OrdenDetalle = {
  ...ORDEN,
  consecutivo: 'OP-2026-000092',
  lineas: Array.from({ length: 40 }, (_, i) => {
    const base = ORDEN.lineas[i % ORDEN.lineas.length] as LineaOrdenDetalle;
    return { ...base, numero_linea: i + 1 };
  }),
};

// Las variantes. Cada una dice de que documento es, con que datos y en que hoja se dibuja.
