import type { ReactNode } from 'react';
import { IconoInfo, IconoSi, IconoNo, IconoBajas } from '../Iconos';

// Aviso en bloque: comunica al operario que ocurrio y, cuando corresponde, que hacer (CLAUDE.md,
// numeral 8). Cuatro niveles: informacion, exito, advertencia y error. Envuelve las clases
// .alert de aplicacion.css. El icono acompana al nivel y no se puede desalinear del color.

type Nivel = 'informacion' | 'exito' | 'advertencia' | 'error';

const CLASE_NIVEL: Record<Nivel, string> = {
  informacion: 'a-inf',
  exito: 'a-ok',
  advertencia: 'a-warn',
  error: 'a-err',
};

const ICONO_NIVEL: Record<Nivel, (p: { className?: string }) => JSX.Element> = {
  informacion: IconoInfo,
  exito: IconoSi,
  advertencia: IconoBajas,
  error: IconoNo,
};

interface Props {
  nivel?: Nivel;
  // Titulo breve del aviso. Opcional: un aviso puede ser una sola linea sin titulo.
  titulo?: string;
  // El cuerpo del aviso lleva contenido de BLOQUE -una lista, por ejemplo- en lugar de solo texto.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10). El cuerpo se envolvia siempre en un <p>, y un
  // <ul> dentro de un <p> es marcado invalido: el navegador CIERRA el parrafo antes de la lista y la
  // deja fuera, de modo que hereda otros estilos y el aviso se parte en dos cajas. Lo delato React
  // con validateDOMNesting al montar la pantalla de la toma, que lista los documentos entrados
  // durante el conteo y los motivos que impiden grabar. Se agrega la opcion en lugar de cambiar el
  // <p> por un <div> para todos los avisos: las dieciseis pantallas que ya lo usan con texto plano
  // conservan exactamente el marcado que tienen hoy, y el cambio no puede moverles nada.
  comoBloque?: boolean;
  children: ReactNode;
}

export default function Aviso({
  nivel = 'informacion',
  titulo,
  comoBloque,
  children,
}: Props) {
  const Icono = ICONO_NIVEL[nivel];
  return (
    <div
      className={`alert ${CLASE_NIVEL[nivel]}`}
      role={nivel === 'error' ? 'alert' : 'status'}
    >
      <Icono />
      <div>
        {titulo ? <b>{titulo}</b> : null}
        {comoBloque ? <div className="alert-cuerpo">{children}</div> : <p>{children}</p>}
      </div>
    </div>
  );
}
