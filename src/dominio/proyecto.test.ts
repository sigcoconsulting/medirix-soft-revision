import { describe, it, expect } from 'vitest';
import { NOMBRE_PROYECTO } from './proyecto';

describe('identidad del proyecto', () => {
  it('conserva el nombre del producto', () => {
    expect(NOMBRE_PROYECTO).toBe('MEDIRIX Soft');
  });
});
