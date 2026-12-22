// Formato de fecha y hora para la interfaz: DD/MM/AAAA HH:MM, como en la maqueta. El valor
// de entrada es una marca temporal del servidor (ISO con zona). Para una marca ausente
// devuelve un guion, no una fecha inventada.
export function formatearFechaHora(iso: string | null): string {
  if (!iso) {
    return '—';
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    return '—';
  }
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const aaaa = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${aaaa} ${hh}:${mi}`;
}

// Formato de fecha sin hora para campos de tipo date (AAAA-MM-DD), como la fecha del documento
// de una orden de pedido. Se parte la cadena en lugar de construir un Date para evitar el desfase
// de zona horaria que, en husos al oeste de Greenwich, correria 'AAAA-MM-DD' al dia anterior al
// interpretarla como medianoche UTC. Una fecha ausente o mal formada devuelve un guion, no una
// fecha inventada.
export function formatearFecha(fecha: string | null): string {
  if (!fecha) {
    return '—';
  }
  const partes = fecha.slice(0, 10).split('-');
  if (partes.length !== 3) {
    return '—';
  }
  const [aaaa, mm, dd] = partes;
  return `${dd}/${mm}/${aaaa}`;
}

// Conversiones para el campo de fecha con mascara DD/MM/AAAA (CampoFecha). El navegador muestra el
// control de fecha nativo en el formato del sistema operativo, que en un equipo en ingles sale como
// MM/DD/AAAA y contradice el DD/MM/AAAA que usa el resto de la aplicacion. Por eso CampoFecha dejo de
// ser un <input type="date"> y pasa a ser un texto con mascara: estas funciones traducen entre lo que
// el operario escribe (DD/MM/AAAA) y el valor ISO (AAAA-MM-DD) que viaja a la base, que es el unico
// formato que la base entiende y que no depende del idioma del equipo.

// ISO (AAAA-MM-DD) a lo que se muestra en el campo (DD/MM/AAAA). Un valor ausente o mal formado
// devuelve cadena vacia: el campo queda en blanco, no con una fecha inventada.
export function fechaIsoAEntrada(iso: string | null | undefined): string {
  if (!iso) {
    return '';
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) {
    return '';
  }
  return `${m[3]}/${m[2]}/${m[1]}`;
}

// Lo que se muestra en el campo (DD/MM/AAAA) a ISO (AAAA-MM-DD). Solo devuelve un ISO cuando la fecha
// esta completa y es un dia real del calendario (rechaza 31/02 o 00/00); en cualquier otro caso
// devuelve cadena vacia, que la pantalla interpreta como "aun no hay fecha valida".
export function fechaEntradaAIso(entrada: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(entrada.trim());
  if (!m) {
    return '';
  }
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const aaaa = Number(m[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || aaaa < 1) {
    return '';
  }
  // Se verifica que el dia exista en ese mes y ano (descarta 31 de abril, 29 de febrero no bisiesto).
  const d = new Date(aaaa, mm - 1, dd);
  if (d.getFullYear() !== aaaa || d.getMonth() !== mm - 1 || d.getDate() !== dd) {
    return '';
  }
  return `${m[3]}-${m[2]}-${m[1]}`;
}

// Aplica la mascara DD/MM/AAAA a lo que el operario va escribiendo: conserva solo digitos (hasta
// ocho) e inserta las barras en su lugar. Permite escribir sin teclear las barras y corrige el
// pegado de una fecha con separadores distintos.
export function aplicarMascaraFecha(texto: string): string {
  const digitos = texto.replace(/\D/g, '').slice(0, 8);
  const dd = digitos.slice(0, 2);
  const mm = digitos.slice(2, 4);
  const aaaa = digitos.slice(4, 8);
  let salida = dd;
  if (digitos.length >= 2) {
    salida = dd + '/' + mm;
  }
  if (digitos.length >= 4) {
    salida = dd + '/' + mm + '/' + aaaa;
  }
  return salida;
}
