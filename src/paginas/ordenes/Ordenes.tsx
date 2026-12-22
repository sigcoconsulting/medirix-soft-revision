import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarOrdenes,
  obtenerOrden,
  crearOrden,
  cerrarOrden,
  type OrdenListado,
  type LineaOrdenDetalle,
  type EstadoOrden,
} from '../../api/ordenes';
import type { ColumnaTabla } from '../../componentes/datos/Tabla';
import { listarProductos, type ProductoListado } from '../../api/maestros';
import { listarProveedoresSeleccionables } from '../../api/maestros';
import { obtenerConfiguracion, obtenerContenidoLogotipo } from '../../api/configuracion';
import { useSesion, usePermiso } from '../../contexto/SesionContexto';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import { formatearFecha } from '../../dominio/fechas';
import { ETIQUETA_CATEGORIA } from '../../componentes/IconosCategoria';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla from '../../componentes/datos/Tabla';
import Modal from '../../componentes/comunicacion/Modal';
import Campo from '../../componentes/formulario/Campo';
import CampoFecha from '../../componentes/formulario/CampoFecha';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import CampoTextoLargo from '../../componentes/formulario/CampoTextoLargo';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import {
  IconoMas,
  IconoOjo,
  IconoActa,
  IconoExportar,
  IconoDocumento,
  IconoCandado,
} from '../../componentes/Iconos';
import OrdenPedidoImpresa from '../../documentos/OrdenPedidoImpresa';
import { esperarFuentesDelDocumento } from '../../documentos/esperarFuentes';
import {
  activarModoImpresion,
  desactivarModoImpresion,
} from '../../documentos/modoImpresion';

// Pantalla del modulo de ordenes de pedido (Paso 9, M04). Reune la lista de ordenes, el formulario
// de una orden nueva, la ficha de detalle y el cierre manual de una orden con saldo pendiente, mas
// el disparo del documento impreso. Toda la seguridad vive en la base: la orden no se escribe por
// tabla directa -documento y documento_linea estan cerradas a escritura- sino invocando
// crear_orden_pedido y cerrar_orden_pedido, que validan sesion, permiso (ordenes/crear), obtienen
// el consecutivo transaccional y graban en una sola transaccion (CLAUDE.md, numeral critico 4). El
// estado operativo (abierta, parcial, cerrada) no se lee de una columna: lo deriva la vista
// vw_orden_pedido comparando lo solicitado contra lo recibido (regla innegociable 7). El inventario
// no se valoriza: ningun control de esta pantalla ni del documento impreso transporta valor (regla
// innegociable 9). El permiso ordenes/crear habilita los controles de escritura; quien solo tiene
// ordenes/consultar ve la lista y las fichas pero no crea ni cierra. Esa distincion es comodidad de
// interfaz; la barrera real son las politicas y las funciones de la base.
//
// NOTA DE IMPLEMENTACION (2026-10-28, Paso 9 / M04). Dos decisiones propuestas por Claude, sujetas
// a revision del propietario:
//   1. La maqueta ofrece un boton "Guardar borrador". No se implementa persistencia de borradores:
//      el consecutivo se obtiene al grabar y no debe quemarse un numero por un borrador que luego se
//      descarte (regla de numeracion transaccional, numeral critico 4). El borrador vive solo en el
//      formulario en memoria hasta que el operario graba. Si el propietario lo pide, se puede guardar
//      en el navegador (local) sin tocar la numeracion.
//   2. "Cargar productos bajo stock minimo" trae los productos activos cuya existencia es menor que
//      su stock minimo, pero NO sugiere una cantidad a pedir: deja el campo vacio para que el
//      operario decida. No se inventa una formula de reposicion que la documentacion no define.
//
// NOTA DE IMPLEMENTACION (2026-11-02, Paso 10 / M05). Unico cambio del Paso 10 sobre esta pantalla:
// se expone el campo OPCIONAL "fecha de entrega esperada" (columna de la migracion 0026). No se
// reorganizo nada mas de M04, ni su documento impreso ni sus pruebas. El campo responde a una
// decision expresa del propietario: el compromiso de entrega no se guarda como plazo pactado en el
// maestro de proveedores -el numeral 11 de docs/02 excluye de forma deliberada los acuerdos
// comerciales de ese maestro- sino como un dato propio de la orden que escribe quien la emite. Se
// captura desde ya, y no en el Paso 15, porque un indicador historico no se construye hacia atras.

// ===================================================================================
// Chip de estado derivado
// ===================================================================================
// Traduce el estado que deriva la vista a un chip con color y palabra. El color nunca codifica solo:
// siempre va acompanado de texto (docs/06). La orden de apertura de inventario y otros casos se
// cubren con los cuatro estados que hoy entrega la vista.
function ChipEstadoOrden({ estado }: { estado: EstadoOrden }) {
  switch (estado) {
    case 'cerrada':
      return <Chip color="verde">Cerrada</Chip>;
    case 'parcial':
      return <Chip color="amarillo">Parcial</Chip>;
    case 'anulada':
      return <Chip color="negro">Anulada</Chip>;
    case 'abierta':
    default:
      return <Chip color="info">Abierta</Chip>;
  }
}

// ===================================================================================
// Disparador del documento impreso
// ===================================================================================
// Carga la orden, la configuracion institucional y el logotipo, monta el documento por fuera del
// armazon de la aplicacion (portal al body) y lanza la impresion una sola vez. El documento se
// reconstruye a partir de los datos cada vez: no se almacena (docs/07). Mientras los datos cargan no
// imprime, para que el papel nunca salga a medias.
//
// Se exporta -ademas de usarse aqui- para que la prueba de interfaz pueda montarlo en StrictMode
// con los datos ya en memoria y comprobar que produce el documento y abre la impresion. Es el unico
// camino de impresion de la pantalla: tanto el boton Imprimir de la fila como el del detalle montan
// este mismo componente, de modo que probarlo cubre ambos.
export function DisparadorImpresionOrden({
  consecutivo,
  alTerminar,
}: {
  consecutivo: string;
  alTerminar: () => void;
}) {
  const detalle = useQuery({
    queryKey: ['orden', consecutivo],
    queryFn: () => obtenerOrden(consecutivo),
  });
  const config = useQuery({
    queryKey: ['configuracion'],
    queryFn: obtenerConfiguracion,
  });
  const logoId = config.data?.logotipo_version_id ?? null;
  const logo = useQuery({
    queryKey: ['logotipo', logoId],
    queryFn: () => obtenerContenidoLogotipo(logoId as number),
    enabled: logoId != null,
  });

  const logoPendiente = logoId != null && !logo.isSuccess && !logo.isError;
  const listo = detalle.isSuccess && config.isSuccess && !logoPendiente;
  const yaImprimio = useRef(false);

  useEffect(() => {
    if (!listo || yaImprimio.current) {
      return;
    }
    // Una orden que no se puede leer (RLS o inexistente) no imprime nada: se cancela el flujo.
    if (!detalle.data) {
      alTerminar();
      return;
    }
    // Dos marcas y no una: la clase del cuerpo oculta el armazon, y el atributo del elemento
    // raiz nombra la pagina con nombre de este documento para que html, body y el contenedor
    // del portal queden en el MISMO contexto de pagina. El porque esta en
    // src/documentos/modoImpresion.ts y junto a las reglas de src/estilos/impresion.css.
    activarModoImpresion('orden');
    const limpiar = () => {
      desactivarModoImpresion();
      window.removeEventListener('afterprint', limpiar);
      alTerminar();
    };
    window.addEventListener('afterprint', limpiar);
    // Un respiro para que el portal pinte antes de abrir el dialogo de impresion del navegador. La
    // marca "ya imprimio" se enciende DENTRO del temporizador, justo antes de imprimir, no al entrar
    // al efecto. En desarrollo React ejecuta el efecto en StrictMode dos veces (montar, limpiar,
    // montar) y la limpieza cancela el temporizador con clearTimeout. Si la marca se encendiera
    // arriba, la segunda corrida la veria encendida, saldria sin reprogramar la impresion y el
    // dialogo nunca se abriria (ese era el defecto: el boton Imprimir no hacia nada cuando los datos
    // ya estaban en memoria). Encendiendola solo cuando la impresion ocurre de verdad, una corrida
    // cancelada no bloquea la siguiente; y una reejecucion posterior a haber impreso si queda
    // bloqueada, de modo que el documento no se imprime dos veces.
    //
    // ANTES DE IMPRIMIR SE ESPERAN LAS CARAS TIPOGRAFICAS. La orden se compone oculta y el navegador
    // no pide sus fuentes hasta el instante de imprimir, cuando ya no hay tiempo de descargarlas.
    // El defecto se detecto en el acta de recepcion del M05 -salio sin una sola palabra en negrita-
    // y esta pieza lo comparte entera, porque el patron de impresion es el mismo. El porque completo
    // esta en src/documentos/esperarFuentes.ts. La espera tiene tope: si se agota se imprime igual.
    //
    // La bandera "cancelado" hace falta porque la espera es asincrona: una vez disparado el
    // temporizador, clearTimeout ya no alcanza para detener la impresion, y sin ella la corrida que
    // StrictMode cancela podria imprimir despues de haberse limpiado.
    let cancelado = false;
    const temporizador = window.setTimeout(() => {
      void esperarFuentesDelDocumento().then(() => {
        if (cancelado) {
          return;
        }
        yaImprimio.current = true;
        window.print();
      });
    }, 60);
    return () => {
      cancelado = true;
      window.clearTimeout(temporizador);
      window.removeEventListener('afterprint', limpiar);
      desactivarModoImpresion();
    };
  }, [listo, detalle.data, alTerminar]);

  if (!listo || !detalle.data) {
    return null;
  }
  const logoDataUrl = logo.data
    ? `data:${logo.data.tipo_mime};base64,${logo.data.contenido}`
    : null;
  return createPortal(
    <div className="documento-impresion">
      <OrdenPedidoImpresa
        orden={detalle.data}
        configuracion={config.data ?? null}
        logoDataUrl={logoDataUrl}
      />
    </div>,
    document.body,
  );
}

// ===================================================================================
// Ficha de detalle de una orden
// ===================================================================================
function FichaOrden({
  consecutivo,
  puedeCrear,
  alImprimir,
  alCerrarOrden,
  alCerrar,
}: {
  consecutivo: string;
  puedeCrear: boolean;
  alImprimir: (consecutivo: string) => void;
  alCerrarOrden: (consecutivo: string) => void;
  alCerrar: () => void;
}) {
  const detalle = useQuery({
    queryKey: ['orden', consecutivo],
    queryFn: () => obtenerOrden(consecutivo),
  });

  const columnas: ColumnaTabla<LineaOrdenDetalle>[] = [
    {
      clave: 'numero_linea',
      encabezado: '#',
      centrar: true,
      celda: (l) => <span className="t-sec">{l.numero_linea}</span>,
    },
    {
      clave: 'producto_codigo',
      encabezado: 'Código',
      celda: (l) => <span className="t-mono">{l.producto_codigo}</span>,
    },
    {
      clave: 'descripcion',
      encabezado: 'Descripción',
      celda: (l) => <span className="t-strong">{l.descripcion}</span>,
    },
    {
      clave: 'categoria',
      encabezado: 'Categoría',
      celda: (l) => ETIQUETA_CATEGORIA[l.categoria],
    },
    {
      clave: 'presentacion',
      encabezado: 'Presentación',
      celda: (l) =>
        l.presentacion ? (
          <span className="t-sec">{l.presentacion}</span>
        ) : (
          <span className="t-sec">N/A</span>
        ),
    },
    {
      clave: 'cantidad_solicitada',
      encabezado: 'Cantidad solicitada',
      centrar: true,
      celda: (l) => l.cantidad_solicitada,
    },
  ];

  const d = detalle.data;
  const puedeCerrar =
    puedeCrear &&
    d != null &&
    (d.estado_derivado === 'abierta' || d.estado_derivado === 'parcial');

  return (
    <Modal
      abierto
      alCambiar={(a) => {
        if (!a) alCerrar();
      }}
      titulo="Orden de pedido"
      icono={<IconoDocumento />}
      descripcion={consecutivo}
      pie={
        <>
          <Boton variante="secundaria" onClick={alCerrar}>
            Cerrar
          </Boton>
          <Boton
            variante="secundaria"
            icono={<IconoActa />}
            onClick={() => alImprimir(consecutivo)}
          >
            Imprimir
          </Boton>
          {puedeCerrar && (
            <Boton
              variante="oscura"
              icono={<IconoCandado />}
              onClick={() => alCerrarOrden(consecutivo)}
            >
              Cerrar orden
            </Boton>
          )}
        </>
      }
    >
      {detalle.status === 'pending' && (
        <div className="placeholder">Cargando la orden…</div>
      )}
      {detalle.status === 'error' && (
        <Aviso nivel="error">{(detalle.error as Error).message}</Aviso>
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
              <div className="hint">Fecha</div>
              <div className="t-strong">{formatearFecha(d.fecha_documento)}</div>
            </div>
            <div>
              <div className="hint">Entrega esperada</div>
              <div className="t-strong">
                {d.fecha_entrega_esperada ? (
                  formatearFecha(d.fecha_entrega_esperada)
                ) : (
                  <span className="t-sec">Sin fecha comprometida</span>
                )}
              </div>
            </div>
            <div>
              <div className="hint">Estado</div>
              <ChipEstadoOrden estado={d.estado_derivado} />
            </div>
            <div>
              <div className="hint">Responsable</div>
              <div className="t-strong">{d.responsable_nombre ?? '—'}</div>
            </div>
            <div>
              <div className="hint">Proveedor</div>
              <div className="t-strong">
                {d.proveedor ? d.proveedor.razon_social : '—'}
              </div>
            </div>
            <div>
              <div className="hint">Identificación</div>
              <div className="t-sec">
                {d.proveedor
                  ? `${d.proveedor.tipo_identificacion} ${d.proveedor.numero_identificacion}`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="hint">Pendiente / solicitado</div>
              <div className="t-strong">
                {d.total_pendiente} / {d.total_solicitado}
              </div>
            </div>
          </div>

          {d.cierre_manual && (
            <div style={{ marginBottom: 16 }}>
              <Aviso nivel="advertencia" titulo="Cierre manual con saldo pendiente">
                {d.justificacion_cierre ?? 'Sin justificación registrada.'}
              </Aviso>
            </div>
          )}

          <Tabla
            columnas={columnas}
            filas={d.lineas}
            claveFila={(l) => String(l.numero_linea)}
            vacio="La orden no tiene líneas."
          />
        </>
      )}
    </Modal>
  );
}

// ===================================================================================
// Cierre manual de una orden
// ===================================================================================
// Exige justificacion escrita. El umbral real de longitud es parametrico y lo impone la base
// (codigo MDR13); aqui solo se pide que no este vacia, como comodidad. Una orden ya cerrada no se
// reabre: la funcion lo rechaza.
function ModalCierre({
  consecutivo,
  alCerrar,
}: {
  consecutivo: string;
  alCerrar: (exito: boolean) => void;
}) {
  const [justificacion, setJustificacion] = useState('');
  const clienteConsultas = useQueryClient();

  const cerrar = useMutation({
    mutationFn: () => cerrarOrden(consecutivo, justificacion.trim()),
    onSuccess: () => {
      void clienteConsultas.invalidateQueries({ queryKey: ['ordenes'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['orden', consecutivo] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
      alCerrar(true);
    },
  });

  return (
    <Modal
      abierto
      alCambiar={(a) => {
        if (!a) alCerrar(false);
      }}
      titulo="Cerrar orden con saldo pendiente"
      icono={<IconoCandado />}
      descripcion={consecutivo}
      pie={
        <>
          <Boton variante="secundaria" onClick={() => alCerrar(false)}>
            Cancelar
          </Boton>
          <Boton
            variante="oscura"
            disabled={justificacion.trim() === '' || cerrar.isPending}
            onClick={() => cerrar.mutate()}
          >
            Cerrar orden
          </Boton>
        </>
      }
    >
      <p style={{ marginTop: 0, marginBottom: 14 }} className="t-sec">
        Esta orden tiene saldo pendiente de recibir. Al cerrarla manualmente deja de
        esperar más recepciones. La acción no se puede deshacer: una orden cerrada no se
        reabre.
      </p>
      <CampoTextoLargo
        id="cierre_justificacion"
        etiqueta="Justificación del cierre"
        obligatorio
        rows={4}
        maximo={500}
        ayuda="Explique por qué se cierra sin recibir todo. La base exige una justificación suficientemente explícita."
        value={justificacion}
        onChange={(e) => setJustificacion(e.target.value)}
      />
      {cerrar.isError && (
        <div style={{ marginTop: 14 }}>
          <Aviso nivel="error">{(cerrar.error as Error).message}</Aviso>
        </div>
      )}
    </Modal>
  );
}

// ===================================================================================
// Formulario de una orden nueva
// ===================================================================================
interface LineaForm {
  id: number;
  producto_codigo: string;
  cantidad_solicitada: string;
}

let contadorLinea = 0;
function nuevaLinea(producto_codigo = '', cantidad_solicitada = ''): LineaForm {
  contadorLinea += 1;
  return { id: contadorLinea, producto_codigo, cantidad_solicitada };
}

function NuevaOrden({
  alGrabado,
  alCerrar,
  cargarBajoMinimoAlAbrir,
}: {
  alGrabado: (consecutivo: string) => void;
  alCerrar: () => void;
  // LLEGA DESDE LA ALERTA DE STOCK MINIMO DEL TABLERO (decision T4 del Paso 17A). El tablero
  // propone «Generar pedido» y el enlace trae `?cargar=stock_minimo`: abrir el formulario vacio
  // obligaria al operario a volver a averiguar cuales eran los productos bajo minimo, que es
  // justo el trabajo que la alerta ya hizo. Un enlace que no lleva a donde dice es peor que no
  // ofrecerlo.
  cargarBajoMinimoAlAbrir?: boolean;
}) {
  const sesion = useSesion();
  const clienteConsultas = useQueryClient();
  // Dia de hoy EN LA INSTITUCION, con el que se precarga la fecha del documento. Antes se derivaba
  // del reloj del equipo (asunto P42).
  const diaHoy = useHoyInstitucional();

  const proveedores = useQuery({
    queryKey: ['proveedores-seleccionables'],
    queryFn: listarProveedoresSeleccionables,
  });
  const productos = useQuery({
    queryKey: ['maestros-productos'],
    queryFn: listarProductos,
  });

  const [proveedorId, setProveedorId] = useState('');
  // La fecha es la del documento (dato de negocio, editable), no la marca de auditoria: esa la sella
  // el reloj del servidor al grabar (CLAUDE.md, numeral 4). Se precarga con hoy por comodidad.
  //
  // ANTES SE PRECARGABA CON EL RELOJ DEL EQUIPO, y era el tercer lugar del asunto P42. La funcion
  // `fechaHoy` derivaba la fecha ENTERAMENTE de `new Date()`, es decir del computador del operario,
  // que la regla innegociable 4 excluye de toda decision: un equipo con la fecha corrida habria
  // fechado la orden en otro dia sin que nada lo advirtiera. Ahora la precarga viene del dia
  // institucional, y mientras ese dia no se sepa el campo queda VACIO en lugar de traer una fecha
  // inventada; el operario siempre puede escribirla, porque la fecha del documento es editable.
  const [fecha, setFecha] = useState('');
  const yaPrecargada = useRef(false);
  useEffect(() => {
    if (!yaPrecargada.current && diaHoy.hoy) {
      yaPrecargada.current = true;
      setFecha(diaHoy.hoy);
    }
  }, [diaHoy.hoy]);
  // Fecha en que se espera recibir la orden (Paso 10, migracion 0026). OPCIONAL y sin valor
  // precargado: no toda orden se emite con fecha comprometida, y precargarla haria aparecer un
  // compromiso que nadie pacto. Es el dato con el que el tablero del Paso 15 medira la oportunidad
  // de entrega del proveedor; por eso se captura desde ya, porque un indicador historico no se
  // construye hacia atras. No se guarda ningun acuerdo comercial en el maestro de proveedores
  // (docs/02, numeral 11): el compromiso es de esta orden y lo escribe quien la emite.
  const [fechaEntrega, setFechaEntrega] = useState('');
  const [lineas, setLineas] = useState<LineaForm[]>([nuevaLinea()]);

  const porCodigo = useMemo(() => {
    const m = new Map<string, ProductoListado>();
    for (const p of productos.data ?? []) {
      m.set(p.codigo_interno, p);
    }
    return m;
  }, [productos.data]);

  // Productos que se pueden ofrecer en el selector de linea: solo los activos.
  const productosActivos = useMemo(
    () => (productos.data ?? []).filter((p) => p.estado === 'activo'),
    [productos.data],
  );

  const grabar = useMutation({
    mutationFn: () => {
      const lineasValidas = lineas
        .filter((l) => l.producto_codigo !== '' && Number(l.cantidad_solicitada) > 0)
        .map((l) => ({
          producto_codigo: l.producto_codigo,
          cantidad_solicitada: Number(l.cantidad_solicitada),
        }));
      return crearOrden(proveedorId, fecha || null, lineasValidas, fechaEntrega || null);
    },
    onSuccess: (consecutivo) => {
      void clienteConsultas.invalidateQueries({ queryKey: ['ordenes'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
      alGrabado(consecutivo);
    },
  });

  function cambiarLinea(id: number, cambios: Partial<LineaForm>) {
    setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, ...cambios } : l)));
  }
  function quitarLinea(id: number) {
    setLineas((ls) => ls.filter((l) => l.id !== id));
  }

  // Aviso cuando la pantalla impide repetir un producto ya presente en la orden.
  const [avisoLinea, setAvisoLinea] = useState<string | null>(null);

  // Elegir el producto de una linea. Impide que un producto que ya figura en OTRA linea se elija por
  // segunda vez: el selector ya deshabilita esos productos (ver opcionesProductoLinea), pero este
  // guardia cubre cualquier via y, sobre todo, explica por que se impide, en vez de dejar que el
  // operario escriba la orden entera y lo descubra solo al grabar. La barrera real contra el
  // duplicado vive en crear_orden_pedido (prueba M04-10); esto es comodidad en pantalla.
  function elegirProducto(id: number, codigo: string) {
    if (
      codigo !== '' &&
      lineas.some((l) => l.id !== id && l.producto_codigo === codigo)
    ) {
      setAvisoLinea(
        `El producto ${codigo} ya está en otra línea de la orden. Reúna la cantidad en una sola línea.`,
      );
      return;
    }
    setAvisoLinea(null);
    cambiarLinea(id, { producto_codigo: codigo });
  }

  // Opciones de producto para una linea: deshabilita los productos que ya figuran en OTRA linea, de
  // modo que no se puedan elegir dos veces. El motivo se muestra en el propio texto de la opcion.
  function opcionesProductoLinea(lineaActualId: number) {
    const usadosEnOtras = new Set(
      lineas
        .filter((l) => l.id !== lineaActualId && l.producto_codigo !== '')
        .map((l) => l.producto_codigo),
    );
    return opcionesProducto.map((o) => ({
      valor: o.valor,
      etiqueta: o.etiqueta,
      deshabilitado: usadosEnOtras.has(o.valor),
    }));
  }

  // Trae los productos activos cuya existencia esta por debajo de su stock minimo, sin repetir los
  // que ya estan en el formulario, y los agrega como lineas con la cantidad en blanco (ver nota de
  // implementacion al inicio del archivo). Si ninguno esta bajo minimo, avisa sin agregar nada.
  const [avisoBajoMinimo, setAvisoBajoMinimo] = useState<string | null>(null);
  function cargarBajoMinimo() {
    setAvisoBajoMinimo(null);
    const bajoMinimo = productosActivos.filter((p) => p.existencia < p.stock_minimo);
    if (bajoMinimo.length === 0) {
      setAvisoBajoMinimo('Ningún producto activo está por debajo de su stock mínimo.');
      return;
    }
    // El descarte de los productos que ya figuran en la orden se hace DENTRO del actualizador,
    // contra el estado mas reciente (ls), no contra una copia tomada por cierre que pudo quedar
    // desfasada tras agregar o quitar lineas. Asi un producto que ya esta en la orden no se vuelve a
    // agregar (defecto observado en M04: tras quitar y recargar, un producto aparecia dos veces).
    setLineas((ls) => {
      const presentes = new Set(ls.map((l) => l.producto_codigo).filter(Boolean));
      const faltantes = bajoMinimo.filter((p) => !presentes.has(p.codigo_interno));
      if (faltantes.length === 0) {
        return ls;
      }
      // Reemplaza una fila vacia inicial para no dejar una linea sin producto al principio.
      const base = ls.filter((l) => l.producto_codigo !== '');
      return [...base, ...faltantes.map((p) => nuevaLinea(p.codigo_interno, ''))];
    });
    // Aviso cuando todos los productos bajo minimo ya estaban en la orden y no quedo nada por
    // agregar. Es comodidad para el operario; la barrera contra el duplicado es el descarte de arriba.
    const presentesAhora = new Set(lineas.map((l) => l.producto_codigo).filter(Boolean));
    if (bajoMinimo.every((p) => presentesAhora.has(p.codigo_interno))) {
      setAvisoBajoMinimo(
        'Todos los productos bajo su stock mínimo ya están en la orden.',
      );
    }
  }

  // La carga se dispara UNA SOLA VEZ, cuando el maestro de productos ya esta en memoria: sin los
  // productos cargados no habria con que comparar la existencia contra el minimo y la carga no
  // agregaria ninguna linea. Despues el formulario es del operario, igual que el filtro que el
  // kardex aplica al llegar desde un enlace.
  const yaCargoBajoMinimo = useRef(false);
  useEffect(() => {
    if (
      cargarBajoMinimoAlAbrir &&
      !yaCargoBajoMinimo.current &&
      productos.status === 'success'
    ) {
      yaCargoBajoMinimo.current = true;
      cargarBajoMinimo();
    }
  }, [cargarBajoMinimoAlAbrir, productos.status]);

  // El proveedor interno (la propia IPS) se excluye del selector de ordenes: existe solo para la
  // carga del inventario inicial y no se le pide mercancia. Es comodidad; la barrera real esta en la
  // funcion crear_orden_pedido, que rechaza una orden dirigida a el aunque alguien la arme a mano.
  const opcionesProveedor = (proveedores.data ?? [])
    .filter((p) => !p.es_interno)
    .map((p) => ({
      valor: p.id,
      etiqueta: p.razon_social,
    }));
  // El selector puede quedar vacio legitimamente: la vista solo trae proveedores aprobados y
  // vigentes, y ademas se excluye al interno. Si no hay ninguno, la pantalla lo dice en vez de
  // mostrar un selector mudo que deja al operario sin saber que hacer.
  const sinProveedoresDisponibles =
    proveedores.isSuccess && opcionesProveedor.length === 0;
  const opcionesProducto = productosActivos.map((p) => ({
    valor: p.codigo_interno,
    etiqueta: `${p.codigo_interno} · ${p.descripcion}`,
  }));

  const lineasListas = lineas.filter(
    (l) => l.producto_codigo !== '' && Number(l.cantidad_solicitada) > 0,
  );
  const puedeGrabar = proveedorId !== '' && lineasListas.length > 0 && !grabar.isPending;

  // Cuando el boton de grabar esta inhabilitado, una linea explica que falta para habilitarlo, en
  // vez de dejar al operario adivinando. El orden sigue el de la pantalla: primero el proveedor,
  // luego al menos una linea con cantidad.
  let motivoGrabarDeshabilitado: string | null = null;
  if (grabar.isPending) {
    motivoGrabarDeshabilitado = 'Grabando la orden…';
  } else if (proveedorId === '') {
    motivoGrabarDeshabilitado = sinProveedoresDisponibles
      ? 'No hay proveedores aprobados. Créelos o apruébelos en Maestros → Proveedores.'
      : 'Seleccione un proveedor para habilitar el grabado.';
  } else if (lineasListas.length === 0) {
    motivoGrabarDeshabilitado =
      'Agregue al menos un producto con una cantidad solicitada mayor que cero.';
  }

  const columnas: ColumnaTabla<LineaForm>[] = [
    {
      clave: 'n',
      encabezado: '#',
      centrar: true,
      celda: (l) => (
        <span className="t-sec">{lineas.findIndex((x) => x.id === l.id) + 1}</span>
      ),
    },
    {
      clave: 'producto',
      encabezado: 'Producto',
      celda: (l: LineaForm) => (
        <select
          className="inp"
          value={l.producto_codigo}
          onChange={(e) => elegirProducto(l.id, e.target.value)}
        >
          <option value="">Seleccione un producto</option>
          {opcionesProductoLinea(l.id).map((o) => (
            <option key={o.valor} value={o.valor} disabled={o.deshabilitado}>
              {o.etiqueta}
              {o.deshabilitado ? ' — ya está en la orden' : ''}
            </option>
          ))}
        </select>
      ),
    },
    {
      clave: 'categoria',
      encabezado: 'Categoría',
      celda: (l: LineaForm) => {
        const p = porCodigo.get(l.producto_codigo);
        return p ? ETIQUETA_CATEGORIA[p.categoria] : <span className="t-sec">—</span>;
      },
    },
    {
      clave: 'presentacion',
      encabezado: 'Presentación',
      celda: (l: LineaForm) => {
        const p = porCodigo.get(l.producto_codigo);
        return p?.presentacion ? (
          <span className="t-sec">{p.presentacion}</span>
        ) : (
          <span className="t-sec">—</span>
        );
      },
    },
    {
      clave: 'existencia',
      encabezado: 'Existencia',
      centrar: true,
      celda: (l: LineaForm) => {
        const p = porCodigo.get(l.producto_codigo);
        return p ? p.existencia : <span className="t-sec">—</span>;
      },
    },
    {
      clave: 'stock_minimo',
      encabezado: 'Stock mín.',
      centrar: true,
      celda: (l: LineaForm) => {
        const p = porCodigo.get(l.producto_codigo);
        return p ? p.stock_minimo : <span className="t-sec">—</span>;
      },
    },
    {
      clave: 'cantidad',
      encabezado: 'Cantidad solicitada',
      centrar: true,
      celda: (l: LineaForm) => (
        <input
          className="inp"
          type="number"
          min={0}
          step="any"
          style={{ maxWidth: 120 }}
          value={l.cantidad_solicitada}
          onChange={(e) => cambiarLinea(l.id, { cantidad_solicitada: e.target.value })}
        />
      ),
    },
    {
      clave: 'quitar',
      encabezado: '',
      centrar: true,
      celda: (l: LineaForm) => (
        <Boton
          variante="secundaria"
          tamano="pequeno"
          onClick={() => quitarLinea(l.id)}
          disabled={lineas.length === 1}
        >
          Quitar
        </Boton>
      ),
    },
  ];

  return (
    <Tarjeta
      titulo="Nueva orden de pedido"
      subtitulo="Se imprime para envío externo al proveedor; el inventario no se valoriza"
      acciones={
        <Boton variante="secundaria" tamano="pequeno" onClick={alCerrar}>
          Cancelar
        </Boton>
      }
    >
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, 1fr)',
          gap: 12,
          marginBottom: 16,
        }}
      >
        <CampoSeleccion
          id="orden_proveedor"
          etiqueta="Proveedor"
          obligatorio
          opciones={opcionesProveedor}
          marcador={
            sinProveedoresDisponibles
              ? 'No hay proveedores disponibles'
              : 'Seleccione un proveedor aprobado'
          }
          value={proveedorId}
          onChange={(e) => setProveedorId(e.target.value)}
          ayuda={
            sinProveedoresDisponibles
              ? 'No hay proveedores aprobados y vigentes. Créelos o apruébelos en Maestros → Proveedores.'
              : undefined
          }
        />
        <CampoFecha
          id="orden_fecha"
          etiqueta="Fecha"
          obligatorio
          value={fecha}
          onChange={setFecha}
        />
        <CampoFecha
          id="orden_fecha_entrega"
          etiqueta="Fecha de entrega esperada"
          value={fechaEntrega}
          onChange={setFechaEntrega}
          ayuda="Opcional. Fecha en que espera recibir la mercancía; queda en la orden para medir después la oportunidad de entrega del proveedor."
        />
        <Campo
          id="orden_responsable"
          etiqueta="Responsable"
          soloLectura
          readOnly
          value={sesion.perfil?.nombre_completo ?? '—'}
        />
        <Campo
          id="orden_consecutivo"
          etiqueta="Consecutivo"
          soloLectura
          readOnly
          value="Se asigna al grabar"
        />
      </div>

      {proveedores.isError && (
        <div style={{ marginBottom: 12 }}>
          <Aviso nivel="error">No fue posible cargar los proveedores.</Aviso>
        </div>
      )}

      <Tabla
        columnas={columnas}
        filas={lineas}
        claveFila={(l) => String(l.id)}
        vacio="Agregue al menos una línea."
      />

      <div style={{ display: 'flex', gap: 10, marginTop: 14, flexWrap: 'wrap' }}>
        <Boton
          variante="secundaria"
          icono={<IconoMas />}
          onClick={() => setLineas((ls) => [...ls, nuevaLinea()])}
        >
          Agregar línea
        </Boton>
        <Boton
          variante="secundaria"
          icono={<IconoExportar />}
          onClick={cargarBajoMinimo}
          disabled={productos.status !== 'success'}
        >
          Cargar productos bajo stock mínimo
        </Boton>
        <div
          style={{
            marginLeft: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          {motivoGrabarDeshabilitado && (
            <span className="t-sec" aria-live="polite">
              {motivoGrabarDeshabilitado}
            </span>
          )}
          <Boton
            variante="principal"
            icono={<IconoActa />}
            disabled={!puedeGrabar}
            onClick={() => grabar.mutate()}
          >
            Grabar e imprimir
          </Boton>
        </div>
      </div>

      {avisoLinea && (
        <div style={{ marginTop: 12 }}>
          <Aviso nivel="informacion">{avisoLinea}</Aviso>
        </div>
      )}
      {avisoBajoMinimo && (
        <div style={{ marginTop: 12 }}>
          <Aviso nivel="informacion">{avisoBajoMinimo}</Aviso>
        </div>
      )}
      {grabar.isError && (
        <div style={{ marginTop: 12 }}>
          <Aviso nivel="error">{(grabar.error as Error).message}</Aviso>
        </div>
      )}
    </Tarjeta>
  );
}

// ===================================================================================
// Pantalla
// ===================================================================================
export default function Ordenes() {
  const puedeCrear = usePermiso('ordenes', 'crear');
  const ordenes = useQuery({ queryKey: ['ordenes'], queryFn: listarOrdenes });

  const [creando, setCreando] = useState(false);
  // CONTEXTO DEL ENLACE DE LA ALERTA DE STOCK MINIMO DEL TABLERO. Se aplica una sola vez, al
  // llegar; despues la pantalla es del operario. Es el mismo patron que el kardex usa para el
  // enlace que le llega con producto, lote y almacen.
  const [parametrosUrl] = useSearchParams();
  const cargarPorMinimo = parametrosUrl.get('cargar') === 'stock_minimo';
  const yaAplicoLaUrl = useRef(false);
  useEffect(() => {
    if (yaAplicoLaUrl.current || !cargarPorMinimo) {
      return;
    }
    yaAplicoLaUrl.current = true;
    setCreando(true);
  }, [cargarPorMinimo]);
  const [verConsecutivo, setVerConsecutivo] = useState<string | null>(null);
  const [cerrarConsecutivo, setCerrarConsecutivo] = useState<string | null>(null);
  const [imprimirConsecutivo, setImprimirConsecutivo] = useState<string | null>(null);

  const columnas = [
    {
      clave: 'consecutivo',
      encabezado: 'Consecutivo',
      celda: (o: OrdenListado) => (
        <span className="t-mono t-strong">{o.consecutivo}</span>
      ),
    },
    {
      clave: 'fecha_documento',
      encabezado: 'Fecha',
      celda: (o: OrdenListado) => (
        <span className="t-mono">{formatearFecha(o.fecha_documento)}</span>
      ),
    },
    {
      clave: 'proveedor',
      encabezado: 'Proveedor',
      celda: (o: OrdenListado) =>
        o.proveedor_razon_social ?? <span className="t-sec">—</span>,
    },
    {
      clave: 'numero_lineas',
      encabezado: 'Líneas',
      centrar: true,
      celda: (o: OrdenListado) => o.numero_lineas,
    },
    {
      clave: 'total_solicitado',
      encabezado: 'Solicitado',
      centrar: true,
      celda: (o: OrdenListado) => o.total_solicitado,
    },
    {
      clave: 'total_pendiente',
      encabezado: 'Pendiente',
      centrar: true,
      celda: (o: OrdenListado) => o.total_pendiente,
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (o: OrdenListado) => <ChipEstadoOrden estado={o.estado_derivado} />,
    },
    {
      clave: 'responsable',
      encabezado: 'Responsable',
      celda: (o: OrdenListado) => (
        <span className="t-sec">{o.responsable_nombre ?? '—'}</span>
      ),
    },
    {
      clave: 'acciones',
      encabezado: '',
      centrar: true,
      celda: (o: OrdenListado) => (
        <div style={{ display: 'flex', gap: 7, justifyContent: 'center' }}>
          <Boton
            variante="secundaria"
            tamano="pequeno"
            icono={<IconoOjo />}
            onClick={() => setVerConsecutivo(o.consecutivo)}
          >
            Ver
          </Boton>
          <Boton
            variante="secundaria"
            tamano="pequeno"
            icono={<IconoActa />}
            onClick={() => setImprimirConsecutivo(o.consecutivo)}
          >
            Imprimir
          </Boton>
        </div>
      ),
    },
  ];

  return (
    <Pagina
      titulo="Órdenes de pedido"
      descripcion="Las órdenes quedan en la trazabilidad y se enlazarán con la recepción cuando llegue la mercancía, lo que permite medir tiempos de entrega. El inventario no se valoriza: la orden no transporta ningún dato de valor."
      acciones={
        puedeCrear ? (
          <Boton
            variante="principal"
            icono={<IconoMas />}
            onClick={() => setCreando((v) => !v)}
          >
            {creando ? 'Ocultar formulario' : 'Crear orden'}
          </Boton>
        ) : undefined
      }
    >
      {!puedeCrear && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="informacion" titulo="Consulta sin creación">
            Su perfil permite consultar las órdenes pero no crearlas ni cerrarlas. La
            creación y el cierre los reservan las políticas de la base a quien tiene el
            permiso de creación de órdenes.
          </Aviso>
        </div>
      )}

      {creando && puedeCrear && (
        <div style={{ marginBottom: 16 }}>
          <NuevaOrden
            cargarBajoMinimoAlAbrir={cargarPorMinimo}
            alCerrar={() => setCreando(false)}
            alGrabado={(consecutivo) => {
              setCreando(false);
              setImprimirConsecutivo(consecutivo);
            }}
          />
        </div>
      )}

      <Tarjeta
        titulo="Órdenes de pedido"
        subtitulo="Ordenadas del consecutivo más reciente al más antiguo"
        ajustada
      >
        {ordenes.status === 'pending' && (
          <div className="placeholder">Cargando las órdenes…</div>
        )}
        {ordenes.status === 'error' && (
          <Aviso nivel="error" titulo="No fue posible cargar las órdenes">
            La consulta a la base no respondió. Verifique su conexión y vuelva a intentar;
            si el problema persiste, avise al administrador del sistema.
          </Aviso>
        )}
        {ordenes.status === 'success' && (
          <Tabla
            columnas={columnas}
            filas={ordenes.data}
            claveFila={(o) => o.consecutivo}
            vacio="Aún no hay órdenes de pedido registradas."
            fijarEncabezado
          />
        )}
      </Tarjeta>

      {verConsecutivo && (
        <FichaOrden
          consecutivo={verConsecutivo}
          puedeCrear={puedeCrear}
          alImprimir={(c) => {
            setVerConsecutivo(null);
            setImprimirConsecutivo(c);
          }}
          alCerrarOrden={(c) => {
            setVerConsecutivo(null);
            setCerrarConsecutivo(c);
          }}
          alCerrar={() => setVerConsecutivo(null)}
        />
      )}

      {cerrarConsecutivo && (
        <ModalCierre
          consecutivo={cerrarConsecutivo}
          alCerrar={() => setCerrarConsecutivo(null)}
        />
      )}

      {imprimirConsecutivo && (
        <DisparadorImpresionOrden
          consecutivo={imprimirConsecutivo}
          alTerminar={() => setImprimirConsecutivo(null)}
        />
      )}
    </Pagina>
  );
}
