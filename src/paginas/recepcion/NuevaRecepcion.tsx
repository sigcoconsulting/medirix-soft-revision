import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarOrdenesRecibibles,
  lineasParaRecibir,
  registrarRecepcion,
  type CabeceraRecepcion,
  type LineaRecepcion,
} from '../../api/recepcion';
import {
  listarProductos,
  listarProveedores,
  listarProveedoresSeleccionables,
  listarAlmacenes,
  listarRegistros,
  listarUnidades,
  obtenerProducto,
  type ProductoListado,
  type Proveedor,
} from '../../api/maestros';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import {
  obtenerParametros,
  mesesSemaforoVerde,
  mesesSemaforoAmarillo,
} from '../../api/parametros';
import { CAMPOS, type Categoria } from '../../dominio/aplicabilidad';
import { formatearFecha, formatearFechaHora } from '../../dominio/fechas';
import { ETIQUETA_CATEGORIA } from '../../componentes/IconosCategoria';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Pasos from '../../componentes/superficies/Pasos';
import Campo from '../../componentes/formulario/Campo';
import CampoFecha from '../../componentes/formulario/CampoFecha';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import CampoTextoLargo from '../../componentes/formulario/CampoTextoLargo';
import ChipVencimiento from '../../componentes/datos/ChipVencimiento';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import Modal from '../../componentes/comunicacion/Modal';
import { IconoMas, IconoRecepcion, IconoCuarentena } from '../../componentes/Iconos';

// Captura del acta de recepcion (Paso 10, M05, maqueta 05_recepcion).
//
// ESTA PANTALLA NO ESCRIBE NINGUNA TABLA. Al grabar invoca registrar_recepcion y nada mas: esa
// funcion verifica la sesion y el permiso, exige la factura (regla innegociable 2), valida cada
// linea contra la categoria del producto, DECIDE EL ALMACEN DE DESTINO -cuarentena cuando la
// verificacion tecnica falla-, obtiene el consecutivo transaccional y escribe cabecera, lineas y
// movimientos en una sola transaccion (CLAUDE.md, numeral critico 4). Todo lo que esta pantalla
// valida lo valida otra vez la base: aqui es comodidad para el operario, alla es la barrera.
//
// EL BORRADOR NO ES UN ESTADO DE DOCUMENTO. Por decision expresa del propietario (2026-11-02) no
// existe el boton "Guardar borrador" de la maqueta: un documento que toma consecutivo y luego se
// descarta rompe la serie. Lo que si existe es una comodidad: la captura a medias se conserva en
// el navegador de ESTE equipo y se ofrece al volver, con el aviso de que no es un documento, no
// esta guardada en el sistema, nadie mas la ve y se borra apenas el acta queda grabada.
//
// NOTA DE IMPLEMENTACION (2026-11-02). Decisiones propias de Claude, sujetas a revision:
//   1. Las dos marcas de verificacion (administrativa y tecnica) arrancan SIN responder y el
//      boton de grabar sigue inhabilitado hasta que el operario responde las dos en cada linea.
//      La maqueta las muestra ya marcadas en "si"; arrancar en "si" equivaldria a declarar por el
//      operario una verificacion que quiza no hizo. La base acepta las dos marcas en nulo (el acta
//      quedaria rotulada "sin diligenciar"), de modo que esto es rigor de la pantalla, no barrera.
//   2. "Cargar desde orden de pedido" trae el saldo pendiente de cada producto como cantidad
//      solicitada y deja VACIA la cantidad recibida. La cantidad recibida se cuenta fisicamente;
//      precargarla seria sugerir que lo pedido fue lo que llego.

const CLAVE_BORRADOR = 'medirix.borrador.recepcion';
const FILAS_INICIALES = 8;

// ===================================================================================
// Estructura del formulario
// ===================================================================================
// Las cantidades y el identificador del registro sanitario se guardan como texto mientras se
// captura: un campo a medio escribir no es un numero, y convertirlo antes de tiempo obligaria a
// inventar un cero que el operario no escribio.
type Marca = '' | 'si' | 'no';

interface LineaFormulario {
  id: number;
  producto_codigo: string;
  lote: string;
  fecha_fabricacion: string;
  fecha_vencimiento: string;
  registro_sanitario_id: string;
  cantidad_solicitada: string;
  cantidad_recibida: string;
  cumple_administrativa: Marca;
  cumple_tecnica: Marca;
  observaciones: string;
}

interface CabeceraFormulario {
  fecha_documento: string;
  orden_pedido_ref: string;
  numero_factura: string;
  numero_remision: string;
  fecha_remision: string;
  proveedor_id: string;
  almacen_destino: string;
}

const CABECERA_VACIA: CabeceraFormulario = {
  fecha_documento: '',
  orden_pedido_ref: '',
  numero_factura: '',
  numero_remision: '',
  fecha_remision: '',
  proveedor_id: '',
  almacen_destino: '',
};

let contadorLinea = 0;

function nuevaLinea(): LineaFormulario {
  contadorLinea += 1;
  return {
    id: contadorLinea,
    producto_codigo: '',
    lote: '',
    fecha_fabricacion: '',
    fecha_vencimiento: '',
    registro_sanitario_id: '',
    cantidad_solicitada: '',
    cantidad_recibida: '',
    cumple_administrativa: '',
    cumple_tecnica: '',
    observaciones: '',
  };
}

function filasIniciales(): LineaFormulario[] {
  return Array.from({ length: FILAS_INICIALES }, () => nuevaLinea());
}

// Una fila cuenta como diligenciada cuando tiene producto. Las filas en blanco sobrantes no
// viajan a la base ni participan de la validacion: son renglones de papel que nadie uso.
function tieneContenido(l: LineaFormulario): boolean {
  return l.producto_codigo.trim() !== '';
}

function aNumero(texto: string): number | null {
  const n = Number(texto.replace(',', '.'));
  return texto.trim() === '' || Number.isNaN(n) ? null : n;
}

// ===================================================================================
// Validacion de comodidad
// ===================================================================================
// Replica en la pantalla lo que la base exigira, para que el operario lo vea antes de grabar y no
// despues de un error. Los codigos citados son los que devolveria registrar_recepcion.
function problemasDeLinea(l: LineaFormulario, categoria: Categoria | null): string[] {
  const problemas: string[] = [];
  if (categoria == null) {
    problemas.push('El producto no está en el maestro.');
    return problemas;
  }
  if (l.lote.trim() === '') {
    problemas.push('Falta el lote (MDR01).');
  }
  if (categoria === 'insumo') {
    if (l.fecha_vencimiento !== '') {
      problemas.push('El insumo no lleva fecha de vencimiento (MDR01).');
    }
  } else if (l.fecha_vencimiento === '') {
    problemas.push('Falta la fecha de vencimiento (MDR01).');
  }
  if (categoria !== 'insumo' && l.registro_sanitario_id === '') {
    problemas.push('Falta el registro sanitario que ampara el lote (MDR01).');
  }
  const recibida = aNumero(l.cantidad_recibida);
  if (recibida == null || recibida <= 0) {
    problemas.push('La cantidad recibida debe ser mayor que cero.');
  }
  if (l.cumple_administrativa === '' || l.cumple_tecnica === '') {
    problemas.push('Falta responder la verificación administrativa y la técnica.');
  }
  if (l.cumple_tecnica === 'no' && l.observaciones.trim() === '') {
    problemas.push('La no conformidad técnica exige el motivo en observaciones (MDR11).');
  }
  return problemas;
}

// ===================================================================================
// Tarjeta lateral de la linea seleccionada
// ===================================================================================
// Muestra los atributos que la categoria del producto exige, SIEMPRE EN SOLO LECTURA: la
// recepcion no crea ni edita productos, solo deja constancia de lo que entro. Los campos que la
// categoria no admite se rotulan NO APLICA en lugar de desaparecer, para que el operario vea que
// no fueron un olvido (docs/04). Lo unico que se captura aqui son las condiciones del ingreso:
// el registro sanitario que ampara ESTE lote y la fecha de fabricacion.
function TarjetaLinea({
  linea,
  indice,
  alCambiar,
}: {
  linea: LineaFormulario;
  indice: number;
  alCambiar: (cambio: Partial<LineaFormulario>) => void;
}) {
  const producto = useQuery({
    queryKey: ['producto', linea.producto_codigo],
    queryFn: () => obtenerProducto(linea.producto_codigo),
    enabled: linea.producto_codigo !== '',
  });
  const registros = useQuery({
    queryKey: ['registros', linea.producto_codigo],
    queryFn: () => listarRegistros(linea.producto_codigo),
    enabled: linea.producto_codigo !== '',
  });
  const unidades = useQuery({ queryKey: ['unidades'], queryFn: listarUnidades });

  const p = producto.data ?? null;

  if (linea.producto_codigo === '') {
    return (
      <Tarjeta titulo="Detalle de la línea">
        <p className="t-sec" style={{ marginTop: 0 }}>
          Seleccione una línea con producto para ver los campos que su categoría exige y
          registrar las condiciones de ingreso del lote.
        </p>
      </Tarjeta>
    );
  }

  const categoria = p?.categoria ?? null;

  // Solo los campos condicionados por categoria participan de este bloque: los universales
  // (descripcion, fabricante, conservacion, presentacion) los exige una restriccion de la tabla
  // para todas las categorias y no distinguen una de otra.
  const condicionados = CAMPOS.filter((c) => c.mecanismo === 'validar_aplicabilidad');
  const aplicables = categoria
    ? condicionados.filter((c) => c.aplicabilidad[categoria] !== 'no_aplica')
    : [];
  const noAplicables = categoria
    ? condicionados.filter((c) => c.aplicabilidad[categoria] === 'no_aplica')
    : [];

  function valorDelCampo(id: string): string {
    if (!p) {
      return '';
    }
    if (id === 'unidad_medida_normativa_id') {
      const u = (unidades.data ?? []).find((x) => x.id === p.unidad_medida_normativa_id);
      return u?.nombre ?? '';
    }
    const valor = (p as unknown as Record<string, unknown>)[id];
    return valor == null ? '' : String(valor);
  }

  const registroElegido = (registros.data ?? []).find(
    (r) => String(r.id) === linea.registro_sanitario_id,
  );

  return (
    <Tarjeta
      titulo={`Línea ${indice + 1}`}
      subtitulo={categoria ? ETIQUETA_CATEGORIA[categoria] : undefined}
    >
      {producto.status === 'pending' && (
        <div className="placeholder">Cargando el producto…</div>
      )}
      {producto.status === 'success' && !p && (
        <Aviso nivel="error" titulo="Producto no encontrado">
          El código no corresponde a ningún producto del maestro. La base rechazará la
          línea.
        </Aviso>
      )}
      {p && categoria && (
        <>
          <Aviso nivel="informacion" titulo="Campos obligatorios según categoría">
            Vienen del maestro de productos y no se editan aquí: la recepción deja
            constancia de lo que entró, no modifica la ficha del producto.
          </Aviso>

          <div className="grid g2" style={{ marginTop: 14 }}>
            {aplicables.map((c) => (
              <Campo
                key={c.id}
                id={`linea_${linea.id}_${c.id}`}
                etiqueta={c.etiqueta}
                obligatorio={c.aplicabilidad[categoria] === 'obligatorio'}
                soloLectura
                value={valorDelCampo(c.id)}
                readOnly
              />
            ))}
          </div>

          {noAplicables.length > 0 && (
            <>
              <div className="sep" />
              <div className="mini-t">Campos no aplicables a esta categoría</div>
              <div className="grid g2">
                {noAplicables.map((c) => (
                  <Campo
                    key={c.id}
                    id={`linea_${linea.id}_${c.id}`}
                    etiqueta={c.etiqueta}
                    noAplica
                  />
                ))}
              </div>
            </>
          )}

          <div className="sep" />
          <div className="mini-t">Condiciones del ingreso</div>
          <div className="grid g2">
            <CampoSeleccion
              id={`linea_${linea.id}_registro`}
              etiqueta="Registro sanitario"
              obligatorio={categoria !== 'insumo'}
              marcador="Seleccione…"
              opciones={(registros.data ?? []).map((r) => ({
                valor: String(r.id),
                etiqueta:
                  r.estado === 'na_rs'
                    ? `${r.numero} · No aplica`
                    : `${r.numero} · ${r.estado === 'vigente' ? 'Vigente' : 'Vencido'}`,
              }))}
              value={linea.registro_sanitario_id}
              onChange={(e) => alCambiar({ registro_sanitario_id: e.target.value })}
              ayuda={
                registroElegido?.fecha_vencimiento
                  ? `Vigente hasta ${formatearFecha(registroElegido.fecha_vencimiento)}`
                  : 'El registro debe amparar el producto de esta línea.'
              }
            />
            <CampoFecha
              id={`linea_${linea.id}_fabricacion`}
              etiqueta="Fecha de fabricación"
              value={linea.fecha_fabricacion}
              onChange={(iso) => alCambiar({ fecha_fabricacion: iso })}
            />
          </div>

          {/* Un amparo no vigente NO bloquea la recepcion: se recibe y queda constancia. El
              tratamiento normativo de este caso lo tiene que definir el propietario y esta
              anotado como asunto pendiente a su nombre (docs/13). */}
          {registroElegido && registroElegido.estado === 'vencido' && (
            <div style={{ marginTop: 14 }}>
              <Aviso nivel="advertencia" titulo="El registro sanitario no está vigente">
                El registro {registroElegido.numero} figura vencido
                {registroElegido.fecha_vencimiento
                  ? ` desde el ${formatearFecha(registroElegido.fecha_vencimiento)}`
                  : ''}
                . La recepción no se bloquea: el hecho queda registrado en el acta y en la
                bitácora para que el responsable técnico lo resuelva.
              </Aviso>
            </div>
          )}

          <div style={{ marginTop: 14 }}>
            <CampoTextoLargo
              id={`linea_${linea.id}_observaciones`}
              etiqueta="Observaciones"
              obligatorio={linea.cumple_tecnica === 'no'}
              rows={3}
              maximo={500}
              ayuda={
                linea.cumple_tecnica === 'no'
                  ? 'Obligatoria: describa la no conformidad que manda el lote a cuarentena.'
                  : 'Opcional. Cualquier observación queda impresa en el acta.'
              }
              value={linea.observaciones}
              onChange={(e) => alCambiar({ observaciones: e.target.value })}
            />
          </div>
        </>
      )}
    </Tarjeta>
  );
}

// ===================================================================================
// Formulario completo
// ===================================================================================
export default function NuevaRecepcion({
  alCancelar,
  alGrabado,
}: {
  alCancelar: () => void;
  alGrabado: (consecutivo: string) => void;
}) {
  const clienteConsultas = useQueryClient();

  const [cabecera, setCabecera] = useState<CabeceraFormulario>(CABECERA_VACIA);
  const [lineas, setLineas] = useState<LineaFormulario[]>(filasIniciales);
  const [seleccionada, setSeleccionada] = useState<number | null>(null);
  const [confirmando, setConfirmando] = useState(false);

  // Borrador del equipo: se lee una sola vez al montar. Mientras este pendiente de respuesta no
  // se sobrescribe, para que el formulario en blanco no pise lo que el operario dejo a medias.
  const [borradorPendiente, setBorradorPendiente] = useState<{
    cabecera: CabeceraFormulario;
    lineas: LineaFormulario[];
    guardadoEn: string;
  } | null>(() => leerBorrador());

  const productos = useQuery({ queryKey: ['productos'], queryFn: listarProductos });
  const seleccionables = useQuery({
    queryKey: ['proveedores-seleccionables'],
    queryFn: listarProveedoresSeleccionables,
  });
  const proveedores = useQuery({ queryKey: ['proveedores'], queryFn: listarProveedores });
  const almacenes = useQuery({ queryKey: ['almacenes'], queryFn: listarAlmacenes });
  const ordenes = useQuery({
    queryKey: ['ordenes-recibibles'],
    queryFn: listarOrdenesRecibibles,
  });
  const diaHoy = useHoyInstitucional();
  const parametros = useQuery({ queryKey: ['parametros'], queryFn: obtenerParametros });
  const pendientes = useQuery({
    queryKey: ['lineas-para-recibir', cabecera.orden_pedido_ref],
    queryFn: () => lineasParaRecibir(cabecera.orden_pedido_ref),
    enabled: cabecera.orden_pedido_ref !== '',
  });

  // Persistencia local de la captura en curso. No es un documento ni un registro del sistema:
  // vive en este navegador y se borra al grabar.
  useEffect(() => {
    if (borradorPendiente) {
      return;
    }
    const hayAlgo =
      cabecera.numero_factura.trim() !== '' ||
      cabecera.proveedor_id !== '' ||
      lineas.some(tieneContenido);
    if (!hayAlgo) {
      return;
    }
    try {
      window.localStorage.setItem(
        CLAVE_BORRADOR,
        JSON.stringify({ cabecera, lineas, guardadoEn: new Date().toISOString() }),
      );
    } catch {
      // Si el navegador no deja escribir (modo privado, cuota llena), la captura sigue
      // funcionando sin red de seguridad. El aviso de la pantalla ya advierte que la comodidad
      // depende de este equipo.
    }
  }, [cabecera, lineas, borradorPendiente]);

  const mapaProductos = useMemo(() => {
    const m = new Map<string, ProductoListado>();
    for (const p of productos.data ?? []) {
      m.set(p.codigo_interno, p);
    }
    return m;
  }, [productos.data]);

  const proveedorElegido: Proveedor | null = useMemo(() => {
    if (cabecera.proveedor_id === '') {
      return null;
    }
    return (proveedores.data ?? []).find((p) => p.id === cabecera.proveedor_id) ?? null;
  }, [proveedores.data, cabecera.proveedor_id]);

  const lineasConContenido = lineas.filter(tieneContenido);

  const problemasPorLinea = useMemo(() => {
    const mapa = new Map<number, string[]>();
    for (const l of lineasConContenido) {
      const categoria = mapaProductos.get(l.producto_codigo)?.categoria ?? null;
      const problemas = problemasDeLinea(l, categoria);
      if (problemas.length > 0) {
        mapa.set(l.id, problemas);
      }
    }
    return mapa;
  }, [lineasConContenido, mapaProductos]);

  const lineasACuarentena = lineasConContenido.filter((l) => l.cumple_tecnica === 'no');

  // Faltante frente a la orden: se compara producto a producto lo que queda pendiente contra lo
  // que esta acta recibe. La orden NO se cierra por este camino; su estado lo deriva la vista.
  const faltantes = useMemo(() => {
    if (cabecera.orden_pedido_ref === '' || !pendientes.data) {
      return [];
    }
    const recibidoPorProducto = new Map<string, number>();
    for (const l of lineasConContenido) {
      const cantidad = aNumero(l.cantidad_recibida) ?? 0;
      recibidoPorProducto.set(
        l.producto_codigo,
        (recibidoPorProducto.get(l.producto_codigo) ?? 0) + cantidad,
      );
    }
    return pendientes.data
      .filter((p) => p.cantidad_pendiente > 0)
      .map((p) => ({
        descripcion: p.descripcion,
        pendiente: p.cantidad_pendiente,
        recibido: recibidoPorProducto.get(p.producto_codigo) ?? 0,
      }))
      .filter((p) => p.recibido < p.pendiente);
  }, [cabecera.orden_pedido_ref, pendientes.data, lineasConContenido]);

  const grabar = useMutation({
    mutationFn: () => {
      const cab: CabeceraRecepcion = {
        proveedor_id: cabecera.proveedor_id,
        numero_factura: cabecera.numero_factura.trim(),
        numero_remision:
          cabecera.numero_remision.trim() === '' ? null : cabecera.numero_remision.trim(),
        fecha_remision: cabecera.fecha_remision === '' ? null : cabecera.fecha_remision,
        almacen_destino: cabecera.almacen_destino,
        fecha_documento:
          cabecera.fecha_documento === '' ? null : cabecera.fecha_documento,
        orden_pedido_ref:
          cabecera.orden_pedido_ref === '' ? null : cabecera.orden_pedido_ref,
      };
      const cuerpo: LineaRecepcion[] = lineasConContenido.map((l) => ({
        producto_codigo: l.producto_codigo,
        lote: l.lote.trim(),
        fecha_fabricacion: l.fecha_fabricacion === '' ? null : l.fecha_fabricacion,
        fecha_vencimiento: l.fecha_vencimiento === '' ? null : l.fecha_vencimiento,
        registro_sanitario_id:
          l.registro_sanitario_id === '' ? null : Number(l.registro_sanitario_id),
        cantidad_solicitada: aNumero(l.cantidad_solicitada),
        cantidad_recibida: aNumero(l.cantidad_recibida) ?? 0,
        cumple_administrativa: l.cumple_administrativa === 'si',
        cumple_tecnica: l.cumple_tecnica === 'si',
        observaciones: l.observaciones.trim() === '' ? null : l.observaciones.trim(),
      }));
      return registrarRecepcion(cab, cuerpo);
    },
    onSuccess: (consecutivo) => {
      // La comodidad del borrador termina aqui: el acta ya es un documento del sistema.
      try {
        window.localStorage.removeItem(CLAVE_BORRADOR);
      } catch {
        // Sin consecuencia: el borrador se descarta igual al salir de la pantalla.
      }
      void clienteConsultas.invalidateQueries({ queryKey: ['recepciones'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['ordenes'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['ordenes-recibibles'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['saldos'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['productos'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
      setConfirmando(false);
      alGrabado(consecutivo);
    },
  });

  function cambiarLinea(id: number, cambio: Partial<LineaFormulario>) {
    setLineas((previas) => previas.map((l) => (l.id === id ? { ...l, ...cambio } : l)));
  }

  function cargarDesdeOrden() {
    const disponibles = (pendientes.data ?? []).filter((p) => p.cantidad_pendiente > 0);
    if (disponibles.length === 0) {
      return;
    }
    const cargadas = disponibles.map((p) => ({
      ...nuevaLinea(),
      producto_codigo: p.producto_codigo,
      cantidad_solicitada: String(p.cantidad_pendiente),
    }));
    // Se conservan las filas que el operario ya diligencio y se completan hasta ocho renglones.
    const propias = lineas.filter(tieneContenido);
    const juntas = [...propias, ...cargadas];
    const faltanFilas = Math.max(FILAS_INICIALES - juntas.length, 0);
    setLineas([...juntas, ...Array.from({ length: faltanFilas }, () => nuevaLinea())]);
    setSeleccionada(cargadas[0]?.id ?? null);
  }

  // Motivo por el que el boton de grabar esta inhabilitado. Se muestra como texto para que el
  // operario sepa que le falta en lugar de encontrarse un boton muerto.
  const motivoGrabarDeshabilitado = (() => {
    if (cabecera.proveedor_id === '') {
      return 'Seleccione el proveedor que entrega.';
    }
    if (cabecera.numero_factura.trim() === '') {
      return 'La factura es obligatoria, sin excepción (MDR02).';
    }
    if (cabecera.almacen_destino === '') {
      return 'Seleccione el almacén de destino.';
    }
    if (lineasConContenido.length === 0) {
      return 'Diligencie al menos una línea con su producto y su lote.';
    }
    if (problemasPorLinea.size > 0) {
      return 'Hay líneas incompletas: revise las marcadas en rojo.';
    }
    return null;
  })();

  const etapa =
    cabecera.proveedor_id === '' || cabecera.numero_factura.trim() === ''
      ? 0
      : motivoGrabarDeshabilitado != null
        ? 1
        : 2;

  const verde = mesesSemaforoVerde(parametros.data ?? {});
  const amarillo = mesesSemaforoAmarillo(parametros.data ?? {});

  const lineaSeleccionada = lineas.find((l) => l.id === seleccionada) ?? null;
  const indiceSeleccionada = lineas.findIndex((l) => l.id === seleccionada);

  const opcionesProducto = useMemo(
    () =>
      (productos.data ?? [])
        .filter((p) => p.estado === 'activo')
        .map((p) => ({
          valor: p.codigo_interno,
          etiqueta: `${p.codigo_interno} · ${p.descripcion}`,
        })),
    [productos.data],
  );

  // Solo se ofrecen los proveedores que la vista deja seleccionar (aprobados). Los datos de
  // contacto se leen del maestro; si la politica no deja ver la fila, quedan en blanco en lugar
  // de inventarse.
  const opcionesProveedor = useMemo(
    () =>
      (seleccionables.data ?? []).map((p) => ({
        valor: p.id,
        etiqueta: `${p.razon_social} · ${p.tipo_identificacion} ${p.numero_identificacion}`,
      })),
    [seleccionables.data],
  );

  // El almacen de cuarentena no se ofrece: a cuarentena solo se llega por una no conformidad
  // tecnica, y esa decision la toma la funcion de la base, no el operario (regla R11).
  const opcionesAlmacen = useMemo(
    () =>
      (almacenes.data ?? [])
        .filter((a) => a.estado === 'activo' && a.tipo !== 'cuarentena')
        .map((a) => ({ valor: a.codigo, etiqueta: `${a.codigo} · ${a.nombre}` })),
    [almacenes.data],
  );

  return (
    <>
      <Tarjeta
        titulo="Registrar recepción"
        icono={<IconoRecepcion />}
        acciones={<Chip color="info">El consecutivo se asigna al grabar</Chip>}
      >
        <Pasos
          pasos={['Datos del documento', 'Detalle por lote', 'Revisión y cierre']}
          actual={etapa}
        />

        {borradorPendiente && (
          <div style={{ marginTop: 16 }}>
            <Aviso
              nivel="informacion"
              titulo="Hay una captura sin terminar en este equipo"
            >
              Se guardó el {formatearFechaHora(borradorPendiente.guardadoEn)}. No es un
              documento ni está guardada en el sistema: existe solo en este computador,
              nadie más la ve y se borra apenas el acta quede grabada.
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <Boton
                  variante="secundaria"
                  tamano="pequeno"
                  onClick={() => {
                    setCabecera(borradorPendiente.cabecera);
                    setLineas(borradorPendiente.lineas);
                    setBorradorPendiente(null);
                  }}
                >
                  Retomar captura
                </Boton>
                <Boton
                  variante="secundaria"
                  tamano="pequeno"
                  onClick={() => {
                    try {
                      window.localStorage.removeItem(CLAVE_BORRADOR);
                    } catch {
                      // Sin consecuencia.
                    }
                    setBorradorPendiente(null);
                  }}
                >
                  Descartar
                </Boton>
              </div>
            </Aviso>
          </div>
        )}

        <div className="grid g2" style={{ marginTop: 16 }}>
          <CampoFecha
            id="recepcion_fecha_documento"
            etiqueta="Fecha del documento"
            obligatorio
            ayuda="Admite una fecha anterior. La fecha de registro la fija el servidor."
            value={cabecera.fecha_documento}
            onChange={(iso) => setCabecera((c) => ({ ...c, fecha_documento: iso }))}
          />
          <Campo
            id="recepcion_fecha_registro"
            etiqueta="Fecha de registro"
            soloLectura
            ayuda="Tomada del reloj del servidor al grabar."
            value={diaHoy.horaServidor ? formatearFechaHora(diaHoy.horaServidor) : '—'}
            readOnly
          />
          <CampoSeleccion
            id="recepcion_orden"
            etiqueta="Orden de pedido"
            marcador="Sin orden enlazada"
            opciones={(ordenes.data ?? []).map((o) => ({
              valor: o.consecutivo,
              etiqueta: `${o.consecutivo} · pendiente ${o.total_pendiente}`,
            }))}
            ayuda="Enlaza el acta con la orden y permite medir el tiempo de entrega."
            value={cabecera.orden_pedido_ref}
            onChange={(e) => {
              const consecutivo = e.target.value;
              const orden = (ordenes.data ?? []).find(
                (o) => o.consecutivo === consecutivo,
              );
              setCabecera((c) => ({
                ...c,
                orden_pedido_ref: consecutivo,
                // El proveedor de la orden se propone; el operario puede cambiarlo si la
                // mercancia la entrego otro.
                proveedor_id: orden?.proveedor_id ?? c.proveedor_id,
              }));
            }}
          />
          <Campo
            id="recepcion_factura"
            etiqueta="Número de factura"
            obligatorio
            ayuda="Obligatoria sin excepción: la base rechaza el acta sin factura (MDR02)."
            value={cabecera.numero_factura}
            onChange={(e) =>
              setCabecera((c) => ({ ...c, numero_factura: e.target.value }))
            }
          />
          <Campo
            id="recepcion_remision"
            etiqueta="Número de remisión"
            value={cabecera.numero_remision}
            onChange={(e) =>
              setCabecera((c) => ({ ...c, numero_remision: e.target.value }))
            }
          />
          <CampoFecha
            id="recepcion_fecha_remision"
            etiqueta="Fecha de remisión"
            value={cabecera.fecha_remision}
            onChange={(iso) => setCabecera((c) => ({ ...c, fecha_remision: iso }))}
          />
        </div>

        <div className="sep" />
        <div className="mini-t">Proveedor</div>
        <div className="grid g2">
          <CampoSeleccion
            id="recepcion_proveedor"
            etiqueta="Razón social"
            obligatorio
            marcador="Seleccione…"
            opciones={opcionesProveedor}
            ayuda="Solo se ofrecen los proveedores aprobados."
            value={cabecera.proveedor_id}
            onChange={(e) => setCabecera((c) => ({ ...c, proveedor_id: e.target.value }))}
          />
          <Campo
            id="recepcion_proveedor_identificacion"
            etiqueta="Identificación"
            soloLectura
            readOnly
            value={
              proveedorElegido
                ? `${proveedorElegido.tipo_identificacion} ${proveedorElegido.numero_identificacion}${
                    proveedorElegido.digito_verificacion
                      ? `-${proveedorElegido.digito_verificacion}`
                      : ''
                  }`
                : ''
            }
          />
          <Campo
            id="recepcion_proveedor_direccion"
            etiqueta="Dirección"
            soloLectura
            readOnly
            value={proveedorElegido?.direccion ?? ''}
          />
          <Campo
            id="recepcion_proveedor_ciudad"
            etiqueta="Ciudad"
            soloLectura
            readOnly
            value={proveedorElegido?.ciudad ?? ''}
          />
          <Campo
            id="recepcion_proveedor_telefono"
            etiqueta="Teléfono"
            soloLectura
            readOnly
            value={proveedorElegido?.telefono ?? ''}
          />
          <Campo
            id="recepcion_proveedor_correo"
            etiqueta="Correo"
            soloLectura
            readOnly
            value={proveedorElegido?.correo ?? ''}
          />
        </div>

        <div className="sep" />
        <div className="mini-t">Destino del ingreso</div>
        <div className="grid g2">
          <CampoSeleccion
            id="recepcion_almacen"
            etiqueta="Almacén de destino"
            obligatorio
            marcador="Seleccione…"
            opciones={opcionesAlmacen}
            ayuda="Las líneas que no superen la verificación técnica irán a cuarentena, lo decide la base."
            value={cabecera.almacen_destino}
            onChange={(e) =>
              setCabecera((c) => ({ ...c, almacen_destino: e.target.value }))
            }
          />
        </div>
      </Tarjeta>

      {/* Los tres avisos de la maqueta, en su orden: faltante, cuarentena y afectacion del
          inventario. */}
      {faltantes.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <Aviso
            nivel="advertencia"
            titulo={`Faltante frente a la orden ${cabecera.orden_pedido_ref}`}
          >
            {faltantes
              .map((f) => `${f.descripcion}: recibe ${f.recibido} de ${f.pendiente}`)
              .join('. ')}
            . La orden queda abierta con el saldo pendiente; su estado lo deriva el
            sistema de lo recibido, nadie lo escribe a mano.
          </Aviso>
        </div>
      )}

      {lineasACuarentena.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <Aviso
            nivel="error"
            titulo="No conformidad técnica: la mercancía irá a cuarentena"
          >
            {lineasACuarentena.length === 1
              ? 'Una línea no superó la verificación técnica.'
              : `${lineasACuarentena.length} líneas no superaron la verificación técnica.`}{' '}
            La base las dirigirá al almacén de cuarentena y exige el motivo escrito en las
            observaciones de cada una (MDR11). Esa mercancía no se puede dispensar ni
            distribuir.
          </Aviso>
        </div>
      )}

      <div style={{ marginTop: 16 }}>
        <Aviso
          nivel="informacion"
          titulo="Al grabar, el inventario queda afectado de inmediato"
        >
          Los lotes recibidos quedan disponibles enseguida; no hay aprobación posterior.
          Imprima el acta y gestione las firmas físicas del auxiliar, el responsable
          técnico y, cuando corresponda, el líder biomédico.
        </Aviso>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 430px',
          gap: 18,
          alignItems: 'start',
          marginTop: 16,
        }}
      >
        <Tarjeta
          titulo="Detalle por lote"
          subtitulo={`${lineasConContenido.length} de ${lineas.length} líneas diligenciadas`}
          acciones={
            <>
              <Boton
                variante="secundaria"
                tamano="pequeno"
                disabled={
                  cabecera.orden_pedido_ref === '' || pendientes.status !== 'success'
                }
                onClick={cargarDesdeOrden}
              >
                Cargar desde orden de pedido
              </Boton>
              <Boton
                variante="secundaria"
                tamano="pequeno"
                icono={<IconoMas />}
                onClick={() => setLineas((p) => [...p, nuevaLinea()])}
              >
                Agregar línea
              </Boton>
            </>
          }
          ajustada
        >
          <table>
            <thead>
              <tr>
                <th className="ctr">#</th>
                <th>Producto</th>
                <th>Categoría</th>
                <th>Lote</th>
                <th>Vence</th>
                <th className="ctr">Sol.</th>
                <th className="ctr">Rec.</th>
                <th className="ctr">Cumple adm.</th>
                <th className="ctr">Cumple téc.</th>
                <th>Semáforo</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l, i) => {
                const producto = mapaProductos.get(l.producto_codigo) ?? null;
                const problemas = problemasPorLinea.get(l.id) ?? [];
                const esInsumo = producto?.categoria === 'insumo';
                return (
                  <tr
                    key={l.id}
                    onClick={() => setSeleccionada(l.id)}
                    style={
                      seleccionada === l.id
                        ? {
                            background: '#EAF2F7',
                            boxShadow: 'inset 3px 0 0 var(--azul-institucional)',
                          }
                        : undefined
                    }
                  >
                    <td className="ctr t-sec">{i + 1}</td>
                    <td>
                      <select
                        className={problemas.length > 0 ? 'inp err' : 'inp'}
                        value={l.producto_codigo}
                        onChange={(e) =>
                          cambiarLinea(l.id, {
                            producto_codigo: e.target.value,
                            // El registro sanitario pertenece al producto: cambiar de producto lo
                            // invalida.
                            registro_sanitario_id: '',
                          })
                        }
                        aria-label={`Producto de la línea ${i + 1}`}
                      >
                        <option value="">Línea disponible…</option>
                        {opcionesProducto.map((o) => (
                          <option key={o.valor} value={o.valor}>
                            {o.etiqueta}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {producto ? (
                        ETIQUETA_CATEGORIA[producto.categoria]
                      ) : (
                        <span className="t-sec">—</span>
                      )}
                    </td>
                    <td>
                      <input
                        className="inp"
                        value={l.lote}
                        disabled={!producto}
                        onChange={(e) => cambiarLinea(l.id, { lote: e.target.value })}
                        aria-label={`Lote de la línea ${i + 1}`}
                      />
                    </td>
                    <td>
                      {esInsumo ? (
                        <div className="inp na" aria-disabled>
                          NO APLICA
                        </div>
                      ) : (
                        <CampoFecha
                          id={`linea_${l.id}_vence`}
                          etiqueta=""
                          disabled={!producto}
                          value={l.fecha_vencimiento}
                          onChange={(iso) =>
                            cambiarLinea(l.id, { fecha_vencimiento: iso })
                          }
                        />
                      )}
                    </td>
                    <td className="ctr">
                      <input
                        className="inp"
                        inputMode="numeric"
                        value={l.cantidad_solicitada}
                        disabled={!producto}
                        onChange={(e) =>
                          cambiarLinea(l.id, { cantidad_solicitada: e.target.value })
                        }
                        aria-label={`Cantidad solicitada de la línea ${i + 1}`}
                      />
                    </td>
                    <td className="ctr">
                      <input
                        className="inp"
                        inputMode="numeric"
                        value={l.cantidad_recibida}
                        disabled={!producto}
                        onChange={(e) =>
                          cambiarLinea(l.id, { cantidad_recibida: e.target.value })
                        }
                        aria-label={`Cantidad recibida de la línea ${i + 1}`}
                      />
                    </td>
                    <td className="ctr">
                      <select
                        className="inp"
                        value={l.cumple_administrativa}
                        disabled={!producto}
                        onChange={(e) =>
                          cambiarLinea(l.id, {
                            cumple_administrativa: e.target.value as Marca,
                          })
                        }
                        aria-label={`Verificación administrativa de la línea ${i + 1}`}
                      >
                        <option value="">—</option>
                        <option value="si">Sí</option>
                        <option value="no">No</option>
                      </select>
                    </td>
                    <td className="ctr">
                      <select
                        className="inp"
                        value={l.cumple_tecnica}
                        disabled={!producto}
                        onChange={(e) =>
                          cambiarLinea(l.id, { cumple_tecnica: e.target.value as Marca })
                        }
                        aria-label={`Verificación técnica de la línea ${i + 1}`}
                      >
                        <option value="">—</option>
                        <option value="si">Sí</option>
                        <option value="no">No</option>
                      </select>
                    </td>
                    <td>
                      {l.cumple_tecnica === 'no' ? (
                        <Chip color="rojo" icono={<IconoCuarentena />}>
                          Retenido
                        </Chip>
                      ) : producto && diaHoy.hoy ? (
                        <ChipVencimiento
                          fechaVencimiento={
                            l.fecha_vencimiento === '' ? null : l.fecha_vencimiento
                          }
                          hoy={diaHoy.hoy}
                          umbralVerdeMeses={verde}
                          umbralAmarilloMeses={amarillo}
                        />
                      ) : (
                        <span className="t-sec">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Tarjeta>

        {lineaSeleccionada ? (
          <TarjetaLinea
            linea={lineaSeleccionada}
            indice={indiceSeleccionada}
            alCambiar={(cambio) => cambiarLinea(lineaSeleccionada.id, cambio)}
          />
        ) : (
          <Tarjeta titulo="Detalle de la línea">
            <p className="t-sec" style={{ marginTop: 0 }}>
              Seleccione una línea de la tabla para ver los campos que su categoría exige
              y registrar las condiciones de ingreso del lote. Una misma referencia con
              varios lotes se registra en filas separadas.
            </p>
          </Tarjeta>
        )}
      </div>

      {problemasPorLinea.size > 0 && (
        <div style={{ marginTop: 16 }}>
          <Aviso nivel="advertencia" titulo="Líneas incompletas">
            {[...problemasPorLinea.entries()]
              .map(([id, problemas]) => {
                const indice = lineas.findIndex((l) => l.id === id);
                return `Línea ${indice + 1}: ${problemas.join(' ')}`;
              })
              .join(' ')}
          </Aviso>
        </div>
      )}

      {grabar.isError && (
        <div style={{ marginTop: 16 }}>
          <Aviso nivel="error" titulo="La base rechazó el acta">
            {(grabar.error as Error).message}
          </Aviso>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          gap: 8,
          justifyContent: 'flex-end',
          alignItems: 'center',
          marginTop: 16,
        }}
      >
        {motivoGrabarDeshabilitado && (
          <span className="t-sec">{motivoGrabarDeshabilitado}</span>
        )}
        <Boton variante="secundaria" onClick={alCancelar}>
          Cancelar
        </Boton>
        <Boton
          variante="principal"
          disabled={motivoGrabarDeshabilitado != null || grabar.isPending}
          onClick={() => setConfirmando(true)}
        >
          Grabar acta
        </Boton>
      </div>

      {confirmando && (
        <Modal
          abierto
          alCambiar={(a) => {
            if (!a) setConfirmando(false);
          }}
          titulo="Confirmar la recepción"
          icono={<IconoRecepcion />}
          pie={
            <>
              <Boton variante="secundaria" onClick={() => setConfirmando(false)}>
                Cancelar
              </Boton>
              <Boton
                variante="principal"
                disabled={grabar.isPending}
                onClick={() => grabar.mutate()}
              >
                {grabar.isPending ? 'Grabando…' : 'Grabar acta'}
              </Boton>
            </>
          }
        >
          <p style={{ marginTop: 0 }} className="t-sec">
            Al grabar, el inventario queda afectado de inmediato: los{' '}
            {lineasConContenido.length} lotes de esta acta entran al kardex y quedan
            disponibles para despacho, salvo los que la verificación técnica mande a
            cuarentena. El acta toma su consecutivo en ese momento y no se borra: una
            corrección posterior se hace por anulación o por ajuste.
          </p>
          <p className="t-sec">
            Imprima el acta y gestione las firmas físicas. El sistema no reemplaza esas
            firmas.
          </p>
        </Modal>
      )}
    </>
  );
}

// Lee el borrador del equipo. Si lo guardado no tiene la forma esperada (por ejemplo porque una
// version anterior de la pantalla lo escribio con otra estructura), se ignora en silencio: un
// borrador es una comodidad, nunca un registro del que dependa nada.
function leerBorrador(): {
  cabecera: CabeceraFormulario;
  lineas: LineaFormulario[];
  guardadoEn: string;
} | null {
  try {
    const crudo = window.localStorage.getItem(CLAVE_BORRADOR);
    if (!crudo) {
      return null;
    }
    const datos = JSON.parse(crudo) as {
      cabecera?: CabeceraFormulario;
      lineas?: LineaFormulario[];
      guardadoEn?: string;
    };
    if (!datos.cabecera || !Array.isArray(datos.lineas)) {
      return null;
    }
    // Los identificadores locales se renumeran para no chocar con los de esta sesion.
    const lineas = datos.lineas.map((l) => ({ ...l, id: (contadorLinea += 1) }));
    return {
      cabecera: { ...CABECERA_VACIA, ...datos.cabecera },
      lineas,
      guardadoEn: datos.guardadoEn ?? '',
    };
  } catch {
    return null;
  }
}
