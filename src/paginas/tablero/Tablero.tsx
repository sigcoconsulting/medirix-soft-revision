import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { obtenerConfiguracion } from '../../api/configuracion';
import { listarAreas } from '../../api/maestros';
import {
  FILTROS_NO_APLICABLES,
  enlaceDeAlerta,
  listarAlertasTablero,
  listarConsumoPorAreaTablero,
  listarDesempenoTablero,
  listarExistenciasTablero,
  listarInmovilizadoTablero,
  listarRotacionTablero,
  listarTendenciaConsumoTablero,
  obtenerEncabezadoTablero,
  obtenerHistoricoTablero,
} from '../../api/tablero';
import type {
  AlertaTablero,
  BloqueTablero,
  FilaDesempeno,
  FilaExistencias,
  FilaRotacion,
  FiltrosTablero,
  SeveridadAlerta,
  TipoAlerta,
} from '../../api/tablero';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import BarraProporcion from '../../componentes/datos/BarraProporcion';
import IndicadorClave from '../../componentes/datos/IndicadorClave';
import Tabla from '../../componentes/datos/Tabla';
import type { ColumnaTabla } from '../../componentes/datos/Tabla';
import Pagina from '../../componentes/estructura/Pagina';
import CampoFecha from '../../componentes/formulario/CampoFecha';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import { ETIQUETA_CATEGORIA } from '../../componentes/IconosCategoria';
import {
  IconoBajas,
  IconoCuarentena,
  IconoExportar,
  IconoKardex,
  IconoOrdenes,
  IconoReloj,
  IconoTablero,
  IconoVencidos,
} from '../../componentes/Iconos';
import { useSesion, usePermiso } from '../../contexto/SesionContexto';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import {
  AVISO_SIN_DIA_INSTITUCIONAL,
  sumarDiasADia,
} from '../../dominio/hoyInstitucional';
import { formatearFecha, formatearFechaHora } from '../../dominio/fechas';
import { exportarBloqueTablero, ETIQUETA_FRANJA } from './exportarTablero';

// =================================================================================================
// TABLERO DE INDICADORES (M11, Paso 17A)
// =================================================================================================
// ESTA PANTALLA NO CALCULA NINGUN INDICADOR. Todo lo que muestra lo devuelve la base ya agregado
// (decision T1 y numeral critico 4 del contrato): los porcentajes, los promedios, las franjas de
// semaforizacion, la advertencia de historico insuficiente y hasta el ORDEN de criticidad de las
// alertas vienen calculados. Lo unico que esta pantalla hace con las cifras es presentarlas y
// contar cuantas filas de cada tipo de alerta llegaron, que no es recalcular un indicador sino
// contar lo que la base ya decidio mostrar.
//
// POR QUE IMPORTA TANTO AQUI. Es el numeral 7 del contrato en su forma mas peligrosa: un tablero es
// precisamente una pantalla que DEDUCE conclusiones de datos, y la seguridad de fila esta hecha para
// que no vea todo. Una alerta de solicitudes pendientes calculada leyendo `solicitud_aprobacion`
// mostraria a cada usuario solo las suyas -justo las que NO debe decidir, por la aprobacion dual- y
// callaria las que si. De ahi que la alerta la calcule la base, que ve todo, y que la pantalla no
// tenga ninguna rama propia sobre esos datos.
//
// LA EXPORTACION TOTAL VIVE EN SU PROPIA PANTALLA. De la exportacion, aqui solo vive el encabezado:
// la fecha de la ultima exportacion y su alerta cuando pasan mas dias de los del parametro, mas un
// enlace a «Exportar datos» (Paso 17B) para quien tiene la facultad. Tras exportar, esa pantalla
// invalida la consulta ['tablero-encabezado'], de modo que la nueva fecha y el fin de la alerta los
// vuelve a decir la base.

const DIAS_PERIODO_POR_OMISION = 90;

// Rotulo legible de cada tipo de alerta. La pantalla NO decide el orden ni la severidad: los trae la
// base en las columnas `orden` y `severidad` (decision T4).
const ETIQUETA_TIPO_ALERTA: Record<TipoAlerta, string> = {
  lote_vencido: 'Vencido',
  solicitud_pendiente: 'Por aprobar',
  cuarentena: 'En cuarentena',
  por_vencer: 'Próximo a vencer',
  bajo_minimo: 'Bajo mínimo',
  solicitud_area: 'Entrega pendiente',
};

const COLOR_SEVERIDAD: Record<SeveridadAlerta, 'negro' | 'rojo' | 'amarillo' | 'info'> = {
  negro: 'negro',
  rojo: 'rojo',
  amarillo: 'amarillo',
  info: 'info',
};

const ICONO_TIPO_ALERTA: Record<TipoAlerta, JSX.Element> = {
  lote_vencido: <IconoVencidos />,
  solicitud_pendiente: <IconoBajas />,
  cuarentena: <IconoCuarentena />,
  por_vencer: <IconoReloj />,
  bajo_minimo: <IconoOrdenes />,
  solicitud_area: <IconoKardex />,
};

// Presentacion de una cifra con punto de miles y coma decimal, como la maqueta aprobada.
//
// NO SE USA toLocaleString, Y LA RAZON NO ES EL GUARDIAN. Pedirle el formato al equipo hace que la
// misma cifra salga distinta segun la configuracion regional del computador del operario y segun la
// biblioteca de internacionalizacion que el navegador traiga: el separador de miles cambia, y con el
// la lectura de una cifra que un auditor puede estar comparando contra el kardex. La conversion de
// aqui es deterministica y da el mismo resultado en todos los equipos. Es ademas coherente con el
// criterio del asunto P42 para las fechas: lo que el equipo del operario decide, no lo decide el
// sistema.
function cifra(valor: number | null | undefined, decimales = 0): string {
  if (valor === null || valor === undefined || !Number.isFinite(valor)) {
    return '—';
  }
  const fijo = Math.abs(valor).toFixed(decimales);
  const partes = fijo.split('.');
  const entera = (partes[0] ?? '').replace(/B(?=(d{3})+(?!d))/g, '.');
  const decimal = partes[1];
  return (valor < 0 ? '-' : '') + entera + (decimal ? ',' + decimal : '');
}

// Presenta el valor de un indicador de desempeno segun su formato. UN INDICADOR NO MEDIBLE NO SE
// MUESTRA COMO CERO: se muestra como «No medible» y la nota de la base dice por que. Cero por ciento
// de cumplimiento y «ninguna orden declaro fecha comprometida» son hechos distintos.
function valorDesempeno(d: FilaDesempeno): string {
  if (!d.aplicable || d.valor === null) {
    return 'No medible';
  }
  switch (d.formato) {
    case 'porcentaje':
      return `${cifra(d.valor, 1)} %`;
    case 'dias':
      return `${cifra(d.valor, 1)} días`;
    case 'unidades':
      return cifra(d.valor, 0);
    case 'conteo':
      return cifra(d.valor, 0);
  }
}

// Aviso de los filtros que no aplican a un bloque (decision T3). La lista vive en la capa de datos,
// en un solo sitio, porque el Excel escribe exactamente lo mismo.
function AvisoFiltroNoAplicable({ bloque }: { bloque: BloqueTablero }) {
  const avisos = Object.values(FILTROS_NO_APLICABLES[bloque]).filter(Boolean) as string[];
  if (avisos.length === 0) {
    return null;
  }
  return (
    <Aviso nivel="informacion" titulo="Filtros que no aplican a este bloque" comoBloque>
      <ul>
        {avisos.map((a) => (
          <li key={a}>{a}</li>
        ))}
      </ul>
    </Aviso>
  );
}

export default function Tablero() {
  const { perfil } = useSesion();
  const puedeDecidir = usePermiso('solicitudes', 'decidir');
  // QUIEN PUEDE CREAR ORDENES DE PEDIDO es quien recibe la alerta y la tarjeta de bajo stock
  // minimo. La BASE ya no le envia esa alerta a quien no tiene la facultad (migracion 0046,
  // decision T4), de modo que la cuenta de la tarjeta le saldria cero; y un cero es una afirmacion
  // FALSA -diria que ningun producto esta bajo minimo- donde lo cierto es que esa pregunta no le
  // corresponde. La tarjeta no se muestra, con el mismo criterio con el que la de aprobaciones
  // pendientes se reemplaza por la de cuarentena para quien no decide.
  const puedeCrearOrdenes = usePermiso('ordenes', 'crear');
  const puedeExportar = usePermiso('exportacion', 'ejecutar');
  const dia = useHoyInstitucional();

  const almacenes = useMemo(() => perfil?.almacenes ?? [], [perfil]);
  const areas = useQuery({ queryKey: ['areas'], queryFn: listarAreas });
  const configuracion = useQuery({
    queryKey: ['configuracion'],
    queryFn: obtenerConfiguracion,
  });

  // EL PERIODO POR OMISION SE DERIVA DEL DIA INSTITUCIONAL, nunca del reloj del equipo (asunto P42).
  // Mientras no se sepa que dia es hoy en la institucion, no se propone ningun periodo y no se
  // dispara ninguna consulta: un tablero que calculara sobre un periodo tomado del computador del
  // operario mostraria cifras distintas segun la zona horaria de quien mira.
  const [borrador, setBorrador] = useState<FiltrosTablero | null>(null);
  const [filtros, setFiltros] = useState<FiltrosTablero | null>(null);

  useEffect(() => {
    if (dia.hoy === null || borrador !== null) {
      return;
    }
    const desde = sumarDiasADia(dia.hoy, -(DIAS_PERIODO_POR_OMISION - 1));
    const inicial: FiltrosTablero = {
      desde: desde ?? dia.hoy,
      hasta: dia.hoy,
      almacen: '',
      categoria: '',
      area: '',
    };
    setBorrador(inicial);
    setFiltros(inicial);
  }, [dia.hoy, borrador]);

  const habilitado = filtros !== null;
  const clave = useMemo(
    () =>
      filtros
        ? [filtros.desde, filtros.hasta, filtros.almacen, filtros.categoria, filtros.area]
        : ['sin-filtros'],
    [filtros],
  );

  const encabezado = useQuery({
    queryKey: ['tablero-encabezado'],
    queryFn: obtenerEncabezadoTablero,
  });
  const historico = useQuery({
    queryKey: ['tablero-historico', filtros?.almacen ?? ''],
    queryFn: () => obtenerHistoricoTablero(filtros as FiltrosTablero),
    enabled: habilitado,
  });
  const alertas = useQuery({
    queryKey: ['tablero-alertas', ...clave],
    queryFn: () => listarAlertasTablero(filtros as FiltrosTablero),
    enabled: habilitado,
  });
  const existencias = useQuery({
    queryKey: ['tablero-existencias', ...clave],
    queryFn: () => listarExistenciasTablero(filtros as FiltrosTablero),
    enabled: habilitado,
  });
  const inmovilizado = useQuery({
    queryKey: ['tablero-inmovilizado', ...clave],
    queryFn: () => listarInmovilizadoTablero(filtros as FiltrosTablero),
    enabled: habilitado,
  });
  const rotacion = useQuery({
    queryKey: ['tablero-rotacion', ...clave],
    queryFn: () => listarRotacionTablero(filtros as FiltrosTablero),
    enabled: habilitado,
  });
  const consumoArea = useQuery({
    queryKey: ['tablero-consumo-area', ...clave],
    queryFn: () => listarConsumoPorAreaTablero(filtros as FiltrosTablero),
    enabled: habilitado,
  });
  const tendencia = useQuery({
    queryKey: ['tablero-tendencia', ...clave],
    queryFn: () => listarTendenciaConsumoTablero(filtros as FiltrosTablero),
    enabled: habilitado,
  });
  const desempeno = useQuery({
    queryKey: ['tablero-desempeno', ...clave],
    queryFn: () => listarDesempenoTablero(filtros as FiltrosTablero),
    enabled: habilitado,
  });

  const filasAlerta = alertas.data ?? [];
  const cuenta = (tipo: TipoAlerta) => filasAlerta.filter((a) => a.tipo === tipo).length;
  const porVencerRojo = filasAlerta.filter(
    (a) => a.tipo === 'por_vencer' && a.severidad === 'rojo',
  ).length;

  function aplicar() {
    if (borrador) {
      setFiltros({ ...borrador });
    }
  }

  function exportar(bloque: BloqueTablero) {
    if (!filtros || !dia.horaServidor) {
      return;
    }
    const almacen = almacenes.find((a) => a.codigo === filtros.almacen) ?? null;
    const area = (areas.data ?? []).find((a) => a.id === filtros.area) ?? null;
    exportarBloqueTablero({
      bloque,
      configuracion: configuracion.data ?? null,
      filtros,
      almacenNombre: almacen?.nombre ?? null,
      areaNombre: area?.nombre ?? null,
      horaServidor: dia.horaServidor,
      historico: historico.data ?? null,
      alertas: filasAlerta,
      existencias: existencias.data ?? [],
      inmovilizado: inmovilizado.data ?? [],
      rotacion: rotacion.data ?? [],
      consumoPorArea: consumoArea.data ?? [],
      tendencia: tendencia.data ?? [],
      desempeno: desempeno.data ?? [],
    });
  }

  function BotonExcel({ bloque }: { bloque: BloqueTablero }) {
    return (
      <Boton
        variante="secundaria"
        tamano="pequeno"
        icono={<IconoExportar />}
        disabled={!filtros || !dia.horaServidor}
        onClick={() => exportar(bloque)}
      >
        Exportar a Excel
      </Boton>
    );
  }

  // -----------------------------------------------------------------------------------------------
  // Encabezado de la pagina: la ultima exportacion y su alerta
  // -----------------------------------------------------------------------------------------------
  const enc = encabezado.data ?? null;
  const textoUltimaExportacion = !enc
    ? 'Consultando el registro de exportaciones…'
    : enc.ultima_exportacion === null
      ? 'Sin exportaciones registradas'
      : `Última exportación: ${formatearFechaHora(enc.ultima_exportacion)}`;

  const columnasAlertas: ColumnaTabla<AlertaTablero>[] = [
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (a) => (
        <Chip color={COLOR_SEVERIDAD[a.severidad]} icono={ICONO_TIPO_ALERTA[a.tipo]}>
          {ETIQUETA_TIPO_ALERTA[a.tipo]}
        </Chip>
      ),
    },
    {
      clave: 'producto',
      encabezado: 'Producto',
      celda: (a) => (
        <span className="t-strong">
          {a.producto_descripcion ?? a.producto_codigo ?? '—'}
        </span>
      ),
    },
    {
      clave: 'categoria',
      encabezado: 'Categoría',
      celda: (a) =>
        a.categoria ? (ETIQUETA_CATEGORIA[a.categoria] ?? a.categoria) : '—',
    },
    {
      clave: 'lote',
      encabezado: 'Lote',
      celda: (a) => <span className="t-mono">{a.lote ?? '—'}</span>,
    },
    {
      clave: 'vence',
      encabezado: 'Vence',
      // TRES CASOS Y NO DOS, Y LA DIFERENCIA NO ES DE REDACCION. «No aplica» solo es cierto para un
      // lote que de verdad no tiene fecha de vencimiento, que es el del insumo sin control de lote.
      // Una fila que NO ES DE UN LOTE -el bajo stock minimo, que es una alerta de producto- no
      // tiene nada a lo que la fecha pudiera aplicar, y escribir «No aplica» alli afirma algo sobre
      // un lote que no existe; lleva el guion que esta tabla ya usa para el dato ausente. Y la
      // fecha de la solicitud pendiente SI llega: la base la resuelve con vencimiento_de_lote
      // (migracion 0046), porque en una baja por vencimiento esa fecha es la razon del tramite.
      celda: (a) => (
        <span className="t-mono">
          {a.fecha_vencimiento
            ? formatearFecha(a.fecha_vencimiento)
            : a.lote
              ? 'No aplica'
              : '—'}
        </span>
      ),
    },
    {
      clave: 'dias',
      encabezado: 'Días',
      numerica: true,
      celda: (a) => (a.dias_restantes === null ? '—' : cifra(a.dias_restantes)),
    },
    {
      clave: 'cantidad',
      encabezado: 'Cantidad',
      numerica: true,
      celda: (a) =>
        a.cantidad === null ? '—' : `${cifra(a.cantidad)} ${a.unidad_base ?? ''}`.trim(),
    },
    {
      clave: 'almacen',
      encabezado: 'Almacén',
      celda: (a) =>
        a.almacen_codigo
          ? `${a.almacen_codigo} ${a.almacen_nombre ?? ''}`.trim()
          : 'Todo el alcance',
    },
    {
      clave: 'detalle',
      encabezado: 'Detalle',
      celda: (a) => <span className="t-sec">{a.detalle ?? ''}</span>,
    },
    {
      clave: 'accion',
      encabezado: 'Acción sugerida',
      // EL ENLACE Y SU CONTEXTO LOS DECIDE LA BASE (decision T4): la ruta que resuelve la alerta y
      // los datos que esa pantalla sabe recibir. La pantalla solo los compone. Asi la prueba del
      // banco puede demostrar que cada tipo de alerta trae su enlace, sin depender de la interfaz.
      celda: (a) => (
        <Link className="btn btn-sec btn-sm" to={enlaceDeAlerta(a)}>
          {a.accion}
        </Link>
      ),
    },
  ];

  const existenciasPorDimension = (dimension: FilaExistencias['dimension']) =>
    (existencias.data ?? []).filter((e) => e.dimension === dimension);

  const totales = existenciasPorDimension('total').filter((e) => e.clave === 'total');
  const inactivas = existenciasPorDimension('total').filter(
    (e) => e.clave === 'inactivas_con_existencia',
  );

  // Barras de composicion. EL MAXIMO SE CALCULA DENTRO DE CADA UNIDAD DE MEDIDA, porque comparar la
  // longitud de una barra de ampollas con una de cajas invitaria a leer una proporcion que no existe
  // (decision T2).
  function Composicion({
    titulo,
    filas,
    etiquetar,
  }: {
    titulo: string;
    filas: FilaExistencias[];
    etiquetar: (f: FilaExistencias) => string;
  }) {
    const unidades = [...new Set(filas.map((f) => f.unidad_base))].sort();
    if (filas.length === 0) {
      return (
        <div>
          <div className="mini-t">{titulo}</div>
          <p className="t-sec">Sin existencia en el alcance consultado.</p>
        </div>
      );
    }
    return (
      <div>
        <div className="mini-t">{titulo}</div>
        {unidades.map((u) => {
          const deLaUnidad = filas.filter((f) => f.unidad_base === u);
          const maximo = Math.max(...deLaUnidad.map((f) => f.unidades), 0);
          return (
            <div key={u} style={{ marginBottom: 12 }}>
              <div className="t-sec" style={{ fontSize: 12, marginBottom: 4 }}>
                Unidad base: {u}
              </div>
              {deLaUnidad.map((f) => (
                <BarraProporcion
                  key={`${f.clave}-${u}`}
                  valor={f.unidades}
                  total={maximo}
                  izquierda={etiquetar(f)}
                  derecha={`${cifra(f.unidades)} ${u}`}
                />
              ))}
            </div>
          );
        })}
      </div>
    );
  }

  const columnasRotacion: ColumnaTabla<FilaRotacion>[] = [
    { clave: 'producto_codigo', encabezado: 'Producto' },
    { clave: 'producto_descripcion', encabezado: 'Descripción' },
    {
      clave: 'categoria',
      encabezado: 'Categoría',
      celda: (r) => ETIQUETA_CATEGORIA[r.categoria] ?? r.categoria,
    },
    { clave: 'unidad_base', encabezado: 'Unidad base' },
    {
      clave: 'consumo',
      encabezado: 'Consumo del periodo',
      numerica: true,
      celda: (r) => cifra(r.consumo),
    },
    {
      clave: 'consumo_diario',
      encabezado: 'Promedio diario',
      numerica: true,
      celda: (r) => cifra(r.consumo_diario, 2),
    },
    { clave: 'saldo', encabezado: 'Saldo', numerica: true, celda: (r) => cifra(r.saldo) },
    {
      clave: 'cobertura_dias',
      encabezado: 'Cobertura en días',
      numerica: true,
      // SIN CONSUMO NO ES CERO NI INFINITO: no es calculable. Se escribe con palabras para que
      // nadie decida una compra con un numero que el sistema no pudo calcular.
      celda: (r) =>
        r.sin_consumo ? (
          <span className="t-sec">Sin consumo en el periodo</span>
        ) : (
          cifra(r.cobertura_dias, 1)
        ),
    },
  ];

  const sinDiaInstitucional = dia.fallo;

  return (
    <Pagina
      titulo="Tablero de control"
      descripcion="Estado del inventario, alertas y desempeño del proceso. Los indicadores no incluyen valores monetarios porque el inventario no se valoriza."
      acciones={
        <>
          <Chip color={enc?.alerta ? 'rojo' : 'info'} icono={<IconoExportar />}>
            {textoUltimaExportacion}
          </Chip>
          {puedeExportar ? (
            <Link
              className="btn btn-sec"
              to="/exportar"
              style={{ textDecoration: 'none' }}
            >
              <IconoExportar />
              Ir a Exportar datos
            </Link>
          ) : null}
        </>
      }
    >
      {sinDiaInstitucional ? (
        <Aviso nivel="advertencia" titulo="No se pudo establecer la fecha institucional">
          {AVISO_SIN_DIA_INSTITUCIONAL} Sin ese dato el tablero no propone ningún periodo
          y no consulta ningún indicador: una cifra calculada sobre un periodo tomado del
          reloj de este equipo no sería la de la institución.
        </Aviso>
      ) : null}

      {enc?.alerta ? (
        <Aviso nivel="advertencia" titulo="Sin exportación de respaldo reciente">
          {enc.ultima_exportacion === null
            ? 'No hay ninguna exportación de datos registrada.'
            : `La última exportación de datos fue el ${formatearFechaHora(enc.ultima_exportacion)}, hace ${cifra(enc.dias_sin_exportar)} días.`}{' '}
          El parámetro de la institución alerta a partir de {cifra(enc.dias_parametro)}{' '}
          días.{' '}
          {puedeExportar ? (
            <Link to="/exportar">Exportar los datos ahora.</Link>
          ) : (
            'Solicite la exportación al líder de almacén o al superadministrador.'
          )}{' '}
          El respaldo automático diario del proveedor del servicio sigue siendo la
          protección principal.
        </Aviso>
      ) : null}

      {/* ---------------------------------------------------------------------------------------
          FILTROS. El mismo estado se aplica a los cuatro bloques (decision T3). El selector de
          almacen ofrece SOLO los asignados al usuario, y la base lo impone ademas por su cuenta:
          pedir un almacen ajeno se rechaza con MDPER y no devuelve ceros.
          --------------------------------------------------------------------------------------- */}
      <Tarjeta titulo="Filtros" icono={<IconoTablero />}>
        {borrador === null ? (
          <p className="t-sec">Estableciendo la fecha institucional…</p>
        ) : (
          <>
            <div className="grid g5">
              <CampoFecha
                id="tablero-desde"
                etiqueta="Periodo desde"
                value={borrador.desde}
                onChange={(iso) => setBorrador({ ...borrador, desde: iso })}
              />
              <CampoFecha
                id="tablero-hasta"
                etiqueta="Periodo hasta"
                value={borrador.hasta}
                onChange={(iso) => setBorrador({ ...borrador, hasta: iso })}
              />
              <CampoSeleccion
                id="tablero-almacen"
                etiqueta="Almacén"
                marcador="Todos los asignados"
                value={borrador.almacen}
                onChange={(e) => setBorrador({ ...borrador, almacen: e.target.value })}
                opciones={almacenes.map((a) => ({
                  valor: a.codigo,
                  etiqueta: `${a.codigo} ${a.nombre}`,
                }))}
              />
              <CampoSeleccion
                id="tablero-categoria"
                etiqueta="Categoría"
                marcador="Todas"
                value={borrador.categoria}
                onChange={(e) =>
                  setBorrador({
                    ...borrador,
                    categoria: e.target.value as FiltrosTablero['categoria'],
                  })
                }
                opciones={Object.entries(ETIQUETA_CATEGORIA).map(([valor, etiqueta]) => ({
                  valor,
                  etiqueta,
                }))}
              />
              <CampoSeleccion
                id="tablero-area"
                etiqueta="Área o servicio"
                marcador="Todas"
                value={borrador.area}
                onChange={(e) => setBorrador({ ...borrador, area: e.target.value })}
                opciones={(areas.data ?? []).map((a) => ({
                  valor: a.id,
                  etiqueta: a.nombre,
                }))}
              />
            </div>
            <div className="sep" />
            <Boton onClick={aplicar}>Aplicar</Boton>
          </>
        )}
      </Tarjeta>

      {/* ---------------------------------------------------------------------------------------
          INDICADORES CLAVE. Cuentan las filas de cada tipo de alerta que la base devolvio; no
          recalculan nada. La tarjeta de aprobaciones pendientes solo aparece para quien puede
          decidir, porque la base tampoco se la envia a quien no (decision T4).
          --------------------------------------------------------------------------------------- */}
      <div className={puedeCrearOrdenes ? 'grid g5' : 'grid g4'}>
        <IndicadorClave
          rotulo="Lotes vencidos"
          valor={cifra(cuenta('lote_vencido'))}
          pie="Con existencia, bloqueados para salida"
          estado={cuenta('lote_vencido') > 0 ? 'vencido' : 'ok'}
          icono={<IconoVencidos />}
        />
        <IndicadorClave
          rotulo="Próximos a vencer"
          valor={cifra(cuenta('por_vencer'))}
          pie={`${cifra(porVencerRojo)} en rojo`}
          estado={porVencerRojo > 0 ? 'critico' : 'alerta'}
          icono={<IconoReloj />}
        />
        {puedeCrearOrdenes && (
          <IndicadorClave
            rotulo="Bajo stock mínimo"
            valor={cifra(cuenta('bajo_minimo'))}
            pie="En toda la institución, sin cuarentena ni vencidos"
            estado={cuenta('bajo_minimo') > 0 ? 'alerta' : 'ok'}
            icono={<IconoOrdenes />}
          />
        )}
        <IndicadorClave
          rotulo={puedeDecidir ? 'Aprobaciones pendientes' : 'Existencias en cuarentena'}
          valor={cifra(
            puedeDecidir ? cuenta('solicitud_pendiente') : cuenta('cuarentena'),
          )}
          pie={
            puedeDecidir
              ? 'Bajas y ajustes por decidir'
              : 'Retenidas, no disponibles para consumo'
          }
          estado="alerta"
          icono={puedeDecidir ? <IconoBajas /> : <IconoCuarentena />}
        />
        <IndicadorClave
          rotulo="Entregas pendientes"
          valor={cifra(cuenta('solicitud_area'))}
          pie="Solicitudes de área con saldo"
          estado={cuenta('solicitud_area') > 0 ? 'alerta' : 'ok'}
          icono={<IconoKardex />}
        />
      </div>

      {/* ---------------------------------------------------------------------------------------
          BLOQUE 1. ALERTAS ACCIONABLES
          --------------------------------------------------------------------------------------- */}
      <Tarjeta
        titulo="Alertas accionables"
        icono={<IconoBajas />}
        subtitulo="Ordenadas por criticidad"
        acciones={<BotonExcel bloque="alertas" />}
        ajustada
      >
        <div style={{ padding: '0 18px 12px' }}>
          <AvisoFiltroNoAplicable bloque="alertas" />
        </div>
        {alertas.isError ? (
          <div style={{ padding: '0 18px 12px' }}>
            <Aviso nivel="error" titulo="No fue posible consultar las alertas">
              {(alertas.error as Error).message}
            </Aviso>
          </div>
        ) : (
          <Tabla
            columnas={columnasAlertas}
            filas={filasAlerta}
            claveFila={(a, i) =>
              `${a.tipo}-${a.producto_codigo ?? ''}-${a.lote ?? ''}-${a.almacen_codigo ?? ''}-${i}`
            }
            vacio={
              alertas.isPending
                ? 'Consultando las alertas…'
                : 'Sin alertas en el alcance consultado.'
            }
            fijarEncabezado
          />
        )}
      </Tarjeta>

      {/* ---------------------------------------------------------------------------------------
          ADVERTENCIA DE HISTORICO INSUFICIENTE (R19). LA DECIDE LA BASE, no esta pantalla: la
          comparacion necesita saber que dia es hoy en la institucion, y calcularla aqui la haria
          aparecer o no segun la zona horaria del equipo de quien mira.
          --------------------------------------------------------------------------------------- */}
      {historico.data?.historico_insuficiente ? (
        <Aviso
          nivel="advertencia"
          titulo="Indicador de rotación con histórico insuficiente"
        >
          {historico.data.primer_movimiento === null
            ? 'No hay ningún movimiento registrado en el alcance consultado.'
            : `El sistema registra ${cifra(historico.data.meses_historico, 1)} meses de movimientos (el primero, del ${formatearFecha(historico.data.primer_movimiento)}).`}{' '}
          La cobertura en días y el consumo promedio se muestran como referencia
          preliminar y no deben usarse para decidir una compra hasta completar tres meses.
        </Aviso>
      ) : null}

      {/* ---------------------------------------------------------------------------------------
          BLOQUE 2. EXISTENCIAS Y COMPOSICION
          --------------------------------------------------------------------------------------- */}
      <Tarjeta
        titulo="Existencias y composición"
        icono={<IconoKardex />}
        acciones={<BotonExcel bloque="existencias" />}
      >
        <AvisoFiltroNoAplicable bloque="existencias" />
        <div className="sep" />
        <div className="mini-t">Totales por unidad de medida base</div>
        {totales.length === 0 ? (
          <p className="t-sec">Sin existencia en el alcance consultado.</p>
        ) : (
          <Tabla
            columnas={[
              { clave: 'unidad_base', encabezado: 'Unidad base' },
              {
                clave: 'unidades',
                encabezado: 'Unidades en existencia',
                numerica: true,
                celda: (f: FilaExistencias) => cifra(f.unidades),
              },
              {
                clave: 'referencias',
                encabezado: 'Referencias activas',
                numerica: true,
                celda: (f: FilaExistencias) => cifra(f.referencias),
              },
              {
                clave: 'lotes',
                encabezado: 'Lotes',
                numerica: true,
                celda: (f: FilaExistencias) => cifra(f.lotes),
              },
            ]}
            filas={totales}
            claveFila={(f) => f.unidad_base}
          />
        )}
        {inactivas.length > 0 ? (
          <Aviso nivel="advertencia" titulo="Referencias inactivas con existencia">
            {inactivas
              .map(
                (f) =>
                  `${cifra(f.unidades)} ${f.unidad_base} en ${cifra(f.referencias)} referencias`,
              )
              .join('; ')}
            . No se cuentan en los totales de arriba, que son de referencias activas, pero
            existen físicamente y por eso se informan aquí.
          </Aviso>
        ) : null}
        <div className="sep" />
        <div className="grid g2">
          <Composicion
            titulo="Por categoría"
            filas={existenciasPorDimension('categoria')}
            etiquetar={(f) =>
              ETIQUETA_CATEGORIA[f.clave as keyof typeof ETIQUETA_CATEGORIA] ?? f.etiqueta
            }
          />
          <Composicion
            titulo="Por almacén"
            filas={existenciasPorDimension('almacen')}
            etiquetar={(f) => f.etiqueta}
          />
        </div>
        <div className="sep" />
        <Composicion
          titulo="Por rango de vencimiento, con la semaforización de configuración"
          filas={existenciasPorDimension('vencimiento')}
          etiquetar={(f) => ETIQUETA_FRANJA[f.clave] ?? f.etiqueta}
        />
        <div className="sep" />
        <div className="mini-t">
          Inventario inmovilizado, sin salidas a consumo durante los días del parámetro
        </div>
        <Tabla
          columnas={[
            { clave: 'producto_codigo', encabezado: 'Producto' },
            { clave: 'producto_descripcion', encabezado: 'Descripción' },
            {
              clave: 'lote',
              encabezado: 'Lote',
              celda: (f) => <span className="t-mono">{f.lote ?? '—'}</span>,
            },
            {
              clave: 'almacen',
              encabezado: 'Almacén',
              celda: (f) => `${f.almacen_codigo} ${f.almacen_nombre}`,
            },
            {
              clave: 'saldo',
              encabezado: 'Saldo',
              numerica: true,
              celda: (f) => `${cifra(f.saldo)} ${f.unidad_base}`,
            },
            {
              clave: 'ultima',
              encabezado: 'Última salida a consumo',
              celda: (f) =>
                f.fecha_ultima_salida ? formatearFecha(f.fecha_ultima_salida) : 'Nunca',
            },
            {
              clave: 'dias',
              encabezado: 'Días sin salida',
              numerica: true,
              celda: (f) => cifra(f.dias_sin_salida),
            },
          ]}
          filas={inmovilizado.data ?? []}
          claveFila={(f) => `${f.producto_codigo}-${f.lote ?? ''}-${f.almacen_codigo}`}
          vacio={
            inmovilizado.isPending
              ? 'Consultando…'
              : 'Ningún lote supera los días del parámetro sin salidas a consumo.'
          }
          fijarEncabezado
        />
      </Tarjeta>

      {/* ---------------------------------------------------------------------------------------
          BLOQUE 3. ROTACION Y CONSUMO
          --------------------------------------------------------------------------------------- */}
      <Tarjeta
        titulo="Rotación y consumo"
        icono={<IconoReloj />}
        subtitulo="Solo salidas a consumo de actas de entrega"
        acciones={<BotonExcel bloque="rotacion" />}
      >
        <Tabla
          columnas={columnasRotacion}
          filas={rotacion.data ?? []}
          claveFila={(r) => r.producto_codigo}
          vacio={
            rotacion.isPending
              ? 'Consultando…'
              : 'Sin consumo ni existencia en el alcance consultado.'
          }
          fijarEncabezado
        />
        <div className="sep" />
        <div className="grid g2">
          <div>
            <div className="mini-t">Consumo por área o servicio</div>
            <Tabla
              columnas={[
                { clave: 'area_nombre', encabezado: 'Área o servicio' },
                { clave: 'unidad_base', encabezado: 'Unidad base' },
                {
                  clave: 'consumo',
                  encabezado: 'Consumo',
                  numerica: true,
                  celda: (f) => cifra(f.consumo),
                },
              ]}
              filas={consumoArea.data ?? []}
              claveFila={(f, i) => `${f.area_id ?? 'sin-area'}-${f.unidad_base}-${i}`}
              vacio="Sin consumo por área en el periodo."
            />
          </div>
          <div>
            <div className="mini-t">Tendencia mensual del consumo</div>
            <Tabla
              columnas={[
                {
                  clave: 'mes',
                  encabezado: 'Mes',
                  celda: (f) => formatearFecha(f.mes),
                },
                { clave: 'unidad_base', encabezado: 'Unidad base' },
                {
                  clave: 'consumo',
                  encabezado: 'Consumo',
                  numerica: true,
                  celda: (f) => cifra(f.consumo),
                },
              ]}
              filas={tendencia.data ?? []}
              claveFila={(f, i) => `${f.mes}-${f.unidad_base}-${i}`}
              vacio="Sin consumo mensual en el periodo."
            />
          </div>
        </div>
      </Tarjeta>

      {/* ---------------------------------------------------------------------------------------
          BLOQUE 4. DESEMPENO DEL PROCESO
          --------------------------------------------------------------------------------------- */}
      <Tarjeta
        titulo="Desempeño del proceso"
        icono={<IconoOrdenes />}
        acciones={<BotonExcel bloque="desempeno" />}
      >
        <Tabla
          columnas={[
            { clave: 'etiqueta', encabezado: 'Indicador' },
            {
              clave: 'unidad_base',
              encabezado: 'Unidad base',
              celda: (d) => d.unidad_base ?? '—',
            },
            {
              clave: 'valor',
              encabezado: 'Valor',
              numerica: true,
              celda: (d) => <span className="t-strong">{valorDesempeno(d)}</span>,
            },
            {
              clave: 'nota',
              encabezado: 'Observación',
              celda: (d) => <span className="t-sec">{d.nota ?? ''}</span>,
            },
          ]}
          filas={desempeno.data ?? []}
          claveFila={(d, i) => `${d.indicador}-${d.unidad_base ?? ''}-${i}`}
          vacio={
            desempeno.isPending
              ? 'Consultando…'
              : 'Sin datos de desempeño en el periodo consultado.'
          }
        />
      </Tarjeta>
    </Pagina>
  );
}
