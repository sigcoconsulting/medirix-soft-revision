import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { decidirSolicitud, type SolicitudAprobacion } from '../../api/solicitudes';
import {
  etiquetaTipoSolicitud,
  cantidadConSentido,
  cantidadEnUnidad,
  efectoDeLaDecision,
} from '../../dominio/solicitudes';
import { formatearFecha, formatearFechaHora } from '../../dominio/fechas';
import Modal from '../comunicacion/Modal';
import Aviso from '../comunicacion/Aviso';
import Chip from '../comunicacion/Chip';
import Boton from '../acciones/Boton';
import CampoSeleccion from '../formulario/CampoSeleccion';
import CampoTextoLargo from '../formulario/CampoTextoLargo';
import ChipVencimiento from '../datos/ChipVencimiento';
import type { DiaIso } from '../../dominio/hoyInstitucional';
import { IconoAprobaciones, IconoCandado } from '../Iconos';

// Dialogo de decision de una solicitud de aprobacion (Paso 14, M09, maqueta
// diseno/maqueta/07_aprobar_baja.html).
//
// ES UN COMPONENTE COMPARTIDO, Y ESA ES SU RAZON DE SER (decision D1 de la orden de etapa). Lo usan
// la bandeja de aprobaciones -para bajas, ajustes y liberaciones de cuarentena- y la pantalla de
// cuarentena, que en el Paso 13 tenia su propio dialogo escrito aparte. Dos implementaciones del
// mismo dialogo significan dos sitios donde corregir un texto, y lo que un aprobador lee antes de
// retirar existencia del inventario no puede depender de por cual pantalla entro. Lo unico que
// cambia por tipo es el resumen y el efecto al aprobar, y los dos se DERIVAN del tipo y del sentido
// de la solicitud (src/dominio/solicitudes.ts), no se escriben a mano aqui.
//
// NO ESCRIBE NADA POR SU CUENTA. La decision la toma la funcion decidir_solicitud, que exige el
// permiso solicitudes/decidir (MDPER), que quien decide no sea quien solicito (MDDUA), que la
// solicitud siga pendiente (MDR13), que el motivo del rechazo venga (MDVAL) y que el saldo alcance
// al aprobar (MDR08). Lo que este dialogo valida antes de llamar es comodidad para no hacer un
// viaje inutil a la base; la barrera es la base (CLAUDE.md, numeral critico 4).
//
// NINGUN ESTADO SE COMUNICA SOLO CON COLOR (regla R17): cada chip lleva texto e icono. El inventario
// no se valoriza: ninguna cifra de este dialogo transporta valor (regla innegociable 9).

export interface AlmacenDestino {
  codigo: string;
  nombre: string;
}

interface Props {
  // La solicitud a decidir, o null para mantener el dialogo cerrado.
  solicitud: SolicitudAprobacion | null;
  alCerrar: () => void;
  // Se invoca tras una decision registrada con exito. Recibe el consecutivo que devolvio la base
  // -el del documento generado si se aprobo, el de la solicitud si se rechazo- y LA SOLICITUD
  // decidida, porque el mensaje de confirmacion depende de su tipo y la pantalla no lo puede
  // adivinar (ver mensajeDeLaDecision en src/dominio/solicitudes.ts).
  alDecidido: (
    resultado: string,
    aprobada: boolean,
    decidida: SolicitudAprobacion,
  ) => void;
  // Almacenes generales activos, para el destino de una liberacion de cuarentena. Solo se usan
  // cuando la solicitud es de ese tipo; la base vuelve a validar el destino (MDR12).
  almacenesGenerales?: AlmacenDestino[];
  // DIA DE CALENDARIO EN LA INSTITUCION (AAAA-MM-DD), para el semaforo del lote: lo resuelve
  // useHoyInstitucional con el reloj de la base y la zona horaria declarada, nunca con el reloj del
  // equipo del operario (regla innegociable 4) y nunca en el calendario de Greenwich (asunto P42).
  // Si no llega, el semaforo no se dibuja: es preferible no mostrarlo a mostrarlo calculado con una
  // fecha que no es la de la institucion.
  hoy?: DiaIso | null;
  umbralVerdeMeses: number;
  umbralAmarilloMeses: number;
}

export default function DialogoDecision({
  solicitud,
  alCerrar,
  alDecidido,
  almacenesGenerales = [],
  hoy,
  umbralVerdeMeses,
  umbralAmarilloMeses,
}: Props) {
  const [decision, setDecision] = useState<'aprobar' | 'rechazar'>('aprobar');
  const [observacion, setObservacion] = useState('');
  const [motivoRechazo, setMotivoRechazo] = useState('');
  const [almacenDestino, setAlmacenDestino] = useState('');
  const [error, setError] = useState('');

  // El destino solo lo pide la liberacion de cuarentena: la baja y el ajuste afectan el almacen
  // donde esta la existencia y no mueven nada a otro sitio.
  const esLiberacion = solicitud?.tipo === 'liberacion_cuarentena';

  function limpiar() {
    setDecision('aprobar');
    setObservacion('');
    setMotivoRechazo('');
    setAlmacenDestino('');
    setError('');
  }

  // AL CAMBIAR DE SOLICITUD, EL FORMULARIO EMPIEZA LIMPIO, SIEMPRE. Es la red que hace innecesario
  // acordarse de limpiar en cada camino de cierre: la invariante no es "cada boton limpia" sino
  // "ninguna decision hereda lo que se escribio sobre otra solicitud". Sin ella, un motivo de
  // rechazo tecleado y abandonado podia reaparecer sobre la solicitud siguiente y rechazarla con el
  // texto equivocado.
  useEffect(() => {
    limpiar();
    // Se observa el consecutivo y no el objeto, porque la bandeja vuelve a leer la lista cada vez
    // que se invalida la consulta y entrega un objeto nuevo con los mismos datos: observar el
    // objeto borraria lo que el aprobador esta escribiendo en cada refresco.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [solicitud?.consecutivo]);

  const mutacion = useMutation({
    mutationFn: async () => {
      if (!solicitud) {
        throw new Error('No hay una solicitud seleccionada.');
      }
      const aprobar = decision === 'aprobar';
      if (aprobar && esLiberacion && !almacenDestino) {
        throw new Error('Indique el almacén general al que entra el producto liberado.');
      }
      if (!aprobar && !motivoRechazo.trim()) {
        throw new Error('Para rechazar la solicitud registre el motivo del rechazo.');
      }
      return decidirSolicitud(solicitud.consecutivo, {
        aprobar,
        almacen_destino: aprobar && esLiberacion ? almacenDestino : undefined,
        observacion_decision: aprobar ? observacion.trim() || undefined : undefined,
        motivo_rechazo: aprobar ? undefined : motivoRechazo.trim(),
      });
    },
    onSuccess: (resultado) => {
      const aprobada = decision === 'aprobar';
      // La solicitud se captura ANTES de limpiar: el padre suele poner la solicitud en nulo al
      // recibir esta llamada, y el mensaje de confirmacion necesita su tipo.
      const decidida = solicitud;
      limpiar();
      if (decidida) {
        alDecidido(resultado, aprobada, decidida);
      }
    },
    onError: (e) => setError((e as Error).message),
  });

  const efecto = solicitud
    ? efectoDeLaDecision(solicitud)
    : { alAprobar: '', alRechazar: '' };

  // El saldo puede llegar nulo porque el balde quedo en cero o porque la RLS del kardex lo oculta a
  // quien consulta. No es lo mismo y no se muestra como cero: se dice que no esta disponible.
  const saldoTexto =
    solicitud?.saldo_actual == null
      ? 'No disponible'
      : cantidadEnUnidad(solicitud.saldo_actual, solicitud.unidad_base);

  // La baja o el ajuste de salida que se lleva TODO el saldo del balde se anuncia de forma expresa:
  // es la diferencia entre retirar una parte del lote y dejarlo en cero, y es lo primero que un
  // aprobador quiere saber. La comparacion no calcula ningun saldo: compara dos cifras que ya
  // vienen de la base.
  const seLlevaTodo =
    solicitud != null &&
    solicitud.saldo_actual != null &&
    solicitud.sentido_efectivo === 'salida' &&
    Math.abs(solicitud.cantidad) >= solicitud.saldo_actual;

  return (
    <Modal
      abierto={solicitud != null}
      alCambiar={(abierto) => {
        if (!abierto) {
          limpiar();
          alCerrar();
        }
      }}
      titulo={
        solicitud
          ? `Revisar la solicitud ${solicitud.consecutivo}`
          : 'Revisar la solicitud'
      }
      icono={<IconoAprobaciones />}
      descripcion="La decisión queda registrada de forma permanente con su usuario y la fecha y hora del servidor. Ningún registro grabado se borra."
      pie={
        <>
          {/* CANCELAR TIENE QUE LIMPIAR, Y NO SOLO CERRAR. Si solo cerrara, el estado de ESTE
              dialogo -la decision elegida, el motivo del rechazo, el almacen de destino y el
              mensaje de error- sobreviviria hasta la proxima solicitud que se abriera, porque
              Radix no dispara alCambiar cuando el padre cierra el dialogo poniendo la solicitud
              en nulo. El efecto era concreto y peligroso: teclear un motivo de rechazo, cancelar,
              abrir OTRA solicitud y encontrarla ya en "Rechazar" con el motivo de la anterior
              escrito. Lo encontro la auditoria de interfaz de este paso. */}
          <Boton
            variante="secundaria"
            onClick={() => {
              limpiar();
              alCerrar();
            }}
          >
            Cancelar
          </Boton>
          <Boton
            variante={decision === 'rechazar' ? 'peligro' : 'principal'}
            onClick={() => {
              setError('');
              mutacion.mutate();
            }}
            disabled={mutacion.isPending}
          >
            {mutacion.isPending ? 'Registrando…' : 'Confirmar decisión'}
          </Boton>
        </>
      }
    >
      {solicitud && (
        <>
          {/* Advertencia de cabecera: dice en una frase que hace esta decision y que no se deshace.
              Se deriva del efecto real, no se escribe a mano (ver src/dominio/solicitudes.ts). */}
          <div style={{ marginBottom: 12 }}>
            <Aviso
              nivel="advertencia"
              titulo={`${etiquetaTipoSolicitud(solicitud.tipo, solicitud.sentido_efectivo)}, cantidad ${cantidadEnUnidad(solicitud.cantidad, solicitud.unidad_base)}`}
            >
              Lea el motivo escrito por quien solicita antes de decidir.{' '}
              {seLlevaTodo
                ? 'Esta operación retira la totalidad del saldo del lote en ese almacén.'
                : ''}
            </Aviso>
          </div>

          {/* Detalle de la solicitud, como la maqueta 07. Es una tabla de dos columnas -rotulo y
              dato- sin encabezado, de modo que toma el estilo de tabla del sistema sin inventar
              ninguna clase nueva. El rotulo va como celda tenue y no como `th`, porque la hoja de
              estilos dibuja los `th` del sistema sobre fondo grafito y en versalitas, que es el
              encabezado de una tabla de datos y no el rotulo de una ficha. */}
          <table>
            <tbody>
              <tr>
                <td className="t-sec" style={{ width: 170 }}>
                  Producto
                </td>
                <td>
                  <span className="t-strong">{solicitud.producto_descripcion}</span>{' '}
                  <span className="t-mono t-sec">{solicitud.producto_codigo}</span>
                </td>
              </tr>
              <tr>
                <td className="t-sec">Lote y vencimiento</td>
                {/* NO SE AFIRMA "SIN FECHA DE VENCIMIENTO" CUANDO SOLO SE DESCONOCE. La fecha llega
                    del mismo cruce con vw_saldo que el saldo, de modo que un balde sin saldo, o uno
                    que la RLS le oculta a quien consulta, trae las DOS columnas en nulo. En ese caso
                    decir "sin fecha de vencimiento" seria afirmar que el lote no caduca, que es
                    justo lo contrario de lo que un aprobador necesita oir, y el chip del semaforo
                    diria "Sin vencimiento" con la misma falsedad. Cuando el saldo si se conoce y la
                    fecha es nula, el lote de verdad no lleva vencimiento (es el caso legitimo de un
                    insumo) y entonces si se dice. */}
                <td>
                  <span className="t-mono">{solicitud.lote ?? 'Sin lote'}</span>
                  {solicitud.fecha_vencimiento ? (
                    <> · vence el {formatearFecha(solicitud.fecha_vencimiento)}</>
                  ) : solicitud.saldo_actual == null ? (
                    <> · vencimiento no disponible</>
                  ) : (
                    <> · sin fecha de vencimiento</>
                  )}{' '}
                  {hoy && solicitud.saldo_actual != null && (
                    <ChipVencimiento
                      fechaVencimiento={solicitud.fecha_vencimiento}
                      hoy={hoy}
                      umbralVerdeMeses={umbralVerdeMeses}
                      umbralAmarilloMeses={umbralAmarilloMeses}
                    />
                  )}
                </td>
              </tr>
              <tr>
                <td className="t-sec">Almacén</td>
                <td>
                  <span className="t-mono">{solicitud.almacen_codigo}</span>{' '}
                  {solicitud.almacen_nombre ?? ''}
                </td>
              </tr>
              <tr>
                <td className="t-sec">Cantidad solicitada</td>
                {/* La unidad solo se escribe cuando se conoce: poner "unidades" cuando no se sabe
                    afirmaria que la unidad base del producto es la unidad, y puede ser mL o gramos.
                    El signo lo lleva la cifra, por el sentido del ajuste. */}
                <td className="num">
                  {cantidadConSentido(
                    solicitud.cantidad,
                    solicitud.tipo,
                    solicitud.sentido_efectivo,
                  )}
                  {solicitud.unidad_base ? ` ${solicitud.unidad_base}` : ''}
                </td>
              </tr>
              <tr>
                <td className="t-sec">Saldo actual del lote</td>
                <td className="num">{saldoTexto}</td>
              </tr>
              <tr>
                <td className="t-sec">Solicitada por</td>
                <td>
                  {solicitud.solicitante_nombre ?? (
                    <span className="t-sec">No disponible</span>
                  )}{' '}
                  · {formatearFechaHora(solicitud.fecha_solicitud)}
                </td>
              </tr>
              <tr>
                <td className="t-sec">Estado del lote</td>
                <td>
                  <Chip color="info" icono={<IconoCandado />}>
                    Bloqueado por trámite
                  </Chip>
                </td>
              </tr>
            </tbody>
          </table>

          {/* El motivo escrito, completo y destacado: es el dato con el que se decide.
              El `pre-wrap` CONSERVA LOS SALTOS DE LINEA que escribio quien solicita. Sin el, un
              motivo redactado en varios parrafos -que es como se escribe una justificacion larga-
              se mostraria como un solo bloque corrido, y este es el unico texto de la pantalla en
              el que esa perdida cuesta legibilidad justo donde se toma la decision. Va en un
              `span`, que es contenido en linea y por tanto valido dentro del parrafo que dibuja
              Aviso. */}
          <div style={{ marginTop: 12, marginBottom: 12 }}>
            <Aviso nivel="informacion" titulo="Motivo escrito por quien solicita">
              <span style={{ whiteSpace: 'pre-wrap' }}>{solicitud.motivo}</span>
            </Aviso>
          </div>

          <CampoSeleccion
            id="dec-decision"
            etiqueta="Decisión"
            obligatorio
            opciones={[
              { valor: 'aprobar', etiqueta: 'Aprobar la solicitud' },
              { valor: 'rechazar', etiqueta: 'Rechazar la solicitud' },
            ]}
            value={decision}
            onChange={(e) => setDecision(e.target.value as 'aprobar' | 'rechazar')}
          />

          {esLiberacion && decision === 'aprobar' && (
            <div style={{ marginTop: 12 }}>
              <CampoSeleccion
                id="dec-destino"
                etiqueta="Almacén general de destino"
                obligatorio
                marcador="Seleccione el almacén"
                ayuda="Solo se ofrecen almacenes de tipo general activos: la liberación devuelve el producto al inventario disponible. La base rechaza cualquier otro destino."
                opciones={almacenesGenerales.map((a) => ({
                  valor: a.codigo,
                  etiqueta: `${a.codigo} ${a.nombre}`,
                }))}
                value={almacenDestino}
                onChange={(e) => setAlmacenDestino(e.target.value)}
              />
            </div>
          )}

          <div style={{ marginTop: 12 }}>
            {decision === 'aprobar' ? (
              <CampoTextoLargo
                id="dec-observacion"
                etiqueta="Observación de quien aprueba"
                ayuda="Opcional. Queda archivada junto a la decisión y visible en el histórico."
                value={observacion}
                onChange={(e) => setObservacion(e.target.value)}
              />
            ) : (
              <CampoTextoLargo
                id="dec-rechazo"
                etiqueta="Motivo del rechazo"
                obligatorio
                ayuda="Obligatorio al rechazar. Queda archivado y visible para quien solicitó."
                value={motivoRechazo}
                onChange={(e) => setMotivoRechazo(e.target.value)}
              />
            )}
          </div>

          {/* Que ocurre con cada opcion, derivado del efecto real de la funcion de la base. */}
          <div style={{ marginTop: 12 }}>
            {/* Los dos efectos van separados por saltos de linea y no por `div`: Aviso dibuja su
                contenido dentro de un parrafo, y un `div` dentro de un parrafo es marcado
                invalido -el navegador lo reacomoda y React lo advierte en consola-. */}
            <Aviso nivel="informacion" titulo="Qué ocurre con cada decisión">
              {efecto.alAprobar}
              <br />
              <br />
              {efecto.alRechazar}
            </Aviso>
          </div>

          {error && (
            <div style={{ marginTop: 12 }}>
              <Aviso nivel="error" titulo="No fue posible registrar la decisión">
                {error}
              </Aviso>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
