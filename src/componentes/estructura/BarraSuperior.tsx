import { useLocation } from 'react-router-dom';
import { useSesion } from '../../contexto/SesionContexto';
import { ubicarRuta } from '../../dominio/navegacion';
import { etiquetaRol } from '../../dominio/roles';
import { IconoSalir } from '../Iconos';
import RelojServidor from './RelojServidor';
import SelectorAlmacen from './SelectorAlmacen';

// Iniciales del usuario para el avatar, a partir de su nombre completo.
function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/);
  const primera = partes[0]?.[0] ?? '';
  const segunda = partes.length > 1 ? (partes[partes.length - 1]?.[0] ?? '') : '';
  return (primera + segunda).toUpperCase() || '?';
}

// Barra superior: migas de pan a la izquierda; a la derecha el selector de almacen, el
// reloj del servidor, el usuario y la salida de sesion.
export default function BarraSuperior() {
  const { perfil, salir } = useSesion();
  const ubicacion = useLocation();
  const migas = ubicarRuta(ubicacion.pathname);

  return (
    <header className="topbar">
      <div className="crumb">
        {migas ? (
          <>
            {migas.grupo} / <b>{migas.etiqueta}</b>
          </>
        ) : (
          <b>MEDIRIX Soft</b>
        )}
      </div>

      <div className="tb-right">
        <SelectorAlmacen />
        <RelojServidor />
        {perfil && (
          <>
            <div className="avatar">{iniciales(perfil.nombre_completo)}</div>
            <div className="user-mini">
              <b>{perfil.nombre_completo}</b>
              <span>{etiquetaRol(perfil.rol)}</span>
            </div>
            <button
              type="button"
              className="btn-salir"
              onClick={() => void salir()}
              title="Cerrar sesión"
              aria-label="Cerrar sesión"
            >
              <IconoSalir />
            </button>
          </>
        )}
      </div>
    </header>
  );
}
