import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarSolicitudes,
  solicitarBajaOAjuste,
  type SentidoAjuste,
  type SolicitudAprobacion,
} from '../../api/solicitudes';
import { listarLotesDeAlmacen } from '../../api/traslado';
import { listarAlmacenes, listarProductos } from '../../api/maestros';
import { mapaBaldesBloqueados } from '../../api/bloqueos';
import {
  AVISO_BLOQUEOS_NO_VERIFICADOS,
  estaBloqueado,
  lotesSinBloqueo,
  tipoQueBloquea,
} from '../../dominio/bloqueos';
import { obtenerConsecutivos } from '../../api/configuracion';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import {
  obtenerParametros,
  mesesSemaforoVerde,
  mesesSemaforoAmarillo,
} from '../../api/parametros';
import { usePermiso, useSesion } from '../../contexto/SesionContexto';
import { calcularSemaforo } from '../../dominio/semaforo';
import { formatearFecha, formatearFechaHora } from '../../dominio/fechas';
import {
  etiquetaTipoSolicitud,
  cantidadConSentido,
  textoEstadoSolicitud,
  motivoDelBloqueo,
} from '../../dominio/solicitudes';
import { reglasDeCorreccion, type ReglaCorreccion } from './reglas';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla, { type ColumnaTabla } from '../../componentes/datos/Tabla';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import ChipVencimiento from '../../componentes/datos/ChipVencimiento';
import Campo from '../../componentes/formulario/Campo';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import CampoTextoLargo from '../../componentes/formulario/CampoTextoLargo';
import {
  IconoBajas,
  IconoCandado,
  IconoInfo,
  IconoSi,
  IconoNo,
  IconoReloj,
} from '../../componentes/Iconos';

// Pantalla del modulo de bajas y ajustes (Paso 14, M09, maqueta diseno/maqueta/19_bajas_ajustes.html).
//
// NINGUN DATO SE ESCRIBE AQUI. La solicitud se crea invocando solicitar_baja_o_ajuste;
// solicitud_aprobacion, documento, documento_linea y movimiento_kardex estan cerradas a escritura
// directa por las politicas de la base (CLAUDE.md, numeral critico 4). Esta pantalla NO decide
// ninguna solicitud: la decision vive en la bandeja de aprobaciones y la toma quien tiene la
// facultad, que no puede ser quien la creo (MDDUA).
//
// LO QUE LA PANTALLA VALIDA ES COMODIDAD, NO BARRERA. La longitud minima del motivo, la cantidad
// contra el saldo y el bloqueo del lote se repiten aqui para que el operario lo sepa antes de
// enviar, pero la base los vuelve a imponer con MDR13, MDR08 y MDBLQ, y es ahi donde la regla es
// real.
//
// NINGUNA CIFRA NI NINGUN PLAZO ESTA CABLEADO. La longitud minima del motivo y el plazo de anulacion
// se leen de la tabla parametro; las series de consecutivo, de la misma funcion que alimenta la
// pestana de consecutivos de la configuracion (decision D11, ver ./reglas.ts). El saldo de cada lote
// llega de vw_saldo, que es la unica definicion del saldo (regla innegociable 7).
//
// NINGUN ESTADO SE COMUNICA SOLO CON COLOR (regla R17): cada chip lleva texto e icono. El inventario
// no se valoriza: ninguna cifra de esta pantalla transporta valor (regla innegociable 9).

type TipoFormulario = 'baja_vencimiento' | 'baja_deterioro' | 'ajuste';

// Lee un parametro como entero positivo, o devuelve null si falta o no lo es. El null es
// significativo: quiere decir "la configuracion todavia no se pudo leer", y la pantalla lo muestra
// como tal en lugar de inventar un valor por omision. Un `Number('abc')` daria NaN, y comparar
// contra NaN es siempre falso, de modo que una validacion escrita sobre NaN pasaria en silencio.
function enteroPositivo(valor: string | undefined): number | null {
  const n = Number.parseInt(valor ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function ChipEstado({ s }: { s: SolicitudAprobacion }) {
  const texto = textoEstadoSolicitud(s);
  if (s.estado === 'pendiente') {
    return (
      <Chip color="amarillo" icono={<IconoReloj />}>
        {texto}
      </Chip>
    );
  }
  if (s.estado === 'aprobada') {
    return (
      <Chip color="verde" icono={<IconoSi />}>
        {texto}
      </Chip>
    );
  }
  return (
    <Chip color="rojo" icono={<IconoNo />}>
      {texto}
    </Chip>
  );
}

export default function BajasAjustes() {
  const qc = useQueryClient();
  const { almacenActivo } = useSesion();
  const puedeSolicitar = usePermiso('solicitudes', 'crear');
  // Solo para rotular el historial con la verdad (ver el titulo de esa tarjeta). No habilita nada:
  // esta pantalla no decide ninguna solicitud.
  const puedeDecidir = usePermiso('solicitudes', 'decidir');

  const [tipo, setTipo] = useState<TipoFormulario>('baja_vencimiento');
  const [productoCodigo, setProductoCodigo] = useState('');
  const [lote, setLote] = useState('');
  const [almacen, setAlmacen] = useState(almacenActivo?.codigo ?? '');
  const [cantidad, setCantidad] = useState('');
  const [sentido, setSentido] = useState<SentidoAjuste>('salida');
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [exito, setExito] = useState('');

  // =============================================================================================
  // CONTEXTO DEL ENLACE QUE LLEGA DESDE EL TABLERO (decision T4 del Paso 17A)
  // =============================================================================================
  // La alerta de lote vencido con existencia propone «Solicitar baja» y su enlace trae el producto,
  // el lote y el almacen del balde. Llegar al formulario vacio obligaria al operario a volver a
  // buscar a mano el balde que la alerta acababa de nombrarle, con el riesgo de equivocarse de lote
  // y pedir la baja del equivocado. Es el mismo patron -y el mismo razonamiento- del enlace que el
  // kardex ya acepta: un enlace que promete llevar a un registro y no lleva es peor que no
  // ofrecerlo.
  // SE APLICA UNA SOLA VEZ, AL LLEGAR. Despues el formulario es del operario: si se impusiera en
  // cada dibujado, cambiar un campo a mano seria imposible.
  // ESTO NO ES UNA AUTORIZACION. Precargar tres campos no salta ninguna barrera: la cantidad, el
  // motivo y el permiso siguen siendo del operario, y la base rechaza igual una solicitud sobre un
  // balde ajeno, sin saldo o ya bloqueado.
  const [parametrosUrl] = useSearchParams();
  const yaAplicoLaUrl = useRef(false);
  useEffect(() => {
    if (yaAplicoLaUrl.current) {
      return;
    }
    const producto = parametrosUrl.get('producto');
    if (!producto) {
      return;
    }
    yaAplicoLaUrl.current = true;
    setProductoCodigo(producto);
    const loteUrl = parametrosUrl.get('lote');
    if (loteUrl) {
      setLote(loteUrl);
    }
    const almacenUrl = parametrosUrl.get('almacen');
    if (almacenUrl) {
      setAlmacen(almacenUrl);
    }
  }, [parametrosUrl]);

  const solicitudes = useQuery({
    queryKey: ['solicitudes', 'todas'],
    queryFn: listarSolicitudes,
  });
  const almacenes = useQuery({ queryKey: ['almacenes'], queryFn: listarAlmacenes });
  const productos = useQuery({ queryKey: ['productos'], queryFn: listarProductos });
  const parametros = useQuery({ queryKey: ['parametros'], queryFn: obtenerParametros });
  const diaHoy = useHoyInstitucional();
  const consecutivos = useQuery({
    queryKey: ['consecutivos'],
    queryFn: obtenerConsecutivos,
  });
  // Lotes con saldo del almacen elegido. Se leen de vw_saldo (decision del Paso 13, reutilizada
  // aqui): el saldo tiene una sola definicion y esta pantalla no vuelve a sumar el kardex.
  const lotes = useQuery({
    queryKey: ['lotes-almacen', almacen],
    queryFn: () => listarLotesDeAlmacen(almacen),
    enabled: almacen !== '',
  });

  const almacenesActivos = useMemo(
    () => (almacenes.data ?? []).filter((a) => a.estado === 'activo'),
    [almacenes.data],
  );

  // LOS DOS PARAMETROS SE LEEN, Y MIENTRAS NO LLEGUEN LA PANTALLA NO AFIRMA NINGUNA CIFRA. Es una
  // correccion de la auditoria de interfaz de este paso: antes caian a 120 y a 30 con `?? 120` y
  // `?? 30`, de modo que la tabla de reglas afirmaba "al menos 120 caracteres" y "30 dias" mientras
  // la consulta cargaba y, peor, si el superadministrador habia cambiado el valor y la consulta
  // fallaba. Una pantalla que explica reglas no puede inventar la regla: si el valor no esta, se
  // dice que la configuracion no se pudo leer y la cifra se omite. La barrera, como siempre, es la
  // base, que rechaza con MDR13 y con MDR16 con el valor de verdad.
  const longitudMinimaMotivo = enteroPositivo(parametros.data?.longitud_minima_motivo);
  const plazoAnulacionDias = enteroPositivo(parametros.data?.plazo_anulacion_dias);
  const umbralVerde = mesesSemaforoVerde(parametros.data ?? {});
  const umbralAmarillo = mesesSemaforoAmarillo(parametros.data ?? {});

  // Baldes bloqueados por un tramite pendiente, respondidos por la BASE.
  //
  // NOTA DE IMPLEMENTACION. 2026-11-18. Paso 14 (M09). Aqui se derivaban de las solicitudes que la
  // pantalla ya habia cargado, y eso advertia del bloqueo UNICAMENTE cuando la solicitud pendiente
  // era propia: la politica de solicitud_aprobacion no deja ver las ajenas. El propietario encontro
  // el mismo defecto en la pantalla de salidas y la correccion es la misma para las cinco pantallas
  // que ofrecen lotes: lo pregunta baldes_bloqueados_por_solicitud, que devuelve el balde y el tipo
  // de tramite sin revelar motivo ni solicitante. Ver src/api/bloqueos.ts.
  const bloqueados = useQuery({
    queryKey: ['baldes-bloqueados'],
    queryFn: mapaBaldesBloqueados,
  });
  // Lotes del producto elegido en el almacen elegido, con su saldo y su vencimiento.
  const lotesDelProducto = useMemo(
    () => (lotes.data ?? []).filter((l) => l.producto_codigo === productoCodigo),
    [lotes.data, productoCodigo],
  );

  // Los que SE OFRECEN son los que no tienen un tramite pendiente: el numeral 17 exige que un lote
  // en tramite no se ofrezca, y un balde admite una sola solicitud a la vez. Antes se ofrecian todos
  // y el aviso llegaba despues de elegir; y con la lectura recortada de las solicitudes, para un
  // tramite ajeno no llegaba nunca.
  const lotesOfrecidos = useMemo(
    () => lotesSinBloqueo(lotesDelProducto, almacen, bloqueados.data),
    [lotesDelProducto, bloqueados.data, almacen],
  );

  // El elegido se busca entre TODOS y no solo entre los ofrecidos: si el operario ya habia elegido
  // un lote y entretanto alguien registro una solicitud sobre el, la pantalla tiene que seguir
  // mostrando su saldo y advertir del bloqueo, no quedarse en blanco como si el lote no existiera.
  const loteElegido = useMemo(
    () => lotesDelProducto.find((l) => (l.lote ?? '') === lote),
    [lotesDelProducto, lote],
  );

  // ESTADO DE VENCIMIENTO DEL LOTE ELEGIDO, con el reloj del SERVIDOR y la escala UNICA del sistema
  // (src/dominio/semaforo.ts). Decide si se puede ofrecer el tipo "baja por vencimiento": la base lo
  // rechaza con MDVAL cuando el lote no esta vencido, porque el documento afirmaria un hecho que no
  // ocurrio, y la pantalla no debe ofrecer lo que la base va a rechazar (numeral 17).
  //
  // Mientras no haya lote elegido el estado es nulo y el tipo SI se ofrece: antes de elegir no se
  // puede saber, y esconder la opcion dejaria al operario sin entender por que falta.
  const estadoDelLote =
    loteElegido && diaHoy.hoy
      ? calcularSemaforo(
          loteElegido.fecha_vencimiento,
          diaHoy.hoy,
          umbralVerde,
          umbralAmarillo,
        )
      : null;
  const loteVencido = estadoDelLote === 'vencido';
  const puedeOfrecerBajaPorVencimiento = estadoDelLote === null || loteVencido;

  // Si el balde que el formulario tiene elegido esta bloqueado, y por que tramite. La decision es
  // del modulo de dominio, el mismo que usan las demas pantallas que ofrecen lotes.
  const hayBaldeElegido = productoCodigo !== '' && almacen !== '';
  const baldeBloqueado =
    hayBaldeElegido && estaBloqueado(bloqueados.data, productoCodigo, lote, almacen);
  const tramiteQueBloquea = hayBaldeElegido
    ? tipoQueBloquea(bloqueados.data, productoCodigo, lote, almacen)
    : null;

  // Consecutivo que tomara la solicitud segun el tipo elegido, leido de consecutivos_estado sin
  // consumir numeracion. Nulo mientras la consulta no responda o si esa serie no figura.
  const proximoConsecutivo =
    (consecutivos.data ?? []).find(
      (c) => c.tipo === (tipo === 'ajuste' ? 'solicitud_ajuste' : 'solicitud_baja'),
    )?.proximo ?? null;

  const reglas: ReglaCorreccion[] = useMemo(
    () =>
      reglasDeCorreccion({
        longitudMinimaMotivo,
        plazoAnulacionDias,
        formatoSerieBaja:
          (consecutivos.data ?? []).find((c) => c.tipo === 'solicitud_baja')?.formato ??
          null,
        formatoSerieAjuste:
          (consecutivos.data ?? []).find((c) => c.tipo === 'solicitud_ajuste')?.formato ??
          null,
      }),
    [longitudMinimaMotivo, plazoAnulacionDias, consecutivos.data],
  );

  function limpiarFormulario() {
    setProductoCodigo('');
    setLote('');
    setCantidad('');
    setMotivo('');
    setSentido('salida');
    setError('');
  }

  const esAjuste = tipo === 'ajuste';
  // Un ajuste de ENTRADA no se mide contra el saldo: suma existencia que el sistema no tenia
  // registrada, y el balde puede estar en cero. Es la misma distincion que hace la base.
  const mideSaldo = !esAjuste || sentido === 'salida';

  const mutacion = useMutation({
    mutationFn: async () => {
      const cantidadNumero = Number(cantidad);
      if (!productoCodigo) {
        throw new Error('Seleccione el producto de la solicitud.');
      }
      if (!almacen) {
        throw new Error('Seleccione el almacén de la solicitud.');
      }
      // Number.isFinite descarta de paso el texto no numerico y los valores no finitos, que la base
      // tambien rechaza (restriccion ck_solicitud_cantidad_finita de la migracion 0036).
      if (!Number.isFinite(cantidadNumero) || cantidadNumero <= 0) {
        throw new Error(
          'La cantidad debe ser un número positivo. El sentido del ajuste se declara aparte, no con el signo.',
        );
      }
      // La cantidad contra el saldo, cuando el movimiento resta y el saldo del lote se conoce. Es
      // comodidad: la base lo vuelve a comprobar al solicitar y OTRA VEZ al aprobar, con MDR08.
      if (mideSaldo && loteElegido && cantidadNumero > loteElegido.saldo) {
        throw new Error(
          `El saldo disponible del lote en ese almacén es de ${loteElegido.saldo}. No es posible retirar ${cantidadNumero}.`,
        );
      }
      // La baja por vencimiento exige un lote vencido. Se comprueba aqui con el reloj del servidor
      // para no hacer un viaje inutil; la barrera es la base, que la rechaza con MDVAL porque el
      // documento afirmaria un hecho que no ocurrio.
      if (tipo === 'baja_vencimiento' && estadoDelLote !== null && !loteVencido) {
        throw new Error(
          'Ese lote todavía no está vencido, de modo que no puede darse de baja por vencimiento: el documento afirmaría un hecho que no ocurrió. Si hay que retirarlo por otra causa, use la baja por deterioro y explíquela en el motivo.',
        );
      }
      // La longitud se comprueba aqui solo cuando el parametro se pudo leer. Si no se pudo, NO se
      // inventa un umbral: se manda la solicitud y la base la acepta o la rechaza con MDR13 y con
      // el valor de verdad, que es la unica barrera real de todos modos.
      if (longitudMinimaMotivo !== null && motivo.trim().length < longitudMinimaMotivo) {
        throw new Error(
          `El motivo debe tener al menos ${longitudMinimaMotivo} caracteres: es el texto que leerá quien aprueba para decidir.`,
        );
      }
      return solicitarBajaOAjuste({
        tipo,
        producto_codigo: productoCodigo,
        lote: lote === '' ? null : lote,
        almacen_codigo: almacen,
        cantidad: cantidadNumero,
        sentido: esAjuste ? sentido : undefined,
        motivo: motivo.trim(),
      });
    },
    onSuccess: (consecutivo) => {
      qc.invalidateQueries({ queryKey: ['solicitudes'] });
      qc.invalidateQueries({ queryKey: ['lotes-almacen'] });
      qc.invalidateQueries({ queryKey: ['baldes-bloqueados'] });
      // La pantalla de salidas guarda su propia lista de bloqueados bajo otra clave.
      qc.invalidateQueries({ queryKey: ['lotes-bloqueados'] });
      qc.invalidateQueries({ queryKey: ['cuarentena'] });
      setExito(
        `Se registró la solicitud ${consecutivo} y quedó pendiente de aprobación. El lote queda bloqueado para despacho hasta que se decida. El inventario no se ha afectado.`,
      );
      limpiarFormulario();
    },
    onError: (e) => setError((e as Error).message),
  });

  const columnas: ColumnaTabla<SolicitudAprobacion>[] = [
    {
      clave: 'consecutivo',
      encabezado: 'Solicitud',
      celda: (s) => <span className="t-mono t-strong">{s.consecutivo}</span>,
    },
    {
      clave: 'fecha_solicitud',
      encabezado: 'Fecha',
      celda: (s) => (
        <span className="t-mono">{formatearFechaHora(s.fecha_solicitud)}</span>
      ),
    },
    {
      clave: 'tipo',
      encabezado: 'Tipo',
      celda: (s) => etiquetaTipoSolicitud(s.tipo, s.sentido_efectivo),
    },
    {
      clave: 'producto',
      encabezado: 'Producto',
      celda: (s) => (
        <>
          <div className="t-strong">{s.producto_descripcion}</div>
          <div className="t-sec t-mono">{s.producto_codigo}</div>
        </>
      ),
    },
    {
      clave: 'lote',
      encabezado: 'Lote',
      celda: (s) => <span className="t-mono">{s.lote ?? 'Sin lote'}</span>,
    },
    {
      clave: 'almacen',
      encabezado: 'Almacén',
      celda: (s) => s.almacen_nombre ?? s.almacen_codigo,
    },
    {
      clave: 'cantidad',
      encabezado: 'Cantidad',
      numerica: true,
      celda: (s) => cantidadConSentido(s.cantidad, s.tipo, s.sentido_efectivo),
    },
    {
      clave: 'solicitante',
      encabezado: 'Solicitada por',
      celda: (s) => s.solicitante_nombre ?? <span className="t-sec">No disponible</span>,
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (s) => <ChipEstado s={s} />,
    },
    {
      clave: 'decision',
      encabezado: 'Decisión',
      celda: (s) =>
        s.estado === 'pendiente' ? (
          <span className="t-sec">Sin decidir</span>
        ) : (
          <>
            <div className="t-sec">{formatearFechaHora(s.fecha_decision)}</div>
            {s.documento_generado && (
              <div className="t-mono t-sec">Documento {s.documento_generado}</div>
            )}
            {s.motivo_rechazo && <div className="t-sec">Rechazo: {s.motivo_rechazo}</div>}
            {s.observacion_decision && (
              <div className="t-sec">Observación: {s.observacion_decision}</div>
            )}
          </>
        ),
    },
  ];

  return (
    <Pagina
      titulo="Bajas y ajustes"
      descripcion="Toda baja y todo ajuste exigen un motivo escrito y la aprobación de otra persona con la facultad de decidir. Las correcciones quedan siempre visibles en el kardex: ningún registro grabado se borra. El inventario no se valoriza."
    >
      {exito && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="exito" titulo="Solicitud registrada">
            {exito}
          </Aviso>
        </div>
      )}

      {/* La consulta de baldes bloqueados fallo: la lista de lotes puede incluir alguno en
          tramite. Ver AVISO_BLOQUEOS_NO_VERIFICADOS en src/dominio/bloqueos.ts. */}
      {bloqueados.isError && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="advertencia" titulo="Trámites pendientes sin verificar">
            {AVISO_BLOQUEOS_NO_VERIFICADOS}
          </Aviso>
        </div>
      )}

      {!puedeSolicitar && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="informacion" titulo="Consulta sin registro">
            Su perfil permite consultar el histórico de solicitudes pero no registrar una
            baja ni un ajuste. El registro lo reservan las políticas de la base a quien
            tiene el permiso de creación de solicitudes.
          </Aviso>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Formulario de la solicitud                                         */}
      {/* ------------------------------------------------------------------ */}
      {puedeSolicitar && (
        <div style={{ marginBottom: 16 }}>
          <Tarjeta
            titulo="Registrar una solicitud"
            subtitulo="El inventario no se afecta hasta que la solicitud sea aprobada"
            icono={<IconoBajas />}
            /* La maqueta muestra el consecutivo que la solicitud va a tomar junto al titulo
               (SB-2026-000023). Se lee de consecutivos_estado, que es la funcion de SOLO LECTURA
               creada para esto: informa el proximo numero sin consumirlo, porque mostrarlo con
               siguiente_consecutivo quemaria un numero de la serie cada vez que alguien abre la
               pantalla. Se rotula "próximo" a proposito: entre que se dibuja y que se envia, otra
               persona puede emitir ese numero, y el consecutivo definitivo lo asigna la base al
               grabar. */
            acciones={
              proximoConsecutivo ? (
                <Chip color="gris">Próximo: {proximoConsecutivo}</Chip>
              ) : undefined
            }
          >
            <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              <CampoSeleccion
                id="baj-tipo"
                etiqueta="Tipo de solicitud"
                obligatorio
                opciones={[
                  ...(puedeOfrecerBajaPorVencimiento
                    ? [{ valor: 'baja_vencimiento', etiqueta: 'Baja por vencimiento' }]
                    : []),
                  { valor: 'baja_deterioro', etiqueta: 'Baja por deterioro' },
                  { valor: 'ajuste', etiqueta: 'Ajuste de inventario' },
                ]}
                value={tipo}
                onChange={(e) => {
                  setTipo(e.target.value as TipoFormulario);
                  // Se limpian producto y lote: las opciones que se ofrecen dependen del tipo y del
                  // sentido -un ajuste de entrada admite lote escrito a mano y los demas lo eligen
                  // de los que tienen saldo-, de modo que conservar la seleccion anterior deja en
                  // el formulario un balde que la lista nueva no contiene y que la base rechaza.
                  setProductoCodigo('');
                  setLote('');
                  setError('');
                }}
              />
              <CampoSeleccion
                id="baj-almacen"
                etiqueta="Almacén"
                obligatorio
                marcador="Seleccione el almacén"
                ayuda="Solo almacenes activos. Un almacén de cuarentena también admite baja: es una de las tres salidas de un lote retenido."
                opciones={almacenesActivos.map((a) => ({
                  valor: a.codigo,
                  etiqueta: `${a.codigo} ${a.nombre}${a.tipo === 'cuarentena' ? ' (cuarentena)' : ''}`,
                }))}
                value={almacen}
                onChange={(e) => {
                  setAlmacen(e.target.value);
                  setLote('');
                  setProductoCodigo('');
                }}
              />
              <CampoSeleccion
                id="baj-producto"
                etiqueta="Producto"
                obligatorio
                marcador="Seleccione el producto"
                ayuda={
                  esAjuste && sentido === 'entrada'
                    ? 'Un ajuste de entrada admite cualquier producto del maestro, porque puede corregir un lote cuyo saldo el sistema tiene en cero. El lote, eso sí, tiene que existir ya en el kardex de ese almacén.'
                    : 'Solo se ofrecen productos con existencia en el almacén elegido.'
                }
                opciones={
                  esAjuste && sentido === 'entrada'
                    ? (productos.data ?? []).map((p) => ({
                        valor: p.codigo_interno,
                        etiqueta: `${p.codigo_interno} · ${p.descripcion}`,
                      }))
                    : [
                        ...new Map(
                          (lotes.data ?? []).map((l) => [
                            l.producto_codigo,
                            {
                              valor: l.producto_codigo,
                              etiqueta: `${l.producto_codigo} · ${
                                (productos.data ?? []).find(
                                  (p) => p.codigo_interno === l.producto_codigo,
                                )?.descripcion ?? l.producto_codigo
                              }`,
                            },
                          ]),
                        ).values(),
                      ]
                }
                value={productoCodigo}
                onChange={(e) => {
                  setProductoCodigo(e.target.value);
                  setLote('');
                }}
              />
            </div>

            <div
              className="grid"
              style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginTop: 12 }}
            >
              {esAjuste && sentido === 'entrada' ? (
                <Campo
                  id="baj-lote-libre"
                  etiqueta="Lote"
                  ayuda="Escriba el lote tal como está en el kardex de ese almacén, o deje el campo vacío si el producto no maneja lote. Se escribe a mano, y no se elige de una lista, porque un ajuste de entrada corrige con frecuencia un lote cuyo saldo el sistema tiene en cero y que por eso no figura entre los disponibles. Lo que la base no admite es un lote que nunca estuvo en ese almacén: para ingresar un lote nuevo se usa la recepción, que exige factura y registro sanitario."
                  value={lote}
                  onChange={(e) => setLote(e.target.value)}
                />
              ) : (
                <CampoSeleccion
                  id="baj-lote"
                  etiqueta="Lote"
                  marcador="Seleccione el lote"
                  ayuda="Se ofrecen los lotes con existencia del producto en ese almacén, con su saldo. No se ofrece ninguno que ya tenga una solicitud pendiente de decisión, sea suya o de otra persona."
                  opciones={lotesOfrecidos.map((l) => ({
                    valor: l.lote ?? '',
                    etiqueta: `${l.lote ?? 'Sin lote'} · saldo ${l.saldo}${
                      l.fecha_vencimiento
                        ? ` · vence ${formatearFecha(l.fecha_vencimiento)}`
                        : ''
                    }`,
                  }))}
                  value={lote}
                  onChange={(e) => setLote(e.target.value)}
                />
              )}

              {esAjuste && (
                <CampoSeleccion
                  id="baj-sentido"
                  etiqueta="Sentido del ajuste"
                  obligatorio
                  ayuda="Entrada suma existencia que el sistema no tenía. Salida resta existencia que el sistema sí tenía."
                  opciones={[
                    { valor: 'salida', etiqueta: 'Salida (falta existencia)' },
                    { valor: 'entrada', etiqueta: 'Entrada (sobra existencia)' },
                  ]}
                  value={sentido}
                  onChange={(e) => {
                    setSentido(e.target.value as SentidoAjuste);
                    setLote('');
                    setProductoCodigo('');
                  }}
                />
              )}

              <Campo
                id="baj-cantidad"
                etiqueta="Cantidad"
                obligatorio
                type="number"
                min={0}
                step="any"
                ayuda={
                  loteElegido
                    ? `Saldo disponible del lote: ${loteElegido.saldo}.`
                    : mideSaldo
                      ? 'Elija el lote para ver su saldo disponible.'
                      : 'Un ajuste de entrada no se mide contra el saldo.'
                }
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
              />
            </div>

            {/* Semaforo del lote elegido, contra el dia de hoy EN LA INSTITUCION, que resuelve
                useHoyInstitucional con el reloj de la base y la zona horaria declarada (regla
                innegociable 4 y asunto P42). */}
            {loteElegido && diaHoy.hoy && (
              <div
                style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center' }}
              >
                <span className="t-sec">Estado del lote:</span>
                <ChipVencimiento
                  fechaVencimiento={loteElegido.fecha_vencimiento}
                  hoy={diaHoy.hoy}
                  umbralVerdeMeses={umbralVerde}
                  umbralAmarilloMeses={umbralAmarillo}
                />
              </div>
            )}

            {/* Aviso de que ese balde ya esta en tramite. La barrera es MDBLQ en la base, y el
                aviso alcanza ahora tambien a las solicitudes de OTRAS personas, porque el bloqueo lo
                responde la base y no una lectura recortada de las solicitudes. El consecutivo no se
                nombra a proposito: la funcion no lo devuelve, y nombrarlo obligaria a exponer el
                tramite completo. */}
            {/* El tipo elegido dejo de corresponder al lote elegido. Pasa cuando se elige primero
                "baja por vencimiento" y despues un lote vigente: la opcion desaparece del selector,
                de modo que sin este aviso el formulario se quedaria con un tipo que ya no figura. */}
            {tipo === 'baja_vencimiento' && estadoDelLote !== null && !loteVencido && (
              <div style={{ marginTop: 12 }}>
                <Aviso nivel="advertencia" titulo="Ese lote todavía no está vencido">
                  Una baja por vencimiento sobre un lote vigente dejaría en el kardex un
                  documento que afirma un hecho que no ocurrió, y la base la rechaza. Si
                  hay que retirarlo por otra causa, elija <b>Baja por deterioro</b> y
                  explíquela en el motivo.
                </Aviso>
              </div>
            )}

            {baldeBloqueado && (
              <div style={{ marginTop: 12 }}>
                <Aviso
                  nivel="advertencia"
                  titulo="Ese lote ya tiene una solicitud en trámite"
                >
                  {motivoDelBloqueo(tramiteQueBloquea)} sobre ese producto, lote y
                  almacén. Un balde admite una sola solicitud a la vez: espere esa
                  decisión antes de registrar otra. Si la registró otra persona, el
                  responsable técnico o el superadministrador la verán en la bandeja de
                  aprobaciones.
                </Aviso>
              </div>
            )}

            <div style={{ marginTop: 12 }}>
              <CampoTextoLargo
                id="baj-motivo"
                etiqueta={esAjuste ? 'Motivo del ajuste' : 'Motivo de la baja'}
                obligatorio
                ayuda={
                  <>
                    {longitudMinimaMotivo === null
                      ? `Escritos ${motivo.trim().length} caracteres. El mínimo lo fija la configuración y no se pudo leer; la base lo exigirá al enviar.`
                      : `Mínimo ${longitudMinimaMotivo} caracteres; escritos ${motivo.trim().length}.`}{' '}
                    <b>
                      Este texto es lo que leerá quien aprueba para tomar su decisión.
                    </b>
                  </>
                }
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </div>

            <div style={{ marginTop: 12 }}>
              <Aviso
                nivel="advertencia"
                titulo="Al enviar, el lote queda bloqueado para despacho"
              >
                Otra persona con la facultad de decidir leerá su motivo y resolverá. Usted
                no puede aprobar su propia solicitud: la aprobación dual exige dos
                personas. El inventario no se afecta hasta que la solicitud sea aprobada
                y, mientras tanto, ese lote en ese almacén no podrá entregarse a ninguna
                área, trasladarse, liberarse de cuarentena ni devolverse al proveedor. El
                bloqueo es por producto, lote y almacén: el mismo lote en otro almacén
                sigue disponible.
              </Aviso>
            </div>

            {error && (
              <div style={{ marginTop: 12 }}>
                <Aviso nivel="error" titulo="No fue posible registrar la solicitud">
                  {error}
                </Aviso>
              </div>
            )}

            <div
              style={{
                marginTop: 14,
                display: 'flex',
                gap: 8,
                justifyContent: 'flex-end',
              }}
            >
              <Boton variante="secundaria" onClick={limpiarFormulario}>
                Limpiar
              </Boton>
              <Boton
                variante="principal"
                onClick={() => {
                  setError('');
                  setExito('');
                  mutacion.mutate();
                }}
                disabled={mutacion.isPending}
              >
                {mutacion.isPending ? 'Registrando…' : 'Enviar a aprobación'}
              </Boton>
            </div>
          </Tarjeta>
        </div>
      )}

      {/* ------------------------------------------------------------------ */}
      {/* Mis solicitudes                                                    */}
      {/* ------------------------------------------------------------------ */}
      <div style={{ marginBottom: 16 }}>
        <Tarjeta
          /* EL TITULO DICE LA VERDAD SEGUN QUIEN MIRA. La consulta no filtra por usuario: la
             politica de solicitud_aprobacion deja ver a cada quien las suyas y, a quien tiene
             solicitudes/decidir, TODAS. Para el superadministrador, que tiene las dos facultades,
             rotular esa tabla "Mis solicitudes" seria falso: ahi estan las de toda la institucion.
             Lo encontro la auditoria de interfaz de este paso. */
          titulo={puedeDecidir ? 'Solicitudes registradas' : 'Mis solicitudes'}
          subtitulo="Ningún registro grabado se borra: toda solicitud queda con su motivo, su decisión y su responsable"
          icono={<IconoCandado />}
          ajustada
        >
          {solicitudes.status === 'pending' && (
            <div className="placeholder">Cargando las solicitudes…</div>
          )}
          {solicitudes.status === 'error' && (
            <Aviso nivel="error" titulo="No fue posible cargar las solicitudes">
              La consulta a la base no respondió. Verifique su conexión y vuelva a
              intentar; si el problema persiste, avise al administrador del sistema.
            </Aviso>
          )}
          {solicitudes.status === 'success' && (
            <Tabla
              columnas={columnas}
              filas={solicitudes.data}
              claveFila={(s) => s.consecutivo}
              vacio="Aún no hay solicitudes registradas."
              fijarEncabezado
            />
          )}
        </Tarjeta>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* Reglas de correccion del inventario                                */}
      {/* ------------------------------------------------------------------ */}
      {/* Ninguna cifra de esta tabla esta escrita a mano: el plazo y la longitud minima vienen de la
          tabla parametro y las series de consecutivo, de la funcion que tambien alimenta la pantalla
          de configuracion (decision D11, ver ./reglas.ts). */}
      <Tarjeta
        titulo="Reglas de corrección del inventario"
        subtitulo="Tomadas de la configuración vigente, no escritas en la pantalla"
        icono={<IconoInfo />}
        ajustada
      >
        <Tabla
          columnas={[
            { clave: 'situacion', encabezado: 'Situación' },
            { clave: 'procedimiento', encabezado: 'Procedimiento aplicable' },
          ]}
          filas={reglas}
          claveFila={(r) => r.clave}
        />
      </Tarjeta>
    </Pagina>
  );
}
