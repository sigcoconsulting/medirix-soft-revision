import { describe, it, expect } from 'vitest';
import {
  CAMPOS,
  CATEGORIAS,
  MATRIZ,
  validarAplicabilidad,
  type Categoria,
} from './aplicabilidad';

// Estas pruebas fijan la semantica que la funcion de dominio comparte con la funcion de base
// public.validar_aplicabilidad. Si el JSON cambia de forma que rompa la paridad, fallan aqui
// antes de llegar a la base.

describe('matriz de aplicabilidad', () => {
  it('cubre las cuatro categorias', () => {
    expect(CATEGORIAS).toEqual([
      'medicamento',
      'dispositivo_medico',
      'reactivo_diagnostico',
      'insumo',
    ]);
  });

  it('cada campo declara aplicabilidad para las cuatro categorias', () => {
    for (const campo of CAMPOS) {
      for (const categoria of CATEGORIAS) {
        expect(campo.aplicabilidad[categoria]).toMatch(
          /^(obligatorio|opcional|no_aplica)$/,
        );
      }
    }
  });

  it('cada campo declara un mecanismo de obligatoriedad valido', () => {
    for (const campo of CAMPOS) {
      expect(campo.mecanismo).toMatch(
        /^(validar_aplicabilidad|no_nulo|clave_foranea|regla_lote|tabla_aparte|ninguno)$/,
      );
    }
  });

  it('refleja la matriz de docs/04 en los campos condicionados', () => {
    expect(MATRIZ.medicamento.principio_activo).toBe('obligatorio');
    expect(MATRIZ.medicamento.marca).toBe('no_aplica');
    expect(MATRIZ.medicamento.unidad_medida_normativa_id).toBe('obligatorio');
    expect(MATRIZ.dispositivo_medico.clase_riesgo).toBe('obligatorio');
    expect(MATRIZ.dispositivo_medico.serie).toBe('opcional');
    expect(MATRIZ.reactivo_diagnostico.clase_riesgo_reactivo).toBe('obligatorio');
    expect(MATRIZ.insumo.vida_util).toBe('obligatorio');
    expect(MATRIZ.insumo.fecha_vencimiento).toBe('no_aplica');
  });
});

describe('validarAplicabilidad', () => {
  it('acepta un medicamento completo', () => {
    const r = validarAplicabilidad('medicamento', {
      principio_activo: 'Amoxicilina',
      forma_farmaceutica: 'Cápsula',
      concentracion: '500 mg',
      unidad_medida_normativa_id: 'u-mg',
    });
    expect(r.valido).toBe(true);
    expect(r.faltantes).toEqual([]);
    expect(r.noAplicablesConValor).toEqual([]);
  });

  it('reporta los obligatorios que faltan en un medicamento', () => {
    const r = validarAplicabilidad('medicamento', { principio_activo: 'Amoxicilina' });
    expect(r.valido).toBe(false);
    expect(r.faltantes).toEqual(
      expect.arrayContaining([
        'forma_farmaceutica',
        'concentracion',
        'unidad_medida_normativa_id',
      ]),
    );
  });

  it('rechaza un campo que no aplica y llega con valor', () => {
    const r = validarAplicabilidad('medicamento', {
      principio_activo: 'Amoxicilina',
      forma_farmaceutica: 'Cápsula',
      concentracion: '500 mg',
      unidad_medida_normativa_id: 'u-mg',
      clase_riesgo: 'IIb',
    });
    expect(r.valido).toBe(false);
    expect(r.noAplicablesConValor).toContain('clase_riesgo');
  });

  it('trata cadenas en blanco como ausentes', () => {
    const r = validarAplicabilidad('dispositivo_medico', {
      marca: '   ',
      clase_riesgo: 'IIa',
      vida_util: '24 meses',
    });
    expect(r.valido).toBe(false);
    expect(r.faltantes).toContain('marca');
  });

  it('la serie opcional del dispositivo no es obligatoria ni prohibida', () => {
    const base = { marca: 'Acme', clase_riesgo: 'I', vida_util: '12 meses' };
    expect(validarAplicabilidad('dispositivo_medico', base).valido).toBe(true);
    expect(
      validarAplicabilidad('dispositivo_medico', { ...base, serie: 'SN-1' }).valido,
    ).toBe(true);
  });

  it('acepta un reactivo de diagnostico completo', () => {
    const r = validarAplicabilidad('reactivo_diagnostico', {
      marca: 'Acme',
      clase_riesgo_reactivo: 'II',
    });
    expect(r.valido).toBe(true);
  });

  it('acepta un insumo completo', () => {
    const r = validarAplicabilidad('insumo', {
      marca: 'Acme',
      vida_util: '36 meses',
      unidad_medida_normativa_id: 'u-ml',
    });
    expect(r.valido).toBe(true);
  });

  const categorias: Categoria[] = [
    'medicamento',
    'dispositivo_medico',
    'reactivo_diagnostico',
    'insumo',
  ];
  it.each(categorias)('un objeto vacio nunca es valido para %s', (categoria) => {
    expect(validarAplicabilidad(categoria, {}).valido).toBe(false);
  });
});
