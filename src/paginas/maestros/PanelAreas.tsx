import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarAreas,
  crearArea,
  actualizarArea,
  listarPlantilla,
  agregarPlantillaItem,
  actualizarPlantillaItem,
  listarProductos,
  type AreaServicio,
  type EstadoActivo,
} from '../../api/maestros';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla from '../../componentes/datos/Tabla';
import Modal from '../../componentes/comunicacion/Modal';
import Campo from '../../componentes/formulario/Campo';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import { IconoMas, IconoOjo } from '../../componentes/Iconos';
import {
  ChipEstadoActivo,
  OPCIONES_ESTADO_ACTIVO,
  useOpcionesResponsable,
  MiniTitulo,
  Separador,
} from './comunes';

// Pestana de areas o servicios (Paso 8, M03). Un area es un destino de consumo (odontologia,
// laboratorio, enfermeria) con un responsable autorizado opcional y una plantilla de items
// habituales. La plantilla alimenta el modulo diferido de solicitudes en linea de las areas; en el
// MVP solo se administra aqui. El campo opera_como_almacen queda reservado para ese mismo modulo
// diferido (migracion 0005): se guarda pero no cambia el comportamiento del MVP. Las areas no se
// borran (regla R5): se dan de baja apagando el estado. La escritura la gobiernan las politicas
// area_servicio_insercion y area_servicio_actualizacion, que exigen el permiso maestros/editar.
//
// NOTA DE IMPLEMENTACION (2026-10-27, Paso 8 / M03). Esta pestana no tiene maqueta propia en
// diseno/maqueta; se compone siguiendo el mismo patron de las demas (lista + ficha en modal). La
// tabla area_servicio declara NOT NULL solo sobre nombre, estado y opera_como_almacen; el tipo de
// servicio, el responsable y la ubicacion admiten nulo, de modo que solo el nombre lleva asterisco
// de obligatoriedad. Decision propuesta por coherencia con el modelo de datos; sujeta a revision
// del propietario.

interface FormArea {
  nombre: string;
  tipo_servicio: string;
  responsable_id: string;
  ubicacion: string;
  estado: EstadoActivo;
  opera_como_almacen: boolean;
}

const FORM_VACIO: FormArea = {
  nombre: '',
  tipo_servicio: '',
  responsable_id: '',
  ubicacion: '',
  estado: 'activo',
  opera_como_almacen: false,
};

function aFormulario(a: AreaServicio): FormArea {
  return {
    nombre: a.nombre,
    tipo_servicio: a.tipo_servicio ?? '',
    responsable_id: a.responsable_id ?? '',
    ubicacion: a.ubicacion ?? '',
    estado: a.estado,
    opera_como_almacen: a.opera_como_almacen,
  };
}

// Gestion de la plantilla de items habituales de un area existente. Solo se muestra en edicion,
// porque antes de guardar el area no tiene identificador al que colgar los items. La unicidad por
// par (area, producto) la impone la base: repetir un producto se rechaza con el codigo 23505.
function PlantillaArea({
  areaId,
  puedeEditar,
}: {
  areaId: string;
  puedeEditar: boolean;
}) {
  const clienteConsultas = useQueryClient();
  const plantilla = useQuery({
    queryKey: ['maestros-plantilla', areaId],
    queryFn: () => listarPlantilla(areaId),
  });
  const productos = useQuery({
    queryKey: ['maestros-productos'],
    queryFn: listarProductos,
  });

  const [producto, setProducto] = useState('');
  const [cantidad, setCantidad] = useState('');

  const descripcionPorProducto = new Map(
    (productos.data ?? []).map((p) => [p.codigo_interno, p.descripcion]),
  );
  const opcionesProducto = (productos.data ?? []).map((p) => ({
    valor: p.codigo_interno,
    etiqueta: `${p.codigo_interno} · ${p.descripcion}`,
  }));

  const agregar = useMutation({
    mutationFn: () =>
      agregarPlantillaItem({
        area_id: areaId,
        producto_codigo: producto,
        cantidad_sugerida: Number(cantidad),
      }),
    onSuccess: () => {
      setProducto('');
      setCantidad('');
      void clienteConsultas.invalidateQueries({
        queryKey: ['maestros-plantilla', areaId],
      });
    },
  });

  const cambiarCantidad = useMutation({
    mutationFn: (datos: { id: number; cantidad: number }) =>
      actualizarPlantillaItem(datos.id, datos.cantidad),
    onSuccess: () => {
      void clienteConsultas.invalidateQueries({
        queryKey: ['maestros-plantilla', areaId],
      });
    },
  });

  return (
    <>
      <Separador />
      <MiniTitulo>Plantilla de ítems habituales</MiniTitulo>
      <div className="hint" style={{ marginBottom: 10 }}>
        La cantidad sugerida se expresa en la unidad de medida base del producto. Alimenta
        el módulo de solicitudes en línea de las áreas, aún por construir.
      </div>
      {plantilla.status === 'pending' && (
        <div className="placeholder">Cargando la plantilla…</div>
      )}
      {plantilla.status === 'error' && (
        <div className="placeholder">No fue posible cargar la plantilla.</div>
      )}
      {plantilla.status === 'success' && (
        <Tabla
          columnas={[
            {
              clave: 'producto',
              encabezado: 'Producto',
              celda: (i) => (
                <span>
                  <span className="t-mono t-sec">{i.producto_codigo}</span>{' '}
                  {descripcionPorProducto.get(i.producto_codigo) ?? ''}
                </span>
              ),
            },
            {
              clave: 'cantidad_sugerida',
              encabezado: 'Cantidad sugerida',
              centrar: true,
              celda: (i) =>
                puedeEditar ? (
                  <input
                    className="inp"
                    type="number"
                    min={0}
                    step="any"
                    defaultValue={i.cantidad_sugerida}
                    style={{ width: 110, textAlign: 'right' }}
                    onBlur={(e) => {
                      const valor = Number(e.target.value);
                      if (!Number.isNaN(valor) && valor !== i.cantidad_sugerida) {
                        cambiarCantidad.mutate({ id: i.id, cantidad: valor });
                      }
                    }}
                  />
                ) : (
                  i.cantidad_sugerida
                ),
            },
          ]}
          filas={plantilla.data}
          claveFila={(i) => String(i.id)}
          vacio="El área aún no tiene ítems en su plantilla."
        />
      )}

      {puedeEditar && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1.6fr 0.7fr auto',
            gap: 10,
            alignItems: 'end',
            marginTop: 12,
          }}
        >
          <CampoSeleccion
            id="plantilla_producto"
            etiqueta="Producto"
            marcador="Seleccione un producto"
            opciones={opcionesProducto}
            value={producto}
            onChange={(e) => setProducto(e.target.value)}
          />
          <Campo
            id="plantilla_cantidad"
            etiqueta="Cantidad"
            type="number"
            min={0}
            step="any"
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value)}
          />
          <Boton
            variante="secundaria"
            icono={<IconoMas />}
            disabled={producto === '' || cantidad.trim() === '' || agregar.isPending}
            onClick={() => agregar.mutate()}
          >
            Agregar
          </Boton>
        </div>
      )}
      {agregar.isError && (
        <div style={{ marginTop: 10 }}>
          <Aviso nivel="error">
            No fue posible agregar el ítem. ¿Ya está ese producto en la plantilla del
            área?
          </Aviso>
        </div>
      )}
    </>
  );
}

export default function PanelAreas({ puedeEditar }: { puedeEditar: boolean }) {
  const clienteConsultas = useQueryClient();
  const areas = useQuery({ queryKey: ['maestros-areas'], queryFn: listarAreas });
  const responsables = useOpcionesResponsable();

  const [abierto, setAbierto] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<FormArea>(FORM_VACIO);

  const nombrePorResponsable = new Map(
    responsables.opciones.map((o) => [o.valor, o.etiqueta]),
  );

  const guardar = useMutation({
    mutationFn: () => {
      const datos = {
        nombre: form.nombre.trim(),
        tipo_servicio: form.tipo_servicio.trim() || null,
        responsable_id: form.responsable_id || null,
        ubicacion: form.ubicacion.trim() || null,
        estado: form.estado,
        opera_como_almacen: form.opera_como_almacen,
      };
      return editId ? actualizarArea(editId, datos) : crearArea(datos);
    },
    onSuccess: (_resultado, _variables, _contexto) => {
      void clienteConsultas.invalidateQueries({ queryKey: ['maestros-areas'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
    },
  });

  function abrirNuevo() {
    setEditId(null);
    setForm(FORM_VACIO);
    guardar.reset();
    setAbierto(true);
  }

  function abrirExistente(a: AreaServicio) {
    setEditId(a.id);
    setForm(aFormulario(a));
    guardar.reset();
    setAbierto(true);
  }

  const soloLectura = !puedeEditar;

  const columnas = [
    {
      clave: 'nombre',
      encabezado: 'Nombre',
      celda: (a: AreaServicio) => <span className="t-strong">{a.nombre}</span>,
    },
    {
      clave: 'tipo_servicio',
      encabezado: 'Tipo de servicio',
      celda: (a: AreaServicio) =>
        a.tipo_servicio ? a.tipo_servicio : <span className="t-sec">—</span>,
    },
    {
      clave: 'responsable',
      encabezado: 'Responsable',
      celda: (a: AreaServicio) =>
        a.responsable_id ? (
          <span className="t-sec">
            {nombrePorResponsable.get(a.responsable_id) ?? '—'}
          </span>
        ) : (
          <span className="t-sec">Sin designar</span>
        ),
    },
    {
      clave: 'ubicacion',
      encabezado: 'Ubicación',
      celda: (a: AreaServicio) =>
        a.ubicacion ? (
          <span className="t-sec">{a.ubicacion}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (a: AreaServicio) => <ChipEstadoActivo estado={a.estado} />,
    },
    {
      clave: 'abrir',
      encabezado: '',
      centrar: true,
      celda: (a: AreaServicio) =>
        puedeEditar ? (
          <Boton
            variante="secundaria"
            tamano="pequeno"
            icono={<IconoOjo />}
            onClick={() => abrirExistente(a)}
          >
            Abrir
          </Boton>
        ) : null,
    },
  ];

  return (
    <>
      <Tarjeta
        titulo="Áreas o servicios"
        subtitulo="Destinos de consumo del inventario"
        ajustada
        acciones={
          puedeEditar ? (
            <Boton
              variante="principal"
              tamano="pequeno"
              icono={<IconoMas />}
              onClick={abrirNuevo}
            >
              Crear área
            </Boton>
          ) : undefined
        }
      >
        {areas.status === 'pending' && (
          <div className="placeholder">Cargando las áreas…</div>
        )}
        {areas.status === 'error' && (
          <div className="placeholder">No fue posible cargar las áreas.</div>
        )}
        {areas.status === 'success' && (
          <Tabla
            columnas={columnas}
            filas={areas.data}
            claveFila={(a) => a.id}
            vacio="Aún no hay áreas registradas."
          />
        )}
      </Tarjeta>

      <Modal
        abierto={abierto}
        alCambiar={setAbierto}
        titulo={editId ? 'Área o servicio' : 'Crear área'}
        descripcion={form.nombre || undefined}
        pie={
          <>
            <Boton variante="secundaria" onClick={() => setAbierto(false)}>
              {soloLectura ? 'Cerrar' : 'Cancelar'}
            </Boton>
            {!soloLectura && (
              <Boton
                variante="principal"
                disabled={form.nombre.trim() === '' || guardar.isPending}
                onClick={() => guardar.mutate()}
              >
                Guardar
              </Boton>
            )}
          </>
        }
      >
        <div className="grid g2">
          <Campo
            id="area_nombre"
            etiqueta="Nombre"
            obligatorio
            soloLectura={soloLectura}
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
          />
          <Campo
            id="area_tipo_servicio"
            etiqueta="Tipo de servicio"
            soloLectura={soloLectura}
            ayuda="Por ejemplo consulta externa, laboratorio, odontología."
            value={form.tipo_servicio}
            onChange={(e) => setForm({ ...form, tipo_servicio: e.target.value })}
          />
          <CampoSeleccion
            id="area_responsable"
            etiqueta="Responsable autorizado"
            marcador="Sin designar"
            opciones={responsables.opciones}
            disabled={soloLectura}
            value={form.responsable_id}
            onChange={(e) => setForm({ ...form, responsable_id: e.target.value })}
          />
          <Campo
            id="area_ubicacion"
            etiqueta="Ubicación"
            soloLectura={soloLectura}
            value={form.ubicacion}
            onChange={(e) => setForm({ ...form, ubicacion: e.target.value })}
          />
          <CampoSeleccion
            id="area_estado"
            etiqueta="Estado"
            opciones={OPCIONES_ESTADO_ACTIVO}
            disabled={soloLectura}
            value={form.estado}
            onChange={(e) => setForm({ ...form, estado: e.target.value as EstadoActivo })}
          />
        </div>

        <div style={{ marginTop: 12 }}>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
            <input
              type="checkbox"
              disabled={soloLectura}
              checked={form.opera_como_almacen}
              onChange={(e) => setForm({ ...form, opera_como_almacen: e.target.checked })}
            />
            El área opera como almacén (reservado para el módulo de solicitudes en línea,
            aún por construir).
          </label>
        </div>

        {guardar.isError && (
          <div style={{ marginTop: 14 }}>
            <Aviso nivel="error">
              No fue posible guardar el área. Revise los datos e intente de nuevo.
            </Aviso>
          </div>
        )}

        {editId && <PlantillaArea areaId={editId} puedeEditar={puedeEditar} />}
      </Modal>
    </>
  );
}
