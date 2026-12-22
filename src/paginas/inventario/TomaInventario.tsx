import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarTomas,
  listarLineasToma,
  listarMovimientosPosteriores,
  listarBaldesDelAlmacen,
  iniciarToma,
  agregarLineaToma,
  registrarConteoToma,
  cancelarToma,
  grabarToma,
  type TomaListado,
  type LineaToma,
} from '../../api/toma';
import { listarProductos } from '../../api/maestros';
import type { Almacen } from '../../api/perfil';
import {
  obtenerParametros,
  mesesSemaforoVerde,
  mesesSemaforoAmarillo,
} from '../../api/parametros';
import { mapaBaldesBloqueados } from '../../api/bloqueos';
import { useSesion, usePermiso } from '../../contexto/SesionContexto';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import { AVISO_BLOQUEOS_NO_VERIFICADOS, estaBloqueado } from '../../dominio/bloqueos';
import { AVISO_SIN_DIA_INSTITUCIONAL } from '../../dominio/hoyInstitucional';
import { formatearFecha, formatearFechaHora } from '../../dominio/fechas';
import { etiquetaTipoDocumento } from '../../dominio/etiquetas';
import {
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
import DisparadorImpresionHojaConteo from './DisparadorImpresionHojaConteo';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla, { type ColumnaTabla } from '../../componentes/datos/Tabla';
import Boton from '../../componentes/acciones/Boton';
import Chip from '../../componentes/comunicacion/Chip';
import Aviso from '../../componentes/comunicacion/Aviso';
import Modal from '../../componentes/comunicacion/Modal';
import Campo from '../../componentes/formulario/Campo';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import CampoTextoLargo from '../../componentes/formulario/CampoTextoLargo';
import ChipVencimiento from '../../componentes/datos/ChipVencimiento';
import IndicadorClave from '../../componentes/datos/IndicadorClave';
import {
  IconoAprobaciones,
  IconoMas,
  IconoOjo,
  IconoInfo,
} from '../../componentes/Iconos';

// Toma de inventario fisico (Paso 15, modulo M10). Reemplaza el marcador provisional de
// «Inventario físico» y hace avanzar el asunto P7. La referencia visual y funcional obligatoria es
// diseno/maqueta/13_toma_inventario.html, reimplementada con los componentes y los tokens del
// sistema de diseno.
//
// =========================================================================================
// LO QUE ESTA PANTALLA NO DECIDE
// =========================================================================================
// Ninguna cifra se calcula aqui. La clasificacion de cada linea, la diferencia contra la
// fotografia, el saldo vigente de cada balde, el resumen de diferencias y la marca de «linea
// desactualizada» llegan resueltos de la base (vw_toma_inventario y vw_toma_inventario_linea,
// migracion 0042). Las cinco operaciones son funciones de la base; las tablas de la toma estan
// cerradas a escritura directa desde este paso (numeral critico 4).
//
// Y NINGUNA ADVERTENCIA SE DEDUCE DE UN DATO QUE LA SEGURIDAD DE FILA LE OCULTE AL USUARIO
// (numeral 17). El unico aviso de esta pantalla que depende de algo ajeno al almacen es el de los
// baldes con tramite de aprobacion pendiente, y lo responde la base con
// baldes_bloqueados_por_solicitud: si se leyera la tabla de solicitudes, el bloqueo creado por otra
// persona seria invisible -la politica deja ver a cada quien solo las suyas- y la pantalla ofreceria
// grabar una toma que la base rechaza con MDBLQ. Es el defecto que costo dos hallazgos del Paso 14.
// Cuando esa consulta FALLA se dice en voz alta (AVISO_BLOQUEOS_NO_VERIFICADOS) en lugar de volver
// en silencio al comportamiento del defecto.
//
// LA VISIBILIDAD POR PERMISO ES COHERENCIA VISUAL, NUNCA LA BARRERA. Iniciar, cancelar y grabar se
// ofrecen solo a quien tiene toma_inventario/cerrar, y la captura del conteo solo a quien tiene
// toma_inventario/crear (decision D5, asunto P6). Quien no los tiene no ve los controles, y si
// llegara a invocar la funcion la base lo rechaza con MDPER: eso lo demuestran las pruebas M10-12 y
// M10-13 del banco invocando la base directamente.

const ESTADO_TOMA: Record<
  string,
  { etiqueta: string; color: 'amarillo' | 'verde' | 'gris' }
> = {
  en_conteo: { etiqueta: 'En conteo', color: 'amarillo' },
  cerrada: { etiqueta: 'Cerrada', color: 'verde' },
  cancelada: { etiqueta: 'Cancelada', color: 'gris' },
};

function etiquetaEstadoToma(estado: string) {
  return ESTADO_TOMA[estado] ?? { etiqueta: estado, color: 'gris' as const };
}

export default function TomaInventario() {
  const { almacenActivo, perfil } = useSesion();
  const puedeCerrar = usePermiso('toma_inventario', 'cerrar');
  const puedeCapturar = usePermiso('toma_inventario', 'crear');
  const clienteConsultas = useQueryClient();

  const [seleccionada, setSeleccionada] = useState<number | null>(null);
  const [iniciando, setIniciando] = useState(false);
  const [exito, setExito] = useState('');
  const [error, setError] = useState('');

  const tomas = useQuery({ queryKey: ['tomas'], queryFn: listarTomas });

  // La toma abierta del almacen activo se muestra desplegada UNA SOLA VEZ, al llegar a la pantalla:
  // es la que el operario viene a atender. Si no hay ninguna abierta, el listado queda a la vista.
  //
  // «UNA SOLA VEZ» NO ES UN DETALLE. Sin el centinela, el efecto volvia a seleccionarla en cuanto la
  // seleccion quedaba en nulo, de modo que el boton «Cerrar detalle» no hacia nada: cerraba el
  // detalle y el efecto lo reabria en el mismo dibujado. Lo encontro la auditoria del Paso 15.
  const abiertaDelAlmacen = useMemo(
    () =>
      (tomas.data ?? []).find(
        (t) => t.estado === 'en_conteo' && t.almacen_codigo === almacenActivo?.codigo,
      ) ?? null,
    [tomas.data, almacenActivo?.codigo],
  );

  const yaDesplegoLaAbierta = useRef(false);
  useEffect(() => {
    if (!yaDesplegoLaAbierta.current && seleccionada === null && abiertaDelAlmacen) {
      yaDesplegoLaAbierta.current = true;
      setSeleccionada(abiertaDelAlmacen.id);
    }
  }, [abiertaDelAlmacen, seleccionada]);

  const detalle = useMemo(
    () => (tomas.data ?? []).find((t) => t.id === seleccionada) ?? null,
    [tomas.data, seleccionada],
  );

  const mutIniciar = useMutation({
    mutationFn: iniciarToma,
    onSuccess: async (id) => {
      setError('');
      setIniciando(false);
      await clienteConsultas.invalidateQueries({ queryKey: ['tomas'] });
      setSeleccionada(id);
      setExito(
        'Toma iniciada. El saldo teórico quedó congelado: desde ahora las diferencias se miden ' +
          'contra esa fotografía, aunque el almacén siga operando.',
      );
    },
    onError: (e: Error) => setError(e.message),
  });

  const columnas: ColumnaTabla<TomaListado>[] = [
    {
      clave: 'almacen',
      encabezado: 'Almacén',
      celda: (t) => (
        <>
          <span className="t-strong">
            {t.almacen_codigo} {t.almacen_nombre ?? ''}
          </span>
          {t.nombre ? <div className="t-sec">{t.nombre}</div> : null}
        </>
      ),
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (t) => {
        const e = etiquetaEstadoToma(t.estado);
        return <Chip color={e.color}>{e.etiqueta}</Chip>;
      },
    },
    {
      clave: 'inicio',
      encabezado: 'Inicio',
      celda: (t) => formatearFechaHora(t.fecha_inicio),
    },
    {
      clave: 'cierre',
      encabezado: 'Cierre o cancelación',
      celda: (t) =>
        t.fecha_cierre
          ? formatearFechaHora(t.fecha_cierre)
          : t.cancelada_en
            ? formatearFechaHora(t.cancelada_en)
            : '—',
    },
    {
      clave: 'responsable',
      encabezado: 'Responsable',
      celda: (t) => t.responsable_nombre ?? '—',
    },
    {
      clave: 'documento',
      encabezado: 'Documento',
      // Se muestra el consecutivo como DATO y no como enlace: el filtro del kardex exige un
      // producto y por tanto no se puede abrir «por documento». Prometer un enlace que lleva a un
      // formulario en blanco es peor que no ofrecerlo. El salto al kardex se ofrece donde si tiene
      // destino: en la linea que exige reconteo, con su producto, su lote y su almacen.
      celda: (t) =>
        t.documento_consecutivo ? (
          <span className="t-mono">{t.documento_consecutivo}</span>
        ) : (
          '—'
        ),
    },
    {
      clave: 'avance',
      encabezado: 'Avance',
      celda: (t) => textoAvance(t),
    },
    {
      clave: 'accion',
      encabezado: '',
      celda: (t) => (
        <Boton
          variante="secundaria"
          tamano="pequeno"
          icono={<IconoOjo />}
          onClick={() => {
            setSeleccionada(t.id);
            setExito('');
            setError('');
          }}
        >
          Ver
        </Boton>
      ),
    },
  ];

  // Almacenes que se pueden tomar: los ASIGNADOS al usuario, activos, que no tienen ya una toma
  // abierta. El selector no ofrece lo que la base va a rechazar (numeral 17).
  //
  // LOS ALMACENES SALEN DEL PERFIL DE LA SESION Y NO DEL MAESTRO, y la diferencia importa. La
  // politica de lectura del maestro de almacenes es perfil_activo(), es decir que CUALQUIER usuario
  // activo ve TODOS los almacenes activos; la de las tomas es almacen_asignado. Mezclar las dos
  // fuentes producia dos defectos a la vez: el selector ofrecia almacenes que el usuario no tiene
  // asignados -y la base respondia MDPER al iniciar- y no podia descartar un almacen cuya toma
  // abierta ese usuario no alcanza a ver, de modo que el rechazo llegaba del indice unico. Es el
  // numeral 17 en pequeno, y lo encontro la auditoria del Paso 15. El perfil ya trae los almacenes
  // asignados, de modo que la correccion ademas quita una consulta.
  const conTomaAbierta = new Set(
    (tomas.data ?? [])
      .filter((t) => t.estado === 'en_conteo')
      .map((t) => t.almacen_codigo),
  );
  const almacenesDisponibles = (perfil?.almacenes ?? []).filter(
    (a: Almacen) => a.estado === 'activo' && !conTomaAbierta.has(a.codigo),
  );

  return (
    <Pagina
      titulo="Toma de inventario físico"
      descripcion="La toma congela una fotografía del saldo teórico al iniciarla y calcula las diferencias contra el conteo físico."
      acciones={
        puedeCerrar ? (
          <Boton icono={<IconoMas />} onClick={() => setIniciando(true)}>
            Iniciar toma
          </Boton>
        ) : null
      }
    >
      {exito ? (
        <Aviso nivel="exito" titulo="Listo">
          {exito}
        </Aviso>
      ) : null}
      {error ? (
        <Aviso nivel="error" titulo="No se pudo completar la operación">
          {error}
        </Aviso>
      ) : null}

      {detalle ? (
        <DetalleToma
          toma={detalle}
          puedeCerrar={puedeCerrar}
          puedeCapturar={puedeCapturar}
          alCerrarDetalle={() => setSeleccionada(null)}
          alGrabar={(documento) => {
            setSeleccionada(null);
            // NO AFIRMA QUE HUBO AJUSTES, porque una toma sin diferencias no escribe ninguno y el
            // mensaje de exito no puede anunciar movimientos que no ocurrieron. Lo senalo la
            // auditoria de interfaz del 2026-11-20, de la misma familia que la etiqueta de la linea.
            setExito(
              `Toma grabada. Se emitió el documento ${documento}. Las líneas con ajuste quedaron ` +
                'en el kardex identificadas como ajuste por toma de inventario; las de ajuste ' +
                'cero no generaron movimiento.',
            );
          }}
          alCancelar={() => {
            setSeleccionada(null);
            setExito(
              'Toma cancelada. Queda registrada con su justificación y no movió existencia.',
            );
          }}
        />
      ) : null}

      <Tarjeta
        titulo="Tomas de inventario"
        icono={<IconoAprobaciones />}
        subtitulo="Abiertas, cerradas y canceladas"
        ajustada
      >
        {tomas.isError ? (
          <Aviso nivel="error" titulo="No se pudo leer el listado">
            {(tomas.error as Error).message}
          </Aviso>
        ) : (
          <Tabla
            columnas={columnas}
            filas={tomas.data ?? []}
            claveFila={(t) => String(t.id)}
            vacio="Todavía no se ha registrado ninguna toma de inventario."
          />
        )}
      </Tarjeta>

      <Modal
        abierto={iniciando}
        alCambiar={setIniciando}
        titulo="Iniciar toma de inventario"
        descripcion="Congela el saldo teórico del almacén elegido y crea una línea por cada lote con existencia."
        pie={
          <>
            <Boton variante="secundaria" onClick={() => setIniciando(false)}>
              Cerrar
            </Boton>
          </>
        }
      >
        <FormularioIniciar
          almacenes={almacenesDisponibles}
          almacenSugerido={almacenActivo?.codigo ?? ''}
          trabajando={mutIniciar.isPending}
          alEnviar={(datos) => mutIniciar.mutate(datos)}
        />
        {almacenesDisponibles.length === 0 ? (
          <Aviso nivel="informacion">
            Todos sus almacenes activos tienen ya una toma abierta. Termínela o cancélela
            antes de iniciar otra: dos conteos simultáneos del mismo almacén producirían
            dos ajustes sobre la misma existencia.
          </Aviso>
        ) : null}
      </Modal>
    </Pagina>
  );
}

// ===================================================================================
// Formulario de inicio
// ===================================================================================
function FormularioIniciar({
  almacenes,
  almacenSugerido,
  trabajando,
  alEnviar,
}: {
  almacenes: Almacen[];
  almacenSugerido: string;
  trabajando: boolean;
  alEnviar: (datos: { almacen_codigo: string; nombre: string | null }) => void;
}) {
  const disponible = almacenes.some((a) => a.codigo === almacenSugerido);
  const [almacen, setAlmacen] = useState(disponible ? almacenSugerido : '');
  const [nombre, setNombre] = useState('');

  return (
    <div className="grid g2">
      <CampoSeleccion
        id="toma_almacen"
        etiqueta="Almacén"
        obligatorio
        marcador="Seleccione el almacén"
        value={almacen}
        onChange={(e) => setAlmacen(e.target.value)}
        opciones={almacenes.map((a) => ({
          valor: a.codigo,
          etiqueta: `${a.codigo} ${a.nombre}`,
        }))}
        ayuda="Solo los almacenes activos que no tienen ya una toma abierta."
      />
      <Campo
        id="toma_nombre"
        etiqueta="Nombre de la toma"
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        ayuda="Opcional. Se imprime en la hoja de conteo (por ejemplo «Arqueo trimestral»)."
      />
      <div>
        <Boton
          disabled={almacen === '' || trabajando}
          onClick={() =>
            alEnviar({ almacen_codigo: almacen, nombre: nombre.trim() || null })
          }
        >
          {trabajando ? 'Iniciando…' : 'Iniciar toma'}
        </Boton>
      </div>
    </div>
  );
}

// ===================================================================================
// Detalle de una toma
// ===================================================================================
function DetalleToma({
  toma,
  puedeCerrar,
  puedeCapturar,
  alCerrarDetalle,
  alGrabar,
  alCancelar,
}: {
  toma: TomaListado;
  puedeCerrar: boolean;
  puedeCapturar: boolean;
  alCerrarDetalle: () => void;
  alGrabar: (documento: string) => void;
  alCancelar: () => void;
}) {
  const clienteConsultas = useQueryClient();
  const diaHoy = useHoyInstitucional();
  const abierta = toma.estado === 'en_conteo';

  const [error, setError] = useState('');
  const [agregando, setAgregando] = useState(false);
  const [cancelando, setCancelando] = useState(false);
  const [imprimiendo, setImprimiendo] = useState(false);

  const lineas = useQuery({
    queryKey: ['toma-lineas', toma.id],
    queryFn: () => listarLineasToma(toma.id),
  });
  const posteriores = useQuery({
    queryKey: ['toma-posteriores', toma.id],
    queryFn: () => listarMovimientosPosteriores(toma.id),
    enabled: abierta,
  });
  const parametros = useQuery({ queryKey: ['parametros'], queryFn: obtenerParametros });
  const bloqueados = useQuery({
    queryKey: ['baldes-bloqueados'],
    queryFn: mapaBaldesBloqueados,
  });

  const umbralVerde = mesesSemaforoVerde(parametros.data ?? {});
  const umbralAmarillo = mesesSemaforoAmarillo(parametros.data ?? {});

  const invalidar = async () => {
    await Promise.all([
      clienteConsultas.invalidateQueries({ queryKey: ['tomas'] }),
      clienteConsultas.invalidateQueries({ queryKey: ['toma-lineas', toma.id] }),
      clienteConsultas.invalidateQueries({ queryKey: ['toma-posteriores', toma.id] }),
    ]);
  };

  const mutConteo = useMutation({
    mutationFn: ({ linea, cantidad }: { linea: number; cantidad: number | null }) =>
      registrarConteoToma(linea, cantidad),
    onSuccess: async () => {
      setError('');
      await invalidar();
    },
    onError: (e: Error) => setError(e.message),
  });

  const mutAgregar = useMutation({
    mutationFn: agregarLineaToma,
    onSuccess: async () => {
      setError('');
      setAgregando(false);
      await invalidar();
    },
    onError: (e: Error) => setError(e.message),
  });

  const mutCancelar = useMutation({
    mutationFn: ({ motivo }: { motivo: string }) => cancelarToma(toma.id, motivo),
    onSuccess: async () => {
      setCancelando(false);
      await invalidar();
      alCancelar();
    },
    onError: (e: Error) => setError(e.message),
  });

  const mutGrabar = useMutation({
    mutationFn: () => grabarToma(toma.id),
    onSuccess: async (documento) => {
      await invalidar();
      alGrabar(documento);
    },
    onError: (e: Error) => setError(e.message),
  });

  const obstaculos = obstaculosParaGrabar(toma, lineas.data ?? [], bloqueados.data);
  const advertencias = advertenciasDeAjuste(lineas.data ?? []);
  const notaUnidades = notaDeUnidadesPorAjustar(toma, lineas.data ?? []);
  const puedeGrabar = puedeCerrar && abierta && obstaculos.length === 0;

  const columnas: ColumnaTabla<LineaToma>[] = [
    {
      clave: 'producto',
      encabezado: 'Producto',
      celda: (l) => (
        <>
          <span className="t-strong">{l.producto_descripcion}</span>
          <div className="t-sec t-mono">{l.producto_codigo}</div>
        </>
      ),
    },
    { clave: 'lote', encabezado: 'Lote', celda: (l) => l.lote ?? 'Sin lote' },
    {
      clave: 'vence',
      encabezado: 'Vence',
      celda: (l) =>
        // N/A y no una raya: el insumo no lleva fecha de vencimiento por su categoria, y un auditor
        // tiene que distinguir el campo que no aplica del que se omitio por descuido.
        l.fecha_vencimiento === null ? (
          'N/A'
        ) : diaHoy.hoy ? (
          <>
            <div className="t-mono">{formatearFecha(l.fecha_vencimiento)}</div>
            <ChipVencimiento
              fechaVencimiento={l.fecha_vencimiento}
              hoy={diaHoy.hoy}
              umbralVerdeMeses={umbralVerde}
              umbralAmarilloMeses={umbralAmarillo}
              mostrarDias={false}
            />
          </>
        ) : (
          <span className="t-mono">{formatearFecha(l.fecha_vencimiento)}</span>
        ),
    },
    {
      clave: 'teorico',
      encabezado: 'Saldo teórico',
      numerica: true,
      celda: (l) => l.saldo_teorico,
    },
    {
      clave: 'conteo',
      encabezado: 'Conteo físico',
      numerica: true,
      celda: (l) =>
        abierta && puedeCapturar ? (
          <>
            <CampoConteo
              linea={l}
              // SOLO SE DESHABILITA LA LINEA QUE SE ESTA GUARDANDO, no la tabla entera. Antes se
              // pasaba mutConteo.isPending a secas, con lo cual al salir de un campo -que es lo que
              // confirma el conteo- TODOS los campos quedaban deshabilitados por un instante: el
              // siguiente campo recibia el foco con la tecla de tabulacion y lo perdia al
              // deshabilitarse, de modo que capturar doscientas referencias con el teclado era
              // imposible. Lo encontro la auditoria del Paso 15.
              trabajando={mutConteo.isPending && mutConteo.variables?.linea === l.id}
              alRegistrar={(cantidad) => mutConteo.mutate({ linea: l.id, cantidad })}
            />
            {/* LA UNIDAD BASE, junto al campo. Es el error clasico del conteo fisico: contar cajas
                donde el sistema lleva tabletas. El papel ya la imprime; la pantalla tambien debe
                decirla. */}
            {l.unidad_base ? <div className="t-sec">{l.unidad_base}</div> : null}
          </>
        ) : (
          <span className="t-strong">{l.conteo_fisico ?? '—'}</span>
        ),
    },
    {
      clave: 'diferencia',
      encabezado: 'Diferencia',
      numerica: true,
      celda: (l) => (
        <>
          <span className={`t-strong dif-${colorDiferencia(l.diferencia_calculada)}`}>
            {textoDiferencia(l.diferencia_calculada)}
          </span>
          {/* Cuando el saldo del sistema cambio durante la toma, la diferencia contada y el ajuste
              que se va a aplicar NO son la misma cifra, y la que importa al grabar es la segunda.
              Se muestran las dos: la contada arriba, porque es la que el operario firmo, y el
              ajuste debajo, porque es lo que va a pasar. */}
          {l.ajuste_difiere ? (
            <div className="t-sec">Ajuste: {textoDiferencia(l.ajuste_previsto)}</div>
          ) : null}
        </>
      ),
    },
    {
      clave: 'clasificacion',
      encabezado: 'Estado de la línea',
      celda: (l) => {
        // LA ETIQUETA LA COMPONE metaDeLinea Y NO EL MAPA, porque la parte que habla del ajuste se
        // deriva del ajuste contra el SALDO VIGENTE y no de la clasificacion contra la fotografia.
        // El porque esta en la nota de esa funcion.
        const meta = metaDeLinea(l);
        const bloqueada = estaBloqueado(
          bloqueados.data,
          l.producto_codigo,
          l.lote,
          toma.almacen_codigo,
        );
        return (
          <>
            <Chip color={meta.color}>{meta.etiqueta}</Chip>
            {/* El marcado de reconteo NO se comunica solo con color: lleva su palabra, y dice que
                hacer. La barrera real es MDTOM en la base. */}
            {l.desactualizada ? (
              <div style={{ marginTop: 4 }}>
                <Chip color="rojo">
                  Exige reconteo: el lote se movió después del conteo
                </Chip>
                {/* EL ENLACE LLEVA AL KARDEX YA FILTRADO por este producto, este lote y este
                    almacen, que es lo que el kardex sabe filtrar. Es el «revisar antes de grabar»
                    que pide el criterio 2 de la ficha M10, puesto donde tiene destino. */}
                <div>
                  <Link
                    className="btn-link"
                    to={`/kardex?producto=${encodeURIComponent(l.producto_codigo)}&lote=${encodeURIComponent(l.lote ?? '')}&almacen=${encodeURIComponent(toma.almacen_codigo)}`}
                  >
                    Revisar los movimientos en el kardex
                  </Link>
                </div>
              </div>
            ) : null}
            {bloqueada ? (
              <div style={{ marginTop: 4 }}>
                <Chip color="info">Trámite de aprobación pendiente</Chip>
              </div>
            ) : null}
          </>
        );
      },
    },
  ];

  return (
    <>
      <Tarjeta
        titulo={
          toma.documento_consecutivo
            ? `Toma de inventario ${toma.documento_consecutivo}`
            : `Toma de inventario en curso`
        }
        icono={<IconoAprobaciones />}
        subtitulo={`Almacén ${toma.almacen_codigo} ${toma.almacen_nombre ?? ''}`}
        acciones={
          <>
            <Chip color={etiquetaEstadoToma(toma.estado).color}>
              {etiquetaEstadoToma(toma.estado).etiqueta}
            </Chip>
            <Boton variante="secundaria" tamano="pequeno" onClick={alCerrarDetalle}>
              Cerrar detalle
            </Boton>
          </>
        }
      >
        <div className="grid g5">
          <IndicadorClave
            rotulo="Almacén"
            valor={`${toma.almacen_codigo} ${toma.almacen_nombre ?? ''}`}
          />
          <IndicadorClave
            rotulo="Inicio de la toma"
            valor={formatearFechaHora(toma.fecha_inicio)}
          />
          <IndicadorClave rotulo="Responsable" valor={toma.responsable_nombre ?? '—'} />
          <IndicadorClave rotulo="Referencias por contar" valor={toma.lineas_total} />
          <IndicadorClave rotulo="Avance" valor={textoAvance(toma)} />
        </div>
        {toma.estado === 'cancelada' ? (
          <Aviso nivel="advertencia" titulo="Toma cancelada">
            {toma.cancelada_por_nombre ?? 'Un usuario'} la canceló el{' '}
            {formatearFechaHora(toma.cancelada_en)}. Justificación:{' '}
            {toma.motivo_cancelacion}. No generó ningún movimiento y no consumió
            numeración.
          </Aviso>
        ) : null}
      </Tarjeta>

      {error ? (
        <Aviso nivel="error" titulo="La base rechazó la operación">
          {error}
        </Aviso>
      ) : null}

      {diaHoy.fallo ? (
        <Aviso nivel="advertencia">{AVISO_SIN_DIA_INSTITUCIONAL}</Aviso>
      ) : null}
      {bloqueados.isError ? (
        <Aviso nivel="advertencia">{AVISO_BLOQUEOS_NO_VERIFICADOS}</Aviso>
      ) : null}

      {/* SI ESTA CONSULTA FALLA SE DICE EN VOZ ALTA. El aviso de movimientos durante la toma es el
          criterio 2 de la ficha M10; si la consulta falla y no se dijera nada, el criterio quedaria
          sin cumplir y el operario no tendria forma de saberlo: veria una pantalla idéntica a la de
          una toma sin movimientos. Es el mismo modo de fallar que el mapa de bloqueos, y la misma
          decision: no callar lo que no se pudo verificar. Lo encontro la auditoria del Paso 15. */}
      {abierta && posteriores.isError ? (
        <Aviso nivel="advertencia">
          No se pudo consultar si entraron movimientos al almacén después de congelar el
          saldo teórico, de modo que no se puede advertir sobre ellos. Las líneas que se
          hayan movido después de contarse siguen marcadas y la base rechaza el grabado si
          alguna lo está. Vuelva a cargar la página y, si persiste, informe a soporte.
        </Aviso>
      ) : null}

      {abierta && (posteriores.data ?? []).length > 0 ? (
        <Aviso
          nivel="advertencia"
          titulo="Se registraron movimientos durante la toma"
          comoBloque
        >
          Estos documentos movieron existencia del almacén después de congelar el saldo
          teórico. Revíselos antes de grabar para no ajustar sobre una base
          desactualizada; las líneas que exigen reconteo están marcadas en la tabla.
          <ul className="lista-avisos">
            {(posteriores.data ?? []).map((m) => (
              <li key={m.documento_consecutivo}>
                <span className="t-mono t-strong">{m.documento_consecutivo}</span> —{' '}
                {etiquetaTipoDocumento(m.documento_tipo)}, {m.movimientos} movimiento(s),{' '}
                {formatearFechaHora(m.primera_fecha_hora)}
              </li>
            ))}
          </ul>
        </Aviso>
      ) : null}

      <Tarjeta
        titulo="Conteo físico"
        icono={<IconoAprobaciones />}
        subtitulo="Producto por producto y lote por lote"
        acciones={
          <>
            {/* NO SE IMPRIME HASTA QUE LAS LINEAS ESTEN CARGADAS. Antes el boton se ofrecia
                siempre y las lineas se pasaban con «?? []»: si la consulta iba en camino o habia
                fallado, salia al papel una hoja con la tabla VACIA y el pie diciendo «Referencias
                por contar: N». En el piso eso se descubre tarde y cuesta una impresion. Lo
                encontro la auditoria del Paso 15. */}
            <Boton
              variante="secundaria"
              tamano="pequeno"
              disabled={!lineas.isSuccess}
              onClick={() => setImprimiendo(true)}
            >
              Imprimir hoja de conteo
            </Boton>
            {abierta && puedeCapturar ? (
              <Boton
                variante="secundaria"
                tamano="pequeno"
                icono={<IconoMas />}
                onClick={() => setAgregando(true)}
              >
                Agregar línea
              </Boton>
            ) : null}
          </>
        }
        ajustada
      >
        {lineas.isError ? (
          <Aviso nivel="error" titulo="No se pudo leer el detalle">
            {(lineas.error as Error).message}
          </Aviso>
        ) : (
          <Tabla
            columnas={columnas}
            filas={lineas.data ?? []}
            claveFila={(l) => String(l.id)}
            vacio="La toma no tiene líneas: el almacén no tenía existencia al iniciarla."
            fijarEncabezado
          />
        )}
      </Tarjeta>

      <div className="grid g2">
        <Tarjeta titulo="Resumen de diferencias" icono={<IconoInfo />}>
          <table className="tabla-resumen">
            <tbody>
              <tr>
                <td>Referencias sin diferencia</td>
                <td className="num t-strong">{toma.lineas_sin_diferencia}</td>
              </tr>
              <tr>
                <td>Referencias con faltante</td>
                <td className="num t-strong dif-rojo">{toma.lineas_faltante}</td>
              </tr>
              <tr>
                <td>Referencias con sobrante</td>
                <td className="num t-strong dif-amarillo">{toma.lineas_sobrante}</td>
              </tr>
              <tr>
                <td>Referencias pendientes de conteo</td>
                <td className="num t-strong">{toma.lineas_pendientes}</td>
              </tr>
              <tr>
                <td>Líneas que exigen reconteo</td>
                <td className="num t-strong dif-rojo">{toma.lineas_desactualizadas}</td>
              </tr>
              <tr>
                <td>Unidades netas contadas</td>
                <td className="num t-strong">{textoDiferencia(toma.unidades_netas)}</td>
              </tr>
              {/* LAS DOS CIFRAS, cuando no coinciden. «Contadas» se mide contra la fotografia y es
                  lo que el operario firmo; «por ajustar» se mide contra el saldo vigente y es lo
                  que el grabado va a mover. Mientras nada se mueva durante la toma son iguales y la
                  segunda fila no se dibuja, para no repetir la misma cifra dos veces. */}
              {toma.unidades_ajuste !== toma.unidades_netas ? (
                <tr>
                  <td>Unidades que se van a ajustar</td>
                  {/* EL COLOR SIGUE A LA CIFRA y no es rojo fijo: un cero anunciado en rojo de
                      alarma se lee como lo contrario de lo que dice. */}
                  <td
                    className={`num t-strong dif-${colorDiferencia(toma.unidades_ajuste)}`}
                  >
                    {textoDiferencia(toma.unidades_ajuste)}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
          {notaUnidades ? <p className="t-sec">{notaUnidades}</p> : null}
        </Tarjeta>

        <Tarjeta titulo="Efecto al grabar la toma" icono={<IconoInfo />}>
          <p className="t-sec">{EFECTO_AL_GRABAR}</p>
          <p className="t-sec">{POR_QUE_SIN_APROBACION_DUAL}</p>
          {/* EL AJUSTE QUE SE VA A APLICAR, CUANDO NO COINCIDE CON LO CONTADO. No impide grabar
              -el ajuste de la base es el correcto- pero el lider tiene que verlo antes, porque
              estos ajustes no pasan por aprobacion dual y el es la unica revision que hay. */}
          {abierta && advertencias.length > 0 ? (
            <Aviso
              nivel="advertencia"
              titulo="El ajuste no será igual a la diferencia contada"
              comoBloque
            >
              <ul className="lista-avisos">
                {advertencias.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </Aviso>
          ) : null}
          {abierta && obstaculos.length > 0 ? (
            <Aviso nivel="advertencia" titulo="Todavía no se puede grabar" comoBloque>
              <ul className="lista-avisos">
                {obstaculos.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            </Aviso>
          ) : null}
          {abierta && puedeCerrar ? (
            <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
              <Boton
                disabled={!puedeGrabar || mutGrabar.isPending}
                onClick={() => mutGrabar.mutate()}
              >
                {mutGrabar.isPending ? 'Grabando…' : 'Grabar toma y generar ajustes'}
              </Boton>
              <Boton variante="peligro" onClick={() => setCancelando(true)}>
                Cancelar toma
              </Boton>
            </div>
          ) : null}
          {abierta && !puedeCerrar ? (
            <Aviso nivel="informacion">
              La captura del conteo es su trabajo; grabar la toma y generar los ajustes es
              facultad del líder de almacén. Avísele cuando termine de contar.
            </Aviso>
          ) : null}
        </Tarjeta>
      </div>

      <Modal
        abierto={agregando}
        alCambiar={setAgregando}
        titulo="Agregar línea a la toma"
        descripcion="Para un lote del almacén que la fotografía no trajo porque su saldo era cero."
      >
        <FormularioAgregarLinea
          almacen={toma.almacen_codigo}
          yaEnLaToma={
            new Set(
              (lineas.data ?? []).map((l) => `${l.producto_codigo}|${l.lote ?? ''}`),
            )
          }
          trabajando={mutAgregar.isPending}
          alEnviar={(datos) => mutAgregar.mutate({ toma_id: toma.id, ...datos })}
        />
      </Modal>

      <Modal
        abierto={cancelando}
        alCambiar={setCancelando}
        titulo="Cancelar la toma de inventario"
        descripcion="La toma queda registrada como cancelada con su justificación. No genera movimientos ni consume numeración."
      >
        <FormularioCancelar
          trabajando={mutCancelar.isPending}
          alEnviar={(motivo) => mutCancelar.mutate({ motivo })}
          alCerrar={() => setCancelando(false)}
        />
      </Modal>

      {imprimiendo ? (
        <DisparadorImpresionHojaConteo
          toma={toma}
          lineas={lineas.data ?? []}
          alTerminar={() => setImprimiendo(false)}
        />
      ) : null}
    </>
  );
}

// ===================================================================================
// El campo de conteo, dentro de la tabla
// ===================================================================================
// EL CAMPO VIVE DENTRO DE LA CELDA CON EL ESTILO DEL SISTEMA (clase `inp`), que fue el hallazgo del
// Paso 13: un control de captura dentro de una tabla tiene que verse como los demas controles de la
// aplicacion y no como un recuadro del navegador.
//
// SE ESCRIBE EN LOCAL Y SE CONFIRMA AL SALIR DEL CAMPO O CON ENTER, y no en cada pulsacion: una
// llamada a la base por tecla haria inusable la captura de doscientas referencias y, peor, dejaria
// marcas de agua intermedias con cifras a medio escribir.
//
// EL CAMPO VACIO ES «PENDIENTE» Y EL CERO ES UN CONTEO. Son dos hechos opuestos y la pantalla los
// distingue igual que la base: borrar el contenido devuelve la linea a pendiente (se envia nulo),
// escribir 0 registra un conteo de cero. Por eso el valor del control es cadena vacia cuando el
// conteo es nulo, y no «0».
function CampoConteo({
  linea,
  trabajando,
  alRegistrar,
}: {
  linea: LineaToma;
  trabajando: boolean;
  alRegistrar: (cantidad: number | null) => void;
}) {
  const valorBase = linea.conteo_fisico === null ? '' : String(linea.conteo_fisico);
  const [texto, setTexto] = useState(valorBase);

  // Si la cifra cambia en la base -porque otro operario la registro, o porque se recargo la
  // consulta-, el campo la refleja salvo que el operario este escribiendo algo distinto.
  useEffect(() => {
    setTexto(valorBase);
  }, [valorBase]);

  const confirmar = () => {
    const limpio = texto.trim();
    if (limpio === '') {
      if (linea.conteo_fisico !== null) {
        alRegistrar(null);
      }
      return;
    }
    const n = Number(limpio);
    if (!Number.isFinite(n) || n < 0) {
      // No se envia a la base lo que es evidentemente invalido; la base lo rechazaria con MDVAL y
      // esa barrera sigue ahi. Aqui solo se evita el viaje y se deja el valor anterior a la vista.
      setTexto(valorBase);
      return;
    }
    if (n !== linea.conteo_fisico) {
      alRegistrar(n);
    }
  };

  return (
    <input
      className="inp num"
      type="number"
      min={0}
      step="any"
      inputMode="decimal"
      disabled={trabajando}
      aria-label={`Conteo físico del lote ${linea.lote ?? 'sin lote'} del producto ${linea.producto_codigo}`}
      value={texto}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={confirmar}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          confirmar();
        }
      }}
    />
  );
}

// ===================================================================================
// Agregar una linea
// ===================================================================================
function FormularioAgregarLinea({
  almacen,
  yaEnLaToma,
  trabajando,
  alEnviar,
}: {
  almacen: string;
  yaEnLaToma: Set<string>;
  trabajando: boolean;
  alEnviar: (datos: { producto_codigo: string; lote: string | null }) => void;
}) {
  const baldes = useQuery({
    queryKey: ['baldes-almacen', almacen],
    queryFn: () => listarBaldesDelAlmacen(almacen),
  });
  const productos = useQuery({ queryKey: ['productos'], queryFn: listarProductos });
  const [elegido, setElegido] = useState('');

  const descripcion = new Map(
    (productos.data ?? []).map((p) => [p.codigo_interno, p.descripcion]),
  );

  // No se ofrece lo que ya esta en la toma: agregarlo seria rechazado por el indice unico y lo que
  // el operario quiere en ese caso es recontar la linea que ya existe.
  const opciones = (baldes.data ?? [])
    .filter((b) => !yaEnLaToma.has(`${b.producto_codigo}|${b.lote ?? ''}`))
    .map((b) => ({
      valor: `${b.producto_codigo}|${b.lote ?? ''}`,
      etiqueta: `${b.producto_codigo} ${descripcion.get(b.producto_codigo) ?? ''} — lote ${b.lote ?? 'sin lote'}`,
    }));

  return (
    <>
      <CampoSeleccion
        id="toma_balde"
        etiqueta="Lote del almacén"
        obligatorio
        marcador="Seleccione el lote"
        value={elegido}
        onChange={(e) => setElegido(e.target.value)}
        opciones={opciones}
        ayuda="Solo los lotes que ya existen en el kardex de este almacén. Un lote que nunca entró no se crea contándolo: ingrésela por recepción o por la apertura de inventario."
      />
      {baldes.isError ? (
        <Aviso nivel="error" titulo="No se pudo leer los lotes del almacén">
          {(baldes.error as Error).message}
        </Aviso>
      ) : null}
      {!baldes.isError && opciones.length === 0 && baldes.isSuccess ? (
        <Aviso nivel="informacion">
          No hay ningún lote del almacén que falte en la toma: la fotografía ya los trajo
          todos.
        </Aviso>
      ) : null}
      <Boton
        disabled={elegido === '' || trabajando}
        onClick={() => {
          const [producto, lote] = elegido.split('|');
          alEnviar({
            producto_codigo: producto ?? '',
            lote: lote === '' ? null : (lote ?? null),
          });
        }}
      >
        {trabajando ? 'Agregando…' : 'Agregar línea'}
      </Boton>
    </>
  );
}

// ===================================================================================
// Cancelar la toma
// ===================================================================================
function FormularioCancelar({
  trabajando,
  alEnviar,
  alCerrar,
}: {
  trabajando: boolean;
  alEnviar: (motivo: string) => void;
  alCerrar: () => void;
}) {
  const [motivo, setMotivo] = useState('');
  return (
    <>
      <CampoTextoLargo
        id="toma_motivo_cancelacion"
        etiqueta="Justificación de la cancelación"
        obligatorio
        rows={4}
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        ayuda="Explique por qué se detiene el conteo. Es el único soporte de por qué la toma no se completó."
      />
      <div style={{ display: 'flex', gap: 10 }}>
        <Boton
          variante="peligro"
          disabled={motivo.trim() === '' || trabajando}
          onClick={() => alEnviar(motivo.trim())}
        >
          {trabajando ? 'Cancelando…' : 'Cancelar la toma'}
        </Boton>
        <Boton variante="secundaria" onClick={alCerrar}>
          Volver
        </Boton>
      </div>
    </>
  );
}
