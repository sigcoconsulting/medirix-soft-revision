// Vigilancia de inactividad, separada de React a proposito para poder probarla con
// temporizadores falsos sin montar ningun componente. Cuenta el tiempo desde la ultima
// senal de actividad del usuario; si se cumple el limite sin actividad, dispara el bloqueo.
// El limite lo fija quien la usa, a partir del parametro minutos_bloqueo_sesion de la base:
// cambiar ese parametro cambia el comportamiento sin tocar este codigo.

export const MS_POR_MINUTO = 60_000;

// Senales que cuentan como actividad. Se escuchan en modo pasivo para no interferir con el
// desplazamiento ni el tecleo.
const EVENTOS_ACTIVIDAD = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];

interface OpcionesVigilancia {
  minutos: number;
  alBloquear: () => void;
  blanco?: EventTarget;
}

// Arranca la vigilancia y devuelve una funcion de limpieza que detiene el temporizador y
// retira los escuchas. Cada senal de actividad reinicia la cuenta.
export function iniciarVigilanciaInactividad({
  minutos,
  alBloquear,
  blanco = window,
}: OpcionesVigilancia): () => void {
  const limiteMs = minutos * MS_POR_MINUTO;
  let temporizador: ReturnType<typeof setTimeout>;

  const reiniciar = (): void => {
    clearTimeout(temporizador);
    temporizador = setTimeout(alBloquear, limiteMs);
  };

  for (const evento of EVENTOS_ACTIVIDAD) {
    blanco.addEventListener(evento, reiniciar, {
      passive: true,
    } as AddEventListenerOptions);
  }
  reiniciar();

  return () => {
    clearTimeout(temporizador);
    for (const evento of EVENTOS_ACTIVIDAD) {
      blanco.removeEventListener(evento, reiniciar);
    }
  };
}
