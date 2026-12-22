import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  aplicarMascaraFecha,
  fechaEntradaAIso,
  fechaIsoAEntrada,
} from '../../dominio/fechas';

// Campo de fecha con mascara DD/MM/AAAA. Antes era un <input type="date">, que delega el formato al
// navegador: en un equipo configurado en ingles el control nativo muestra la fecha como MM/DD/AAAA y
// contradice el DD/MM/AAAA que usa el resto de la aplicacion (encabezado, tablas, documentos
// impresos). El formato del control nativo no se puede forzar desde HTML, de modo que este campo pasa
// a ser un texto con mascara que siempre se ve y se escribe en DD/MM/AAAA, sin depender del idioma del
// equipo.
//
// CONTRATO. El valor que entra y sale (prop value, callback onChange) es siempre ISO AAAA-MM-DD, que
// es el formato que la base entiende; la traduccion a DD/MM/AAAA es solo de presentacion. onChange
// recibe el ISO cuando la fecha esta completa y es un dia real del calendario, o cadena vacia mientras
// no lo este (el operario esta a mitad de escribir, o tecleo un dia inexistente): la pantalla
// interpreta la cadena vacia como "aun no hay fecha valida" y mantiene el boton de grabar inhabilitado.
//
// La comparacion que decide si un lote esta vencido se hace siempre contra el reloj de la base, no
// contra esta entrada ni contra el reloj del equipo (CLAUDE.md, numeral 4). Este control solo captura
// la fecha impresa en el empaque.

interface Props {
  id: string;
  etiqueta: string;
  obligatorio?: boolean;
  ayuda?: ReactNode;
  error?: ReactNode;
  soloLectura?: boolean;
  disabled?: boolean;
  value?: string;
  onChange?: (iso: string) => void;
}

export default function CampoFecha({
  id,
  etiqueta,
  obligatorio,
  ayuda,
  error,
  soloLectura,
  disabled,
  value,
  onChange,
}: Props) {
  // El texto visible (DD/MM/AAAA) es estado local; el ISO es la fuente de verdad que vive en la
  // pantalla. Se arranca desde el ISO recibido.
  const [texto, setTexto] = useState(() => fechaIsoAEntrada(value));
  const [errorFecha, setErrorFecha] = useState(false);

  // Resincroniza el texto cuando el ISO cambia por fuera (reseteo del formulario, carga de un valor).
  // Solo se reescribe si el ISO del texto actual no coincide con el nuevo value, para no pisar lo que
  // el operario esta escribiendo a mitad de camino.
  useEffect(() => {
    const isoActual = fechaEntradaAIso(texto);
    const isoNuevo = value ?? '';
    if (isoActual !== isoNuevo) {
      setTexto(fechaIsoAEntrada(value));
      setErrorFecha(false);
    }
    // texto se excluye a proposito: este efecto solo reacciona a cambios externos de value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const hayError = error || errorFecha;
  const clase = hayError ? 'inp err' : soloLectura ? 'inp ro' : 'inp';

  function alEscribir(e: React.ChangeEvent<HTMLInputElement>) {
    const visible = aplicarMascaraFecha(e.target.value);
    setTexto(visible);
    setErrorFecha(false);
    onChange?.(fechaEntradaAIso(visible));
  }

  function alSalir() {
    if (soloLectura || disabled) return;
    const completa = texto.length === 10;
    setErrorFecha(completa && fechaEntradaAIso(texto) === '');
  }

  return (
    <div className="f">
      <label htmlFor={id}>
        {etiqueta}
        {obligatorio ? <span className="req">*</span> : null}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        placeholder="DD/MM/AAAA"
        className={clase}
        value={texto}
        readOnly={soloLectura}
        disabled={disabled}
        maxLength={10}
        onChange={alEscribir}
        onBlur={alSalir}
        aria-invalid={hayError ? true : undefined}
      />
      {errorFecha && !error ? (
        <div className="hint err">Fecha no válida</div>
      ) : error ? (
        <div className="hint err">{error}</div>
      ) : ayuda ? (
        <div className="hint">{ayuda}</div>
      ) : null}
    </div>
  );
}
