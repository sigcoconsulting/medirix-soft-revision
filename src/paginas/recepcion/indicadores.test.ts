import { describe, it, expect } from 'vitest';
import type { RecepcionListado } from '../../api/recepcion';
import {
  calcularIndicadoresRecepcion,
  pieActasDelMes,
  pieTiempoPedidoARecepcion,
  rotuloActasDelMes,
  pieNoConformidadTecnica,
  conUnDecimal,
} from './indicadores';

// Pruebas de los cuatro indicadores del listado de recepcion (Paso 10, M05).
//
// Dos de ellas estan aqui por un defecto que llego a la pantalla del propietario el 2026-11-02 y
// que no debe poder volver: el indicador de tiempo de pedido a recepcion mostraba "-5,0 d", un
// promedio negativo, porque una de las actas de la ventana tenia fecha de documento anterior a la
// de su orden. Y los dos primeros indicadores marcaban cero junto a una tabla que mostraba el dato,
// porque cuentan el mes en curso mientras el listado no filtra por periodo y nada lo decia.

// Reloj del servidor fijo para todas las pruebas: 15 de noviembre de 2026. Se usa una fecha a mitad
// de mes para que la ventana de noventa dias alcance holgadamente a octubre y septiembre.
// Dia de calendario EN LA INSTITUCION, que es lo que calcularIndicadoresRecepcion recibe desde el
// asunto P42: la marca de tiempo completa que esta constante tenia antes la convertia a dia este
// modulo, con los campos locales del EQUIPO. Es el mismo dia que esa marca tenia en America/Bogota,
// de modo que ninguna afirmacion de este archivo cambia.
const HORA_SERVIDOR = '2026-11-15';

// Acta minima. Cada prueba sobrescribe solo los campos que le interesan, de modo que el resto no
// distrae; ninguna cifra de aqui transporta valor (regla innegociable 9).
function acta(parcial: Partial<RecepcionListado>): RecepcionListado {
  return {
    consecutivo: '2026-REC-000001',
    fecha_documento: '2026-11-10',
    fecha_registro: '2026-11-10T09:00:00-05:00',
    proveedor_id: null,
    proveedor_razon_social: 'Proveedor de prueba',
    numero_factura: 'FV-1',
    numero_remision: null,
    fecha_remision: null,
    orden_pedido_ref: null,
    almacen_destino: 'ALM-01',
    estado: 'cerrada',
    responsable_id: null,
    responsable_nombre: 'Responsable de prueba',
    numero_lineas: 1,
    total_solicitado: 0,
    total_recibido: 0,
    lineas_no_conformes_tecnica: 0,
    lineas_no_conformes_admin: 0,
    no_conformidad: 'ninguna',
    dias_desde_orden: null,
    ...parcial,
  };
}

describe('tiempo de pedido a recepcion: un acta recibida antes de la fecha de su orden', () => {
  it('no arrastra el promedio por debajo de cero: queda excluida, no acotada a cero', () => {
    const cifras = calcularIndicadoresRecepcion(
      [
        acta({ consecutivo: 'A', dias_desde_orden: 4 }),
        acta({ consecutivo: 'B', dias_desde_orden: 6 }),
        // Esta es la que producia el promedio negativo que vio el propietario.
        acta({ consecutivo: 'C', dias_desde_orden: -5 }),
      ],
      HORA_SERVIDOR,
    );

    // Promedio de las dos medibles, (4 + 6) / 2. Si la de menos cinco participara, el promedio
    // seria 1,67; si se acotara a cero, seria 3,33. Ninguno de los dos describe lo ocurrido.
    expect(cifras.promedioDias).toBe(5);
    expect(cifras.actasMedibles).toBe(2);
    expect(cifras.anterioresALaOrden).toBe(1);
    expect(cifras.promedioDias).toBeGreaterThanOrEqual(0);
  });

  it('nunca produce un promedio negativo, aunque todas las actas lo sean', () => {
    const cifras = calcularIndicadoresRecepcion(
      [
        acta({ consecutivo: 'A', dias_desde_orden: -2 }),
        acta({ consecutivo: 'B', dias_desde_orden: -9 }),
      ],
      HORA_SERVIDOR,
    );

    // Sin ninguna acta medible el indicador no inventa una cifra: muestra un guion.
    expect(cifras.promedioDias).toBeNull();
    expect(cifras.actasMedibles).toBe(0);
    expect(cifras.anterioresALaOrden).toBe(2);
  });

  it('cuenta la entrega del mismo dia, que es cero dias y si es medible', () => {
    const cifras = calcularIndicadoresRecepcion(
      [acta({ dias_desde_orden: 0 })],
      HORA_SERVIDOR,
    );

    expect(cifras.promedioDias).toBe(0);
    expect(cifras.actasMedibles).toBe(1);
    expect(cifras.anterioresALaOrden).toBe(0);
  });

  it('un acta sin orden enlazada no se cuenta como cero dias', () => {
    const cifras = calcularIndicadoresRecepcion(
      [acta({ consecutivo: 'A', dias_desde_orden: 8 }), acta({ consecutivo: 'B' })],
      HORA_SERVIDOR,
    );

    expect(cifras.promedioDias).toBe(8);
    expect(cifras.actasMedibles).toBe(1);
    // El acta sin orden no es "anterior a la orden": no tiene orden, y el pie no la menciona.
    expect(cifras.anterioresALaOrden).toBe(0);
  });

  it('el pie declara cuantas actas quedaron fuera del promedio y por que', () => {
    const pie = pieTiempoPedidoARecepcion(5, 2, 1);

    expect(pie).toContain('Días entre la fecha de la orden y la del acta');
    expect(pie).toContain('Promedio de 2 actas');
    expect(pie).toContain('Se excluyen 1 acta recibida antes de la fecha de su orden');
    expect(pie).toContain('sin tiempo de entrega medible');
  });

  it('el pie no habla de exclusiones cuando no hubo ninguna', () => {
    const pie = pieTiempoPedidoARecepcion(5, 2, 0);

    expect(pie).toContain('Días entre la fecha de la orden y la del acta');
    expect(pie).not.toContain('excluye');
  });

  it('el valor mostrado nunca lleva signo menos', () => {
    const cifras = calcularIndicadoresRecepcion(
      [acta({ consecutivo: 'A', dias_desde_orden: -5 }), acta({ dias_desde_orden: 3 })],
      HORA_SERVIDOR,
    );

    expect(conUnDecimal(cifras.promedioDias as number)).toBe('3,0');
    expect(conUnDecimal(cifras.promedioDias as number)).not.toContain('-');
  });
});

describe('periodo de los dos primeros indicadores', () => {
  it('cuenta por fecha de documento el mes del reloj del servidor, no por fecha de registro', () => {
    const cifras = calcularIndicadoresRecepcion(
      [
        // Recibida en octubre y digitada en noviembre: es una recepcion de OCTUBRE. Si se contara
        // por fecha de registro apareceria como de noviembre, que es justo lo que se descarto.
        acta({
          consecutivo: 'OCT',
          fecha_documento: '2026-10-28',
          fecha_registro: '2026-11-02T08:00:00-05:00',
          lineas_no_conformes_tecnica: 1,
          no_conformidad: 'tecnica',
        }),
        acta({ consecutivo: 'NOV', fecha_documento: '2026-11-03' }),
      ],
      HORA_SERVIDOR,
    );

    expect(cifras.actasDelMes).toBe(1);
    expect(cifras.actasFueraDelMes).toBe(1);
    // La linea no conforme de octubre no se cuenta en el mes de noviembre.
    expect(cifras.lineasEnCuarentena).toBe(0);
  });

  it('el rotulo nombra el mes que esta contando', () => {
    const cifras = calcularIndicadoresRecepcion([], HORA_SERVIDOR);

    expect(cifras.nombreMes).toBe('noviembre de 2026');
    expect(rotuloActasDelMes(cifras.nombreMes)).toBe('Actas de noviembre de 2026');
    expect(pieNoConformidadTecnica(cifras.nombreMes)).toContain('en noviembre de 2026');
  });

  it('un cero del indicador queda explicado cuando el listado muestra actas de otros periodos', () => {
    // Este es el caso exacto que el propietario vio en pantalla: cero arriba, un acta visible abajo.
    const cifras = calcularIndicadoresRecepcion(
      [
        acta({
          consecutivo: 'OCT',
          fecha_documento: '2026-10-28',
          lineas_no_conformes_tecnica: 1,
          no_conformidad: 'tecnica',
        }),
      ],
      HORA_SERVIDOR,
    );

    expect(cifras.actasDelMes).toBe(0);
    expect(cifras.actasFueraDelMes).toBe(1);

    const pie = pieActasDelMes(
      cifras.cerradasDelMes,
      cifras.anuladasDelMes,
      cifras.actasFueraDelMes,
    );
    expect(pie).toContain('por fecha de recepción');
    expect(pie).toContain('El listado muestra además 1 acta de otros periodos');
  });

  it('el pie no advierte de otros periodos cuando todas las actas son del mes', () => {
    const pie = pieActasDelMes(2, 0, 0);

    expect(pie).toBe('2 cerradas, 0 anuladas, por fecha de recepción');
  });

  it('sin hora del servidor no inventa un mes ni cuenta actas', () => {
    const cifras = calcularIndicadoresRecepcion([acta({})], null);

    expect(cifras.nombreMes).toBe('');
    expect(rotuloActasDelMes(cifras.nombreMes)).toBe('Actas del mes en curso');
    expect(cifras.actasDelMes).toBe(0);
    expect(cifras.promedioDias).toBeNull();
  });
});

describe('cifras que ya estaban y no deben cambiar', () => {
  it('el desglose del mes separa cerradas de anuladas', () => {
    const cifras = calcularIndicadoresRecepcion(
      [
        acta({ consecutivo: 'A', estado: 'cerrada' }),
        acta({ consecutivo: 'B', estado: 'cerrada' }),
        acta({ consecutivo: 'C', estado: 'anulada' }),
      ],
      HORA_SERVIDOR,
    );

    expect(cifras.actasDelMes).toBe(3);
    expect(cifras.cerradasDelMes).toBe(2);
    expect(cifras.anuladasDelMes).toBe(1);
  });

  it('un acta anulada no retiene mercancia en cuarentena', () => {
    const cifras = calcularIndicadoresRecepcion(
      [
        acta({ consecutivo: 'A', lineas_no_conformes_tecnica: 2 }),
        acta({ consecutivo: 'B', estado: 'anulada', lineas_no_conformes_tecnica: 7 }),
      ],
      HORA_SERVIDOR,
    );

    expect(cifras.lineasEnCuarentena).toBe(2);
  });

  it('una entrega en exceso no infla el cumplimiento por encima del cien por ciento', () => {
    const cifras = calcularIndicadoresRecepcion(
      [acta({ total_solicitado: 100, total_recibido: 140 })],
      HORA_SERVIDOR,
    );

    expect(cifras.cumplimiento).toBe(100);
  });

  it('el cumplimiento compara lo recibido con lo solicitado', () => {
    const cifras = calcularIndicadoresRecepcion(
      [
        acta({ consecutivo: 'A', total_solicitado: 100, total_recibido: 40 }),
        acta({ consecutivo: 'B', total_solicitado: 100, total_recibido: 100 }),
      ],
      HORA_SERVIDOR,
    );

    expect(cifras.cumplimiento).toBe(70);
    expect(cifras.actasConSolicitud).toBe(2);
  });

  it('un acta fuera de la ventana de noventa dias no entra en los indicadores de desempeno', () => {
    const cifras = calcularIndicadoresRecepcion(
      // Mas de noventa dias antes del 15 de noviembre de 2026.
      [acta({ fecha_documento: '2026-01-10', dias_desde_orden: 30 })],
      HORA_SERVIDOR,
    );

    expect(cifras.promedioDias).toBeNull();
    expect(cifras.actasMedibles).toBe(0);
  });
});
