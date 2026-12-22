// Validacion del logotipo institucional en la interfaz (Paso 7, M02).
//
// Esta funcion es pura: recibe los metadatos ya medidos de una imagen y devuelve la lista de
// requisitos que incumple, cada uno con su mensaje. No lee archivos ni toca la red; medir la
// imagen (tipo, tamano, ancho, transparencia) es tarea del componente que la carga, que luego
// entrega aqui esos datos para juzgarlos. Separar la medicion del juicio permite probar el juicio
// sin un navegador.
//
// DOS GRAVEDADES, Y POR QUE IMPORTAN (CLAUDE.md, numeral 4; Paso 7, punto 1). Los requisitos se
// dividen en dos clases que NO son lo mismo:
//
//   - 'barrera': integridad del dato. El formato aceptado y el tamano maximo tambien se imponen
//     como restricciones en la base (migraciones 0015 y 0047: chk_logotipo_solo_png,
//     chk_logotipo_tamano, chk_logotipo_firma_png). Aqui se repiten SOLO para dar aviso inmediato al operario; la
//     barrera real vive en la base y no se puede eludir desde el navegador. Si estos fallan, la
//     base rechazaria la escritura de todas formas.
//
//   - 'recomendacion': calidad de la imagen. El ancho minimo y el fondo transparente NO se
//     imponen en la base: son juicios sobre como se vera el logotipo en el acta impresa, no
//     reglas de integridad. Una imagen angosta no corrompe nada, solo se vera pixelada. Por eso
//     la base no los verifica y se documentan como comodidad de la interfaz.
//
// La pantalla, por decision de producto, no registra una version que incumpla CUALQUIER requisito
// -barrera o recomendacion-, para que no entre al sistema un logotipo de mala calidad; pero la
// distincion de gravedad queda en el mensaje para que el operario entienda si el problema es de
// integridad (lo rechazaria la base) o de calidad (lo rechaza la pantalla por criterio).

export type RequisitoLogotipo = 'formato' | 'tamano' | 'ancho' | 'transparencia';

export type GravedadRequisito = 'barrera' | 'recomendacion';

export interface MetadatosLogotipo {
  // Tipo declarado de la imagen (por ejemplo 'image/png').
  tipoMime: string;
  // Longitud del contenido en base64, la MISMA unidad que la restriccion de tamano de la base.
  longitudBase64: number;
  // Ancho y alto en pixeles. Nulos para SVG, que es vectorial y escala sin perder calidad.
  ancho: number | null;
  alto: number | null;
  // Verdadero si la imagen tiene zonas transparentes. Nulo si no se pudo determinar (por ejemplo SVG).
  transparente: boolean | null;
}

export interface ProblemaLogotipo {
  requisito: RequisitoLogotipo;
  gravedad: GravedadRequisito;
  mensaje: string;
}

// Formatos admitidos. Coincide con chk_logotipo_solo_png de la migracion 0047.
// NOTA DE IMPLEMENTACION. 2026-11-27. Orden 18A. Hasta la migracion 0047 se admitia tambien SVG. Se
// retiro porque un SVG es un documento XML que puede llevar codigo ejecutable (elementos script,
// manejadores de eventos, enlaces javascript:). Dentro de una etiqueta img el navegador no lo
// ejecuta, pero el mismo contenido abierto directamente, descargado o reutilizado en otro contexto
// si. Un PNG es solo una matriz de pixeles.
export const FORMATOS_LOGOTIPO = ['image/png'] as const;

// Tope de tamano en caracteres base64. Coincide con chk_logotipo_tamano de la migracion 0015
// (unos 512 KB de imagen decodificada).
export const LONGITUD_BASE64_MAXIMA = 700000;

// Ancho minimo recomendado en pixeles para que el logotipo no se vea pixelado en el acta impresa.
// Es una recomendacion de calidad, no una barrera de la base.
export const ANCHO_MINIMO_LOGOTIPO = 400;

// Juzga los metadatos de una imagen y devuelve los requisitos incumplidos. Una lista vacia
// significa que la imagen es apta.
export function validarLogotipo(meta: MetadatosLogotipo): ProblemaLogotipo[] {
  const problemas: ProblemaLogotipo[] = [];

  // Barrera: formato. Solo PNG (migracion 0047).
  if (!FORMATOS_LOGOTIPO.includes(meta.tipoMime as (typeof FORMATOS_LOGOTIPO)[number])) {
    problemas.push({
      requisito: 'formato',
      gravedad: 'barrera',
      mensaje:
        'El formato no es admitido. Cargue una imagen PNG; por seguridad no se admiten SVG ni otros formatos que puedan contener código.',
    });
  }

  // Barrera: tamano. Mismo tope que la restriccion de la base.
  if (meta.longitudBase64 < 1) {
    problemas.push({
      requisito: 'tamano',
      gravedad: 'barrera',
      mensaje: 'El archivo esta vacio. Cargue una imagen valida.',
    });
  } else if (meta.longitudBase64 > LONGITUD_BASE64_MAXIMA) {
    problemas.push({
      requisito: 'tamano',
      gravedad: 'barrera',
      mensaje:
        'La imagen supera el tamano maximo de 512 KB. Use una version mas liviana del logotipo.',
    });
  }

  // Recomendacion: ancho minimo. Solo aplica cuando el ancho se pudo medir.
  if (meta.ancho !== null && meta.ancho < ANCHO_MINIMO_LOGOTIPO) {
    problemas.push({
      requisito: 'ancho',
      gravedad: 'recomendacion',
      mensaje: `El ancho es de ${meta.ancho} px, por debajo del minimo recomendado de ${ANCHO_MINIMO_LOGOTIPO} px. Una imagen mas angosta se vera pixelada en el acta impresa.`,
    });
  }

  // Recomendacion: fondo transparente. Solo se senala cuando se pudo determinar y es opaco.
  if (meta.transparente === false) {
    problemas.push({
      requisito: 'transparencia',
      gravedad: 'recomendacion',
      mensaje:
        'La imagen no tiene fondo transparente. Un fondo opaco puede verse como un recuadro sobre el documento; se recomienda un PNG con transparencia.',
    });
  }

  return problemas;
}
