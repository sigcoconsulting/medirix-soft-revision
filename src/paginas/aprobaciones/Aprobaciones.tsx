import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarPendientes,
  listarDecididas,
  type SolicitudAprobacion,
} from '../../api/solicitudes';
import { listarAlmacenes } from '../../api/maestros';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import {
  obtenerParametros,
  mesesSemaforoVerde,
  mesesSemaforoAmarillo,
} from '../../api/parametros';
import { usePermiso, useSesion } from '../../contexto/SesionContexto';
import { formatearFechaHora } from '../../dominio/fechas';
import {
  etiquetaTipoSolicitud,
  cantidadConSentido,
  formatearEspera,
  textoEstadoSolicitud,
  mensajeDeLaDecision,
} from '../../dominio/solicitudes';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla, { type ColumnaTabla } from '../../componentes/datos/Tabla';
import IndicadorClave from '../../componentes/datos/IndicadorClave';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import DialogoDecision from '../../componentes/solicitudes/DialogoDecision';
import {
  IconoAprobaciones,
  IconoCandado,
  IconoReloj,
  IconoSi,
  IconoNo,
} from '../../componentes/Iconos';

// Bandeja de aprobaciones (Paso 14, M09, maqueta diseno/maqueta/06_aprobaciones.html).
//
// ES UNA BANDEJA UNICA PARA TODOS LOS TIPOS (decision D1 de la orden de etapa): bajas, ajustes y
// liberaciones de cuarentena. El aprobador tiene un solo sitio donde mirar lo que espera su
// decision, y el dialogo que la toma es el MISMO componente que usa la pantalla de cuarentena
// (src/componentes/solicitudes/DialogoDecision.tsx). Lo que cambia por tipo es el resumen y el
// efecto al aprobar, y los dos los resuelve la funcion de la base y los deriva
// src/dominio/solicitudes.ts.
//
// NO ES VISIBLE PARA QUIEN NO PUEDE DECIDIR (decision D12). La entrada del menu depende del permiso
// solicitudes/decidir (src/dominio/navegacion.tsx) y, si alguien escribe la ruta a mano, esta
// pantalla muestra el aviso de acceso no permitido en lugar de la bandeja. Eso es coherencia visual
// con la matriz, NUNCA la barrera: la barrera es decidir_solicitud, que rechaza con MDPER a quien no
// tiene la facultad y con MDDUA a quien intenta decidir su propia solicitud, venga de donde venga la
// llamada (CLAUDE.md, numeral critico 4).
//
// NINGUNA CIFRA SE CALCULA AQUI. El tiempo en espera lo resuelve la BASE en minutos, con su reloj
// (regla innegociable 4, decision D10); esta pantalla solo lo escribe en dias y horas. El saldo del
// lote llega de vw_saldo a traves de la vista.
//
// NINGUN ESTADO SE COMUNICA SOLO CON COLOR (regla R17). El inventario no se valoriza: ninguna cifra
// de esta pantalla transporta valor (regla innegociable 9).

function ChipDecision({ s }: { s: SolicitudAprobacion }) {
  if (s.estado === 'aprobada') {
    return (
      <Chip color="verde" icono={<IconoSi />}>
        {textoEstadoSolicitud(s)}
      </Chip>
    );
  }
  return (
    <Chip color="rojo" icono={<IconoNo />}>
      {textoEstadoSolicitud(s)}
    </Chip>
  );
}

export default function Aprobaciones() {
  const qc = useQueryClient();
  const puedeDecidir = usePermiso('solicitudes', 'decidir');
  // Identidad de quien mira, para no ofrecerle decidir su PROPIA solicitud: la aprobacion dual lo
  // prohibe y la base lo rechaza con MDDUA. Ofrecer el boton y fallar al confirmar funciona, pero
  // le hace perder el viaje y parece un defecto del sistema. Lo encontro la auditoria de interfaz.
  const { perfil } = useSesion();
  const [enRevision, setEnRevision] = useState<SolicitudAprobacion | null>(null);
  const [exito, setExito] = useState('');

  const pendientes = useQuery({
    queryKey: ['solicitudes', 'pendientes'],
    queryFn: listarPendientes,
    enabled: puedeDecidir,
  });
  const decididas = useQuery({
    queryKey: ['solicitudes', 'decididas'],
    queryFn: listarDecididas,
    enabled: puedeDecidir,
  });
  const almacenes = useQuery({
    queryKey: ['almacenes'],
    queryFn: listarAlmacenes,
    enabled: puedeDecidir,
  });
  // habilitado: puedeDecidir conserva la decision D12 del Paso 14: quien no puede decidir no
  // dispara NINGUNA consulta, ni siquiera la de la hora del servidor.
  const diaHoy = useHoyInstitucional({ habilitado: puedeDecidir });
  const parametros = useQuery({
    queryKey: ['parametros'],
    queryFn: obtenerParametros,
    enabled: puedeDecidir,
  });

  const almacenesGenerales = useMemo(
    () =>
      (almacenes.data ?? [])
        .filter((a) => a.tipo === 'general' && a.estado === 'activo')
        .map((a) => ({ codigo: a.codigo, nombre: a.nombre })),
    [almacenes.data],
  );

  // Quien no puede decidir no ve la bandeja: ni la tabla, ni los indicadores, ni el dialogo. Las
  // consultas de arriba llevan `enabled: puedeDecidir`, de modo que una ruta escrita a mano no
  // dispara ni una lectura: se devuelve el aviso y nada mas. Ocultar la pantalla es coherencia
  // visual con la matriz; la barrera sigue siendo MDPER en la base.
  if (!puedeDecidir) {
    return (
      <Pagina titulo="Aprobaciones">
        <Aviso nivel="advertencia" titulo="Acceso no permitido">
          Su perfil no tiene la facultad de decidir solicitudes, de modo que esta bandeja
          no le corresponde. Si cree que debería tenerla, solicítela al
          superadministrador. Las solicitudes que usted registre y su decisión los puede
          consultar en la pantalla de bajas y ajustes.
        </Aviso>
      </Pagina>
    );
  }

  const columnasPendientes: ColumnaTabla<SolicitudAprobacion>[] = [
    {
      clave: 'consecutivo',
      encabezado: 'Solicitud',
      celda: (s) => <span className="t-mono t-strong">{s.consecutivo}</span>,
    },
    {
      clave: 'fecha_solicitud',
      encabezado: 'Fecha',
      celda: (s) => (
        <span className="t-mono">{formatearFechaHora(s.fecha_solicitud)}</span>
      ),
    },
    {
      clave: 'tipo',
      encabezado: 'Tipo',
      celda: (s) => etiquetaTipoSolicitud(s.tipo, s.sentido_efectivo),
    },
    {
      clave: 'producto',
      encabezado: 'Producto',
      celda: (s) => (
        <>
          <div className="t-strong">{s.producto_descripcion}</div>
          <div className="t-sec t-mono">{s.producto_codigo}</div>
        </>
      ),
    },
    {
      clave: 'lote',
      encabezado: 'Lote',
      celda: (s) => <span className="t-mono">{s.lote ?? 'Sin lote'}</span>,
    },
    {
      clave: 'almacen',
      encabezado: 'Almacén',
      celda: (s) => s.almacen_nombre ?? s.almacen_codigo,
    },
    {
      clave: 'cantidad',
      encabezado: 'Cantidad',
      numerica: true,
      celda: (s) => cantidadConSentido(s.cantidad, s.tipo, s.sentido_efectivo),
    },
    {
      clave: 'solicitante',
      encabezado: 'Solicitada por',
      celda: (s) => s.solicitante_nombre ?? <span className="t-sec">No disponible</span>,
    },
    {
      clave: 'espera',
      encabezado: 'En espera',
      celda: (s) => (
        <Chip color="amarillo" icono={<IconoReloj />}>
          {formatearEspera(s.minutos_espera)}
        </Chip>
      ),
    },
    {
      clave: 'accion',
      encabezado: '',
      celda: (s) => {
        // La exencion es por TIPO, igual que en la base: una liberacion de cuarentena SI la puede
        // decidir quien la pidio, por la decision tomada en el Paso 13.
        const esPropia =
          s.tipo !== 'liberacion_cuarentena' && s.solicitante_id === (perfil?.id ?? null);
        if (esPropia) {
          return (
            <Chip color="gris" icono={<IconoCandado />}>
              Suya: la decide otra persona
            </Chip>
          );
        }
        return (
          <Boton
            variante="principal"
            tamano="pequeno"
            onClick={() => {
              setExito('');
              setEnRevision(s);
            }}
          >
            Revisar
          </Boton>
        );
      },
    },
  ];

  const columnasDecididas: ColumnaTabla<SolicitudAprobacion>[] = [
    {
      clave: 'consecutivo',
      encabezado: 'Solicitud',
      celda: (s) => <span className="t-mono t-strong">{s.consecutivo}</span>,
    },
    {
      clave: 'fecha_decision',
      encabezado: 'Fecha de decisión',
      celda: (s) => (
        <span className="t-mono">{formatearFechaHora(s.fecha_decision)}</span>
      ),
    },
    {
      clave: 'tipo',
      encabezado: 'Tipo',
      celda: (s) => etiquetaTipoSolicitud(s.tipo, s.sentido_efectivo),
    },
    {
      clave: 'producto',
      encabezado: 'Producto',
      celda: (s) => s.producto_descripcion,
    },
    {
      clave: 'lote',
      encabezado: 'Lote',
      celda: (s) => <span className="t-mono">{s.lote ?? 'Sin lote'}</span>,
    },
    {
      clave: 'cantidad',
      encabezado: 'Cantidad',
      numerica: true,
      celda: (s) => cantidadConSentido(s.cantidad, s.tipo, s.sentido_efectivo),
    },
    {
      clave: 'decision',
      encabezado: 'Decisión',
      celda: (s) => <ChipDecision s={s} />,
    },
    {
      clave: 'documento',
      encabezado: 'Documento generado',
      celda: (s) =>
        s.documento_generado ? (
          <span className="t-mono">{s.documento_generado}</span>
        ) : (
          <span className="t-sec">—</span>
        ),
    },
    {
      clave: 'tardanza',
      encabezado: 'Tardó',
      celda: (s) => <span className="t-sec">{formatearEspera(s.minutos_espera)}</span>,
    },
  ];

  const total = pendientes.data?.length ?? 0;
  // La mas antigua pendiente: es el dato que dice si la bandeja se esta atendiendo. Se toma del
  // maximo de minutos que la BASE calculo, sin restar fechas en el navegador.
  const masAntigua = (pendientes.data ?? []).reduce(
    (max, s) => (s.minutos_espera > max ? s.minutos_espera : max),
    0,
  );

  return (
    <Pagina
      titulo="Aprobaciones"
      descripcion="Solicitudes de baja, de ajuste de inventario y de liberación de cuarentena que requieren su decisión. Toda solicitud queda registrada de forma permanente con su motivo, su decisión, el usuario que decidió y la marca temporal del servidor."
    >
      {exito && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="exito" titulo="Decisión registrada">
            {exito}
          </Aviso>
        </div>
      )}

      <div
        className="grid"
        style={{ gridTemplateColumns: 'repeat(2, 1fr)', marginBottom: 16 }}
      >
        <IndicadorClave
          rotulo="Pendientes de mi aprobación"
          valor={total}
          pie={total === 1 ? '1 solicitud' : `${total} solicitudes`}
          estado={total > 0 ? 'alerta' : undefined}
          icono={<IconoAprobaciones />}
        />
        <IndicadorClave
          rotulo="La más antigua lleva"
          valor={total === 0 ? '—' : formatearEspera(masAntigua)}
          pie="Calculado con el reloj del servidor, no con el del equipo"
          icono={<IconoReloj />}
        />
      </div>

      <div style={{ marginBottom: 16 }}>
        <Aviso
          nivel="informacion"
          titulo="Qué ocurre mientras la solicitud está pendiente"
        >
          El lote involucrado, en ese almacén, queda bloqueado para despacho, para
          traslado, para liberación de cuarentena y para devolución al proveedor, de modo
          que un producto propuesto para baja por deterioro no pueda salir del almacén
          mientras se decide. El inventario no se afecta hasta que usted apruebe. Una
          solicitud que usted mismo haya registrado no la puede decidir: la aprobación
          dual exige dos personas.
        </Aviso>
      </div>

      <div style={{ marginBottom: 16 }}>
        <Tarjeta
          titulo="Pendientes de mi aprobación"
          subtitulo="De la más antigua a la más reciente"
          icono={<IconoCandado />}
          ajustada
        >
          {pendientes.status === 'pending' && (
            <div className="placeholder">Cargando las solicitudes pendientes…</div>
          )}
          {pendientes.status === 'error' && (
            <Aviso nivel="error" titulo="No fue posible cargar las solicitudes">
              La consulta a la base no respondió. Verifique su conexión y vuelva a
              intentar; si el problema persiste, avise al administrador del sistema.
            </Aviso>
          )}
          {pendientes.status === 'success' && (
            <Tabla
              columnas={columnasPendientes}
              filas={pendientes.data}
              claveFila={(s) => s.consecutivo}
              vacio="No hay solicitudes pendientes de decisión."
              fijarEncabezado
            />
          )}
        </Tarjeta>
      </div>

      <Tarjeta
        titulo="Decisiones recientes"
        subtitulo="Ningún registro grabado se borra: la solicitud decidida queda archivada con su motivo"
        icono={<IconoAprobaciones />}
        ajustada
      >
        {decididas.status === 'pending' && (
          <div className="placeholder">Cargando el histórico…</div>
        )}
        {decididas.status === 'error' && (
          <Aviso nivel="error" titulo="No fue posible cargar el histórico">
            La consulta a la base no respondió. Verifique su conexión y vuelva a intentar.
          </Aviso>
        )}
        {decididas.status === 'success' && (
          <Tabla
            columnas={columnasDecididas}
            filas={decididas.data}
            claveFila={(s) => s.consecutivo}
            vacio="Todavía no hay decisiones registradas."
            fijarEncabezado
          />
        )}
      </Tarjeta>

      <DialogoDecision
        solicitud={enRevision}
        alCerrar={() => setEnRevision(null)}
        alDecidido={(resultado, aprobada, decidida) => {
          qc.invalidateQueries({ queryKey: ['solicitudes'] });
          qc.invalidateQueries({ queryKey: ['cuarentena'] });
          qc.invalidateQueries({ queryKey: ['lotes-almacen'] });
          qc.invalidateQueries({ queryKey: ['baldes-bloqueados'] });
          // La pantalla de salidas guarda su propia lista de bloqueados bajo otra clave.
          qc.invalidateQueries({ queryKey: ['lotes-bloqueados'] });
          qc.invalidateQueries({ queryKey: ['kardex'] });
          setEnRevision(null);
          // El texto se DERIVA del tipo de la solicitud decidida y no se escribe aqui: una
          // liberacion rechazada deja el lote retenido y una baja rechazada lo libera del tramite,
          // que son dos hechos distintos. Ver mensajeDeLaDecision.
          setExito(mensajeDeLaDecision(decidida, aprobada, resultado));
        }}
        almacenesGenerales={almacenesGenerales}
        hoy={diaHoy.hoy}
        umbralVerdeMeses={mesesSemaforoVerde(parametros.data ?? {})}
        umbralAmarilloMeses={mesesSemaforoAmarillo(parametros.data ?? {})}
      />
    </Pagina>
  );
}
