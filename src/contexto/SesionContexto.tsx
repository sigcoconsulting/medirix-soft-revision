import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { iniciarSesion, cerrarSesion, usuarioDeSesion } from '../api/sesion';
import {
  obtenerPerfil,
  tienePermiso as perfilTienePermiso,
  type Perfil,
  type Almacen,
} from '../api/perfil';
import {
  obtenerParametros,
  minutosBloqueoSesion,
  type Parametros,
} from '../api/parametros';
import { registrarIngreso } from '../api/registrarIngreso';
import {
  cambioContrasenaPendiente,
  cambiarContrasena as cambiarContrasenaEnServicio,
} from '../api/contrasena';

// Estado de la sesion en el navegador. La seguridad real vive en la base; este contexto
// solo coordina la experiencia: a quien se le muestra que pantalla, que almacen esta
// activo y cuando se bloquea la sesion por inactividad.
// 'cambio_contrasena': la sesion es valida, pero la base marca que la persona aun no cambio la
// contrasena con la que se creo su cuenta (orden 18B). No se le deja operar hasta que la cambie.
type EstadoSesion =
  'cargando' | 'sin_sesion' | 'activa' | 'cambio_contrasena' | 'bloqueada';

interface ValorSesion {
  estado: EstadoSesion;
  perfil: Perfil | null;
  parametros: Parametros;
  minutosBloqueo: number;
  almacenActivo: Almacen | null;
  error: string | null;
  ingresar: (correo: string, contrasena: string) => Promise<void>;
  salir: () => Promise<void>;
  bloquear: () => void;
  // Cambia la contrasena en el servicio de autenticacion y pide a la base que borre la marca de
  // cambio obligatorio. Al terminar sin error, la sesion queda activa.
  cambiarContrasena: (nueva: string) => Promise<void>;
  seleccionarAlmacen: (codigo: string) => void;
  tienePermiso: (modulo: string, accion: string) => boolean;
  // Vuelve a leer los parametros del sistema y los deja en la sesion. Lo invoca la pantalla de
  // configuracion tras guardar un parametro, para que su efecto -por ejemplo el bloqueo de sesion
  // por inactividad o los umbrales de semaforo- rija de inmediato, sin tener que cerrar sesion
  // (Paso 5, promesa de que minutos_bloqueo_sesion se cambia desde Configuracion sin reiniciar).
  refrescarParametros: () => Promise<void>;
}

const Contexto = createContext<ValorSesion | null>(null);

export function ProveedorSesion({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoSesion>('cargando');
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [parametros, setParametros] = useState<Parametros>({});
  const [almacenActivo, setAlmacenActivo] = useState<Almacen | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Carga el perfil y los parametros del usuario ya autenticado y deja la sesion activa.
  const cargarSesion = useCallback(async (uid: string) => {
    const [perfilCargado, parametrosCargados] = await Promise.all([
      obtenerPerfil(uid),
      obtenerParametros(),
    ]);
    setPerfil(perfilCargado);
    setParametros(parametrosCargados);
    setAlmacenActivo(perfilCargado.almacenes[0] ?? null);
    // La marca la decide la base; si la consulta falla, se propaga y la sesion no se abre, porque
    // abrirla sin saber dejaria operar a quien quizas debe cambiar la contrasena.
    const pendiente = await cambioContrasenaPendiente();
    setEstado(pendiente ? 'cambio_contrasena' : 'activa');
  }, []);

  // Al montar, retoma la sesion si el navegador ya tenia una vigente.
  useEffect(() => {
    let vigente = true;
    (async () => {
      try {
        const uid = await usuarioDeSesion();
        if (!vigente) return;
        if (!uid) {
          setEstado('sin_sesion');
          return;
        }
        await cargarSesion(uid);
      } catch (e) {
        if (!vigente) return;
        setError(e instanceof Error ? e.message : 'No se pudo cargar la sesion.');
        await cerrarSesion().catch(() => undefined);
        setEstado('sin_sesion');
      }
    })();
    return () => {
      vigente = false;
    };
  }, [cargarSesion]);

  const ingresar = useCallback(
    async (correo: string, contrasena: string) => {
      setError(null);
      const uid = await iniciarSesion(correo, contrasena);
      try {
        await cargarSesion(uid);
      } catch (e) {
        await cerrarSesion().catch(() => undefined);
        throw e;
      }
      // Sella la hora de ingreso con el reloj del servidor; un fallo no impide el acceso.
      await registrarIngreso();
    },
    [cargarSesion],
  );

  const salir = useCallback(async () => {
    await cerrarSesion().catch(() => undefined);
    setPerfil(null);
    setParametros({});
    setAlmacenActivo(null);
    setError(null);
    setEstado('sin_sesion');
  }, []);

  // El bloqueo por inactividad cierra la sesion en el servidor y muestra el aviso. Para
  // volver, el usuario se autentica de nuevo: no se conserva ninguna sesion a medias.
  const bloquear = useCallback(() => {
    void cerrarSesion().catch(() => undefined);
    setEstado('bloqueada');
  }, []);

  const cambiarContrasena = useCallback(async (nueva: string) => {
    await cambiarContrasenaEnServicio(nueva);
    setEstado('activa');
  }, []);

  const seleccionarAlmacen = useCallback(
    (codigo: string) => {
      setAlmacenActivo((actual) => {
        const encontrado = perfil?.almacenes.find((a) => a.codigo === codigo);
        return encontrado ?? actual;
      });
    },
    [perfil],
  );

  const tienePermiso = useCallback(
    (modulo: string, accion: string) =>
      perfil ? perfilTienePermiso(perfil, modulo, accion) : false,
    [perfil],
  );

  const refrescarParametros = useCallback(async () => {
    const parametrosActualizados = await obtenerParametros();
    setParametros(parametrosActualizados);
  }, []);

  const valor = useMemo<ValorSesion>(
    () => ({
      estado,
      perfil,
      parametros,
      minutosBloqueo: minutosBloqueoSesion(parametros),
      almacenActivo,
      error,
      ingresar,
      salir,
      bloquear,
      cambiarContrasena,
      seleccionarAlmacen,
      tienePermiso,
      refrescarParametros,
    }),
    [
      estado,
      perfil,
      parametros,
      almacenActivo,
      error,
      ingresar,
      salir,
      bloquear,
      cambiarContrasena,
      seleccionarAlmacen,
      tienePermiso,
      refrescarParametros,
    ],
  );

  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>;
}

export function useSesion(): ValorSesion {
  const valor = useContext(Contexto);
  if (!valor) {
    throw new Error('useSesion debe usarse dentro de ProveedorSesion.');
  }
  return valor;
}

// Comodidad para ocultar o mostrar un control segun el permiso del usuario. Repite en la
// interfaz lo que la base impone de verdad; nunca es la barrera real.
export function usePermiso(modulo: string, accion: string): boolean {
  return useSesion().tienePermiso(modulo, accion);
}
