import { describe, it, expect } from 'vitest';
import {
  formatearFecha,
  formatearFechaHora,
  fechaIsoAEntrada,
  fechaEntradaAIso,
  aplicarMascaraFecha,
} from './fechas';

// Pruebas del formato de fecha DD/MM/AAAA de la interfaz. El objetivo es blindar que ninguna fecha
// se muestre en el formato estadounidense MM/DD/AAAA, que es lo que un control de fecha nativo
// mostraria en un equipo en ingles, y que la traduccion a ISO para la base sea fiel.

describe('formatearFecha', () => {
  it('muestra una fecha ISO en DD/MM/AAAA', () => {
    expect(formatearFecha('2026-10-28')).toBe('28/10/2026');
  });

  it('no corre el dia al interpretar la fecha como UTC', () => {
    // Un primero de mes no debe caer al ultimo dia del mes anterior en husos al oeste.
    expect(formatearFecha('2026-01-01')).toBe('01/01/2026');
  });

  it('una fecha ausente devuelve un guion, no una fecha inventada', () => {
    expect(formatearFecha(null)).toBe('—');
    expect(formatearFecha('')).toBe('—');
  });
});

describe('formatearFechaHora', () => {
  it('muestra la marca en DD/MM/AAAA HH:MM', () => {
    expect(formatearFechaHora('2026-10-28T09:05:00')).toBe('28/10/2026 09:05');
  });

  it('una marca ausente devuelve un guion', () => {
    expect(formatearFechaHora(null)).toBe('—');
  });
});

describe('fechaIsoAEntrada', () => {
  it('traduce ISO a lo que se muestra en el campo (DD/MM/AAAA)', () => {
    expect(fechaIsoAEntrada('2026-10-28')).toBe('28/10/2026');
  });

  it('un valor ausente o mal formado deja el campo vacio', () => {
    expect(fechaIsoAEntrada(null)).toBe('');
    expect(fechaIsoAEntrada(undefined)).toBe('');
    expect(fechaIsoAEntrada('')).toBe('');
    expect(fechaIsoAEntrada('2026-13')).toBe('');
  });
});

describe('fechaEntradaAIso', () => {
  it('traduce DD/MM/AAAA a ISO solo cuando la fecha esta completa', () => {
    expect(fechaEntradaAIso('28/10/2026')).toBe('2026-10-28');
  });

  it('una fecha incompleta devuelve cadena vacia (aun no hay fecha valida)', () => {
    expect(fechaEntradaAIso('28/10')).toBe('');
    expect(fechaEntradaAIso('')).toBe('');
    expect(fechaEntradaAIso('28/10/20')).toBe('');
  });

  it('rechaza un dia que no existe en el calendario', () => {
    // 31 de abril y 29 de febrero de un ano no bisiesto no son dias reales.
    expect(fechaEntradaAIso('31/04/2026')).toBe('');
    expect(fechaEntradaAIso('29/02/2026')).toBe('');
    // 29 de febrero de un ano bisiesto si existe.
    expect(fechaEntradaAIso('29/02/2024')).toBe('2024-02-29');
  });

  it('rechaza mes o dia fuera de rango', () => {
    expect(fechaEntradaAIso('00/10/2026')).toBe('');
    expect(fechaEntradaAIso('10/13/2026')).toBe('');
    expect(fechaEntradaAIso('22/22/2028')).toBe('');
  });
});

describe('aplicarMascaraFecha', () => {
  it('inserta las barras a medida que se escriben los digitos', () => {
    expect(aplicarMascaraFecha('2')).toBe('2');
    expect(aplicarMascaraFecha('28')).toBe('28/');
    expect(aplicarMascaraFecha('2810')).toBe('28/10/');
    expect(aplicarMascaraFecha('28102026')).toBe('28/10/2026');
  });

  it('descarta todo lo que no sea digito y no pasa de ocho cifras', () => {
    expect(aplicarMascaraFecha('28/10/2026')).toBe('28/10/2026');
    expect(aplicarMascaraFecha('28-10-2026')).toBe('28/10/2026');
    expect(aplicarMascaraFecha('2810202699')).toBe('28/10/2026');
  });
});
