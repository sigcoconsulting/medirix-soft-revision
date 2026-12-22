import type { ReactNode, SelectHTMLAttributes } from 'react';

// Campo de seleccion. Usa el elemento nativo <select> del navegador a proposito: su menu
// desplegable es accesible, navegable con teclado y conocido por el operario sin que haya que
// reconstruirlo. Solo se le aplica la apariencia .inp de aplicacion.css (docs/06, decision sobre
// dependencias: Radix se reservo para modal y pestanas; aqui basta lo nativo).
//
// Las opciones se declaran como una lista de valor y etiqueta. Comparte con Campo la estructura
// .f, el asterisco de obligatoriedad, la pista y el estado de error; la obligatoriedad real la
// imponen la base y la validacion, nunca esta marca.

export interface OpcionSeleccion {
  valor: string;
  etiqueta: string;
}

interface Props extends Omit<
  SelectHTMLAttributes<HTMLSelectElement>,
  'className' | 'id'
> {
  id: string;
  etiqueta: string;
  opciones: OpcionSeleccion[];
  // Texto de la opcion vacia inicial (por ejemplo "Seleccione..."). Si se omite, no se agrega.
  marcador?: string;
  obligatorio?: boolean;
  ayuda?: ReactNode;
  error?: ReactNode;
}

export default function CampoSeleccion({
  id,
  etiqueta,
  opciones,
  marcador,
  obligatorio,
  ayuda,
  error,
  ...resto
}: Props) {
  return (
    <div className="f">
      <label htmlFor={id}>
        {etiqueta}
        {obligatorio ? <span className="req">*</span> : null}
      </label>
      <select
        id={id}
        className={error ? 'inp err' : 'inp'}
        aria-invalid={error ? true : undefined}
        {...resto}
      >
        {marcador ? <option value="">{marcador}</option> : null}
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.etiqueta}
          </option>
        ))}
      </select>
      {error ? (
        <div className="hint err">{error}</div>
      ) : ayuda ? (
        <div className="hint">{ayuda}</div>
      ) : null}
    </div>
  );
}
