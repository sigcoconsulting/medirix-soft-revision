import { cliente } from './cliente';

// =================================================================================================
// NOMBRE DEL USUARIO RESPONSABLE DE UN DOCUMENTO, RESUELTO POR LA BASE (asunto P48)
// =================================================================================================
// EL DEFECTO QUE CIERRA, Y POR QUE ES EL NUMERAL 7 DEL CONTRATO. Los listados de recepcion,
// salidas, ordenes, traslados y kardex resolvian el nombre del responsable asi:
//
//     const { data: usuarios } = await cliente.from('usuario').select('id, nombre_completo');
//
// La politica de lectura de la tabla `usuario` deja ver a cada identidad SOLO SU PROPIA FILA. De
// modo que esa consulta devuelve UNA fila -la de quien mira- y el mapa queda sin ninguno de los
// demas: la pantalla imprimia un guion para todo documento ajeno. El operario lee ese guion como
// «no hay responsable», cuando lo que hay es un responsable que la politica le oculta. Es el
// numeral 7 literal: una pantalla que deduce lo que muestra de una tabla recortada se degrada justo
// en el caso ajeno, y el defecto es INVISIBLE con un solo usuario, porque con el propio dato el
// mapa si trae el nombre.
//
// LA SALIDA NO ES ABRIR LA LECTURA DE `usuario`, que reserva correo, rol y estado con razon: es
// pedirle a la base la respuesta ya calculada. `nombres_de_usuario(uuid[])` (migracion 0044) es la
// variante por lote de `nombre_de_usuario(uuid)` que el Paso 14 creo para la bandeja de
// aprobaciones, y devuelve nombre y cargo, nada mas.
//
// POR QUE SE PIDEN SOLO LOS IDENTIFICADORES DEL LISTADO Y NO TODOS LOS USUARIOS. Un listado de
// doscientos documentos tiene cinco o seis responsables distintos. Se envia el conjunto sin
// repetidos, de modo que la respuesta es del tamano del numero de personas y no del de las filas.
//
// POR QUE UN FALLO AQUI NO TUMBA EL LISTADO. El nombre del responsable es un dato accesorio: los
// documentos, sus fechas y sus cantidades son el contenido del listado. Si la llamada falla
// -despliegue sin la migracion 0044 aplicada, red caida-, se devuelve un mapa vacio y la pantalla
// vuelve al guion, que es lo que mostraba antes. Lanzar aqui dejaria la pantalla entera en blanco
// por no poder resolver un nombre, lo cual es peor. Es la misma tolerancia que tenian las cinco
// capas que esta funcion reemplaza, que no comprobaban el error de su consulta.

export interface NombreYCargo {
  nombre: string;
  cargo: string | null;
}

// Mapa de identificador a nombre y cargo para el conjunto de usuarios indicado. Los nulos y los
// repetidos se descartan; con el conjunto vacio no se hace ninguna llamada.
export async function mapaNombresDeUsuario(
  ids: readonly (string | null | undefined)[],
): Promise<Map<string, NombreYCargo>> {
  const mapa = new Map<string, NombreYCargo>();
  const unicos = [
    ...new Set(ids.filter((v): v is string => typeof v === 'string' && v !== '')),
  ];
  if (unicos.length === 0) {
    return mapa;
  }
  const { data, error } = await cliente.rpc('nombres_de_usuario', { p_ids: unicos });
  if (error) {
    return mapa;
  }
  for (const fila of (data ?? []) as Record<string, unknown>[]) {
    const id = fila.id as string | null;
    const nombre = fila.nombre as string | null;
    if (id && nombre) {
      mapa.set(id, { nombre, cargo: (fila.cargo as string | null) ?? null });
    }
  }
  return mapa;
}

// Comodidad para las capas que solo muestran el nombre: el mismo mapa, con el nombre suelto.
export async function mapaNombresSolos(
  ids: readonly (string | null | undefined)[],
): Promise<Map<string, string>> {
  const completo = await mapaNombresDeUsuario(ids);
  const mapa = new Map<string, string>();
  for (const [id, valor] of completo) {
    mapa.set(id, valor.nombre);
  }
  return mapa;
}
