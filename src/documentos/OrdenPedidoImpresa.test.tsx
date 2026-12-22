import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import OrdenPedidoImpresa from './OrdenPedidoImpresa';
import type { OrdenDetalle } from '../api/ordenes';
import type { ConfiguracionInstitucion } from '../api/configuracion';

// Prueba de interfaz del documento impreso de la orden de pedido (Paso 9, M04). Demuestra lo que
// docs/07 exige del papel: que la orden impresa lleva los datos de contacto del proveedor del
// maestro (es el documento que se dirige al envio externo) y, de paso, que no transporta ningun
// dato de valor (regla innegociable 9). Se renderiza a HTML estatico con react-dom/server, sin
// montar en el DOM ni depender de una libreria de pruebas de componentes: basta inspeccionar el
// marcado resultante.

const CONFIG: ConfiguracionInstitucion = {
  id: 1,
  razon_social: 'IPS EJEMPLO SALUD',
  tipo_identificacion: 'NIT',
  numero_identificacion: '900123456',
  direccion: 'Calle 10 # 20-30',
  ciudad: 'Ibagué',
  telefono: '(608) 2600000',
  correo: 'contacto@ipsejemplo.co',
  sigla_institucional: 'LV',
  logotipo_version_id: null,
  firmante_responsable_tecnico_id: null,
  firmante_lider_biomedico_id: null,
};

const ORDEN: OrdenDetalle = {
  consecutivo: 'OP-2026-000091',
  fecha_documento: '2026-10-16',
  // Campo opcional agregado por el Paso 10 (migracion 0026). Se fija en nulo a proposito: el
  // documento impreso de la orden NO cambio y esta prueba sigue comprobando exactamente lo mismo
  // que antes. Lo unico que obliga a escribirlo es que el tipo lo declara.
  fecha_entrega_esperada: null,
  estado_derivado: 'abierta',
  cierre_manual: false,
  justificacion_cierre: null,
  total_solicitado: 500,
  total_pendiente: 500,
  proveedor: {
    id: 'prov-1',
    razon_social: 'SUMINISTROS HOSPITALARIOS S.A.',
    tipo_identificacion: 'NIT',
    numero_identificacion: '830009988',
    digito_verificacion: '7',
    direccion: 'Carrera 50 # 100-15',
    ciudad: 'Bogotá',
    telefono: '(601) 4440000',
    correo: 'ventas@suministroshosp.co',
    estado_vigencia: 'aprobado',
    es_interno: false,
  },
  responsable_nombre: 'Laura Gómez',
  cerrada_por_nombre: null,
  lineas: [
    {
      numero_linea: 1,
      producto_codigo: 'PR-000001',
      descripcion: 'Gasa estéril 10 x 10 cm',
      categoria: 'insumo',
      presentacion: 'Paquete por 100',
      cantidad_solicitada: 200,
    },
    {
      numero_linea: 2,
      producto_codigo: 'PR-000002',
      descripcion: 'Jeringa desechable 5 mL',
      categoria: 'dispositivo_medico',
      presentacion: null,
      cantidad_solicitada: 300,
    },
  ],
};

describe('OrdenPedidoImpresa', () => {
  const html = renderToStaticMarkup(
    <OrdenPedidoImpresa orden={ORDEN} configuracion={CONFIG} logoDataUrl={null} />,
  );

  it('incluye los datos de contacto del proveedor tomados del maestro', () => {
    expect(html).toContain('SUMINISTROS HOSPITALARIOS S.A.');
    // Identificacion con tipo, numero y digito de verificacion.
    expect(html).toContain('NIT 830009988-7');
    expect(html).toContain('Carrera 50 # 100-15');
    expect(html).toContain('Bogotá');
    expect(html).toContain('(601) 4440000');
    expect(html).toContain('ventas@suministroshosp.co');
  });

  it('identifica la orden y la institucion emisora', () => {
    expect(html).toContain('ORDEN DE PEDIDO');
    expect(html).toContain('OP-2026-000091');
    expect(html).toContain('IPS EJEMPLO SALUD');
    // Fecha del documento formateada a DD/MM/AAAA sin desfase de zona horaria.
    expect(html).toContain('16/10/2026');
  });

  it('lista las lineas con su cantidad solicitada y rotula N/A la presentacion ausente', () => {
    expect(html).toContain('Gasa estéril 10 x 10 cm');
    expect(html).toContain('Paquete por 100');
    expect(html).toContain('Jeringa desechable 5 mL');
    // La segunda linea no tiene presentacion: debe salir N/A, no en blanco.
    expect(html).toContain('N/A');
    // Total de unidades solicitadas (200 + 300).
    expect(html).toContain('500');
  });

  it('no transporta ningun dato de valor monetario (regla innegociable 9)', () => {
    expect(html).not.toContain('$');
    expect(html).not.toMatch(/valor\s+unitario/i);
    expect(html).not.toMatch(/precio/i);
  });

  it('muestra el estado de la orden en el encabezado', () => {
    // La orden de ejemplo esta abierta: el documento debe rotular su estado, no dejarlo implicito.
    expect(html).toContain('Estado: Abierta');
  });

  // Cierre manual: el documento debe dejar constancia impresa del hecho auditable (regla R14): el
  // estado cerrado, la justificacion escrita completa y quien la cerro. Sin esto el soporte que
  // revisa el auditor queda incompleto (feedback del propietario, 2026-10-28).
  it('imprime el cierre manual con su justificacion y quien la cerro', () => {
    const justificacion =
      'La orden se cierra de forma manual porque el proveedor informo que no podra entregar las ' +
      'unidades pendientes en el plazo requerido y se gestionara un nuevo pedido con otro proveedor.';
    const ordenCerrada: OrdenDetalle = {
      ...ORDEN,
      estado_derivado: 'cerrada',
      cierre_manual: true,
      justificacion_cierre: justificacion,
      total_pendiente: 120,
      cerrada_por_nombre: 'Carlos Lider',
    };
    const htmlCerrada = renderToStaticMarkup(
      <OrdenPedidoImpresa
        orden={ordenCerrada}
        configuracion={CONFIG}
        logoDataUrl={null}
      />,
    );
    expect(htmlCerrada).toContain('Estado: Cerrada');
    expect(htmlCerrada).toContain('Cierre manual de la orden');
    expect(htmlCerrada).toContain(justificacion);
    expect(htmlCerrada).toContain('Carlos Lider');
    // El saldo pendiente que quedaba al cerrar debe constar en el documento.
    expect(htmlCerrada).toContain('120');
  });

  // Cuando aun no se cargo la identidad institucional, el documento debe decirlo de forma explicita
  // en lugar de dejar rayas que parezcan un error de impresion (feedback del propietario).
  it('declara la identidad institucional sin configurar cuando no hay configuracion', () => {
    const htmlSinConfig = renderToStaticMarkup(
      <OrdenPedidoImpresa orden={ORDEN} configuracion={null} logoDataUrl={null} />,
    );
    expect(htmlSinConfig).toContain('Identidad institucional sin configurar');
  });
});

describe('OrdenPedidoImpresa, justificacion de cierre larga y sin espacios (Paso 16)', () => {
  // Regla: la justificacion de cierre es el soporte auditable del cierre manual (R14) y debe llegar
  // ENTERA al documento, aunque sea una cadena larga sin un solo espacio.
  //
  // LO QUE ESTA PRUEBA DEMUESTRA Y LO QUE NO. Demuestra que el TEXTO COMPLETO esta en el recuadro
  // de cierre, sin truncar. NO demuestra que se CONTENGA dentro de la hoja: jsdom no calcula cajas
  // (offsetWidth y scrollWidth valen cero y @media print no se aplica), de modo que ninguna prueba
  // de este archivo puede afirmar que no desborda. La contencion la da la declaracion
  // `overflow-wrap: anywhere` de `.doc-orden .doc-cierre` en src/estilos/impresion.css y se MIDE en
  // el PDF impreso, a ojo (restricciones 3 y 5 de documentos impresos de CLAUDE.md). Ningun
  // guardian de npm run verificar vigila hoy esa declaracion en particular.
  it('lleva el texto completo de la justificacion al recuadro de cierre, sin truncarlo', () => {
    const justificacion = 'ProveedorNoEntregaElSaldoPendiente'.repeat(12);
    expect(justificacion).not.toContain(' ');
    expect(justificacion.length).toBeGreaterThan(300);
    const h = renderToStaticMarkup(
      <OrdenPedidoImpresa
        orden={{
          ...ORDEN,
          estado_derivado: 'cerrada',
          cierre_manual: true,
          justificacion_cierre: justificacion,
          total_pendiente: 120,
          cerrada_por_nombre: 'Carlos Lider',
        }}
        configuracion={CONFIG}
        logoDataUrl={null}
      />,
    );
    const recuadro = /<section class="doc-cierre">(.*?)<\/section>/.exec(h)?.[1] ?? '';
    expect(recuadro).toContain('Justificación del cierre');
    expect(recuadro).toContain(justificacion);
    // Y aparece una sola vez: no se duplica ni se corta en dos fragmentos.
    expect(h.split(justificacion)).toHaveLength(2);
  });
});

describe('OrdenPedidoImpresa, numeración y cierre indivisible (Paso 16, 2026-11-21)', () => {
  function enDom(orden: OrdenDetalle): HTMLElement {
    const c = document.createElement('div');
    c.innerHTML = renderToStaticMarkup(
      <OrdenPedidoImpresa orden={orden} configuracion={CONFIG} logoDataUrl={null} />,
    );
    return c;
  }

  it('emite la regla de numeración de @page orden con el consecutivo de la orden', () => {
    const regla =
      enDom(ORDEN).querySelector('style[data-numeracion="orden"]')?.textContent ?? '';
    expect(regla).toContain('@page orden{');
    expect(regla).toContain(ORDEN.consecutivo);
    expect(regla).toContain('counter(pages)');
  });

  it('con cierre manual, .doc-cierre y .doc-firma están anidados en .doc-conjunto-cierre', () => {
    const c = enDom({
      ...ORDEN,
      estado_derivado: 'cerrada',
      cierre_manual: true,
      justificacion_cierre: 'Cierre acordado con el proveedor por falta de existencias.',
      total_pendiente: 40,
      cerrada_por_nombre: 'Carlos Lider',
    });
    const conjunto = c.querySelector('.doc-conjunto-cierre');
    expect(conjunto).not.toBeNull();
    expect(conjunto?.contains(c.querySelector('.doc-cierre'))).toBe(true);
    expect(conjunto?.contains(c.querySelector('.doc-firma'))).toBe(true);
    expect(c.querySelector('.doc-cierre')).not.toBeNull();
  });

  it('sin cierre manual, la firma sigue dentro del conjunto y no hay sección de cierre', () => {
    const c = enDom(ORDEN);
    const conjunto = c.querySelector('.doc-conjunto-cierre');
    expect(conjunto?.contains(c.querySelector('.doc-firma'))).toBe(true);
    expect(c.querySelector('.doc-cierre')).toBeNull();
  });
});
