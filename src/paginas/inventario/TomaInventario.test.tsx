import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Prueba de interfaz de la pantalla de toma de inventario fisico (Paso 15, M10).
//
// QUE DEMUESTRA, Y POR QUE HACE FALTA. La decision D5 -que cierra el asunto P6- separa dos
// facultades: capturar el conteo (toma_inventario/crear, del auxiliar) y cerrar la toma
// (toma_inventario/cerrar, del lider y del superadministrador), porque grabar genera los ajustes que
// modifican el inventario SIN aprobacion dual. Esta prueba falla si alguien ofrece los controles de
// cierre a quien solo puede capturar: el auxiliar veria los botones de iniciar, cancelar y grabar, y
// aunque la base lo rechazara con MDPER, la pantalla le estaria ofreciendo una operacion que no le
// corresponde y el numeral 17 lo prohibe.
//
// LO QUE ESTA PRUEBA NO DEMUESTRA, Y CONVIENE DECIRLO. No demuestra que el auxiliar no PUEDA
// grabar: eso no lo decide ninguna pantalla. Lo imponen las cinco funciones del modulo con MDPER, y
// lo demuestran las pruebas M10-12 y M10-13 del banco de base invocando las funciones directamente,
// sin pasar por la interfaz. Ocultar un control es coherencia visual con la matriz de permisos; la
// barrera es la base (CLAUDE.md, numeral critico 4).
//
// Las capas de datos se sustituyen por dobles para que la prueba no toque la red ni el cliente de
// Supabase. Lo que se ejercita es la decision de la pantalla, no la consulta.

const listarTomas = vi.fn();
const listarLineasToma = vi.fn();
const listarMovimientosPosteriores = vi.fn();
const permisos = { crear: false, cerrar: false };

vi.mock('../../api/toma', () => ({
  listarTomas: (...a: unknown[]) => listarTomas(...a),
  listarLineasToma: (...a: unknown[]) => listarLineasToma(...a),
  listarMovimientosPosteriores: (...a: unknown[]) => listarMovimientosPosteriores(...a),
  listarBaldesDelAlmacen: vi.fn(async () => []),
  iniciarToma: vi.fn(),
  agregarLineaToma: vi.fn(),
  registrarConteoToma: vi.fn(),
  cancelarToma: vi.fn(),
  grabarToma: vi.fn(),
}));

vi.mock('../../api/maestros', () => ({
  listarProductos: vi.fn(async () => []),
}));

vi.mock('../../api/parametros', () => ({
  obtenerParametros: vi.fn(async () => ({})),
  mesesSemaforoVerde: () => 6,
  mesesSemaforoAmarillo: () => 3,
  zonaHoraria: () => 'America/Bogota',
}));

vi.mock('../../api/bloqueos', () => ({
  mapaBaldesBloqueados: vi.fn(async () => new Map()),
}));

vi.mock('../../api/horaServidor', () => ({
  obtenerHoraServidor: vi.fn(async () => '2026-11-18T09:42:00-05:00'),
}));

vi.mock('../../contexto/SesionContexto', () => ({
  usePermiso: (modulo: string, accion: string) =>
    modulo === 'toma_inventario' && accion === 'crear'
      ? permisos.crear
      : modulo === 'toma_inventario' && accion === 'cerrar'
        ? permisos.cerrar
        : false,
  useSesion: () => ({
    almacenActivo: { codigo: '01', nombre: 'Almacén central' },
    // Los almacenes del selector salen del PERFIL y no del maestro, porque el maestro es legible
    // para cualquier usuario activo y el perfil trae solo los asignados (hallazgo de la auditoria
    // del Paso 15).
    perfil: {
      almacenes: [
        { codigo: '01', nombre: 'Almacén central', tipo: 'general', estado: 'activo' },
      ],
    },
    parametros: { zona_horaria: 'America/Bogota' },
  }),
}));

const { default: TomaInventario } = await import('./TomaInventario');

const TOMA_ABIERTA = {
  id: 7,
  almacen_codigo: '01',
  almacen_nombre: 'Almacén central',
  almacen_tipo: 'general',
  nombre: 'Arqueo trimestral',
  estado: 'en_conteo' as const,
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
  lineas_total: 2,
  lineas_pendientes: 0,
  lineas_sin_diferencia: 1,
  lineas_faltante: 1,
  lineas_sobrante: 0,
  lineas_desactualizadas: 0,
  lineas_ajuste_distinto: 0,
  unidades_netas: -3,
  unidades_ajuste: -3,
};

const LINEA_SIN_DIFERENCIA = {
  id: 101,
  toma_id: 7,
  almacen_codigo: '01',
  toma_estado: 'en_conteo' as const,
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
  clasificacion: 'sin_diferencia' as const,
  ajuste_previsto: 0,
  ajuste_difiere: false,
  desactualizada: false,
};

const LINEA_DESACTUALIZADA = {
  ...LINEA_SIN_DIFERENCIA,
  id: 102,
  producto_codigo: 'PR-000118',
  producto_descripcion: 'Cefazolina 1 g polvo para inyección',
  lote: 'DEMO-B1',
  saldo_teorico: 100,
  conteo_fisico: 97,
  saldo_actual: 90,
  diferencia_calculada: -3,
  clasificacion: 'faltante' as const,
  marca_kardex_linea: 1200,
  desactualizada: true,
};

let contenedor: HTMLDivElement;
let raiz: Root;

function montar() {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  act(() => {
    raiz.render(
      <QueryClientProvider client={cliente}>
        <MemoryRouter>
          <TomaInventario />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

// Se espera por la CONDICION y no por un numero fijo de ciclos de microtarea: cuantos necesita
// TanStack Query para pasar de "cargando" a "con datos" no es algo que la prueba pueda fijar, y una
// prueba que pasa a veces no sirve de nada. Mismo criterio que la prueba de la bandeja del Paso 14.
async function esperarTexto(fragmento: string, intentos = 60) {
  for (let i = 0; i < intentos; i += 1) {
    if ((contenedor.textContent ?? '').includes(fragmento)) {
      return;
    }
    await act(async () => {
      await new Promise((resolver) => setTimeout(resolver, 0));
    });
  }
  throw new Error(
    `La pantalla nunca mostro "${fragmento}". Texto dibujado: ${contenedor.textContent}`,
  );
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  listarTomas.mockReset();
  listarLineasToma.mockReset();
  listarMovimientosPosteriores.mockReset();
  listarTomas.mockResolvedValue([TOMA_ABIERTA]);
  listarLineasToma.mockResolvedValue([LINEA_SIN_DIFERENCIA, LINEA_DESACTUALIZADA]);
  listarMovimientosPosteriores.mockResolvedValue([]);
  permisos.crear = true;
  permisos.cerrar = false;
  contenedor = document.createElement('div');
  document.body.appendChild(contenedor);
  raiz = createRoot(contenedor);
});

afterEach(() => {
  act(() => raiz.unmount());
  contenedor.remove();
});

describe('TomaInventario, visibilidad por permiso (decision D5, asunto P6)', () => {
  it('el auxiliar, que solo captura, NO ve iniciar, cancelar ni grabar', async () => {
    permisos.crear = true;
    permisos.cerrar = false;
    montar();
    await esperarTexto('Conteo físico');
    const texto = contenedor.textContent ?? '';

    expect(texto).not.toContain('Iniciar toma');
    expect(texto).not.toContain('Grabar toma y generar ajustes');
    expect(texto).not.toContain('Cancelar toma');
    // Y se le explica a quien avisar, en lugar de dejarlo sin saber por que no esta el boton.
    expect(texto).toContain('facultad del líder de almacén');
  });

  it('el auxiliar SI ve el campo de captura del conteo', async () => {
    permisos.crear = true;
    permisos.cerrar = false;
    montar();
    // Se espera por una FILA y no por el titulo de la tarjeta: «Conteo físico» es tambien el titulo
    // y el rotulo de columna, de modo que aparece antes de que las lineas lleguen y la afirmacion se
    // evaluaria sobre una tabla todavia vacia. Es la misma leccion de la prueba de la bandeja del
    // Paso 14: se espera por la condicion que la afirmacion necesita.
    await esperarTexto('DEMO-A1');
    // El campo de captura dentro de la tabla, con el estilo del sistema (clase inp), que fue el
    // hallazgo del Paso 13.
    const campos = contenedor.querySelectorAll('input.inp');
    expect(campos.length).toBe(2);
  });

  it('el lider, que puede cerrar, ve iniciar, cancelar y grabar', async () => {
    permisos.crear = true;
    permisos.cerrar = true;
    montar();
    await esperarTexto('Conteo físico');
    const texto = contenedor.textContent ?? '';

    expect(texto).toContain('Iniciar toma');
    expect(texto).toContain('Grabar toma y generar ajustes');
    expect(texto).toContain('Cancelar toma');
  });

  it('quien no puede capturar no ve campos de captura, pero si las cifras', async () => {
    permisos.crear = false;
    permisos.cerrar = true;
    montar();
    await esperarTexto('DEMO-A1');
    expect(contenedor.querySelectorAll('input.inp').length).toBe(0);
    // Las cifras se siguen viendo: quien graba tiene que poder revisar lo que se conto.
    expect(contenedor.textContent ?? '').toContain('Acetaminofén 500 mg tableta');
  });
});

describe('TomaInventario, la advertencia de movimiento durante la toma', () => {
  it('marca la linea desactualizada con su palabra y no solo con un color', async () => {
    montar();
    await esperarTexto('DEMO-B1');
    expect(contenedor.textContent ?? '').toContain('Exige reconteo');
  });

  it('ofrece revisar esa linea en el kardex, con un enlace que lleva al balde', async () => {
    // El enlace tiene que llevar a algo: el kardex se abre ya filtrado por producto, lote y almacen
    // (soporte agregado en este mismo paso). Un enlace a un formulario en blanco seria peor que
    // ninguno.
    montar();
    await esperarTexto('Exige reconteo');
    const enlace = contenedor.querySelector('a[href*="/kardex"]');
    expect(enlace).not.toBeNull();
    const href = enlace?.getAttribute('href') ?? '';
    expect(href).toContain('producto=PR-000118');
    expect(href).toContain('lote=DEMO-B1');
    expect(href).toContain('almacen=01');
  });

  it('impide grabar mientras haya lineas desactualizadas, y dice por que', async () => {
    permisos.cerrar = true;
    listarTomas.mockResolvedValue([{ ...TOMA_ABIERTA, lineas_desactualizadas: 1 }]);
    montar();
    await esperarTexto('Todavía no se puede grabar');
    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('exigen reconteo');

    const boton = [...contenedor.querySelectorAll('button')].find((b) =>
      (b.textContent ?? '').includes('Grabar toma'),
    );
    expect(boton).toBeDefined();
    expect(boton?.disabled).toBe(true);
  });

  it('advierte cuando el ajuste no sera igual a la diferencia contada', async () => {
    // El hallazgo grave de la auditoria del Paso 15: la pantalla mostraba la diferencia contra la
    // fotografia y la base aplica el ajuste contra el saldo vigente.
    listarLineasToma.mockResolvedValue([
      {
        ...LINEA_SIN_DIFERENCIA,
        saldo_actual: 834,
        ajuste_previsto: -734,
        ajuste_difiere: true,
      },
    ]);
    montar();
    await esperarTexto('El ajuste no será igual a la diferencia contada');
    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('-734');
    expect(texto).toContain('El conteo es el correcto');
  });

  it('dice en voz alta que no pudo consultar los movimientos posteriores', async () => {
    // Si esa consulta falla y la pantalla callara, el criterio 2 de la ficha quedaria sin cumplir y
    // el operario veria una pantalla identica a la de una toma sin movimientos.
    listarMovimientosPosteriores.mockRejectedValue(new Error('sin conexion'));
    montar();
    await esperarTexto('No se pudo consultar si entraron movimientos');
  });

  it('no deja imprimir la hoja mientras las lineas no esten cargadas', async () => {
    // Antes imprimia una hoja con la tabla VACIA y el pie diciendo cuantas referencias habia.
    listarLineasToma.mockRejectedValue(new Error('sin conexion'));
    montar();
    await esperarTexto('No se pudo leer el detalle');
    const boton = [...contenedor.querySelectorAll('button')].find((b) =>
      (b.textContent ?? '').includes('Imprimir hoja de conteo'),
    );
    expect(boton?.disabled).toBe(true);
  });

  it('lista los documentos que entraron despues de la fotografia', async () => {
    listarMovimientosPosteriores.mockResolvedValue([
      {
        toma_id: 7,
        documento_consecutivo: 'AE-2026-000014',
        documento_tipo: 'acta_entrega',
        fecha_documento: '2026-11-18',
        movimientos: 1,
        primer_movimiento: 1301,
        primera_fecha_hora: '2026-11-18T09:10:00-05:00',
      },
    ]);
    montar();
    await esperarTexto('Se registraron movimientos durante la toma');
    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('AE-2026-000014');
    expect(texto).toContain('Revíselos antes de grabar');
  });

  it('con la toma al dia y sin bloqueos, el boton de grabar queda habilitado', async () => {
    // Control positivo: sin el, las afirmaciones de arriba pasarian igual con un boton
    // permanentemente deshabilitado.
    permisos.cerrar = true;
    montar();
    await esperarTexto('Efecto al grabar la toma');
    const boton = [...contenedor.querySelectorAll('button')].find((b) =>
      (b.textContent ?? '').includes('Grabar toma'),
    );
    expect(boton?.disabled).toBe(false);
    expect(contenedor.textContent ?? '').not.toContain('Todavía no se puede grabar');
  });
});

describe('TomaInventario, el bloque de efecto y el resumen', () => {
  it('explica el efecto de grabar y por que no hay aprobacion dual', async () => {
    montar();
    await esperarTexto('Efecto al grabar la toma');
    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('exactamente en lo contado');
    expect(texto).toContain('conteo físico firmado es el soporte');
  });

  it('muestra el resumen de diferencias con sus cinco conteos', async () => {
    montar();
    await esperarTexto('Resumen de diferencias');
    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('Referencias sin diferencia');
    expect(texto).toContain('Referencias con faltante');
    expect(texto).toContain('Referencias con sobrante');
    expect(texto).toContain('Referencias pendientes de conteo');
    // El rotulo paso a decir «contadas» porque el resumen distingue desde la auditoria del Paso 15
    // dos cifras: lo que el operario conto, contra la fotografia, y lo que el grabado va a mover,
    // contra el saldo vigente. La segunda fila solo se dibuja cuando no coinciden.
    expect(texto).toContain('Unidades netas contadas');
    expect(texto).not.toContain('Unidades que se van a ajustar');
  });

  it('no muestra ningun dato de valor (regla innegociable 9)', async () => {
    montar();
    await esperarTexto('DEMO-A1');
    const texto = contenedor.textContent ?? '';
    expect(texto).not.toContain('$');
    expect(texto.toLowerCase()).not.toContain('valor unitario');
  });
});

// =================================================================================================
// EL CASO EXACTO DEL RECORRIDO MANUAL DEL PASO 15: LA ETIQUETA AFIRMABA UN AJUSTE QUE NO OCURRE
// =================================================================================================
// Lo encontro el propietario el 2026-11-20 y es de la familia del asunto P35: la pantalla afirmaba
// un hecho falso. Fotografia 30 del lote DEMO-PROX1, una salida de 10 registrada durante la toma
// deja el saldo del sistema en 20, el operario recuenta 20. La linea mostraba diferencia -10,
// «Ajuste: 0» y la etiqueta «Faltante, genera ajuste»: no se va a generar ningun ajuste, porque el
// ajuste contra el saldo vigente es cero.
//
// LA PRUEBA SE HACE SOBRE LA PANTALLA MONTADA y no solo sobre la funcion, porque lo que el
// propietario leyo fue el distintivo dibujado. clasificacion.test.ts prueba la decision; esta prueba
// comprueba que la decision llega al papel de la pantalla.
const TOMA_AJUSTE_CERO = {
  ...TOMA_ABIERTA,
  lineas_total: 1,
  lineas_sin_diferencia: 0,
  lineas_faltante: 1,
  lineas_sobrante: 0,
  lineas_ajuste_distinto: 1,
  unidades_netas: -10,
  unidades_ajuste: 0,
};

const LINEA_AJUSTE_CERO = {
  ...LINEA_SIN_DIFERENCIA,
  id: 103,
  lote: 'DEMO-PROX1',
  saldo_teorico: 30,
  conteo_fisico: 20,
  saldo_actual: 20,
  diferencia_calculada: -10,
  clasificacion: 'faltante' as const,
  ajuste_previsto: 0,
  ajuste_difiere: true,
  desactualizada: false,
};

describe('TomaInventario, una linea con faltante cuyo ajuste real es cero', () => {
  beforeEach(() => {
    listarTomas.mockResolvedValue([TOMA_AJUSTE_CERO]);
    listarLineasToma.mockResolvedValue([LINEA_AJUSTE_CERO]);
    permisos.crear = true;
    permisos.cerrar = true;
  });

  it('NO afirma que se genera un ajuste, y conserva la palabra «Faltante»', async () => {
    montar();
    await esperarTexto('DEMO-PROX1');
    const texto = contenedor.textContent ?? '';
    // La afirmacion central: la etiqueta no promete un ajuste que no va a ocurrir.
    expect(texto).not.toContain('Faltante, genera ajuste');
    // Y la clasificacion contra la fotografia SE CONSERVA, porque es la que pide el criterio 1 de
    // la ficha M10: el operario conto diez unidades menos de las que el sistema decia al empezar.
    expect(texto).toContain('Faltante');
  });

  it('muestra la cifra del ajuste real, que es cero, junto a la diferencia contada', async () => {
    montar();
    await esperarTexto('DEMO-PROX1');
    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('-10');
    expect(texto).toContain('Ajuste: 0');
  });

  it('el resumen dice que el grabado no va a mover ninguna existencia', async () => {
    montar();
    await esperarTexto('Resumen de diferencias');
    const texto = contenedor.textContent ?? '';
    // Las dos cifras se dibujan, porque no coinciden.
    expect(texto).toContain('Unidades netas contadas');
    expect(texto).toContain('Unidades que se van a ajustar');
    // Y la aclaracion impide leer el cero como una alarma.
    expect(texto).toContain('no va a mover ninguna existencia');
  });

  it('el bloque de efecto al grabar advierte que el ajuste no sera igual a lo contado', async () => {
    montar();
    // Se espera por la ADVERTENCIA y no por el titulo de la tarjeta: el titulo se dibuja con la
    // cabecera de la toma, que llega antes que las lineas, y la advertencia se deriva de las lineas.
    // Esperar el titulo dejaba pasar la prueba con la lista de lineas todavia vacia.
    await esperarTexto('El ajuste no será igual a la diferencia contada');
    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('El ajuste no será igual a la diferencia contada');
    // El texto general tampoco atribuye la ausencia de movimiento solo a las lineas sin diferencia.
    expect(texto).toContain('ajuste resulta cero no generan ningún movimiento');
  });
});

// =================================================================================================
// EL SENTIDO CONTRARIO EN LA PANTALLA: SIN DIFERENCIA CONTRA LA FOTOGRAFIA, PERO CON AJUSTE REAL
// =================================================================================================
// La senalo la auditoria de interfaz del 2026-11-20: la pantalla no tenia prueba de este caso, que es
// el peligroso de los dos. El estante coincide con la fotografia -el operario no encuentra nada raro-
// pero el saldo del sistema se movio durante la toma, de modo que el grabado SI va a escribir un
// movimiento. Una etiqueta que dijera solo «Sin diferencia» ocultaria un ajuste que ocurre.
const TOMA_SIN_DIF_CON_AJUSTE = {
  ...TOMA_ABIERTA,
  lineas_total: 1,
  lineas_sin_diferencia: 1,
  lineas_faltante: 0,
  lineas_sobrante: 0,
  lineas_ajuste_distinto: 1,
  unidades_netas: 0,
  unidades_ajuste: 15,
};

const LINEA_SIN_DIF_CON_AJUSTE = {
  ...LINEA_SIN_DIFERENCIA,
  id: 104,
  lote: 'DEMO-OCULTO',
  saldo_teorico: 100,
  conteo_fisico: 100,
  saldo_actual: 85,
  diferencia_calculada: 0,
  clasificacion: 'sin_diferencia' as const,
  ajuste_previsto: 15,
  ajuste_difiere: true,
  desactualizada: false,
};

describe('TomaInventario, una linea sin diferencia cuyo ajuste real no es cero', () => {
  beforeEach(() => {
    listarTomas.mockResolvedValue([TOMA_SIN_DIF_CON_AJUSTE]);
    listarLineasToma.mockResolvedValue([LINEA_SIN_DIF_CON_AJUSTE]);
    permisos.crear = true;
    permisos.cerrar = true;
  });

  it('SI anuncia el ajuste, en lugar de decir solo «Sin diferencia»', async () => {
    montar();
    await esperarTexto('DEMO-OCULTO');
    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('Sin diferencia, genera ajuste');
    expect(texto).toContain('Ajuste: +15');
  });

  it('y la nota del resumen dice cuantas lineas se van a mover', async () => {
    montar();
    await esperarTexto('1 línea(s)');
    const texto = contenedor.textContent ?? '';
    expect(texto).toContain('Unidades que se van a ajustar');
    expect(texto).not.toContain('no va a mover ninguna existencia');
  });
});
