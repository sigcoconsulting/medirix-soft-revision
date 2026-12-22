import type { ReactNode } from 'react';

// Indicador clave (KPI) del tablero: un rotulo en versalitas, un valor grande con numeros
// tabulares y un pie explicativo. El estado solo tine el color del valor; no es decorativo,
// comunica si la cifra esta dentro de lo esperado o exige atencion. Los estados ok, alerta y
// critico usan la paleta semantica; el estado vencido usa el negro de la escala de
// semaforizacion (docs/03, R17), de modo que una cifra de lotes vencidos no se confunda con la
// de lotes criticos, que van en rojo. Envuelve las clases .kpi de aplicacion.css. El icono es
// opcional y se dibuja a la izquierda del rotulo.

export type EstadoIndicador = 'ok' | 'alerta' | 'critico' | 'vencido';

interface Props {
  rotulo: string;
  valor: ReactNode;
  // Texto tenue bajo el valor (por ejemplo "12 referencias" o "frente al mes anterior").
  pie?: ReactNode;
  // Color del valor segun su significado. Si se omite, el valor va en el color de texto normal.
  estado?: EstadoIndicador;
  // Icono opcional junto al rotulo.
  icono?: ReactNode;
}

export default function IndicadorClave({ rotulo, valor, pie, estado, icono }: Props) {
  return (
    <div className="kpi">
      <div className="kpi-rotulo">
        {icono}
        {rotulo}
      </div>
      <div className={estado ? `kpi-valor ${estado}` : 'kpi-valor'}>{valor}</div>
      {pie ? <div className="kpi-pie">{pie}</div> : null}
    </div>
  );
}
