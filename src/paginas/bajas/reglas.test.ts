import { describe, expect, it } from 'vitest';
import { reglasDeCorreccion, prefijoDeSerie } from './reglas';

// Pruebas de la tabla "Reglas de corrección del inventario" (Paso 14, M09, maqueta 19).
//
// LO QUE SE VIGILA ES UNA SOLA COSA, Y ES LA QUE IMPORTA: que ninguna cifra de esa tabla este
// escrita a mano. La maqueta trae "mínimo 120 caracteres" y "dentro de 30 días calendario"
// literales. Copiados al codigo, la pantalla AFIRMARIA un plazo que la base ya no aplica en cuanto
// el superadministrador lo cambie en la configuracion, y seria una pantalla que explica reglas
// diciendo la regla equivocada. Estas pruebas cambian los valores de entrada y exigen que el texto
// los siga (decision D11).

describe('prefijoDeSerie', () => {
  it('toma el prefijo del formato que entrega la base', () => {
    expect(prefijoDeSerie('SB-AAAA-NNNNNN')).toBe('SB');
    expect(prefijoDeSerie('SA-AAAA-NNNNNN')).toBe('SA');
  });

  // Si el formato no tiene la forma esperada, no se inventa un prefijo: la frase se arma sin
  // nombrar la serie. Es preferible una frase mas corta a una que nombre una serie que no existe.
  it('devuelve nulo cuando el formato falta o no tiene la forma esperada', () => {
    expect(prefijoDeSerie(null)).toBeNull();
    expect(prefijoDeSerie('SINGUIONES')).toBeNull();
  });
});

describe('reglasDeCorreccion', () => {
  const base = {
    longitudMinimaMotivo: 120,
    plazoAnulacionDias: 30,
    formatoSerieBaja: 'SB-AAAA-NNNNNN',
    formatoSerieAjuste: 'SA-AAAA-NNNNNN',
  };

  // Busca una regla por su clave y FALLA si no esta. Se busca por clave y no por posicion: una
  // prueba que indexa por posicion pasa en verde si dos filas se intercambian, que es justo uno de
  // los errores que podrian colarse al editar la tabla.
  function regla(datos: Parameters<typeof reglasDeCorreccion>[0], clave: string) {
    const encontrada = reglasDeCorreccion(datos).find((r) => r.clave === clave);
    if (!encontrada) {
      throw new Error(`La tabla de reglas no trae la fila ${clave}`);
    }
    return encontrada;
  }

  it('describe las cinco situaciones de la maqueta', () => {
    const reglas = reglasDeCorreccion(base);
    expect(reglas).toHaveLength(5);
    expect(reglas.map((r) => r.clave)).toEqual([
      'vencido_deteriorado',
      'diferencia_fuera_de_toma',
      'diferencia_en_conteo',
      'anulacion_procedente',
      'anulacion_bloqueada',
    ]);
  });

  // PRUEBA CENTRAL. La longitud minima del motivo sale del parametro longitud_minima_motivo, el
  // mismo que la base lee para rechazar con MDR13. Si el propietario lo sube a 200, la tabla tiene
  // que decir 200.
  it('la longitud minima del motivo sigue al parametro', () => {
    const conMas = { ...base, longitudMinimaMotivo: 200 };
    expect(regla(base, 'vencido_deteriorado').procedimiento).toContain('120 caracteres');
    expect(regla(conMas, 'vencido_deteriorado').procedimiento).toContain(
      '200 caracteres',
    );
    expect(regla(conMas, 'vencido_deteriorado').procedimiento).not.toContain('120');
    expect(regla(conMas, 'diferencia_fuera_de_toma').procedimiento).toContain(
      '200 caracteres',
    );
  });

  // El plazo de anulacion sale del parametro plazo_anulacion_dias, el mismo que lee
  // anular_documento para rechazar con MDR16.
  it('el plazo de anulacion sigue al parametro, y concuerda en singular', () => {
    expect(regla(base, 'anulacion_procedente').procedimiento).toContain(
      '30 días calendario',
    );
    expect(
      regla({ ...base, plazoAnulacionDias: 45 }, 'anulacion_procedente').procedimiento,
    ).toContain('45 días calendario');
    expect(
      regla({ ...base, plazoAnulacionDias: 1 }, 'anulacion_procedente').procedimiento,
    ).toContain('1 día calendario');
  });

  // PRUEBA DEL CASO QUE COSTO UNA CORRECCION. Antes, la pantalla caia a 120 y a 30 con `?? 120` y
  // `?? 30` cuando el parametro no habia llegado, de modo que la tabla AFIRMABA una regla que podia
  // no ser la vigente. Ahora el nulo se propaga y la frase se escribe sin cifra: mejor vaga y cierta
  // que precisa y falsa.
  it('omite la cifra, sin afirmar ninguna, cuando la configuracion no se pudo leer', () => {
    const sinParametros = {
      ...base,
      longitudMinimaMotivo: null,
      plazoAnulacionDias: null,
    };
    const motivo = regla(sinParametros, 'vencido_deteriorado').procedimiento;
    const plazo = regla(sinParametros, 'anulacion_procedente').procedimiento;
    expect(motivo).toContain('la longitud mínima que fije la configuración');
    expect(motivo).not.toContain('120');
    expect(plazo).toContain('el plazo que fije la configuración');
    expect(plazo).not.toContain('30');
    // Y la regla sigue diciendo lo esencial, que es quien aprueba y que la solicitante no puede.
    expect(motivo).toContain('no');
    expect(motivo).toContain('aprobarla');
  });

  // Las series se leen del formato que entrega consecutivos_estado, que es la misma fuente que usa
  // la pestana de consecutivos de la configuracion. No se escriben "SB" y "SA" en el codigo.
  it('nombra las series con el prefijo que entrega la base', () => {
    expect(regla(base, 'vencido_deteriorado').procedimiento).toContain('serie SB');
    expect(regla(base, 'diferencia_fuera_de_toma').procedimiento).toContain('serie SA');
  });

  it('omite la serie, sin romperse, cuando la base todavia no la entrego', () => {
    const sinSeries = { ...base, formatoSerieBaja: null, formatoSerieAjuste: null };
    expect(regla(sinSeries, 'vencido_deteriorado').procedimiento).not.toContain('serie');
    expect(regla(sinSeries, 'vencido_deteriorado').procedimiento).toContain(
      '120 caracteres',
    );
    expect(regla(sinSeries, 'diferencia_fuera_de_toma').procedimiento).not.toContain(
      'serie',
    );
  });

  // La excepcion de la toma de inventario fisico tiene que quedar dicha: es la unica correccion del
  // inventario que NO pasa por la aprobacion dual, porque el conteo firmado es el soporte
  // (grabar_toma_inventario). Si esta fila desapareciera, la pantalla sugeriria que toda correccion
  // exige aprobacion y el operario buscaria una aprobacion que no existe.
  it('declara que el ajuste de la toma fisica no requiere aprobacion adicional', () => {
    const regla = reglasDeCorreccion(base).find(
      (r) => r.clave === 'diferencia_en_conteo',
    );
    expect(regla?.procedimiento).toContain('No requiere aprobación adicional');
  });

  // Y la contraria: cuando la anulacion no procede, la tabla dice cual es la salida. Es el mismo
  // texto que la base devuelve dentro del error MDR16 (decision D9).
  it('remite al ajuste con aprobacion dual cuando la anulacion queda bloqueada', () => {
    const regla = reglasDeCorreccion(base).find((r) => r.clave === 'anulacion_bloqueada');
    expect(regla?.procedimiento).toContain('ajuste con aprobación dual');
  });
});
