import { describe, it, expect } from 'vitest';
import type { LineaToma, TomaListado } from '../../api/toma';
import { claveBalde, type MapaBloqueos } from '../../dominio/bloqueos';
import {
  META_CLASIFICACION,
  metaDeLinea,
  advertenciasDeAjuste,
  notaDeUnidadesPorAjustar,
  textoDiferencia,
  colorDiferencia,
  textoAvance,
  obstaculosParaGrabar,
  EFECTO_AL_GRABAR,
  POR_QUE_SIN_APROBACION_DUAL,
} from './clasificacion';

// Pruebas de las decisiones de presentacion de la toma de inventario fisico (Paso 15, M10).
//
// LO QUE NO SE PRUEBA AQUI, PORQUE NO SE DECIDE AQUI: la clasificacion de cada linea, la diferencia
// contra la fotografia y la marca de «linea desactualizada». Esas las resuelve la base
// (vw_toma_inventario_linea) y las demuestran las pruebas M10 del banco invocando la base
// directamente. Aqui se prueba lo que la pantalla hace CON esas respuestas: como las nombra y cuando
// deja de ofrecer el grabado.

const TOMA_BASE: TomaListado = {
  id: 7,
  almacen_codigo: '01',
  almacen_nombre: 'Almacén central',
  almacen_tipo: 'general',
  nombre: null,
  estado: 'en_conteo',
  fecha_inicio: '2026-11-18T07:30:00-05:00',
  fecha_cierre: null,
  responsable_id: 'u-1',
  responsable_nombre: 'Andrés Torres',
  grabada_por: null,
  grabada_por_nombre: null,
  cancelada_en: null,
  cancelada_por: null,
  cancelada_por_nombre: null,
  motivo_cancelacion: null,
  marca_kardex: 1200,
  documento_consecutivo: null,
  lineas_total: 10,
  lineas_pendientes: 0,
  lineas_sin_diferencia: 8,
  lineas_faltante: 1,
  lineas_sobrante: 1,
  lineas_desactualizadas: 0,
  lineas_ajuste_distinto: 0,
  unidades_netas: -2,
  unidades_ajuste: -2,
};

function toma(parcial: Partial<TomaListado> = {}): TomaListado {
  return { ...TOMA_BASE, ...parcial };
}

function linea(parcial: Partial<LineaToma> = {}): LineaToma {
  return {
    id: 1,
    toma_id: 7,
    almacen_codigo: '01',
    toma_estado: 'en_conteo',
    producto_codigo: 'PR-000088',
    producto_descripcion: 'Acetaminofén 500 mg tableta',
    categoria: 'medicamento',
    unidad_base: 'tableta',
    lote: 'DEMO-A1',
    fecha_vencimiento: '2028-06-30',
    saldo_teorico: 200,
    conteo_fisico: 200,
    diferencia: null,
    ajuste_aplicado: null,
    contado_por: 'u-2',
    contado_por_nombre: 'Auxiliar de prueba',
    contado_en: '2026-11-18T08:00:00-05:00',
    marca_kardex_linea: 1200,
    saldo_actual: 200,
    diferencia_calculada: 0,
    clasificacion: 'sin_diferencia',
    ajuste_previsto: 0,
    ajuste_difiere: false,
    desactualizada: false,
    ...parcial,
  };
}

describe('como se nombra cada clasificacion', () => {
  it('cada clasificacion lleva su palabra, no solo un color', () => {
    // Regla R17 y numeral 21: el estado nunca se comunica solo con color.
    for (const meta of Object.values(META_CLASIFICACION)) {
      expect(meta.etiqueta.trim().length).toBeGreaterThan(0);
    }
  });

  it('la etiqueta de faltante y sobrante dice que va a generar ajuste', () => {
    // Es lo que el operario necesita saber antes de grabar, y es lo que la maqueta escribe.
    //
    // MANTENIMIENTO DEL 2026-11-20: la afirmacion no cambia, cambia DONDE se comprueba. El anuncio
    // del ajuste dejo de vivir en el mapa de palabras y lo compone metaDeLinea a partir del ajuste
    // previsto, porque atado a la clasificacion afirmaba un ajuste que podia ser cero. La prueba
    // ejercita el caso normal: faltante y sobrante con un ajuste real.
    expect(
      metaDeLinea(linea({ clasificacion: 'faltante', ajuste_previsto: -3 })).etiqueta,
    ).toContain('genera ajuste');
    expect(
      metaDeLinea(linea({ clasificacion: 'sobrante', ajuste_previsto: 5 })).etiqueta,
    ).toContain('genera ajuste');
  });

  it('ninguna palabra del mapa promete por si misma un ajuste', () => {
    // MANTENIMIENTO DEL 2026-11-20. El titulo anterior era «sin diferencia y pendiente NO prometen
    // ajuste», y la auditoria de interfaz senalo con razon que contradecia el comportamiento nuevo:
    // metaDeLinea SI anuncia ajuste en una linea «sin diferencia» cuyo ajuste real no es cero, y debe
    // hacerlo. Lo que estas dos afirmaciones vigilan -y se conservan intactas- es que la promesa del
    // ajuste no viva en el MAPA de palabras, que es donde estaba el defecto: ninguna palabra del mapa
    // la lleva, de modo que la unica que puede prometer un ajuste es metaDeLinea, mirando la cifra.
    // El comportamiento con cada combinacion se prueba en el bloque de abajo.
    expect(META_CLASIFICACION.sin_diferencia.etiqueta).not.toContain('ajuste');
    expect(META_CLASIFICACION.pendiente.etiqueta).not.toContain('ajuste');
    expect(META_CLASIFICACION.faltante.etiqueta).not.toContain('ajuste');
    expect(META_CLASIFICACION.sobrante.etiqueta).not.toContain('ajuste');
  });

  it('distingue pendiente de conteo de las demas', () => {
    expect(META_CLASIFICACION.pendiente.etiqueta).toBe('Pendiente de conteo');
  });

  // ===============================================================================================
  // LA ETIQUETA NO PUEDE AFIRMAR UN AJUSTE QUE NO VA A OCURRIR, NI OCULTAR UNO QUE SI
  // ===============================================================================================
  // Defecto que el propietario encontro en el recorrido manual del Paso 15 y que es de la familia
  // del asunto P35: la pantalla afirmaba un hecho falso. La clasificacion se mide contra la
  // FOTOGRAFIA y el ajuste contra el SALDO VIGENTE; cuando se separan, la etiqueta heredada de la
  // clasificacion miente en uno de los dos sentidos.
  describe('el anuncio del ajuste se deriva del ajuste contra el saldo vigente', () => {
    it('EL CASO EXACTO DEL RECORRIDO MANUAL: faltante contra la fotografia con ajuste cero no promete ajuste', () => {
      // Fotografia 30, una salida de 10 durante la toma deja el saldo del sistema en 20, el operario
      // recuenta 20. La diferencia contra la fotografia es -10 y el ajuste real es 0: el grabado no
      // va a mover nada. La etiqueta decia «Faltante, genera ajuste».
      const l = linea({
        lote: 'DEMO-PROX1',
        saldo_teorico: 30,
        conteo_fisico: 20,
        saldo_actual: 20,
        diferencia_calculada: -10,
        clasificacion: 'faltante',
        ajuste_previsto: 0,
        ajuste_difiere: true,
      });
      const meta = metaDeLinea(l);
      expect(meta.etiqueta).toBe('Faltante');
      expect(meta.etiqueta).not.toContain('genera ajuste');
      // La palabra de la clasificacion SE CONSERVA, porque es la que pide el criterio 1 de la ficha:
      // el operario conto diez unidades menos de las que la fotografia decia y eso debe seguir
      // visible. Lo que se corrige es la promesa del ajuste, no la clasificacion.
      expect(meta.etiqueta).toContain('Faltante');
    });

    it('y en el sentido contrario: sin diferencia contra la fotografia con ajuste real SI lo anuncia', () => {
      // El estante coincide con la fotografia, pero el saldo del sistema se movio durante la toma:
      // el grabado SI va a escribir un movimiento. Una etiqueta que dijera solo «Sin diferencia»
      // ocultaria un ajuste que ocurre.
      const l = linea({
        saldo_teorico: 100,
        conteo_fisico: 100,
        saldo_actual: 85,
        diferencia_calculada: 0,
        clasificacion: 'sin_diferencia',
        ajuste_previsto: 15,
        ajuste_difiere: true,
      });
      const meta = metaDeLinea(l);
      expect(meta.etiqueta).toContain('Sin diferencia');
      expect(meta.etiqueta).toContain('genera ajuste');
      // Y el color deja de ser el gris neutro de «sin diferencia», que contradiria el anuncio.
      expect(meta.color).toBe('amarillo');
    });

    it('una linea pendiente de conteo no anuncia nada, aunque llegue con ajuste nulo', () => {
      const meta = metaDeLinea(
        linea({
          conteo_fisico: null,
          diferencia_calculada: null,
          clasificacion: 'pendiente',
          ajuste_previsto: null,
        }),
      );
      expect(meta.etiqueta).toBe('Pendiente de conteo');
      expect(meta.etiqueta).not.toContain('ajuste');
    });

    it('el caso normal no cambia: faltante con ajuste igual a la diferencia anuncia el ajuste y conserva su color', () => {
      // Control positivo: mientras nada se mueva durante la toma, la etiqueta es la de siempre.
      const meta = metaDeLinea(
        linea({
          saldo_teorico: 50,
          conteo_fisico: 45,
          saldo_actual: 50,
          diferencia_calculada: -5,
          clasificacion: 'faltante',
          ajuste_previsto: -5,
          ajuste_difiere: false,
        }),
      );
      expect(meta.etiqueta).toBe('Faltante, genera ajuste');
      expect(meta.color).toBe('rojo');
    });

    it('un sobrante cuyo ajuste resulta cero tampoco lo promete', () => {
      const meta = metaDeLinea(
        linea({
          saldo_teorico: 40,
          conteo_fisico: 55,
          saldo_actual: 55,
          diferencia_calculada: 15,
          clasificacion: 'sobrante',
          ajuste_previsto: 0,
          ajuste_difiere: true,
        }),
      );
      expect(meta.etiqueta).toBe('Sobrante');
      expect(meta.color).toBe('amarillo');
    });
  });

  // ===============================================================================================
  // LA ACLARACION DE LA FILA «UNIDADES QUE SE VAN A AJUSTAR»
  // ===============================================================================================
  describe('notaDeUnidadesPorAjustar', () => {
    it('no dice nada cuando las dos cifras coinciden', () => {
      expect(
        notaDeUnidadesPorAjustar(toma({ unidades_netas: -2, unidades_ajuste: -2 }), []),
      ).toBeNull();
    });

    it('cuando ninguna linea tiene ajuste, dice que el grabado no va a mover nada', () => {
      // Es el resumen del caso del recorrido manual: contadas -10, por ajustar 0, y la unica linea
      // con diferencia tiene ajuste cero.
      const nota = notaDeUnidadesPorAjustar(
        toma({ unidades_netas: -10, unidades_ajuste: 0 }),
        [
          linea({
            clasificacion: 'faltante',
            diferencia_calculada: -10,
            ajuste_previsto: 0,
          }),
        ],
      );
      expect(nota).not.toBeNull();
      expect(nota).toContain('no va a mover ninguna existencia');
      expect(nota).toContain('kardex');
    });

    // =============================================================================================
    // EL AGREGADO NO DETERMINA LO QUE LA BASE ESCRIBE, Y ESTA PRUEBA EXISTE PORQUE FALTABA
    // =============================================================================================
    // La delato la auditoria de interfaz del 2026-11-20: la primera version de esta funcion decidia
    // con «unidades_ajuste === 0» que el grabado no movia nada, y esa cifra es la SUMA CON SIGNO de
    // los ajustes. Dos lineas con +5 y -5 suman cero y la base escribe DOS movimientos, porque omite
    // la linea cuyo PROPIO ajuste es cero y nunca por el total. La prueba anterior no lo veia porque
    // ejercitaba una sola linea: el agregado y la linea coincidian y el defecto quedaba invisible.
    it('con dos lineas que se compensan, el total es cero pero NO dice que no se mueve nada', () => {
      const nota = notaDeUnidadesPorAjustar(
        toma({ unidades_netas: -10, unidades_ajuste: 0, lineas_total: 2 }),
        [
          linea({ lote: 'A', clasificacion: 'sobrante', ajuste_previsto: 5 }),
          linea({ id: 2, lote: 'B', clasificacion: 'faltante', ajuste_previsto: -5 }),
        ],
      );
      expect(nota).not.toBeNull();
      // La afirmacion central: no puede decir que no se mueve nada, porque se mueven dos lineas.
      expect(nota).not.toContain('no va a mover ninguna existencia');
      expect(nota).toContain('se compensan');
      expect(nota).toContain('2 línea(s)');
      expect(nota).toContain('línea por línea');
    });

    it('cuando las dos cifras difieren y el ajuste no es cero, explica contra que se mide cada una', () => {
      const nota = notaDeUnidadesPorAjustar(
        toma({ unidades_netas: -10, unidades_ajuste: -4 }),
        [linea({ clasificacion: 'faltante', ajuste_previsto: -4 })],
      );
      expect(nota).not.toBeNull();
      expect(nota).toContain('fotografía');
      expect(nota).toContain('saldo que el sistema tiene ahora');
      expect(nota).toContain('1 línea(s)');
    });
  });

  // =================================================================================================
  // EL TEXTO DE «EFECTO AL GRABAR» NO PUEDE ENUMERAR MAL LOS CASOS
  // =================================================================================================
  describe('EFECTO_AL_GRABAR y la regla del ajuste', () => {
    it('declara que el ajuste se mide contra el saldo al grabar y no contra la fotografia', () => {
      // La auditoria de interfaz delato la version intermedia de este texto, que enumeraba casos y
      // afirmaba que una linea sin diferencia contra la fotografia tiene ajuste cero. Es falso, y
      // contradecia a la etiqueta «Sin diferencia, genera ajuste» de la misma pantalla.
      expect(EFECTO_AL_GRABAR).toContain(
        'contra el saldo que el sistema tiene al grabar',
      );
      expect(EFECTO_AL_GRABAR).not.toContain('son tanto las que no tienen diferencia');
    });

    it('admite los dos sentidos: con diferencia sin mover, y sin diferencia moviendo', () => {
      expect(EFECTO_AL_GRABAR).toContain('puede tener diferencia');
      expect(EFECTO_AL_GRABAR).toContain('puede no tenerla y sí moverlo');
    });
  });
});

describe('textoDiferencia', () => {
  it('el sobrante lleva signo mas explicito', () => {
    expect(textoDiferencia(5)).toBe('+5');
  });

  it('el faltante lleva su menos', () => {
    expect(textoDiferencia(-3)).toBe('-3');
  });

  it('el cero se escribe sin signo', () => {
    expect(textoDiferencia(0)).toBe('0');
  });

  it('una linea sin contar muestra una raya y NO un cero', () => {
    // Es la distincion que sostiene todo el modulo: cero es un conteo valido («conté y no había
    // nada») y nulo es «todavía no lo he contado». Mostrar cero donde no hay conteo haria creer que
    // el estante se reviso y estaba vacio.
    expect(textoDiferencia(null)).toBe('—');
  });
});

describe('colorDiferencia', () => {
  it('el faltante va en rojo y el sobrante en ambar', () => {
    expect(colorDiferencia(-3)).toBe('rojo');
    expect(colorDiferencia(5)).toBe('amarillo');
  });

  it('el cero y la linea sin contar van en gris', () => {
    expect(colorDiferencia(0)).toBe('gris');
    expect(colorDiferencia(null)).toBe('gris');
  });
});

describe('textoAvance', () => {
  it('cuenta las lineas contadas sobre el total con su porcentaje', () => {
    expect(textoAvance(toma({ lineas_total: 196, lineas_pendientes: 42 }))).toBe(
      '154 de 196, 79 %',
    );
  });

  it('con todo contado dice el cien por ciento', () => {
    expect(textoAvance(toma({ lineas_total: 10, lineas_pendientes: 0 }))).toBe(
      '10 de 10, 100 %',
    );
  });

  it('con cero lineas no afirma un porcentaje que no existe', () => {
    expect(textoAvance(toma({ lineas_total: 0, lineas_pendientes: 0 }))).toBe(
      'Sin líneas por contar',
    );
  });
});

describe('obstaculosParaGrabar, los cuatro rechazos anticipados', () => {
  it('sin obstaculos no reporta ninguno', () => {
    expect(obstaculosParaGrabar(toma(), [linea()], new Map())).toEqual([]);
  });

  it('una toma sin lineas es el unico obstaculo que se reporta', () => {
    // Se devuelve solo ese: los demas no significan nada sobre una toma vacia, y una lista de cuatro
    // motivos para un caso que tiene uno solo confunde mas que ayuda.
    const motivos = obstaculosParaGrabar(
      toma({
        lineas_total: 0,
        lineas_sin_diferencia: 0,
        lineas_faltante: 0,
        lineas_sobrante: 0,
      }),
      [],
      new Map(),
    );
    expect(motivos).toHaveLength(1);
    expect(motivos[0]).toContain('no tiene ninguna línea');
  });

  it('las lineas pendientes impiden grabar y el aviso dice cuantas son', () => {
    const motivos = obstaculosParaGrabar(
      toma({ lineas_pendientes: 3, lineas_total: 10 }),
      [linea()],
      new Map(),
    );
    expect(motivos.join(' ')).toContain('3 de 10');
  });

  it('el aviso de pendientes recuerda que cero es un conteo valido', () => {
    // Sin esa frase, el operario con un estante vacio no sabe que hacer: la pantalla le pide contar
    // y el no tiene nada que contar.
    const motivos = obstaculosParaGrabar(
      toma({ lineas_pendientes: 1 }),
      [linea()],
      new Map(),
    );
    expect(motivos.join(' ')).toContain('registre cero');
  });

  it('las lineas desactualizadas impiden grabar y piden reconteo', () => {
    const motivos = obstaculosParaGrabar(
      toma({ lineas_desactualizadas: 2 }),
      [linea()],
      new Map(),
    );
    expect(motivos.join(' ')).toContain('exigen reconteo');
  });

  it('un balde con tramite pendiente impide grabar, y el aviso nombra el lote', () => {
    const mapa: MapaBloqueos = new Map([
      [claveBalde('PR-000088', 'DEMO-A1', '01'), 'baja_deterioro'],
    ]);
    const motivos = obstaculosParaGrabar(toma(), [linea()], mapa);
    expect(motivos).toHaveLength(1);
    expect(motivos[0]).toContain('DEMO-A1');
    expect(motivos[0]).toContain('Baja por deterioro');
  });

  it('el bloqueo de OTRO balde del almacen no afecta a una linea que no es suya', () => {
    const mapa: MapaBloqueos = new Map([
      [claveBalde('PR-000999', 'OTRO', '01'), 'ajuste'],
    ]);
    expect(obstaculosParaGrabar(toma(), [linea()], mapa)).toEqual([]);
  });

  it('un tramite de tipo desconocido no se inventa: se nombra como tramite en curso', () => {
    // La funcion de la base devuelve el tipo de la solicitud que bloquea hoy; si no pudiera
    // resolverlo, llega nulo. Afirmar un tipo equivocado seria peor que no calificarlo.
    const mapa: MapaBloqueos = new Map([
      [claveBalde('PR-000088', 'DEMO-A1', '01'), null],
    ]);
    const motivos = obstaculosParaGrabar(toma(), [linea()], mapa);
    expect(motivos[0]).toContain('Trámite de aprobación en curso');
  });

  it('el lote nulo del insumo se nombra «sin lote» y no se deja en blanco', () => {
    const mapa: MapaBloqueos = new Map([[claveBalde('PR-000401', null, '01'), 'ajuste']]);
    const motivos = obstaculosParaGrabar(
      toma(),
      [linea({ producto_codigo: 'PR-000401', lote: null })],
      mapa,
    );
    expect(motivos[0]).toContain('sin lote');
  });

  it('un mapa sin responder NO inventa un obstaculo', () => {
    // «No se sabe» no es «bloqueado»: ocultar o impedir sin saber le niega al operario una operacion
    // que quizas si puede hacer, y la barrera real sigue siendo MDBLQ en la base. La pantalla, en
    // cambio, muestra el aviso de que no pudo verificar.
    expect(obstaculosParaGrabar(toma(), [linea()], null)).toEqual([]);
    expect(obstaculosParaGrabar(toma(), [linea()], undefined)).toEqual([]);
  });

  it('acumula los obstaculos cuando hay varios a la vez', () => {
    const mapa: MapaBloqueos = new Map([
      [claveBalde('PR-000088', 'DEMO-A1', '01'), 'ajuste'],
    ]);
    const motivos = obstaculosParaGrabar(
      toma({ lineas_pendientes: 2, lineas_desactualizadas: 1 }),
      [linea()],
      mapa,
    );
    expect(motivos).toHaveLength(3);
  });
});

describe('advertenciasDeAjuste, cuando el ajuste no sera la diferencia contada', () => {
  // ES EL HALLAZGO GRAVE DE LA AUDITORIA DEL PASO 15. La diferencia se mide contra la FOTOGRAFIA y
  // el ajuste contra el SALDO VIGENTE. Un movimiento ocurrido ENTRE la fotografia y el conteo no
  // deja la linea desactualizada -la marca de agua se guarda al contar, de modo que ese movimiento
  // es anterior y MDTOM no lo ve, con razon- pero si cambia el saldo. Sin esta advertencia, el lider
  // aprobaba un ajuste de otra magnitud que la que veia, en el unico modulo cuyos ajustes no pasan
  // por aprobacion dual.
  it('no advierte nada cuando las dos cifras coinciden', () => {
    expect(advertenciasDeAjuste([linea()])).toEqual([]);
  });

  it('advierte nombrando el lote, lo contado, la diferencia y el ajuste real', () => {
    // El caso medido: fotografia 100, entra una recepcion de 734, el operario cuenta 100. La
    // pantalla decia «Sin diferencia» y el grabado iba a escribir una salida de 734.
    const mensajes = advertenciasDeAjuste([
      linea({
        saldo_teorico: 100,
        conteo_fisico: 100,
        diferencia_calculada: 0,
        saldo_actual: 834,
        ajuste_previsto: -734,
        ajuste_difiere: true,
      }),
    ]);
    expect(mensajes).toHaveLength(1);
    expect(mensajes[0]).toContain('DEMO-A1');
    expect(mensajes[0]).toContain('se contaron 100');
    expect(mensajes[0]).toContain('-734');
    expect(mensajes[0]).toContain('El conteo es el correcto');
  });

  it('solo advierte de las lineas afectadas', () => {
    const mensajes = advertenciasDeAjuste([
      linea(),
      linea({ id: 2, lote: 'OTRO', ajuste_previsto: 5, ajuste_difiere: true }),
    ]);
    expect(mensajes).toHaveLength(1);
    expect(mensajes[0]).toContain('OTRO');
  });

  it('una linea sin contar no produce advertencia', () => {
    expect(
      advertenciasDeAjuste([
        linea({ conteo_fisico: null, diferencia_calculada: null, ajuste_previsto: null }),
      ]),
    ).toEqual([]);
  });
});

describe('el texto del bloque de efecto al grabar', () => {
  it('afirma lo que la base hace: el saldo queda igual al conteo', () => {
    // Criterio 3 de la ficha M10. El ajuste se calcula contra el saldo vigente, y por eso el texto
    // puede afirmar «exactamente».
    expect(EFECTO_AL_GRABAR).toContain('exactamente en lo contado');
  });

  it('afirma que las lineas sin diferencia no generan movimiento', () => {
    // Criterio 4 de la ficha M10.
    expect(EFECTO_AL_GRABAR).toContain('no generan ningún movimiento');
  });

  it('explica POR QUE no hay aprobacion dual, no solo que no la hay', () => {
    // Decision D6. Un texto que dijera «no requiere aprobación» sin la razon deja al operario sin
    // entender por que esta operacion es distinta de una baja.
    expect(POR_QUE_SIN_APROBACION_DUAL).toContain('conteo físico firmado es el soporte');
    expect(POR_QUE_SIN_APROBACION_DUAL).toContain('consecutivo propio');
  });

  it('anuncia como se veran los movimientos en el kardex', () => {
    expect(POR_QUE_SIN_APROBACION_DUAL).toContain('ajuste por toma de inventario');
    expect(POR_QUE_SIN_APROBACION_DUAL).toContain('distinguibles de un ajuste aprobado');
  });

  it('ninguno de los dos textos promete una aprobacion que no existe', () => {
    expect(EFECTO_AL_GRABAR).not.toContain('aprobación dual');
    expect(POR_QUE_SIN_APROBACION_DUAL).toContain('no requieren aprobación');
  });
});
