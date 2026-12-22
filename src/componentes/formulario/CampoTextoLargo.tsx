import type { ReactNode, TextareaHTMLAttributes } from 'react';

// Campo de texto largo (observaciones, justificaciones). Reusa el patron .f con un textarea que
// hereda la apariencia .inp pero crece en altura. Cuando se pasa `maximo`, muestra un contador
// de caracteres bajo el control; al superar el limite el contador se tine de rojo (.cuenta.exceso)
// y el control marca error, pero el contador por si solo no impide escribir: la restriccion dura
// vive en la base y en la validacion del formulario (CLAUDE.md, numeral 4).

interface Props extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'className' | 'id'
> {
  id: string;
  etiqueta: string;
  obligatorio?: boolean;
  ayuda?: ReactNode;
  error?: ReactNode;
  // Limite de caracteres; si se pasa, se muestra el contador actual/maximo.
  maximo?: number;
}

export default function CampoTextoLargo({
  id,
  etiqueta,
  obligatorio,
  ayuda,
  error,
  maximo,
  value,
  ...resto
}: Props) {
  const longitud = typeof value === 'string' ? value.length : 0;
  const exceso = maximo !== undefined && longitud > maximo;
  const clase = error || exceso ? 'inp err' : 'inp';
  return (
    <div className="f">
      <label htmlFor={id}>
        {etiqueta}
        {obligatorio ? <span className="req">*</span> : null}
      </label>
      <textarea
        id={id}
        className={clase}
        aria-invalid={error || exceso ? true : undefined}
        value={value}
        {...resto}
      />
      {error ? (
        <div className="hint err">{error}</div>
      ) : ayuda ? (
        <div className="hint">{ayuda}</div>
      ) : null}
      {maximo !== undefined ? (
        <div className={exceso ? 'cuenta exceso' : 'cuenta'}>
          {longitud} / {maximo}
        </div>
      ) : null}
    </div>
  );
}
