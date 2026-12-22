import type { ReactNode } from 'react';

// Barra de proporcion: muestra que fraccion de un total esta ocupada (por ejemplo cumplimiento
// de un pedido, avance de una toma de inventario). El estado -ok, alerta, critico- tine el
// relleno; comunica si la proporcion es sana o preocupante, no es decorativo. Envuelve las clases
// .proporcion de aplicacion.css. El texto a los lados de la barra es opcional.
//
// El relleno se calcula como valor/total acotado entre cero y cien por ciento, de modo que un
// valor mayor que el total no desborda la barra.

export type EstadoProporcion = 'ok' | 'alerta' | 'critico';

interface Props {
  valor: number;
  total: number;
  // Color del relleno segun su significado. Si se omite, el relleno va en azul institucional.
  estado?: EstadoProporcion;
  // Texto a la izquierda bajo la barra (por ejemplo "Recibido").
  izquierda?: ReactNode;
  // Texto a la derecha bajo la barra (por ejemplo "80 de 100").
  derecha?: ReactNode;
}

export default function BarraProporcion({ valor, total, estado, izquierda, derecha }: Props) {
  const fraccion = total > 0 ? valor / total : 0;
  const porcentaje = Math.max(0, Math.min(1, fraccion)) * 100;
  return (
    <div className="proporcion">
      <div className="proporcion-pista">
        <div
          className={estado ? `proporcion-relleno ${estado}` : 'proporcion-relleno'}
          style={{ width: `${porcentaje}%` }}
        />
      </div>
      {izquierda || derecha ? (
        <div className="proporcion-texto">
          <span>{izquierda}</span>
          <span>{derecha}</span>
        </div>
      ) : null}
    </div>
  );
}
