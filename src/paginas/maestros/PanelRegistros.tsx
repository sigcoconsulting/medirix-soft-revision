import { useQuery } from '@tanstack/react-query';
import { listarTodosRegistros, type RegistroConProducto } from '../../api/maestros';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Tabla from '../../componentes/datos/Tabla';
import { ChipEstadoRegistro } from './comunes';

// Pestana consolidada de registros sanitarios (Paso 8, M03). Es una vista de solo lectura que
// reune, en una sola tabla, todos los registros sanitarios de todos los productos. No se edita
// aqui: el alta y la correccion de estado de un registro ocurren dentro de la ficha del producto,
// porque un registro siempre pertenece a un producto. Un mismo producto puede amparar varios
// registros vigentes a la vez (criterio 5 de M03), de modo que un producto puede aparecer en
// varias filas. La lectura la acota la politica registro_sanitario_lectura de la base; esta capa
// no filtra nada. El volumen esperado es pequeno (doscientas referencias), de modo que traerlos
// todos y mostrarlos sin paginar no introduce complejidad injustificada (CLAUDE.md, numeral 3).

// Una fecha ISO (AAAA-MM-DD) se muestra tal cual; una fecha ausente se muestra con guion tenue.
function textoFecha(valor: string | null) {
  return valor ? (
    <span className="t-mono">{valor}</span>
  ) : (
    <span className="t-sec">—</span>
  );
}

export default function PanelRegistros() {
  const registros = useQuery({
    queryKey: ['maestros-registros'],
    queryFn: listarTodosRegistros,
  });

  const columnas = [
    {
      clave: 'producto',
      encabezado: 'Producto',
      celda: (r: RegistroConProducto) => (
        <span>
          <span className="t-mono t-sec">{r.producto_codigo}</span>{' '}
          {r.producto_descripcion ?? ''}
        </span>
      ),
    },
    {
      clave: 'numero',
      encabezado: 'Número de registro',
      celda: (r: RegistroConProducto) => <span className="t-strong">{r.numero}</span>,
    },
    {
      clave: 'titular',
      encabezado: 'Titular',
      celda: (r: RegistroConProducto) =>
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
      celda: (r: RegistroConProducto) => textoFecha(r.fecha_expedicion),
    },
    {
      clave: 'fecha_vencimiento',
      encabezado: 'Vencimiento',
      centrar: true,
      celda: (r: RegistroConProducto) => textoFecha(r.fecha_vencimiento),
    },
    {
      clave: 'estado',
      encabezado: 'Estado',
      celda: (r: RegistroConProducto) => <ChipEstadoRegistro estado={r.estado} />,
    },
  ];

  return (
    <Tarjeta
      titulo="Registros sanitarios"
      subtitulo="Vista consolidada de todos los productos; se editan desde la ficha de cada producto"
      ajustada
    >
      {registros.status === 'pending' && (
        <div className="placeholder">Cargando los registros sanitarios…</div>
      )}
      {registros.status === 'error' && (
        <div className="placeholder">No fue posible cargar los registros sanitarios.</div>
      )}
      {registros.status === 'success' && (
        <Tabla
          columnas={columnas}
          filas={registros.data}
          claveFila={(r) => String(r.id)}
          vacio="Aún no hay registros sanitarios capturados."
          fijarEncabezado
        />
      )}
    </Tarjeta>
  );
}
