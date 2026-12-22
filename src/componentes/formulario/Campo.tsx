import type { InputHTMLAttributes, ReactNode } from 'react';

// Campo de texto de una linea. Envuelve el patron .f de aplicacion.css: una etiqueta sobre un
// control .inp. Reune los cinco estados que la maqueta distingue:
//
//  - normal: captura corriente.
//  - error: borde rojo y una pista en rojo bajo el control (se pasa `error`).
//  - solo lectura: fondo gris y sin captura, pero el valor se lee y se copia (`soloLectura`).
//  - no aplica: la categoria no admite este campo (matriz de aplicabilidad, docs/04). Se
//    deshabilita, se tine en gris y se rotula NO APLICA. No es un campo vacio por descuido.
//  - obligatorio: un asterisco rojo junto a la etiqueta (`obligatorio`). Es un apoyo visual; la
//    obligatoriedad real la imponen la base y la validacion, nunca esta marca.
//
// El asterisco y el estado "no aplica" no deciden nada por si mismos: solo reflejan lo que la
// matriz y la validacion ya determinaron. La barrera real vive en la base (CLAUDE.md, numeral 4).

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'className' | 'id'> {
  id: string;
  etiqueta: string;
  // Asterisco de obligatoriedad junto a la etiqueta.
  obligatorio?: boolean;
  // Pista tenue bajo el control (ayuda o formato esperado).
  ayuda?: ReactNode;
  // Mensaje de error. Si esta presente, el control y la pista se tinen de rojo.
  error?: ReactNode;
  // Fondo gris y sin captura; el valor se sigue leyendo.
  soloLectura?: boolean;
  // La categoria no admite este campo: se deshabilita y se rotula NO APLICA.
  noAplica?: boolean;
}

export default function Campo({
  id,
  etiqueta,
  obligatorio,
  ayuda,
  error,
  soloLectura,
  noAplica,
  ...resto
}: Props) {
  const clase = noAplica ? 'inp na' : error ? 'inp err' : soloLectura ? 'inp ro' : 'inp';
  return (
    <div className="f">
      <label htmlFor={id}>
        {etiqueta}
        {obligatorio ? <span className="req">*</span> : null}
      </label>
      {noAplica ? (
        <div className="inp na" aria-disabled>
          NO APLICA
        </div>
      ) : (
        <input
          id={id}
          className={clase}
          readOnly={soloLectura}
          aria-invalid={error ? true : undefined}
          {...resto}
        />
      )}
      {error ? (
        <div className="hint err">{error}</div>
      ) : ayuda ? (
        <div className="hint">{ayuda}</div>
      ) : null}
    </div>
  );
}
