import { useLocation } from 'react-router-dom';
import { ubicarRuta } from '../dominio/navegacion';
import Pagina from '../componentes/estructura/Pagina';

// Pagina provisional para los modulos que aun no se construyen. El andamiaje de sesion,
// navegacion y seguridad ya funciona; cada modulo llega en su paso del plan (CLAUDE.md,
// numeral 6). El nombre y las migas de pan salen del modelo de navegacion, no se cablean.
export default function Marcador() {
  const { pathname } = useLocation();
  const ubicacion = ubicarRuta(pathname);
  const nombre = ubicacion?.etiqueta ?? 'Módulo';

  return (
    <Pagina
      titulo={nombre}
      descripcion="Este módulo se construye en un paso posterior del plan de trabajo."
    >
      <div className="placeholder">
        {nombre} estará disponible en una etapa siguiente. La navegación, la sesión y la
        seguridad ya están en funcionamiento.
      </div>
    </Pagina>
  );
}
