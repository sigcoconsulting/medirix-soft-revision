import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import ActaEntregaImpresa, { fraseObservacionParcial } from './ActaEntregaImpresa';
import type { ActaEntregaDetalle, LineaActaEntrega } from '../api/salida';
import type { ConfiguracionInstitucion } from '../api/configuracion';

// Prueba de interfaz del acta de entrega impresa (Paso 12, M07). Demuestra lo que docs/07 exige
// del papel: encabezado institucional con consecutivo y hora, metadatos de la entrega (area, persona,
// almacen, responsable), tabla de detalle con nueve columnas (incluida regla aplicada), recuadro de
// observaciones derivado de las lineas cuando la solicitud queda parcial, bloques de firma fisica, y
// la ausencia de todo dato de valor (regla innegociable 9). Se renderiza a HTML estatico con
// react-dom/server.

const CONFIG: ConfiguracionInstitucion = {
  id: 1,
  razon_social: 'IPS EJEMPLO SALUD',
  tipo_identificacion: 'NIT',
  numero_identificacion: '900000000',
  direccion: 'Calle 10 # 20-30',
  ciudad: 'Cúcuta, Norte de Santander',
  telefono: '(607) 5555555',
  correo: 'contacto@ipsejemplo.co',
  sigla_institucional: 'LV',
  logotipo_version_id: null,
  firmante_responsable_tecnico_id: null,
  firmante_lider_biomedico_id: null,
};

function lineaBase(parcial: Partial<LineaActaEntrega>): LineaActaEntrega {
  return {
    numero_linea: 1,
    producto_codigo: 'PR-000010',
    descripcion: 'Tirilla de glucometría',
    lote: 'TG-9902',
    fecha_vencimiento: '2026-12-18',
    unidad_nombre: 'Tubo',
    cantidad_solicitada: 200,
    cantidad_entregada: 200,
    saldo_pendiente: 0,
    regla_aplicada: 'fefo',
    ...parcial,
  };
}

const ACTA: ActaEntregaDetalle = {
  consecutivo: 'AE-2026-000312',
  fecha_documento: '2026-10-16',
  fecha_registro: '2026-10-16T15:24:00.000Z',
  almacen_origen: '01',
  almacen_nombre: 'Almacén central',
  area_nombre: 'Laboratorio clínico',
  persona_solicita: 'Paula Andrea Vargas',
  estado_solicitud: 'atendida',
  estado: 'cerrada',
  responsable_nombre: 'Laura Gómez',
  responsable_cargo: 'Auxiliar de almacén',
  lineas: [lineaBase({})],
};

describe('ActaEntregaImpresa', () => {
  const html = renderToStaticMarkup(
    <ActaEntregaImpresa acta={ACTA} configuracion={CONFIG} logoDataUrl={null} />,
  );

  it('identifica el acta, la institucion y el consecutivo', () => {
    expect(html).toContain(
      'ACTA DE ENTREGA DE MEDICAMENTOS, DISPOSITIVOS MÉDICOS E INSUMOS',
    );
    expect(html).toContain('AE-2026-000312');
    expect(html).toContain('IPS EJEMPLO SALUD');
    expect(html).toContain('NIT 900000000');
    expect(html).toContain('16/10/2026');
  });

  it('muestra fecha del documento y fecha de registro separadas', () => {
    expect(html).toContain('Fecha del documento:');
    expect(html).toContain('16/10/2026');
    expect(html).toContain('Fecha de registro:');
    expect(html).toMatch(/Fecha de registro:.+\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}/);
  });

  it('imprime los metadatos de la entrega (area, persona, almacen, responsable)', () => {
    expect(html).toContain('Área solicitante');
    expect(html).toContain('Laboratorio clínico');
    expect(html).toContain('Solicitado por');
    expect(html).toContain('Paula Andrea Vargas');
    expect(html).toContain('Almacén de origen');
    expect(html).toContain('01 Almacén central');
    expect(html).toContain('Entregado por');
    expect(html).toContain('Laura Gómez');
  });

  it('imprime las nueve columnas del detalle', () => {
    expect(html).toContain('Descripción del producto');
    expect(html).toContain('Lote');
    expect(html).toContain('Vencimiento');
    expect(html).toContain('Unidad de medida');
    expect(html).toContain('Cant. solicitada');
    expect(html).toContain('Cant. entregada');
    expect(html).toContain('Saldo pendiente');
    expect(html).toContain('Regla aplicada');
  });

  it('imprime los datos de la linea de detalle', () => {
    expect(html).toContain('Tirilla de glucometría');
    expect(html).toContain('TG-9902');
    expect(html).toContain('18/12/2026');
    expect(html).toContain('Tubo');
    expect(html).toContain('>200<');
    expect(html).toContain('>0<');
  });

  it('imprime No aplica cuando el producto no tiene fecha de vencimiento', () => {
    const actaSinVencimiento: ActaEntregaDetalle = {
      ...ACTA,
      lineas: [lineaBase({ fecha_vencimiento: null })],
    };
    const htmlSinVenc = renderToStaticMarkup(
      <ActaEntregaImpresa
        acta={actaSinVencimiento}
        configuracion={CONFIG}
        logoDataUrl={null}
      />,
    );
    expect(htmlSinVenc).toContain('No aplica');
  });

  // El acta se firma de puno y letra sobre el impreso: no hay firma electronica (CLAUDE.md
  // numeral 7). Dos recuadros: recibido por (en blanco) y entregado por (con nombre y cargo).
  it('imprime los dos bloques de firma fisica', () => {
    expect(html).toContain('Recibido por');
    expect(html).toContain('Nombre, cargo y documento de identidad');
    expect(html).toContain('Entregado por');
    expect(html).toContain('Auxiliar de almacén');
  });

  it('imprime la linea de registro del sistema con la marca temporal de la base', () => {
    expect(html).toContain('Registro del sistema');
    expect(html).toContain('se imprime, se firma de puño y letra');
  });

  it('imprime el pie con la razon social y MEDIRIX Soft', () => {
    expect(html).toContain('Documento de uso interno');
    expect(html).toContain('Generado por MEDIRIX Soft');
  });

  // El inventario no se valoriza: ningun dato de valor debe aparecer en el acta (regla
  // innegociable 9).
  it('no contiene ningun dato de valor ni indicador monetario (regla innegociable 9)', () => {
    expect(html).not.toContain('Valor');
    expect(html).not.toContain('Precio');
    expect(html).not.toContain('Total');
    expect(html).not.toContain('$');
  });

  it('no muestra observacion cuando la entrega es completa', () => {
    expect(html).not.toContain('Observación');
    expect(fraseObservacionParcial(ACTA)).toBeNull();
  });

  it('muestra el recuadro de observacion cuando la solicitud queda parcial', () => {
    const actaParcial: ActaEntregaDetalle = {
      ...ACTA,
      estado_solicitud: 'parcial',
      lineas: [
        lineaBase({}),
        lineaBase({
          numero_linea: 2,
          producto_codigo: 'PR-000020',
          descripcion: 'Cefazolina 1 g polvo para inyección',
          lote: 'CF-33125',
          fecha_vencimiento: '2026-11-21',
          unidad_nombre: 'Vial',
          cantidad_solicitada: 100,
          cantidad_entregada: 85,
          saldo_pendiente: 15,
        }),
      ],
    };
    const htmlParcial = renderToStaticMarkup(
      <ActaEntregaImpresa acta={actaParcial} configuracion={CONFIG} logoDataUrl={null} />,
    );
    expect(htmlParcial).toContain('Observación');
    expect(htmlParcial).toContain('estado parcial');
    expect(htmlParcial).toContain('línea 2');
    // La cantidad y la unidad del saldo pendiente siguen apareciendo, y ahora como DATO. El texto
    // anterior era "15 vial(s)": un plural improvisado con un parentesis que, en el PAPEL, queda mal
    // con cualquier cantidad y peor con uno ("1 vial(s)"). La segunda afirmacion existe para que esa
    // forma no vuelva; el porque completo esta en fraseObservacionParcial.
    expect(htmlParcial).toContain('15 en unidad vial');
    expect(htmlParcial).not.toContain('(s)');
    expect(htmlParcial).toContain('saldo pendiente se mantiene abierto');
  });

  it('muestra guion cuando falta el nombre del area o persona', () => {
    const actaSinArea: ActaEntregaDetalle = {
      ...ACTA,
      area_nombre: null,
      persona_solicita: null,
    };
    const htmlSinArea = renderToStaticMarkup(
      <ActaEntregaImpresa acta={actaSinArea} configuracion={CONFIG} logoDataUrl={null} />,
    );
    expect(htmlSinArea).toContain('—');
  });

  it('traduce cada valor de regla_aplicada a su etiqueta en espanol', () => {
    const actaReglas: ActaEntregaDetalle = {
      ...ACTA,
      lineas: [
        lineaBase({ numero_linea: 1, regla_aplicada: 'fefo' }),
        lineaBase({
          numero_linea: 2,
          producto_codigo: 'PR-000020',
          descripcion: 'Cefazolina 1 g',
          lote: 'CF-001',
          regla_aplicada: 'siguiente_por_saldo',
        }),
        lineaBase({
          numero_linea: 3,
          producto_codigo: 'PR-000030',
          descripcion: 'Guante nitrilo',
          lote: 'GN-001',
          regla_aplicada: 'excepcion',
        }),
      ],
    };
    const htmlReglas = renderToStaticMarkup(
      <ActaEntregaImpresa acta={actaReglas} configuracion={CONFIG} logoDataUrl={null} />,
    );
    expect(htmlReglas).toContain('Vencimiento más próximo');
    expect(htmlReglas).toContain('Siguiente lote por saldo');
    expect(htmlReglas).toContain('Excepción justificada');
  });

  it('muestra guion cuando regla_aplicada es null', () => {
    const actaSinRegla: ActaEntregaDetalle = {
      ...ACTA,
      lineas: [lineaBase({ regla_aplicada: null })],
    };
    const htmlSinRegla = renderToStaticMarkup(
      <ActaEntregaImpresa
        acta={actaSinRegla}
        configuracion={CONFIG}
        logoDataUrl={null}
      />,
    );
    expect(htmlSinRegla).toContain('—');
  });

  it('muestra identidad sin configurar cuando no hay configuracion', () => {
    const htmlSin = renderToStaticMarkup(
      <ActaEntregaImpresa acta={ACTA} configuracion={null} logoDataUrl={null} />,
    );
    expect(htmlSin).toContain('Identidad institucional sin configurar');
  });
});

describe('ActaEntregaImpresa, celda de vencimiento', () => {
  // Regla: la celda de vencimiento lleva la clase `doc-fecha`. ESTA PRUEBA NO DEMUESTRA QUE LA
  // FECHA NO SE PARTA: jsdom no calcula cajas ni aplica @media print. Demuestra que la clase que
  // lo impide esta puesta; que la fecha cabe en un renglon se mide en el PDF impreso.
  it('marca la celda de vencimiento con la clase doc-fecha', () => {
    const h = renderToStaticMarkup(
      <ActaEntregaImpresa
        acta={{ ...ACTA, lineas: [lineaBase({ fecha_vencimiento: '2027-06-30' })] }}
        configuracion={CONFIG}
        logoDataUrl={null}
      />,
    );
    expect(h).toContain('<td class="doc-fecha">30/06/2027</td>');
  });
});

describe('ActaEntregaImpresa, sin numeración y cierre indivisible (Paso 16, 2026-11-21)', () => {
  function enDom(acta: ActaEntregaDetalle): HTMLElement {
    const c = document.createElement('div');
    c.innerHTML = renderToStaticMarkup(
      <ActaEntregaImpresa acta={acta} configuracion={CONFIG} logoDataUrl={null} />,
    );
    return c;
  }

  // Afirmacion negativa a proposito: es una sola media carta (decision del Paso 12). Impide que
  // alguien la numere por simetria con los otros tres documentos.
  it('NO emite ninguna regla de numeración de página', () => {
    const c = enDom(ACTA);
    expect(c.querySelector('style[data-numeracion]')).toBeNull();
    expect(c.innerHTML).not.toContain('counter(pages)');
    expect(c.innerHTML).not.toContain('@page entrega{@bottom-right');
  });

  it('las firmas están ANIDADAS en .doc-conjunto-cierre', () => {
    const c = enDom(ACTA);
    const conjunto = c.querySelector('.doc-conjunto-cierre');
    expect(conjunto?.contains(c.querySelector('.doc-firmas'))).toBe(true);
  });

  it('en entrega parcial, la observación y las firmas viajan anidadas en el mismo conjunto', () => {
    const c = enDom({
      ...ACTA,
      estado_solicitud: 'parcial',
      lineas: [
        lineaBase({
          cantidad_solicitada: 100,
          cantidad_entregada: 85,
          saldo_pendiente: 15,
        }),
      ],
    });
    const conjunto = c.querySelector('.doc-conjunto-cierre');
    expect(c.querySelector('.doc-obs')).not.toBeNull();
    expect(conjunto?.contains(c.querySelector('.doc-obs'))).toBe(true);
    expect(conjunto?.contains(c.querySelector('.doc-firmas'))).toBe(true);
  });
});
