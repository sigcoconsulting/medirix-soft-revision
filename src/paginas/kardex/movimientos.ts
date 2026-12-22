import type { MovimientoKardex } from '../../api/kardex';
import { etiquetaClaseMovimiento } from '../../dominio/etiquetas';

// Presentacion de una fila del kardex (Paso 11, M06). Vive aparte de la pantalla por la misma razon
// que la aritmetica de los indicadores de recepcion: para poderla probar. De la capa de datos importa
// UNICAMENTE el tipo de la fila, que se borra al compilar, de modo que este modulo no arrastra el
// cliente de la base ni ningun componente y una prueba puede ejercitarlo con filas escritas a mano.
//
// AQUI NO SE CALCULA NINGUNA CANTIDAD. Este modulo compone texto: el rotulo de la columna "Tipo de
// movimiento" y el texto de la columna "Detalle". Las cifras -entrada, salida y saldo acumulado-
// llegan calculadas por vw_kardex y se muestran tal como vienen (regla innegociable 7).
//
// EL DATO QUE DECIDE EL ROTULO ES LA CLASE DEL MOVIMIENTO, NO EL TIPO DEL DOCUMENTO, y en esa
// distincion esta el requisito del propietario. Una carga de inventario inicial y una compra real a
// un proveedor nacen las dos de registrar_recepcion y las dos quedan en un documento de tipo
// 'recepcion'; lo unico que las separa es la clase que la funcion graba en el movimiento ('apertura'
// contra 'recepcion', ver supabase/funciones/0006_registrar_recepcion.sql). Si esta columna leyera el
// tipo del documento, las dos se verian como "Acta de recepcion" y cualquier medicion de consumo o de
// compra quedaria falseada. Lo mismo ocurre con la anulacion: su movimiento es de clase 'reversion' y
// no una operacion propia de almacen, de modo que debe leerse como lo que es -el deshacer de otro
// documento- y no contarse como un movimiento mas.

// Fila minima que basta para rotular el tipo de movimiento. Se declara como un recorte del tipo de la
// capa de datos para que no puedan separarse: si alli cambia el nombre o el tipo de una de estas
// columnas, esto deja de compilar.
export type DatosTipoMovimiento = Pick<
  MovimientoKardex,
  'clase' | 'signo' | 'documento_tipo'
>;

// Fila minima que basta para armar el detalle.
export type DatosDetalleMovimiento = Pick<
  MovimientoKardex,
  | 'clase'
  | 'signo'
  | 'documento_tipo'
  | 'proveedor_razon_social'
  | 'numero_factura'
  | 'area_nombre'
  | 'almacen_origen'
  | 'almacen_origen_nombre'
  | 'almacen_destino'
  | 'almacen_destino_nombre'
  | 'justificacion'
  | 'anula_consecutivo'
>;

// ===================================================================================
// Tipo de movimiento
// ===================================================================================
// Rotulo de la columna "Tipo de movimiento". Dice la clase y, cuando hace falta, el sentido: un
// traslado genera dos movimientos de la misma cantidad -una salida del almacen de origen y una
// entrada en el de destino- y sin el sentido las dos filas se leerian igual.
//
// El ajuste nacido de una toma de inventario fisico se rotula aparte porque no es un ajuste cualquiera
// sino la correccion de una diferencia de conteo, que es el motivo que un auditor pregunta primero. El
// sentido no se agrega en ese caso: las columnas de entrada y salida ya lo dicen, y el rotulo de la
// maqueta aprobada es el mismo para sobrante y para faltante.
export function tipoDeMovimiento(m: DatosTipoMovimiento): string {
  switch (m.clase) {
    case 'recepcion':
      return 'Entrada por recepción';
    case 'apertura':
      // Inventario inicial, no una compra. Ver la nota del encabezado.
      return 'Entrada por inventario inicial';
    case 'salida_consumo':
      return 'Salida a consumo';
    case 'traslado':
      return m.signo === 'salida' ? 'Traslado de salida' : 'Traslado de entrada';
    case 'ajuste':
      return m.documento_tipo === 'toma_inventario'
        ? 'Ajuste por toma de inventario'
        : m.signo === 'entrada'
          ? 'Ajuste de entrada'
          : 'Ajuste de salida';
    case 'baja':
      return 'Baja de inventario';
    case 'devolucion':
      return m.signo === 'entrada' ? 'Devolución recibida' : 'Devolución entregada';
    case 'reversion':
      // Deshacer de otro documento, no una operacion de almacen. Ver la nota del encabezado.
      return 'Reversión por anulación';
    default:
      // Una clase que el enum de la base agregue despues y esta pantalla no conozca todavia. Se
      // humaniza con el mapa de etiquetas en lugar de dejar la celda en blanco.
      return etiquetaClaseMovimiento(m.clase);
  }
}

// ===================================================================================
// Detalle
// ===================================================================================
// Texto de la columna "Detalle": el dato que explica el movimiento sin abrir el documento. Cambia con
// la clase porque lo que explica una entrada es el proveedor, lo que explica una salida es el area que
// la pidio, y lo que explica un traslado es el otro extremo.
//
// Devuelve cadena vacia cuando no hay nada que decir, y la pantalla pinta un guion. No se inventa
// texto de relleno: un detalle vacio puede significar tambien que la RLS de documento le oculta la
// cabecera a quien consulta -vw_kardex cruza por LEFT JOIN, ver la migracion 0028- y poner ahi una
// frase afirmativa seria afirmar lo que no se sabe.
export function detalleDelMovimiento(m: DatosDetalleMovimiento): string {
  switch (m.clase) {
    case 'recepcion':
      if (m.proveedor_razon_social) {
        return `Proveedor: ${m.proveedor_razon_social}`;
      }
      // Toda recepcion exige factura (regla innegociable 2), de modo que si el proveedor no se puede
      // leer la factura sigue identificando la compra.
      return m.numero_factura ? `Factura: ${m.numero_factura}` : '';
    case 'apertura':
      return 'Inventario inicial del sistema, no corresponde a una compra';
    case 'salida_consumo':
      return m.area_nombre ? `Área solicitante: ${m.area_nombre}` : '';
    case 'traslado':
      return m.signo === 'salida'
        ? textoExtremo('Destino', m.almacen_destino, m.almacen_destino_nombre)
        : textoExtremo('Origen', m.almacen_origen, m.almacen_origen_nombre);
    case 'ajuste':
    case 'baja':
      // La justificacion es obligatoria en los dos casos: en el ajuste de toma la escribe
      // grabar_toma_inventario con el consecutivo de la toma, y en la baja o el ajuste aprobados es
      // el motivo que el solicitante escribio y el aprobador acepto.
      return m.justificacion ?? '';
    case 'reversion':
      // NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (M09). Cierra el asunto P28. Antes, la
      // referencia al documento anulado venia DENTRO de la justificacion, como prefijo de texto
      // ("Anula el documento X. "), de modo que este detalle la mostraba por casualidad: la
      // informacion estaba, pero no era un dato y un cambio de redaccion la habria perdido en
      // silencio. Ahora el vinculo es la columna anula_consecutivo (migracion 0037) y la
      // justificacion es solo lo que escribio la persona, de modo que el detalle se COMPONE con las
      // dos piezas y la pantalla puede ademas ofrecer el salto al documento original.
      //
      // Las anulaciones grabadas antes de la migracion 0037 conservan su prefijo en el texto, porque
      // un registro grabado no se reescribe (regla innegociable 5); se leeran con la referencia
      // repetida, una vez en el rotulo y otra dentro del texto, y eso es preferible a alterar el
      // historico.
      return textoReversion(m.anula_consecutivo, m.justificacion);
    default:
      return m.justificacion ?? '';
  }
}

// Detalle de un movimiento de reversion: que documento se deshizo y con que justificacion. Las dos
// piezas son opcionales por separado -el consecutivo puede faltar en una anulacion anterior a la
// migracion 0037 que la bitacora no alcanzara a reparar, y la justificacion puede llegar nula si la
// RLS de documento oculta la cabecera-, de modo que la funcion arma la frase con lo que tenga y no
// afirma nada que no sepa.
function textoReversion(
  anulaConsecutivo: string | null,
  justificacion: string | null,
): string {
  const partes: string[] = [];
  if (anulaConsecutivo) {
    partes.push(`Anula el documento ${anulaConsecutivo}`);
  }
  if (justificacion) {
    partes.push(justificacion);
  }
  if (partes.length === 0) {
    return 'Reversión del documento anulado';
  }
  return partes.join('. ');
}

// Nombra el otro extremo de un traslado. Prefiere el nombre del almacen y cae al codigo cuando la RLS
// de la tabla almacen no deja leerlo, de modo que el operario vea al menos cual es.
function textoExtremo(
  rotulo: string,
  codigo: string | null,
  nombre: string | null,
): string {
  if (nombre && codigo) {
    return `${rotulo}: ${codigo} ${nombre}`;
  }
  if (codigo) {
    return `${rotulo}: ${codigo}`;
  }
  return '';
}

// ===================================================================================
// Documento de origen
// ===================================================================================
// Rotulo del documento que origino el movimiento, para el pie de la celda del consecutivo. Dice de que
// clase de documento se trata, que es lo que permite distinguir de un vistazo un acta de recepcion de
// un acta de entrega cuando el consecutivo no lo delata. Un documento anulado se anuncia como tal: sus
// movimientos siguen en el kardex -ningun registro grabado se borra, regla innegociable 5- y leerlos
// sin esa advertencia haria contar dos veces el mismo hecho.
export function documentoDeOrigen(
  m: Pick<MovimientoKardex, 'documento_tipo' | 'documento_estado'>,
): string {
  const partes: string[] = [];
  if (m.documento_tipo) {
    partes.push(ETIQUETA_DOCUMENTO_CORTA[m.documento_tipo] ?? m.documento_tipo);
  }
  if (m.documento_estado === 'anulada') {
    partes.push('anulado');
  }
  return partes.join(' · ');
}

// Nombre corto del tipo de documento, para una celda angosta. El nombre largo y canonico vive en
// src/dominio/etiquetas.ts y lo usan las pantallas que tienen espacio; aqui se abrevia para que no
// desplace al consecutivo, que es el dato que el operario busca.
const ETIQUETA_DOCUMENTO_CORTA: Record<string, string> = {
  recepcion: 'Acta de recepción',
  orden_pedido: 'Orden de pedido',
  acta_entrega: 'Acta de entrega',
  traslado: 'Traslado',
  ajuste: 'Ajuste',
  baja: 'Baja',
  toma_inventario: 'Toma física',
  anulacion: 'Anulación',
};
