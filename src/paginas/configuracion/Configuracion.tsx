import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSesion } from '../../contexto/SesionContexto';
import {
  obtenerConfiguracion,
  guardarIdentidad,
  guardarSigla,
  subirLogotipo,
  listarVersionesLogotipo,
  obtenerContenidoLogotipo,
  listarParametros,
  fijarParametro,
  obtenerConsecutivos,
  listarCandidatosFirmantes,
  guardarDesignacionFirmantes,
  type DatosIdentidad,
  type ParametroEditable,
  type VersionLogotipo,
  type FilaConsecutivo,
  type CandidatoFirmante,
} from '../../api/configuracion';
import {
  validarLogotipo,
  type MetadatosLogotipo,
  type ProblemaLogotipo,
  ANCHO_MINIMO_LOGOTIPO,
} from '../../dominio/logotipo';
import { META_SEMAFORO, type EstadoVencimiento } from '../../dominio/semaforo';
import { formatearFechaHora } from '../../dominio/fechas';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Pestanas from '../../componentes/superficies/Pestanas';
import Campo from '../../componentes/formulario/Campo';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Modal from '../../componentes/comunicacion/Modal';
import Chip from '../../componentes/comunicacion/Chip';
import {
  IconoConfiguracion,
  IconoAlmacen,
  IconoVencidos,
  IconoDocumento,
  IconoInfo,
  IconoActa,
  IconoOjo,
} from '../../componentes/Iconos';

// Pantalla de configuracion institucional (Paso 7, M02). Reproduce diseno/maqueta/21_configuracion.html
// en cinco pestanas: identidad, semaforizacion, consecutivos, parametros de operacion, y documentos
// y pie de pagina. Todo lo que se escribe pasa por las politicas de la base: solo el
// superadministrador puede guardar, y si otro rol lo intentara la base lo rechazaria. Los botones
// de guardar son comodidad; la barrera real vive en la base (CLAUDE.md, numeral 4).

// Resultado de leer un archivo de logotipo en el navegador: el data URL para mostrarlo, el
// contenido en base64 para guardarlo, y los metadatos medidos para validarlo.
interface SeleccionLogotipo {
  dataUrl: string;
  contenido: string;
  tipoMime: string;
  nombre: string;
  bytes: number;
  meta: MetadatosLogotipo;
}

// Mide ancho, alto y transparencia de un PNG dibujandolo en un lienzo. La transparencia se detecta
// buscando algun pixel con canal alfa por debajo de 255. Si el lienzo no esta disponible, la
// transparencia queda indeterminada (null) y no se juzga.
function medirPng(
  dataUrl: string,
): Promise<{ ancho: number; alto: number; transparente: boolean | null }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let transparente: boolean | null = null;
      try {
        const lienzo = document.createElement('canvas');
        lienzo.width = img.naturalWidth;
        lienzo.height = img.naturalHeight;
        const ctx = lienzo.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          const datos = ctx.getImageData(0, 0, lienzo.width, lienzo.height).data;
          transparente = false;
          for (let i = 3; i < datos.length; i += 4) {
            if ((datos[i] ?? 255) < 255) {
              transparente = true;
              break;
            }
          }
        }
      } catch {
        transparente = null;
      }
      resolve({ ancho: img.naturalWidth, alto: img.naturalHeight, transparente });
    };
    img.onerror = () => resolve({ ancho: 0, alto: 0, transparente: null });
    img.src = dataUrl;
  });
}

async function leerLogotipo(file: File): Promise<SeleccionLogotipo> {
  const dataUrl = await new Promise<string>((resolver, rechazar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(lector.result as string);
    lector.onerror = () => rechazar(new Error('No se pudo leer el archivo.'));
    lector.readAsDataURL(file);
  });
  const coma = dataUrl.indexOf(',');
  const contenido = coma >= 0 ? dataUrl.slice(coma + 1) : '';
  const tipoMime = file.type || dataUrl.slice(5, coma).split(';')[0] || '';
  let ancho: number | null = null;
  let alto: number | null = null;
  let transparente: boolean | null = null;
  if (tipoMime === 'image/png') {
    const medida = await medirPng(dataUrl);
    ancho = medida.ancho;
    alto = medida.alto;
    transparente = medida.transparente;
  }
  const meta: MetadatosLogotipo = {
    tipoMime,
    longitudBase64: contenido.length,
    ancho,
    alto,
    transparente,
  };
  return { dataUrl, contenido, tipoMime, nombre: file.name, bytes: file.size, meta };
}

export default function Configuracion() {
  const { perfil } = useSesion();
  const esSuper = perfil?.esSuperadministrador ?? false;

  const pestanas = [
    {
      valor: 'identidad',
      etiqueta: 'Identidad institucional',
      contenido: <PanelIdentidad esSuper={esSuper} />,
    },
    {
      valor: 'semaforo',
      etiqueta: 'Semaforización',
      contenido: <PanelSemaforo esSuper={esSuper} />,
    },
    {
      valor: 'consecutivos',
      etiqueta: 'Consecutivos',
      contenido: <PanelConsecutivos />,
    },
    {
      valor: 'operacion',
      etiqueta: 'Parámetros de operación',
      contenido: <PanelOperacion esSuper={esSuper} />,
    },
    {
      valor: 'documentos',
      etiqueta: 'Documentos y pie de página',
      contenido: <PanelDocumentos esSuper={esSuper} />,
    },
  ];

  return (
    <Pagina
      titulo="Configuración institucional"
      descripcion="Parámetros del despliegue. Habilitar una instalación nueva para otro cliente no requiere modificar el código fuente: todo lo de esta pantalla es parametrizable y lo guarda la base de datos."
    >
      {!esSuper && (
        <Aviso nivel="informacion" titulo="Consulta sin edición">
          Esta pantalla es de solo lectura para su rol. La escritura de la configuración
          la reservan las políticas de la base al superadministrador.
        </Aviso>
      )}
      <Pestanas pestanas={pestanas} valorInicial="identidad" />
    </Pagina>
  );
}

// ===================================================================================
// Pestana 1: identidad institucional y logotipo
// ===================================================================================
interface FormIdentidad {
  razon_social: string;
  tipo_identificacion: string;
  numero_identificacion: string;
  direccion: string;
  ciudad: string;
  telefono: string;
  correo: string;
}

const IDENTIDAD_VACIA: FormIdentidad = {
  razon_social: '',
  tipo_identificacion: '',
  numero_identificacion: '',
  direccion: '',
  ciudad: '',
  telefono: '',
  correo: '',
};

function PanelIdentidad({ esSuper }: { esSuper: boolean }) {
  const clienteConsultas = useQueryClient();
  const config = useQuery({ queryKey: ['configuracion'], queryFn: obtenerConfiguracion });

  const [form, setForm] = useState<FormIdentidad>(IDENTIDAD_VACIA);

  useEffect(() => {
    const d = config.data;
    if (d) {
      setForm({
        razon_social: d.razon_social ?? '',
        tipo_identificacion: d.tipo_identificacion ?? '',
        numero_identificacion: d.numero_identificacion ?? '',
        direccion: d.direccion ?? '',
        ciudad: d.ciudad ?? '',
        telefono: d.telefono ?? '',
        correo: d.correo ?? '',
      });
    }
  }, [config.data]);

  const guardar = useMutation({
    mutationFn: () => {
      const datos: DatosIdentidad = {
        razon_social: form.razon_social.trim(),
        tipo_identificacion: form.tipo_identificacion.trim(),
        numero_identificacion: form.numero_identificacion.trim(),
        direccion: form.direccion.trim() || null,
        ciudad: form.ciudad.trim() || null,
        telefono: form.telefono.trim() || null,
        correo: form.correo.trim() || null,
      };
      return guardarIdentidad(datos);
    },
    onSuccess: () => {
      void clienteConsultas.invalidateQueries({ queryKey: ['configuracion'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
    },
  });

  const cambiar =
    (campo: keyof FormIdentidad) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [campo]: e.target.value }));

  const completoObligatorio =
    form.razon_social.trim() !== '' &&
    form.tipo_identificacion.trim() !== '' &&
    form.numero_identificacion.trim() !== '';

  return (
    <div
      className="grid"
      style={{ gridTemplateColumns: '1.4fr 1fr', gap: 18, alignItems: 'start' }}
    >
      <Tarjeta
        titulo="Datos de la institución cliente"
        icono={<IconoAlmacen />}
        subtitulo="Se imprimen en encabezados de actas y reportes"
      >
        {config.status === 'pending' && (
          <div className="placeholder">Cargando la configuración…</div>
        )}
        {config.status === 'error' && (
          <div className="placeholder">No fue posible cargar la configuración.</div>
        )}
        {config.status === 'success' && (
          <>
            <div className="grid g2">
              <Campo
                id="razon_social"
                etiqueta="Razón social"
                obligatorio
                value={form.razon_social}
                onChange={cambiar('razon_social')}
                readOnly={!esSuper}
                soloLectura={!esSuper}
              />
              <Campo
                id="tipo_identificacion"
                etiqueta="Tipo de identificación"
                obligatorio
                ayuda="Por ejemplo NIT o cédula."
                value={form.tipo_identificacion}
                onChange={cambiar('tipo_identificacion')}
                readOnly={!esSuper}
                soloLectura={!esSuper}
              />
              <Campo
                id="numero_identificacion"
                etiqueta="Número de identificación"
                obligatorio
                value={form.numero_identificacion}
                onChange={cambiar('numero_identificacion')}
                readOnly={!esSuper}
                soloLectura={!esSuper}
              />
              <Campo
                id="direccion"
                etiqueta="Dirección"
                value={form.direccion}
                onChange={cambiar('direccion')}
                readOnly={!esSuper}
                soloLectura={!esSuper}
              />
              <Campo
                id="ciudad"
                etiqueta="Ciudad"
                value={form.ciudad}
                onChange={cambiar('ciudad')}
                readOnly={!esSuper}
                soloLectura={!esSuper}
              />
              <Campo
                id="telefono"
                etiqueta="Teléfono"
                value={form.telefono}
                onChange={cambiar('telefono')}
                readOnly={!esSuper}
                soloLectura={!esSuper}
              />
              <Campo
                id="correo"
                etiqueta="Correo electrónico"
                type="email"
                value={form.correo}
                onChange={cambiar('correo')}
                readOnly={!esSuper}
                soloLectura={!esSuper}
              />
            </div>

            {guardar.isError && (
              <div style={{ marginTop: 14 }}>
                <Aviso nivel="error" titulo="No fue posible guardar la identidad">
                  La base de datos rechazó la escritura. Solo el superadministrador puede
                  modificar la configuración institucional.
                </Aviso>
              </div>
            )}
            {guardar.isSuccess && !guardar.isPending && (
              <div style={{ marginTop: 14 }}>
                <Aviso nivel="exito" titulo="Identidad guardada">
                  Los datos se registraron y aparecerán en los encabezados de los
                  documentos impresos.
                </Aviso>
              </div>
            )}

            {esSuper && (
              <div style={{ marginTop: 16, display: 'flex', justifyContent: 'flex-end' }}>
                <Boton
                  variante="principal"
                  disabled={!completoObligatorio || guardar.isPending}
                  onClick={() => guardar.mutate()}
                >
                  Guardar identidad
                </Boton>
              </div>
            )}

            <div
              style={{
                height: 1,
                background: 'var(--borde)',
                margin: '20px 0',
              }}
            />
            <SeccionLogotipo
              esSuper={esSuper}
              logotipoVersionId={config.data?.logotipo_version_id ?? null}
              identidadGuardada={config.data !== null}
            />
          </>
        )}
      </Tarjeta>

      <Tarjeta titulo="Etiqueta blanca" icono={<IconoConfiguracion />}>
        <Aviso nivel="informacion" titulo="Codificación documental diferida">
          El código del formato, del tipo MDM-FO, varía en cada cliente. En el MVP se
          omite y el pie de página queda preparado para parametrizarse después.
        </Aviso>
        <p className="t-sec" style={{ marginTop: 14, fontSize: 12.5, lineHeight: 1.6 }}>
          La interfaz conserva la identidad MEDIRIX Soft. La identidad del cliente aparece
          únicamente en los documentos impresos. Habilitar un despliegue nuevo no requiere
          modificar el código fuente.
        </p>
      </Tarjeta>
    </div>
  );
}

function SeccionLogotipo({
  esSuper,
  logotipoVersionId,
  identidadGuardada,
}: {
  esSuper: boolean;
  logotipoVersionId: number | null;
  identidadGuardada: boolean;
}) {
  const clienteConsultas = useQueryClient();
  const refArchivo = useRef<HTMLInputElement>(null);
  const [seleccion, setSeleccion] = useState<SeleccionLogotipo | null>(null);
  const [problemas, setProblemas] = useState<ProblemaLogotipo[]>([]);
  const [errorLectura, setErrorLectura] = useState<string | null>(null);
  const [historialAbierto, setHistorialAbierto] = useState(false);

  // Contenido del logotipo vigente, para mostrarlo. Solo se pide si hay una version apuntada.
  const vigente = useQuery({
    queryKey: ['logotipo-vigente', logotipoVersionId],
    queryFn: () => obtenerContenidoLogotipo(logotipoVersionId as number),
    enabled: logotipoVersionId !== null,
  });

  const registrar = useMutation({
    mutationFn: () => {
      if (!seleccion) throw new Error('No hay un archivo seleccionado.');
      return subirLogotipo({
        contenido: seleccion.contenido,
        tipo_mime: seleccion.tipoMime,
        bytes: seleccion.bytes,
        ancho: seleccion.meta.ancho,
        alto: seleccion.meta.alto,
        nombre_archivo: seleccion.nombre,
      });
    },
    onSuccess: () => {
      setSeleccion(null);
      setProblemas([]);
      void clienteConsultas.invalidateQueries({ queryKey: ['configuracion'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['logotipo-versiones'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
    },
  });

  const alElegir = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorLectura(null);
    setProblemas([]);
    setSeleccion(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const leido = await leerLogotipo(file);
      setSeleccion(leido);
      setProblemas(validarLogotipo(leido.meta));
    } catch (err) {
      setErrorLectura(err instanceof Error ? err.message : 'No se pudo leer el archivo.');
    }
  };

  const apto = seleccion !== null && problemas.length === 0;
  const urlVista = seleccion?.dataUrl
    ? seleccion.dataUrl
    : vigente.data
      ? `data:${vigente.data.tipo_mime};base64,${vigente.data.contenido}`
      : null;

  return (
    <div>
      <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 10 }}>
        Logotipo institucional
      </div>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
        <div
          style={{
            width: 190,
            height: 96,
            border: '1.5px dashed var(--borde-fuerte)',
            borderRadius: 7,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#FAFBFC',
            overflow: 'hidden',
          }}
        >
          {urlVista ? (
            <img
              src={urlVista}
              alt="Logotipo institucional"
              style={{ maxWidth: '100%', maxHeight: '100%' }}
            />
          ) : (
            <span
              style={{
                fontSize: 11.5,
                color: 'var(--txt-sec)',
                textAlign: 'center',
                lineHeight: 1.5,
              }}
            >
              Sin logotipo
              <br />
              cargado
            </span>
          )}
        </div>
        <div style={{ flex: 1 }}>
          <div className="t-sec" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
            Formato admitido PNG con fondo transparente, ancho mínimo de{' '}
            {ANCHO_MINIMO_LOGOTIPO} píxeles. La base verifica formato y tamaño; la
            pantalla además comprueba el ancho y la transparencia, y conserva el historial
            de versiones.
          </div>
          {esSuper && (
            <div style={{ display: 'flex', gap: 9, marginTop: 12 }}>
              <input
                ref={refArchivo}
                type="file"
                accept="image/png"
                style={{ display: 'none' }}
                onChange={alElegir}
              />
              <Boton
                variante="secundaria"
                disabled={!identidadGuardada}
                onClick={() => refArchivo.current?.click()}
              >
                Seleccionar logotipo
              </Boton>
              <Boton
                variante="secundaria"
                icono={<IconoOjo />}
                onClick={() => setHistorialAbierto(true)}
              >
                Ver historial de versiones
              </Boton>
            </div>
          )}
          {!identidadGuardada && esSuper && (
            <div className="hint" style={{ marginTop: 8 }}>
              Guarde primero la identidad para poder registrar el logotipo.
            </div>
          )}
        </div>
      </div>

      {errorLectura && (
        <div style={{ marginTop: 14 }}>
          <Aviso nivel="error" titulo="No fue posible leer el archivo">
            {errorLectura}
          </Aviso>
        </div>
      )}

      {seleccion && problemas.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <Aviso nivel="advertencia" titulo="El logotipo no cumple los requisitos">
            No se registrará hasta corregir lo siguiente:
            <ul style={{ margin: '8px 0 0', paddingLeft: 18 }}>
              {problemas.map((p) => (
                <li key={p.requisito}>
                  {p.mensaje}{' '}
                  <span className="t-sec">
                    ({p.gravedad === 'barrera' ? 'integridad' : 'calidad'})
                  </span>
                </li>
              ))}
            </ul>
          </Aviso>
        </div>
      )}

      {seleccion && problemas.length === 0 && (
        <div style={{ marginTop: 14 }}>
          <Aviso nivel="exito" titulo="Logotipo apto">
            {seleccion.nombre}
            {seleccion.meta.ancho
              ? ` · ${seleccion.meta.ancho} × ${seleccion.meta.alto} px`
              : ' · vectorial'}
            . Puede registrar la nueva versión.
          </Aviso>
        </div>
      )}

      {registrar.isError && (
        <div style={{ marginTop: 14 }}>
          <Aviso nivel="error" titulo="No fue posible registrar el logotipo">
            La base de datos rechazó la imagen. Verifique que sea un PNG dentro del tamaño
            permitido; solo el superadministrador puede cargarlo.
          </Aviso>
        </div>
      )}

      {esSuper && seleccion && (
        <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
          <Boton
            variante="principal"
            disabled={!apto || registrar.isPending}
            onClick={() => registrar.mutate()}
          >
            Registrar versión del logotipo
          </Boton>
        </div>
      )}

      <ModalHistorialLogotipo
        abierto={historialAbierto}
        alCambiar={setHistorialAbierto}
        vigenteId={logotipoVersionId}
      />
    </div>
  );
}

function ModalHistorialLogotipo({
  abierto,
  alCambiar,
  vigenteId,
}: {
  abierto: boolean;
  alCambiar: (abierto: boolean) => void;
  vigenteId: number | null;
}) {
  const versiones = useQuery({
    queryKey: ['logotipo-versiones'],
    queryFn: listarVersionesLogotipo,
    enabled: abierto,
  });

  return (
    <Modal
      abierto={abierto}
      alCambiar={alCambiar}
      titulo="Historial de versiones del logotipo"
      icono={<IconoOjo />}
      pie={
        <Boton variante="secundaria" onClick={() => alCambiar(false)}>
          Cerrar
        </Boton>
      }
    >
      {versiones.status === 'pending' && (
        <div className="placeholder">Cargando el historial…</div>
      )}
      {versiones.status === 'error' && (
        <div className="placeholder">No fue posible cargar el historial.</div>
      )}
      {versiones.status === 'success' &&
        (versiones.data.length === 0 ? (
          <div className="placeholder">Aún no se ha cargado ningún logotipo.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Archivo</th>
                <th style={{ width: 110 }}>Formato</th>
                <th style={{ width: 120 }}>Tamaño</th>
                <th style={{ width: 170 }}>Cargado</th>
                <th style={{ width: 90 }}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {versiones.data.map((v: VersionLogotipo) => (
                <tr key={v.id}>
                  <td className="t-strong">{v.nombre_archivo ?? `Versión ${v.id}`}</td>
                  <td className="t-sec">
                    {v.tipo_mime === 'image/png' ? 'PNG' : 'SVG'}
                    {v.ancho ? ` · ${v.ancho}×${v.alto}` : ''}
                  </td>
                  <td className="t-sec t-mono">
                    {v.bytes ? `${Math.round(v.bytes / 1024)} KB` : '—'}
                  </td>
                  <td className="t-mono t-sec">{formatearFechaHora(v.cargado_en)}</td>
                  <td>
                    {v.id === vigenteId ? (
                      <Chip color="verde">Vigente</Chip>
                    ) : (
                      <Chip color="gris">Anterior</Chip>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
    </Modal>
  );
}

// ===================================================================================
// Pestana 2: semaforizacion
// ===================================================================================
const ORDEN_ESTADOS: EstadoVencimiento[] = [
  'vigente',
  'alerta',
  'critico',
  'vencido',
  'sin-vencimiento',
];

const COMPORTAMIENTO_ESTADO: Record<EstadoVencimiento, string> = {
  vigente: 'Disponible para despacho.',
  alerta: 'Disponible, se prioriza en el despacho.',
  critico: 'Disponible, aparece en las alertas accionables.',
  vencido:
    'Bloqueo automático de dispensación, distribución y administración (regla innegociable).',
  'sin-vencimiento': 'No participa de la escala; se controla por vida útil.',
};

function PanelSemaforo({ esSuper }: { esSuper: boolean }) {
  const parametros = useQuery({
    queryKey: ['configuracion-parametros'],
    queryFn: listarParametros,
  });

  const mapa = useMemo(() => mapaParametros(parametros.data), [parametros.data]);
  const verde = mapa['semaforo_verde_meses']?.valor ?? '6';
  const amarillo = mapa['semaforo_amarillo_meses']?.valor ?? '3';

  // El criterio se redacta a partir de los umbrales vigentes (verde y amarillo), no con límites
  // escritos a mano, para que coincida exactamente con calcularSemaforo y se ajuste solo si los
  // umbrales cambian. La frontera inferior es la delicada: el lote que vence justo en el umbral
  // amarillo pertenece al estado más urgente (crítico), no a alerta; y el que vence justo en el
  // umbral verde pertenece a alerta, no a vigente. El texto nombra de forma explícita esos límites
  // exactos para que no quede ambigüedad sobre dónde cae cada caso de borde.
  const criterio: Record<EstadoVencimiento, string> = {
    vigente: `Más de ${verde} meses para el vencimiento.`,
    alerta: `Más de ${amarillo} meses y hasta ${verde}, incluidos los ${verde} meses exactos.`,
    critico: `${amarillo} meses o menos para el vencimiento, incluidos los ${amarillo} meses exactos, sin estar aún vencido.`,
    vencido: 'Producto vencido.',
    'sin-vencimiento': 'Categoría insumo, sin fecha de vencimiento.',
  };

  return (
    <Tarjeta
      titulo="Semaforización de vencimientos"
      icono={<IconoVencidos />}
      subtitulo="Ajustable sin modificar el código"
    >
      {parametros.status === 'pending' && (
        <div className="placeholder">Cargando los parámetros…</div>
      )}
      {parametros.status === 'error' && (
        <div className="placeholder">No fue posible cargar los parámetros.</div>
      )}
      {parametros.status === 'success' && (
        <>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            <EditorParametro
              clave="semaforo_verde_meses"
              etiqueta="Umbral verde, en meses"
              ayuda="Por encima de este plazo el lote está vigente."
              valorActual={verde}
              tipo="entero"
              esSuper={esSuper}
            />
            <EditorParametro
              clave="semaforo_amarillo_meses"
              etiqueta="Umbral amarillo, en meses"
              ayuda="Por debajo de este plazo el lote es crítico. En el límite exacto cae en el estado más urgente."
              valorActual={amarillo}
              tipo="entero"
              esSuper={esSuper}
            />
            <EditorParametro
              clave="dias_anticipacion_alerta"
              etiqueta="Días de anticipación de alerta"
              ayuda="Días antes del vencimiento para generar una alerta."
              valorActual={mapa['dias_anticipacion_alerta']?.valor ?? '30'}
              tipo="entero"
              esSuper={esSuper}
            />
          </div>

          <div style={{ height: 1, background: 'var(--borde)', margin: '18px 0' }} />

          <table style={{ border: '1px solid var(--borde)' }}>
            <thead>
              <tr>
                <th style={{ width: 170 }}>Estado</th>
                <th style={{ width: 280 }}>Criterio</th>
                <th>Comportamiento del sistema</th>
              </tr>
            </thead>
            <tbody>
              {ORDEN_ESTADOS.map((estado) => (
                <tr key={estado}>
                  <td>
                    <Chip color={META_SEMAFORO[estado].color}>
                      {META_SEMAFORO[estado].etiqueta}
                    </Chip>
                  </td>
                  <td className="t-sec">{criterio[estado]}</td>
                  <td className="t-sec">{COMPORTAMIENTO_ESTADO[estado]}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ marginTop: 14 }}>
            <Aviso
              nivel="informacion"
              titulo="El estado nunca se comunica solo con color"
            >
              Cada estado se acompaña siempre de texto e icono, de modo que sea legible
              para personas con dificultad en la percepción del color.
            </Aviso>
          </div>
        </>
      )}
    </Tarjeta>
  );
}

// ===================================================================================
// Pestana 3: consecutivos
// ===================================================================================
const ETIQUETA_CONSECUTIVO: Record<string, string> = {
  recepcion: 'Acta de recepción',
  orden_pedido: 'Orden de pedido',
  acta_entrega: 'Acta de entrega',
  traslado: 'Traslado',
  solicitud_baja: 'Solicitud de baja',
  solicitud_ajuste: 'Solicitud de ajuste',
  baja: 'Baja ejecutada',
  ajuste: 'Ajuste ejecutado',
  toma_inventario: 'Toma de inventario',
  anulacion: 'Anulación',
};

function PanelConsecutivos() {
  const consecutivos = useQuery({
    queryKey: ['consecutivos'],
    queryFn: obtenerConsecutivos,
  });

  return (
    <Tarjeta titulo="Consecutivos por tipo de documento" icono={<IconoActa />} ajustada>
      <div className="card-b">
        <Aviso nivel="informacion" titulo="Esta pantalla no asigna números">
          Muestra el último consecutivo emitido este año y cómo se vería el próximo, sin
          consumir numeración. El número real lo asigna la función de la base dentro de la
          transacción que graba cada documento. Todas las series reinician en 000001 el 1
          de enero.
        </Aviso>
      </div>
      {consecutivos.status === 'pending' && (
        <div className="placeholder">Cargando los consecutivos…</div>
      )}
      {consecutivos.status === 'error' && (
        <div className="placeholder">No fue posible cargar los consecutivos.</div>
      )}
      {consecutivos.status === 'success' && (
        <table>
          <thead>
            <tr>
              <th>Documento</th>
              <th style={{ width: 210 }}>Estructura</th>
              <th style={{ width: 170 }}>Último asignado</th>
              <th style={{ width: 190 }}>Próximo</th>
              <th style={{ width: 110 }}>Reinicio</th>
            </tr>
          </thead>
          <tbody>
            {consecutivos.data.map((fila: FilaConsecutivo) => (
              <tr key={fila.tipo}>
                <td className="t-strong">
                  {ETIQUETA_CONSECUTIVO[fila.tipo] ?? fila.tipo}
                </td>
                <td className="t-mono">{fila.formato}</td>
                <td className="t-mono t-sec">
                  {fila.ultimo_numero === null
                    ? 'Ninguno aún'
                    : fila.proximo.replace(/\d{6}$/, pad6(fila.ultimo_numero))}
                </td>
                <td className="t-mono">{fila.proximo}</td>
                <td className="t-sec">1 de enero</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Tarjeta>
  );
}

function pad6(n: number): string {
  return String(n).padStart(6, '0');
}

// ===================================================================================
// Pestana 4: parametros de operacion
// ===================================================================================
function PanelOperacion({ esSuper }: { esSuper: boolean }) {
  const parametros = useQuery({
    queryKey: ['configuracion-parametros'],
    queryFn: listarParametros,
  });
  const mapa = useMemo(() => mapaParametros(parametros.data), [parametros.data]);

  return (
    <div
      className="grid"
      style={{ gridTemplateColumns: '1fr 1fr', gap: 18, alignItems: 'start' }}
    >
      <Tarjeta titulo="Parámetros de operación" icono={<IconoConfiguracion />}>
        {parametros.status === 'pending' && (
          <div className="placeholder">Cargando los parámetros…</div>
        )}
        {parametros.status === 'error' && (
          <div className="placeholder">No fue posible cargar los parámetros.</div>
        )}
        {parametros.status === 'success' && (
          <div className="grid g2">
            <EditorSigla
              valorActual={mapa['sigla_institucional']?.valor ?? 'LV'}
              esSuper={esSuper}
            />
            <EditorZonaHoraria
              valorActual={mapa['zona_horaria']?.valor ?? 'America/Bogota'}
              esSuper={esSuper}
            />
            <EditorParametro
              clave="plazo_anulacion_dias"
              etiqueta="Plazo máximo para anular, en días"
              ayuda="Días calendario para anular un documento cerrado."
              valorActual={mapa['plazo_anulacion_dias']?.valor ?? '30'}
              tipo="entero"
              esSuper={esSuper}
            />
            <EditorParametro
              clave="dias_inventario_inmovilizado"
              etiqueta="Inventario inmovilizado, en días sin salidas"
              valorActual={mapa['dias_inventario_inmovilizado']?.valor ?? '90'}
              tipo="entero"
              esSuper={esSuper}
            />
            <EditorParametro
              clave="dias_alerta_sin_exportar"
              etiqueta="Días sin exportar antes de alertar"
              valorActual={mapa['dias_alerta_sin_exportar']?.valor ?? '7'}
              tipo="entero"
              esSuper={esSuper}
            />
            <EditorParametro
              clave="minutos_bloqueo_sesion"
              etiqueta="Bloqueo de sesión por inactividad, en minutos"
              ayuda="Rige de inmediato tras guardar, sin cerrar sesión."
              valorActual={mapa['minutos_bloqueo_sesion']?.valor ?? '15'}
              tipo="entero"
              esSuper={esSuper}
            />
            <EditorParametro
              clave="longitud_minima_motivo"
              etiqueta="Caracteres mínimos del motivo de una solicitud"
              valorActual={mapa['longitud_minima_motivo']?.valor ?? '120'}
              tipo="entero"
              esSuper={esSuper}
            />
          </div>
        )}
      </Tarjeta>

      <Tarjeta titulo="Reglas fijas de operación" icono={<IconoInfo />}>
        <p
          className="t-sec"
          style={{ fontSize: 12.5, lineHeight: 1.6, marginBottom: 14 }}
        >
          Estas condiciones no son parámetros: son reglas innegociables impuestas en la
          base y se muestran solo para dejar constancia. No se pueden desactivar desde la
          interfaz.
        </p>
        <Campo
          id="exigir_factura"
          etiqueta="Exigir factura en recepción"
          value="Sí, obligatoria (regla innegociable)"
          soloLectura
          readOnly
        />
        <Campo
          id="criterio_despacho"
          etiqueta="Criterio de despacho"
          value="Primero en vencer, primero en salir"
          soloLectura
          readOnly
        />
        <Campo
          id="saldos_negativos"
          etiqueta="Saldos negativos"
          value="No permitidos bajo ninguna operación"
          soloLectura
          readOnly
        />
      </Tarjeta>
    </div>
  );
}

// ===================================================================================
// Pestana 5: documentos y pie de pagina
// ===================================================================================
function PanelDocumentos({ esSuper }: { esSuper: boolean }) {
  return (
    <>
      <PanelVistaPreviaDocumentos />
      <PanelFirmantesActa esSuper={esSuper} />
    </>
  );
}

// ===================================================================================
// Designacion de los firmantes del acta de recepcion (Paso 16, decision D1)
// ===================================================================================
// POR QUE ESTA DESIGNACION EXISTE. El acta de recepcion imprime tres bloques de firma, y de cada
// uno el nombre y el cargo del maestro de usuarios. El auxiliar sale del propio acta -es quien la
// grabo- pero los otros dos hay que designarlos: el ROL no basta, porque puede haber dos
// responsables tecnicos activos y el acta no sabria cual imprimir. Un rol dice que facultades tiene
// una persona; no dice que esa persona sea LA que firma las actas de la institucion.
//
// LA PANTALLA NO IMPRIME NI RESUELVE NOMBRES PARA EL DOCUMENTO. Aqui se guardan dos
// identificadores, y nada mas. El nombre y el cargo que van al papel los resuelve la base con
// firmantes_acta_recepcion, porque la politica de la tabla usuario le oculta a cada usuario las
// filas de los demas (CLAUDE.md numeral 7, y el encabezado de la migracion 0043). Esta pantalla
// puede mostrar los nombres porque solo el superadministrador llega a ella.
function PanelFirmantesActa({ esSuper }: { esSuper: boolean }) {
  const clienteConsultas = useQueryClient();
  const config = useQuery({ queryKey: ['configuracion'], queryFn: obtenerConfiguracion });
  const candidatos = useQuery({
    queryKey: ['candidatos-firmantes'],
    queryFn: listarCandidatosFirmantes,
    enabled: esSuper,
  });

  const rtActual = config.data?.firmante_responsable_tecnico_id ?? '';
  const lbActual = config.data?.firmante_lider_biomedico_id ?? '';
  const [rt, setRt] = useState<string>(rtActual);
  const [lb, setLb] = useState<string>(lbActual);
  // La configuracion llega despues del primer pintado; cuando llega, los selectores se sincronizan
  // con lo guardado. Se compara contra el valor actual para no pisar una eleccion a medio hacer.
  const [sincronizado, setSincronizado] = useState(false);
  useEffect(() => {
    if (!sincronizado && config.isSuccess) {
      setRt(rtActual);
      setLb(lbActual);
      setSincronizado(true);
    }
  }, [config.isSuccess, rtActual, lbActual, sincronizado]);

  const guardar = useMutation({
    mutationFn: () =>
      guardarDesignacionFirmantes({
        firmante_responsable_tecnico_id: rt === '' ? null : rt,
        firmante_lider_biomedico_id: lb === '' ? null : lb,
      }),
    onSuccess: () => {
      void clienteConsultas.invalidateQueries({ queryKey: ['configuracion'] });
    },
  });

  const porRol = (rol: string): CandidatoFirmante[] =>
    (candidatos.data ?? []).filter(
      (c) => c.rol === rol || c.rol === 'superadministrador',
    );

  const opciones = (rol: string) =>
    porRol(rol).map((c) => ({
      valor: c.id,
      etiqueta: c.cargo ? `${c.nombre_completo} — ${c.cargo}` : c.nombre_completo,
    }));

  const hayCambio = rt !== rtActual || lb !== lbActual;

  // UN DESIGNADO INACTIVO CUENTA COMO NO DESIGNADO, y la pantalla tiene que decirlo igual que lo
  // dice la base. Lo encontro la auditoria del Paso 16: esta advertencia miraba solo si el
  // identificador estaba vacio, de modo que con un responsable tecnico designado y luego inactivado
  // el panel no advertia nada y la pantalla de impresion si, que es la peor combinacion posible -el
  // administrador cree que esta resuelto y el operario se encuentra el acta en blanco-.
  // Se detecta sin preguntar nada mas: `listarCandidatosFirmantes` solo trae usuarios ACTIVOS, de
  // modo que un identificador guardado que no figure entre los candidatos es, o un usuario
  // inactivo, o uno que ya no existe. Para el papel los dos casos son el mismo.
  const candidatosListos = candidatos.isSuccess;
  const esDesignacionViva = (id: string) =>
    id !== '' && (candidatos.data ?? []).some((c) => c.id === id);
  const rtVivo = esDesignacionViva(rtActual);
  const lbVivo = esDesignacionViva(lbActual);
  const faltaAlguno = candidatosListos && (!rtVivo || !lbVivo);
  const inactivoRt = candidatosListos && rtActual !== '' && !rtVivo;
  const inactivoLb = candidatosListos && lbActual !== '' && !lbVivo;

  return (
    <Tarjeta
      titulo="Firmantes del acta de recepción"
      icono={<IconoActa />}
      subtitulo="Quién firma como responsable técnico y como líder biomédico"
    >
      <Aviso nivel="informacion" titulo="Para qué sirve">
        El acta de recepción imprime siempre tres bloques de firma: el auxiliar que
        registró la recepción, el responsable técnico y el líder biomédico. El primero lo
        toma del acta. Los otros dos se designan aquí, y el acta imprime su nombre y su
        cargo tal como figuran en el maestro de usuarios. Si un bloque no tiene designado,
        el acta se imprime igual con la línea de nombre en blanco para diligenciarla a
        mano: nunca se imprime un nombre supuesto.
      </Aviso>

      {faltaAlguno && (
        <Aviso nivel="advertencia" titulo="Falta designar un firmante">
          {!rtVivo && !lbVivo
            ? 'No hay designado el responsable técnico ni el líder biomédico.'
            : !rtVivo
              ? 'No hay designado el responsable técnico.'
              : 'No hay designado el líder biomédico.'}{' '}
          {(inactivoRt || inactivoLb) &&
            'La designación guardada apunta a un usuario que ya no está activo, de modo que el acta no puede imprimir su nombre: designe a otra persona. '}
          Las actas que se impriman mientras tanto saldrán con esa línea de nombre en
          blanco, y la pantalla de impresión lo advertirá.
        </Aviso>
      )}

      <div style={{ display: 'grid', gap: 14, marginTop: 16, maxWidth: 620 }}>
        <CampoSeleccion
          id="firmante-rt"
          etiqueta="Responsable técnico"
          marcador="Sin designar"
          opciones={opciones('responsable_tecnico')}
          value={rt}
          onChange={(e) => setRt(e.target.value)}
          disabled={!esSuper}
          ayuda="Se ofrecen los usuarios activos con rol de responsable técnico."
        />
        <CampoSeleccion
          id="firmante-lb"
          etiqueta="Líder biomédico"
          marcador="Sin designar"
          opciones={opciones('lider_biomedico')}
          value={lb}
          onChange={(e) => setLb(e.target.value)}
          disabled={!esSuper}
          ayuda="Se ofrecen los usuarios activos con rol de líder biomédico."
        />
      </div>

      {esSuper && (
        <div style={{ marginTop: 16 }}>
          <Boton
            onClick={() => guardar.mutate()}
            disabled={!hayCambio || guardar.isPending}
          >
            Guardar designación
          </Boton>
        </div>
      )}

      {guardar.isError && (
        <Aviso nivel="error" titulo="No se pudo guardar">
          {(guardar.error as Error).message}
        </Aviso>
      )}
      {guardar.isSuccess && !hayCambio && (
        <Aviso nivel="exito" titulo="Designación guardada">
          Las actas que se impriman desde ahora llevarán estos nombres.
        </Aviso>
      )}
    </Tarjeta>
  );
}

function PanelVistaPreviaDocumentos() {
  const config = useQuery({ queryKey: ['configuracion'], queryFn: obtenerConfiguracion });
  const vigente = useQuery({
    queryKey: ['logotipo-vigente', config.data?.logotipo_version_id ?? null],
    queryFn: () => obtenerContenidoLogotipo(config.data?.logotipo_version_id as number),
    enabled: (config.data?.logotipo_version_id ?? null) !== null,
  });

  const d = config.data;
  const urlLogo = vigente.data
    ? `data:${vigente.data.tipo_mime};base64,${vigente.data.contenido}`
    : null;

  return (
    <Tarjeta
      titulo="Documentos y pie de página"
      icono={<IconoDocumento />}
      subtitulo="Vista previa del encabezado de acta"
    >
      <Aviso nivel="informacion" titulo="Codificación documental diferida">
        El código del formato, del tipo MDM-FO, varía en cada cliente. En el MVP se omite
        y el pie de página queda preparado para parametrizarse después.
      </Aviso>

      <div style={{ fontSize: 12.5, fontWeight: 700, margin: '16px 0 10px' }}>
        Vista previa del encabezado de acta
      </div>
      <div style={{ border: '1px solid #000', padding: 14, marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <div
            style={{
              width: 70,
              height: 40,
              border: '1px solid #000',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 8,
              overflow: 'hidden',
            }}
          >
            {urlLogo ? (
              <img
                src={urlLogo}
                alt="Logotipo"
                style={{ maxWidth: '100%', maxHeight: '100%' }}
              />
            ) : (
              'LOGO'
            )}
          </div>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700 }}>
              {d?.razon_social || 'RAZÓN SOCIAL DE LA INSTITUCIÓN'}
            </div>
            <div style={{ fontSize: 9, marginTop: 2 }}>
              {d
                ? `${d.tipo_identificacion} ${d.numero_identificacion}${
                    d.ciudad ? ` · ${d.ciudad}` : ''
                  }`
                : 'Identificación · Ciudad'}
            </div>
            <div style={{ fontSize: 10, fontWeight: 600, marginTop: 5 }}>
              ACTA DE RECEPCIÓN TÉCNICA Y ADMINISTRATIVA
            </div>
          </div>
          <div style={{ marginLeft: 'auto', fontSize: 8.5, textAlign: 'right' }}>
            Acta {d?.sigla_institucional ? `AAAA-${d.sigla_institucional}-000000` : '—'}
            <br />
            Página 1 de 1
          </div>
        </div>
      </div>
      <p className="t-sec" style={{ fontSize: 12, lineHeight: 1.6 }}>
        La interfaz conserva la identidad MEDIRIX Soft. La identidad del cliente aparece
        únicamente en los documentos impresos, que se componen en el navegador y se
        imprimen con una hoja de estilos (docs/07).
      </p>
    </Tarjeta>
  );
}

// ===================================================================================
// Piezas compartidas de edicion de parametros
// ===================================================================================
function mapaParametros(
  lista: ParametroEditable[] | undefined,
): Record<string, ParametroEditable> {
  const mapa: Record<string, ParametroEditable> = {};
  for (const p of lista ?? []) {
    mapa[p.clave] = p;
  }
  return mapa;
}

// Editor de un parametro: campo con su valor y un boton de guardar que se habilita solo cuando el
// valor cambia. Al guardar, escribe en la base, refresca los parametros de la sesion -para que su
// efecto rija sin reiniciar- e invalida las consultas dependientes.
function EditorParametro({
  clave,
  etiqueta,
  ayuda,
  valorActual,
  tipo,
  esSuper,
}: {
  clave: string;
  etiqueta: string;
  ayuda?: string;
  valorActual: string;
  tipo: 'entero' | 'texto';
  esSuper: boolean;
}) {
  const clienteConsultas = useQueryClient();
  const { refrescarParametros } = useSesion();
  const [valor, setValor] = useState(valorActual);

  useEffect(() => {
    setValor(valorActual);
  }, [valorActual]);

  const guardar = useMutation({
    mutationFn: () => fijarParametro(clave, valor.trim()),
    onSuccess: async () => {
      await refrescarParametros();
      void clienteConsultas.invalidateQueries({ queryKey: ['configuracion-parametros'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
    },
  });

  const cambiado = valor.trim() !== valorActual.trim();
  const vacio = valor.trim() === '';

  if (!esSuper) {
    return (
      <Campo
        id={`param_${clave}`}
        etiqueta={etiqueta}
        value={valorActual}
        soloLectura
        readOnly
        ayuda={ayuda}
      />
    );
  }

  return (
    <div>
      <Campo
        id={`param_${clave}`}
        etiqueta={etiqueta}
        type={tipo === 'entero' ? 'number' : 'text'}
        inputMode={tipo === 'entero' ? 'numeric' : undefined}
        min={tipo === 'entero' ? 1 : undefined}
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        ayuda={ayuda}
        error={guardar.isError ? 'La base rechazó el cambio.' : undefined}
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
        <Boton
          variante="secundaria"
          tamano="pequeno"
          disabled={!cambiado || vacio || guardar.isPending}
          onClick={() => guardar.mutate()}
        >
          Guardar
        </Boton>
        {guardar.isSuccess && !cambiado && (
          <span className="t-sec" style={{ fontSize: 11.5 }}>
            Guardado. Rige de inmediato.
          </span>
        )}
      </div>
    </div>
  );
}

// Editor de la zona horaria de la institucion (asunto P27, migracion 0029). Va aparte de
// EditorParametro por dos razones. La primera es que la base protege su valor con un disparador que
// comprueba el nombre contra la lista estandar y rechaza el vacio (codigo MDZON), de modo que
// merece un mensaje propio que diga QUE escribir y no solo "la base rechazo el cambio". La segunda
// es que este parametro no es uno mas: de el depende que dia es hoy para el bloqueo por
// vencimiento, para el criterio de primero en vencer, para el plazo de anulacion y para la fecha de
// los documentos. Por eso, al guardarlo, se invalidan TODAS las consultas y no solo las de esta
// pantalla: cualquier saldo, semaforo o kardex ya cargado se calculo con la zona anterior.
function EditorZonaHoraria({
  valorActual,
  esSuper,
}: {
  valorActual: string;
  esSuper: boolean;
}) {
  const clienteConsultas = useQueryClient();
  const { refrescarParametros } = useSesion();
  const [valor, setValor] = useState(valorActual);

  useEffect(() => {
    setValor(valorActual);
  }, [valorActual]);

  const guardar = useMutation({
    mutationFn: () => fijarParametro('zona_horaria', valor.trim()),
    onSuccess: async () => {
      await refrescarParametros();
      void clienteConsultas.invalidateQueries();
    },
    // Si la base rechaza el nombre, el campo no puede quedar mostrando un texto que no es el valor
    // guardado: eso aparentaria un cambio que nunca ocurrio. Se revierte al valor vigente y el
    // mensaje de error explica por que no se aplico, igual que en la sigla.
    onError: () => {
      setValor(valorActual);
    },
  });

  const desconocida =
    guardar.error instanceof Error &&
    guardar.error.message.toLowerCase().includes('zona horaria');
  const cambiado = valor.trim() !== valorActual.trim();
  const vacio = valor.trim() === '';

  if (!esSuper) {
    return (
      <Campo
        id="param_zona_horaria"
        etiqueta="Zona horaria de la institución"
        value={valorActual}
        soloLectura
        readOnly
        ayuda="Define qué día es hoy para el vencimiento, los plazos y la fecha de los documentos."
      />
    );
  }

  return (
    <div>
      <Campo
        id="param_zona_horaria"
        etiqueta="Zona horaria de la institución"
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        ayuda="Nombre de la lista estándar, por ejemplo America/Bogota. Define qué día es hoy para el vencimiento, los plazos y la fecha de los documentos."
        error={
          guardar.isError
            ? desconocida
              ? 'La base no reconoce esa zona horaria. Escriba un nombre de la lista estándar, por ejemplo America/Bogota.'
              : 'La base rechazó el cambio.'
            : undefined
        }
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
        <Boton
          variante="secundaria"
          tamano="pequeno"
          disabled={!cambiado || vacio || guardar.isPending}
          onClick={() => guardar.mutate()}
        >
          Guardar
        </Boton>
        {guardar.isSuccess && !cambiado && (
          <span className="t-sec" style={{ fontSize: 11.5 }}>
            Guardada. Rige de inmediato.
          </span>
        )}
      </div>
    </div>
  );
}

// Editor de la sigla institucional. Va aparte porque la base protege su cambio: tras la primera
// acta de recepcion el trigger lo rechaza (codigo MDSIG) para no partir la numeracion. El mensaje
// de error explica el motivo y remite al procedimiento excepcional del manual de despliegue.
function EditorSigla({
  valorActual,
  esSuper,
}: {
  valorActual: string;
  esSuper: boolean;
}) {
  const clienteConsultas = useQueryClient();
  const [valor, setValor] = useState(valorActual);

  useEffect(() => {
    setValor(valorActual);
  }, [valorActual]);

  const guardar = useMutation({
    mutationFn: () => guardarSigla(valor.trim()),
    onSuccess: () => {
      void clienteConsultas.invalidateQueries({ queryKey: ['configuracion-parametros'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['configuracion'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['consecutivos'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
    },
    // Si la base rechaza el cambio (la sigla ya está sellada), el campo no puede quedar mostrando
    // un texto que no es el valor guardado: eso aparentaría un cambio que nunca ocurrió. Se revierte
    // al valor vigente para que la pantalla refleje siempre lo que hay en la base. El mensaje de
    // error (guardar.isError) sigue visible y explica por qué no se aplicó.
    onError: () => {
      setValor(valorActual);
    },
  });

  const bloqueada =
    guardar.error instanceof Error &&
    guardar.error.message.toLowerCase().includes('sigla');
  const cambiado = valor.trim() !== valorActual.trim();
  const vacio = valor.trim() === '';

  if (!esSuper) {
    return (
      <Campo
        id="param_sigla"
        etiqueta="Sigla institucional"
        value={valorActual}
        soloLectura
        readOnly
        ayuda="Se incorpora al consecutivo de recepción."
      />
    );
  }

  return (
    <div>
      <Campo
        id="param_sigla"
        etiqueta="Sigla institucional"
        value={valor}
        onChange={(e) => setValor(e.target.value.toUpperCase())}
        ayuda="Se incorpora al consecutivo de recepción. No cambia después de la primera acta."
        error={
          guardar.isError
            ? bloqueada
              ? 'Ya hay actas de recepción emitidas: la sigla no puede cambiarse (ver docs/11).'
              : 'La base rechazó el cambio.'
            : undefined
        }
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
        <Boton
          variante="secundaria"
          tamano="pequeno"
          disabled={!cambiado || vacio || guardar.isPending}
          onClick={() => guardar.mutate()}
        >
          Guardar
        </Boton>
        {guardar.isSuccess && !cambiado && (
          <span className="t-sec" style={{ fontSize: 11.5 }}>
            Guardada.
          </span>
        )}
      </div>
    </div>
  );
}
