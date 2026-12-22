import type { CSSProperties, ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listarUsuarios } from '../../api/usuarios';
import type { OpcionSeleccion } from '../../componentes/formulario/CampoSeleccion';
import Chip from '../../componentes/comunicacion/Chip';
import { IconoSi, IconoNo, IconoInfo, IconoVencidos } from '../../componentes/Iconos';
import type {
  EstadoActivo,
  EstadoVigenciaProveedor,
  TipoAlmacen,
  TipoUnidad,
} from '../../api/maestros';

// Piezas que comparten los seis paneles del modulo de maestros (Paso 8, M03): los rotulos
// legibles de cada enumerado, los chips de estado y el selector de responsable. Se agrupan aqui
// para que cada panel importe lo mismo y ningun rotulo quede escrito dos veces de forma distinta.
// Ninguna de estas piezas impone una regla: la obligatoriedad y el ciclo de vida los imponen la
// base y sus politicas (CLAUDE.md, numeral 4); aqui solo se nombra lo que la base ya decidio.

// ===================================================================================
// Rotulos legibles de los enumerados
// ===================================================================================
export const ETIQUETA_TIPO_ALMACEN: Record<TipoAlmacen, string> = {
  general: 'Almacén general',
  subalmacen_area: 'Subalmacén de área',
  cuarentena: 'Cuarentena',
};

export const ETIQUETA_ESTADO_VIGENCIA: Record<EstadoVigenciaProveedor, string> = {
  en_evaluacion: 'En evaluación',
  aprobado: 'Aprobado y vigente',
  suspendido: 'Suspendido',
  inactivo: 'Inactivo',
};

// El enum condicion_conservacion es el unico resto del descartado modulo de cadena de frio: es un
// atributo informativo del producto (migracion 0005, CLAUDE.md numeral 7). Sus tres valores.
export const ETIQUETA_CONSERVACION: Record<string, string> = {
  ambiente_menor_25: 'Ambiente controlado, menor a 25 °C',
  refrigerado_2_8: 'Refrigerado 2 a 8 °C',
  congelado: 'Congelado',
};

export const ETIQUETA_TIPO_UNIDAD: Record<TipoUnidad, string> = {
  base: 'Base',
  comercial: 'Comercial',
  normativa: 'Normativa',
};

export const ETIQUETA_ESTADO_REGISTRO: Record<string, string> = {
  vigente: 'Vigente',
  vencido: 'Vencido',
  na_rs: 'No aplica',
};

// ===================================================================================
// Opciones para los campos de seleccion
// ===================================================================================
export const OPCIONES_TIPO_ALMACEN: OpcionSeleccion[] = (
  Object.keys(ETIQUETA_TIPO_ALMACEN) as TipoAlmacen[]
).map((v) => ({ valor: v, etiqueta: ETIQUETA_TIPO_ALMACEN[v] }));

export const OPCIONES_ESTADO_VIGENCIA: OpcionSeleccion[] = (
  Object.keys(ETIQUETA_ESTADO_VIGENCIA) as EstadoVigenciaProveedor[]
).map((v) => ({ valor: v, etiqueta: ETIQUETA_ESTADO_VIGENCIA[v] }));

export const OPCIONES_CONSERVACION: OpcionSeleccion[] = Object.keys(
  ETIQUETA_CONSERVACION,
).map((v) => ({ valor: v, etiqueta: ETIQUETA_CONSERVACION[v] ?? v }));

export const OPCIONES_ESTADO_ACTIVO: OpcionSeleccion[] = [
  { valor: 'activo', etiqueta: 'Activo' },
  { valor: 'inactivo', etiqueta: 'Inactivo' },
];

export const OPCIONES_ESTADO_REGISTRO: OpcionSeleccion[] = Object.keys(
  ETIQUETA_ESTADO_REGISTRO,
).map((v) => ({ valor: v, etiqueta: ETIQUETA_ESTADO_REGISTRO[v] ?? v }));

// La clase de riesgo del dispositivo medico y la del reactivo usan escalas distintas, por eso son
// dos campos separados (migracion 0011). El dispositivo usa la escala del Decreto 4725 de 2005
// (I, IIa, IIb, III); el reactivo usa la del articulo 3 del Decreto 3770 de 2004 (I, II, III),
// fijada en la migracion 0021.
export const OPCIONES_CLASE_RIESGO: OpcionSeleccion[] = [
  { valor: 'I', etiqueta: 'Clase I' },
  { valor: 'IIa', etiqueta: 'Clase IIa' },
  { valor: 'IIb', etiqueta: 'Clase IIb' },
  { valor: 'III', etiqueta: 'Clase III' },
];

export const OPCIONES_CLASE_RIESGO_REACTIVO: OpcionSeleccion[] = [
  { valor: 'I', etiqueta: 'Categoría I (bajo riesgo)' },
  { valor: 'II', etiqueta: 'Categoría II (mediano riesgo)' },
  { valor: 'III', etiqueta: 'Categoría III (alto riesgo)' },
];

// ===================================================================================
// Chips de estado
// ===================================================================================
export function ChipEstadoActivo({ estado }: { estado: EstadoActivo }) {
  return estado === 'activo' ? (
    <Chip color="verde" icono={<IconoSi />}>
      Activo
    </Chip>
  ) : (
    <Chip color="gris" icono={<IconoNo />}>
      Inactivo
    </Chip>
  );
}

// El proveedor interno se distingue del resto: representa a la propia IPS y existe solo para la
// carga del inventario inicial. Como la paleta aprobada no tiene el color teal de la maqueta, se
// usa el color informativo (docs/06, decision del Paso 6: no se agregan colores nuevos).
export function ChipVigenciaProveedor({
  estado,
  esInterno,
}: {
  estado: EstadoVigenciaProveedor;
  esInterno: boolean;
}) {
  if (esInterno) {
    return (
      <Chip color="info" icono={<IconoInfo />}>
        Interno, inventario inicial
      </Chip>
    );
  }
  switch (estado) {
    case 'aprobado':
      return (
        <Chip color="verde" icono={<IconoSi />}>
          Aprobado y vigente
        </Chip>
      );
    case 'en_evaluacion':
      return (
        <Chip color="amarillo" icono={<IconoInfo />}>
          En evaluación
        </Chip>
      );
    case 'suspendido':
      return (
        <Chip color="rojo" icono={<IconoVencidos />}>
          Suspendido
        </Chip>
      );
    default:
      return (
        <Chip color="gris" icono={<IconoNo />}>
          Inactivo
        </Chip>
      );
  }
}

export function ChipEstadoRegistro({ estado }: { estado: string }) {
  switch (estado) {
    case 'vigente':
      return (
        <Chip color="verde" icono={<IconoSi />}>
          Vigente
        </Chip>
      );
    case 'vencido':
      return (
        <Chip color="negro" icono={<IconoVencidos />}>
          Vencido
        </Chip>
      );
    default:
      return <Chip color="gris">No aplica</Chip>;
  }
}

// ===================================================================================
// Piezas de maquetacion compartidas
// ===================================================================================
// La hoja global define la rejilla de dos columnas (.g2) pero no las de tres ni cuatro, ni el
// mini-titulo de seccion ni el separador que la maqueta usa dentro de las fichas. En vez de
// agregar clases nuevas a la hoja (decision del Paso 6: no se amplia el sistema de diseno por un
// solo modulo), se reproducen aqui con estilo en linea calcado de los tokens existentes, de modo
// que los seis paneles compongan sus fichas sin repetir el mismo estilo en cada archivo.
export const REJILLA_3: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(3, 1fr)',
  gap: 14,
};

export const REJILLA_4: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(4, 1fr)',
  gap: 14,
};

export function MiniTitulo({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        fontSize: 12.5,
        fontWeight: 700,
        color: 'var(--texto)',
        margin: '4px 0 10px',
      }}
    >
      {children}
    </div>
  );
}

export function Separador() {
  return <div style={{ height: 1, background: 'var(--borde)', margin: '16px 0' }} />;
}

// ===================================================================================
// Selector de responsable
// ===================================================================================
// Opciones de usuario para los campos de responsable (almacen, area). La lectura la acota la
// politica de la tabla usuario: un usuario corriente solo se ve a si mismo, el superadministrador
// ve a todos (Paso 5). Como responsable_id es anulable, que la lista venga recortada no impide
// guardar; solo limita a quien puede elegirse. Se expone un gancho para no repetir la consulta.
export function useOpcionesResponsable(): {
  opciones: OpcionSeleccion[];
  cargando: boolean;
} {
  const usuarios = useQuery({ queryKey: ['maestros-usuarios'], queryFn: listarUsuarios });
  const opciones = (usuarios.data ?? []).map((u) => ({
    valor: u.id,
    etiqueta: u.nombre_completo,
  }));
  return { opciones, cargando: usuarios.status === 'pending' };
}
