import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listarTraslados, type TrasladoListado } from '../../api/traslado';
import type { ColumnaTabla } from '../../componentes/datos/Tabla';
import { useSesion, usePermiso } from '../../contexto/SesionContexto';
import { formatearFecha } from '../../dominio/fechas';
import { etiquetaMotivoRetencion, etiquetaEstado } from '../../dominio/etiquetas';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla from '../../componentes/datos/Tabla';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import {
  IconoMas,
  IconoSi,
  IconoNo,
  IconoInfo,
  IconoCuarentena,
} from '../../componentes/Iconos';
import AccionAnular from '../../componentes/documentos/AccionAnular';
import NuevoTraslado from './NuevoTraslado';

// Pantalla del modulo de traslados entre almacenes (Paso 13, M08, maqueta
// diseno/maqueta/11_traslados.html). Este es el listado de traslados recientes; la captura del
// traslado es NuevoTraslado.
//
// NINGUN DATO DE ESTA PANTALLA SE ESCRIBE AQUI. El traslado se graba invocando registrar_traslado y
// documento, documento_linea y movimiento_kardex estan cerradas a escritura directa (CLAUDE.md,
// numeral critico 4). El inventario no se valoriza: ninguna columna de esta pantalla transporta
// valor (regla innegociable 9).

// El rotulo se resuelve con una rama POR CADA valor del enumerado estado_documento, y no con un
// «todo lo que no sea anulada es Confirmado». El enumerado tiene cinco valores y documento.estado
// nace con valor por omision 'borrador' (migracion 0006), de modo que un estado inesperado se
// mostraria como «Confirmado» y afirmaria un hecho que no ocurrio. Un traslado solo deberia nacer
// 'cerrada' -registrar_traslado no escribe otro valor-, y precisamente por eso cualquier otro estado
// merece verse tal cual: si aparece, es que algo escribio por una ruta que no conocemos.
function ChipEstadoDocumento({ estado }: { estado: string }) {
  switch (estado) {
    case 'cerrada':
      return (
        <Chip color="verde" icono={<IconoSi />}>
          Confirmado
        </Chip>
      );
    case 'anulada':
      return (
        <Chip color="negro" icono={<IconoNo />}>
          Anulada
        </Chip>
      );
    case 'borrador':
      return (
        <Chip color="gris" icono={<IconoInfo />}>
          Borrador
        </Chip>
      );
    default:
      return (
        <Chip color="info" icono={<IconoInfo />}>
          {etiquetaEstado(estado)}
        </Chip>
      );
  }
}

// Destino de la fila. Una devolucion al proveedor no tiene almacen de destino: sale de la
// institucion, y por eso se nombra al proveedor en esa columna, igual que hace la maqueta.
function destinoDeFila(fila: TrasladoListado): string {
  if (fila.tipo === 'devolucion') {
    return `Devolución al proveedor${fila.proveedor_nombre ? `: ${fila.proveedor_nombre}` : ''}`;
  }
  return fila.almacen_destino_nombre
    ? `${fila.almacen_destino} ${fila.almacen_destino_nombre}`
    : (fila.almacen_destino ?? '—');
}

export default function Traslados() {
  const { almacenActivo } = useSesion();
  const puedeCrear = usePermiso('traslados', 'crear');
  const [creando, setCreando] = useState(false);
  const [ultimoGrabado, setUltimoGrabado] = useState<string | null>(null);

  const traslados = useQuery({ queryKey: ['traslados'], queryFn: listarTraslados });

  const columnas: ColumnaTabla<TrasladoListado>[] = [
    {
      clave: 'consecutivo',
      encabezado: 'Documento',
      celda: (r) => <span className="t-mono t-strong">{r.consecutivo}</span>,
    },
    {
      clave: 'fecha_documento',
      encabezado: 'Fecha',
      celda: (r) => formatearFecha(r.fecha_documento),
    },
    {
      clave: 'origen',
      encabezado: 'Origen',
      celda: (r) =>
        r.almacen_origen_nombre
          ? `${r.almacen_origen} ${r.almacen_origen_nombre}`
          : (r.almacen_origen ?? <span className="t-sec">—</span>),
    },
    {
      clave: 'destino',
      encabezado: 'Destino',
      celda: (r) => destinoDeFila(r),
    },
    {
      clave: 'numero_lineas',
      encabezado: 'Líneas',
      // A la derecha, como la maqueta: es una cantidad, y centrada no alinearia los digitos entre
      // filas aunque sean tabulares.
      numerica: true,
      celda: (r) => r.numero_lineas,
    },
    {
      clave: 'motivo',
      encabezado: 'Motivo',
      celda: (r) => (
        <>
          {r.motivo_retencion && (
            <>
              <Chip color="amarillo" icono={<IconoCuarentena />}>
                {etiquetaMotivoRetencion(r.motivo_retencion)}
              </Chip>{' '}
            </>
          )}
          {r.justificacion ??
            (!r.motivo_retencion ? <span className="t-sec">—</span> : null)}
        </>
      ),
    },
    {
      clave: 'responsable',
      encabezado: 'Responsable',
      celda: (r) => r.responsable_nombre ?? <span className="t-sec">—</span>,
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (r) => <ChipEstadoDocumento estado={r.estado} />,
    },
    {
      clave: 'acciones',
      encabezado: '',
      // La anulacion es generica y alcanza por igual al traslado y a la devolucion (decision D6):
      // la reversion de un traslado son DOS movimientos inversos -deshace la salida del origen y la
      // entrada al destino- y la de una devolucion, uno. El componente solo se dibuja para quien
      // tiene documentos/anular y solo sobre un documento cerrado (decision D12); la barrera es
      // anular_documento, que rechaza con MDPER y con MDR16.
      celda: (r) => (
        <AccionAnular
          consecutivo={r.consecutivo}
          tipoLegible={r.tipo === 'devolucion' ? 'la devolución' : 'el traslado'}
          estado={r.estado}
          invalidar={[['traslados'], ['cuarentena'], ['kardex'], ['lotes-almacen']]}
        />
      ),
    },
  ];

  return (
    <Pagina
      titulo="Traslados entre almacenes"
      descripcion="El traslado mueve existencias entre almacenes del sistema y no descarga la existencia institucional. La salida a consumo es una operación distinta. El inventario no se valoriza: el traslado no transporta ningún dato de valor."
      acciones={
        puedeCrear && almacenActivo ? (
          <Boton
            variante="principal"
            icono={<IconoMas />}
            onClick={() => setCreando((v) => !v)}
          >
            {creando ? 'Ocultar formulario' : 'Registrar traslado'}
          </Boton>
        ) : undefined
      }
    >
      {ultimoGrabado && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="exito" titulo="Traslado confirmado">
            Se grabó el documento {ultimoGrabado}. El inventario quedó afectado de
            inmediato: una salida del almacén de origen y una entrada al de destino.
          </Aviso>
        </div>
      )}

      {creando && almacenActivo && (
        <div style={{ marginBottom: 18 }}>
          <NuevoTraslado
            almacenActivo={almacenActivo.codigo}
            alCancelar={() => setCreando(false)}
            alGrabado={(consecutivo) => {
              setCreando(false);
              setUltimoGrabado(consecutivo);
            }}
          />
        </div>
      )}

      {!puedeCrear && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="informacion" titulo="Consulta sin registro">
            Su perfil permite consultar los traslados pero no registrarlos. El registro lo
            reservan las políticas de la base a quien tiene el permiso de creación de
            traslados.
          </Aviso>
        </div>
      )}

      {!almacenActivo && puedeCrear && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="advertencia" titulo="Sin almacén seleccionado">
            Seleccione un almacén en la barra superior para poder registrar traslados.
          </Aviso>
        </div>
      )}

      <Tarjeta
        titulo="Traslados recientes"
        subtitulo="Incluye las devoluciones al proveedor originadas en cuarentena"
        ajustada
      >
        {traslados.status === 'pending' && (
          <div className="placeholder">Cargando los traslados…</div>
        )}
        {traslados.status === 'error' && (
          <Aviso nivel="error" titulo="No fue posible cargar los traslados">
            La consulta a la base no respondió. Verifique su conexión y vuelva a intentar;
            si el problema persiste, avise al administrador del sistema.
          </Aviso>
        )}
        {traslados.status === 'success' && (
          <Tabla
            columnas={columnas}
            filas={traslados.data}
            claveFila={(r) => r.consecutivo}
            vacio="Aún no hay traslados registrados."
            fijarEncabezado
          />
        )}
      </Tarjeta>
    </Pagina>
  );
}
