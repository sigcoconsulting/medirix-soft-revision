import type { ReactNode } from 'react';

// Encabezado de pagina: el titulo (h1), una descripcion tenue opcional y los controles de accion
// alineados a la derecha (por ejemplo "Exportar" o "Agregar"). Envuelve el patron .page-head /
// .page-act de aplicacion.css. El cuerpo de la pantalla va como children, debajo del encabezado.
// No incluye la barra lateral ni la superior: esas las aporta el armazon Aplicacion; esta pieza
// solo ordena la cabecera de cada pantalla de contenido de forma uniforme.

interface Props {
  titulo: string;
  // Descripcion tenue bajo el titulo.
  descripcion?: ReactNode;
  // Controles a la derecha del encabezado.
  acciones?: ReactNode;
  children: ReactNode;
}

export default function Pagina({ titulo, descripcion, acciones, children }: Props) {
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{titulo}</h1>
          {descripcion ? <p>{descripcion}</p> : null}
        </div>
        {acciones ? <div className="page-act">{acciones}</div> : null}
      </div>
      {children}
    </>
  );
}
