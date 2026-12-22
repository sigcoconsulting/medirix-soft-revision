import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  listarActasEntrega,
  type ActaEntregaListado,
  type EstadoSolicitud,
  type EstadoDocumento,
} from '../../api/salida';
import type { ColumnaTabla } from '../../componentes/datos/Tabla';
import { useSesion, usePermiso } from '../../contexto/SesionContexto';
import { formatearFecha } from '../../dominio/fechas';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla from '../../componentes/datos/Tabla';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import { IconoMas, IconoActa } from '../../componentes/Iconos';
import AccionAnular from '../../componentes/documentos/AccionAnular';
import NuevaSalida from './NuevaSalida';
import DisparadorImpresionActaEntrega from './DisparadorImpresionActaEntrega';

// Pantalla del modulo de salidas y acta de entrega (Paso 12, M07, maqueta 10_salida). Este es
// el listado de actas de entrega; la captura de la salida es NuevaSalida.
//
// NINGUN DATO DE ESTA PANTALLA SE ESCRIBE AQUI. El acta se graba invocando registrar_salida y
// documento, documento_linea, movimiento_kardex, solicitud y solicitud_linea estan cerradas a
// escritura directa (CLAUDE.md, numeral critico 4). El inventario no se valoriza: ningun
// indicador ni columna de esta pantalla transporta valor (regla innegociable 9).

function ChipEstadoDoc({ estado }: { estado: EstadoDocumento }) {
  switch (estado) {
    case 'anulada':
      return <Chip color="negro">Anulada</Chip>;
    case 'borrador':
      return <Chip color="gris">Borrador</Chip>;
    case 'cerrada':
    default:
      return <Chip color="verde">Cerrada</Chip>;
  }
}

function ChipSolicitud({ estado }: { estado: EstadoSolicitud | null }) {
  switch (estado) {
    case 'atendida':
      return <Chip color="verde">Atendida</Chip>;
    case 'parcial':
      return <Chip color="amarillo">Parcial</Chip>;
    case 'cerrada':
      return <Chip color="gris">Cerrada</Chip>;
    case 'abierta':
      return <Chip color="info">Abierta</Chip>;
    default:
      return <span className="t-sec">—</span>;
  }
}

export default function Salidas() {
  const { almacenActivo } = useSesion();
  const puedeCrear = usePermiso('salidas', 'crear');
  const [creando, setCreando] = useState(false);
  const [imprimirConsecutivo, setImprimirConsecutivo] = useState<string | null>(null);

  const actas = useQuery({ queryKey: ['actas-entrega'], queryFn: listarActasEntrega });

  const columnas: ColumnaTabla<ActaEntregaListado>[] = [
    {
      clave: 'consecutivo',
      encabezado: 'Acta',
      celda: (r) => <span className="t-mono t-strong">{r.consecutivo}</span>,
    },
    {
      clave: 'fecha_documento',
      encabezado: 'Fecha',
      celda: (r) => formatearFecha(r.fecha_documento),
    },
    {
      clave: 'area_nombre',
      encabezado: 'Área',
      celda: (r) => r.area_nombre ?? <span className="t-sec">—</span>,
    },
    {
      clave: 'persona_solicita',
      encabezado: 'Solicitó',
      celda: (r) => r.persona_solicita ?? <span className="t-sec">—</span>,
    },
    {
      clave: 'almacen_nombre',
      encabezado: 'Almacén',
      celda: (r) => r.almacen_nombre ?? r.almacen_origen,
    },
    {
      clave: 'entregado',
      encabezado: 'Entregado / Solicitado',
      centrar: true,
      celda: (r) => (
        <span className={r.total_entregado < r.total_solicitado ? 't-strong' : ''}>
          {r.total_entregado} / {r.total_solicitado}
        </span>
      ),
    },
    {
      clave: 'estado_solicitud',
      encabezado: 'Solicitud',
      celda: (r) => <ChipSolicitud estado={r.estado_solicitud} />,
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (r) => <ChipEstadoDoc estado={r.estado} />,
    },
    {
      clave: 'responsable',
      encabezado: 'Responsable',
      celda: (r) => r.responsable_nombre ?? <span className="t-sec">—</span>,
    },
    {
      clave: 'acciones',
      encabezado: '',
      celda: (r) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Boton
            variante="secundaria"
            tamano="pequeno"
            icono={<IconoActa />}
            onClick={() => setImprimirConsecutivo(r.consecutivo)}
          >
            Imprimir
          </Boton>
          {/* La anulacion solo se dibuja para quien tiene documentos/anular y solo sobre un acta
              CERRADA: el propio componente lo decide y no devuelve nada en los demas casos
              (decision D12). La barrera es anular_documento, que rechaza con MDPER. */}
          <AccionAnular
            consecutivo={r.consecutivo}
            tipoLegible="el acta de entrega"
            estado={r.estado}
            invalidar={[['actas-entrega'], ['kardex'], ['lotes-almacen']]}
          />
        </div>
      ),
    },
  ];

  return (
    <Pagina
      titulo="Salidas y entregas"
      descripcion="Cada acta deja constancia de lo que salió del almacén, a qué área se entregó y en qué cantidad. Al grabar, el inventario queda afectado de inmediato. El inventario no se valoriza: el acta no transporta ningún dato de valor."
      acciones={
        puedeCrear && almacenActivo ? (
          <Boton
            variante="principal"
            icono={<IconoMas />}
            onClick={() => setCreando((v) => !v)}
          >
            {creando ? 'Ocultar formulario' : 'Registrar salida'}
          </Boton>
        ) : undefined
      }
    >
      {creando && almacenActivo && (
        <div style={{ marginBottom: 18 }}>
          <NuevaSalida
            almacenActivo={almacenActivo.codigo}
            alCancelar={() => setCreando(false)}
            alGrabado={(consecutivo) => {
              setCreando(false);
              setImprimirConsecutivo(consecutivo);
            }}
          />
        </div>
      )}

      {!puedeCrear && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="informacion" titulo="Consulta sin registro">
            Su perfil permite consultar las actas pero no registrar salidas. El registro
            lo reservan las políticas de la base a quien tiene el permiso de creación de
            salidas.
          </Aviso>
        </div>
      )}

      {!almacenActivo && puedeCrear && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="advertencia" titulo="Sin almacén seleccionado">
            Seleccione un almacén en la barra superior para poder registrar salidas.
          </Aviso>
        </div>
      )}

      <Tarjeta
        titulo="Actas de entrega"
        subtitulo="Ordenadas del consecutivo más reciente al más antiguo"
        ajustada
      >
        {actas.status === 'pending' && (
          <div className="placeholder">Cargando las actas de entrega…</div>
        )}
        {actas.status === 'error' && (
          <Aviso nivel="error" titulo="No fue posible cargar las actas">
            La consulta a la base no respondió. Verifique su conexión y vuelva a intentar;
            si el problema persiste, avise al administrador del sistema.
          </Aviso>
        )}
        {actas.status === 'success' && (
          <Tabla
            columnas={columnas}
            filas={actas.data}
            claveFila={(r) => r.consecutivo}
            vacio="Aún no hay actas de entrega registradas."
            fijarEncabezado
          />
        )}
      </Tarjeta>

      {imprimirConsecutivo && (
        <DisparadorImpresionActaEntrega
          consecutivo={imprimirConsecutivo}
          alTerminar={() => setImprimirConsecutivo(null)}
        />
      )}
    </Pagina>
  );
}
