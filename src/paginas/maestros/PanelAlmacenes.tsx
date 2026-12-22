import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarAlmacenes,
  crearAlmacen,
  actualizarAlmacen,
  listarAreas,
  type Almacen,
  type TipoAlmacen,
  type EstadoActivo,
} from '../../api/maestros';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla from '../../componentes/datos/Tabla';
import Modal from '../../componentes/comunicacion/Modal';
import Campo from '../../componentes/formulario/Campo';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import { IconoMas, IconoOjo, IconoAlmacen } from '../../componentes/Iconos';
import {
  ChipEstadoActivo,
  ETIQUETA_TIPO_ALMACEN,
  OPCIONES_TIPO_ALMACEN,
  OPCIONES_ESTADO_ACTIVO,
  useOpcionesResponsable,
} from './comunes';

// Pestana de almacenes (Paso 8, M03). El inventario es multialmacen y el saldo se lleva por la
// combinacion de producto, lote y almacen (regla R7). El codigo es la clave de dos digitos que
// impone la restriccion chk_almacen_codigo_dos_digitos; la base rechaza cualquier otro formato con
// el codigo 23514. El tipo refrigerado NO existe: el enum tipo_almacen solo contempla general,
// subalmacen de area y cuarentena, de modo que la base rechaza cualquier otro con el codigo 22P02.
// Los almacenes no se borran (regla R5): se dan de baja apagando el estado. La escritura la
// gobiernan las politicas almacen_insercion y almacen_actualizacion, que exigen maestros/editar.
//
// Las "reglas por tipo" de la tarjeta de la derecha son descriptivas: anuncian el comportamiento
// que cada tipo tendra en los modulos de movimiento (recepcion, salida, traslado). La barrera real
// que impida, por ejemplo, una salida a consumo desde cuarentena vive en las funciones de esos
// modulos, aun no construidos; aqui solo se declara el contrato para que el operario lo conozca.
//
// NOTA DE IMPLEMENTACION (2026-10-27, Paso 8 / M03). La maqueta 17 marca el responsable con
// asterisco de obligatoriedad y menciona una "condicion de temperatura". La tabla almacen declara
// NOT NULL solo sobre nombre y tipo (ademas del codigo, que es la clave) y no tiene columna de
// temperatura: esta es resto del descartado modulo de cadena de frio (CLAUDE.md, numeral 7). Por
// eso el responsable se ofrece como opcional, acorde con la base, y no se pide temperatura. La
// columna "Referencias" de la maqueta se omite porque cuenta productos por almacen y ese conteo
// proviene del kardex, que en M03 todavia no tiene movimientos. Decisiones propuestas por
// coherencia con el modelo de datos; sujetas a revision del propietario.

interface FormAlmacen {
  codigo: string;
  nombre: string;
  tipo: TipoAlmacen;
  responsable_id: string;
  area_id: string;
  estado: EstadoActivo;
}

const FORM_VACIO: FormAlmacen = {
  codigo: '',
  nombre: '',
  tipo: 'general',
  responsable_id: '',
  area_id: '',
  estado: 'activo',
};

function aFormulario(a: Almacen): FormAlmacen {
  return {
    codigo: a.codigo,
    nombre: a.nombre,
    tipo: a.tipo,
    responsable_id: a.responsable_id ?? '',
    area_id: a.area_id ?? '',
    estado: a.estado,
  };
}

const REGLAS_POR_TIPO: { tipo: TipoAlmacen; comportamiento: string }[] = [
  {
    tipo: 'general',
    comportamiento: 'Admite recepción, salida a consumo, traslado, ajuste y baja.',
  },
  {
    tipo: 'subalmacen_area',
    comportamiento:
      'Recibe por traslado desde el almacén general y despacha a consumo del área.',
  },
  {
    tipo: 'cuarentena',
    comportamiento:
      'No permite salida a consumo ni traslados distintos a devolución al proveedor o baja.',
  },
];

export default function PanelAlmacenes({ puedeEditar }: { puedeEditar: boolean }) {
  const clienteConsultas = useQueryClient();
  const almacenes = useQuery({
    queryKey: ['maestros-almacenes'],
    queryFn: listarAlmacenes,
  });
  const areas = useQuery({ queryKey: ['maestros-areas'], queryFn: listarAreas });
  const responsables = useOpcionesResponsable();

  const [abierto, setAbierto] = useState(false);
  const [editCodigo, setEditCodigo] = useState<string | null>(null);
  const [form, setForm] = useState<FormAlmacen>(FORM_VACIO);

  const nombrePorResponsable = new Map(
    responsables.opciones.map((o) => [o.valor, o.etiqueta]),
  );
  const nombrePorArea = new Map((areas.data ?? []).map((a) => [a.id, a.nombre]));
  const opcionesArea = (areas.data ?? []).map((a) => ({
    valor: a.id,
    etiqueta: a.nombre,
  }));

  const guardar = useMutation({
    mutationFn: () => {
      const datos = {
        nombre: form.nombre.trim(),
        tipo: form.tipo,
        responsable_id: form.responsable_id || null,
        area_id: form.tipo === 'subalmacen_area' ? form.area_id || null : null,
        estado: form.estado,
      };
      return editCodigo
        ? actualizarAlmacen(editCodigo, datos)
        : crearAlmacen({ codigo: form.codigo.trim(), ...datos });
    },
    onSuccess: () => {
      setAbierto(false);
      void clienteConsultas.invalidateQueries({ queryKey: ['maestros-almacenes'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
    },
  });

  function abrirNuevo() {
    setEditCodigo(null);
    setForm(FORM_VACIO);
    guardar.reset();
    setAbierto(true);
  }

  function abrirExistente(a: Almacen) {
    setEditCodigo(a.codigo);
    setForm(aFormulario(a));
    guardar.reset();
    setAbierto(true);
  }

  const soloLectura = !puedeEditar;

  const columnas = [
    {
      clave: 'codigo',
      encabezado: 'Código',
      celda: (a: Almacen) => <span className="t-mono t-strong">{a.codigo}</span>,
    },
    {
      clave: 'nombre',
      encabezado: 'Nombre',
      celda: (a: Almacen) => <span className="t-strong">{a.nombre}</span>,
    },
    {
      clave: 'tipo',
      encabezado: 'Tipo',
      celda: (a: Almacen) => ETIQUETA_TIPO_ALMACEN[a.tipo],
    },
    {
      clave: 'responsable',
      encabezado: 'Responsable',
      celda: (a: Almacen) =>
        a.responsable_id ? (
          <span className="t-sec">
            {nombrePorResponsable.get(a.responsable_id) ?? '—'}
          </span>
        ) : (
          <span className="t-sec">Sin designar</span>
        ),
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (a: Almacen) => <ChipEstadoActivo estado={a.estado} />,
    },
    {
      clave: 'abrir',
      encabezado: '',
      centrar: true,
      celda: (a: Almacen) =>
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

  const errorGuardar = guardar.isError
    ? (() => {
        const m = (guardar.error as Error).message;
        if (m.includes('chk_almacen_codigo_dos_digitos') || m.includes('23514')) {
          return 'El código debe ser de dos dígitos (por ejemplo 04).';
        }
        if (m.includes('23505')) {
          return 'Ya existe un almacén con ese código.';
        }
        return 'No fue posible guardar el almacén. Revise los datos e intente de nuevo.';
      })()
    : undefined;

  return (
    <>
      <Tarjeta
        titulo="Maestro de almacenes"
        subtitulo="El saldo se lleva por combinación de producto, lote y almacén"
        ajustada
        acciones={
          puedeEditar ? (
            <Boton
              variante="principal"
              tamano="pequeno"
              icono={<IconoMas />}
              onClick={abrirNuevo}
            >
              Crear almacén
            </Boton>
          ) : undefined
        }
      >
        {almacenes.status === 'pending' && (
          <div className="placeholder">Cargando los almacenes…</div>
        )}
        {almacenes.status === 'error' && (
          <div className="placeholder">No fue posible cargar los almacenes.</div>
        )}
        {almacenes.status === 'success' && (
          <Tabla
            columnas={columnas}
            filas={almacenes.data}
            claveFila={(a) => a.codigo}
            vacio="Aún no hay almacenes registrados."
          />
        )}
      </Tarjeta>

      <div style={{ marginTop: 18 }}>
        <Tarjeta titulo="Reglas por tipo de almacén" icono={<IconoAlmacen />} ajustada>
          <Tabla
            columnas={[
              {
                clave: 'tipo',
                encabezado: 'Tipo',
                celda: (r: { tipo: TipoAlmacen; comportamiento: string }) => (
                  <span className="t-strong">{ETIQUETA_TIPO_ALMACEN[r.tipo]}</span>
                ),
              },
              {
                clave: 'comportamiento',
                encabezado: 'Comportamiento',
                celda: (r: { tipo: TipoAlmacen; comportamiento: string }) => (
                  <span className="t-sec">{r.comportamiento}</span>
                ),
              },
            ]}
            filas={REGLAS_POR_TIPO}
            claveFila={(r) => r.tipo}
          />
        </Tarjeta>
      </div>

      <Modal
        abierto={abierto}
        alCambiar={setAbierto}
        titulo={editCodigo ? `Almacén ${editCodigo}` : 'Crear almacén'}
        icono={<IconoAlmacen />}
        pie={
          <>
            <Boton variante="secundaria" onClick={() => setAbierto(false)}>
              {soloLectura ? 'Cerrar' : 'Cancelar'}
            </Boton>
            {!soloLectura && (
              <Boton
                variante="principal"
                disabled={
                  form.codigo.trim() === '' ||
                  form.nombre.trim() === '' ||
                  guardar.isPending
                }
                onClick={() => guardar.mutate()}
              >
                Guardar almacén
              </Boton>
            )}
          </>
        }
      >
        <div className="grid g2">
          <Campo
            id="alm_codigo"
            etiqueta="Código"
            obligatorio
            soloLectura={soloLectura || editCodigo !== null}
            maxLength={2}
            inputMode="numeric"
            ayuda="Patrón de dos dígitos."
            value={form.codigo}
            onChange={(e) => setForm({ ...form, codigo: e.target.value })}
          />
          <Campo
            id="alm_nombre"
            etiqueta="Nombre"
            obligatorio
            soloLectura={soloLectura}
            value={form.nombre}
            onChange={(e) => setForm({ ...form, nombre: e.target.value })}
          />
          <CampoSeleccion
            id="alm_tipo"
            etiqueta="Tipo"
            obligatorio
            opciones={OPCIONES_TIPO_ALMACEN}
            disabled={soloLectura}
            value={form.tipo}
            onChange={(e) => setForm({ ...form, tipo: e.target.value as TipoAlmacen })}
          />
          <CampoSeleccion
            id="alm_responsable"
            etiqueta="Responsable"
            marcador="Sin designar"
            opciones={responsables.opciones}
            disabled={soloLectura}
            value={form.responsable_id}
            onChange={(e) => setForm({ ...form, responsable_id: e.target.value })}
          />
          {form.tipo === 'subalmacen_area' && (
            <CampoSeleccion
              id="alm_area"
              etiqueta="Área asociada"
              marcador="Sin asociar"
              opciones={opcionesArea}
              disabled={soloLectura}
              value={form.area_id}
              onChange={(e) => setForm({ ...form, area_id: e.target.value })}
            />
          )}
          <CampoSeleccion
            id="alm_estado"
            etiqueta="Estado"
            opciones={OPCIONES_ESTADO_ACTIVO}
            disabled={soloLectura}
            value={form.estado}
            onChange={(e) => setForm({ ...form, estado: e.target.value as EstadoActivo })}
          />
        </div>

        <div style={{ marginTop: 14 }}>
          <Aviso nivel="informacion" titulo={ETIQUETA_TIPO_ALMACEN[form.tipo]}>
            {REGLAS_POR_TIPO.find((r) => r.tipo === form.tipo)?.comportamiento}
          </Aviso>
        </div>

        {editCodigo !== null && form.tipo === 'subalmacen_area' && form.area_id && (
          <div className="hint" style={{ marginTop: 8 }}>
            Área asociada: {nombrePorArea.get(form.area_id) ?? '—'}
          </div>
        )}

        {errorGuardar && (
          <div style={{ marginTop: 14 }}>
            <Aviso nivel="error">{errorGuardar}</Aviso>
          </div>
        )}
      </Modal>
    </>
  );
}
