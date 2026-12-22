import { calcularSemaforo } from '../../dominio/semaforo';
import type { DiaIso } from '../../dominio/hoyInstitucional';
import type { TipoAlmacen } from '../../api/maestros';

// Validacion de cada linea del traslado, para la columna "Validacion" de la maqueta
// (diseno/maqueta/11_traslados.html). Vive aparte de la pantalla por una sola razon: para poderla
// probar. No importa el cliente de la base ni ningun componente, de modo que una prueba puede
// ejercitarla con datos escritos a mano.
//
// ESTO NO ES UNA BARRERA Y NO DEBE LEERSE COMO TAL. Cada una de estas comprobaciones la vuelve a
// hacer la funcion registrar_traslado dentro de la base, y es ALLA donde se impone: el navegador
// habla directamente con la base con una clave publica que cualquiera puede leer, de modo que una
// regla escrita aqui es una sugerencia eludible (CLAUDE.md, numeral critico 4). Lo que este modulo
// aporta es retroalimentacion inmediata al operario y el codigo de error que la base devolveria,
// para que el mensaje de la pantalla y el de la base digan lo mismo.
//
// EL ESTADO NUNCA SE COMUNICA SOLO CON COLOR (regla R17): cada estado trae su etiqueta de texto y la
// pantalla le agrega su icono. El color es refuerzo, no informacion.

export type CodigoEstadoLinea =
  // La linea esta incompleta: falta producto, lote o cantidad. No es un error, es un formulario a
  // medio llenar, y por eso no se marca en rojo.
  | 'incompleta'
  // El traslado procede.
  | 'permitido'
  // El traslado procede y, ademas, es la via correcta para retirar del inventario disponible un
  // lote ya vencido: hacia cuarentena si se admite (decision D6).
  | 'permitido_retiro_vencido'
  // El origen es un almacen de cuarentena: de alli no se sale con un traslado ordinario.
  | 'origen_cuarentena'
  // El lote esta vencido y el destino lo dejaria disponible. Es distribucion y la prohibe R3.
  | 'vencido_a_disponible'
  // El lote tiene una solicitud de aprobacion pendiente de decision.
  | 'bloqueado_por_solicitud'
  // La cantidad supera el saldo del balde en el almacen de origen.
  | 'excede_saldo'
  // La cantidad no es un numero positivo.
  | 'cantidad_invalida'
  // Origen y destino son el mismo almacen.
  | 'mismo_almacen';

export interface EstadoLinea {
  codigo: CodigoEstadoLinea;
  // Texto que ve el operario. Breve y accionable: dice que ocurre y, cuando hay algo que hacer,
  // que hacer (CLAUDE.md, numeral 8).
  etiqueta: string;
  // Color del chip. Refuerzo visual de la etiqueta, nunca su sustituto.
  color: 'verde' | 'amarillo' | 'rojo' | 'gris' | 'negro';
  // Si la linea puede enviarse a la base. Una linea no permitida se retira antes de confirmar.
  permitido: boolean;
  // Codigo de error con el que la base rechazaria esta linea, cuando corresponde. Sirve para que la
  // pantalla y la base no puedan contradecirse sin que se note.
  codigoBase: string | null;
}

export interface EntradaValidacionLinea {
  productoCodigo: string;
  lote: string | null;
  // Cantidad tal como la escribio el operario, todavia como texto del campo.
  cantidad: string;
  // Saldo del balde en el almacen de origen, tomado de vw_saldo.
  saldoDisponible: number;
  // Vencimiento congelado del lote, o nulo para el producto sin vencimiento.
  fechaVencimiento: string | null;
  tipoOrigen: TipoAlmacen | null;
  tipoDestino: TipoAlmacen | null;
  mismoAlmacen: boolean;
  // Verdadero si el balde tiene una solicitud de aprobacion pendiente.
  bloqueadoPorSolicitud: boolean;
  // DIA DE CALENDARIO EN LA INSTITUCION (AAAA-MM-DD), resuelto por diaInstitucional a partir del
  // reloj de la base y de la zona horaria declarada. Nunca la fecha del equipo del operario (regla
  // innegociable 4) ni una marca de tiempo sin resolver (asunto P42). Nulo mientras no se sepa.
  hoy: DiaIso | null;
  umbralVerdeMeses: number;
  umbralAmarilloMeses: number;
}

// Orden de evaluacion: primero lo que invalida el documento completo (mismo almacen, origen en
// cuarentena), despues lo que invalida la linea (bloqueo, vencimiento, cantidad) y al final el caso
// que procede. El orden importa porque un operario que ve varios motivos a la vez necesita saber
// cual resolver primero, y el primero es siempre el que no depende de la linea.
export function validarLinea(e: EntradaValidacionLinea): EstadoLinea {
  if (e.mismoAlmacen) {
    return {
      codigo: 'mismo_almacen',
      etiqueta: 'Origen y destino iguales, elegir otro destino',
      color: 'rojo',
      permitido: false,
      codigoBase: 'MDVAL',
    };
  }

  // El origen en cuarentena invalida la linea antes de mirar cualquier otra cosa: no hay cantidad
  // ni lote que lo arregle. Es el caso que la maqueta dibuja en la linea 3.
  if (e.tipoOrigen === 'cuarentena') {
    return {
      codigo: 'origen_cuarentena',
      etiqueta: 'Origen en cuarentena, no permitido',
      color: 'rojo',
      permitido: false,
      codigoBase: 'MDCUA',
    };
  }

  if (!e.productoCodigo || !e.cantidad) {
    return {
      codigo: 'incompleta',
      etiqueta: 'Completar producto, lote y cantidad',
      color: 'gris',
      permitido: false,
      codigoBase: null,
    };
  }

  const cantidad = Number(e.cantidad);
  if (!Number.isFinite(cantidad) || cantidad <= 0) {
    return {
      codigo: 'cantidad_invalida',
      etiqueta: 'Cantidad debe ser mayor que cero',
      color: 'rojo',
      permitido: false,
      codigoBase: 'MDVAL',
    };
  }

  if (e.bloqueadoPorSolicitud) {
    return {
      codigo: 'bloqueado_por_solicitud',
      etiqueta: 'Lote con solicitud pendiente, esperar la decisión',
      color: 'rojo',
      permitido: false,
      codigoBase: 'MDBLQ',
    };
  }

  // R3. El lote vencido solo se puede mover hacia un almacen de cuarentena, que es retirarlo del
  // inventario disponible. Hacia cualquier otro destino es distribucion y se rechaza.
  const estadoVenc = e.hoy
    ? calcularSemaforo(
        e.fechaVencimiento,
        e.hoy,
        e.umbralVerdeMeses,
        e.umbralAmarilloMeses,
      )
    : 'sin-vencimiento';
  if (estadoVenc === 'vencido') {
    if (e.tipoDestino === 'cuarentena') {
      return {
        codigo: 'permitido_retiro_vencido',
        etiqueta: 'Lote vencido, retiro a cuarentena permitido',
        color: 'amarillo',
        permitido: true,
        codigoBase: null,
      };
    }
    return {
      codigo: 'vencido_a_disponible',
      etiqueta: 'Lote vencido, solo se traslada a cuarentena',
      color: 'negro',
      permitido: false,
      codigoBase: 'MDR03',
    };
  }

  if (cantidad > e.saldoDisponible) {
    return {
      codigo: 'excede_saldo',
      etiqueta: `Excede el saldo disponible (${e.saldoDisponible})`,
      color: 'rojo',
      permitido: false,
      codigoBase: 'MDR08',
    };
  }

  return {
    codigo: 'permitido',
    etiqueta: 'Traslado permitido',
    color: 'verde',
    permitido: true,
    codigoBase: null,
  };
}

// Verdadero si el destino elegido exige declarar el motivo acotado de la retencion. Es la misma
// condicion que impone la base en registrar_traslado y en el disparador
// trg_validar_motivo_retencion_linea: el destino es un almacen de tipo cuarentena.
export function exigeMotivoRetencion(tipoDestino: TipoAlmacen | null): boolean {
  return tipoDestino === 'cuarentena';
}
