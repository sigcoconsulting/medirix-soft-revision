import { describe, it, expect } from 'vitest';
import {
  diaInstitucional,
  diasEntre,
  esDiaIso,
  partesDeDia,
  sumarDiasADia,
  sumarMesesADia,
  AVISO_SIN_DIA_INSTITUCIONAL,
} from './hoyInstitucional';
import { calcularSemaforo, diasHastaVencimiento } from './semaforo';

// Pruebas del unico lugar de la interfaz donde se calcula que dia es hoy (asunto P42, Paso 15).
//
// EL CASO QUE ESTAS PRUEBAS EXISTEN PARA FIJAR es el de las siete y media de la noche hora de
// Colombia, que es el que el propietario nombro al decidir la correccion. A esa hora la fecha de
// Greenwich YA ES LA DE MANANA -Colombia esta cinco horas al oeste-, de modo que un lote que vence
// manana se declaraba vencido y la pantalla de salidas no lo ofrecia. Durante cinco horas cada
// noche el sistema negaba un despacho que la institucion si puede hacer.
//
// CADA GRUPO LLEVA SU CONTROL POSITIVO, y no es un adorno: una prueba que solo afirma el resultado
// correcto pasa en verde tanto si la correccion esta puesta como si el dato que recibe ya venia bien
// por casualidad. El control reproduce la derivacion EQUIVOCADA sobre el mismo instante y exige que
// de un dia DISTINTO; si algun dia las dos coincidieran, la prueba del caso bueno no estaria
// demostrando nada y el control lo delataria.

// Las siete y media de la noche del 18 de noviembre de 2026 en Colombia. El mismo instante, leido
// en Greenwich, es ya el 19 de noviembre a las 00:30.
const SIETE_Y_MEDIA_DE_LA_NOCHE = '2026-11-18T19:30:00-05:00';
const BOGOTA = 'America/Bogota';

describe('diaInstitucional, el caso de las siete y media de la noche', () => {
  it('a las 19:30 hora de Colombia el dia en la institucion sigue siendo el 18', () => {
    expect(diaInstitucional(SIETE_Y_MEDIA_DE_LA_NOCHE, BOGOTA)).toBe('2026-11-18');
  });

  it('control positivo: la derivacion en Greenwich que habia antes daba el 19', () => {
    // Esta es, literalmente, la expresion que vivia en src/api/salida.ts. Se conserva aqui -y solo
    // aqui- para demostrar que el defecto era real y que la correccion cambia el resultado.
    const comoAntes = new Date(SIETE_Y_MEDIA_DE_LA_NOCHE).toISOString().slice(0, 10);
    expect(comoAntes).toBe('2026-11-19');
    expect(comoAntes).not.toBe(diaInstitucional(SIETE_Y_MEDIA_DE_LA_NOCHE, BOGOTA));
  });

  it('un lote que vence el 19 NO esta vencido a las 19:30 del 18 hora de Colombia', () => {
    const hoy = diaInstitucional(SIETE_Y_MEDIA_DE_LA_NOCHE, BOGOTA);
    expect(calcularSemaforo('2026-11-19', hoy, 6, 3)).toBe('critico');
    expect(diasHastaVencimiento('2026-11-19', hoy)).toBe(1);
  });

  it('control positivo: con el dia de Greenwich ese mismo lote se declaraba vencido', () => {
    const comoAntes = new Date(SIETE_Y_MEDIA_DE_LA_NOCHE).toISOString().slice(0, 10);
    expect(calcularSemaforo('2026-11-19', comoAntes, 6, 3)).toBe('vencido');
  });

  it('a las 19:30 del 18 el lote que vence el 18 si esta vencido', () => {
    // El sobrebloqueo se corrige sin abrir nada: el lote que vence HOY sigue bloqueado (R3).
    const hoy = diaInstitucional(SIETE_Y_MEDIA_DE_LA_NOCHE, BOGOTA);
    expect(calcularSemaforo('2026-11-18', hoy, 6, 3)).toBe('vencido');
  });
});

describe('diaInstitucional, la zona manda y el equipo no', () => {
  it('el mismo instante da dias distintos en zonas distintas', () => {
    // Es la razon por la que la zona es un parametro de la institucion y no una constante del
    // codigo: a esa hora, en Bogota es el 18 y en Madrid ya es el 19.
    expect(diaInstitucional(SIETE_Y_MEDIA_DE_LA_NOCHE, BOGOTA)).toBe('2026-11-18');
    expect(diaInstitucional(SIETE_Y_MEDIA_DE_LA_NOCHE, 'Europe/Madrid')).toBe(
      '2026-11-19',
    );
  });

  it('resuelve igual una marca escrita en Greenwich y una escrita con desplazamiento', () => {
    // 2026-11-19T00:30:00Z es el MISMO instante que 2026-11-18T19:30:00-05:00. El dia en la
    // institucion no depende de como venga escrita la marca, solo del instante y de la zona.
    expect(diaInstitucional('2026-11-19T00:30:00Z', BOGOTA)).toBe('2026-11-18');
  });

  it('no inventa un dia cuando falta la hora del servidor', () => {
    expect(diaInstitucional(null, BOGOTA)).toBeNull();
    expect(diaInstitucional('', BOGOTA)).toBeNull();
  });

  it('no inventa un dia cuando falta la zona de la institucion', () => {
    // Es la decision deliberada: antes que caer al reloj del equipo -que es el defecto- se devuelve
    // nulo y la pantalla no afirma ningun estado de vencimiento.
    expect(diaInstitucional(SIETE_Y_MEDIA_DE_LA_NOCHE, null)).toBeNull();
    expect(diaInstitucional(SIETE_Y_MEDIA_DE_LA_NOCHE, '')).toBeNull();
  });

  it('no inventa un dia con una zona que el motor no reconoce', () => {
    expect(diaInstitucional(SIETE_Y_MEDIA_DE_LA_NOCHE, 'Marte/Olympus')).toBeNull();
  });

  it('no inventa un dia con una marca de tiempo que no es una fecha', () => {
    expect(diaInstitucional('ayer por la tarde', BOGOTA)).toBeNull();
  });

  it('rellena con ceros el mes y el dia de un solo digito', () => {
    expect(diaInstitucional('2027-01-05T10:00:00-05:00', BOGOTA)).toBe('2027-01-05');
  });
});

describe('cuando no se sabe que dia es hoy, la escala no afirma nada', () => {
  it('sin dia institucional el estado es sin-vencimiento, no vencido', () => {
    // Ocultar o bloquear sin saber es peor que no decir nada: la barrera real es la base.
    expect(calcularSemaforo('2020-01-01', null, 6, 3)).toBe('sin-vencimiento');
    expect(calcularSemaforo('2020-01-01', '', 6, 3)).toBe('sin-vencimiento');
    expect(diasHastaVencimiento('2020-01-01', null)).toBeNull();
  });

  it('y la pantalla tiene un texto comun para decirlo', () => {
    expect(AVISO_SIN_DIA_INSTITUCIONAL).toContain('fecha de hoy en la institución');
    expect(AVISO_SIN_DIA_INSTITUCIONAL).toContain('zona horaria');
  });

  it('una marca de tiempo completa ya no sirve como dia: se recorta a su dia', () => {
    // La escala acepta un valor con hora pegada recortandolo, SIN construir ninguna fecha y por
    // tanto sin tocar ninguna zona. Lo que no hace es derivar el dia de esa hora.
    expect(calcularSemaforo('2027-06-20T23:00:00Z', '2026-10-20', 6, 3)).toBe('vigente');
  });
});

describe('aritmetica de dias, sin reloj de por medio', () => {
  it('reconoce la forma de un dia de calendario', () => {
    expect(esDiaIso('2026-11-18')).toBe(true);
    expect(esDiaIso('2026-11-18T10:00:00Z')).toBe(false);
    expect(esDiaIso('18/11/2026')).toBe(false);
    expect(esDiaIso(null)).toBe(false);
  });

  it('descompone un dia en sus componentes', () => {
    expect(partesDeDia('2026-11-18')).toEqual({ anio: 2026, mes: 11, dia: 18 });
    expect(partesDeDia('no es un dia')).toBeNull();
  });

  it('cuenta los dias entre dos dias, con signo', () => {
    expect(diasEntre('2026-11-18', '2026-11-28')).toBe(10);
    expect(diasEntre('2026-11-28', '2026-11-18')).toBe(-10);
    expect(diasEntre('2026-11-18', '2026-11-18')).toBe(0);
  });

  it('cuenta bien a traves de un cambio de ano y de un ano bisiesto', () => {
    expect(diasEntre('2026-12-31', '2027-01-01')).toBe(1);
    expect(diasEntre('2028-02-28', '2028-03-01')).toBe(2);
  });

  it('suma meses conservando el dia del mes', () => {
    expect(sumarMesesADia('2026-10-20', 6)).toBe('2027-04-20');
    expect(sumarMesesADia('2026-10-20', 3)).toBe('2027-01-20');
  });

  it('suma meses desbordando cuando el mes destino no tiene ese dia', () => {
    // Es el mismo comportamiento que tenia setMonth en la version anterior de la escala, de modo
    // que la regla de limites de R17 no cambio con esta correccion.
    expect(sumarMesesADia('2027-01-31', 1)).toBe('2027-03-03');
  });

  it('no opera sobre algo que no es un dia', () => {
    expect(sumarMesesADia('2026-10', 1)).toBeNull();
    expect(diasEntre('2026-10', '2026-11-01')).toBeNull();
  });
});

// Suma y resta de dias a un dia de calendario (Paso 17A). La usa el tablero para proponer el
// periodo por omision. Lo que importa es que cruce los bordes de mes y de ano sin desfase y que la
// aritmetica sea en UTC, de modo que el resultado no dependa de la zona del equipo.
describe('sumarDiasADia', () => {
  it('suma dentro del mismo mes', () => {
    expect(sumarDiasADia('2026-10-01', 15)).toBe('2026-10-16');
  });

  it('resta cruzando el inicio del mes', () => {
    expect(sumarDiasADia('2026-10-05', -10)).toBe('2026-09-25');
  });

  it('resta noventa dias cruzando dos meses', () => {
    expect(sumarDiasADia('2026-10-16', -89)).toBe('2026-07-19');
  });

  it('cruza el fin de ano', () => {
    expect(sumarDiasADia('2027-01-02', -5)).toBe('2026-12-28');
  });

  it('respeta el ano bisiesto', () => {
    expect(sumarDiasADia('2028-02-28', 1)).toBe('2028-02-29');
    expect(sumarDiasADia('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('con cero devuelve el mismo dia', () => {
    expect(sumarDiasADia('2026-10-16', 0)).toBe('2026-10-16');
  });

  it('devuelve nulo si el dia de partida no es un dia', () => {
    expect(sumarDiasADia('no es un dia', 1)).toBeNull();
  });
});
