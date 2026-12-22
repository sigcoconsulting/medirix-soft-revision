import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarLotesDisponibles,
  listarLotesBloqueados,
  registrarSalida,
  type CabeceraSalida,
  type LineaSalida,
  type LoteDisponible,
  type LoteBloqueado,
} from '../../api/salida';
import {
  listarAreas,
  listarAlmacenes,
  listarPlantilla,
  listarProductos,
  type AreaServicio,
  type ProductoListado,
} from '../../api/maestros';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import {
  obtenerParametros,
  mesesSemaforoVerde,
  mesesSemaforoAmarillo,
} from '../../api/parametros';
import { formatearFecha } from '../../dominio/fechas';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Campo from '../../componentes/formulario/Campo';
import CampoFecha from '../../componentes/formulario/CampoFecha';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import ChipVencimiento from '../../componentes/datos/ChipVencimiento';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import { AVISO_BLOQUEOS_NO_VERIFICADOS } from '../../dominio/bloqueos';
import { IconoSalidas, IconoMas } from '../../componentes/Iconos';

// Captura de la salida a consumo (Paso 12, M07, maqueta 10_salida).
//
// ESTA PANTALLA NO ESCRIBE NINGUNA TABLA. Al grabar invoca registrar_salida y nada mas: esa
// funcion verifica la sesion y el permiso (salidas/crear), valida el area de destino, aplica
// FEFO, bloquea saldos y escribe cabecera, lineas, movimientos y solicitud en una sola
// transaccion (CLAUDE.md, numeral critico 4). Todo lo que esta pantalla valida lo valida otra
// vez la base: aqui es comodidad para el operario, alla es la barrera.

interface Props {
  almacenActivo: string;
  alCancelar: () => void;
  alGrabado: (consecutivo: string) => void;
}

interface LineaFormulario {
  id: number;
  producto_codigo: string;
  lote: string;
  cantidad_solicitada: string;
  cantidad_entregada: string;
  justificacion_lote: string;
}

function lineaVacia(id: number): LineaFormulario {
  return {
    id,
    producto_codigo: '',
    lote: '',
    cantidad_solicitada: '',
    cantidad_entregada: '',
    justificacion_lote: '',
  };
}

export default function NuevaSalida({ almacenActivo, alCancelar, alGrabado }: Props) {
  const qc = useQueryClient();

  const [areaId, setAreaId] = useState('');
  const [fechaSolicitud, setFechaSolicitud] = useState('');
  const [personaSolicita, setPersonaSolicita] = useState('');
  const [fechaDocumento, setFechaDocumento] = useState('');
  const [lineas, setLineas] = useState<LineaFormulario[]>(() => {
    const arr: LineaFormulario[] = [];
    for (let i = 0; i < 4; i++) arr.push(lineaVacia(i));
    return arr;
  });
  let sigId = lineas.length;
  const [error, setError] = useState('');

  const areas = useQuery({ queryKey: ['areas'], queryFn: listarAreas });
  const productos = useQuery({ queryKey: ['productos'], queryFn: listarProductos });
  const almacenes = useQuery({ queryKey: ['almacenes'], queryFn: listarAlmacenes });
  const diaHoy = useHoyInstitucional();
  const parametros = useQuery({ queryKey: ['parametros'], queryFn: obtenerParametros });
  const lotes = useQuery({
    queryKey: ['lotes-disponibles', almacenActivo],
    queryFn: () => listarLotesDisponibles(almacenActivo),
    enabled: !!almacenActivo,
  });
  // El dia institucional forma parte de la clave de consulta: si entrara solo como argumento, la
  // lista de bloqueados quedaria cacheada con el dia con el que se calculo y no se recalcularia al
  // cruzar la medianoche de la institucion.
  const bloqueados = useQuery({
    queryKey: ['lotes-bloqueados', almacenActivo, diaHoy.hoy],
    queryFn: () => listarLotesBloqueados(almacenActivo, diaHoy.hoy),
    enabled: !!almacenActivo && diaHoy.hoy !== null,
  });
  const plantilla = useQuery({
    queryKey: ['plantilla', areaId],
    queryFn: () => listarPlantilla(areaId),
    enabled: !!areaId,
  });

  const areasDisponibles = useMemo(
    () =>
      (areas.data ?? []).filter(
        (a: AreaServicio) => a.estado === 'activo' && !a.opera_como_almacen,
      ),
    [areas.data],
  );

  const productoMap = useMemo(() => {
    const m = new Map<string, ProductoListado>();
    for (const p of productos.data ?? []) m.set(p.codigo_interno, p);
    return m;
  }, [productos.data]);

  const lotesDelAlmacen = useMemo(() => {
    const m = new Map<string, LoteDisponible[]>();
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

  const bloqueadoSet = useMemo(() => {
    const s = new Set<string>();
    for (const b of bloqueados.data ?? []) {
      if (b.almacen_codigo === almacenActivo) {
        s.add(`${b.producto_codigo}|${b.lote}`);
      }
    }
    return s;
  }, [bloqueados.data, almacenActivo]);

  const umbralVerde = mesesSemaforoVerde(parametros.data ?? {});
  const umbralAmarillo = mesesSemaforoAmarillo(parametros.data ?? {});

  const actualizarLinea = useCallback(
    (id: number, campo: keyof LineaFormulario, valor: string) => {
      setLineas((prev) => prev.map((l) => (l.id === id ? { ...l, [campo]: valor } : l)));
    },
    [],
  );

  const agregarLinea = useCallback(() => {
    setLineas((prev) => [...prev, lineaVacia(sigId++)]);
  }, []);

  const cargarPlantilla = useCallback(() => {
    if (!plantilla.data?.length) return;
    const nuevas: LineaFormulario[] = plantilla.data.map((item, i) => ({
      id: sigId + i,
      producto_codigo: item.producto_codigo,
      lote: '',
      cantidad_solicitada: String(item.cantidad_sugerida),
      cantidad_entregada: '',
      justificacion_lote: '',
    }));
    sigId += nuevas.length;
    setLineas(nuevas);
  }, [plantilla.data]);

  const lotePropuesto = useCallback(
    (productoCodigo: string): string | null => {
      const arr = lotesDelAlmacen.get(productoCodigo);
      if (!arr?.length) return null;
      const noBlockeados = arr.filter(
        (l) => !bloqueadoSet.has(`${productoCodigo}|${l.lote}`),
      );
      return noBlockeados.length > 0 ? (noBlockeados[0]?.lote ?? null) : null;
    },
    [lotesDelAlmacen, bloqueadoSet],
  );

  const grabado = useMutation({
    mutationFn: async () => {
      const lineasValidas = lineas.filter(
        (l) => l.producto_codigo && l.lote && l.cantidad_entregada,
      );
      if (!areaId) throw new Error('Seleccione el área solicitante.');
      if (lineasValidas.length === 0)
        throw new Error('Agregue al menos una línea con producto, lote y cantidad.');

      const cab: CabeceraSalida = {
        almacen_origen: almacenActivo,
        area_id: areaId,
        persona_solicita: personaSolicita.trim() || null,
        fecha_solicitud: fechaSolicitud || null,
        fecha_documento: fechaDocumento || null,
      };
      const lins: LineaSalida[] = lineasValidas.map((l) => ({
        producto_codigo: l.producto_codigo,
        lote: l.lote,
        cantidad: Number(l.cantidad_entregada),
        cantidad_solicitada: l.cantidad_solicitada ? Number(l.cantidad_solicitada) : null,
        justificacion_lote: l.justificacion_lote.trim() || null,
      }));
      return registrarSalida(cab, lins);
    },
    onSuccess: (consecutivo) => {
      qc.invalidateQueries({ queryKey: ['actas-entrega'] });
      qc.invalidateQueries({ queryKey: ['lotes-disponibles'] });
      qc.invalidateQueries({ queryKey: ['lotes-bloqueados'] });
      alGrabado(consecutivo);
    },
    onError: (err) => {
      setError((err as Error).message);
    },
  });

  const hayParcial = lineas.some((l) => {
    const sol = Number(l.cantidad_solicitada) || 0;
    const ent = Number(l.cantidad_entregada) || 0;
    return sol > 0 && ent > 0 && ent < sol;
  });

  return (
    <div>
      <Tarjeta
        titulo="Solicitud del área"
        subtitulo="Registrada por el líder de almacén"
        icono={<IconoSalidas />}
      >
        <div className="grid" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
          <CampoSeleccion
            id="sal-area"
            etiqueta="Área solicitante"
            obligatorio
            marcador="Seleccione un área"
            opciones={areasDisponibles.map((a: AreaServicio) => ({
              valor: a.id,
              etiqueta: a.nombre,
            }))}
            value={areaId}
            onChange={(e) => setAreaId(e.target.value)}
          />
          <CampoFecha
            id="sal-fecha-sol"
            etiqueta="Fecha de solicitud"
            value={fechaSolicitud}
            onChange={setFechaSolicitud}
          />
          <Campo
            id="sal-persona"
            etiqueta="Persona que solicita"
            value={personaSolicita}
            onChange={(e) => setPersonaSolicita(e.target.value)}
          />
          <Campo
            id="sal-almacen"
            etiqueta="Almacén de origen"
            soloLectura
            value={
              (almacenes.data ?? []).find(
                (a: { codigo: string }) => a.codigo === almacenActivo,
              )?.nombre ?? almacenActivo
            }
          />
          <CampoFecha
            id="sal-fecha-doc"
            etiqueta="Fecha del documento"
            value={fechaDocumento}
            onChange={setFechaDocumento}
          />
        </div>
      </Tarjeta>

      <div style={{ marginTop: 16 }}>
        <Tarjeta
          titulo="Detalle de la entrega"
          subtitulo="El sistema propone el lote con vencimiento más próximo"
          acciones={
            <div style={{ display: 'flex', gap: 8 }}>
              {plantilla.data && plantilla.data.length > 0 && (
                <Boton variante="secundaria" tamano="pequeno" onClick={cargarPlantilla}>
                  Cargar plantilla del área
                </Boton>
              )}
              <Boton
                variante="secundaria"
                tamano="pequeno"
                icono={<IconoMas />}
                onClick={agregarLinea}
              >
                Agregar línea
              </Boton>
            </div>
          }
        >
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 34, textAlign: 'center' }}>#</th>
                  <th>Producto</th>
                  <th style={{ width: 120 }}>Lote</th>
                  <th style={{ width: 95 }}>Vence</th>
                  <th style={{ width: 130 }}>Semáforo</th>
                  <th style={{ width: 85, textAlign: 'right' }}>Disponible</th>
                  <th style={{ width: 85, textAlign: 'right' }}>Solicitado</th>
                  <th style={{ width: 85, textAlign: 'right' }}>Entregado</th>
                  <th style={{ width: 85, textAlign: 'right' }}>Pendiente</th>
                  <th style={{ width: 160 }}>Regla aplicada</th>
                  <th style={{ width: 200 }}>Justificación</th>
                </tr>
              </thead>
              <tbody>
                {lineas.map((linea, idx) => {
                  const prod = productoMap.get(linea.producto_codigo);
                  const lotesProducto = lotesDelAlmacen.get(linea.producto_codigo) ?? [];
                  const lotesLibres = lotesProducto.filter(
                    (l) => !bloqueadoSet.has(`${linea.producto_codigo}|${l.lote}`),
                  );
                  const loteInfo = lotesLibres.find((l) => l.lote === linea.lote);
                  const disponible = loteInfo?.saldo ?? 0;
                  const sol = Number(linea.cantidad_solicitada) || 0;
                  const ent = Number(linea.cantidad_entregada) || 0;
                  const pendiente = sol > 0 ? Math.max(0, sol - ent) : 0;
                  const propuesto = lotePropuesto(linea.producto_codigo);
                  const necesitaJustificacion =
                    linea.lote && propuesto && linea.lote !== propuesto;
                  const yaHayProducto =
                    linea.producto_codigo &&
                    lineas
                      .slice(0, idx)
                      .some(
                        (prev) =>
                          prev.producto_codigo === linea.producto_codigo &&
                          prev.lote &&
                          prev.cantidad_entregada,
                      );
                  const reglaVisual = !linea.lote
                    ? ''
                    : necesitaJustificacion
                      ? 'Excepción justificada'
                      : yaHayProducto
                        ? 'Siguiente lote por saldo'
                        : 'Vencimiento más próximo';

                  return (
                    <tr key={linea.id}>
                      <td style={{ textAlign: 'center' }} className="t-sec">
                        {idx + 1}
                      </td>
                      <td>
                        <select
                          className="inp"
                          value={linea.producto_codigo}
                          onChange={(e) => {
                            actualizarLinea(linea.id, 'producto_codigo', e.target.value);
                            const lp = lotePropuesto(e.target.value);
                            if (lp) actualizarLinea(linea.id, 'lote', lp);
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
                          value={linea.lote}
                          onChange={(e) =>
                            actualizarLinea(linea.id, 'lote', e.target.value)
                          }
                        >
                          <option value="">Lote</option>
                          {lotesLibres.map((l) => (
                            <option key={l.lote} value={l.lote}>
                              {l.lote}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="t-mono">
                        {loteInfo?.fecha_vencimiento
                          ? formatearFecha(loteInfo.fecha_vencimiento)
                          : 'N/A'}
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
                      <td style={{ textAlign: 'right' }}>{disponible}</td>
                      <td style={{ textAlign: 'right' }}>
                        <input
                          className="inp"
                          type="number"
                          min={0}
                          style={{ textAlign: 'right' }}
                          value={linea.cantidad_solicitada}
                          onChange={(e) =>
                            actualizarLinea(
                              linea.id,
                              'cantidad_solicitada',
                              e.target.value,
                            )
                          }
                        />
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <input
                          className="inp"
                          type="number"
                          min={0}
                          style={{ textAlign: 'right' }}
                          value={linea.cantidad_entregada}
                          onChange={(e) =>
                            actualizarLinea(
                              linea.id,
                              'cantidad_entregada',
                              e.target.value,
                            )
                          }
                        />
                        {sol > 0 && ent > sol && (
                          <div
                            className="t-sec"
                            style={{
                              color: 'var(--color-advertencia)',
                              fontSize: 12,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            Excede lo solicitado
                          </div>
                        )}
                      </td>
                      <td
                        style={{ textAlign: 'right' }}
                        className={pendiente > 0 ? 't-strong' : ''}
                      >
                        {sol > 0 ? pendiente : ''}
                      </td>
                      <td className="t-sec" style={{ fontSize: 13 }}>
                        {reglaVisual}
                      </td>
                      <td>
                        {necesitaJustificacion && (
                          <input
                            className="inp"
                            placeholder="Justificación de lote"
                            value={linea.justificacion_lote}
                            onChange={(e) =>
                              actualizarLinea(
                                linea.id,
                                'justificacion_lote',
                                e.target.value,
                              )
                            }
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Tarjeta>
      </div>

      {hayParcial && (
        <div style={{ marginTop: 16 }}>
          <Aviso nivel="advertencia" titulo="La solicitud quedará en estado parcial">
            Al menos una línea tiene cantidad entregada inferior a la solicitada. El acta
            de entrega registra lo entregado y la solicitud queda con saldo pendiente.
          </Aviso>
        </div>
      )}

      {/* La consulta de lotes bloqueados fallo: la lista de lotes ofrecidos puede incluir alguno en
          tramite, y el recuadro de abajo no se puede dibujar. Ver AVISO_BLOQUEOS_NO_VERIFICADOS en
          src/dominio/bloqueos.ts. */}
      {bloqueados.isError && (
        <div style={{ marginTop: 16 }}>
          <Aviso nivel="advertencia" titulo="Lotes bloqueados sin verificar">
            {AVISO_BLOQUEOS_NO_VERIFICADOS}
          </Aviso>
        </div>
      )}

      {(bloqueados.data ?? []).length > 0 && (
        <div style={{ marginTop: 16 }}>
          <Tarjeta
            titulo="Lotes bloqueados para esta salida"
            subtitulo="No seleccionables bajo ninguna operación"
            ajustada
          >
            <table>
              <thead>
                <tr>
                  <th>Producto</th>
                  <th style={{ width: 110 }}>Lote</th>
                  <th style={{ width: 110 }}>Vence</th>
                  <th style={{ width: 110 }}>Almacén</th>
                  <th style={{ width: 95, textAlign: 'right' }}>Saldo</th>
                  <th style={{ width: 320 }}>Motivo del bloqueo</th>
                </tr>
              </thead>
              <tbody>
                {(bloqueados.data ?? []).map((b: LoteBloqueado) => (
                  <tr key={`${b.producto_codigo}-${b.lote}`}>
                    <td className="t-strong">{b.descripcion}</td>
                    <td className="t-mono">{b.lote}</td>
                    <td className="t-mono">
                      {b.fecha_vencimiento
                        ? formatearFecha(b.fecha_vencimiento)
                        : 'No aplica'}
                    </td>
                    <td>{b.almacen_nombre ?? b.almacen_codigo}</td>
                    <td style={{ textAlign: 'right' }}>{b.saldo}</td>
                    <td>
                      {b.motivo.includes('Vencido') && <Chip color="negro">Vencido</Chip>}
                      {b.motivo.includes('cuarentena') && (
                        <Chip color="info">En cuarentena</Chip>
                      )}
                      {b.motivo.includes('Solicitud') && (
                        <Chip color="info">Trámite en curso</Chip>
                      )}{' '}
                      {b.motivo}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Tarjeta>
        </div>
      )}

      {error && (
        <div style={{ marginTop: 16 }}>
          <Aviso nivel="error" titulo="No fue posible grabar la salida">
            {error}
          </Aviso>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          gap: 12,
          marginTop: 18,
        }}
      >
        <Boton variante="secundaria" onClick={alCancelar}>
          Cancelar
        </Boton>
        <Boton
          variante="principal"
          icono={<IconoSalidas />}
          onClick={() => {
            setError('');
            grabado.mutate();
          }}
          disabled={grabado.isPending}
        >
          {grabado.isPending ? 'Grabando…' : 'Confirmar e imprimir acta'}
        </Boton>
      </div>
    </div>
  );
}
