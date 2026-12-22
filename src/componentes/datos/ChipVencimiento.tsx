import Chip from '../comunicacion/Chip';
import {
  calcularSemaforo,
  diasHastaVencimiento,
  textoDiasVencimiento,
  META_SEMAFORO,
} from '../../dominio/semaforo';
import type { DiaIso } from '../../dominio/hoyInstitucional';

// Chip de semaforizacion de un lote. No decide colores ni etiquetas por su cuenta: consulta la
// fuente unica de la escala (src/dominio/semaforo.ts) a partir de la fecha de vencimiento del
// lote, la fecha del servidor y los umbrales de configuracion. De ese modo los chips, los
// indicadores y cualquier otro elemento muestran siempre la misma escala (docs/03, R17).
//
// Donde el espacio lo permite, acompana la etiqueta con los dias restantes (numeral 21). El
// producto sin fecha de vencimiento no muestra dias, porque no participa de la escala.

interface Props {
  // Fecha de vencimiento del lote (ISO) o nula para el producto sin vencimiento.
  fechaVencimiento: string | null;
  // DIA DE CALENDARIO EN LA INSTITUCION (AAAA-MM-DD), resuelto por useHoyInstitucional a partir del
  // reloj de la base y de la zona horaria declarada. Nunca la fecha del equipo cliente (R4) ni una
  // marca de tiempo sin resolver, que es lo que este componente recibia antes y lo que convertia a
  // la escala en un segundo lugar donde se decidia que dia es hoy (asunto P42, Paso 15). Nulo
  // mientras no se sepa: en ese caso el chip no afirma ningun estado.
  hoy: DiaIso | null;
  umbralVerdeMeses: number;
  umbralAmarilloMeses: number;
  // Acompanar la etiqueta con los dias restantes. Activo por defecto.
  mostrarDias?: boolean;
}

export default function ChipVencimiento({
  fechaVencimiento,
  hoy,
  umbralVerdeMeses,
  umbralAmarilloMeses,
  mostrarDias = true,
}: Props) {
  const estado = calcularSemaforo(
    fechaVencimiento,
    hoy,
    umbralVerdeMeses,
    umbralAmarilloMeses,
  );
  const meta = META_SEMAFORO[estado];
  const dias = mostrarDias
    ? textoDiasVencimiento(diasHastaVencimiento(fechaVencimiento, hoy))
    : null;

  return (
    <span className="venc">
      <Chip color={meta.color}>{meta.etiqueta}</Chip>
      {dias ? <span className="venc-dias">{dias}</span> : null}
    </span>
  );
}
