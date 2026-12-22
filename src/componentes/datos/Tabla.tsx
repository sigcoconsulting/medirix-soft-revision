import type { ReactNode } from 'react';

// Tabla de datos. Envuelve las clases de tabla de aplicacion.css (encabezado gris, sin relleno
// alterno de filas, numeros tabulares). Se define por columnas: cada columna sabe su encabezado,
// como extraer y dibujar su celda, y su alineacion. Cuando la tabla puede ser larga, `fijarEncabezado`
// la envuelve en un contenedor con desplazamiento propio y deja el encabezado visible al recorrerla.
//
// No ordena ni pagina por si misma: el volumen esperado por cliente es pequeno (doscientas
// referencias, cincuenta movimientos al mes; CLAUDE.md, numeral 3), de modo que no se introduce
// complejidad que ese volumen no justifica.

export interface ColumnaTabla<F> {
  clave: string;
  encabezado: string;
  // Dibuja la celda a partir de la fila. Si se omite, se muestra fila[clave] tal cual.
  celda?: (fila: F) => ReactNode;
  // Alineacion del contenido. Por defecto a la izquierda.
  centrar?: boolean;
  // Alineacion a la derecha, para columnas de cantidad. No es lo mismo que centrar: las cifras
  // tabulares de la hoja de estilos dan a los digitos el mismo ancho, pero solo alinean de verdad
  // si la columna va a la derecha. Si se declaran las dos, manda esta.
  numerica?: boolean;
}

// Clase de alineacion de una columna, resuelta en un solo lugar para el encabezado y la celda.
function claseAlineacion<F>(c: ColumnaTabla<F>): string | undefined {
  if (c.numerica) {
    return 'num';
  }
  return c.centrar ? 'ctr' : undefined;
}

interface Props<F> {
  columnas: ColumnaTabla<F>[];
  filas: F[];
  // Clave estable de cada fila, para el atributo key de React.
  claveFila: (fila: F, indice: number) => string;
  // Texto a mostrar cuando no hay filas.
  vacio?: string;
  // Envuelve la tabla con encabezado fijo y desplazamiento vertical propio.
  fijarEncabezado?: boolean;
}

export default function Tabla<F>({
  columnas,
  filas,
  claveFila,
  vacio = 'Sin registros.',
  fijarEncabezado,
}: Props<F>) {
  const tabla = (
    <table>
      <thead>
        <tr>
          {columnas.map((c) => (
            <th key={c.clave} className={claseAlineacion(c)}>
              {c.encabezado}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.length === 0 ? (
          <tr>
            <td className="t-sec" colSpan={columnas.length}>
              {vacio}
            </td>
          </tr>
        ) : (
          filas.map((fila, i) => (
            <tr key={claveFila(fila, i)}>
              {columnas.map((c) => (
                <td key={c.clave} className={claseAlineacion(c)}>
                  {c.celda ? c.celda(fila) : ((fila as Record<string, ReactNode>)[c.clave] ?? '')}
                </td>
              ))}
            </tr>
          ))
        )}
      </tbody>
    </table>
  );

  return fijarEncabezado ? <div className="tabla-scroll">{tabla}</div> : tabla;
}
