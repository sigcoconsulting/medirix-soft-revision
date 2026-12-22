import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import ActaRecepcionImpresa, { frasesDeObservacion } from './ActaRecepcionImpresa';
import type { RecepcionDetalle, LineaRecepcionDetalle } from '../api/recepcion';
import type { ConfiguracionInstitucion } from '../api/configuracion';

// Prueba de interfaz del acta de recepcion impresa (Paso 10, M05). Demuestra lo que docs/07 exige
// del papel: los bloques de firma fisica con nombre y cargo del maestro de usuarios, la inclusion
// del bloque biomedico decidida POR LOS DATOS de las lineas y no por una marca manual, la
// convencion N/A en los campos que la categoria no admite, el recuadro de observaciones derivado
// de las lineas, y la ausencia de todo dato de valor (regla innegociable 9). Se renderiza a HTML
// estatico con react-dom/server: basta inspeccionar el marcado resultante.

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

// Linea base sobre la que cada caso cambia solo lo que le interesa.
function linea(parcial: Partial<LineaRecepcionDetalle>): LineaRecepcionDetalle {
  return {
    numero_linea: 1,
    producto_codigo: 'PR-000001',
    descripcion: 'Dipirona sódica 1 g / 2 mL solución inyectable',
    categoria: 'medicamento',
    presentacion: 'Caja por 100 ampollas',
    unidad_base: 'Ampolla',
    clase_riesgo: null,
    marca: null,
    fabricante: 'Lab. Genfar S.A.',
    lote: 'L-25140',
    fecha_fabricacion: '2026-08-12',
    fecha_vencimiento: '2028-08-12',
    registro_sanitario_id: 1,
    registro_sanitario_numero: 'INVIMA 2018M-0018234',
    registro_sanitario_estado: 'vigente',
    registro_sanitario_vence: '2028-08-12',
    cantidad_solicitada: 200,
    cantidad_recibida: 200,
    cumple_administrativa: true,
    cumple_tecnica: true,
    almacen_destino: '01',
    almacen_destino_nombre: 'Almacén central',
    observaciones: 'Sin novedad',
    condicion_conservacion: 'ambiente_menor_25',
    ...parcial,
  };
}

// Titulos de los bloques de firma tal como quedan en el marcado, en orden.
function titulosDeFirma(marcado: string): string[] {
  return [...marcado.matchAll(/<div class="doc-fz-t">([^<]*)<\/div>/g)].map(
    (m) => m[1] ?? '',
  );
}

const ACTA: RecepcionDetalle = {
  consecutivo: '2026-LV-000148',
  fecha_documento: '2026-10-16',
  fecha_registro: '2026-10-16T14:42:00.000Z',
  numero_factura: 'FV-8821',
  numero_remision: 'REM-4410',
  fecha_remision: '2026-10-14',
  orden_pedido_ref: 'OP-2026-000091',
  almacen_destino: '01',
  almacen_destino_nombre: 'Almacén central',
  estado: 'cerrada',
  no_conformidad: 'ninguna',
  total_solicitado: 200,
  total_recibido: 200,
  proveedor: {
    id: 'prov-1',
    razon_social: 'IBC IMPORTACIONES LTDA',
    tipo_identificacion: 'NIT',
    numero_identificacion: '800123456',
    digito_verificacion: '7',
    direccion: 'Cra. 15 # 93-75',
    ciudad: 'Bogotá D.C.',
    telefono: '(601) 3105500',
    correo: 'ventas@ibc.co',
    estado_vigencia: 'aprobado',
    es_interno: false,
  },
  responsable_nombre: 'Laura Gómez',
  responsable_cargo: 'Auxiliar de almacén',
  firmantes: [
    {
      rol: 'auxiliar_registro',
      nombre: 'Laura Gómez',
      cargo: 'Auxiliar de almacén',
      designado: true,
    },
    {
      rol: 'responsable_tecnico',
      nombre: 'Sofía Marcela Cárdenas',
      cargo: 'Bacterióloga, responsable técnico',
      designado: true,
    },
    {
      rol: 'lider_biomedico',
      nombre: 'Julián Restrepo Montoya',
      cargo: 'Líder biomédico',
      designado: true,
    },
  ],
  lineas: [linea({})],
};

describe('ActaRecepcionImpresa', () => {
  const html = renderToStaticMarkup(
    <ActaRecepcionImpresa acta={ACTA} configuracion={CONFIG} logoDataUrl={null} />,
  );

  it('identifica el acta, la institucion y el proveedor', () => {
    expect(html).toContain('ACTA DE RECEPCIÓN TÉCNICA Y ADMINISTRATIVA');
    expect(html).toContain('2026-LV-000148');
    expect(html).toContain('IPS EJEMPLO SALUD');
    expect(html).toContain('IBC IMPORTACIONES LTDA');
    expect(html).toContain('NIT 800123456-7');
    // Fecha del documento en DD/MM/AAAA, sin desfase de zona horaria.
    expect(html).toContain('16/10/2026');
  });

  it('imprime la factura, que toda recepcion exige sin excepcion (regla innegociable 2)', () => {
    expect(html).toContain('FV-8821');
  });

  it('une la remision con su fecha en una sola celda', () => {
    expect(html).toContain('REM-4410 del 14/10/2026');
  });

  it('enlaza la orden de pedido y el almacen de ingreso', () => {
    expect(html).toContain('OP-2026-000091');
    expect(html).toContain('Almacén central');
  });

  // El acta se firma de puno y letra sobre el impreso: no hay firma electronica (CLAUDE.md
  // numeral 7). Cada recuadro lleva el rol, el nombre y el cargo del maestro, y la leyenda.
  it('imprime los bloques de firma fisica con nombre y cargo del maestro de usuarios', () => {
    expect(html).toContain('Recepción administrativa');
    expect(html).toContain('Laura Gómez');
    expect(html).toContain('Auxiliar de almacén');
    expect(html).toContain('Recepción técnica');
    expect(html).toContain('Sofía Marcela Cárdenas');
    expect(html).toContain('Bacterióloga, responsable técnico');
    expect(html).toContain('Firma y fecha');
  });

  // REESCRITA EN EL PASO 16 (decision D1 del propietario). Antes esta prueba afirmaba que el bloque
  // biomedico se OMITIA cuando ninguna linea era tecnologia biomedica; esa regla se revirtio: la
  // clase de riesgo no distingue un equipo biomedico de un insumo del mismo riesgo, de modo que el
  // acta imprime SIEMPRE los tres bloques y el tercero se tacha a mano cuando no aplica.
  it('imprime siempre los tres bloques de firma aunque ninguna linea sea tecnologia biomedica', () => {
    expect(titulosDeFirma(html)).toEqual([
      'Recepción administrativa',
      'Recepción técnica',
      'Recepción técnica, tecnología biomédica',
    ]);
    expect(html).toContain('Julián Restrepo Montoya');
  });

  // REESCRITA EN EL PASO 16. Antes afirmaba que un dispositivo medico de clase IIa INCLUIA el
  // bloque biomedico. Ahora el bloque sale igual con o sin esa linea: la presencia de un
  // dispositivo de riesgo alto ya no cambia el numero de bloques, que son tres siempre.
  it('imprime los tres bloques tambien cuando hay un dispositivo medico de clase IIa', () => {
    const actaBiomedica: RecepcionDetalle = {
      ...ACTA,
      lineas: [
        linea({}),
        linea({
          numero_linea: 2,
          producto_codigo: 'PR-000005',
          descripcion: 'Lector de glucometría portátil',
          categoria: 'dispositivo_medico',
          clase_riesgo: 'IIa',
          marca: 'AccuLab',
          fabricante: 'AccuLab Diagnostics',
          lote: 'GL-6620',
          fecha_vencimiento: null,
        }),
      ],
    };
    const htmlBio = renderToStaticMarkup(
      <ActaRecepcionImpresa
        acta={actaBiomedica}
        configuracion={CONFIG}
        logoDataUrl={null}
      />,
    );
    expect(titulosDeFirma(htmlBio)).toEqual(titulosDeFirma(html));
    expect(titulosDeFirma(htmlBio)).toHaveLength(3);
    expect(htmlBio).toContain('Recepción técnica, tecnología biomédica');
    expect(htmlBio).toContain('Julián Restrepo Montoya');
    expect(htmlBio).toContain('Líder biomédico');
  });

  // REESCRITA EN EL PASO 16. Antes llamaba a incluyeTecnologiaBiomedica (funcion retirada) y
  // afirmaba que un dispositivo de clase I o un reactivo NO activaban el tercer bloque. Ahora se
  // afirma lo contrario de fondo: ninguna combinacion de categoria y clase de riesgo cambia el
  // numero de bloques ni quita la casilla de «No aplica».
  it('imprime tres bloques con la casilla sin marcar para cualquier categoria y clase de riesgo', () => {
    const combinaciones: Partial<LineaRecepcionDetalle>[] = [
      { categoria: 'dispositivo_medico', clase_riesgo: 'I' },
      { categoria: 'dispositivo_medico', clase_riesgo: 'IIb' },
      { categoria: 'dispositivo_medico', clase_riesgo: 'III' },
      { categoria: 'reactivo_diagnostico', clase_riesgo: 'II' },
      { categoria: 'insumo', clase_riesgo: null },
    ];
    for (const comb of combinaciones) {
      const h = renderToStaticMarkup(
        <ActaRecepcionImpresa
          acta={{ ...ACTA, lineas: [linea(comb)] }}
          configuracion={CONFIG}
          logoDataUrl={null}
        />,
      );
      expect(titulosDeFirma(h)).toHaveLength(3);
      expect(h).toContain('doc-casilla-na');
    }
  });

  // Los campos que la categoria no admite imprimen N/A, no blanco, para que el auditor distinga
  // un campo no aplicable de uno omitido por descuido (docs/07).
  it('rotula N/A los campos que la categoria del producto no admite', () => {
    // El medicamento del ejemplo no tiene marca ni clase de riesgo: ambas columnas salen N/A.
    expect(html).toContain('N/A');
    // Y la convencion de abreviaturas debe explicar que significa.
    expect(html).toContain('N/A indica campo no aplicable a la categoría');
  });

  it('imprime la convencion de abreviaturas de categoria bajo la tabla', () => {
    expect(html).toContain('M medicamento');
    expect(html).toContain('DM dispositivo médico');
    expect(html).toContain('RD reactivo de diagnóstico in vitro');
    expect(html).toContain('I insumo');
  });

  // El recuadro de observaciones no lo redacta nadie: se deriva de las lineas, por el mismo
  // principio de la regla innegociable 7 que prohibe almacenar un saldo.
  it('declara sin novedades cuando todas las lineas cumplen y no hay faltantes', () => {
    expect(html).toContain('La recepción se realizó sin novedades');
  });

  it('deriva el faltante frente a la orden y nombra la orden que queda abierta', () => {
    const frases = frasesDeObservacion({
      ...ACTA,
      lineas: [
        linea({ numero_linea: 2, cantidad_solicitada: 150, cantidad_recibida: 120 }),
      ],
    });
    const texto = frases.join(' ');
    expect(texto).toContain('línea 2');
    expect(texto).toContain('30 unidad(es)');
    expect(texto).toContain('OP-2026-000091');
    expect(texto).toContain('permanece abierta con saldo pendiente');
  });

  // Cuando una linea no cumple la verificacion tecnica, la base la desvia a cuarentena (regla R11)
  // y exige el motivo escrito (codigo MDR11). El papel debe dejar constancia de ambas cosas.
  it('deja constancia de la linea que no cumple la tecnica, su destino y su motivo', () => {
    const actaNoConforme: RecepcionDetalle = {
      ...ACTA,
      no_conformidad: 'tecnica',
      lineas: [
        linea({
          numero_linea: 1,
          cumple_tecnica: false,
          almacen_destino: '03',
          almacen_destino_nombre: 'Cuarentena',
          observaciones: 'Empaque primario perforado en seis ampollas.',
        }),
      ],
    };
    const htmlNC = renderToStaticMarkup(
      <ActaRecepcionImpresa
        acta={actaNoConforme}
        configuracion={CONFIG}
        logoDataUrl={null}
      />,
    );
    expect(htmlNC).toContain('no cumple la verificación técnica');
    expect(htmlNC).toContain('03 Cuarentena');
    expect(htmlNC).toContain('bloqueado para consumo');
    expect(htmlNC).toContain('Empaque primario perforado en seis ampollas.');
  });

  // Una marca sin diligenciar no es un "No": son hechos distintos y el acta es el soporte
  // auditable de cual de los dos ocurrio.
  it('distingue la verificacion no diligenciada de la verificacion negativa', () => {
    const htmlSinDato = renderToStaticMarkup(
      <ActaRecepcionImpresa
        acta={{
          ...ACTA,
          lineas: [linea({ cumple_administrativa: null, cumple_tecnica: null })],
        }}
        configuracion={CONFIG}
        logoDataUrl={null}
      />,
    );
    expect(htmlSinDato).toContain('Sin dato');
  });

  // La marca temporal del registro la fija el reloj de la base, nunca el equipo del operario
  // (regla innegociable 4). El papel debe decir cuando y quien.
  it('imprime la linea final de registro del sistema con la fecha, la hora y el usuario', () => {
    expect(html).toContain('Registro del sistema.');
    expect(html).toContain('Laura Gómez');
    expect(html).toContain('se firma de puño y letra');
    expect(html).toContain('se archiva en la institución');
  });

  it('no transporta ningun dato de valor monetario (regla innegociable 9)', () => {
    expect(html).not.toContain('$');
    expect(html).not.toMatch(/valor\s+unitario/i);
    expect(html).not.toMatch(/precio/i);
    expect(html).not.toMatch(/subtotal/i);
  });

  it('declara la identidad institucional sin configurar cuando no hay configuracion', () => {
    const htmlSinConfig = renderToStaticMarkup(
      <ActaRecepcionImpresa acta={ACTA} configuracion={null} logoDataUrl={null} />,
    );
    expect(htmlSinConfig).toContain('Identidad institucional sin configurar');
  });

  // El lote que no esta amparado por un registro vigente no se bloquea -el propietario decidira el
  // tratamiento normativo-, pero el acta debe dejar constancia visible del estado del amparo.
  it('imprime el estado del registro sanitario de cada lote', () => {
    expect(html).toContain('Vigente');
    const htmlVencido = renderToStaticMarkup(
      <ActaRecepcionImpresa
        acta={{ ...ACTA, lineas: [linea({ registro_sanitario_estado: 'vencido' })] }}
        configuracion={CONFIG}
        logoDataUrl={null}
      />,
    );
    expect(htmlVencido).toContain('Vencido');
  });

  it('rotula No requiere el lote sin registro sanitario asociado', () => {
    const htmlSinRegistro = renderToStaticMarkup(
      <ActaRecepcionImpresa
        acta={{
          ...ACTA,
          lineas: [
            linea({
              categoria: 'insumo',
              registro_sanitario_id: null,
              registro_sanitario_numero: null,
              registro_sanitario_estado: null,
              fecha_vencimiento: null,
              marca: 'Nitrimed',
            }),
          ],
        }}
        configuracion={CONFIG}
        logoDataUrl={null}
      />,
    );
    expect(htmlSinRegistro).toContain('No requiere');
  });

  // PRUEBA DEL ARMAZON DEL DOCUMENTO: el titulo, los diecinueve encabezados de columna y las nueve
  // etiquetas del bloque del proveedor.
  //
  // POR QUE EXISTE, Y QUE NO CUBRE. Se agrega a peticion expresa del propietario tras el defecto
  // del 2026-11-02, siendo explicito en que NO habria atrapado ese defecto: aquel dia el acta salio
  // impresa sin una sola palabra en negrita, y el titulo y los encabezados SI estaban en el
  // documento -lo que faltaba era el glifo, porque el navegador nunca pidio la cara de peso 700-.
  // Una prueba que mira el marcado pasa en verde ante esa clase de perdida; la que la vigila es la
  // de src/documentos/esperarFuentes.test.ts y la de los disparadores de impresion.
  //
  // Lo que esta prueba SI cubre es otra clase de perdida que hoy nadie vigilaba: que una columna se
  // quede sin encabezado, que alguien renombre un encabezado al reacomodar los anchos, o que una
  // etiqueta del bloque del proveedor desaparezca. Un acta cuyos datos salgan sin rotulo deja de
  // ser soporte auditable, porque el auditor no puede saber que significa cada casilla.
  //
  // Se comparan los conjuntos COMPLETOS y en orden, no la mera presencia de cada cadena: asi falla
  // tambien quien quite una columna, agregue una sin encabezado o cambie el orden sin advertirlo.
  it('conserva el titulo, los diecinueve encabezados de columna y las etiquetas de los campos', () => {
    expect(html).toContain('ACTA DE RECEPCIÓN TÉCNICA Y ADMINISTRATIVA');
    expect(html).toContain('Detalle de productos recibidos, una línea por lote');
    expect(html).toContain('Observaciones de la recepción.');

    const encabezados = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    expect(encabezados).toEqual([
      '#',
      'Descripción del producto',
      'Cat.',
      'Marca',
      'Lote',
      'F. fab.',
      'F. venc.',
      'Presentación comercial',
      'Registro sanitario',
      'Est. reg.',
      'Riesgo',
      'Fabricante o laboratorio',
      'Cant. sol.',
      'Cant. rec.',
      'Temp.',
      'Hora',
      'Cumple adm.',
      'Cumple téc.',
      'Observaciones',
    ]);

    // Cada encabezado debe tener su columna declarada en el colgroup y viceversa: una columna sin
    // encabezado imprimiria datos sin rotulo, y un encabezado sin columna descuadraria la tabla.
    const columnas = [...html.matchAll(/<col[\s/>]/g)];
    expect(columnas).toHaveLength(encabezados.length);

    const etiquetas = [...html.matchAll(/<td class="l"[^>]*>([^<]*)<\/td>/g)].map(
      (m) => m[1],
    );
    expect(etiquetas).toEqual([
      'Proveedor',
      'Identificación',
      'Factura',
      'Dirección',
      'Teléfono',
      'Remisión',
      'Orden de pedido',
      'Almacén de ingreso',
      'Responsable del registro',
    ]);
  });
});

// ---------------------------------------------------------------------------------------------
// PRUEBAS DEL PASO 16. Cada una crea sus propios datos a partir de ACTA y linea(). Como todo el
// archivo, miran el MARCADO: no demuestran lo que se ve en el papel (ver restricciones 3 y 5 de
// documentos impresos de CLAUDE.md).
// ---------------------------------------------------------------------------------------------

function renderActa(
  acta: RecepcionDetalle,
  config: ConfiguracionInstitucion | null = CONFIG,
  logo: string | null = null,
) {
  return renderToStaticMarkup(
    <ActaRecepcionImpresa acta={acta} configuracion={config} logoDataUrl={logo} />,
  );
}

// Celdas (clase y texto) de la fila de detalle n-esima, en el orden de las columnas.
function celdasDeFila(
  marcado: string,
  indiceFila: number,
): { clase: string; texto: string }[] {
  const cuerpo = marcado.split('<tbody>')[2] ?? '';
  const filas = [...cuerpo.matchAll(/<tr>(.*?)<\/tr>/g)].map((m) => m[1] ?? '');
  return [...(filas[indiceFila] ?? '').matchAll(/<td([^>]*)>([^<]*)<\/td>/g)].map(
    (m) => ({
      clase: /class="([^"]*)"/.exec(m[1] ?? '')?.[1] ?? '',
      texto: m[2] ?? '',
    }),
  );
}

// Texto de la linea de nombre de cada bloque de firma, en orden.
function nombresDeFirma(marcado: string): string[] {
  return [...marcado.matchAll(/<div class="doc-fz-ln">([^<]*)<\/div>/g)].map(
    (m) => m[1] ?? '',
  );
}

describe('ActaRecepcionImpresa, Paso 16', () => {
  // Regla: el acta de papel lleva nombre Y CARGO de cada firmante resueltos por la base, de modo
  // que quien audita la hoja sabe quien firmo y en calidad de que.
  it('imprime el nombre y el cargo de sus tres firmantes', () => {
    const h = renderActa(ACTA);
    expect(nombresDeFirma(h)).toEqual([
      'Laura Gómez',
      'Sofía Marcela Cárdenas',
      'Julián Restrepo Montoya',
    ]);
    const cargos = [...h.matchAll(/<div class="doc-fz-cg">([^<]*)<\/div>/g)].map(
      (m) => m[1],
    );
    expect(cargos).toEqual([
      'Auxiliar de almacén',
      'Bacterióloga, responsable técnico',
      'Líder biomédico',
    ]);
  });

  // Regla: lo que la categoria no admite imprime N/A y no blanco (docs/07), para distinguir un
  // campo no aplicable de uno olvidado. Un insumo sin ninguno de esos datos lo exhibe en cada celda.
  it('imprime N/A en cada columna que la categoria del producto no aplica', () => {
    const h = renderActa({
      ...ACTA,
      lineas: [
        linea({
          categoria: 'insumo',
          marca: null,
          fecha_fabricacion: null,
          fecha_vencimiento: null,
          presentacion: null,
          registro_sanitario_id: null,
          registro_sanitario_numero: null,
          registro_sanitario_estado: null,
          clase_riesgo: null,
          fabricante: null,
          cantidad_solicitada: null,
        }),
      ],
    });
    const c = celdasDeFila(h, 0);
    expect(c).toHaveLength(19);
    // Marca, F. fab., F. venc., Presentacion, Est. reg., Riesgo, Fabricante, Cant. sol., Temp., Hora.
    for (const i of [3, 5, 6, 7, 9, 10, 11, 12, 14, 15]) {
      expect(c[i]?.texto).toBe('N/A');
    }
    // El lote lleva dato; el registro ausente dice No requiere.
    expect(c[4]?.texto).toBe('L-25140');
    expect(c[8]?.texto).toBe('No requiere');
  });

  // Regla de la decision D2: producto de ambiente controlado imprime N/A en Temp. y Hora; producto
  // refrigerado deja la casilla VACIA para anotar a mano. Las dos en la misma prueba para que se
  // vea la diferencia.
  it('imprime N/A en Temp. y Hora del producto de ambiente y casilla vacia en el refrigerado', () => {
    const h = renderActa({
      ...ACTA,
      lineas: [
        linea({ numero_linea: 1, condicion_conservacion: 'ambiente_menor_25' }),
        linea({ numero_linea: 2, condicion_conservacion: 'refrigerado_2_8' }),
      ],
    });
    const ambiente = celdasDeFila(h, 0);
    const frio = celdasDeFila(h, 1);
    expect(ambiente[14]).toEqual({ clase: 'c', texto: 'N/A' });
    expect(ambiente[15]).toEqual({ clase: 'c', texto: 'N/A' });
    expect(frio[14]).toEqual({ clase: 'c doc-casilla', texto: '' });
    expect(frio[15]).toEqual({ clase: 'c doc-casilla', texto: '' });
  });

  // Regla de la decision D2 para el congelado, y EL CASO POR OMISION, que esta prueba afirmaba al
  // reves. Se corrigio en el Paso 16, despues de que la auditoria del paso lo senalara: una
  // condicion de conservacion que el documento NO reconoce -nula, o un valor nuevo del enumerado
  // como un ultracongelado- cae en el caso SEGURO, que es pedir la anotacion a mano, y no en N/A.
  // D2 manda N/A unicamente para el ambiente controlado. Caer por omision en N/A dejaria de pedir
  // la lectura del termometro sin que nadie se enterara, y el defecto solo se veria en el papel ya
  // archivado. La columna es NOT NULL en la base, de modo que el nulo solo llega si el producto no
  // se pudo leer, que es precisamente cuando conviene no afirmar que no aplica.
  it('deja casilla vacia en el congelado y tambien cuando la condicion no se reconoce', () => {
    const h = renderActa({
      ...ACTA,
      lineas: [
        linea({ numero_linea: 1, condicion_conservacion: 'congelado' }),
        linea({ numero_linea: 2, condicion_conservacion: null }),
        linea({ numero_linea: 3, condicion_conservacion: 'ultracongelado_futuro' }),
      ],
    });
    expect(celdasDeFila(h, 0)[14]).toEqual({ clase: 'c doc-casilla', texto: '' });
    expect(celdasDeFila(h, 1)[14]).toEqual({ clase: 'c doc-casilla', texto: '' });
    expect(celdasDeFila(h, 2)[14]).toEqual({ clase: 'c doc-casilla', texto: '' });
    // Y el ambiente controlado sigue siendo el unico que imprime N/A, para que la prueba no se
    // pueda satisfacer poniendo casilla en todas las filas.
    const soloAmbiente = renderActa({
      ...ACTA,
      lineas: [linea({ numero_linea: 1, condicion_conservacion: 'ambiente_menor_25' })],
    });
    expect(celdasDeFila(soloAmbiente, 0)[14]).toEqual({ clase: 'c', texto: 'N/A' });
  });

  // Regla de docs/07: una recepcion con faltante deja constancia escrita y nombra la orden de pedido
  // que permanece abierta. Se prueba sobre el documento compuesto, no solo sobre la funcion.
  it('incluye en el recuadro de observaciones el faltante y el numero de la orden de pedido', () => {
    const h = renderActa({
      ...ACTA,
      lineas: [
        linea({ numero_linea: 1, cantidad_solicitada: 150, cantidad_recibida: 120 }),
      ],
    });
    const recuadro = /<div class="doc-obs">(.*?)<\/div>/.exec(h)?.[1] ?? '';
    expect(recuadro).toContain('Observaciones de la recepción.');
    expect(recuadro).toContain('faltante de 30 unidad(es)');
    expect(recuadro).toContain('OP-2026-000091');
    expect(recuadro).not.toContain('sin novedades');
  });

  // Regla de la decision D1: tres bloques siempre, y la casilla «No aplica» del tercero SIN MARCAR.
  it('imprime siempre tres bloques y la casilla No aplica del tercero existe y esta vacia', () => {
    const h = renderActa({
      ...ACTA,
      lineas: [
        linea({ categoria: 'dispositivo_medico', clase_riesgo: 'III' }),
        linea({ numero_linea: 2, categoria: 'insumo' }),
      ],
    });
    expect(titulosDeFirma(h)).toHaveLength(3);
    // El span existe, no lleva contenido y es el unico de su clase.
    expect([...h.matchAll(/<span class="doc-casilla-na"[^>]*><\/span>/g)]).toHaveLength(
      1,
    );
    expect(h.match(/doc-casilla-na/g)).toHaveLength(1);
    // Esta dentro del tercer bloque, junto a la leyenda.
    const tercero = h.split('<div class="doc-fz">')[3] ?? '';
    expect(tercero).toContain('doc-casilla-na');
    expect(tercero).toContain('No aplica: esta recepción no incluye equipos biomédicos');
  });

  // Regla: un bloque sin usuario designado imprime la linea de nombre EN BLANCO, jamas un nombre
  // inventado (seria una falsedad documental en un acta firmada).
  it('imprime en blanco la linea de nombre del firmante no designado, sin inventar un nombre', () => {
    const h = renderActa({
      ...ACTA,
      firmantes: [
        {
          rol: 'auxiliar_registro',
          nombre: 'Laura Gómez',
          cargo: 'Auxiliar de almacén',
          designado: true,
        },
        { rol: 'responsable_tecnico', nombre: '', cargo: '', designado: false },
        { rol: 'lider_biomedico', nombre: '', cargo: '', designado: false },
      ],
    });
    expect(nombresDeFirma(h)).toEqual(['Laura Gómez', '', '']);
    expect(titulosDeFirma(h)).toHaveLength(3);
    // Los unicos nombres de persona del documento son los sembrados.
    const texto = h.replace(/<[^>]+>/g, ' ');
    expect(texto).not.toContain('Sofía Marcela Cárdenas');
    expect(texto).not.toContain('Julián Restrepo Montoya');
    expect(nombresDeFirma(h).filter((n) => n !== '')).toEqual(['Laura Gómez']);
  });

  // Regla: el logotipo del documento sale de la configuracion; si cambia, cambia el documento.
  it('cambia el logotipo del documento cuando cambia el logotipo de la configuracion', () => {
    const a = renderActa(ACTA, CONFIG, 'data:image/png;base64,AAAA');
    const b = renderActa(ACTA, CONFIG, 'data:image/png;base64,BBBB');
    const srcDe = (m: string) => /<img class="doc-logo" src="([^"]*)"/.exec(m)?.[1];
    expect(srcDe(a)).toBe('data:image/png;base64,AAAA');
    expect(srcDe(b)).toBe('data:image/png;base64,BBBB');
    expect(srcDe(a)).not.toBe(srcDe(b));
  });
});

describe('ActaRecepcionImpresa, rol bajo el titulo de cada firma', () => {
  function rolesDeFirma(marcado: string): string[] {
    return [...marcado.matchAll(/<div class="doc-fz-rol">([^<]*)<\/div>/g)].map(
      (m) => m[1] ?? '',
    );
  }

  // Regla (decision D1): los tres bloques de firma imprimen el rol de quien debe firmar.
  it('imprime el rol de los tres bloques de firma, en orden', () => {
    expect(rolesDeFirma(renderActa(ACTA))).toEqual([
      'Auxiliar que registró la recepción',
      'Responsable técnico',
      'Líder biomédico',
    ]);
  });

  // Regla (razon de ser del cambio): con firmantes SIN designar la linea de nombre queda vacia,
  // pero el bloque sigue diciendo a quien pedirle la firma.
  it('conserva el rol aunque el firmante no esté designado y su nombre quede vacío', () => {
    const h = renderActa({
      ...ACTA,
      firmantes: [
        { rol: 'auxiliar_registro', nombre: '', cargo: '', designado: false },
        { rol: 'responsable_tecnico', nombre: '', cargo: '', designado: false },
        { rol: 'lider_biomedico', nombre: '', cargo: '', designado: false },
      ],
    });
    expect(nombresDeFirma(h)).toEqual(['', '', '']);
    expect(rolesDeFirma(h)).toEqual([
      'Auxiliar que registró la recepción',
      'Responsable técnico',
      'Líder biomédico',
    ]);
  });
});

describe('ActaRecepcionImpresa, numeración y cierre indivisible (Paso 16, 2026-11-21)', () => {
  it('emite la regla de numeración de @page acta con el consecutivo del acta', () => {
    const c = document.createElement('div');
    c.innerHTML = renderActa(ACTA);
    const regla = c.querySelector('style[data-numeracion="acta"]')?.textContent ?? '';
    expect(regla).toContain('@page acta{');
    expect(regla).toContain(ACTA.consecutivo);
    expect(regla).toContain('counter(page)');
    expect(regla).toContain('counter(pages)');
  });

  it('el recuadro de observaciones y las firmas están ANIDADOS en .doc-conjunto-cierre', () => {
    const c = document.createElement('div');
    c.innerHTML = renderActa(ACTA);
    const conjunto = c.querySelector('.doc-conjunto-cierre');
    expect(conjunto).not.toBeNull();
    expect(conjunto?.querySelector('.doc-obs')).not.toBeNull();
    expect(conjunto?.querySelector('.doc-firmas')).not.toBeNull();
    expect(conjunto?.contains(c.querySelector('.doc-obs'))).toBe(true);
    expect(conjunto?.contains(c.querySelector('.doc-firmas'))).toBe(true);
  });
});

// =================================================================================================
// EL RECUADRO DE OBSERVACIONES NO PUEDE AFIRMAR UN CUMPLIMIENTO QUE NADIE DILIGENCIO (Paso 17A)
// =================================================================================================
// Defecto que el propietario encontro imprimiendo el acta de la demostracion: la columna «Cumple
// adm.» salia «Sin dato» y el recuadro de observaciones, sobre la misma hoja y sobre las mismas
// firmas, declaraba que «todas las líneas cumplen la verificación administrativa y técnica». La
// causa era que los dos filtros del recuadro comparan con `false` y un nulo no es `false`. Estas
// pruebas fijan las dos ramas: con el dato vacio el acta lo dice, y con los dos datos diligenciados
// la frase de cierre sigue apareciendo tal como estaba.
describe('ActaRecepcionImpresa, verificación sin diligenciar (Paso 17A, 2026-11-25)', () => {
  it('no declara «sin novedades» cuando una línea trae la verificación administrativa vacía', () => {
    const acta: RecepcionDetalle = {
      ...ACTA,
      lineas: [linea({ numero_linea: 1, cumple_administrativa: null })],
    };
    const html = renderActa(acta);
    expect(html).not.toContain('La recepción se realizó sin novedades');
    expect(html).toContain('Sin dato');
  });

  it('nombra la línea y la verificación que quedó sin diligenciar', () => {
    const frases = frasesDeObservacion({
      ...ACTA,
      lineas: [linea({ numero_linea: 4, cumple_administrativa: null })],
    });
    const texto = frases.join(' ');
    expect(texto).toContain('línea 4');
    expect(texto).toContain('no tiene diligenciada la verificación administrativa');
    expect(texto).toContain('este documento no afirma su cumplimiento');
  });

  it('nombra las dos verificaciones cuando las dos están vacías', () => {
    const frases = frasesDeObservacion({
      ...ACTA,
      lineas: [
        linea({ numero_linea: 2, cumple_administrativa: null, cumple_tecnica: null }),
      ],
    });
    const texto = frases.join(' ');
    expect(texto).toContain('verificación administrativa ni la técnica');
  });

  // Control positivo del otro lado: la frase de cierre sigue saliendo cuando no hay nada que
  // observar. Sin esta prueba, un filtro mal escrito que produjera una frase SIEMPRE pasaria en
  // verde y el acta perderia su declaracion de conformidad.
  it('conserva la frase de cierre cuando las dos verificaciones vienen diligenciadas', () => {
    const frases = frasesDeObservacion({
      ...ACTA,
      lineas: [
        linea({ numero_linea: 1, cumple_administrativa: true, cumple_tecnica: true }),
      ],
    });
    expect(frases).toHaveLength(0);
    expect(renderActa(ACTA)).toContain('La recepción se realizó sin novedades');
  });
});
