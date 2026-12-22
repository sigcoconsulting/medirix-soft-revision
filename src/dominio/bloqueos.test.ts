import { describe, expect, it } from 'vitest';
import {
  AVISO_BLOQUEOS_NO_VERIFICADOS,
  claveBalde,
  estaBloqueado,
  lotesSinBloqueo,
  tipoQueBloquea,
  type MapaBloqueos,
} from './bloqueos';
import { motivoDelBloqueo } from './solicitudes';

// Pruebas de la decision de que lotes puede ofrecer una pantalla (Paso 14, M09).
//
// QUE SE VIGILA, Y POR QUE IMPORTA. El propietario confirmo dos veces, en el recorrido manual del
// cierre, que un lote con solicitud de baja pendiente se ofrecia como disponible en la pantalla de
// salidas cuando la solicitud la habia creado OTRO usuario, y que no figuraba entre los lotes
// bloqueados. La barrera de la base nunca fallo -rechazaba al grabar con MDBLQ- pero ofrecer una
// operacion condenada va contra el numeral 17 de CLAUDE.md y le hace perder el trabajo al operario.
//
// LA CAUSA ERA LA FUENTE DEL DATO, no esta decision: las pantallas deducian el bloqueo leyendo
// solicitud_aprobacion, y la politica de esa tabla deja ver a cada usuario UNICAMENTE sus propias
// solicitudes. Lo que esa parte corrige se demuestra contra la base en la prueba M09-31 del banco,
// que comprueba que el auxiliar SI ve los baldes bloqueados por solicitudes del lider y del
// superadministrador, acotados a sus almacenes y sin poder leer las solicitudes. Lo que estas
// pruebas cubren es la otra mitad: que con esa respuesta en la mano, la pantalla no ofrezca el lote
// y lo reporte con su motivo.
//
// EL MAPA DE ENTRADA ES, LITERALMENTE, LO QUE DEVUELVE LA BASE: un balde por clave, con el tipo del
// tramite que lo bloquea. Que la solicitud sea propia o ajena no aparece en el mapa, y es el punto:
// desde que el dato lo da la base, la pantalla ya no puede distinguirlas ni, por tanto, tratarlas
// distinto.

const ALMACEN = '01';

// Un lote bloqueado por una solicitud de OTRA persona llega en el mapa igual que uno propio.
const mapaConBloqueoAjeno: MapaBloqueos = new Map([
  [claveBalde('PR-000088', 'DEMO-A2', ALMACEN), 'baja_deterioro'],
]);

const lotesDelAlmacen = [
  { producto_codigo: 'PR-000088', lote: 'DEMO-A1', saldo: 200 },
  { producto_codigo: 'PR-000088', lote: 'DEMO-A2', saldo: 150 },
  { producto_codigo: 'PR-000347', lote: 'DEMO-D1', saldo: 1138 },
];

describe('estaBloqueado', () => {
  it('reconoce el balde bloqueado por una solicitud ajena', () => {
    expect(estaBloqueado(mapaConBloqueoAjeno, 'PR-000088', 'DEMO-A2', ALMACEN)).toBe(
      true,
    );
  });

  // EL BLOQUEO ES POR BALDE, no por lote: el mismo lote en otro almacen sigue disponible, igual que
  // en la base, donde lote_bloqueado_por_solicitud compara producto, lote Y almacen.
  it('no alcanza al mismo lote en otro almacen', () => {
    expect(estaBloqueado(mapaConBloqueoAjeno, 'PR-000088', 'DEMO-A2', '02')).toBe(false);
  });

  it('no alcanza a otro lote del mismo producto', () => {
    expect(estaBloqueado(mapaConBloqueoAjeno, 'PR-000088', 'DEMO-A1', ALMACEN)).toBe(
      false,
    );
  });

  it('distingue el lote nulo del lote vacio, como la clave de la base', () => {
    const mapa: MapaBloqueos = new Map([
      [claveBalde('PR-000088', null, ALMACEN), 'ajuste'],
    ]);
    expect(estaBloqueado(mapa, 'PR-000088', null, ALMACEN)).toBe(true);
    expect(estaBloqueado(mapa, 'PR-000088', 'DEMO-A1', ALMACEN)).toBe(false);
  });

  // MIENTRAS LA CONSULTA NO RESPONDA NO SE OCULTA NADA. Ocultar lotes sin saber si estan bloqueados
  // dejaria al operario sin entender por que falta un lote que si puede usar, y la barrera real
  // sigue siendo la base. Es la misma decision que se tomo con los parametros que no se pudieron
  // leer: no afirmar lo que no se sabe.
  it('con el mapa sin responder no afirma bloqueo', () => {
    expect(estaBloqueado(undefined, 'PR-000088', 'DEMO-A2', ALMACEN)).toBe(false);
    expect(estaBloqueado(null, 'PR-000088', 'DEMO-A2', ALMACEN)).toBe(false);
  });
});

describe('lotesSinBloqueo', () => {
  // ESTA ES LA PRUEBA CENTRAL DEL DEFECTO. El lote con tramite ajeno NO se ofrece, y los demas si.
  it('no ofrece el lote bloqueado por una solicitud ajena y si ofrece los demas', () => {
    const ofrecidos = lotesSinBloqueo(lotesDelAlmacen, ALMACEN, mapaConBloqueoAjeno);
    expect(ofrecidos.map((l) => l.lote)).toEqual(['DEMO-A1', 'DEMO-D1']);
    expect(ofrecidos.map((l) => l.lote)).not.toContain('DEMO-A2');
  });

  it('ofrece el lote cuando el bloqueo es de otro almacen', () => {
    const ofrecidos = lotesSinBloqueo(lotesDelAlmacen, '02', mapaConBloqueoAjeno);
    expect(ofrecidos).toHaveLength(3);
  });

  it('con el mapa sin responder ofrece todo, y no esconde nada por si acaso', () => {
    expect(lotesSinBloqueo(lotesDelAlmacen, ALMACEN, undefined)).toHaveLength(3);
  });

  it('no altera la lista recibida', () => {
    const copia = [...lotesDelAlmacen];
    lotesSinBloqueo(lotesDelAlmacen, ALMACEN, mapaConBloqueoAjeno);
    expect(lotesDelAlmacen).toEqual(copia);
  });
});

describe('el motivo con el que figura entre los bloqueados', () => {
  // La otra mitad del numeral 17: el lote no solo se deja de ofrecer, tambien figura con su motivo.
  it('nombra el tramite que bloquea', () => {
    const tipo = tipoQueBloquea(mapaConBloqueoAjeno, 'PR-000088', 'DEMO-A2', ALMACEN);
    expect(tipo).toBe('baja_deterioro');
    expect(motivoDelBloqueo(tipo)).toBe('Baja por deterioro pendiente de aprobación');
  });

  it('cuando la base no pudo resolver el tipo, dice que hay un tramite en curso sin calificarlo', () => {
    const mapa: MapaBloqueos = new Map([
      [claveBalde('PR-000088', 'DEMO-A2', ALMACEN), null],
    ]);
    // Bloqueado, pero sin tipo: las dos cosas a la vez, que es lo que la funcion de la base admite.
    expect(estaBloqueado(mapa, 'PR-000088', 'DEMO-A2', ALMACEN)).toBe(true);
    expect(motivoDelBloqueo(tipoQueBloquea(mapa, 'PR-000088', 'DEMO-A2', ALMACEN))).toBe(
      'Trámite de aprobación en curso, pendiente de decisión',
    );
  });

  it('nombra tambien el ajuste y la liberacion de cuarentena', () => {
    expect(motivoDelBloqueo('ajuste')).toBe(
      'Ajuste de inventario pendiente de aprobación',
    );
    expect(motivoDelBloqueo('liberacion_cuarentena')).toBe(
      'Liberación de cuarentena pendiente de aprobación',
    );
  });
});

// EL TEXTO COMUN DEL AVISO DE BLOQUEO NO VERIFICADO.
//
// POR QUE EXISTE ESE AVISO. La auditoria de barreras de este lote senalo que un mapa nulo cubre dos
// situaciones distintas: la consulta en camino, que dura un instante, y la consulta FALLIDA, que dura
// toda la sesion y devuelve a la pantalla al comportamiento del defecto -ofrecer lotes bloqueados-
// sin nada que lo explique. El filtro no cambia, porque ocultar sin saber es peor; lo que cambia es
// que la pantalla lo dice. Aqui se fija QUE dice; que las cuatro pantallas lo muestren lo vigila
// scripts/verificar-aviso-bloqueos.mjs, que lee los archivos, porque montar cada pantalla completa
// con su consulta fallando no esta al alcance de esta prueba.
describe('aviso cuando el bloqueo no se pudo verificar', () => {
  it('no afirma disponibilidad, no culpa al operario y dice que hacer', () => {
    expect(AVISO_BLOQUEOS_NO_VERIFICADOS).toContain('No se pudo consultar');
    expect(AVISO_BLOQUEOS_NO_VERIFICADOS).toContain('puede incluir alguno bloqueado');
    expect(AVISO_BLOQUEOS_NO_VERIFICADOS).toContain('Vuelva a cargar la página');
    // No promete que la operacion vaya a funcionar: la barrera sigue siendo la base.
    expect(AVISO_BLOQUEOS_NO_VERIFICADOS).toContain('la base rechaza la operación');
  });
});
