import { describe, it, expect } from 'vitest';
import {
  calcularSemaforo,
  diasHastaVencimiento,
  textoDiasVencimiento,
  META_SEMAFORO,
} from './semaforo';

// Pruebas de la escala de semaforizacion (docs/03, R17). Los umbrales por defecto son seis y
// tres meses, pero aqui se pasan explicitos para dejar claro que la escala no los cablea. La
// fecha de hoy se fija para que las pruebas sean deterministas.
const HOY = '2026-10-20';
const VERDE = 6;
const AMARILLO = 3;

describe('calcularSemaforo', () => {
  it('es vigente cuando falta mas que el umbral verde', () => {
    // Ocho meses por delante: por encima del umbral de seis.
    expect(calcularSemaforo('2027-06-20', HOY, VERDE, AMARILLO)).toBe('vigente');
  });

  it('a los seis meses exactos cae en alerta, no en vigente', () => {
    // El limite pertenece al estado mas urgente (R17).
    expect(calcularSemaforo('2027-04-20', HOY, VERDE, AMARILLO)).toBe('alerta');
  });

  it('entre tres y seis meses es alerta', () => {
    expect(calcularSemaforo('2027-02-20', HOY, VERDE, AMARILLO)).toBe('alerta');
  });

  it('a los tres meses exactos cae en critico, no en alerta', () => {
    expect(calcularSemaforo('2027-01-20', HOY, VERDE, AMARILLO)).toBe('critico');
  });

  it('a menos de tres meses es critico', () => {
    expect(calcularSemaforo('2026-12-01', HOY, VERDE, AMARILLO)).toBe('critico');
  });

  it('un lote que ya vencio es vencido', () => {
    expect(calcularSemaforo('2026-10-01', HOY, VERDE, AMARILLO)).toBe('vencido');
  });

  it('un lote que vence hoy se considera vencido y bloqueado', () => {
    expect(calcularSemaforo(HOY, HOY, VERDE, AMARILLO)).toBe('vencido');
  });

  it('un producto sin fecha de vencimiento no participa de la escala', () => {
    expect(calcularSemaforo(null, HOY, VERDE, AMARILLO)).toBe('sin-vencimiento');
  });

  it('respeta umbrales distintos de los seis y tres meses por defecto', () => {
    // Con umbrales de doce y seis meses, un vencimiento a ocho meses pasa de vigente a alerta.
    expect(calcularSemaforo('2027-06-20', HOY, 12, 6)).toBe('alerta');
  });
});

describe('diasHastaVencimiento', () => {
  it('cuenta los dias que faltan', () => {
    expect(diasHastaVencimiento('2026-10-30', HOY)).toBe(10);
  });

  it('es cero el dia del vencimiento', () => {
    expect(diasHastaVencimiento(HOY, HOY)).toBe(0);
  });

  it('es negativo cuando ya vencio', () => {
    expect(diasHastaVencimiento('2026-10-10', HOY)).toBe(-10);
  });

  it('es null sin fecha de vencimiento', () => {
    expect(diasHastaVencimiento(null, HOY)).toBeNull();
  });
});

describe('textoDiasVencimiento', () => {
  it('redacta los dias que faltan', () => {
    expect(textoDiasVencimiento(10)).toBe('Faltan 10 días');
  });

  it('usa singular para un solo dia', () => {
    expect(textoDiasVencimiento(1)).toBe('Faltan 1 día');
  });

  it('indica cuando vence hoy', () => {
    expect(textoDiasVencimiento(0)).toBe('Vence hoy');
  });

  it('redacta los dias transcurridos desde el vencimiento', () => {
    expect(textoDiasVencimiento(-3)).toBe('Venció hace 3 días');
  });

  it('no inventa texto cuando no hay fecha', () => {
    expect(textoDiasVencimiento(null)).toBeNull();
  });
});

describe('META_SEMAFORO', () => {
  it('asocia cada estado a su etiqueta y color de la paleta de semaforizacion', () => {
    expect(META_SEMAFORO.vigente).toEqual({ etiqueta: 'Vigente', color: 'verde' });
    expect(META_SEMAFORO.alerta).toEqual({ etiqueta: 'Alerta', color: 'amarillo' });
    expect(META_SEMAFORO.critico).toEqual({ etiqueta: 'Crítico', color: 'rojo' });
    expect(META_SEMAFORO.vencido).toEqual({ etiqueta: 'Vencido', color: 'negro' });
    expect(META_SEMAFORO['sin-vencimiento']).toEqual({
      etiqueta: 'Sin vencimiento',
      color: 'gris',
    });
  });
});
