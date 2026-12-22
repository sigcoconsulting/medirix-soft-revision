import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarProveedores,
  crearProveedor,
  actualizarProveedor,
  type Proveedor,
  type DatosProveedor,
  type EstadoVigenciaProveedor,
} from '../../api/maestros';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla from '../../componentes/datos/Tabla';
import Modal from '../../componentes/comunicacion/Modal';
import Campo from '../../componentes/formulario/Campo';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import { IconoMas, IconoOjo, IconoDocumento } from '../../componentes/Iconos';
import {
  ChipVigenciaProveedor,
  OPCIONES_ESTADO_VIGENCIA,
  MiniTitulo,
  REJILLA_3,
} from './comunes';

// Pestana de proveedores (Paso 8, M03). Solo datos comerciales: la tabla proveedor excluye a
// proposito el representante legal, los contactos, los acuerdos comerciales, descuentos, cupos y
// plazos, para reducir la exposicion frente a la Ley 1581 de 2012 (migracion 0005). Esos campos no
// existen y no deben agregarse; la pantalla lo recuerda con la tarjeta "Datos que no se almacenan".
// Los proveedores no se borran (regla R5): su ciclo de vida se corrige cambiando el estado de
// vigencia. Solo los aprobados aparecen en los selectores de otras pantallas, recorte que hace la
// vista vw_proveedor_seleccionable en el servidor, no el navegador. La escritura la gobiernan las
// politicas proveedor_insercion y proveedor_actualizacion, que exigen el permiso maestros/editar.
//
// NOTA DE IMPLEMENTACION (2026-10-27, Paso 8 / M03). La maqueta 18 dibuja un asterisco de
// obligatoriedad sobre direccion, ciudad, telefono, correo y estado de vigencia. La tabla
// proveedor, en cambio, solo declara NOT NULL sobre razon_social, tipo_identificacion y
// numero_identificacion (migracion 0005); el resto admite nulo. Marcar esos campos como
// obligatorios en la interfaz seria una barrera falsa: bloquearia un guardado que la base aceptaria
// (CLAUDE.md, numeral 4 y 5). Por eso el asterisco se reserva aqui a los tres campos que la base
// exige de verdad. Si el propietario quiere que direccion, telefono o correo sean de veras
// obligatorios, hay que imponerlo con una restriccion en la base, no con el formulario. Decision
// propuesta por coherencia con el modelo de datos; sujeta a revision del propietario.

interface FormProveedor {
  razon_social: string;
  tipo_identificacion: string;
  numero_identificacion: string;
  digito_verificacion: string;
  direccion: string;
  ciudad: string;
  telefono: string;
  correo: string;
  estado_vigencia: EstadoVigenciaProveedor;
  es_interno: boolean;
}

const FORM_VACIO: FormProveedor = {
  razon_social: '',
  tipo_identificacion: '',
  numero_identificacion: '',
  digito_verificacion: '',
  direccion: '',
  ciudad: '',
  telefono: '',
  correo: '',
  estado_vigencia: 'en_evaluacion',
  es_interno: false,
};

function aFormulario(p: Proveedor): FormProveedor {
  return {
    razon_social: p.razon_social,
    tipo_identificacion: p.tipo_identificacion,
    numero_identificacion: p.numero_identificacion,
    digito_verificacion: p.digito_verificacion ?? '',
    direccion: p.direccion ?? '',
    ciudad: p.ciudad ?? '',
    telefono: p.telefono ?? '',
    correo: p.correo ?? '',
    estado_vigencia: p.estado_vigencia,
    es_interno: p.es_interno,
  };
}

// Una cadena en blanco en un campo anulable se guarda como nulo, no como texto vacio.
function limpiar(valor: string): string | null {
  const t = valor.trim();
  return t === '' ? null : t;
}

function aDatos(f: FormProveedor): DatosProveedor {
  return {
    razon_social: f.razon_social.trim(),
    tipo_identificacion: f.tipo_identificacion.trim(),
    numero_identificacion: f.numero_identificacion.trim(),
    digito_verificacion: limpiar(f.digito_verificacion),
    direccion: limpiar(f.direccion),
    ciudad: limpiar(f.ciudad),
    telefono: limpiar(f.telefono),
    correo: limpiar(f.correo),
    estado_vigencia: f.estado_vigencia,
    es_interno: f.es_interno,
  };
}

export default function PanelProveedores({ puedeEditar }: { puedeEditar: boolean }) {
  const clienteConsultas = useQueryClient();
  const proveedores = useQuery({
    queryKey: ['maestros-proveedores'],
    queryFn: listarProveedores,
  });

  const [abierto, setAbierto] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<FormProveedor>(FORM_VACIO);

  const guardar = useMutation({
    mutationFn: () =>
      editId ? actualizarProveedor(editId, aDatos(form)) : crearProveedor(aDatos(form)),
    onSuccess: () => {
      setAbierto(false);
      void clienteConsultas.invalidateQueries({ queryKey: ['maestros-proveedores'] });
      void clienteConsultas.invalidateQueries({
        queryKey: ['maestros-proveedores-selec'],
      });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
    },
  });

  function abrirNuevo() {
    setEditId(null);
    setForm(FORM_VACIO);
    guardar.reset();
    setAbierto(true);
  }

  function abrirExistente(p: Proveedor) {
    setEditId(p.id);
    setForm(aFormulario(p));
    guardar.reset();
    setAbierto(true);
  }

  const soloLectura = !puedeEditar;

  const columnas = [
    {
      clave: 'razon_social',
      encabezado: 'Razón social',
      celda: (p: Proveedor) => <span className="t-strong">{p.razon_social}</span>,
    },
    {
      clave: 'identificacion',
      encabezado: 'Identificación',
      celda: (p: Proveedor) => (
        <span className="t-mono">
          {p.tipo_identificacion} {p.numero_identificacion}
          {p.digito_verificacion ? `-${p.digito_verificacion}` : ''}
        </span>
      ),
    },
    {
      clave: 'ciudad',
      encabezado: 'Ciudad',
      celda: (p: Proveedor) => p.ciudad ?? <span className="t-sec">—</span>,
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (p: Proveedor) => (
        <ChipVigenciaProveedor estado={p.estado_vigencia} esInterno={p.es_interno} />
      ),
    },
    {
      clave: 'abrir',
      encabezado: '',
      centrar: true,
      celda: (p: Proveedor) => (
        <Boton
          variante="secundaria"
          tamano="pequeno"
          icono={<IconoOjo />}
          onClick={() => abrirExistente(p)}
        >
          Abrir
        </Boton>
      ),
    },
  ];

  const errorGuardar = guardar.isError
    ? (guardar.error as Error).message.includes('ux_proveedor_interno_unico') ||
      (guardar.error as Error).message.includes('23505')
      ? 'Ya existe un proveedor interno. Solo puede haber uno, el que representa a la propia IPS.'
      : 'No fue posible guardar el proveedor. Revise los datos e intente de nuevo.'
    : undefined;

  return (
    <>
      <Tarjeta
        titulo="Maestro de proveedores"
        subtitulo="Solo los aprobados y vigentes aparecen en los selectores"
        ajustada
        acciones={
          puedeEditar ? (
            <Boton
              variante="principal"
              tamano="pequeno"
              icono={<IconoMas />}
              onClick={abrirNuevo}
            >
              Crear proveedor
            </Boton>
          ) : undefined
        }
      >
        {proveedores.status === 'pending' && (
          <div className="placeholder">Cargando los proveedores…</div>
        )}
        {proveedores.status === 'error' && (
          <div className="placeholder">No fue posible cargar los proveedores.</div>
        )}
        {proveedores.status === 'success' && (
          <Tabla
            columnas={columnas}
            filas={proveedores.data}
            claveFila={(p) => p.id}
            vacio="Aún no hay proveedores registrados."
          />
        )}
      </Tarjeta>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1.4fr 1fr',
          gap: 18,
          alignItems: 'start',
          marginTop: 18,
        }}
      >
        <Tarjeta titulo="Datos que no se almacenan">
          <Aviso
            nivel="informacion"
            titulo="El sistema no almacena datos personales de proveedores"
          >
            Quedan deliberadamente excluidos del modelo el representante legal, los
            contactos autorizados, los acuerdos comerciales, descuentos, cupos de crédito
            y plazos de pago. La institución los maneja por fuera del sistema para reducir
            la exposición frente a la Ley 1581 de 2012.
          </Aviso>
          <div style={{ marginTop: 12 }}>
            <Campo
              id="prov_no_representante"
              etiqueta="Representante legal"
              soloLectura
              value="No se almacena en el sistema"
              readOnly
            />
            <Campo
              id="prov_no_acuerdos"
              etiqueta="Acuerdos comerciales"
              soloLectura
              value="No se almacenan en el sistema"
              readOnly
            />
          </div>
        </Tarjeta>

        <Tarjeta titulo="Ciclo de vida del proveedor" ajustada>
          <Tabla
            columnas={[
              {
                clave: 'estado',
                encabezado: 'Estado',
                celda: (f: { estado: EstadoVigenciaProveedor; detalle: string }) => (
                  <ChipVigenciaProveedor estado={f.estado} esInterno={false} />
                ),
              },
              {
                clave: 'detalle',
                encabezado: 'Significado',
                celda: (f: { estado: EstadoVigenciaProveedor; detalle: string }) => (
                  <span className="t-sec">{f.detalle}</span>
                ),
              },
            ]}
            filas={[
              {
                estado: 'en_evaluacion' as const,
                detalle: 'Documentación en revisión, no aparece en selectores.',
              },
              {
                estado: 'aprobado' as const,
                detalle: 'Habilitado para órdenes de pedido y recepción.',
              },
              {
                estado: 'suspendido' as const,
                detalle: 'Bloqueado temporalmente, conserva historial.',
              },
              {
                estado: 'inactivo' as const,
                detalle: 'Retirado, conserva historial y trazabilidad.',
              },
            ]}
            claveFila={(f) => f.estado}
          />
        </Tarjeta>
      </div>

      <Modal
        abierto={abierto}
        alCambiar={setAbierto}
        titulo={editId ? 'Ficha del proveedor' : 'Crear proveedor'}
        icono={<IconoDocumento />}
        descripcion={form.razon_social || undefined}
        pie={
          <>
            <Boton variante="secundaria" onClick={() => setAbierto(false)}>
              {soloLectura ? 'Cerrar' : 'Cancelar'}
            </Boton>
            {!soloLectura && (
              <Boton
                variante="principal"
                disabled={
                  form.razon_social.trim() === '' ||
                  form.tipo_identificacion.trim() === '' ||
                  form.numero_identificacion.trim() === '' ||
                  guardar.isPending
                }
                onClick={() => guardar.mutate()}
              >
                Guardar
              </Boton>
            )}
          </>
        }
      >
        <MiniTitulo>Campos obligatorios</MiniTitulo>
        <div style={REJILLA_3}>
          <Campo
            id="prov_razon_social"
            etiqueta="Razón social"
            obligatorio
            soloLectura={soloLectura}
            value={form.razon_social}
            onChange={(e) => setForm({ ...form, razon_social: e.target.value })}
          />
          <Campo
            id="prov_tipo_identificacion"
            etiqueta="Tipo de identificación"
            obligatorio
            soloLectura={soloLectura}
            ayuda="Por ejemplo NIT, cédula de ciudadanía o de extranjería."
            value={form.tipo_identificacion}
            onChange={(e) => setForm({ ...form, tipo_identificacion: e.target.value })}
          />
          <Campo
            id="prov_numero_identificacion"
            etiqueta="Número de identificación"
            obligatorio
            soloLectura={soloLectura}
            value={form.numero_identificacion}
            onChange={(e) => setForm({ ...form, numero_identificacion: e.target.value })}
          />
          <Campo
            id="prov_digito_verificacion"
            etiqueta="Dígito de verificación"
            soloLectura={soloLectura}
            value={form.digito_verificacion}
            onChange={(e) => setForm({ ...form, digito_verificacion: e.target.value })}
          />
          <Campo
            id="prov_direccion"
            etiqueta="Dirección"
            soloLectura={soloLectura}
            value={form.direccion}
            onChange={(e) => setForm({ ...form, direccion: e.target.value })}
          />
          <Campo
            id="prov_ciudad"
            etiqueta="Ciudad"
            soloLectura={soloLectura}
            value={form.ciudad}
            onChange={(e) => setForm({ ...form, ciudad: e.target.value })}
          />
          <Campo
            id="prov_telefono"
            etiqueta="Teléfono"
            soloLectura={soloLectura}
            value={form.telefono}
            onChange={(e) => setForm({ ...form, telefono: e.target.value })}
          />
          <Campo
            id="prov_correo"
            etiqueta="Correo electrónico"
            type="email"
            soloLectura={soloLectura}
            value={form.correo}
            onChange={(e) => setForm({ ...form, correo: e.target.value })}
          />
          <CampoSeleccion
            id="prov_estado_vigencia"
            etiqueta="Estado de vigencia"
            obligatorio
            opciones={OPCIONES_ESTADO_VIGENCIA}
            disabled={soloLectura}
            value={form.estado_vigencia}
            onChange={(e) =>
              setForm({
                ...form,
                estado_vigencia: e.target.value as EstadoVigenciaProveedor,
              })
            }
          />
        </div>

        {!soloLectura && !editId && (
          <div style={{ marginTop: 14 }}>
            <label
              style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}
            >
              <input
                type="checkbox"
                checked={form.es_interno}
                onChange={(e) => setForm({ ...form, es_interno: e.target.checked })}
              />
              Proveedor interno: representa a la propia IPS para el inventario inicial.
              Solo puede existir uno.
            </label>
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
