import type { ButtonHTMLAttributes, ReactNode } from 'react';

// Boton de accion. Envuelve las clases .btn de aplicacion.css (calcadas de la maqueta) para que
// toda la aplicacion use el mismo control y no se repita la combinacion de clases en cada
// pantalla. La variante decide el peso visual; el tamano, la altura. El contenido del boton es
// un verbo en infinitivo (CLAUDE.md, numeral 8): "Guardar", "Registrar recepcion", "Anular".
//
// No impone reglas de negocio: habilitar o deshabilitar es decision de la pantalla, y la
// barrera real de cualquier accion vive en la base (CLAUDE.md, numeral 4).

type Variante = 'principal' | 'secundaria' | 'oscura' | 'peligro';
type Tamano = 'normal' | 'pequeno';

const CLASE_VARIANTE: Record<Variante, string> = {
  principal: 'btn-pri',
  secundaria: 'btn-sec',
  oscura: 'btn-dark',
  peligro: 'btn-danger',
};

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: Variante;
  tamano?: Tamano;
  // Icono opcional a la izquierda del texto. Se dibuja con el color del texto del boton.
  icono?: ReactNode;
  children: ReactNode;
}

export default function Boton({
  variante = 'principal',
  tamano = 'normal',
  icono,
  children,
  className,
  type = 'button',
  ...resto
}: Props) {
  const clases = [
    'btn',
    CLASE_VARIANTE[variante],
    tamano === 'pequeno' ? 'btn-sm' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button type={type} className={clases} {...resto}>
      {icono}
      {children}
    </button>
  );
}
