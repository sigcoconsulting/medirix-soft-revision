import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import logo from '../../assets/medirix-negativo.svg';
import simbolo from '../../assets/medirix-simbolo.svg';
import { useSesion } from '../../contexto/SesionContexto';
import { obtenerHoraServidor } from '../../api/horaServidor';
import {
  IconoKardex,
  IconoVencidos,
  IconoActa,
  IconoInfo,
} from '../../componentes/Iconos';
import Campo from '../../componentes/formulario/Campo';
import Boton from '../../componentes/acciones/Boton';

const CLAVE_CORREO_RECORDADO = 'medirix.correo_recordado';

// Pantalla de ingreso. Reproduce diseno/maqueta/01_login.html: a la izquierda la
// presentacion del producto, a la derecha el formulario de acceso. El sistema no almacena
// contrasenas; la verificacion la hace por completo el servicio de autenticacion. El dato
// de "ultima exportacion" de la maqueta se traslado al interior de la aplicacion, pues
// pertenece a la operacion, no a la puerta de entrada.
export default function Ingreso() {
  const { estado, ingresar } = useSesion();
  const [correo, setCorreo] = useState(
    () => localStorage.getItem(CLAVE_CORREO_RECORDADO) ?? '',
  );
  const [contrasena, setContrasena] = useState('');
  const [recordar, setRecordar] = useState(() =>
    Boolean(localStorage.getItem(CLAVE_CORREO_RECORDADO)),
  );
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mostrarAyuda, setMostrarAyuda] = useState(false);

  // Comprobacion de conexion de extremo a extremo con la base, igual que en la pantalla de
  // inicio: si el reloj del servidor responde, la conexion esta establecida.
  const conexion = useQuery({
    queryKey: ['hora-servidor'],
    queryFn: obtenerHoraServidor,
    retry: false,
  });

  // Con la sesion abierta -activa o a la espera del cambio obligatorio de contrasena- se va a la
  // raiz, donde la guardia de rutas decide que mostrar.
  if (estado === 'activa' || estado === 'cambio_contrasena') {
    return <Navigate to="/" replace />;
  }

  async function alEnviar(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setEnviando(true);
    try {
      await ingresar(correo, contrasena);
      if (recordar) {
        localStorage.setItem(CLAVE_CORREO_RECORDADO, correo.trim());
      } else {
        localStorage.removeItem(CLAVE_CORREO_RECORDADO);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la sesión.');
    } finally {
      setEnviando(false);
    }
  }

  const conectado = conexion.isSuccess;
  const fallo = conexion.isError;

  return (
    <div className="lg">
      <div className="lg-left">
        <img className="lo" src={logo} alt="MEDIRIX Soft" />
        <div className="deco">
          <img src={simbolo} alt="" />
        </div>
        <div className="cl">
          <h2>Gestión de medicamentos, dispositivos médicos, insumos y reactivos</h2>
          <p>
            Trazabilidad por lote, control de vencimientos y soporte documental para el
            Estándar de Medicamentos de la Resolución 3100 de 2019.
          </p>
          <div className="feat">
            <div>
              <IconoKardex />
              <span>Kardex inalterable por lote</span>
            </div>
            <div>
              <IconoVencidos />
              <span>Bloqueo automático de vencidos</span>
            </div>
            <div>
              <IconoActa />
              <span>Actas listas para firmar y archivar</span>
            </div>
          </div>
        </div>
        <div className="foot">
          MEDIRIX Soft v1.0 &middot; Despliegue exclusivo de la institución &middot;
          Licencia por institución
        </div>
      </div>

      <div className="lg-right">
        <h1>Iniciar sesión</h1>
        <div className="s">
          Ingrese las credenciales asignadas por el administrador del sistema.
        </div>

        <form onSubmit={alEnviar}>
          <Campo
            id="correo"
            etiqueta="Correo electrónico"
            type="email"
            autoComplete="username"
            value={correo}
            onChange={(e) => setCorreo(e.target.value)}
            placeholder="usuario@institucion.com"
            required
          />
          <Campo
            id="contrasena"
            etiqueta="Contraseña"
            type="password"
            autoComplete="current-password"
            value={contrasena}
            onChange={(e) => setContrasena(e.target.value)}
            required
          />

          <div className="row-rec">
            <label className="rec">
              <input
                type="checkbox"
                checked={recordar}
                onChange={(e) => setRecordar(e.target.checked)}
              />
              Recordar mi correo
            </label>
            <button
              type="button"
              className="btn-link"
              onClick={() => setMostrarAyuda((v) => !v)}
            >
              ¿Olvidó su contraseña?
            </button>
          </div>

          {mostrarAyuda && (
            <div className="alert a-inf">
              <IconoInfo />
              <div>
                <b>El restablecimiento lo gestiona el administrador</b>
                <p>
                  MEDIRIX Soft no almacena contraseñas ni ofrece recuperación automática.
                  Solicite el restablecimiento al administrador del sistema de su
                  institución.
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="alert a-err">
              <IconoInfo />
              <div>
                <b>No fue posible ingresar</b>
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
            {enviando ? 'Ingresando…' : 'Ingresar'}
          </Boton>
        </form>

        <div className="srv">
          <div>
            <span className={`dot${fallo ? ' malo' : ''}`} />
            <b>
              {conectado
                ? 'Conexión segura establecida'
                : fallo
                  ? 'Sin conexión con la base de datos'
                  : 'Verificando conexión…'}
            </b>
          </div>
          <div>
            {window.location.hostname} &middot; Despliegue exclusivo de la institución
          </div>
        </div>
      </div>
    </div>
  );
}
