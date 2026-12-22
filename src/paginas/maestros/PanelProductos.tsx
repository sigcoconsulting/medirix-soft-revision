import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarProductos,
  obtenerProducto,
  crearProducto,
  actualizarProducto,
  listarUnidades,
  listarRegistros,
  agregarRegistro,
  cambiarEstadoRegistro,
  type ProductoListado,
  type ProductoDetalle,
  type DatosRegistro,
  type RegistroSanitario,
  type UnidadMedida,
  type EstadoActivo,
} from '../../api/maestros';
import {
  MATRIZ,
  CATEGORIAS,
  CAMPOS,
  validarAplicabilidad,
  type Categoria,
  type Aplicabilidad,
} from '../../dominio/aplicabilidad';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla from '../../componentes/datos/Tabla';
import Modal from '../../componentes/comunicacion/Modal';
import Campo from '../../componentes/formulario/Campo';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import CampoFecha from '../../componentes/formulario/CampoFecha';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import { IconoMas, IconoOjo, IconoDocumento } from '../../componentes/Iconos';
import { IconoCategoria, ETIQUETA_CATEGORIA } from '../../componentes/IconosCategoria';
import {
  ChipEstadoActivo,
  ChipEstadoRegistro,
  OPCIONES_CONSERVACION,
  OPCIONES_ESTADO_ACTIVO,
  OPCIONES_ESTADO_REGISTRO,
  OPCIONES_CLASE_RIESGO,
  OPCIONES_CLASE_RIESGO_REACTIVO,
  ETIQUETA_CONSERVACION,
  MiniTitulo,
  Separador,
  REJILLA_3,
  REJILLA_4,
} from './comunes';

// Pestana de productos (Paso 8, M03) y su ficha en modal. El producto es el corazon del maestro:
// de el cuelgan el kardex, las recepciones y las salidas. Por eso no se escribe por tabla directa
// sino invocando las funciones crear_producto y actualizar_producto, que verifican sesion y
// permiso, validan la matriz de aplicabilidad (mensaje MDR01 si no cumple), autogeneran el codigo
// interno y, en el alta, exigen al menos un registro sanitario para medicamento, dispositivo
// medico y reactivo de diagnostico. La ficha repite esa validacion en el navegador para dar
// retroalimentacion inmediata, pero esa repeticion es comodidad: la barrera real vive en la base
// (CLAUDE.md, numeral 4). El codigo interno nunca lo escribe el usuario; se asigna al guardar. El
// inventario no se valoriza: no hay ningun campo de valor unitario ni monetario (regla innegociable
// 9). La existencia que muestra la lista es informativa y hoy vale cero, porque el saldo real lo
// calcula el kardex a partir de los movimientos (regla R7), que en M03 todavia no existen.
//
// NOTA DE IMPLEMENTACION (2026-10-27, Paso 8 / M03). Que campo aplica a cada categoria no se decide
// aqui: se lee de la matriz unica (src/dominio/aplicabilidad.ts, derivada del JSON). Un campo que
// la categoria marca "no aplica" se muestra deshabilitado y rotulado NO APLICA; uno "obligatorio"
// lleva asterisco; uno "opcional" (la serie del dispositivo) se captura sin asterisco. La condicion
// de conservacion es un atributo informativo, unico resto del descartado modulo de cadena de frio
// (CLAUDE.md, numeral 7). El codigo de barras y la condicion de control se capturan como texto
// opcional porque sus columnas existen en la base, aunque la lectura de codigo de barras y el libro
// de control especial son modulos diferidos. Decisiones propuestas por coherencia con el modelo de
// datos y la matriz; sujetas a revision del propietario.

// Etiqueta del campo descriptivo principal segun la categoria. La matriz (docs/04, fila
// "Descripcion") no le da el mismo nombre a las cuatro categorias: para el reactivo de diagnostico
// el dato es el "nombre comercial" y para el dispositivo medico se exige la "descripcion exacta
// segun INVIMA". Es la misma columna descripcion de la base; lo que cambia es como se la rotula al
// operario para que capture lo que la norma espera. Decision propuesta por coherencia con la matriz
// (docs/04); sujeta a revision del propietario.
const ETIQUETA_DESCRIPCION_POR_CATEGORIA: Record<Categoria, string> = {
  medicamento: 'Descripción',
  dispositivo_medico: 'Descripción exacta según INVIMA',
  reactivo_diagnostico: 'Nombre comercial',
  insumo: 'Descripción',
};

interface FormProducto {
  categoria: Categoria;
  descripcion: string;
  fabricante: string;
  condicion_conservacion: string;
  unidad_base_id: string;
  presentacion_comercial_id: string;
  factor_conversion: string;
  unidad_medida_normativa_id: string;
  permite_fraccionamiento: boolean;
  stock_minimo: string;
  principio_activo: string;
  forma_farmaceutica: string;
  concentracion: string;
  marca: string;
  serie: string;
  clase_riesgo: string;
  clase_riesgo_reactivo: string;
  vida_util: string;
  codigo_barras: string;
  condicion_control: string;
  estado: EstadoActivo;
}

const FORM_VACIO: FormProducto = {
  categoria: 'medicamento',
  descripcion: '',
  fabricante: '',
  condicion_conservacion: '',
  unidad_base_id: '',
  presentacion_comercial_id: '',
  factor_conversion: '',
  unidad_medida_normativa_id: '',
  permite_fraccionamiento: false,
  stock_minimo: '',
  principio_activo: '',
  forma_farmaceutica: '',
  concentracion: '',
  marca: '',
  serie: '',
  clase_riesgo: '',
  clase_riesgo_reactivo: '',
  vida_util: '',
  codigo_barras: '',
  condicion_control: '',
  estado: 'activo',
};

function aFormulario(p: ProductoDetalle): FormProducto {
  return {
    categoria: p.categoria,
    descripcion: p.descripcion,
    fabricante: p.fabricante,
    condicion_conservacion: p.condicion_conservacion,
    unidad_base_id: String(p.unidad_base_id),
    presentacion_comercial_id: String(p.presentacion_comercial_id),
    factor_conversion: String(p.factor_conversion),
    unidad_medida_normativa_id:
      p.unidad_medida_normativa_id != null ? String(p.unidad_medida_normativa_id) : '',
    permite_fraccionamiento: p.permite_fraccionamiento,
    stock_minimo: String(p.stock_minimo),
    principio_activo: p.principio_activo ?? '',
    forma_farmaceutica: p.forma_farmaceutica ?? '',
    concentracion: p.concentracion ?? '',
    marca: p.marca ?? '',
    serie: p.serie ?? '',
    clase_riesgo: p.clase_riesgo ?? '',
    clase_riesgo_reactivo: p.clase_riesgo_reactivo ?? '',
    vida_util: p.vida_util ?? '',
    codigo_barras: p.codigo_barras ?? '',
    condicion_control: p.condicion_control ?? '',
    estado: p.estado,
  };
}

// Arma el objeto que viaja a las funciones de base. Los campos que la categoria no admite se
// envian nulos a proposito: enviarlos con valor delataria un error y la base lo rechazaria con
// MDR01. Las cantidades se convierten a numero; una cadena en blanco en un campo anulable va nula.
function aPayload(f: FormProducto): Record<string, unknown> {
  const aplica = (id: string): Aplicabilidad => MATRIZ[f.categoria][id] ?? 'no_aplica';
  const texto = (v: string) => (v.trim() === '' ? null : v.trim());
  const cond = (id: string, v: string) => (aplica(id) === 'no_aplica' ? null : texto(v));
  return {
    categoria: f.categoria,
    descripcion: f.descripcion.trim(),
    fabricante: f.fabricante.trim(),
    condicion_conservacion: f.condicion_conservacion || null,
    unidad_base_id: f.unidad_base_id === '' ? null : Number(f.unidad_base_id),
    presentacion_comercial_id:
      f.presentacion_comercial_id === '' ? null : Number(f.presentacion_comercial_id),
    factor_conversion:
      f.factor_conversion.trim() === '' ? null : Number(f.factor_conversion),
    unidad_medida_normativa_id:
      aplica('unidad_medida_normativa_id') === 'no_aplica' ||
      f.unidad_medida_normativa_id === ''
        ? null
        : Number(f.unidad_medida_normativa_id),
    permite_fraccionamiento: f.permite_fraccionamiento,
    stock_minimo: f.stock_minimo.trim() === '' ? 0 : Number(f.stock_minimo),
    principio_activo: cond('principio_activo', f.principio_activo),
    forma_farmaceutica: cond('forma_farmaceutica', f.forma_farmaceutica),
    concentracion: cond('concentracion', f.concentracion),
    marca: cond('marca', f.marca),
    serie: cond('serie', f.serie),
    clase_riesgo: cond('clase_riesgo', f.clase_riesgo),
    clase_riesgo_reactivo: cond('clase_riesgo_reactivo', f.clase_riesgo_reactivo),
    vida_util: cond('vida_util', f.vida_util),
    codigo_barras: texto(f.codigo_barras),
    condicion_control: texto(f.condicion_control),
    estado: f.estado,
  };
}

// Rotulo legible de cada campo de la matriz, para explicar al operario cuales faltan.
const ETIQUETA_CAMPO: Record<string, string> = Object.fromEntries(
  CAMPOS.map((c) => [c.id, c.etiqueta]),
);

// ===================================================================================
// Piezas condicionadas por la matriz
// ===================================================================================
// Un campo de texto que la matriz puede marcar obligatorio, opcional o no aplicable. Cuando no
// aplica se muestra el rotulo NO APLICA en gris; en los demas casos es un campo normal con o sin
// asterisco. No decide nada: refleja lo que la matriz ya determino.
function CampoCondTexto(props: {
  id: string;
  etiqueta: string;
  ayuda?: ReactNode;
  aplica: Aplicabilidad;
  soloLectura: boolean;
  value: string;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  if (props.aplica === 'no_aplica') {
    return <Campo id={props.id} etiqueta={props.etiqueta} noAplica />;
  }
  return (
    <Campo
      id={props.id}
      etiqueta={props.etiqueta}
      obligatorio={props.aplica === 'obligatorio'}
      ayuda={props.ayuda}
      soloLectura={props.soloLectura}
      value={props.value}
      onChange={props.onChange}
    />
  );
}

function CampoCondSeleccion(props: {
  id: string;
  etiqueta: string;
  opciones: { valor: string; etiqueta: string }[];
  marcador?: string;
  ayuda?: ReactNode;
  aplica: Aplicabilidad;
  soloLectura: boolean;
  value: string;
  onChange: (e: ChangeEvent<HTMLSelectElement>) => void;
}) {
  if (props.aplica === 'no_aplica') {
    return <Campo id={props.id} etiqueta={props.etiqueta} noAplica />;
  }
  return (
    <CampoSeleccion
      id={props.id}
      etiqueta={props.etiqueta}
      obligatorio={props.aplica === 'obligatorio'}
      opciones={props.opciones}
      marcador={props.marcador}
      ayuda={props.ayuda}
      disabled={props.soloLectura}
      value={props.value}
      onChange={props.onChange}
    />
  );
}

// ===================================================================================
// Registros sanitarios dentro de la ficha
// ===================================================================================
// Formulario para agregar un registro sanitario. Mantiene su propio estado y lo entrega limpio al
// cerrar. Lo usan por igual el alta (acumula en una lista local que viaja dentro de crear_producto)
// y la edicion (inserta de inmediato en la tabla, porque el codigo del producto ya existe).
function FormularioRegistro({
  onAgregar,
  ocupado,
}: {
  onAgregar: (r: DatosRegistro) => void;
  ocupado: boolean;
}) {
  const [numero, setNumero] = useState('');
  const [titular, setTitular] = useState('');
  const [expedicion, setExpedicion] = useState('');
  const [vencimiento, setVencimiento] = useState('');
  const [estado, setEstado] = useState<RegistroSanitario['estado']>('vigente');

  function agregar() {
    onAgregar({
      numero: numero.trim(),
      titular: titular.trim() || null,
      fecha_expedicion: expedicion || null,
      fecha_vencimiento: vencimiento || null,
      estado,
    });
    setNumero('');
    setTitular('');
    setExpedicion('');
    setVencimiento('');
    setEstado('vigente');
  }

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '1.2fr 1.2fr 1fr 1fr 1fr auto',
        gap: 10,
        alignItems: 'end',
        marginTop: 12,
      }}
    >
      <Campo
        id="reg_numero"
        etiqueta="Número de registro"
        obligatorio
        value={numero}
        onChange={(e) => setNumero(e.target.value)}
      />
      <Campo
        id="reg_titular"
        etiqueta="Titular"
        value={titular}
        onChange={(e) => setTitular(e.target.value)}
      />
      <CampoFecha
        id="reg_expedicion"
        etiqueta="Expedición"
        value={expedicion}
        onChange={setExpedicion}
      />
      <CampoFecha
        id="reg_vencimiento"
        etiqueta="Vencimiento"
        value={vencimiento}
        onChange={setVencimiento}
      />
      <CampoSeleccion
        id="reg_estado"
        etiqueta="Estado"
        opciones={OPCIONES_ESTADO_REGISTRO}
        value={estado}
        onChange={(e) => setEstado(e.target.value as RegistroSanitario['estado'])}
      />
      <Boton
        variante="secundaria"
        icono={<IconoMas />}
        disabled={numero.trim() === '' || ocupado}
        onClick={agregar}
      >
        Agregar
      </Boton>
    </div>
  );
}

// Registros de un producto que ya existe (modo edicion). Se leen, se agregan y su estado se corrige
// por escritura directa a registro_sanitario, que gobiernan sus politicas. Un producto puede
// amparar varios registros vigentes a la vez (criterio 5 de M03); nada se borra (regla R5).
function RegistrosExistentes({
  codigo,
  puedeEditar,
}: {
  codigo: string;
  puedeEditar: boolean;
}) {
  const clienteConsultas = useQueryClient();
  const registros = useQuery({
    queryKey: ['maestro-registros', codigo],
    queryFn: () => listarRegistros(codigo),
  });

  function invalidar() {
    void clienteConsultas.invalidateQueries({ queryKey: ['maestro-registros', codigo] });
    void clienteConsultas.invalidateQueries({ queryKey: ['maestros-registros'] });
    void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
  }

  const agregar = useMutation({
    mutationFn: (r: DatosRegistro) => agregarRegistro(codigo, r),
    onSuccess: invalidar,
  });
  const cambiar = useMutation({
    mutationFn: (v: { id: number; estado: RegistroSanitario['estado'] }) =>
      cambiarEstadoRegistro(v.id, v.estado),
    onSuccess: invalidar,
  });

  const columnas = [
    {
      clave: 'numero',
      encabezado: 'Número',
      celda: (r: RegistroSanitario) => <span className="t-strong">{r.numero}</span>,
    },
    {
      clave: 'titular',
      encabezado: 'Titular',
      celda: (r: RegistroSanitario) =>
        r.titular ? (
          <span className="t-sec">{r.titular}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'fecha_expedicion',
      encabezado: 'Expedición',
      centrar: true,
      celda: (r: RegistroSanitario) =>
        r.fecha_expedicion ? (
          <span className="t-mono">{r.fecha_expedicion}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'fecha_vencimiento',
      encabezado: 'Vencimiento',
      centrar: true,
      celda: (r: RegistroSanitario) =>
        r.fecha_vencimiento ? (
          <span className="t-mono">{r.fecha_vencimiento}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (r: RegistroSanitario) =>
        puedeEditar ? (
          <select
            className="inp"
            value={r.estado}
            disabled={cambiar.isPending}
            onChange={(e) =>
              cambiar.mutate({
                id: r.id,
                estado: e.target.value as RegistroSanitario['estado'],
              })
            }
            style={{ maxWidth: 160 }}
          >
            {OPCIONES_ESTADO_REGISTRO.map((o) => (
              <option key={o.valor} value={o.valor}>
                {o.etiqueta}
              </option>
            ))}
          </select>
        ) : (
          <ChipEstadoRegistro estado={r.estado} />
        ),
    },
  ];

  return (
    <>
      {registros.status === 'pending' && (
        <div className="placeholder">Cargando los registros…</div>
      )}
      {registros.status === 'error' && (
        <div className="placeholder">No fue posible cargar los registros.</div>
      )}
      {registros.status === 'success' && (
        <Tabla
          columnas={columnas}
          filas={registros.data}
          claveFila={(r) => String(r.id)}
          vacio="Este producto aún no tiene registros sanitarios."
        />
      )}
      {puedeEditar && (
        <FormularioRegistro
          onAgregar={(r) => agregar.mutate(r)}
          ocupado={agregar.isPending}
        />
      )}
      {agregar.isError && (
        <div style={{ marginTop: 10 }}>
          <Aviso nivel="error">No fue posible agregar el registro sanitario.</Aviso>
        </div>
      )}
    </>
  );
}

// ===================================================================================
// Ficha del producto
// ===================================================================================
function FichaProducto({
  codigo,
  puedeEditar,
  alCerrar,
}: {
  codigo: string | null;
  puedeEditar: boolean;
  alCerrar: () => void;
}) {
  const esNuevo = codigo === null;
  const soloLectura = !puedeEditar;
  const clienteConsultas = useQueryClient();

  const unidades = useQuery({ queryKey: ['maestros-unidades'], queryFn: listarUnidades });
  const detalle = useQuery({
    queryKey: ['maestro-producto', codigo],
    queryFn: () => obtenerProducto(codigo as string),
    enabled: !esNuevo,
  });

  const [form, setForm] = useState<FormProducto>(FORM_VACIO);
  const [registrosNuevos, setRegistrosNuevos] = useState<DatosRegistro[]>([]);
  const [inicializado, setInicializado] = useState(esNuevo);

  useEffect(() => {
    if (!esNuevo && detalle.data && !inicializado) {
      setForm(aFormulario(detalle.data));
      setInicializado(true);
    }
  }, [esNuevo, detalle.data, inicializado]);

  const guardar = useMutation({
    mutationFn: () =>
      esNuevo
        ? crearProducto(aPayload(form), registrosNuevos)
        : actualizarProducto(codigo as string, aPayload(form)),
    onSuccess: () => {
      void clienteConsultas.invalidateQueries({ queryKey: ['maestros-productos'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['maestros-registros'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
      alCerrar();
    },
  });

  // Opciones de unidad por tipo. Se ofrecen las activas; en edicion se conserva ademas la unidad ya
  // seleccionada aunque este inactiva, para no perder el valor que el producto ya tiene guardado.
  function opcionesUnidad(tipo: UnidadMedida['tipo'], seleccionado: string) {
    return (unidades.data ?? [])
      .filter((u) => u.tipo === tipo && (u.activo || String(u.id) === seleccionado))
      .map((u) => ({ valor: String(u.id), etiqueta: u.nombre }));
  }

  const aplica = (id: string): Aplicabilidad => MATRIZ[form.categoria][id] ?? 'no_aplica';

  // Al cambiar de categoria se limpian los campos condicionados: lo que una categoria exige, otra
  // lo prohibe, de modo que arrastrar el valor anterior produciria un rechazo por la matriz.
  function cambiarCategoria(c: Categoria) {
    setForm((f) => ({
      ...f,
      categoria: c,
      principio_activo: '',
      forma_farmaceutica: '',
      concentracion: '',
      marca: '',
      serie: '',
      clase_riesgo: '',
      clase_riesgo_reactivo: '',
      vida_util: '',
      unidad_medida_normativa_id: '',
    }));
  }

  const validacion = validarAplicabilidad(form.categoria, aPayload(form));
  const universalesOk =
    form.descripcion.trim() !== '' &&
    form.fabricante.trim() !== '' &&
    form.condicion_conservacion !== '' &&
    form.unidad_base_id !== '' &&
    form.presentacion_comercial_id !== '' &&
    form.factor_conversion.trim() !== '' &&
    Number(form.factor_conversion) > 0;
  const registrosOk = esNuevo
    ? form.categoria === 'insumo' || registrosNuevos.length > 0
    : true;
  const puedeGuardar =
    puedeEditar &&
    inicializado &&
    universalesOk &&
    validacion.valido &&
    registrosOk &&
    !guardar.isPending;

  const cargandoFicha = !esNuevo && !inicializado;

  const columnasRegistrosNuevos = [
    {
      clave: 'numero',
      encabezado: 'Número',
      celda: (r: DatosRegistro) => <span className="t-strong">{r.numero}</span>,
    },
    {
      clave: 'titular',
      encabezado: 'Titular',
      celda: (r: DatosRegistro) =>
        r.titular ? (
          <span className="t-sec">{r.titular}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'fecha_expedicion',
      encabezado: 'Expedición',
      centrar: true,
      celda: (r: DatosRegistro) =>
        r.fecha_expedicion ? (
          <span className="t-mono">{r.fecha_expedicion}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'fecha_vencimiento',
      encabezado: 'Vencimiento',
      centrar: true,
      celda: (r: DatosRegistro) =>
        r.fecha_vencimiento ? (
          <span className="t-mono">{r.fecha_vencimiento}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (r: DatosRegistro) => <ChipEstadoRegistro estado={r.estado} />,
    },
    {
      clave: 'quitar',
      encabezado: '',
      centrar: true,
      celda: (r: DatosRegistro) =>
        puedeEditar ? (
          <Boton
            variante="secundaria"
            tamano="pequeno"
            onClick={() => setRegistrosNuevos((rs) => rs.filter((x) => x !== r))}
          >
            Quitar
          </Boton>
        ) : null,
    },
  ];

  return (
    <Modal
      abierto
      alCambiar={(a) => {
        if (!a) alCerrar();
      }}
      titulo={esNuevo ? 'Crear producto' : 'Ficha del producto'}
      icono={<IconoDocumento />}
      descripcion={esNuevo ? undefined : (codigo as string)}
      pie={
        <>
          <Boton variante="secundaria" onClick={alCerrar}>
            {soloLectura ? 'Cerrar' : 'Cancelar'}
          </Boton>
          {!soloLectura && (
            <Boton
              variante="principal"
              disabled={!puedeGuardar}
              onClick={() => guardar.mutate()}
            >
              Guardar
            </Boton>
          )}
        </>
      }
    >
      {cargandoFicha ? (
        <div className="placeholder">Cargando la ficha del producto…</div>
      ) : (
        <>
          <MiniTitulo>Categoría del producto</MiniTitulo>
          <div style={REJILLA_4}>
            {CATEGORIAS.map((c) => {
              const seleccionada = form.categoria === c;
              return (
                <button
                  key={c}
                  type="button"
                  disabled={soloLectura}
                  onClick={() => cambiarCategoria(c)}
                  style={{
                    display: 'flex',
                    gap: 10,
                    alignItems: 'center',
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRadius: 10,
                    cursor: soloLectura ? 'default' : 'pointer',
                    border: `1.5px solid ${
                      seleccionada ? 'var(--azul-institucional)' : 'var(--borde)'
                    }`,
                    background: seleccionada ? '#F2F8FB' : 'var(--fondo)',
                    color: 'var(--texto)',
                  }}
                >
                  <IconoCategoria categoria={c} />
                  <span style={{ fontWeight: 600, fontSize: 13 }}>
                    {ETIQUETA_CATEGORIA[c]}
                  </span>
                </button>
              );
            })}
          </div>

          <Separador />
          <MiniTitulo>Identificación</MiniTitulo>
          <div style={REJILLA_3}>
            <Campo
              id="prod_codigo"
              etiqueta="Código interno"
              soloLectura
              readOnly
              value={
                esNuevo ? 'Se asigna automáticamente al guardar' : (codigo as string)
              }
            />
            <Campo
              id="prod_descripcion"
              etiqueta={ETIQUETA_DESCRIPCION_POR_CATEGORIA[form.categoria]}
              obligatorio
              soloLectura={soloLectura}
              value={form.descripcion}
              onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
            />
            <Campo
              id="prod_fabricante"
              etiqueta="Fabricante o laboratorio"
              obligatorio
              soloLectura={soloLectura}
              value={form.fabricante}
              onChange={(e) => setForm({ ...form, fabricante: e.target.value })}
            />
            <CampoCondTexto
              id="prod_marca"
              etiqueta="Marca"
              aplica={aplica('marca')}
              soloLectura={soloLectura}
              value={form.marca}
              onChange={(e) => setForm({ ...form, marca: e.target.value })}
            />
            <CampoSeleccion
              id="prod_estado"
              etiqueta="Estado"
              opciones={OPCIONES_ESTADO_ACTIVO}
              disabled={soloLectura}
              value={form.estado}
              onChange={(e) =>
                setForm({ ...form, estado: e.target.value as EstadoActivo })
              }
            />
          </div>

          <Separador />
          <MiniTitulo>Atributos por categoría</MiniTitulo>
          <div style={REJILLA_3}>
            <CampoCondTexto
              id="prod_principio_activo"
              etiqueta="Principio activo"
              aplica={aplica('principio_activo')}
              soloLectura={soloLectura}
              value={form.principio_activo}
              onChange={(e) => setForm({ ...form, principio_activo: e.target.value })}
            />
            <CampoCondTexto
              id="prod_forma_farmaceutica"
              etiqueta="Forma farmacéutica"
              aplica={aplica('forma_farmaceutica')}
              soloLectura={soloLectura}
              value={form.forma_farmaceutica}
              onChange={(e) => setForm({ ...form, forma_farmaceutica: e.target.value })}
            />
            <CampoCondTexto
              id="prod_concentracion"
              etiqueta="Concentración"
              aplica={aplica('concentracion')}
              soloLectura={soloLectura}
              value={form.concentracion}
              onChange={(e) => setForm({ ...form, concentracion: e.target.value })}
            />
            <CampoCondSeleccion
              id="prod_clase_riesgo"
              etiqueta="Clasificación de riesgo (dispositivo)"
              opciones={OPCIONES_CLASE_RIESGO}
              marcador="Seleccione una clase"
              aplica={aplica('clase_riesgo')}
              soloLectura={soloLectura}
              value={form.clase_riesgo}
              onChange={(e) => setForm({ ...form, clase_riesgo: e.target.value })}
            />
            <CampoCondSeleccion
              id="prod_clase_riesgo_reactivo"
              etiqueta="Clasificación de riesgo (reactivo)"
              opciones={OPCIONES_CLASE_RIESGO_REACTIVO}
              marcador="Seleccione una clase"
              ayuda="Si el estuche contiene varios reactivos, se clasifica según el de mayor riesgo."
              aplica={aplica('clase_riesgo_reactivo')}
              soloLectura={soloLectura}
              value={form.clase_riesgo_reactivo}
              onChange={(e) =>
                setForm({ ...form, clase_riesgo_reactivo: e.target.value })
              }
            />
            <CampoCondTexto
              id="prod_vida_util"
              etiqueta="Vida útil"
              aplica={aplica('vida_util')}
              soloLectura={soloLectura}
              value={form.vida_util}
              onChange={(e) => setForm({ ...form, vida_util: e.target.value })}
            />
            <CampoCondTexto
              id="prod_serie"
              etiqueta="Serie"
              ayuda="Solo cuando el dispositivo tiene número de serie rastreable."
              aplica={aplica('serie')}
              soloLectura={soloLectura}
              value={form.serie}
              onChange={(e) => setForm({ ...form, serie: e.target.value })}
            />
          </div>

          <Separador />
          <MiniTitulo>Unidades y conversión</MiniTitulo>
          <div style={REJILLA_3}>
            <CampoSeleccion
              id="prod_unidad_base"
              etiqueta="Unidad de medida base"
              obligatorio
              opciones={opcionesUnidad('base', form.unidad_base_id)}
              marcador="Seleccione una unidad"
              ayuda="El inventario siempre se cuenta en esta unidad."
              disabled={soloLectura}
              value={form.unidad_base_id}
              onChange={(e) => setForm({ ...form, unidad_base_id: e.target.value })}
            />
            <CampoSeleccion
              id="prod_presentacion_comercial"
              etiqueta="Presentación comercial"
              obligatorio
              opciones={opcionesUnidad('comercial', form.presentacion_comercial_id)}
              marcador="Seleccione una presentación"
              disabled={soloLectura}
              value={form.presentacion_comercial_id}
              onChange={(e) =>
                setForm({ ...form, presentacion_comercial_id: e.target.value })
              }
            />
            <Campo
              id="prod_factor_conversion"
              etiqueta="Factor de conversión"
              obligatorio
              type="number"
              min={0}
              step="any"
              ayuda="Cuántas unidades base contiene una presentación comercial."
              soloLectura={soloLectura}
              value={form.factor_conversion}
              onChange={(e) => setForm({ ...form, factor_conversion: e.target.value })}
            />
            <CampoCondSeleccion
              id="prod_unidad_normativa"
              etiqueta="Unidad de medida normativa"
              opciones={opcionesUnidad('normativa', form.unidad_medida_normativa_id)}
              marcador="Seleccione una unidad"
              ayuda="Dato informativo que exige el Estándar de Medicamentos."
              aplica={aplica('unidad_medida_normativa_id')}
              soloLectura={soloLectura}
              value={form.unidad_medida_normativa_id}
              onChange={(e) =>
                setForm({ ...form, unidad_medida_normativa_id: e.target.value })
              }
            />
          </div>
          <div style={{ marginTop: 12 }}>
            <label
              style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}
            >
              <input
                type="checkbox"
                disabled={soloLectura}
                checked={form.permite_fraccionamiento}
                onChange={(e) =>
                  setForm({ ...form, permite_fraccionamiento: e.target.checked })
                }
              />
              Permite fraccionamiento al dispensar o distribuir.
            </label>
          </div>

          <Separador />
          <MiniTitulo>Conservación y reposición</MiniTitulo>
          <div style={REJILLA_3}>
            <CampoSeleccion
              id="prod_conservacion"
              etiqueta="Condición de conservación"
              obligatorio
              opciones={OPCIONES_CONSERVACION}
              marcador="Seleccione una condición"
              disabled={soloLectura}
              value={form.condicion_conservacion}
              onChange={(e) =>
                setForm({ ...form, condicion_conservacion: e.target.value })
              }
            />
            <Campo
              id="prod_stock_minimo"
              etiqueta="Stock mínimo"
              type="number"
              min={0}
              step="any"
              ayuda="En la unidad base. Alimenta la alerta de reposición."
              soloLectura={soloLectura}
              value={form.stock_minimo}
              onChange={(e) => setForm({ ...form, stock_minimo: e.target.value })}
            />
            <Campo
              id="prod_codigo_barras"
              etiqueta="Código de barras"
              ayuda="Opcional. La lectura de código de barras es un módulo diferido."
              soloLectura={soloLectura}
              value={form.codigo_barras}
              onChange={(e) => setForm({ ...form, codigo_barras: e.target.value })}
            />
            <Campo
              id="prod_condicion_control"
              etiqueta="Condición de control"
              ayuda="Opcional. El libro de control especial es un módulo diferido."
              soloLectura={soloLectura}
              value={form.condicion_control}
              onChange={(e) => setForm({ ...form, condicion_control: e.target.value })}
            />
          </div>

          <Separador />
          <MiniTitulo>Registros sanitarios INVIMA</MiniTitulo>
          <div className="hint" style={{ marginBottom: 10 }}>
            {form.categoria === 'insumo'
              ? 'Opcional para insumos. Un producto puede amparar varios registros vigentes a la vez.'
              : 'Obligatorio al menos uno para esta categoría. Un producto puede amparar varios registros vigentes a la vez.'}
          </div>
          {esNuevo ? (
            <>
              <Tabla
                columnas={columnasRegistrosNuevos}
                filas={registrosNuevos}
                claveFila={(_r, i) => String(i)}
                vacio="Aún no ha agregado registros sanitarios."
              />
              {puedeEditar && (
                <FormularioRegistro
                  onAgregar={(r) => setRegistrosNuevos((rs) => [...rs, r])}
                  ocupado={false}
                />
              )}
            </>
          ) : (
            <RegistrosExistentes codigo={codigo as string} puedeEditar={puedeEditar} />
          )}

          {!soloLectura && universalesOk && !validacion.valido && (
            <div style={{ marginTop: 14 }}>
              <Aviso nivel="advertencia" titulo="Faltan datos que la categoría exige">
                {validacion.faltantes.map((id) => ETIQUETA_CAMPO[id] ?? id).join(', ')}.
              </Aviso>
            </div>
          )}
          {!soloLectura && universalesOk && validacion.valido && !registrosOk && (
            <div style={{ marginTop: 14 }}>
              <Aviso nivel="advertencia">
                Esta categoría exige al menos un registro sanitario INVIMA.
              </Aviso>
            </div>
          )}
          {guardar.isError && (
            <div style={{ marginTop: 14 }}>
              <Aviso nivel="error">{(guardar.error as Error).message}</Aviso>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

// ===================================================================================
// Lista de productos
// ===================================================================================
export default function PanelProductos({ puedeEditar }: { puedeEditar: boolean }) {
  const productos = useQuery({
    queryKey: ['maestros-productos'],
    queryFn: listarProductos,
  });
  const [ficha, setFicha] = useState<{ abierto: boolean; codigo: string | null }>({
    abierto: false,
    codigo: null,
  });

  const columnas = [
    {
      clave: 'codigo_interno',
      encabezado: 'Código',
      celda: (p: ProductoListado) => (
        <span className="t-mono t-strong">{p.codigo_interno}</span>
      ),
    },
    {
      clave: 'descripcion',
      encabezado: 'Descripción',
      celda: (p: ProductoListado) => <span className="t-strong">{p.descripcion}</span>,
    },
    {
      clave: 'categoria',
      encabezado: 'Categoría',
      celda: (p: ProductoListado) => (
        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
          {ETIQUETA_CATEGORIA[p.categoria]}
        </span>
      ),
    },
    {
      clave: 'marca',
      encabezado: 'Marca',
      celda: (p: ProductoListado) =>
        p.marca ? (
          <span className="t-sec">{p.marca}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'presentacion',
      encabezado: 'Presentación',
      celda: (p: ProductoListado) =>
        p.presentacion ? (
          <span className="t-sec">{p.presentacion}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'unidad_base',
      encabezado: 'Unidad base',
      celda: (p: ProductoListado) =>
        p.unidad_base ? (
          <span className="t-sec">{p.unidad_base}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'condicion_conservacion',
      encabezado: 'Conservación',
      celda: (p: ProductoListado) => (
        <span className="t-sec">
          {ETIQUETA_CONSERVACION[p.condicion_conservacion] ?? p.condicion_conservacion}
        </span>
      ),
    },
    {
      clave: 'stock_minimo',
      encabezado: 'Stock mín.',
      centrar: true,
      celda: (p: ProductoListado) => p.stock_minimo,
    },
    {
      clave: 'existencia',
      encabezado: 'Existencia',
      centrar: true,
      celda: (p: ProductoListado) => p.existencia,
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (p: ProductoListado) => <ChipEstadoActivo estado={p.estado} />,
    },
    {
      clave: 'abrir',
      encabezado: '',
      centrar: true,
      celda: (p: ProductoListado) => (
        <Boton
          variante="secundaria"
          tamano="pequeno"
          icono={<IconoOjo />}
          onClick={() => setFicha({ abierto: true, codigo: p.codigo_interno })}
        >
          Abrir
        </Boton>
      ),
    },
  ];

  return (
    <>
      <Tarjeta
        titulo="Maestro de productos"
        subtitulo="El código interno se asigna automáticamente; el inventario no se valoriza"
        ajustada
        acciones={
          puedeEditar ? (
            <Boton
              variante="principal"
              tamano="pequeno"
              icono={<IconoMas />}
              onClick={() => setFicha({ abierto: true, codigo: null })}
            >
              Crear producto
            </Boton>
          ) : undefined
        }
      >
        {productos.status === 'pending' && (
          <div className="placeholder">Cargando los productos…</div>
        )}
        {productos.status === 'error' && (
          <Aviso nivel="error" titulo="No fue posible cargar los productos">
            La consulta a la base no respondió. Verifique su conexión y vuelva a intentar;
            si el problema persiste, avise al administrador del sistema.
          </Aviso>
        )}
        {productos.status === 'success' && (
          <Tabla
            columnas={columnas}
            filas={productos.data}
            claveFila={(p) => p.codigo_interno}
            vacio="Aún no hay productos registrados."
            fijarEncabezado
          />
        )}
      </Tarjeta>

      {ficha.abierto && (
        <FichaProducto
          codigo={ficha.codigo}
          puedeEditar={puedeEditar}
          alCerrar={() => setFicha({ abierto: false, codigo: null })}
        />
      )}
    </>
  );
}
