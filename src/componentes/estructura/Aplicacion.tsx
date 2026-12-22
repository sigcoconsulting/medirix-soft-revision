import { Outlet } from 'react-router-dom';
import { useSesion } from '../../contexto/SesionContexto';
import { useBloqueoInactividad } from '../../hooks/useBloqueoInactividad';
import BarraLateral from './BarraLateral';
import BarraSuperior from './BarraSuperior';

// Armazon de la aplicacion: menu lateral, barra superior y el contenido del modulo activo.
// Monta la vigilancia de inactividad con los minutos que vienen del parametro de la base;
// al cumplirse, bloquea la sesion. Solo se renderiza cuando la sesion esta activa.
export default function Aplicacion() {
  const { estado, minutosBloqueo, bloquear } = useSesion();

  useBloqueoInactividad(minutosBloqueo, estado === 'activa', bloquear);

  return (
    <div className="app">
      <BarraLateral />
      <div className="main">
        <BarraSuperior />
        <div className="content">
          <Outlet />
        </div>
      </div>
    </div>
  );
}
