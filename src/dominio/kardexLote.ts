import type { MovimientoKardex } from '../api/kardex';

// Que amparaba un lote cuando entro al inventario: su registro sanitario y su fecha de vencimiento.
//
// Vive en el dominio, y no en la capa de datos ni en la pantalla, porque lo usan las dos: la capa de
// datos para armar la cabecera del kardex y cualquier pantalla que necesite la misma respuesta. De
// la capa de datos importa UNICAMENTE el tipo de la fila, que se borra al compilar, de modo que este
// modulo no arrastra el cliente de la base y una prueba puede ejercitarlo con filas escritas a mano.
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 14 (M09). Defecto que el propietario encontro en el
// recorrido manual del cierre, y que es anterior a ese paso.
//
// QUE SE VEIA. La tarjeta "Registro sanitario" de la cabecera del kardex decia "Sin registro
// sanitario" para un MEDICAMENTO cuya recepcion exige registro sanitario con MDR01, porque leia el
// ULTIMO movimiento del lote. Diagnostico comprobado funcion por funcion: la unica funcion de
// NEGOCIO que graba registro_sanitario_id en movimiento_kardex es registrar_recepcion;
// anular_documento tambien lo escribe, pero COPIADO del movimiento que revierte, de modo que no
// aporta un dato propio. registrar_salida, registrar_traslado, registrar_devolucion_proveedor,
// grabar_toma_inventario y decidir_solicitud escriben sus movimientos SIN ese dato, y con razon: el
// registro sanitario ampara una ENTRADA de mercancia, no una salida ni una correccion. De modo que
// la tarjeta quedaba en blanco en cuanto el ultimo movimiento del lote no era su recepcion, que es
// el caso de casi cualquier lote en uso; la baja aprobada del recorrido solo lo hizo visible. Los
// datos de demostracion SI entraron con su registro.
//
// Estas dos funciones viven aqui, y no dentro de la capa de datos, para poderlas probar: reciben
// movimientos escritos a mano y no tocan la base.
export type DatosEntradaDelLote = Pick<
  MovimientoKardex,
  'signo' | 'clase' | 'documento_estado' | 'registro_sanitario_id' | 'fecha_vencimiento'
>;

// Entradas del lote que siguen contando: las de signo entrada, que no sean reversiones y cuyo
// documento no este anulado.
//
// LOS TRES FILTROS SON LOS MISMOS QUE APLICA LA BASE en vencimiento_de_lote
// (supabase/funciones/0001), y eso es lo que importa: si esta pantalla usara un criterio distinto,
// podria mostrar una fecha de vencimiento que el bloqueo de la regla innegociable 3 no reconoce, que
// es la peor clase de discrepancia posible. El filtro de REVERSION no es teorico y lo senalo la
// auditoria de este paso: anular una SALIDA produce un movimiento de signo entrada, de clase
// reversion, dentro de un documento de anulacion que NO queda en estado anulada, y ese movimiento
// copia la fecha y el registro del original. Sin excluir la clase, esa reversion contaria como una
// entrada del lote. Hoy copia los datos del mismo lote y seria inocuo, pero el criterio tiene que
// ser el de la base y no uno que se le parezca.
function entradasVivas<T extends DatosEntradaDelLote>(movimientos: T[]): T[] {
  return movimientos.filter(
    (m) =>
      m.signo === 'entrada' &&
      m.clase !== 'reversion' &&
      m.documento_estado !== 'anulada',
  );
}

// Registro sanitario que amparo el lote al ingresar: el de la ULTIMA entrada viva que lo traiga. Si
// el registro se renovo entre dos entradas vale el mas reciente, que era la intencion original de la
// tarjeta. Devuelve nulo cuando ninguna entrada viva lo trae, y entonces la tarjeta lo dice.
export function registroSanitarioDeLaEntrada(
  movimientos: DatosEntradaDelLote[],
): number | null {
  const conRegistro = entradasVivas(movimientos)
    .reverse()
    .find((m) => m.registro_sanitario_id != null);
  return conRegistro?.registro_sanitario_id ?? null;
}

// Vencimiento del lote segun su entrada, resuelto igual y por la misma razon: un ajuste o una baja
// pueden quedar como ultimo movimiento, y aunque hoy copien la fecha, la cabecera no debe depender
// de que la copien.
export function vencimientoDeLaEntrada(
  movimientos: DatosEntradaDelLote[],
): string | null {
  const conVencimiento = entradasVivas(movimientos)
    .reverse()
    .find((m) => m.fecha_vencimiento != null);
  return conVencimiento?.fecha_vencimiento ?? null;
}
