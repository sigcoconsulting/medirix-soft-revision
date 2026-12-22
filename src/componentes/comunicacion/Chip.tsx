import type { ReactNode } from 'react';

// Chip de estado: una etiqueta compacta de color que marca el estado de una fila o de un
// registro. Para vencimientos usa las palabras de la escala de cinco estados (Vigente, Alerta,
// Critico, Vencido, Sin vencimiento; docs/03, R17), y para otros estados sus propios terminos
// (en cuarentena, inactivo, anulado...). Envuelve las clases
// .chip de aplicacion.css. El color no codifica por si solo la informacion: siempre lleva texto,
// de modo que no dependa de la percepcion del color.

type Color = 'verde' | 'amarillo' | 'rojo' | 'negro' | 'info' | 'gris';

const CLASE_COLOR: Record<Color, string> = {
  verde: 'c-verde',
  amarillo: 'c-amar',
  rojo: 'c-rojo',
  negro: 'c-negro',
  info: 'c-info',
  gris: 'c-gris',
};

interface Props {
  color?: Color;
  // Icono opcional a la izquierda del texto.
  icono?: ReactNode;
  children: ReactNode;
}

export default function Chip({ color = 'gris', icono, children }: Props) {
  return (
    <span className={`chip ${CLASE_COLOR[color]}`}>
      {icono}
      {children}
    </span>
  );
}
