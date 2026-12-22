// Espera a que esten disponibles las caras tipograficas que usan los documentos impresos, antes de
// abrir el dialogo de impresion.
//
// POR QUE EXISTE. 2026-11-02. Un defecto real llego al papel: el acta de recepcion salio impresa
// sin UNA SOLA palabra en negrita. El titulo, el numero del acta, las etiquetas del bloque del
// proveedor, los diecisiete encabezados de columna, los titulos de los bloques de firma y el nombre
// del auxiliar se fueron en blanco. Las cajas, los bordes y el relleno gris si se dibujaron, y todo
// lo que iba en peso normal se leia bien.
//
// La causa no estaba en la hoja de impresion. Los documentos se montan en un portal al body dentro
// de .documento-impresion, que en pantalla es display:none. Un subarbol oculto no genera cajas, y
// por lo tanto el navegador NUNCA pide las fuentes que ese subarbol necesita: se midio que la cara
// de peso 700 seguia en estado "unloaded" despues de trescientos milisegundos con el documento
// oculto. Al entrar en modo impresion el documento se destapa y el navegador necesita esa cara por
// primera vez, pero window.print() calcula el diseno de forma SINCRONA y una descarga no puede
// completarse dentro de esa llamada. Con font-display: block -como estaban declaradas las cuatro
// caras- el periodo de bloqueo pinta el texto de forma INVISIBLE mientras la fuente llega, y por eso
// cada letra de ese peso se fue al papel en blanco. Solo se perdio el peso 700 porque el armazon de
// la aplicacion usa 400, 500 y 600 por todas partes y esas caras ya estaban cargadas, mientras que
// el 700 aparece en pantalla unicamente en una insignia y en el asterisco de campo obligatorio: si
// el operario venia de un formulario la cara estaba tibia y el acta salia bien, y si imprimia
// directo desde el listado salia sin negritas. De ahi que el defecto pareciera intermitente.
//
// La correccion es doble y las dos mitades hacen falta. Aqui se pide explicitamente cada cara antes
// de imprimir, de modo que el documento no se manda al papel hasta que la tipografia este
// disponible. Y en src/estilos/fuentes.css las caras quedaron declaradas con font-display: swap, no
// block, para que una cara que no llegue produzca SUSTITUCION tipografica y no texto en blanco.
//
// LA ESPERA TIENE TOPE. Si una cara no llega nunca -red caida, archivo corrupto- el operario no
// puede quedarse con el boton de imprimir sin responder. Agotado el tope se imprime igual: con
// font-display: swap el papel sale con una tipografia sustituta en lugar de salir sin texto. Perder
// fidelidad tipografica es recuperable; perder palabras no lo es.

// Pesos que usan las plantillas impresas. El 700 es el que se perdio y el que esta espera protege;
// los demas van incluidos porque el documento tambien los usa y la misma causa los alcanzaria si
// manana el armazon dejara de pintarlos en pantalla.
export const PESOS_DE_LOS_DOCUMENTOS = ['400', '500', '600', '700'] as const;

// Tope de espera. Holgado frente a lo que tarda una cara servida desde el mismo origen (medido
// entre cinco y ocho milisegundos), y lo bastante corto para que el operario no perciba un boton
// que no responde.
export const TOPE_ESPERA_FUENTES_MS = 1500;

export type ResultadoEspera = 'cargadas' | 'tope_agotado' | 'sin_soporte';

// Conjunto de caras del documento. Se declara con lo minimo que esta pieza necesita para no
// depender de que el entorno de pruebas implemente toda la interfaz FontFaceSet.
type ConjuntoDeCaras = {
  load: (fuente: string) => Promise<unknown>;
};

type DocumentoConCaras = {
  documentElement: Element;
  fonts?: ConjuntoDeCaras;
};

// Primera familia declarada en el token --fuente. Se lee del CSS en lugar de cablear el nombre de
// la tipografia, de modo que si la institucion cambia de familia esta espera la sigue sin tocar
// codigo (CLAUDE.md, numeral 8).
export function familiaDeLosDocumentos(doc: DocumentoConCaras): string | null {
  const declarado = getComputedStyle(doc.documentElement)
    .getPropertyValue('--fuente')
    .trim();
  if (!declarado) {
    return null;
  }
  // El token declara una pila de familias separadas por coma; la primera es la que el navegador
  // usara si esta disponible, y es la que hay que pedir. El ?? '' no es decorativo: con
  // noUncheckedIndexedAccess el primer elemento es string | undefined, y un token mal formado debe
  // acabar en null -se imprime sin esperar- en lugar de romper la impresion.
  const primera = (declarado.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '');
  return primera.length > 0 ? primera : null;
}

export async function esperarFuentesDelDocumento(
  tope: number = TOPE_ESPERA_FUENTES_MS,
  doc: DocumentoConCaras = document,
): Promise<ResultadoEspera> {
  const caras = doc.fonts;
  // Un navegador sin FontFaceSet no puede anticipar la carga: se imprime sin esperar, que es el
  // comportamiento anterior. No se bloquea la impresion por no poder optimizarla.
  if (!caras || typeof caras.load !== 'function') {
    return 'sin_soporte';
  }
  const familia = familiaDeLosDocumentos(doc);
  if (familia === null) {
    return 'sin_soporte';
  }

  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const porTope = new Promise<ResultadoEspera>((resolver) => {
    temporizador = setTimeout(() => resolver('tope_agotado'), tope);
  });
  // allSettled y no all: una cara que falle no debe impedir que se impriman las demas, y el tope
  // cubre el caso de la que no responde nunca.
  const porCarga = Promise.allSettled(
    PESOS_DE_LOS_DOCUMENTOS.map((peso) => caras.load(`${peso} 12pt ${familia}`)),
  ).then<ResultadoEspera>(() => 'cargadas');

  try {
    return await Promise.race([porCarga, porTope]);
  } finally {
    clearTimeout(temporizador);
  }
}
