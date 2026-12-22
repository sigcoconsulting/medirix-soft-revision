import { useEffect } from 'react';
import { iniciarVigilanciaInactividad } from './vigilanciaInactividad';

// Envoltorio de React sobre la vigilancia de inactividad. Mientras este activo, cuenta el
// tiempo sin actividad y llama a alBloquear al cumplirse el limite. El limite en minutos
// proviene del parametro de la base, de modo que ajustarlo cambia el comportamiento sin
// tocar codigo. La vigilancia se rearma si cambian los minutos o el estado de actividad.
export function useBloqueoInactividad(
  minutos: number,
  activo: boolean,
  alBloquear: () => void,
): void {
  useEffect(() => {
    if (!activo) {
      return;
    }
    return iniciarVigilanciaInactividad({ minutos, alBloquear });
  }, [minutos, activo, alBloquear]);
}
