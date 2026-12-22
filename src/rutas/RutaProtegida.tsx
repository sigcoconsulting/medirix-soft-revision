import { Navigate, Outlet } from 'react-router-dom';
import { useSesion } from '../contexto/SesionContexto';
import PantallaBloqueo from '../componentes/estructura/PantallaBloqueo';
import PantallaCambioContrasena from '../componentes/estructura/PantallaCambioContrasena';

// Guardia de las rutas internas. Decide que mostrar segun el estado de la sesion: espera
// mientras carga, envia al ingreso si no hay sesion, muestra el aviso de bloqueo por
// inactividad, o deja pasar al modulo cuando la sesion esta activa. No es una barrera de
// seguridad -esa vive en la base-, sino la navegacion coherente con el estado de sesion.
export default function RutaProtegida() {
  const { estado } = useSesion();

  if (estado === 'cargando') {
    return <div className="centro">Cargando su sesión…</div>;
  }
  if (estado === 'sin_sesion') {
    return <Navigate to="/ingreso" replace />;
  }
  if (estado === 'bloqueada') {
    return <PantallaBloqueo />;
  }
  // Primer ingreso: la base exige cambiar la contrasena antes de operar (orden 18B). No se monta
  // el armazon ni ningun modulo hasta que el cambio quede confirmado por la base.
  if (estado === 'cambio_contrasena') {
    return <PantallaCambioContrasena />;
  }
  return <Outlet />;
}
