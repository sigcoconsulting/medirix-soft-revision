import { useEffect, useRef, useState } from 'react';
import { useSesion } from '../../contexto/SesionContexto';
import { IconoAlmacen } from '../Iconos';

// Selector del almacen activo en la barra superior. Solo ofrece los almacenes que el
// usuario tiene asignados; no puede elegir uno ajeno, igual que la base no le mostraria sus
// movimientos. Si solo tiene uno, el control es una etiqueta fija sin menu.
export default function SelectorAlmacen() {
  const { almacenActivo, perfil, seleccionarAlmacen } = useSesion();
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);

  const almacenes = perfil?.almacenes ?? [];
  const unico = almacenes.length <= 1;

  useEffect(() => {
    if (!abierto) return;
    const alClic = (e: MouseEvent) => {
      if (contenedor.current && !contenedor.current.contains(e.target as Node)) {
        setAbierto(false);
      }
    };
    document.addEventListener('mousedown', alClic);
    return () => document.removeEventListener('mousedown', alClic);
  }, [abierto]);

  if (!almacenActivo) {
    return (
      <div className="chip-alm" aria-disabled="true">
        <IconoAlmacen />
        <span>Sin almacén asignado</span>
      </div>
    );
  }

  const etiqueta = `${almacenActivo.codigo} ${almacenActivo.nombre}`;

  if (unico) {
    return (
      <button type="button" className="chip-alm" disabled>
        <IconoAlmacen />
        <span>{etiqueta}</span>
      </button>
    );
  }

  return (
    <div className="selector-almacen" ref={contenedor}>
      <button
        type="button"
        className="chip-alm"
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={abierto}
      >
        <IconoAlmacen />
        <span>{etiqueta}</span>
      </button>
      {abierto && (
        <ul className="selector-almacen-menu" role="listbox">
          {almacenes.map((a) => (
            <li
              key={a.codigo}
              role="option"
              aria-selected={a.codigo === almacenActivo.codigo}
            >
              <button
                type="button"
                onClick={() => {
                  seleccionarAlmacen(a.codigo);
                  setAbierto(false);
                }}
              >
                {a.codigo} {a.nombre}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
