import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listarUnidades,
  crearUnidad,
  actualizarUnidad,
  type TipoUnidad,
  type UnidadMedida,
} from '../../api/maestros';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla from '../../componentes/datos/Tabla';
import Campo from '../../componentes/formulario/Campo';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import { IconoMas, IconoSi, IconoNo } from '../../componentes/Iconos';
import { ETIQUETA_TIPO_UNIDAD } from './comunes';
import type { OpcionSeleccion } from '../../componentes/formulario/CampoSeleccion';

// Pestana de unidades de medida. Las unidades no estan cableadas en el codigo (CLAUDE.md,
// numeral 8): se administran aqui y la base impone su unicidad por par (tipo, nombre). Una unidad
// de tipo base cuenta en el inventario; una comercial agrupa el empaque; una normativa es el dato
// informativo que exige el Estandar de Medicamentos. No se borran (regla R5): se dan de baja
// apagando "activo", de modo que dejan de ofrecerse para productos nuevos sin desamparar a los
// que ya las referencian. La escritura la gobiernan las politicas unidad_medida_insercion y
// unidad_medida_actualizacion, que exigen el permiso maestros/editar; el boton es comodidad.

const OPCIONES_TIPO: OpcionSeleccion[] = (
  Object.keys(ETIQUETA_TIPO_UNIDAD) as TipoUnidad[]
).map((v) => ({ valor: v, etiqueta: ETIQUETA_TIPO_UNIDAD[v] }));

export default function PanelUnidades({ puedeEditar }: { puedeEditar: boolean }) {
  const clienteConsultas = useQueryClient();
  const unidades = useQuery({ queryKey: ['maestros-unidades'], queryFn: listarUnidades });

  const [tipo, setTipo] = useState<TipoUnidad>('base');
  const [nombre, setNombre] = useState('');

  const crear = useMutation({
    mutationFn: () => crearUnidad({ tipo, nombre }),
    onSuccess: () => {
      setNombre('');
      void clienteConsultas.invalidateQueries({ queryKey: ['maestros-unidades'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
    },
  });

  const cambiarActivo = useMutation({
    mutationFn: (u: UnidadMedida) =>
      actualizarUnidad(u.id, { nombre: u.nombre, activo: !u.activo }),
    onSuccess: () => {
      void clienteConsultas.invalidateQueries({ queryKey: ['maestros-unidades'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
    },
  });

  const columnas = [
    {
      clave: 'tipo',
      encabezado: 'Tipo',
      celda: (u: UnidadMedida) => ETIQUETA_TIPO_UNIDAD[u.tipo],
    },
    {
      clave: 'nombre',
      encabezado: 'Nombre',
      celda: (u: UnidadMedida) => <span className="t-strong">{u.nombre}</span>,
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (u: UnidadMedida) =>
        u.activo ? (
          <Chip color="verde" icono={<IconoSi />}>
            Activa
          </Chip>
        ) : (
          <Chip color="gris" icono={<IconoNo />}>
            Inactiva
          </Chip>
        ),
    },
    {
      clave: 'accion',
      encabezado: '',
      centrar: true,
      celda: (u: UnidadMedida) =>
        puedeEditar ? (
          <Boton
            variante="secundaria"
            tamano="pequeno"
            disabled={cambiarActivo.isPending}
            onClick={() => cambiarActivo.mutate(u)}
          >
            {u.activo ? 'Dar de baja' : 'Reactivar'}
          </Boton>
        ) : null,
    },
  ];

  return (
    <div
      className="grid"
      style={{
        gridTemplateColumns: puedeEditar ? '1.6fr 1fr' : '1fr',
        gap: 18,
        alignItems: 'start',
      }}
    >
      <Tarjeta
        titulo="Unidades de medida"
        subtitulo="Base, comercial y normativa"
        ajustada
      >
        {unidades.status === 'pending' && (
          <div className="placeholder">Cargando las unidades…</div>
        )}
        {unidades.status === 'error' && (
          <div className="placeholder">No fue posible cargar las unidades.</div>
        )}
        {unidades.status === 'success' && (
          <Tabla
            columnas={columnas}
            filas={unidades.data}
            claveFila={(u) => String(u.id)}
            vacio="Aún no hay unidades registradas."
          />
        )}
      </Tarjeta>

      {/* La tarjeta de alta solo se muestra a quien puede editar. Para la consulta sin edicion no
          se muestra el panel deshabilitado (seria un segundo aviso redundante): el unico aviso de
          "Consulta sin edición" lo da la cabecera de Maestros. La barrera real vive en las politicas
          unidad_medida_insercion y _actualizacion de la base (CLAUDE.md, numeral 4). */}
      {puedeEditar && (
        <Tarjeta titulo="Agregar unidad" icono={<IconoMas />}>
          <CampoSeleccion
            id="unidad_tipo"
            etiqueta="Tipo"
            opciones={OPCIONES_TIPO}
            value={tipo}
            onChange={(e) => setTipo(e.target.value as TipoUnidad)}
            ayuda="La base cuenta siempre en la unidad base del producto."
          />
          <Campo
            id="unidad_nombre"
            etiqueta="Nombre"
            obligatorio
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            ayuda="Por ejemplo tableta, vial, caja por 100."
            error={
              crear.isError
                ? 'No fue posible crear la unidad. ¿Ya existe una con ese tipo y nombre?'
                : undefined
            }
          />
          {crear.isSuccess && (
            <div style={{ marginTop: 10 }}>
              <Aviso nivel="exito">La unidad quedó registrada.</Aviso>
            </div>
          )}
          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
            <Boton
              variante="principal"
              icono={<IconoMas />}
              disabled={nombre.trim() === '' || crear.isPending}
              onClick={() => crear.mutate()}
            >
              Agregar unidad
            </Boton>
          </div>
        </Tarjeta>
      )}
    </div>
  );
}
