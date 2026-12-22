// =================================================================================================
// MODO IMPRESION DE UN DOCUMENTO: UN SOLO CONTEXTO DE PAGINA EN TODO EL ARBOL
// =================================================================================================
// NOTA DE IMPLEMENTACION. 2026-11-25, Paso 17A. Decision de Claude a partir del diagnostico del
// propietario, sujeta a su revision. NO CONFIRMADA REIMPRIMIENDO: solo el propietario puede
// imprimir, y la restriccion 6 y la 8 de documentos impresos de CLAUDE.md exigen confirmar todo
// diagnostico de impresion contando las paginas del PDF que sale de la aplicacion real.
//
// QUE PROBLEMA RESUELVE. Los cuatro documentos salian con una SEGUNDA HOJA EN BLANCO, y el dato que
// el propietario aporto al reimprimir desde la aplicacion es el que orienta la causa: esa hoja sale
// SIEMPRE EN CARTA VERTICAL -el tamano por omision- incluso cuando el documento es el acta de
// recepcion en carta horizontal o el acta de entrega en media carta. Una hoja con un papel que
// ningun documento declara no puede venir del contexto de pagina del documento: viene del contexto
// POR OMISION. Y hay un contexto por omision porque, hasta aqui, la cadena de ancestros estaba
// partida en dos: `html`, `body` y el contenedor del portal (`.documento-impresion`) no declaraban
// pagina alguna, de modo que pertenecian a la pagina por omision, mientras el documento declaraba la
// suya con nombre (`page: acta`, `page: orden`, ...). Un cambio del valor de `page` entre una caja y
// su descendiente genera un salto de pagina forzado, y la caja que queda del lado por omision se
// pagina con el papel por omision: carta vertical, sin una gota de tinta.
//
// LA CORRECCION ES ELIMINAR EL CAMBIO DE CONTEXTO, NO COMPENSARLO. Mientras se imprime, el elemento
// raiz lleva el atributo `data-papel` con el nombre de la pagina del documento en curso, y la hoja
// de impresion asigna ESA MISMA pagina con nombre a `html`, a `body` y al contenedor del portal. La
// propiedad `page` se hereda, de modo que con el atributo puesto en la raiz no queda en el arbol
// ninguna caja en el contexto por omision y no hay dos contextos entre los que saltar.
//
// POR QUE UN ATRIBUTO EN LA RAIZ Y NO `:has()`. El Paso 16 intento declarar la pagina con nombre en
// `html` y en `body` con cuatro pares de selectores `:has()`, deduciendo el documento en curso de la
// clase del documento montado; aquellos pares se retiraron porque la medicion en PDF del caso minimo
// los desmintio. Aqui el dato no se deduce: lo pone de forma explicita quien dispara la impresion,
// que es el unico que lo sabe con certeza, y se retira al terminar. Es ademas observable desde una
// prueba de interfaz -jsdom no aplica `@font-face` ni calcula cajas, pero si lee un atributo-, de
// modo que el encendido y el apagado quedan demostrados aunque la hoja de papel no se pueda medir.
//
// EL APAGADO IMPORTA TANTO COMO EL ENCENDIDO. Si el atributo quedara puesto despues de imprimir, la
// siguiente impresion de OTRA pantalla -la vista previa del catalogo, por ejemplo, que no activa el
// modo de documento- heredaria un papel que no es el suyo. De ahi que `desactivarModoImpresion`
// retire las dos marcas y que los cuatro disparadores la invoquen tanto en `afterprint` como en la
// limpieza del efecto.

// Las cuatro paginas con nombre que declara src/estilos/impresion.css, una por documento. El
// guardian scripts/verificar-tamano-pagina-impresion.mjs exige que esas cuatro existan en la hoja y
// que su papel corresponda a un papel real, de modo que esta lista y la hoja no pueden divergir sin
// que la cadena se detenga.
export const PAPELES_DOCUMENTO = ['orden', 'acta', 'entrega', 'conteo'] as const;

export type PapelDocumento = (typeof PAPELES_DOCUMENTO)[number];

// Clase que oculta el armazon de la aplicacion y muestra el documento. Vive aqui, en un solo sitio,
// para que ningun disparador la escriba a mano.
export const CLASE_MODO_IMPRESION = 'imprimiendo-documento';

// Atributo del elemento raiz que nombra la pagina con nombre del documento en curso.
export const ATRIBUTO_PAPEL = 'data-papel';

export function activarModoImpresion(papel: PapelDocumento): void {
  document.body.classList.add(CLASE_MODO_IMPRESION);
  document.documentElement.setAttribute(ATRIBUTO_PAPEL, papel);
}

export function desactivarModoImpresion(): void {
  document.body.classList.remove(CLASE_MODO_IMPRESION);
  document.documentElement.removeAttribute(ATRIBUTO_PAPEL);
}
