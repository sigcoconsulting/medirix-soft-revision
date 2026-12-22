import { useSesion } from '../../contexto/SesionContexto';
import { IconoCandado } from '../Iconos';

// Aviso de bloqueo por inactividad. La sesion ya se cerro en el servidor cuando se llega
// aqui; este panel solo informa y ofrece volver a ingresar. El tiempo que lo dispara
// proviene del parametro minutos_bloqueo_sesion, no de una constante del codigo.
export default function PantallaBloqueo() {
  const { minutosBloqueo, salir } = useSesion();

  return (
    <div
      className="bloqueo"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="bloqueo-titulo"
    >
      <div className="caja">
        <IconoCandado />
        <h2 id="bloqueo-titulo">Sesión bloqueada</h2>
        <p>
          Su sesión se bloqueó tras {minutosBloqueo}{' '}
          {minutosBloqueo === 1 ? 'minuto' : 'minutos'} de inactividad. Por seguridad debe
          ingresar de nuevo para continuar.
        </p>
        <button type="button" className="btn btn-pri" onClick={() => void salir()}>
          Volver a ingresar
        </button>
      </div>
    </div>
  );
}
