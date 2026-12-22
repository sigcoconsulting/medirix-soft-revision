import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  listarRecepciones,
  obtenerRecepcion,
  type RecepcionListado,
  type LineaRecepcionDetalle,
  type EstadoRecepcion,
  type NoConformidad,
} from '../../api/recepcion';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import type { ColumnaTabla } from '../../componentes/datos/Tabla';
import { usePermiso } from '../../contexto/SesionContexto';
import { formatearFecha, formatearFechaHora } from '../../dominio/fechas';
import type { DiaIso } from '../../dominio/hoyInstitucional';
import { ETIQUETA_CATEGORIA } from '../../componentes/IconosCategoria';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla from '../../componentes/datos/Tabla';
import IndicadorClave from '../../componentes/datos/IndicadorClave';
import Modal from '../../componentes/comunicacion/Modal';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import {
  IconoOjo,
  IconoDocumento,
  IconoCuarentena,
  IconoReloj,
  IconoSi,
  IconoRecepcion,
  IconoMas,
  IconoActa,
} from '../../componentes/Iconos';
import AccionAnular from '../../componentes/documentos/AccionAnular';
import NuevaRecepcion from './NuevaRecepcion';
import DisparadorImpresionActa from './DisparadorImpresionActa';
import {
  calcularIndicadoresRecepcion,
  conUnDecimal,
  pieActasDelMes,
  pieCumplimientoProveedor,
  pieNoConformidadTecnica,
  pieTiempoPedidoARecepcion,
  rotuloActasDelMes,
} from './indicadores';

// Pantalla del modulo de recepcion tecnica y administrativa (Paso 10, M05). Esta mitad es el
// listado de actas con sus cuatro indicadores (maqueta 04_recepcion_listado); la captura del acta
// es la otra mitad del modulo.
//
// NINGUN DATO DE ESTA PANTALLA SE ESCRIBE AQUI. El acta se graba invocando registrar_recepcion y
// documento, documento_linea y movimiento_kardex estan cerradas a escritura directa (CLAUDE.md,
// numeral critico 4). El estado del acta y su tipo de no conformidad no se leen de una columna que
// alguien escriba: los deriva la vista vw_recepcion de las marcas de verificacion de las lineas,
// por el mismo principio de la regla innegociable 7. El inventario no se valoriza: ningun
// indicador ni columna de esta pantalla transporta valor (regla innegociable 9).
//
// DOS DESVIACIONES DELIBERADAS RESPECTO DE LA MAQUETA, POR INSTRUCCION EXPRESA DEL PROPIETARIO
// (2026-11-02, Paso 10):
//   1. No existe la fila ni el conteo de "borrador". El borrador se descarto como estado de
//      documento: un documento que toma consecutivo y luego se descarta rompe la serie. El valor
//      'borrador' sigue en el enum de la base pero ninguna ruta lo produce, de modo que el pie del
//      indicador de actas del mes cuenta cerradas y anuladas, y nada mas.
//   2. El pie del indicador de cumplimiento del proveedor dice exactamente lo que mide: cantidad
//      recibida frente a cantidad solicitada. La maqueta decia "Cantidad y oportunidad", y medir
//      oportunidad exige comparar contra la fecha de entrega esperada de la orden, que es trabajo
//      del tablero del Paso 15. Anunciar aqui una medicion que no se hace seria mentirle al
//      operario sobre el significado de la cifra.
//
// NOTA DE IMPLEMENTACION (2026-11-02). Dos decisiones propias de Claude, sujetas a revision:
//   a. Los indicadores de tiempo y de cumplimiento NO llevan color. Colorearlos obligaria a fijar
//      un umbral ("bueno por encima de tanto por ciento") y el numeral 8 prohibe cablear umbrales
//      en el codigo: deben venir de la tabla parametro, que hoy no define ninguno para esto. El
//      indicador de no conformidad tecnica si lleva color, porque su umbral no es arbitrario: o hay
//      mercancia en cuarentena o no la hay.
//   b. La ventana de noventa dias de los dos indicadores de desempeno viene del pie de la maqueta
//      aprobada. Cuando llegue el tablero del Paso 15 conviene que ese plazo pase a parametro.
//
// NOTA DE IMPLEMENTACION (2026-11-02). La aritmetica de los cuatro indicadores, con sus rotulos y
// sus pies, vive en ./indicadores.ts y esta cubierta por indicadores.test.ts. Se saco de aqui para
// poderla probar: este archivo arrastra el cliente de la base y media docena de componentes, y una
// prueba de aritmetica no deberia necesitar ninguno de los dos. Alli quedan anotadas, con su
// justificacion, las dos correcciones del 2026-11-02: el periodo que cuentan los dos primeros
// indicadores y el trato que recibe un acta recibida antes de la fecha de su orden.

// ===================================================================================
// Chips de estado y de no conformidad
// ===================================================================================
// El color nunca codifica solo: siempre va acompanado de la palabra (docs/06).
function ChipEstadoRecepcion({ estado }: { estado: EstadoRecepcion }) {
  switch (estado) {
    case 'anulada':
      return <Chip color="negro">Anulada</Chip>;
    case 'borrador':
      // Ninguna ruta produce este estado. Si una fila lo trajera, se muestra tal cual en lugar de
      // esconderla: un dato que el sistema no sabe explicar se ve, no se oculta.
      return <Chip color="gris">Borrador</Chip>;
    case 'cerrada':
    default:
      return <Chip color="verde">Cerrada</Chip>;
  }
}

function ChipNoConformidad({ tipo }: { tipo: NoConformidad }) {
  switch (tipo) {
    case 'tecnica':
      return (
        <Chip color="rojo" icono={<IconoCuarentena />}>
          Técnica
        </Chip>
      );
    case 'administrativa':
      return <Chip color="amarillo">Administrativa</Chip>;
    case 'sin_diligenciar':
      return <Chip color="gris">Sin diligenciar</Chip>;
    case 'ninguna':
    default:
      return <Chip color="gris">Ninguna</Chip>;
  }
}

// ===================================================================================
// Los cuatro indicadores del listado
// ===================================================================================
// Este componente solo pinta: las cifras, los rotulos y los pies los produce ./indicadores.ts.
function IndicadoresRecepcion({
  actas,
  diaDeHoy,
}: {
  actas: RecepcionListado[];
  diaDeHoy: DiaIso | null;
}) {
  const cifras = useMemo(
    () => calcularIndicadoresRecepcion(actas, diaDeHoy),
    [actas, diaDeHoy],
  );

  return (
    <div
      className="grid"
      style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 16 }}
    >
      {/* El rotulo nombra el mes que esta contando y el pie advierte que la tabla no esta limitada
          a ese mes: asi un cero en los primeros dias de noviembre queda explicado al lado de un
          acta de octubre que sigue visible en el listado. */}
      <IndicadorClave
        rotulo={rotuloActasDelMes(cifras.nombreMes)}
        valor={cifras.actasDelMes}
        pie={pieActasDelMes(
          cifras.cerradasDelMes,
          cifras.anuladasDelMes,
          cifras.actasFueraDelMes,
        )}
        icono={<IconoDocumento />}
      />
      <IndicadorClave
        rotulo="No conformidad técnica"
        valor={cifras.lineasEnCuarentena}
        pie={pieNoConformidadTecnica(cifras.nombreMes)}
        estado={cifras.lineasEnCuarentena > 0 ? 'critico' : 'ok'}
        icono={<IconoCuarentena />}
      />
      <IndicadorClave
        rotulo="Tiempo pedido a recepción"
        valor={
          cifras.promedioDias == null ? '—' : `${conUnDecimal(cifras.promedioDias)} d`
        }
        pie={pieTiempoPedidoARecepcion(
          cifras.promedioDias,
          cifras.actasMedibles,
          cifras.anterioresALaOrden,
        )}
        icono={<IconoReloj />}
      />
      <IndicadorClave
        rotulo="Cumplimiento del proveedor"
        valor={
          cifras.cumplimiento == null ? '—' : `${conUnDecimal(cifras.cumplimiento)} %`
        }
        pie={pieCumplimientoProveedor(cifras.cumplimiento)}
        icono={<IconoSi />}
      />
    </div>
  );
}

// ===================================================================================
// Ficha de un acta
// ===================================================================================
// Muestra el acta tal como quedo grabada, incluido el almacen de destino de cada linea, que lo
// decidio la funcion de la base y no la pantalla: cuando la verificacion tecnica falla, la linea
// va a cuarentena con su motivo escrito (codigo MDR11).
function FichaRecepcion({
  consecutivo,
  alImprimir,
  alCerrar,
}: {
  consecutivo: string;
  alImprimir: (consecutivo: string) => void;
  alCerrar: () => void;
}) {
  const detalle = useQuery({
    queryKey: ['recepcion', consecutivo],
    queryFn: () => obtenerRecepcion(consecutivo),
  });
  const d = detalle.data;

  const columnas: ColumnaTabla<LineaRecepcionDetalle>[] = [
    {
      clave: 'numero_linea',
      encabezado: '#',
      centrar: true,
      celda: (l) => <span className="t-sec">{l.numero_linea}</span>,
    },
    {
      clave: 'producto',
      encabezado: 'Producto',
      celda: (l) => (
        <>
          <div className="t-strong">{l.descripcion}</div>
          <div className="t-mono t-sec">{l.producto_codigo}</div>
        </>
      ),
    },
    {
      clave: 'categoria',
      encabezado: 'Categoría',
      celda: (l) => ETIQUETA_CATEGORIA[l.categoria],
    },
    {
      clave: 'lote',
      encabezado: 'Lote',
      celda: (l) => <span className="t-mono">{l.lote ?? '—'}</span>,
    },
    {
      clave: 'vence',
      encabezado: 'Vence',
      celda: (l) =>
        l.fecha_vencimiento ? (
          formatearFecha(l.fecha_vencimiento)
        ) : (
          <span className="t-sec">Sin vencimiento</span>
        ),
    },
    {
      clave: 'registro',
      encabezado: 'Registro sanitario',
      celda: (l) =>
        l.registro_sanitario_numero ? (
          <>
            <div className="t-mono">{l.registro_sanitario_numero}</div>
            {l.registro_sanitario_estado === 'vigente' ? (
              <div className="t-sec">
                Vigente hasta {formatearFecha(l.registro_sanitario_vence)}
              </div>
            ) : (
              <Chip color="amarillo">No vigente al recibir</Chip>
            )}
          </>
        ) : (
          <span className="t-sec">No aplica</span>
        ),
    },
    {
      clave: 'cantidad_solicitada',
      encabezado: 'Sol.',
      centrar: true,
      celda: (l) => (l.cantidad_solicitada == null ? '—' : l.cantidad_solicitada),
    },
    {
      clave: 'cantidad_recibida',
      encabezado: 'Rec.',
      centrar: true,
      celda: (l) => <span className="t-strong">{l.cantidad_recibida}</span>,
    },
    {
      clave: 'cumple_administrativa',
      encabezado: 'Adm.',
      centrar: true,
      celda: (l) => <ChipCumple valor={l.cumple_administrativa} />,
    },
    {
      clave: 'cumple_tecnica',
      encabezado: 'Téc.',
      centrar: true,
      celda: (l) => <ChipCumple valor={l.cumple_tecnica} />,
    },
    {
      clave: 'almacen_destino',
      encabezado: 'Almacén destino',
      celda: (l) => (
        <>
          <div>{l.almacen_destino_nombre ?? l.almacen_destino ?? '—'}</div>
          {l.observaciones ? <div className="t-sec">{l.observaciones}</div> : null}
        </>
      ),
    },
  ];

  return (
    <Modal
      abierto
      alCambiar={(a) => {
        if (!a) alCerrar();
      }}
      titulo="Acta de recepción"
      icono={<IconoRecepcion />}
      descripcion={consecutivo}
      pie={
        <>
          <Boton variante="secundaria" onClick={alCerrar}>
            Cerrar
          </Boton>
          {/* El acta se firma de puno y letra sobre el impreso: imprimir no es un extra, es el
              paso que cierra el tramite (CLAUDE.md numeral 7). Un acta anulada tambien se puede
              reimprimir, porque el archivo documental debe conservar la constancia. */}
          <Boton
            variante="principal"
            icono={<IconoActa />}
            onClick={() => alImprimir(consecutivo)}
          >
            Imprimir acta
          </Boton>
        </>
      }
    >
      {detalle.status === 'pending' && (
        <div className="placeholder">Cargando el acta…</div>
      )}
      {detalle.status === 'error' && (
        <Aviso nivel="error">{(detalle.error as Error).message}</Aviso>
      )}
      {detalle.status === 'success' && !d && (
        <Aviso nivel="advertencia" titulo="Acta no disponible">
          El acta no existe o su perfil no tiene permitido consultarla. La restricción la
          impone la base de datos, no esta pantalla.
        </Aviso>
      )}
      {detalle.status === 'success' && d && (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 1fr)',
              gap: 12,
              marginBottom: 16,
            }}
          >
            <div>
              <div className="hint">Fecha del documento</div>
              <div className="t-strong">{formatearFecha(d.fecha_documento)}</div>
            </div>
            <div>
              <div className="hint">Fecha de registro</div>
              <div className="t-strong">{formatearFechaHora(d.fecha_registro)}</div>
            </div>
            <div>
              <div className="hint">Estado</div>
              <ChipEstadoRecepcion estado={d.estado} />
            </div>
            <div>
              <div className="hint">Factura</div>
              <div className="t-strong t-mono">{d.numero_factura ?? '—'}</div>
            </div>
            <div>
              <div className="hint">Remisión</div>
              <div className="t-strong t-mono">{d.numero_remision ?? '—'}</div>
              {d.fecha_remision ? (
                <div className="t-sec">{formatearFecha(d.fecha_remision)}</div>
              ) : null}
            </div>
            <div>
              <div className="hint">Orden de pedido</div>
              <div className="t-strong t-mono">
                {d.orden_pedido_ref ?? <span className="t-sec">Sin orden enlazada</span>}
              </div>
            </div>
            <div>
              <div className="hint">Proveedor</div>
              <div className="t-strong">
                {d.proveedor ? d.proveedor.razon_social : '—'}
              </div>
              {d.proveedor ? (
                <div className="t-sec">
                  {d.proveedor.tipo_identificacion} {d.proveedor.numero_identificacion}
                  {d.proveedor.digito_verificacion
                    ? `-${d.proveedor.digito_verificacion}`
                    : ''}
                </div>
              ) : null}
            </div>
            <div>
              <div className="hint">Recibido / solicitado</div>
              <div className="t-strong">
                {d.total_recibido} / {d.total_solicitado}
              </div>
            </div>
            <div>
              <div className="hint">Registró</div>
              <div className="t-strong">{d.responsable_nombre ?? '—'}</div>
              {d.responsable_cargo ? (
                <div className="t-sec">{d.responsable_cargo}</div>
              ) : null}
            </div>
          </div>

          {d.no_conformidad === 'tecnica' && (
            <div style={{ marginBottom: 16 }}>
              <Aviso nivel="error" titulo="No conformidad técnica">
                Al menos una línea no superó la verificación técnica y su mercancía quedó
                en cuarentena, con el motivo escrito en las observaciones de la línea. No
                se puede dispensar ni distribuir hasta que se resuelva.
              </Aviso>
            </div>
          )}
          {d.no_conformidad === 'administrativa' && (
            <div style={{ marginBottom: 16 }}>
              <Aviso nivel="advertencia" titulo="No conformidad administrativa">
                Al menos una línea presentó una diferencia documental frente a la factura
                o la remisión. La mercancía ingresó al almacén de destino; la diferencia
                queda como constancia en el acta.
              </Aviso>
            </div>
          )}

          <Tabla
            columnas={columnas}
            filas={d.lineas}
            claveFila={(l) => String(l.numero_linea)}
            vacio="El acta no tiene líneas."
          />
        </>
      )}
    </Modal>
  );
}

// Marca de verificacion de una linea. El nulo no se pinta como "no cumple": significa que la
// verificacion no se diligencio, y confundir las dos cosas falsearia el acta.
function ChipCumple({ valor }: { valor: boolean | null }) {
  if (valor == null) {
    return <Chip color="gris">Sin dato</Chip>;
  }
  return valor ? <Chip color="verde">Sí</Chip> : <Chip color="rojo">No</Chip>;
}

// ===================================================================================
// Listado de actas
// ===================================================================================
export default function Recepcion() {
  const puedeCrear = usePermiso('recepcion', 'crear');
  const [verConsecutivo, setVerConsecutivo] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);
  // Consecutivo cuya acta se esta imprimiendo. Mientras no sea nulo, el disparador esta montado;
  // el se encarga de volverlo a nulo cuando el dialogo del navegador se cierra.
  const [imprimirConsecutivo, setImprimirConsecutivo] = useState<string | null>(null);

  const actas = useQuery({ queryKey: ['recepciones'], queryFn: listarRecepciones });
  // Misma clave que usa el reloj de la barra superior: la hora se pide una sola vez.
  const diaHoy = useHoyInstitucional();

  const columnas: ColumnaTabla<RecepcionListado>[] = [
    {
      clave: 'consecutivo',
      encabezado: 'Acta',
      celda: (r) => <span className="t-mono t-strong">{r.consecutivo}</span>,
    },
    {
      clave: 'fecha_documento',
      encabezado: 'Fecha',
      celda: (r) => formatearFecha(r.fecha_documento),
    },
    {
      clave: 'proveedor',
      encabezado: 'Proveedor',
      celda: (r) => r.proveedor_razon_social ?? <span className="t-sec">—</span>,
    },
    {
      clave: 'numero_factura',
      encabezado: 'Factura',
      celda: (r) => <span className="t-mono">{r.numero_factura ?? '—'}</span>,
    },
    {
      clave: 'numero_lineas',
      encabezado: 'Líneas',
      centrar: true,
      celda: (r) => r.numero_lineas,
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (r) => <ChipEstadoRecepcion estado={r.estado} />,
    },
    {
      clave: 'no_conformidad',
      encabezado: 'No conformidad',
      celda: (r) => <ChipNoConformidad tipo={r.no_conformidad} />,
    },
    {
      clave: 'acciones',
      encabezado: '',
      centrar: true,
      celda: (r) => (
        <div style={{ display: 'flex', gap: 6, justifyContent: 'center' }}>
          <Boton
            variante="secundaria"
            tamano="pequeno"
            icono={<IconoOjo />}
            onClick={() => setVerConsecutivo(r.consecutivo)}
          >
            Abrir
          </Boton>
          <Boton
            variante="secundaria"
            tamano="pequeno"
            icono={<IconoActa />}
            onClick={() => setImprimirConsecutivo(r.consecutivo)}
          >
            Imprimir
          </Boton>
          {/* La anulacion solo se dibuja para quien tiene documentos/anular y solo sobre un acta
              CERRADA: el propio componente lo decide y no devuelve nada en los demas casos
              (decision D12). La barrera es anular_documento, que rechaza con MDPER a quien no puede
              y con MDR16 cuando la anulacion no procede. */}
          <AccionAnular
            consecutivo={r.consecutivo}
            tipoLegible="el acta de recepción"
            estado={r.estado}
            invalidar={[['recepciones'], ['kardex'], ['cuarentena'], ['lotes-almacen']]}
          />
        </div>
      ),
    },
  ];

  return (
    <Pagina
      titulo="Recepción"
      descripcion="Cada acta deja constancia de lo que entró, de quién lo entregó y de la verificación administrativa y técnica de cada lote. Al grabar, el inventario queda afectado de inmediato. El inventario no se valoriza: el acta no transporta ningún dato de valor."
      acciones={
        puedeCrear ? (
          <Boton
            variante="principal"
            icono={<IconoMas />}
            onClick={() => setCreando((v) => !v)}
          >
            {creando ? 'Ocultar formulario' : 'Registrar recepción'}
          </Boton>
        ) : undefined
      }
    >
      {/* La captura se despliega sobre el listado, no en otra ruta: el operario conserva a la
          vista las actas ya registradas mientras diligencia la nueva. Al grabar, el formulario
          se cierra y se abre la ficha del acta recien creada, de modo que el consecutivo que
          la base acaba de asignar quede visible sin que nadie tenga que buscarlo. */}
      {creando && (
        <div style={{ marginBottom: 18 }}>
          <NuevaRecepcion
            alCancelar={() => setCreando(false)}
            alGrabado={(consecutivo) => {
              setCreando(false);
              setVerConsecutivo(consecutivo);
            }}
          />
        </div>
      )}

      {!puedeCrear && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="informacion" titulo="Consulta sin registro">
            Su perfil permite consultar las actas pero no registrar recepciones. El
            registro lo reservan las políticas de la base a quien tiene el permiso de
            creación de recepciones.
          </Aviso>
        </div>
      )}

      {actas.status === 'success' && (
        <IndicadoresRecepcion actas={actas.data} diaDeHoy={diaHoy.hoy} />
      )}

      <Tarjeta
        titulo="Actas de recepción"
        subtitulo="Ordenadas del consecutivo más reciente al más antiguo"
        ajustada
      >
        {actas.status === 'pending' && (
          <div className="placeholder">Cargando las actas de recepción…</div>
        )}
        {actas.status === 'error' && (
          <Aviso nivel="error" titulo="No fue posible cargar las actas">
            La consulta a la base no respondió. Verifique su conexión y vuelva a intentar;
            si el problema persiste, avise al administrador del sistema.
          </Aviso>
        )}
        {actas.status === 'success' && (
          <Tabla
            columnas={columnas}
            filas={actas.data}
            claveFila={(r) => r.consecutivo}
            vacio="Aún no hay actas de recepción registradas."
            fijarEncabezado
          />
        )}
      </Tarjeta>

      {verConsecutivo && (
        <FichaRecepcion
          consecutivo={verConsecutivo}
          alImprimir={(c) => setImprimirConsecutivo(c)}
          alCerrar={() => setVerConsecutivo(null)}
        />
      )}

      {imprimirConsecutivo && (
        <DisparadorImpresionActa
          consecutivo={imprimirConsecutivo}
          alTerminar={() => setImprimirConsecutivo(null)}
        />
      )}
    </Pagina>
  );
}
