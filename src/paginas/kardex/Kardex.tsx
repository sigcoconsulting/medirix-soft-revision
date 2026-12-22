import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { FiltroKardex, MovimientoKardex } from '../../api/kardex';
import {
  consultarKardex,
  listarLotesDelProducto,
  obtenerCabeceraKardex,
  saldoAFecha,
} from '../../api/kardex';
import { obtenerConfiguracion } from '../../api/configuracion';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import { listarAlmacenes, listarProductos } from '../../api/maestros';
import {
  mesesSemaforoAmarillo,
  mesesSemaforoVerde,
  obtenerParametros,
} from '../../api/parametros';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import ChipVencimiento from '../../componentes/datos/ChipVencimiento';
import IndicadorClave from '../../componentes/datos/IndicadorClave';
import Tabla from '../../componentes/datos/Tabla';
import type { ColumnaTabla } from '../../componentes/datos/Tabla';
import Pagina from '../../componentes/estructura/Pagina';
import CampoFecha from '../../componentes/formulario/CampoFecha';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import {
  IconoAlmacen,
  IconoDocumento,
  IconoExportar,
  IconoKardex,
  IconoReloj,
} from '../../componentes/Iconos';
import { usePermiso } from '../../contexto/SesionContexto';
import { formatearFecha, formatearFechaHora } from '../../dominio/fechas';
import { ETIQUETA_CONSERVACION } from '../maestros/comunes';
import { exportarKardex } from './exportarKardex';
import { detalleDelMovimiento, documentoDeOrigen, tipoDeMovimiento } from './movimientos';

// Pantalla del kardex (Paso 11, M06). ESTA PANTALLA NO ESCRIBE NADA. No tiene formulario de
// grabado, no invoca ninguna funcion de negocio y no hay en ella un solo camino que termine en un
// insert: el kardex es el registro de almacenamiento de un producto y se limita a leerlo. Los
// movimientos los crean las funciones de recepcion, salida, traslado, ajuste, baja y anulacion, y
// movimiento_kardex esta cerrada a escritura directa por sus politicas.
//
// EL SALDO NO SE SUMA AQUI (regla innegociable 7). La columna de saldo acumulado es la que calculo
// vw_kardex y el saldo de la cabecera es el que devolvio saldo_a_fecha. Esta pantalla no recorre los
// movimientos sumando entradas y restando salidas, ni para la cabecera ni para la ultima fila, y no
// es un detalle de estilo: si sumara, habria dos definiciones del saldo -la de la base y la de la
// pantalla- y nada garantizaria que coincidan dentro de un ano. La prueba M06-3 del banco demuestra
// contra la base que no se separaron.
//
// LA RECONSTRUCCION A FECHA PASADA LA CALCULA LA BASE. El campo "Hasta" es la fecha de corte: la
// tabla muestra los movimientos hasta ese dia y la cabecera muestra el saldo que el lote tenia al
// cierre de ese dia, pedido a saldo_a_fecha. No se agrego un sexto campo de "fecha de corte" porque
// seria el mismo dato con otro nombre, y dos campos que significan lo mismo se contradicen en cuanto
// uno de los dos se escribe mal.
//
// El inventario no se valoriza: esta pantalla no muestra valor unitario, total ni ninguna cifra
// monetaria (regla innegociable 9).

// ===================================================================================
// Estado del formulario de consulta
// ===================================================================================
// El formulario que el operario diligencia y el filtro que se consulto son DOS COSAS DISTINTAS, y se
// guardan por separado a proposito. Si fueran uno, al cambiar el producto en el selector la cabecera
// y la tabla se repintarian al instante con una consulta a medio formar, y durante ese momento la
// pantalla afirmaria un saldo que nadie pidio. El filtro solo cambia al pulsar Consultar.
interface FormularioKardex {
  producto: string;
  lote: string;
  almacen: string;
  desde: string;
  hasta: string;
}

const FORMULARIO_VACIO: FormularioKardex = {
  producto: '',
  lote: '',
  almacen: '',
  desde: '',
  hasta: '',
};

function aFiltro(f: FormularioKardex): FiltroKardex {
  return {
    producto: f.producto,
    lote: f.lote === '' ? null : f.lote,
    almacen: f.almacen === '' ? null : f.almacen,
    desde: f.desde === '' ? null : f.desde,
    hasta: f.hasta === '' ? null : f.hasta,
  };
}

// Clave de consulta estable para TanStack Query. Dos filtros iguales comparten cache; uno distinto
// obliga a volver a preguntar.
function claveFiltro(f: FiltroKardex): string[] {
  return [f.producto, f.lote ?? '', f.almacen ?? '', f.desde ?? '', f.hasta ?? ''];
}

// ===================================================================================
// La pantalla
// ===================================================================================
export default function Kardex() {
  const puedeConsultar = usePermiso('kardex', 'consultar');
  const [formulario, setFormulario] = useState<FormularioKardex>(FORMULARIO_VACIO);
  const [filtro, setFiltro] = useState<FiltroKardex | null>(null);
  // Documento anulado que se esta mirando desde la fila de su reversion (asunto P28). Nulo mientras
  // no se pulse el enlace de una fila de anulacion.
  const [resaltado, setResaltado] = useState<string | null>(null);

  // ENTRADA DESDE OTRA PANTALLA, por parametros de la direccion (Paso 15, M10).
  //
  // NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. La pantalla de la toma de inventario tiene que
  // ofrecer «revisar en el kardex» la linea que exige reconteo porque su lote se movio durante la
  // toma, y eso solo es un enlace de verdad si el kardex sabe abrirse ya filtrado. Sin esto el
  // enlace llevaria a un formulario en blanco y el operario tendria que volver a escribir el
  // producto, el lote y el almacen que acababa de leer en la otra pantalla: un enlace que no lleva a
  // donde dice es peor que no ofrecerlo.
  //
  // El filtro se aplica UNA SOLA VEZ, al llegar. Despues el formulario es del operario: si volviera
  // a imponerse en cada dibujado, cambiar un campo a mano seria imposible. El producto es
  // obligatorio en el filtro del kardex, de modo que sin ese parametro no se aplica nada y la
  // pantalla se comporta como siempre.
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
    const desdeUrl: FormularioKardex = {
      producto,
      lote: parametrosUrl.get('lote') ?? '',
      almacen: parametrosUrl.get('almacen') ?? '',
      desde: '',
      hasta: '',
    };
    setFormulario(desdeUrl);
    setFiltro(aFiltro(desdeUrl));
  }, [parametrosUrl]);

  const productos = useQuery({ queryKey: ['productos'], queryFn: listarProductos });
  const almacenes = useQuery({ queryKey: ['almacenes'], queryFn: listarAlmacenes });
  // Dia de hoy EN LA INSTITUCION y, con el, la marca de tiempo del servidor que sella el archivo
  // exportado. El enlace usa la misma clave de consulta que el reloj de la barra superior, de modo
  // que la hora del servidor se sigue pidiendo una sola vez.
  const diaHoy = useHoyInstitucional();
  const parametros = useQuery({ queryKey: ['parametros'], queryFn: obtenerParametros });
  const configuracion = useQuery({
    queryKey: ['configuracion'],
    queryFn: obtenerConfiguracion,
  });

  // Lotes del producto elegido en el FORMULARIO, no del consultado: el selector tiene que ofrecer
  // los lotes del producto que el operario acaba de escoger, antes de pulsar Consultar.
  const lotes = useQuery({
    queryKey: ['lotes-del-producto', formulario.producto],
    queryFn: () => listarLotesDelProducto(formulario.producto),
    enabled: formulario.producto !== '',
  });

  const movimientos = useQuery({
    queryKey: ['kardex', ...claveFiltro(filtro ?? aFiltro(FORMULARIO_VACIO))],
    queryFn: () => consultarKardex(filtro as FiltroKardex),
    enabled: filtro !== null,
  });

  const saldo = useQuery({
    queryKey: ['kardex-saldo', ...claveFiltro(filtro ?? aFiltro(FORMULARIO_VACIO))],
    queryFn: () =>
      saldoAFecha(
        (filtro as FiltroKardex).producto,
        (filtro as FiltroKardex).lote,
        (filtro as FiltroKardex).almacen,
        (filtro as FiltroKardex).hasta,
      ),
    enabled: filtro !== null,
  });

  const cabecera = useQuery({
    queryKey: [
      'kardex-cabecera',
      ...claveFiltro(filtro ?? aFiltro(FORMULARIO_VACIO)),
      movimientos.data?.length ?? -1,
    ],
    queryFn: () =>
      obtenerCabeceraKardex(
        (filtro as FiltroKardex).producto,
        (filtro as FiltroKardex).lote,
        movimientos.data ?? [],
      ),
    enabled: filtro !== null && movimientos.status === 'success',
  });

  const opcionesProducto = useMemo(
    () =>
      (productos.data ?? []).map((p) => ({
        valor: p.codigo_interno,
        etiqueta: `${p.codigo_interno} · ${p.descripcion}`,
      })),
    [productos.data],
  );

  const opcionesAlmacen = useMemo(
    () =>
      (almacenes.data ?? []).map((a) => ({
        valor: a.codigo,
        etiqueta: `${a.codigo} ${a.nombre}`,
      })),
    [almacenes.data],
  );

  const opcionesLote = useMemo(
    () => (lotes.data ?? []).map((l) => ({ valor: l, etiqueta: l })),
    [lotes.data],
  );

  const horaServidor = diaHoy.horaServidor;
  const verde = mesesSemaforoVerde(parametros.data ?? {});
  const amarillo = mesesSemaforoAmarillo(parametros.data ?? {});

  // Las filas se muestran de la mas reciente a la mas antigua, que es como se lee un kardex. Se
  // INVIERTE la lista que llego ordenada por (fecha_hora, id) ascendente; invertir no recalcula
  // nada, cada fila conserva el saldo acumulado que la base le asigno en el orden del kardex.
  const filas = useMemo(
    () => [...(movimientos.data ?? [])].reverse(),
    [movimientos.data],
  );

  // Movimientos del documento que una anulacion deshizo, filtrados de los que ya estan cargados
  // (asunto P28). No se consulta nada nuevo ni se calcula ningun saldo: son las mismas filas.
  const filasDelDocumentoAnulado = useMemo(
    () => (resaltado ? filas.filter((m) => m.documento_consecutivo === resaltado) : []),
    [filas, resaltado],
  );

  const columnas: ColumnaTabla<MovimientoKardex>[] = [
    {
      clave: 'fecha_hora',
      encabezado: 'Fecha y hora',
      celda: (m) => <span className="t-mono">{formatearFechaHora(m.fecha_hora)}</span>,
    },
    {
      clave: 'documento',
      encabezado: 'Documento de origen',
      // El consecutivo y la clase de documento van juntos porque ninguno de los dos basta solo. El
      // consecutivo identifica la pieza de papel; la clase dice que pieza es, y es la que distingue
      // una anulacion del documento que anula. Cuando el documento esta anulado, documentoDeOrigen
      // lo advierte: sus movimientos siguen en el kardex -ningun registro grabado se borra- y sin
      // ese aviso el mismo hecho se contaria dos veces.
      celda: (m) => {
        const origen = documentoDeOrigen(m);
        return (
          <>
            <div className="t-mono t-strong">{m.documento_consecutivo}</div>
            {origen ? <div className="t-sec">{origen}</div> : null}
            {/* SALTO DE LA REVERSION AL DOCUMENTO ORIGINAL (asunto P28, migracion 0037). Antes el
                vinculo vivia dentro de la justificacion como prefijo de texto y no se podia ofrecer
                como accion; ahora es la columna anula_consecutivo de la vista. El salto filtra el
                kardex por el lote del movimiento y deja el documento original a la vista en la misma
                tabla, que es donde el auditor compara el hecho con su reversion. No navega a otra
                pantalla a proposito: el documento anulado y su reversion se leen juntos. */}
            {m.anula_consecutivo ? (
              <button
                type="button"
                className="btn-link"
                onClick={() => setResaltado(m.anula_consecutivo)}
                title={`Resaltar en esta tabla los movimientos del documento ${m.anula_consecutivo}, que es el que esta anulacion deshace`}
              >
                Ver el documento anulado {m.anula_consecutivo}
              </button>
            ) : null}
          </>
        );
      },
    },
    {
      clave: 'tipo',
      encabezado: 'Tipo de movimiento',
      celda: (m) => tipoDeMovimiento(m),
    },
    {
      clave: 'detalle',
      encabezado: 'Detalle',
      celda: (m) => {
        const detalle = detalleDelMovimiento(m);
        return detalle ? <span className="t-sec">{detalle}</span> : null;
      },
    },
    {
      clave: 'entrada',
      encabezado: 'Entrada',
      centrar: true,
      // La celda de la columna que no corresponde al signo queda VACIA, no en cero, igual que el
      // kardex en papel: un cero en la columna de salidas se lee como un movimiento de cero
      // unidades, que es un hecho distinto de que no hubo salida.
      celda: (m) =>
        m.signo === 'entrada' ? (
          <span className="t-mono t-entrada">{m.cantidad}</span>
        ) : null,
    },
    {
      clave: 'salida',
      encabezado: 'Salida',
      centrar: true,
      celda: (m) =>
        m.signo === 'salida' ? (
          <span className="t-mono t-salida">{m.cantidad}</span>
        ) : null,
    },
    {
      clave: 'saldo_acumulado',
      encabezado: 'Saldo',
      centrar: true,
      celda: (m) => <span className="t-mono t-strong">{m.saldo_acumulado}</span>,
    },
    {
      clave: 'almacen',
      encabezado: 'Almacén',
      celda: (m) => (
        <span className="t-sec">
          {m.almacen_nombre
            ? `${m.almacen_codigo} ${m.almacen_nombre}`
            : m.almacen_codigo}
        </span>
      ),
    },
    {
      clave: 'usuario',
      encabezado: 'Usuario',
      celda: (m) => <span className="t-sec">{m.usuario_nombre ?? '—'}</span>,
    },
  ];

  function consultar() {
    if (formulario.producto === '') {
      return;
    }
    setFiltro(aFiltro(formulario));
  }

  // La exportacion toma lo que la pantalla YA tiene a la vista, sin volver a consultar: el archivo
  // debe ser el mismo kardex que el operario reviso antes de descargarlo. Si volviera a preguntar,
  // un movimiento grabado entre la consulta y la descarga haria que el archivo no correspondiera
  // con lo que se vio en pantalla.
  function exportar() {
    if (!filtro || !horaServidor || movimientos.status !== 'success') {
      return;
    }
    exportarKardex({
      configuracion: configuracion.data ?? null,
      cabecera: cabecera.data ?? null,
      filtro,
      movimientos: movimientos.data,
      horaServidor,
      hoy: diaHoy.hoy,
      umbralVerdeMeses: verde,
      umbralAmarilloMeses: amarillo,
      saldoCalculado: saldo.data ?? null,
      fechaCorte: filtro.hasta,
    });
  }

  const puedeExportar =
    filtro !== null && movimientos.status === 'success' && horaServidor !== null;

  const datos = cabecera.data ?? null;
  const conservacion = datos
    ? (ETIQUETA_CONSERVACION[datos.condicion_conservacion] ??
      datos.condicion_conservacion)
    : null;

  return (
    <Pagina
      titulo="Kardex"
      descripcion="Registro de almacenamiento por producto, lote y almacén. Ningún saldo se almacena como campo editable y ningún registro grabado se borra: las correcciones aparecen como anulaciones y ajustes, con el movimiento original a la vista."
    >
      {!puedeConsultar && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="informacion" titulo="Consulta no habilitada para su perfil">
            Su perfil no tiene habilitada la consulta del kardex. El recorte no lo hace
            esta pantalla: las políticas de la base entregan movimientos únicamente a
            quien tiene ese permiso y solo de los almacenes que le fueron asignados.
          </Aviso>
        </div>
      )}

      <Tarjeta ajustada>
        <div style={{ padding: '14px 18px' }}>
          <div
            className="grid"
            style={{
              gridTemplateColumns: 'minmax(0, 2.2fr) repeat(4, minmax(0, 1fr)) auto',
              alignItems: 'end',
            }}
          >
            <CampoSeleccion
              id="kardex-producto"
              etiqueta="Producto"
              obligatorio
              marcador="Seleccione el producto…"
              opciones={opcionesProducto}
              value={formulario.producto}
              onChange={(e) =>
                // Al cambiar de producto el lote se limpia: un lote del producto anterior no existe
                // en el nuevo y la consulta devolveria vacio sin decir por que.
                setFormulario((f) => ({ ...f, producto: e.target.value, lote: '' }))
              }
            />
            <CampoSeleccion
              id="kardex-lote"
              etiqueta="Lote"
              marcador="Todos los lotes"
              opciones={opcionesLote}
              disabled={formulario.producto === ''}
              value={formulario.lote}
              onChange={(e) => setFormulario((f) => ({ ...f, lote: e.target.value }))}
            />
            <CampoSeleccion
              id="kardex-almacen"
              etiqueta="Almacén"
              marcador="Todos los asignados"
              opciones={opcionesAlmacen}
              value={formulario.almacen}
              onChange={(e) => setFormulario((f) => ({ ...f, almacen: e.target.value }))}
            />
            <CampoFecha
              id="kardex-desde"
              etiqueta="Desde"
              value={formulario.desde}
              onChange={(iso) => setFormulario((f) => ({ ...f, desde: iso }))}
            />
            <CampoFecha
              id="kardex-hasta"
              etiqueta="Hasta"
              ayuda="Fecha de corte"
              value={formulario.hasta}
              onChange={(iso) => setFormulario((f) => ({ ...f, hasta: iso }))}
            />
            <div style={{ display: 'flex', gap: 9, paddingBottom: 2 }}>
              <Boton
                variante="principal"
                onClick={consultar}
                disabled={formulario.producto === ''}
              >
                Consultar
              </Boton>
              <Boton
                variante="secundaria"
                icono={<IconoExportar />}
                onClick={exportar}
                disabled={!puedeExportar}
              >
                Exportar
              </Boton>
            </div>
          </div>
          {/* El limite superior del rango es tambien la fecha de corte del saldo, y conviene
              decirlo donde el operario escribe la fecha: de otro modo creeria que esta filtrando
              la vista cuando en realidad esta reconstruyendo el inventario a un dia pasado. */}
          <div className="hint" style={{ marginTop: 10 }}>
            Dejar las fechas en blanco consulta el historial completo. Escribir una fecha
            en «Hasta» reconstruye el kardex a ese día: la tabla muestra los movimientos
            hasta esa fecha y el saldo es el que el lote tenía al cierre de ese día.
          </div>
        </div>
      </Tarjeta>

      {filtro === null && (
        <div style={{ marginTop: 18 }}>
          <Aviso nivel="informacion" titulo="Elija un producto para consultar">
            El kardex es el registro de un producto, de modo que la consulta empieza por
            él. El lote y el almacén son opcionales: sin lote se muestran todos los lotes
            del producto, y sin almacén todos los almacenes que su perfil tiene asignados.
          </Aviso>
        </div>
      )}

      {filtro !== null && (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
              gap: 14,
              margin: '18px 0',
            }}
          >
            <IndicadorClave
              icono={<IconoKardex />}
              rotulo={
                filtro.hasta
                  ? `Saldo calculado al ${formatearFecha(filtro.hasta)}`
                  : 'Saldo calculado'
              }
              valor={saldo.status === 'success' ? (saldo.data ?? '—') : '…'}
              pie={
                datos?.unidad_base
                  ? `${datos.unidad_base} · suma de movimientos, no es campo editable`
                  : 'Suma de movimientos, no es campo editable'
              }
            />
            <IndicadorClave
              icono={<IconoReloj />}
              rotulo="Vencimiento del lote"
              valor={
                <span style={{ fontSize: 24 }}>
                  {datos?.fecha_vencimiento
                    ? formatearFecha(datos.fecha_vencimiento)
                    : '—'}
                </span>
              }
              pie={
                filtro.lote === null ? (
                  'Filtre por un lote para ver su vencimiento'
                ) : diaHoy.hoy ? (
                  <ChipVencimiento
                    fechaVencimiento={datos?.fecha_vencimiento ?? null}
                    hoy={diaHoy.hoy}
                    umbralVerdeMeses={verde}
                    umbralAmarilloMeses={amarillo}
                  />
                ) : (
                  'Esperando la fecha de hoy en la institución'
                )
              }
            />
            <IndicadorClave
              icono={<IconoDocumento />}
              rotulo="Registro sanitario"
              valor={
                <span style={{ fontSize: 19 }}>
                  {datos?.registro_sanitario_numero ?? '—'}
                </span>
              }
              // El registro que se muestra es el que amparaba esa mercancia cuando entro, tal como
              // quedo grabado en los movimientos del lote, no el registro vigente del producto hoy.
              // Es el dato que un auditor pide ver.
              pie={
                datos?.registro_sanitario_numero
                  ? datos.registro_sanitario_vence
                    ? `Vence el ${formatearFecha(datos.registro_sanitario_vence)} · amparó este lote al ingresar`
                    : 'Amparó este lote al ingresar'
                  : filtro.lote === null
                    ? 'Filtre por un lote para ver el registro que lo amparó'
                    : 'Sin registro sanitario en la entrada del lote'
              }
            />
            <IndicadorClave
              icono={<IconoAlmacen />}
              rotulo="Condición de conservación"
              valor={<span style={{ fontSize: 24 }}>{conservacion ?? '—'}</span>}
              pie="Atributo del producto en el maestro"
            />
          </div>

          {/* Aviso de la maqueta. No es decorativo: el operario que ve un numero grande en una
              pantalla supone que alguien lo escribio ahi, y aqui nadie puede escribirlo. */}
          <div style={{ marginBottom: 18 }}>
            <Aviso nivel="informacion" titulo="El saldo no se almacena, se calcula">
              El saldo resulta de sumar las entradas y restar las salidas de esta
              selección, y esa suma la hace la base de datos. Ningún usuario puede editar
              ese número directamente, porque no existe campo donde escribirlo, y el saldo
              a cualquier fecha pasada se obtiene de los mismos movimientos acotados hasta
              esa fecha.
            </Aviso>
          </div>

          <Tarjeta
            titulo={
              filtro.lote
                ? `Movimientos del lote ${filtro.lote}`
                : 'Movimientos del producto'
            }
            subtitulo="Del más reciente al más antiguo. Kardex reconstruible a cualquier fecha."
            icono={<IconoKardex />}
            acciones={
              <Boton
                variante="secundaria"
                tamano="pequeno"
                icono={<IconoExportar />}
                onClick={exportar}
                disabled={!puedeExportar}
              >
                Exportar a Excel
              </Boton>
            }
            ajustada
          >
            {movimientos.status === 'pending' && (
              <div className="placeholder">Consultando los movimientos…</div>
            )}
            {movimientos.status === 'error' && (
              <Aviso nivel="error" titulo="No fue posible consultar el kardex">
                La consulta a la base no respondió. Verifique su conexión y vuelva a
                intentar; si el problema persiste, avise al administrador del sistema.
              </Aviso>
            )}
            {movimientos.status === 'success' && (
              <Tabla
                columnas={columnas}
                filas={filas}
                claveFila={(m) => String(m.id)}
                vacio="No hay movimientos de esta selección en el rango consultado."
                fijarEncabezado
              />
            )}
          </Tarjeta>

          {/* SALTO DE LA ANULACION AL DOCUMENTO ORIGINAL (asunto P28, decision D7). Al pulsar el
              enlace de una fila de reversion se abre este panel con los movimientos del documento
              que esa anulacion deshizo, tomados de la MISMA consulta ya cargada: no se pide nada
              mas a la base y no se suma nada. Se muestran juntos a proposito, porque la pregunta
              del auditor es "que decia el documento que se anulo", y leerlo al lado de su reversion
              es lo que permite comprobar que el saldo volvio al estado anterior. Si el documento
              original queda fuera del rango de fechas consultado, el panel lo dice en lugar de
              mostrar una tabla vacia sin explicacion. */}
          {resaltado && (
            <div style={{ marginTop: 16 }}>
              <Tarjeta
                titulo={`Documento anulado ${resaltado}`}
                subtitulo="Sus movimientos siguen en el kardex junto a los de reversión: ningún registro grabado se borra"
                icono={<IconoKardex />}
                acciones={
                  <Boton
                    variante="secundaria"
                    tamano="pequeno"
                    onClick={() => setResaltado(null)}
                  >
                    Cerrar
                  </Boton>
                }
                ajustada
              >
                {filasDelDocumentoAnulado.length === 0 ? (
                  <div className="placeholder">
                    Los movimientos del documento {resaltado} no están en la consulta
                    actual. Amplíe el rango de fechas o quite el filtro de lote para
                    verlos.
                  </div>
                ) : (
                  <Tabla
                    columnas={columnas}
                    filas={filasDelDocumentoAnulado}
                    claveFila={(m) => `anulado-${m.id}`}
                    vacio="Sin movimientos."
                  />
                )}
              </Tarjeta>
            </div>
          )}
        </>
      )}
    </Pagina>
  );
}
