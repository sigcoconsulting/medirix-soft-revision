import { Fragment } from 'react';
import { IconoSi } from '../Iconos';

// Indicador de pasos de un flujo con varias etapas (por ejemplo la recepcion: factura, lineas,
// confirmacion). Marca los pasos hechos, el actual y los pendientes. Es informativo, no
// interactivo: no navega por si mismo. Envuelve las clases .pasos de aplicacion.css. El indice
// actual (base cero) decide el estado de cada paso: anteriores hechos, el de la posicion actual
// marcado, posteriores pendientes.

interface Props {
  pasos: string[];
  actual: number;
}

export default function Pasos({ pasos, actual }: Props) {
  return (
    <div className="pasos">
      {pasos.map((etiqueta, i) => {
        const hecho = i < actual;
        const esActual = i === actual;
        const clase = hecho ? 'paso hecho' : esActual ? 'paso actual' : 'paso';
        return (
          <Fragment key={etiqueta}>
            {i > 0 ? (
              <span className={i <= actual ? 'paso-linea hecho' : 'paso-linea'} />
            ) : null}
            <span className={clase}>
              <span className="paso-num">{hecho ? <IconoSi /> : i + 1}</span>
              {etiqueta}
            </span>
          </Fragment>
        );
      })}
    </div>
  );
}
