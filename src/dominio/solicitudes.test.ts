import { describe, expect, it } from 'vitest';
import type { SolicitudAprobacion } from '../api/solicitudes';
import {
  etiquetaTipoSolicitud,
  cantidadConSentido,
  cantidadEnUnidad,
  formatearEspera,
  efectoDeLaDecision,
  mensajeDeLaDecision,
  textoEstadoSolicitud,
} from './solicitudes';

// Pruebas de la presentacion del tramite de aprobacion dual (Paso 14, M09).
//
// LO QUE SE VIGILA AQUI NO ES ESTETICA. Son tres cosas que, mal hechas, le hacen afirmar a la
// pantalla algo que la base no va a hacer:
//   1. Que un ajuste de ENTRADA y uno de SALIDA no se lean igual. Son dos hechos opuestos -uno suma
//      existencia y el otro la retira- y la maqueta rotula los dos como "Ajuste de inventario".
//   2. Que el texto que explica el efecto de aprobar corresponda al efecto REAL de la funcion de la
//      base. Un parrafo escrito a mano diria "retira del inventario" tambien para el ajuste que
//      suma, y seria falso en la pantalla donde se autoriza mover existencia.
//   3. Que el tiempo en espera se escriba a partir de los MINUTOS que calculo la base, sin que esta
//      capa mire el reloj del equipo (regla innegociable 4, decision D10).

function solicitud(parcial: Partial<SolicitudAprobacion>): SolicitudAprobacion {
  return {
    consecutivo: 'SB-2026-000023',
    tipo: 'baja_vencimiento',
    estado: 'pendiente',
    producto_codigo: 'PR-000088',
    producto_descripcion: 'Dipirona sódica 1 g / 2 mL',
    categoria: 'medicamento',
    unidad_base: 'ampolla',
    lote: 'L-24871',
    almacen_codigo: '01',
    almacen_nombre: 'Almacén central',
    almacen_tipo: 'general',
    cantidad: 120,
    sentido_efectivo: 'salida',
    motivo: 'El lote venció y permanece en el almacén.',
    solicitante_id: '00000000-0000-0000-0000-000000000001',
    solicitante_nombre: 'Laura Gómez',
    fecha_solicitud: '2026-10-16T11:35:00+00:00',
    decisor_id: null,
    decisor_nombre: null,
    fecha_decision: null,
    observacion_decision: null,
    motivo_rechazo: null,
    documento_generado: null,
    saldo_actual: 120,
    fecha_vencimiento: '2026-09-30',
    minutos_espera: 180,
    ...parcial,
  };
}

describe('etiquetaTipoSolicitud', () => {
  // PRUEBA CENTRAL DEL ROTULO. Las dos solicitudes comparten tipo ('ajuste'); lo unico que las
  // separa es el sentido. Si la etiqueta leyera solo el tipo, un faltante y un sobrante se leerian
  // igual en la bandeja y quien aprueba no sabria de que lado esta antes de ver la cifra.
  it('distingue el ajuste de entrada del de salida aunque el tipo sea el mismo', () => {
    expect(etiquetaTipoSolicitud('ajuste', 'entrada')).toBe('Ajuste de entrada');
    expect(etiquetaTipoSolicitud('ajuste', 'salida')).toBe('Ajuste de salida');
    expect(etiquetaTipoSolicitud('ajuste', 'entrada')).not.toBe(
      etiquetaTipoSolicitud('ajuste', 'salida'),
    );
  });

  it('nombra las dos clases de baja y la liberacion de cuarentena', () => {
    expect(etiquetaTipoSolicitud('baja_vencimiento')).toBe('Baja por vencimiento');
    expect(etiquetaTipoSolicitud('baja_deterioro')).toBe('Baja por deterioro');
    expect(etiquetaTipoSolicitud('liberacion_cuarentena')).toBe(
      'Liberación de cuarentena',
    );
  });

  it('no inventa sentido cuando el ajuste no lo trae', () => {
    expect(etiquetaTipoSolicitud('ajuste', null)).toBe('Ajuste de inventario');
  });
});

describe('cantidadEnUnidad', () => {
  // QUE SE VIGILA. El propietario leyo en el dialogo de decision "retira 5 tableta", que es la
  // concatenacion `${cantidad} ${unidad}` produciendo un singular con una cantidad distinta de uno.
  // No se puede arreglar pluralizando: las unidades de este dominio no se pluralizan igual -"5
  // tabletas" pero "5 mL", "5 g"- y una tabla de plurales seria una lista cableada de unidades, que
  // el numeral 8 prohibe porque las unidades las crea la institucion y son parametrizables. La
  // salida presenta las dos cifras como DATO, que es cierto para cualquier unidad.
  it('no produce un singular pegado al numero', () => {
    expect(cantidadEnUnidad(5, 'tableta')).toBe('5 en unidad tableta');
    expect(cantidadEnUnidad(5, 'tableta')).not.toContain('5 tableta');
  });

  it('sirve igual para una unidad que no se pluraliza', () => {
    expect(cantidadEnUnidad(5, 'mL')).toBe('5 en unidad mL');
    expect(cantidadEnUnidad(1, 'ampolla')).toBe('1 en unidad ampolla');
  });

  // Sin unidad no se inventa la palabra "unidades": se dice la cantidad y nada mas.
  it('omite la unidad cuando no se conoce, sin inventarla', () => {
    expect(cantidadEnUnidad(5, null)).toBe('5');
  });

  it('toma la magnitud, de modo que un signo heredado no se duplica', () => {
    expect(cantidadEnUnidad(-5, 'tableta')).toBe('5 en unidad tableta');
  });

  // Y el efecto completo del dialogo ya no contiene la concatenacion, que es donde el propietario
  // la vio.
  it('el texto del efecto de la decision no concatena el numero con la unidad', () => {
    const efecto = efectoDeLaDecision(
      solicitud({ tipo: 'baja_deterioro', cantidad: 5, unidad_base: 'tableta' }),
    );
    expect(efecto.alAprobar).toContain('5 en unidad tableta');
    expect(efecto.alAprobar).not.toContain('5 tableta');
  });
});

describe('cantidadConSentido', () => {
  it('escribe la baja sin signo y el ajuste con el signo de su sentido', () => {
    expect(cantidadConSentido(120, 'baja_vencimiento', 'salida')).toBe('120');
    expect(cantidadConSentido(5, 'ajuste', 'entrada')).toBe('+5');
    expect(cantidadConSentido(5, 'ajuste', 'salida')).toBe('-5');
  });

  // Las solicitudes anteriores a la migracion 0036 guardaban el sentido en el signo de la cantidad.
  // La vista las expone ya en magnitud positiva, pero esta funcion no debe depender de eso: toma el
  // valor absoluto, de modo que una cifra negativa heredada no produzca "--5".
  it('toma la magnitud y no vuelve a aplicar el signo de la cantidad', () => {
    expect(cantidadConSentido(-5, 'ajuste', 'salida')).toBe('-5');
    expect(cantidadConSentido(-120, 'baja_deterioro', null)).toBe('120');
  });
});

describe('formatearEspera', () => {
  it('escribe los minutos de la base en minutos, horas o dias y horas', () => {
    expect(formatearEspera(1)).toBe('1 minuto');
    expect(formatearEspera(45)).toBe('45 minutos');
    expect(formatearEspera(60)).toBe('1 hora');
    expect(formatearEspera(180)).toBe('3 horas');
    expect(formatearEspera(60 * 24)).toBe('1 día');
    expect(formatearEspera(60 * 24 + 240)).toBe('1 día 4 horas');
    expect(formatearEspera(60 * 50)).toBe('2 días 2 horas');
  });

  // La bandeja se mira sobre todo el mismo dia en que llega la solicitud: una cuenta en horas
  // enteras mostraria "0 horas" durante la primera, que es cuando el aprobador la abre.
  it('no dice cero horas para una solicitud recien llegada', () => {
    expect(formatearEspera(0)).toBe('0 minutos');
    expect(formatearEspera(12)).toBe('12 minutos');
  });

  it('no produce un tiempo negativo aunque reciba un valor imposible', () => {
    expect(formatearEspera(-30)).toBe('0 minutos');
  });
});

describe('efectoDeLaDecision', () => {
  // PRUEBA CENTRAL DEL TEXTO EXPLICATIVO. Lo que se exige es que el parrafo diga lo que la funcion
  // de la base hace de verdad, y eso cambia con el sentido: el ajuste de entrada SUMA. Un texto
  // escrito a mano habria dicho "retira del inventario" en los dos casos.
  it('dice que el ajuste de entrada suma y que el de salida resta', () => {
    const entrada = efectoDeLaDecision(
      solicitud({ tipo: 'ajuste', sentido_efectivo: 'entrada', cantidad: 5 }),
    );
    const salida = efectoDeLaDecision(
      solicitud({ tipo: 'ajuste', sentido_efectivo: 'salida', cantidad: 5 }),
    );
    expect(entrada.alAprobar).toContain('SUMA');
    expect(entrada.alAprobar).not.toContain('RESTA');
    expect(salida.alAprobar).toContain('RESTA');
    expect(salida.alAprobar).not.toContain('SUMA');
  });

  it('advierte que la baja es definitiva y solo se corrige con un ajuste posterior', () => {
    const efecto = efectoDeLaDecision(solicitud({ tipo: 'baja_vencimiento' }));
    expect(efecto.alAprobar).toContain('definitiva');
    expect(efecto.alAprobar).toContain('ajuste posterior');
  });

  it('describe la liberacion como un traslado al almacen general y no como un ajuste', () => {
    const efecto = efectoDeLaDecision(
      solicitud({ tipo: 'liberacion_cuarentena', sentido_efectivo: null }),
    );
    expect(efecto.alAprobar).toContain('traslada');
    expect(efecto.alAprobar).toContain('almacén general');
    // Al rechazar una liberacion el lote SIGUE retenido; al rechazar una baja el lote se LIBERA del
    // tramite. Son dos efectos distintos y el texto no puede decir lo mismo.
    expect(efecto.alRechazar).toContain('permanece retenido');
  });

  it('dice que al rechazar una baja el lote se libera sin afectar la existencia', () => {
    const efecto = efectoDeLaDecision(solicitud({ tipo: 'baja_deterioro' }));
    expect(efecto.alRechazar).toContain('se libera sin afectar la existencia');
    expect(efecto.alRechazar).toContain('Ningún registro se borra');
  });

  // Los dos textos nombran siempre las dos marcas que la regla innegociable 4 exige: el usuario y
  // la fecha y hora del SERVIDOR. Si alguien los reescribiera quitando esa frase, la pantalla
  // dejaria de decirle al aprobador que su decision queda sellada con su nombre.
  it('anuncia que la aprobacion queda con el usuario y la hora del servidor', () => {
    for (const tipo of ['baja_vencimiento', 'ajuste', 'liberacion_cuarentena'] as const) {
      const efecto = efectoDeLaDecision(solicitud({ tipo }));
      expect(efecto.alAprobar).toContain('servidor');
    }
  });
});

describe('mensajeDeLaDecision', () => {
  // PRUEBA DEL DEFECTO QUE LA AUDITORIA ENCONTRO. El aviso de exito de la bandeja decia, para TODA
  // solicitud rechazada, "el lote quedo liberado sin afectar la existencia". Para una liberacion de
  // cuarentena rechazada eso es FALSO -el lote sigue retenido- y contradecia el parrafo que el
  // propio dialogo acababa de mostrar. Derivado del tipo, no puede volver a desalinearse.
  it('distingue el rechazo de una liberacion del de una baja', () => {
    const liberacion = mensajeDeLaDecision(
      { tipo: 'liberacion_cuarentena', consecutivo: 'SL-2026-000002' },
      false,
      'SL-2026-000002',
    );
    const baja = mensajeDeLaDecision(
      { tipo: 'baja_deterioro', consecutivo: 'SB-2026-000022' },
      false,
      'SB-2026-000022',
    );
    expect(liberacion).toContain('permanece retenido en cuarentena');
    expect(liberacion).not.toContain('liberado');
    expect(baja).toContain('liberado del trámite');
    expect(baja).not.toContain('retenido');
  });

  it('nombra el documento generado y el hecho al aprobar', () => {
    const baja = mensajeDeLaDecision(
      { tipo: 'baja_vencimiento', consecutivo: 'SB-1' },
      true,
      'BJ-2026-000004',
    );
    const ajuste = mensajeDeLaDecision(
      { tipo: 'ajuste', consecutivo: 'SA-1' },
      true,
      'AJ-1',
    );
    const liberacion = mensajeDeLaDecision(
      { tipo: 'liberacion_cuarentena', consecutivo: 'SL-1' },
      true,
      'TR-1',
    );
    expect(baja).toContain('BJ-2026-000004');
    expect(baja).toContain('de la baja');
    expect(ajuste).toContain('del ajuste');
    expect(liberacion).toContain('almacén de cuarentena');
  });
});

describe('textoEstadoSolicitud', () => {
  it('nombra a quien decidio, porque es la mitad probatoria del tramite', () => {
    expect(
      textoEstadoSolicitud({ estado: 'aprobada', decisor_nombre: 'S. Cárdenas' }),
    ).toBe('Aprobada por S. Cárdenas');
    expect(
      textoEstadoSolicitud({ estado: 'rechazada', decisor_nombre: 'Administrador' }),
    ).toBe('Rechazada por Administrador');
  });

  it('no inventa un responsable cuando la politica de usuario oculta el nombre', () => {
    expect(textoEstadoSolicitud({ estado: 'aprobada', decisor_nombre: null })).toBe(
      'Aprobada',
    );
  });

  it('dice que la pendiente esta pendiente de aprobacion', () => {
    expect(textoEstadoSolicitud({ estado: 'pendiente', decisor_nombre: null })).toBe(
      'Pendiente de aprobación',
    );
  });
});
