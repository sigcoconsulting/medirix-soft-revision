import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarExistenciasRetenidas,
  listarLiberaciones,
  solicitarLiberacion,
  registrarDevolucion,
  type ExistenciaRetenida,
} from '../../api/cuarentena';
import {
  listarPendientesPorTipo,
  solicitarBajaOAjuste,
  type SolicitudAprobacion,
} from '../../api/solicitudes';
import DialogoDecision from '../../componentes/solicitudes/DialogoDecision';
import {
  cantidadEnUnidad,
  etiquetaTipoSolicitud,
  formatearEspera,
  mensajeDeLaDecision,
  motivoDelBloqueo,
} from '../../dominio/solicitudes';
import { listarAlmacenes, listarProveedores } from '../../api/maestros';
import { mapaBaldesBloqueados } from '../../api/bloqueos';
import {
  AVISO_BLOQUEOS_NO_VERIFICADOS,
  estaBloqueado,
  tipoQueBloquea,
} from '../../dominio/bloqueos';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import {
  obtenerParametros,
  mesesSemaforoVerde,
  mesesSemaforoAmarillo,
} from '../../api/parametros';
import { usePermiso } from '../../contexto/SesionContexto';
import { formatearFecha, formatearFechaHora } from '../../dominio/fechas';
import { etiquetaMotivoRetencion, etiquetaTipoDocumento } from '../../dominio/etiquetas';
import {
  calcularIndicadoresCuarentena,
  pieReferenciasRetenidas,
  pieUnidadesInmovilizadas,
  piePermanenciaPromedio,
  pieLiberadosEnElMes,
  estadoReferenciasRetenidas,
} from './indicadores';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import IndicadorClave from '../../componentes/datos/IndicadorClave';
import ChipVencimiento from '../../componentes/datos/ChipVencimiento';
import Modal from '../../componentes/comunicacion/Modal';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import CampoTextoLargo from '../../componentes/formulario/CampoTextoLargo';
import {
  IconoCuarentena,
  IconoKardex,
  IconoReloj,
  IconoSi,
  IconoNo,
  IconoInfo,
  IconoAprobaciones,
  IconoBajas,
} from '../../componentes/Iconos';

// Pantalla del modulo de cuarentena (Paso 13, M08, maqueta diseno/maqueta/12_cuarentena.html).
//
// LA CUARENTENA NO ES UN ESTADO ALMACENADO. Lo que esta pantalla muestra es la existencia cuyo
// almacen es de tipo cuarentena, leida de vw_cuarentena, que deriva de vw_saldo (decision D1, regla
// innegociable 7). No hay bandera que marcar ni desmarcar.
//
// NINGUN DATO SE ESCRIBE AQUI. La solicitud de liberacion se crea invocando
// solicitar_liberacion_cuarentena, la decision con decidir_solicitud y la devolucion con
// registrar_devolucion_proveedor. Las tablas de movimiento estan cerradas a escritura directa
// (CLAUDE.md, numeral critico 4). Lo que esta pantalla recorta u oculta es comodidad y coherencia
// visual con la matriz de permisos, nunca la barrera: esa vive en la base, que rechaza por permiso
// (MDPER) a quien no deba ejecutar la operacion.
//
// NINGUN ESTADO SE COMUNICA SOLO CON COLOR (regla R17): cada chip lleva texto e icono.
//
// El inventario no se valoriza: ninguna cifra ni columna de esta pantalla transporta valor (regla
// innegociable 9).

// NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Dos cambios en esta pantalla,
// los dos por decision expresa de la orden de etapa.
//
//   1. LA BAJA DEJA DE SER UN AVISO Y PASA A SER EL TRAMITE REAL (decision D8, cierra el asunto P37
//      de docs/13). El boton "Dar de baja" de la tabla abria un aviso que explicaba que el tramite
//      se habilitaba en este paso. Ahora crea una solicitud de baja por la MISMA funcion y con el
//      MISMO tramite que cualquier otra baja -solicitar_baja_o_ajuste, aprobacion de otra persona-,
//      con el almacen de cuarentena como almacen de la solicitud. No se escribio ninguna via
//      especial para la cuarentena: media implementacion del tramite dual habria dejado una ruta
//      por la que se retira existencia sin la aprobacion que la regla R13 exige.
//
//   2. EL DIALOGO DE DECISION YA NO VIVE AQUI (decision D1). Esta pantalla tenia su propio modal
//      para decidir una liberacion. Ahora usa el componente compartido
//      src/componentes/solicitudes/DialogoDecision.tsx, el mismo que usa la bandeja de
//      aprobaciones, y las solicitudes pendientes se leen de la misma vista. Dos
//      implementaciones del mismo dialogo eran dos sitios donde corregir un texto que un aprobador
//      lee antes de mover existencia.
type AccionAbierta =
  | { clase: 'solicitar'; fila: ExistenciaRetenida }
  | { clase: 'devolver'; fila: ExistenciaRetenida }
  | { clase: 'baja'; fila: ExistenciaRetenida }
  | null;

export default function Cuarentena() {
  const qc = useQueryClient();
  const puedeDecidir = usePermiso('solicitudes', 'decidir');
  const puedeSolicitar = usePermiso('solicitudes', 'crear');
  const puedeDevolver = usePermiso('cuarentena', 'devolver');

  const [accion, setAccion] = useState<AccionAbierta>(null);
  // La solicitud que se esta decidiendo. Vive aparte de `accion` porque el dialogo de decision es
  // un componente compartido que recibe la solicitud completa.
  const [enRevision, setEnRevision] = useState<SolicitudAprobacion | null>(null);
  const [motivo, setMotivo] = useState('');
  const [justificacion, setJustificacion] = useState('');
  const [proveedorId, setProveedorId] = useState('');
  // Tipo de baja de un lote retenido: puede estar vencido o deteriorado, y la causa cambia el
  // rotulo del documento que genera la aprobacion.
  const [tipoBaja, setTipoBaja] = useState<'baja_vencimiento' | 'baja_deterioro'>(
    'baja_deterioro',
  );
  const [error, setError] = useState('');
  const [exito, setExito] = useState('');

  const retenidas = useQuery({
    queryKey: ['cuarentena', 'retenidas'],
    queryFn: listarExistenciasRetenidas,
  });
  const liberaciones = useQuery({
    queryKey: ['cuarentena', 'liberaciones'],
    queryFn: listarLiberaciones,
  });
  const solicitudes = useQuery({
    queryKey: ['solicitudes', 'pendientes', 'liberacion_cuarentena'],
    queryFn: () => listarPendientesPorTipo('liberacion_cuarentena'),
    // La seccion que las muestra solo se dibuja para quien puede decidir, de modo que para los
    // demas esta consulta era un viaje a la base cuyo resultado nadie veia. Lo encontro la
    // auditoria de interfaz de este paso.
    enabled: puedeDecidir,
  });
  const almacenes = useQuery({ queryKey: ['almacenes'], queryFn: listarAlmacenes });
  // Baldes bloqueados por un tramite pendiente, respondidos por la base: la columna
  // solicitud_pendiente de la vista esta recortada por la politica de solicitud_aprobacion y no sirve
  // para decidir (ver el comentario de la tabla de existencias retenidas).
  const bloqueados = useQuery({
    queryKey: ['baldes-bloqueados'],
    queryFn: mapaBaldesBloqueados,
  });
  const proveedores = useQuery({ queryKey: ['proveedores'], queryFn: listarProveedores });
  const diaHoy = useHoyInstitucional();
  const parametros = useQuery({ queryKey: ['parametros'], queryFn: obtenerParametros });

  const cifras = useMemo(
    () => calcularIndicadoresCuarentena(retenidas.data ?? [], liberaciones.data ?? []),
    [retenidas.data, liberaciones.data],
  );

  const umbralVerde = mesesSemaforoVerde(parametros.data ?? {});
  const umbralAmarillo = mesesSemaforoAmarillo(parametros.data ?? {});

  // Almacenes generales activos: son los unicos destinos validos de una liberacion. La base lo
  // vuelve a comprobar en decidir_solicitud y en ejecutar_liberacion_cuarentena (MDR12).
  const almacenesGenerales = useMemo(
    () =>
      (almacenes.data ?? []).filter((a) => a.tipo === 'general' && a.estado === 'activo'),
    [almacenes.data],
  );

  // Proveedores del maestro, TODOS, sin recortar por estado de vigencia. Es deliberado y es la
  // mitad visible de una decision de fondo: a un proveedor se le devuelve mercancia precisamente
  // cuando quedo suspendido, de modo que la barrera de proveedor aprobado que rige la recepcion
  // (MDP24) no se aplica a la devolucion. Si este selector ofreciera solo los aprobados, suspender
  // a un proveedor dejaria su mercancia no conforme atrapada en la cuarentena.
  const proveedoresDisponibles = useMemo(
    () => (proveedores.data ?? []).filter((p) => !p.es_interno),
    [proveedores.data],
  );

  const longitudMinimaMotivo = Number(parametros.data?.longitud_minima_motivo ?? 120);

  function cerrar() {
    setAccion(null);
    setMotivo('');
    setJustificacion('');
    setProveedorId('');
    setTipoBaja('baja_deterioro');
    setError('');
  }

  function invalidarTodo() {
    qc.invalidateQueries({ queryKey: ['cuarentena'] });
    qc.invalidateQueries({ queryKey: ['solicitudes'] });
    qc.invalidateQueries({ queryKey: ['traslados'] });
    qc.invalidateQueries({ queryKey: ['lotes-almacen'] });
    qc.invalidateQueries({ queryKey: ['baldes-bloqueados'] });
    // La pantalla de salidas guarda su propia lista de bloqueados bajo otra clave.
    qc.invalidateQueries({ queryKey: ['lotes-bloqueados'] });
    qc.invalidateQueries({ queryKey: ['kardex'] });
  }

  const mutSolicitar = useMutation({
    mutationFn: async () => {
      if (accion?.clase !== 'solicitar') {
        throw new Error('No hay una existencia seleccionada.');
      }
      return solicitarLiberacion({
        producto_codigo: accion.fila.producto_codigo,
        lote: accion.fila.lote,
        almacen_codigo: accion.fila.almacen_codigo,
        cantidad: accion.fila.cantidad,
        motivo: motivo.trim(),
      });
    },
    onSuccess: (consecutivo) => {
      invalidarTodo();
      setExito(
        `Se registró la solicitud de liberación ${consecutivo}. El lote queda bloqueado hasta que el responsable técnico decida.`,
      );
      cerrar();
    },
    onError: (e) => setError((e as Error).message),
  });

  const mutDevolver = useMutation({
    mutationFn: async () => {
      if (accion?.clase !== 'devolver') {
        throw new Error('No hay una existencia seleccionada.');
      }
      if (!proveedorId) {
        throw new Error('Seleccione el proveedor al que se devuelve la mercancía.');
      }
      return registrarDevolucion(
        {
          almacen_origen: accion.fila.almacen_codigo,
          proveedor_id: proveedorId,
          justificacion: justificacion.trim(),
          fecha_documento: null,
        },
        [
          {
            producto_codigo: accion.fila.producto_codigo,
            lote: accion.fila.lote,
            cantidad: accion.fila.cantidad,
          },
        ],
      );
    },
    onSuccess: (consecutivo) => {
      invalidarTodo();
      setExito(
        `Se grabó la devolución ${consecutivo}. La existencia salió del almacén de cuarentena.`,
      );
      cerrar();
    },
    onError: (e) => setError((e as Error).message),
  });

  // Baja de una existencia retenida. Pasa por el MISMO tramite que cualquier otra baja: la
  // solicitud no toca el inventario, deja el lote bloqueado y la decide otra persona con la
  // facultad de decidir (decision D8, asunto P37). El almacen de la solicitud es el de cuarentena,
  // de modo que la aprobacion descuenta de ahi y no del general.
  const mutBaja = useMutation({
    mutationFn: async () => {
      if (accion?.clase !== 'baja') {
        throw new Error('No hay una existencia seleccionada.');
      }
      if (motivo.trim().length < longitudMinimaMotivo) {
        throw new Error(
          `El motivo debe tener al menos ${longitudMinimaMotivo} caracteres: es el texto que leerá quien aprueba para decidir.`,
        );
      }
      return solicitarBajaOAjuste({
        tipo: tipoBaja,
        producto_codigo: accion.fila.producto_codigo,
        lote: accion.fila.lote,
        almacen_codigo: accion.fila.almacen_codigo,
        cantidad: accion.fila.cantidad,
        motivo: motivo.trim(),
      });
    },
    onSuccess: (consecutivo) => {
      invalidarTodo();
      setExito(
        `Se registró la solicitud de baja ${consecutivo}. El lote queda bloqueado y la existencia no cambia hasta que otra persona con la facultad de decidir apruebe la baja.`,
      );
      cerrar();
    },
    onError: (e) => setError((e as Error).message),
  });

  return (
    <Pagina
      titulo="Cuarentena"
      descripcion="Existencias retenidas por no conformidad técnica en recepción o por traslado posterior por alerta sanitaria, recall del proveedor o registro sanitario no vigente. Permanecen en el inventario institucional pero bloqueadas."
    >
      {exito && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="exito" titulo="Operación registrada">
            {exito}
          </Aviso>
        </div>
      )}

      {/* La consulta de baldes bloqueados fallo: las tres acciones de la tabla quedan habilitadas
          sobre lotes que pueden tener un tramite pendiente. Ver AVISO_BLOQUEOS_NO_VERIFICADOS en
          src/dominio/bloqueos.ts. */}
      {bloqueados.isError && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="advertencia" titulo="Trámites pendientes sin verificar">
            {AVISO_BLOQUEOS_NO_VERIFICADOS}
          </Aviso>
        </div>
      )}

      {/* Los cuatro indicadores de la maqueta, calculados sobre datos reales por ./indicadores.ts.
          Los dias de permanencia y la pertenencia al mes en curso los resuelve la BASE con la zona
          horaria de la institucion; aqui solo se promedia y se cuenta (decision D10). */}
      <div
        className="grid"
        style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 16 }}
      >
        <IndicadorClave
          rotulo="Referencias retenidas"
          valor={cifras.referenciasRetenidas}
          pie={pieReferenciasRetenidas(cifras)}
          estado={estadoReferenciasRetenidas(cifras)}
          icono={<IconoCuarentena />}
        />
        <IndicadorClave
          rotulo="Unidades inmovilizadas"
          valor={cifras.unidadesInmovilizadas}
          pie={pieUnidadesInmovilizadas(cifras)}
          icono={<IconoKardex />}
        />
        <IndicadorClave
          rotulo="Permanencia promedio"
          valor={
            cifras.permanenciaPromedioDias == null
              ? '—'
              : `${cifras.permanenciaPromedioDias} d`
          }
          pie={piePermanenciaPromedio(cifras)}
          icono={<IconoReloj />}
        />
        <IndicadorClave
          rotulo="Liberados en el mes"
          valor={cifras.liberadosEnElMes}
          pie={pieLiberadosEnElMes(cifras)}
          icono={<IconoSi />}
        />
      </div>

      {/* Un control inactivo sin explicacion no dice nada: el numeral 8 exige mensajes que digan que
          ocurrio y que hacer. Cuando al perfil le faltan las dos facultades operativas, la pantalla
          lo dice una vez aqui en lugar de dejar dos botones apagados y mudos. Ocultar o apagar es
          coherencia visual con la matriz; la barrera la imponen las funciones de la base, que
          rechazan con MDPER a quien no tiene la facultad. */}
      {!puedeSolicitar && !puedeDevolver && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="informacion" titulo="Consulta sin operación">
            Su perfil permite consultar la cuarentena pero no solicitar liberaciones ni
            devolver mercancía al proveedor. Esas facultades las reservan las políticas de
            la base a quien tiene los permisos correspondientes.
          </Aviso>
        </div>
      )}

      {!puedeSolicitar && puedeDevolver && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="informacion" titulo="Sin permiso para solicitar la liberación">
            Su perfil puede devolver mercancía al proveedor, pero la solicitud de
            liberación la registra quien tiene el permiso de creación de solicitudes.
          </Aviso>
        </div>
      )}

      {puedeSolicitar && !puedeDevolver && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="informacion" titulo="Sin permiso para devolver al proveedor">
            Su perfil puede solicitar la liberación de un lote retenido, pero la
            devolución al proveedor la ejecuta el responsable técnico.
          </Aviso>
        </div>
      )}

      <div style={{ marginBottom: 16 }}>
        <Aviso nivel="informacion" titulo="Reglas del almacén de cuarentena">
          Los almacenes de tipo cuarentena no permiten salida a consumo ni traslado
          ordinario. Las únicas salidas son tres: liberación, que exige la aprobación del
          responsable técnico; devolución al proveedor, que exige justificación escrita; y
          baja, que sigue el trámite de aprobación dual. Un lote vencido no se puede
          liberar, pero sí devolver o dar de baja. El sistema no mueve ninguna existencia
          por su cuenta: toda retención y toda salida las ordena una persona, que queda
          registrada como responsable.
        </Aviso>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Solicitudes pendientes de liberacion                               */}
      {/* ------------------------------------------------------------------ */}
      {/* Visible y operable solo para quien tiene el permiso de decidir. Ocultarla a los demas es
          coherencia visual con la matriz de permisos; la barrera es la base, que rechaza con MDPER
          la decision de quien no tiene la facultad. */}
      {puedeDecidir && (
        <div style={{ marginBottom: 16 }}>
          <Tarjeta
            titulo="Solicitudes de liberación pendientes"
            subtitulo="La liberación exige su aprobación como responsable técnico"
            icono={<IconoAprobaciones />}
            ajustada
          >
            {solicitudes.status === 'pending' && (
              <div className="placeholder">Cargando las solicitudes…</div>
            )}
            {solicitudes.status === 'error' && (
              <Aviso nivel="error" titulo="No fue posible cargar las solicitudes">
                La consulta a la base no respondió. Verifique su conexión y vuelva a
                intentar.
              </Aviso>
            )}
            {solicitudes.status === 'success' && solicitudes.data.length === 0 && (
              <div className="placeholder">
                No hay solicitudes de liberación pendientes de decisión.
              </div>
            )}
            {solicitudes.status === 'success' && solicitudes.data.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th style={{ width: 150 }}>Solicitud</th>
                    <th>Producto</th>
                    <th style={{ width: 110 }}>Lote</th>
                    <th style={{ width: 110 }}>Almacén</th>
                    <th style={{ width: 90, textAlign: 'right' }}>Cantidad</th>
                    <th style={{ width: 150 }}>Solicitó</th>
                    <th style={{ width: 140 }}>Fecha</th>
                    <th style={{ width: 110 }}>En espera</th>
                    <th>Motivo escrito por el solicitante</th>
                    <th style={{ width: 110 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {solicitudes.data.map((s) => (
                    <tr key={s.consecutivo}>
                      <td className="t-mono t-strong">{s.consecutivo}</td>
                      <td className="t-strong">
                        {s.producto_descripcion}
                        <div className="t-sec">
                          {etiquetaTipoSolicitud(s.tipo, s.sentido_efectivo)}
                        </div>
                      </td>
                      <td className="t-mono">{s.lote ?? 'Sin lote'}</td>
                      <td>{s.almacen_nombre ?? s.almacen_codigo}</td>
                      <td className="num">{s.cantidad}</td>
                      <td>
                        {s.solicitante_nombre ?? (
                          <span className="t-sec">No disponible</span>
                        )}
                      </td>
                      <td className="t-mono">{formatearFechaHora(s.fecha_solicitud)}</td>
                      {/* Los minutos los calculo la BASE con su reloj; aqui solo se escriben en
                          dias y horas (decision D10). */}
                      <td>{formatearEspera(s.minutos_espera)}</td>
                      <td>{s.motivo}</td>
                      <td>
                        <Boton
                          variante="principal"
                          tamano="pequeno"
                          onClick={() => {
                            setExito('');
                            setEnRevision(s);
                          }}
                        >
                          Revisar
                        </Boton>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Tarjeta>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Existencias retenidas                                              */}
      {/* ------------------------------------------------------------------ */}
      <Tarjeta
        titulo="Existencias retenidas"
        subtitulo="Bloqueadas para consumo y para traslado ordinario"
        icono={<IconoCuarentena />}
        ajustada
      >
        {retenidas.status === 'pending' && (
          <div className="placeholder">Cargando las existencias retenidas…</div>
        )}
        {retenidas.status === 'error' && (
          <Aviso nivel="error" titulo="No fue posible cargar la cuarentena">
            La consulta a la base no respondió. Verifique su conexión y vuelva a intentar;
            si el problema persiste, avise al administrador del sistema.
          </Aviso>
        )}
        {retenidas.status === 'success' && retenidas.data.length === 0 && (
          <div className="placeholder">
            No hay existencias retenidas en ningún almacén de cuarentena.
          </div>
        )}
        {retenidas.status === 'success' && retenidas.data.length > 0 && (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th style={{ width: 140 }}>Categoría</th>
                  {/* La maqueta fijaba el almacen en el titulo de la tarjeta («Existencias en el
                      almacen 03 Cuarentena»). Esta pantalla muestra TODOS los almacenes de
                      cuarentena, porque la institucion puede tener mas de uno, de modo que el
                      almacen tiene que ir en la fila: sin esta columna, el mismo producto y lote
                      retenido en dos almacenes produce dos filas identicas a la vista y el operario
                      no sabe sobre cual esta operando. */}
                  <th style={{ width: 130 }}>Almacén</th>
                  <th style={{ width: 110 }}>Lote</th>
                  <th style={{ width: 100 }}>Vence</th>
                  <th style={{ width: 150 }}>Semáforo</th>
                  <th style={{ width: 90, textAlign: 'right' }}>Cantidad</th>
                  <th style={{ width: 150 }}>Documento de origen</th>
                  <th style={{ width: 210 }}>Motivo de la retención</th>
                  <th style={{ width: 70, textAlign: 'right' }}>Días</th>
                  <th style={{ width: 280 }}>Destino posible</th>
                </tr>
              </thead>
              <tbody>
                {retenidas.data.map((f) => {
                  const clave = `${f.producto_codigo}|${f.lote ?? ''}|${f.almacen_codigo}`;
                  // EL BLOQUEO LO DICE LA BASE, NO LA COLUMNA DE LA VISTA. vw_cuarentena expone
                  // solicitud_pendiente leyendo solicitud_aprobacion, y esa lectura esta recortada
                  // por la politica de la tabla: trae nulo cuando la solicitud la creo otra persona.
                  // Con la columna sola, un auxiliar veia las tres acciones habilitadas sobre un
                  // lote que el responsable tecnico ya habia propuesto dar de baja, y la base se lo
                  // rechazaba al grabar. La columna se conserva para NOMBRAR la solicitud cuando
                  // quien mira puede verla, que es informacion util y no una decision.
                  const bloqueada = estaBloqueado(
                    bloqueados.data,
                    f.producto_codigo,
                    f.lote,
                    f.almacen_codigo,
                  );
                  const tipoDelTramite = tipoQueBloquea(
                    bloqueados.data,
                    f.producto_codigo,
                    f.lote,
                    f.almacen_codigo,
                  );
                  return (
                    <tr key={clave}>
                      <td className="t-strong">{f.producto_descripcion}</td>
                      <td>{f.categoria}</td>
                      <td>
                        <span className="t-mono">{f.almacen_codigo}</span>{' '}
                        {f.almacen_nombre ?? ''}
                      </td>
                      <td className="t-mono">{f.lote ?? 'Sin lote'}</td>
                      <td className="t-mono">
                        {f.fecha_vencimiento
                          ? formatearFecha(f.fecha_vencimiento)
                          : 'No aplica'}
                      </td>
                      <td>
                        {diaHoy.hoy && (
                          <ChipVencimiento
                            fechaVencimiento={f.fecha_vencimiento}
                            hoy={diaHoy.hoy}
                            umbralVerdeMeses={umbralVerde}
                            umbralAmarilloMeses={umbralAmarillo}
                          />
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {f.cantidad}
                        {f.unidad_base ? (
                          <div className="t-sec" style={{ fontSize: 11 }}>
                            {f.unidad_base}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div className="t-mono t-sec">{f.documento_origen ?? '—'}</div>
                        <div className="t-sec" style={{ fontSize: 11 }}>
                          {etiquetaTipoDocumento(f.documento_origen_tipo)}
                        </div>
                      </td>
                      <td>
                        <Chip
                          color={
                            f.motivo_retencion === 'no_conformidad_tecnica'
                              ? 'rojo'
                              : 'amarillo'
                          }
                          icono={<IconoCuarentena />}
                        >
                          {etiquetaMotivoRetencion(f.motivo_retencion)}
                        </Chip>
                        {f.justificacion_retencion ? (
                          <div className="t-sec" style={{ fontSize: 11, marginTop: 4 }}>
                            {f.justificacion_retencion}
                          </div>
                        ) : null}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {f.dias_permanencia == null ? (
                          <span className="t-sec">—</span>
                        ) : (
                          f.dias_permanencia
                        )}
                      </td>
                      <td>
                        {bloqueada ? (
                          <Chip color="info" icono={<IconoInfo />}>
                            {motivoDelBloqueo(tipoDelTramite)}
                            {f.solicitud_pendiente
                              ? ` · solicitud ${f.solicitud_pendiente}`
                              : ''}
                          </Chip>
                        ) : (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <Boton
                              variante="principal"
                              tamano="pequeno"
                              disabled={!puedeSolicitar}
                              onClick={() => {
                                setExito('');
                                setAccion({ clase: 'solicitar', fila: f });
                              }}
                            >
                              Solicitar liberación
                            </Boton>
                            <Boton
                              variante="secundaria"
                              tamano="pequeno"
                              disabled={!puedeDevolver}
                              onClick={() => {
                                setExito('');
                                setAccion({ clase: 'devolver', fila: f });
                              }}
                            >
                              Devolver
                            </Boton>
                            {/* La baja desde cuarentena NO se construye en este paso: sigue el
                                tramite de aprobacion dual, que es el modulo de bajas y ajustes.
                                La accion aparece en la tabla, como muestra la maqueta, pero ACTIVA
                                y no inactiva: al pulsarla explica que el tramite se habilita en el
                                Paso 14 y cuales son, mientras tanto, las dos salidas disponibles.
                                Un control inactivo sin explicacion no le dice nada al operario, y
                                media implementacion del tramite dual seria peor que su ausencia.
                                Asunto P37 de docs/13. */}
                            <Boton
                              variante="peligro"
                              tamano="pequeno"
                              onClick={() => {
                                setExito('');
                                setAccion({ clase: 'baja', fila: f });
                              }}
                            >
                              Dar de baja
                            </Boton>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>

      {/* ------------------------------------------------------------------ */}
      {/* Modales de las tres acciones y de la decision                      */}
      {/* ------------------------------------------------------------------ */}
      <Modal
        abierto={accion?.clase === 'solicitar'}
        alCambiar={(v) => !v && cerrar()}
        titulo="Solicitar la liberación del lote"
        icono={<IconoAprobaciones />}
        descripcion="La solicitud no mueve el inventario. Deja el lote bloqueado y queda pendiente de la aprobación del responsable técnico, que es quien ejecuta la liberación."
        pie={
          <>
            <Boton variante="secundaria" onClick={cerrar}>
              Cancelar
            </Boton>
            <Boton
              variante="principal"
              onClick={() => {
                setError('');
                mutSolicitar.mutate();
              }}
              disabled={mutSolicitar.isPending}
            >
              {mutSolicitar.isPending ? 'Registrando…' : 'Registrar solicitud'}
            </Boton>
          </>
        }
      >
        {accion?.clase === 'solicitar' && (
          <>
            <div className="hint" style={{ marginBottom: 10 }}>
              {accion.fila.producto_descripcion} · lote {accion.fila.lote ?? 'sin lote'} ·{' '}
              {cantidadEnUnidad(accion.fila.cantidad, accion.fila.unidad_base)} en el
              almacén {accion.fila.almacen_nombre ?? accion.fila.almacen_codigo}
            </div>
            <CampoTextoLargo
              id="cua-motivo"
              etiqueta="Motivo de la liberación"
              obligatorio
              ayuda={`Explique por qué el lote puede volver al inventario disponible. Mínimo ${longitudMinimaMotivo} caracteres; escritos ${motivo.trim().length}.`}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
            />
            {error && (
              <div style={{ marginTop: 12 }}>
                <Aviso nivel="error" titulo="No fue posible registrar la solicitud">
                  {error}
                </Aviso>
              </div>
            )}
          </>
        )}
      </Modal>

      <Modal
        abierto={accion?.clase === 'devolver'}
        alCambiar={(v) => !v && cerrar()}
        titulo="Devolver la mercancía al proveedor"
        icono={<IconoNo />}
        descripcion="La devolución saca la existencia del almacén de cuarentena y de la institución. Genera un documento propio con su movimiento de salida."
        pie={
          <>
            <Boton variante="secundaria" onClick={cerrar}>
              Cancelar
            </Boton>
            <Boton
              variante="principal"
              onClick={() => {
                setError('');
                mutDevolver.mutate();
              }}
              disabled={mutDevolver.isPending}
            >
              {mutDevolver.isPending ? 'Grabando…' : 'Confirmar devolución'}
            </Boton>
          </>
        }
      >
        {accion?.clase === 'devolver' && (
          <>
            <div className="hint" style={{ marginBottom: 10 }}>
              {accion.fila.producto_descripcion} · lote {accion.fila.lote ?? 'sin lote'} ·{' '}
              {cantidadEnUnidad(accion.fila.cantidad, accion.fila.unidad_base)} en el
              almacén {accion.fila.almacen_nombre ?? accion.fila.almacen_codigo}
            </div>
            <CampoSeleccion
              id="cua-proveedor"
              etiqueta="Proveedor"
              obligatorio
              marcador="Seleccione el proveedor"
              ayuda="Se ofrecen todos los proveedores del maestro, incluidos los suspendidos: a un proveedor se le devuelve mercancía precisamente cuando quedó suspendido."
              opciones={proveedoresDisponibles.map((p) => ({
                valor: p.id,
                etiqueta: `${p.razon_social} (${p.estado_vigencia})`,
              }))}
              value={proveedorId}
              onChange={(e) => setProveedorId(e.target.value)}
            />
            <div style={{ marginTop: 12 }}>
              <CampoTextoLargo
                id="cua-justificacion"
                etiqueta="Justificación de la devolución"
                obligatorio
                ayuda={`Explique qué se devuelve, por qué y con qué soporte. Mínimo ${longitudMinimaMotivo} caracteres; escritos ${justificacion.trim().length}.`}
                value={justificacion}
                onChange={(e) => setJustificacion(e.target.value)}
              />
            </div>
            {error && (
              <div style={{ marginTop: 12 }}>
                <Aviso nivel="error" titulo="No fue posible grabar la devolución">
                  {error}
                </Aviso>
              </div>
            )}
          </>
        )}
      </Modal>

      <Modal
        abierto={accion?.clase === 'baja'}
        alCambiar={(v) => !v && cerrar()}
        titulo="Solicitar la baja del lote retenido"
        icono={<IconoBajas />}
        descripcion="La solicitud no mueve el inventario. Deja el lote bloqueado y queda pendiente de la aprobación de otra persona con la facultad de decidir: usted no puede aprobar su propia solicitud."
        pie={
          <>
            <Boton variante="secundaria" onClick={cerrar}>
              Cancelar
            </Boton>
            <Boton
              variante="peligro"
              onClick={() => {
                setError('');
                mutBaja.mutate();
              }}
              disabled={mutBaja.isPending}
            >
              {mutBaja.isPending ? 'Registrando…' : 'Enviar a aprobación'}
            </Boton>
          </>
        }
      >
        {accion?.clase === 'baja' && (
          <>
            <div className="hint" style={{ marginBottom: 10 }}>
              {accion.fila.producto_descripcion} · lote {accion.fila.lote ?? 'sin lote'} ·{' '}
              {cantidadEnUnidad(accion.fila.cantidad, accion.fila.unidad_base)} en el
              almacén {accion.fila.almacen_nombre ?? accion.fila.almacen_codigo}
            </div>
            <CampoSeleccion
              id="cua-tipo-baja"
              etiqueta="Tipo de baja"
              obligatorio
              ayuda="La causa cambia el rótulo del documento que genera la aprobación. Un lote retenido puede estar vencido o deteriorado."
              opciones={[
                { valor: 'baja_deterioro', etiqueta: 'Baja por deterioro' },
                { valor: 'baja_vencimiento', etiqueta: 'Baja por vencimiento' },
              ]}
              value={tipoBaja}
              onChange={(e) =>
                setTipoBaja(e.target.value as 'baja_vencimiento' | 'baja_deterioro')
              }
            />
            <div style={{ marginTop: 12 }}>
              <CampoTextoLargo
                id="cua-motivo-baja"
                etiqueta="Motivo de la baja"
                obligatorio
                ayuda={`Explique por qué el lote retenido debe retirarse del inventario y con qué soporte. Mínimo ${longitudMinimaMotivo} caracteres; escritos ${motivo.trim().length}. Este texto es lo que leerá quien aprueba para decidir.`}
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </div>
            <div style={{ marginTop: 12 }}>
              <Aviso
                nivel="advertencia"
                titulo="La baja se descuenta del almacén de cuarentena"
              >
                La solicitud se registra sobre el almacén de cuarentena donde está
                retenida la existencia, de modo que la aprobación la descuenta de ahí y no
                del almacén general. Mientras esté pendiente, este lote tampoco podrá
                liberarse ni devolverse al proveedor.
              </Aviso>
            </div>
            {error && (
              <div style={{ marginTop: 12 }}>
                <Aviso nivel="error" titulo="No fue posible registrar la solicitud">
                  {error}
                </Aviso>
              </div>
            )}
          </>
        )}
      </Modal>

      {/* Decision de una solicitud de liberacion. Es el COMPONENTE COMPARTIDO (decision D1), el
          mismo que usa la bandeja de aprobaciones: el texto que el aprobador lee antes de mover
          existencia no puede depender de por cual pantalla entro. Antes aqui habia un modal propio
          con su propia mutacion. */}
      <DialogoDecision
        solicitud={enRevision}
        alCerrar={() => setEnRevision(null)}
        alDecidido={(resultado, aprobada, decidida) => {
          invalidarTodo();
          setEnRevision(null);
          // Derivado del tipo, igual que en la bandeja: el texto vive en un solo sitio.
          setExito(mensajeDeLaDecision(decidida, aprobada, resultado));
        }}
        almacenesGenerales={almacenesGenerales.map((a) => ({
          codigo: a.codigo,
          nombre: a.nombre,
        }))}
        hoy={diaHoy.hoy}
        umbralVerdeMeses={umbralVerde}
        umbralAmarilloMeses={umbralAmarillo}
      />
    </Pagina>
  );
}
