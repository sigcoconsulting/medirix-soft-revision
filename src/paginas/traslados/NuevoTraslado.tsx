import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarLotesDeAlmacen,
  listarBaldesBloqueados,
  registrarTraslado,
  MOTIVOS_RETENCION,
  type CabeceraTraslado,
  type LineaTraslado,
  type LoteEnAlmacen,
  type MotivoRetencion,
} from '../../api/traslado';
import {
  listarAlmacenes,
  listarProductos,
  type ProductoListado,
} from '../../api/maestros';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import {
  obtenerParametros,
  mesesSemaforoVerde,
  mesesSemaforoAmarillo,
} from '../../api/parametros';
import { formatearFecha } from '../../dominio/fechas';
import { etiquetaMotivoRetencion } from '../../dominio/etiquetas';
import { useSesion } from '../../contexto/SesionContexto';
import { validarLinea, exigeMotivoRetencion, type EstadoLinea } from './validacion';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Campo from '../../componentes/formulario/Campo';
import CampoFecha from '../../componentes/formulario/CampoFecha';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import CampoTextoLargo from '../../componentes/formulario/CampoTextoLargo';
import ChipVencimiento from '../../componentes/datos/ChipVencimiento';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import { AVISO_BLOQUEOS_NO_VERIFICADOS } from '../../dominio/bloqueos';
import {
  IconoTraslados,
  IconoMas,
  IconoSi,
  IconoNo,
  IconoInfo,
  IconoCandado,
} from '../../componentes/Iconos';

// Captura del traslado entre almacenes (Paso 13, M08, maqueta diseno/maqueta/11_traslados.html).
//
// ESTA PANTALLA NO ESCRIBE NINGUNA TABLA. Al confirmar invoca registrar_traslado y nada mas: esa
// funcion verifica la sesion y el permiso (traslados/crear), valida los dos almacenes, aplica las
// reglas R3, R8, R12 y R13, toma el consecutivo y escribe cabecera, lineas y los DOS movimientos en
// una sola transaccion (CLAUDE.md, numeral critico 4). Todo lo que esta pantalla valida lo valida
// otra vez la base: aqui es comodidad para el operario, alla es la barrera. La aritmetica de esa
// validacion vive en ./validacion.ts, aparte, para poderla probar.
//
// EL ESTADO DE CADA LINEA SE COMUNICA CON TEXTO E ICONO, no solo con color (regla R17).

interface Props {
  almacenActivo: string;
  alCancelar: () => void;
  alGrabado: (consecutivo: string) => void;
}

interface LineaFormulario {
  id: number;
  producto_codigo: string;
  lote: string;
  cantidad: string;
}

function lineaVacia(id: number): LineaFormulario {
  return { id, producto_codigo: '', lote: '', cantidad: '' };
}

// Icono del chip de validacion segun el estado. El icono acompana siempre a la etiqueta: un
// operario que no distingue los colores lee el mismo mensaje que los demas.
function IconoEstado({ estado }: { estado: EstadoLinea }) {
  if (estado.permitido) {
    return estado.codigo === 'permitido' ? <IconoSi /> : <IconoInfo />;
  }
  if (estado.codigo === 'incompleta') {
    return <IconoInfo />;
  }
  return <IconoNo />;
}

export default function NuevoTraslado({ almacenActivo, alCancelar, alGrabado }: Props) {
  const qc = useQueryClient();
  const { perfil } = useSesion();

  const [origen, setOrigen] = useState(almacenActivo);
  const [destino, setDestino] = useState('');
  const [fechaDocumento, setFechaDocumento] = useState('');
  const [justificacion, setJustificacion] = useState('');
  const [motivoRetencion, setMotivoRetencion] = useState<MotivoRetencion | ''>('');
  const [lineas, setLineas] = useState<LineaFormulario[]>(() => {
    const arr: LineaFormulario[] = [];
    for (let i = 0; i < 3; i++) arr.push(lineaVacia(i));
    return arr;
  });
  const [siguienteId, setSiguienteId] = useState(3);
  const [error, setError] = useState('');

  const almacenes = useQuery({ queryKey: ['almacenes'], queryFn: listarAlmacenes });
  const productos = useQuery({ queryKey: ['productos'], queryFn: listarProductos });
  const diaHoy = useHoyInstitucional();
  const parametros = useQuery({ queryKey: ['parametros'], queryFn: obtenerParametros });
  const lotes = useQuery({
    queryKey: ['lotes-almacen', origen],
    queryFn: () => listarLotesDeAlmacen(origen),
    enabled: !!origen,
  });
  const bloqueados = useQuery({
    queryKey: ['baldes-bloqueados', origen],
    queryFn: () => listarBaldesBloqueados(origen),
    enabled: !!origen,
  });

  const almacenesActivos = useMemo(
    () => (almacenes.data ?? []).filter((a) => a.estado === 'activo'),
    [almacenes.data],
  );
  const tipoOrigen = useMemo(
    () => almacenesActivos.find((a) => a.codigo === origen)?.tipo ?? null,
    [almacenesActivos, origen],
  );
  const tipoDestino = useMemo(
    () => almacenesActivos.find((a) => a.codigo === destino)?.tipo ?? null,
    [almacenesActivos, destino],
  );

  const productoMap = useMemo(() => {
    const m = new Map<string, ProductoListado>();
    for (const p of productos.data ?? []) m.set(p.codigo_interno, p);
    return m;
  }, [productos.data]);

  // Lotes del almacen de origen, agrupados por producto y ordenados por vencimiento mas proximo,
  // que es el que el sistema propone (regla R6). El orden lo decide esta pantalla sobre los datos
  // de vw_saldo y coincide con el criterio de lote_propuesto_fefo de la base.
  const lotesPorProducto = useMemo(() => {
    const m = new Map<string, LoteEnAlmacen[]>();
    for (const l of lotes.data ?? []) {
      const arr = m.get(l.producto_codigo) ?? [];
      arr.push(l);
      m.set(l.producto_codigo, arr);
    }
    for (const [, arr] of m) {
      arr.sort((a, b) => {
        if (!a.fecha_vencimiento && !b.fecha_vencimiento) return 0;
        if (!a.fecha_vencimiento) return 1;
        if (!b.fecha_vencimiento) return -1;
        return a.fecha_vencimiento.localeCompare(b.fecha_vencimiento);
      });
    }
    return m;
  }, [lotes.data]);

  const umbralVerde = mesesSemaforoVerde(parametros.data ?? {});
  const umbralAmarillo = mesesSemaforoAmarillo(parametros.data ?? {});
  const mismoAlmacen = !!origen && !!destino && origen === destino;
  const motivoExigido = exigeMotivoRetencion(tipoDestino);

  const actualizarLinea = useCallback(
    (id: number, campo: keyof LineaFormulario, valor: string) => {
      setLineas((prev) => prev.map((l) => (l.id === id ? { ...l, [campo]: valor } : l)));
    },
    [],
  );

  const agregarLinea = useCallback(() => {
    setLineas((prev) => [...prev, lineaVacia(siguienteId)]);
    setSiguienteId((n) => n + 1);
  }, [siguienteId]);

  const retirarLinea = useCallback((id: number) => {
    setLineas((prev) => prev.filter((l) => l.id !== id));
  }, []);

  // Estado de validacion de cada linea, resuelto por el modulo probado ./validacion.ts.
  const estados = useMemo(() => {
    const m = new Map<number, EstadoLinea>();
    for (const linea of lineas) {
      const lotesProducto = lotesPorProducto.get(linea.producto_codigo) ?? [];
      const loteInfo = lotesProducto.find((l) => (l.lote ?? '') === linea.lote);
      m.set(
        linea.id,
        validarLinea({
          productoCodigo: linea.producto_codigo,
          lote: linea.lote || null,
          cantidad: linea.cantidad,
          saldoDisponible: loteInfo?.saldo ?? 0,
          fechaVencimiento: loteInfo?.fecha_vencimiento ?? null,
          tipoOrigen,
          tipoDestino,
          mismoAlmacen,
          bloqueadoPorSolicitud:
            (bloqueados.data ?? new Set<string>()).has(
              `${linea.producto_codigo}|${linea.lote}`,
            ) === true,
          hoy: diaHoy.hoy,
          umbralVerdeMeses: umbralVerde,
          umbralAmarilloMeses: umbralAmarillo,
        }),
      );
    }
    return m;
  }, [
    lineas,
    lotesPorProducto,
    tipoOrigen,
    tipoDestino,
    mismoAlmacen,
    bloqueados.data,
    diaHoy.hoy,
    umbralVerde,
    umbralAmarillo,
  ]);

  // Lineas que la base rechazaria. Se listan aparte para poder ofrecer retirarlas, como muestra la
  // maqueta en su alerta de la linea 3.
  const lineasInvalidas = useMemo(
    () =>
      lineas.filter((l) => {
        const e = estados.get(l.id);
        return e && !e.permitido && e.codigo !== 'incompleta';
      }),
    [lineas, estados],
  );

  const grabado = useMutation({
    mutationFn: async () => {
      const utiles = lineas.filter((l) => estados.get(l.id)?.permitido);
      if (!origen || !destino) {
        throw new Error('Seleccione el almacén de origen y el de destino.');
      }
      if (mismoAlmacen) {
        throw new Error('El origen y el destino no pueden ser el mismo almacén.');
      }
      if (motivoExigido && !motivoRetencion) {
        throw new Error(
          'El destino es un almacén de cuarentena: indique el motivo de la retención.',
        );
      }
      if (utiles.length === 0) {
        throw new Error(
          'Agregue al menos una línea válida con producto, lote y cantidad.',
        );
      }
      if (lineasInvalidas.length > 0) {
        throw new Error(
          'Hay líneas que la base rechazaría. Retírelas antes de confirmar el traslado.',
        );
      }
      const cab: CabeceraTraslado = {
        almacen_origen: origen,
        almacen_destino: destino,
        fecha_documento: fechaDocumento || null,
        justificacion: justificacion.trim() || null,
        motivo_retencion: motivoExigido ? (motivoRetencion as MotivoRetencion) : null,
      };
      const lins: LineaTraslado[] = utiles.map((l) => ({
        producto_codigo: l.producto_codigo,
        lote: l.lote || null,
        cantidad: Number(l.cantidad),
      }));
      return registrarTraslado(cab, lins);
    },
    onSuccess: (consecutivo) => {
      qc.invalidateQueries({ queryKey: ['traslados'] });
      qc.invalidateQueries({ queryKey: ['lotes-almacen'] });
      qc.invalidateQueries({ queryKey: ['cuarentena'] });
      alGrabado(consecutivo);
    },
    onError: (err) => {
      setError((err as Error).message);
    },
  });

  return (
    <div>
      <Tarjeta
        titulo="Traslado entre almacenes"
        subtitulo="Conserva el control por lote"
        icono={<IconoTraslados />}
        acciones={
          <Chip color="info" icono={<IconoCandado />}>
            El consecutivo se asigna al confirmar
          </Chip>
        }
      >
        {/* Cinco columnas, como la rejilla g5 de la maqueta: origen, destino, fecha, responsable y
            motivo de la retencion. */}
        <div className="grid" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
          <CampoSeleccion
            id="tr-origen"
            etiqueta="Almacén de origen"
            obligatorio
            marcador="Seleccione un almacén"
            opciones={almacenesActivos.map((a) => ({
              valor: a.codigo,
              etiqueta: `${a.codigo} ${a.nombre}`,
            }))}
            value={origen}
            onChange={(e) => setOrigen(e.target.value)}
          />
          <CampoSeleccion
            id="tr-destino"
            etiqueta="Almacén de destino"
            obligatorio
            marcador="Seleccione un almacén"
            opciones={almacenesActivos
              .filter((a) => a.codigo !== origen)
              .map((a) => ({
                valor: a.codigo,
                etiqueta: `${a.codigo} ${a.nombre}`,
              }))}
            value={destino}
            onChange={(e) => setDestino(e.target.value)}
          />
          <CampoFecha
            id="tr-fecha"
            etiqueta="Fecha del documento"
            value={fechaDocumento}
            onChange={setFechaDocumento}
          />
          {/* Responsable, campo de la maqueta. Es de SOLO LECTURA y muestra al usuario de la sesion,
              porque es el que la base va a grabar como responsable de los dos movimientos (regla
              innegociable 4): no hay selector, del mismo modo que no lo hay en el acta de recepcion
              ni en la de entrega (asunto P33). Mostrarlo es lo que evita la sorpresa de descubrir
              despues quien quedo firmando el movimiento. */}
          <Campo
            id="tr-responsable"
            etiqueta="Responsable"
            soloLectura
            value={perfil?.nombre_completo ?? 'Usuario de la sesión'}
          />
          {motivoExigido ? (
            <CampoSeleccion
              id="tr-motivo"
              etiqueta="Motivo de la retención"
              obligatorio
              marcador="Seleccione el motivo"
              opciones={MOTIVOS_RETENCION.map((m) => ({
                valor: m,
                etiqueta: etiquetaMotivoRetencion(m),
              }))}
              value={motivoRetencion}
              onChange={(e) => setMotivoRetencion(e.target.value as MotivoRetencion)}
            />
          ) : (
            <Campo
              id="tr-motivo-na"
              etiqueta="Motivo de la retención"
              soloLectura
              value="Solo aplica a destino en cuarentena"
            />
          )}
        </div>

        <div style={{ marginTop: 12 }}>
          <CampoTextoLargo
            id="tr-justificacion"
            etiqueta="Motivo del traslado"
            ayuda="Queda escrito en el documento. Por ejemplo: abastecimiento programado del área, alerta sanitaria del Invima, recall del proveedor."
            value={justificacion}
            onChange={(e) => setJustificacion(e.target.value)}
          />
        </div>

        {/* La consulta de baldes bloqueados fallo: los lotes del origen pueden incluir alguno con
            un tramite pendiente. Ver AVISO_BLOQUEOS_NO_VERIFICADOS en src/dominio/bloqueos.ts. */}
        {bloqueados.isError && (
          <div style={{ marginTop: 16 }}>
            <Aviso nivel="advertencia" titulo="Trámites pendientes sin verificar">
              {AVISO_BLOQUEOS_NO_VERIFICADOS}
            </Aviso>
          </div>
        )}

        {motivoExigido && (
          <div style={{ marginTop: 16 }}>
            <Aviso nivel="advertencia" titulo="El destino es un almacén de cuarentena">
              El producto quedará retenido: bloqueado para consumo y para traslado
              ordinario. Solo podrá salir por liberación aprobada por el responsable
              técnico, devolución al proveedor o baja. El motivo de la retención queda
              registrado en cada línea.
            </Aviso>
          </div>
        )}

        <div style={{ marginTop: 16 }}>
          <Aviso
            nivel="informacion"
            titulo="El traslado no modifica la existencia institucional"
          >
            Genera dos movimientos por línea, una salida del almacén de origen y una
            entrada al de destino, en la misma transacción. El saldo total de la
            institución permanece igual.
          </Aviso>
        </div>
      </Tarjeta>

      <div style={{ marginTop: 16 }}>
        <Tarjeta
          titulo="Productos a trasladar"
          subtitulo="El sistema propone el lote con vencimiento más próximo"
          acciones={
            <Boton
              variante="secundaria"
              tamano="pequeno"
              icono={<IconoMas />}
              onClick={agregarLinea}
            >
              Agregar producto
            </Boton>
          }
          ajustada
        >
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 34, textAlign: 'center' }}>#</th>
                  <th>Producto</th>
                  <th style={{ width: 120 }}>Lote</th>
                  <th style={{ width: 100 }}>Vence</th>
                  <th style={{ width: 150 }}>Semáforo</th>
                  <th style={{ width: 100, textAlign: 'right' }}>Disponible</th>
                  <th style={{ width: 100, textAlign: 'right' }}>Cantidad</th>
                  <th style={{ width: 290 }}>Validación</th>
                  <th style={{ width: 90 }}></th>
                </tr>
              </thead>
              <tbody>
                {lineas.map((linea, idx) => {
                  const prod = productoMap.get(linea.producto_codigo);
                  const lotesProducto = lotesPorProducto.get(linea.producto_codigo) ?? [];
                  const loteInfo = lotesProducto.find(
                    (l) => (l.lote ?? '') === linea.lote,
                  );
                  const estado = estados.get(linea.id);
                  return (
                    <tr key={linea.id}>
                      <td style={{ textAlign: 'center' }} className="t-sec">
                        {idx + 1}
                      </td>
                      <td>
                        <select
                          className="inp"
                          aria-label={`Producto de la línea ${idx + 1}`}
                          value={linea.producto_codigo}
                          onChange={(e) => {
                            actualizarLinea(linea.id, 'producto_codigo', e.target.value);
                            const propuesto =
                              lotesPorProducto.get(e.target.value)?.[0]?.lote ?? '';
                            actualizarLinea(linea.id, 'lote', propuesto);
                          }}
                        >
                          <option value="">Producto</option>
                          {(productos.data ?? [])
                            .filter((p: ProductoListado) => p.estado === 'activo')
                            .map((p: ProductoListado) => (
                              <option key={p.codigo_interno} value={p.codigo_interno}>
                                {p.codigo_interno} — {p.descripcion}
                              </option>
                            ))}
                        </select>
                        {prod && (
                          <div className="t-sec" style={{ fontSize: 12 }}>
                            {prod.presentacion ?? ''}{' '}
                            {prod.unidad_base ? `(${prod.unidad_base})` : ''}
                          </div>
                        )}
                      </td>
                      <td>
                        <select
                          className="inp"
                          aria-label={`Lote de la línea ${idx + 1}`}
                          value={linea.lote}
                          onChange={(e) =>
                            actualizarLinea(linea.id, 'lote', e.target.value)
                          }
                        >
                          {/* El marcador y el producto SIN lote no pueden compartir el valor vacio.
                              Si los dos valen "", el navegador selecciona siempre el primero y el
                              selector muestra «Lote» aunque la linea sea perfectamente valida -el
                              caso normal del insumo, que no lleva lote-, de modo que el operario ve
                              un campo que parece vacio en una linea que el sistema considera
                              completa. Se resuelve sin inventar un valor centinela: el marcador se
                              rotula segun lo que haya, de modo que cuando el unico lote del producto
                              es nulo, lo que se lee es «Sin lote». */}
                          <option value="">
                            {lotesProducto.length > 0 &&
                            lotesProducto.every((l) => l.lote === null)
                              ? 'Sin lote'
                              : 'Lote'}
                          </option>
                          {lotesProducto
                            .filter((l) => l.lote !== null)
                            .map((l) => (
                              <option key={l.lote as string} value={l.lote as string}>
                                {l.lote}
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className="t-mono">
                        {loteInfo?.fecha_vencimiento
                          ? formatearFecha(loteInfo.fecha_vencimiento)
                          : 'No aplica'}
                      </td>
                      <td>
                        {loteInfo && diaHoy.hoy && (
                          <ChipVencimiento
                            fechaVencimiento={loteInfo.fecha_vencimiento}
                            hoy={diaHoy.hoy}
                            umbralVerdeMeses={umbralVerde}
                            umbralAmarilloMeses={umbralAmarillo}
                          />
                        )}
                      </td>
                      {/* Las tablas del sistema ya llevan cifras tabulares por la hoja de estilos
                          (font-variant-numeric en el selector `table`), de modo que las columnas de
                          cantidad alinean sus digitos sin clase adicional. */}
                      <td style={{ textAlign: 'right' }}>{loteInfo?.saldo ?? 0}</td>
                      <td style={{ textAlign: 'right' }}>
                        <input
                          className="inp"
                          type="number"
                          min={0}
                          aria-label={`Cantidad de la línea ${idx + 1}`}
                          style={{ textAlign: 'right' }}
                          value={linea.cantidad}
                          onChange={(e) =>
                            actualizarLinea(linea.id, 'cantidad', e.target.value)
                          }
                        />
                      </td>
                      <td>
                        {estado && (
                          <Chip
                            color={estado.color}
                            icono={<IconoEstado estado={estado} />}
                          >
                            {estado.etiqueta}
                          </Chip>
                        )}
                      </td>
                      <td>
                        <Boton
                          variante="secundaria"
                          tamano="pequeno"
                          onClick={() => retirarLinea(linea.id)}
                        >
                          Retirar
                        </Boton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Tarjeta>
      </div>

      {lineasInvalidas.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <Aviso
            nivel="error"
            titulo={
              lineasInvalidas.length === 1
                ? 'Una línea no puede trasladarse'
                : `${lineasInvalidas.length} líneas no pueden trasladarse`
            }
          >
            {lineasInvalidas.map((l) => {
              const e = estados.get(l.id);
              const n = lineas.findIndex((x) => x.id === l.id) + 1;
              return (
                <div key={l.id} style={{ marginBottom: 6 }}>
                  Línea {n}: {e?.etiqueta}.{' '}
                  {e?.codigo === 'origen_cuarentena' &&
                    'Los almacenes de cuarentena solo admiten liberación aprobada, devolución al proveedor o baja. Para mover este producto al almacén general, libérelo primero desde la pantalla de cuarentena.'}
                  <Boton
                    variante="secundaria"
                    tamano="pequeno"
                    onClick={() => retirarLinea(l.id)}
                  >
                    Retirar línea
                  </Boton>
                </div>
              );
            })}
          </Aviso>
        </div>
      )}

      {error && (
        <div style={{ marginTop: 16 }}>
          <Aviso nivel="error" titulo="No fue posible grabar el traslado">
            {error}
          </Aviso>
        </div>
      )}

      <div
        style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, marginTop: 18 }}
      >
        <Boton variante="secundaria" onClick={alCancelar}>
          Cancelar
        </Boton>
        <Boton
          variante="principal"
          icono={<IconoSi />}
          onClick={() => {
            setError('');
            grabado.mutate();
          }}
          disabled={grabado.isPending}
        >
          {grabado.isPending ? 'Grabando…' : 'Confirmar traslado'}
        </Boton>
      </div>
    </div>
  );
}
