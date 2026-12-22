import type { ReactNode } from 'react';

// Tarjeta: la superficie que agrupa un bloque de contenido con su encabezado. Envuelve las
// clases .card de aplicacion.css. El encabezado es opcional: una tarjeta puede ser solo un
// contenedor con borde. Las acciones van a la derecha del encabezado (por ejemplo un boton
// "Agregar"). "ajustada" quita el relleno del cuerpo, util cuando dentro va una tabla a sangre.

interface Props {
  titulo?: string;
  // Icono opcional a la izquierda del titulo.
  icono?: ReactNode;
  // Subtitulo tenue junto al titulo.
  subtitulo?: string;
  // Controles a la derecha del encabezado.
  acciones?: ReactNode;
  // Sin relleno en el cuerpo (para tablas que llegan al borde de la tarjeta).
  ajustada?: boolean;
  children: ReactNode;
}

export default function Tarjeta({
  titulo,
  icono,
  subtitulo,
  acciones,
  ajustada,
  children,
}: Props) {
  const tieneEncabezado = titulo || icono || acciones;
  return (
    <div className="card">
      {tieneEncabezado ? (
        <div className="card-h">
          {icono}
          {titulo ? <h2>{titulo}</h2> : null}
          {subtitulo ? <span className="sub">{subtitulo}</span> : null}
          {acciones ? <div className="r">{acciones}</div> : null}
        </div>
      ) : null}
      <div className={ajustada ? 'card-b tight' : 'card-b'}>{children}</div>
    </div>
  );
}
