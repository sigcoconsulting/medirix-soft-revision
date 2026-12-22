import Pagina from '../../componentes/estructura/Pagina';
import Pestanas from '../../componentes/superficies/Pestanas';
import Aviso from '../../componentes/comunicacion/Aviso';
import { usePermiso } from '../../contexto/SesionContexto';
import PanelProductos from './PanelProductos';
import PanelRegistros from './PanelRegistros';
import PanelAlmacenes from './PanelAlmacenes';
import PanelProveedores from './PanelProveedores';
import PanelAreas from './PanelAreas';
import PanelUnidades from './PanelUnidades';

// Armazon del modulo de maestros (Paso 8, M03). Reune en seis pestanas los catalogos permanentes
// del sistema: productos, registros sanitarios, almacenes, proveedores, areas o servicios y
// unidades de medida. El orden y los rotulos siguen la maqueta. La edicion la habilita el permiso
// maestros/editar; quien solo tiene maestros/consultar ve todo pero sin botones de escritura. Esa
// distincion es comodidad de interfaz: la barrera real son las politicas de cada tabla y las
// funciones de producto, que exigen el permiso en la base (CLAUDE.md, numeral 4). El auxiliar de
// almacen, que no tiene maestros/editar, puede llegar a leer pero la base le rechaza toda
// escritura con el codigo 42501.

export default function Maestros() {
  const puedeEditar = usePermiso('maestros', 'editar');

  const pestanas = [
    {
      valor: 'productos',
      etiqueta: 'Productos',
      contenido: <PanelProductos puedeEditar={puedeEditar} />,
    },
    {
      valor: 'registros',
      etiqueta: 'Registros sanitarios',
      contenido: <PanelRegistros />,
    },
    {
      valor: 'almacenes',
      etiqueta: 'Almacenes',
      contenido: <PanelAlmacenes puedeEditar={puedeEditar} />,
    },
    {
      valor: 'proveedores',
      etiqueta: 'Proveedores',
      contenido: <PanelProveedores puedeEditar={puedeEditar} />,
    },
    {
      valor: 'areas',
      etiqueta: 'Áreas o servicios',
      contenido: <PanelAreas puedeEditar={puedeEditar} />,
    },
    {
      valor: 'unidades',
      etiqueta: 'Unidades de medida',
      contenido: <PanelUnidades puedeEditar={puedeEditar} />,
    },
  ];

  return (
    <Pagina
      titulo="Maestros"
      descripcion="Catálogos permanentes del inventario: productos, registros sanitarios, almacenes, proveedores, áreas y unidades de medida."
    >
      {!puedeEditar && (
        <div style={{ marginBottom: 16 }}>
          <Aviso nivel="informacion" titulo="Consulta sin edición">
            Su perfil permite consultar los maestros pero no modificarlos. La creación y
            edición las reservan las políticas de la base a quien tiene el permiso de
            edición de maestros.
          </Aviso>
        </div>
      )}
      <Pestanas pestanas={pestanas} />
    </Pagina>
  );
}
