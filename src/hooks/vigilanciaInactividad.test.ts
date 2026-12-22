import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { iniciarVigilanciaInactividad, MS_POR_MINUTO } from './vigilanciaInactividad';

// Prueba de la invariante del Paso 5, criterio 4: el bloqueo por inactividad obedece al
// parametro, no a una constante del codigo. Se comprueba con temporizadores falsos y un
// blanco de eventos de mentira, sin montar ningun componente de React.

describe('iniciarVigilanciaInactividad', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('dispara el bloqueo al cumplirse el limite en minutos', () => {
    const blanco = new EventTarget();
    const alBloquear = vi.fn();
    const detener = iniciarVigilanciaInactividad({ minutos: 1, alBloquear, blanco });

    vi.advanceTimersByTime(MS_POR_MINUTO - 1);
    expect(alBloquear).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(alBloquear).toHaveBeenCalledTimes(1);

    detener();
  });

  it('no dispara el bloqueo antes del limite cuando el parametro es mayor', () => {
    const blanco = new EventTarget();
    const alBloquear = vi.fn();
    const detener = iniciarVigilanciaInactividad({ minutos: 15, alBloquear, blanco });

    vi.advanceTimersByTime(14 * MS_POR_MINUTO);
    expect(alBloquear).not.toHaveBeenCalled();

    vi.advanceTimersByTime(MS_POR_MINUTO);
    expect(alBloquear).toHaveBeenCalledTimes(1);

    detener();
  });

  it('reinicia la cuenta con cada senal de actividad', () => {
    const blanco = new EventTarget();
    const alBloquear = vi.fn();
    const detener = iniciarVigilanciaInactividad({ minutos: 1, alBloquear, blanco });

    // A punto de cumplirse el limite, una pulsacion reinicia la cuenta.
    vi.advanceTimersByTime(MS_POR_MINUTO - 1000);
    blanco.dispatchEvent(new Event('keydown'));
    vi.advanceTimersByTime(MS_POR_MINUTO - 1000);
    expect(alBloquear).not.toHaveBeenCalled();

    // Sin mas actividad, al completarse un minuto entero desde la pulsacion, bloquea.
    vi.advanceTimersByTime(1000);
    expect(alBloquear).toHaveBeenCalledTimes(1);

    detener();
  });

  it('la funcion de limpieza evita que el bloqueo se dispare', () => {
    const blanco = new EventTarget();
    const alBloquear = vi.fn();
    const detener = iniciarVigilanciaInactividad({ minutos: 1, alBloquear, blanco });

    detener();
    vi.advanceTimersByTime(5 * MS_POR_MINUTO);
    expect(alBloquear).not.toHaveBeenCalled();
  });
});
