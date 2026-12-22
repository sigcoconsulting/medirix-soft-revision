import { useState, type FormEvent } from 'react';
import logo from '../../assets/medirix-negativo.svg';
import { useSesion } from '../../contexto/SesionContexto';
import { useBloqueoInactividad } from '../../hooks/useBloqueoInactividad';
import { IconoInfo } from '../Iconos';
import Campo from '../formulario/Campo';
import Boton from '../acciones/Boton';

// Cambio obligatorio de contrasena en el primer ingreso (orden 18B). Se muestra en lugar de la
// aplicacion mientras la base marque que la persona no ha cambiado la contrasena con la que se
// creo su cuenta. No hay salida lateral: o cambia la contrasena, o cierra la sesion.
//
// NOTA DE IMPLEMENTACION. La maqueta aprobada (diseno/maqueta/) no tiene esta pantalla. Se compuso
// con la estructura de la pantalla de ingreso (01_login.html) para que el usuario la reconozca como
// parte del acceso; queda para revision del propietario.
//
// La interfaz solo comprueba que las dos contrasenas coincidan. La politica de contrasenas -largo
// minimo, complejidad- la impone el servicio de autenticacion y su rechazo se traduce a un mensaje.
// La marca la borra la base, y solo si comprueba que la contrasena cambio de verdad.
export default function PantallaCambioContrasena() {
  const { perfil, minutosBloqueo, bloquear, cambiarContrasena, salir } = useSesion();
  const [nueva, setNueva] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La inactividad tambien cuenta aqui: una sesion abierta y desatendida en esta pantalla es la
  // de alguien que todavia tiene la contrasena inicial.
  useBloqueoInactividad(minutosBloqueo, true, bloquear);

  const noCoinciden = confirmacion !== '' && nueva !== confirmacion;

  async function alEnviar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (nueva === '' || nueva !== confirmacion) {
      setError('Escriba la contraseña nueva y repítala igual en la confirmación.');
      return;
    }
    setEnviando(true);
    try {
      await cambiarContrasena(nueva);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="lg">
      <div className="lg-left">
        <img className="lo" src={logo} alt="MEDIRIX Soft" />
        <div className="cl">
          <h2>Primer ingreso</h2>
          <p>
            Su cuenta se creó con una contraseña asignada por el administrador. Antes de
            operar debe reemplazarla por una que solo usted conozca.
          </p>
        </div>
      </div>

      <div className="lg-right">
        <h1>Cambiar contraseña</h1>
        <div className="s">
          {perfil ? `${perfil.nombre_completo} · ${perfil.correo}` : 'Cuenta de acceso'}
        </div>

        <form onSubmit={alEnviar}>
          <Campo
            id="contrasena-nueva"
            etiqueta="Contraseña nueva"
            type="password"
            autoComplete="new-password"
            value={nueva}
            onChange={(e) => setNueva(e.target.value)}
            required
          />
          <Campo
            id="contrasena-confirmacion"
            etiqueta="Confirmar contraseña nueva"
            type="password"
            autoComplete="new-password"
            value={confirmacion}
            onChange={(e) => setConfirmacion(e.target.value)}
            error={noCoinciden ? 'Las contraseñas no coinciden.' : undefined}
            required
          />

          {error && (
            <div className="alert a-err" role="alert">
              <IconoInfo />
              <div>
                <b>No fue posible cambiar la contraseña</b>
                <p>{error}</p>
              </div>
            </div>
          )}

          <Boton
            variante="principal"
            className="btn-full"
            type="submit"
            disabled={enviando}
          >
            {enviando ? 'Cambiando…' : 'Cambiar contraseña'}
          </Boton>
          <button type="button" className="btn-link" onClick={() => void salir()}>
            Cerrar sesión
          </button>
        </form>
      </div>
    </div>
  );
}
