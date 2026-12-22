import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErrorExportacion,
  descargarExportacion,
  exportarDatos,
  listarHistorialExportaciones,
  refrescarTrasExportar,
} from '../../api/exportacion';
import type { FilaHistorialExportacion } from '../../api/exportacion';
import { obtenerEncabezadoTablero } from '../../api/tablero';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import IndicadorClave from '../../componentes/datos/IndicadorClave';
import Tabla from '../../componentes/datos/Tabla';
import type { ColumnaTabla } from '../../componentes/datos/Tabla';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import {
  IconoCandado,
  IconoDocumento,
  IconoExportar,
  IconoReloj,
} from '../../componentes/Iconos';
import { usePermiso } from '../../contexto/SesionContexto';
import { formatearFechaHora } from '../../dominio/fechas';

// =================================================================================================
// EXPORTAR DATOS (M11, Paso 17B, maqueta diseno/maqueta/22_respaldo.html)
// =================================================================================================
// La pantalla explica las dos capas de proteccion, ofrece la descarga de la totalidad de los datos y
// muestra el historial de exportaciones. No calcula nada: el archivo, el conteo por tabla, el total y
// el historial los devuelve la base (numeral critico 7). Lo unico que hace con las cifras es agrupar
// las tablas del ultimo conteo en los cinco componentes de la maqueta, que es presentacion.
//
// FUERA DE ALCANCE POR DECISION DEL PROPIETARIO (Paso 17B, parte 1). La maqueta dibuja ademas
// «Exportar solo el kardex», «Exportar historial» y una columna de tamano del archivo. No se
// construyen: el kardex ya se exporta a Excel desde su propia pantalla, y el tamano solo se conoce
// cuando el archivo esta armado, de modo que guardarlo despues haria que la fila de historial de la
// base difiriera de la copia que viaja dentro del archivo.

const COMPONENTES: Array<{ nombre: string; descripcion: string; tablas: string[] }> = [
  {
    nombre: 'Movimientos de kardex',
    descripcion: 'Histórico completo de entradas y salidas por producto, lote y almacén.',
    tablas: ['public.movimiento_kardex'],
  },
  {
    nombre: 'Documentos y detalle',
    descripcion:
      'Actas de recepción y entrega, órdenes, traslados, devoluciones, bajas, ajustes, solicitudes y tomas de inventario.',
    tablas: [
      'public.documento',
      'public.documento_linea',
      'public.solicitud',
      'public.solicitud_linea',
      'public.solicitud_aprobacion',
      'public.toma_inventario',
      'public.toma_inventario_linea',
    ],
  },
  {
    nombre: 'Maestros',
    descripcion:
      'Productos, registros sanitarios, proveedores, almacenes, áreas, plantillas y unidades.',
    tablas: [
      'public.producto',
      'public.registro_sanitario',
      'public.proveedor',
      'public.almacen',
      'public.area_servicio',
      'public.area_plantilla_item',
      'public.unidad_medida',
    ],
  },
  {
    nombre: 'Configuración',
    descripcion:
      'Datos de la institución, logotipo, parámetros y numeración de consecutivos.',
    tablas: [
      'public.configuracion_institucion',
      'public.logotipo_version',
      'public.parametro',
      'interno.consecutivo_control',
    ],
  },
  {
    nombre: 'Usuarios y bitácora',
    descripcion:
      'Usuarios, permisos, almacenes asignados, historial de exportaciones y registro de auditoría. No incluye contraseñas.',
    tablas: [
      'public.usuario',
      'public.permiso',
      'public.usuario_almacen',
      'public.exportacion',
      'public.bitacora',
    ],
  },
];

// Formato de cifras enteras con separador de miles. Es un numero, no una marca de tiempo: la zona
// horaria no interviene.
const FORMATO_CIFRA = new Intl.NumberFormat('es-CO');
const cifra = (n: number) => FORMATO_CIFRA.format(n);

function mensajeDeError(error: unknown): string {
  if (error instanceof ErrorExportacion && error.codigo === 'MDPER') {
    return 'Su usuario no tiene la facultad de exportar los datos. Pídala al superadministrador.';
  }
  if (error instanceof ErrorExportacion && error.codigo === 'MDSES') {
    return 'Su sesión no está activa. Vuelva a iniciar sesión e intente de nuevo.';
  }
  return `No se pudo completar la exportación: ${
    error instanceof Error ? error.message : String(error)
  }. Intente de nuevo; si persiste, informe al administrador.`;
}

export default function Respaldo() {
  const puedeExportar = usePermiso('exportacion', 'ejecutar');
  const consultas = useQueryClient();
  const [descargado, setDescargado] = useState<string | null>(null);

  const historial = useQuery({
    queryKey: ['historial-exportaciones'],
    queryFn: listarHistorialExportaciones,
    enabled: puedeExportar,
  });
  const encabezado = useQuery({
    queryKey: ['tablero-encabezado'],
    queryFn: obtenerEncabezadoTablero,
  });

  const exportar = useMutation({
    mutationFn: exportarDatos,
    onSuccess: async (archivo) => {
      setDescargado(descargarExportacion(archivo));
      await refrescarTrasExportar(consultas);
    },
  });

  const filas = historial.data ?? [];
  const ultima = filas[0] ?? null;
  const diasParametro = encabezado.data?.dias_parametro ?? null;

  const columnasHistorial: ColumnaTabla<FilaHistorialExportacion>[] = [
    {
      clave: 'fecha_hora',
      encabezado: 'Fecha y hora',
      celda: (f) => <span className="t-mono">{formatearFechaHora(f.fecha_hora)}</span>,
    },
    {
      clave: 'usuario',
      encabezado: 'Usuario',
      celda: (f) => f.usuario_nombre ?? 'Usuario no identificado',
    },
    {
      clave: 'total_registros',
      encabezado: 'Registros',
      numerica: true,
      celda: (f) => cifra(f.total_registros),
    },
  ];

  const filasContenido = COMPONENTES.map((c) => ({
    ...c,
    registros: ultima?.conteo_por_tabla
      ? c.tablas.reduce((s, t) => s + Number(ultima.conteo_por_tabla?.[t] ?? 0), 0)
      : null,
  }));

  const botonExportar = puedeExportar ? (
    <Boton
      icono={<IconoExportar />}
      disabled={exportar.isPending}
      onClick={() => {
        setDescargado(null);
        exportar.mutate();
      }}
    >
      {exportar.isPending ? 'Exportando…' : 'Exportar datos'}
    </Boton>
  ) : null;

  return (
    <Pagina
      titulo="Exportar datos"
      descripcion="La institución puede descargar la totalidad de su información en formato abierto en cualquier momento. El respaldo automático de la base de datos corre por cuenta del proveedor del servicio."
      acciones={botonExportar}
    >
      {!puedeExportar ? (
        <Aviso nivel="informacion" titulo="Exportación reservada">
          La exportación de los datos la realizan el superadministrador y el líder de
          almacén. Si necesita una copia, solicítela a uno de ellos.
        </Aviso>
      ) : null}

      {exportar.isError ? (
        <Aviso nivel="error" titulo="La exportación no se completó">
          {mensajeDeError(exportar.error)}
        </Aviso>
      ) : null}

      {descargado ? (
        <Aviso nivel="exito" titulo="Exportación registrada">
          Se descargó el archivo {descargado}. Guárdelo en un lugar con acceso controlado:
          contiene nombres y correos del personal.
        </Aviso>
      ) : null}

      {puedeExportar ? (
        <div className="grid g4">
          <IndicadorClave
            rotulo="Última exportación"
            icono={<IconoExportar />}
            estado={ultima ? 'ok' : 'alerta'}
            valor={ultima ? formatearFechaHora(ultima.fecha_hora) : 'Ninguna'}
            pie={
              ultima
                ? `Descargada por ${ultima.usuario_nombre ?? 'usuario no identificado'}`
                : 'No hay exportaciones registradas'
            }
          />
          <IndicadorClave
            rotulo="Registros en la última copia"
            icono={<IconoDocumento />}
            valor={ultima ? cifra(ultima.total_registros) : '—'}
            pie="Suma de todas las tablas"
          />
          <IndicadorClave
            rotulo="Respaldo automático"
            icono={<IconoReloj />}
            valor="Diario"
            pie="A cargo del proveedor, en el plan de pago"
          />
          <IndicadorClave
            rotulo="Exportaciones registradas"
            icono={<IconoDocumento />}
            valor={historial.data ? cifra(filas.length) : '—'}
            pie="Historial completo de la institución"
          />
        </div>
      ) : null}

      <div className="grid g2">
        <Tarjeta titulo="Dos capas de protección" icono={<IconoCandado />}>
          <div className="mini-t">Capa 1, respaldo automático del proveedor</div>
          <p className="t-sec">
            La base de datos genera respaldos diarios automáticos administrados por el
            proveedor del servicio. Es la protección principal y no requiere intervención
            de ningún usuario. Ese respaldo diario está garantizado solo en el plan de
            pago del proveedor, y se verifica al poner en marcha cada despliegue.
          </p>
          <div className="mini-t">Capa 2, exportación bajo su control</div>
          <p className="t-sec">
            El botón de exportación descarga la totalidad de los datos en un archivo
            abierto y legible (JSON), para que la institución conserve su propia copia
            donde decida. Es la garantía de que la información es suya y de que puede
            migrarla si cambia de proveedor. Cada exportación queda registrada con su
            fecha, hora y usuario.
          </p>
          <Aviso nivel="advertencia" titulo="El archivo contiene datos personales">
            Incluye nombres y correos del personal que usa el sistema. Guárdelo en un
            lugar con acceso controlado y no lo envíe por canales abiertos.
          </Aviso>
        </Tarjeta>

        <Tarjeta titulo="Contenido de la exportación" icono={<IconoDocumento />} ajustada>
          <Tabla
            columnas={[
              {
                clave: 'nombre',
                encabezado: 'Componente',
                celda: (c) => <span className="t-strong">{c.nombre}</span>,
              },
              {
                clave: 'descripcion',
                encabezado: 'Descripción',
                celda: (c) => <span className="t-sec">{c.descripcion}</span>,
              },
              {
                clave: 'registros',
                encabezado: 'En la última copia',
                numerica: true,
                celda: (c) => (c.registros === null ? '—' : cifra(c.registros)),
              },
            ]}
            filas={filasContenido}
            claveFila={(c) => c.nombre}
          />
        </Tarjeta>
      </div>

      {puedeExportar ? (
        <Tarjeta titulo="Historial de exportaciones" icono={<IconoReloj />} ajustada>
          {historial.isError ? (
            <Aviso nivel="error" titulo="No se pudo consultar el historial">
              {mensajeDeError(historial.error)}
            </Aviso>
          ) : (
            <Tabla
              columnas={columnasHistorial}
              filas={filas}
              claveFila={(f) => String(f.id)}
              vacio={
                historial.isLoading
                  ? 'Consultando el historial…'
                  : 'Aún no hay exportaciones registradas.'
              }
            />
          )}
        </Tarjeta>
      ) : null}

      <Aviso
        nivel="advertencia"
        titulo="Una copia que nunca se ha restaurado no es una copia"
      >
        Antes de poner el sistema en operación real debe probarse al menos una vez la
        carga de un archivo exportado en un despliegue vacío. El tablero alerta si
        transcurren más de{' '}
        {diasParametro === null
          ? 'los días del parámetro'
          : `${cifra(diasParametro)} días`}{' '}
        sin ninguna exportación.
      </Aviso>
    </Pagina>
  );
}
