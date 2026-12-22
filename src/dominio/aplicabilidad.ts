// Logica de dominio de la matriz de aplicabilidad de campos por categoria de producto.
//
// Esta es la cara TypeScript de la fuente unica aplicabilidad.matriz.json: importa esa
// declaracion y expone los tipos, la MATRIZ y la funcion validarAplicabilidad que consume el
// formulario del maestro de producto para habilitar o deshabilitar campos y para validar en
// linea. La cara SQL es public.validar_aplicabilidad, que se GENERA del mismo JSON. Las dos
// caras no pueden divergir: la del front importa el JSON en tiempo de compilacion y la del SQL
// la vigila el verificador scripts/_verificar-aplicabilidad.mjs.
//
// validarAplicabilidad replica exactamente la semantica de la funcion de base: solo participan
// de faltantes y sobrantes los campos cuyo mecanismo es validar_aplicabilidad (los condicionados
// por categoria). Los campos universales obligatorios (descripcion, fabricante, etcetera) los
// impone una restriccion NOT NULL en la base y la validacion de campo requerido en la interfaz,
// no esta funcion, igual que en la base.

import datos from './aplicabilidad.matriz.json';

export type Categoria =
  'medicamento' | 'dispositivo_medico' | 'reactivo_diagnostico' | 'insumo';

export type Aplicabilidad = 'obligatorio' | 'opcional' | 'no_aplica';

// Mecanismo que impone la obligatoriedad de un campo. Descrito campo por campo en el JSON.
export type MecanismoObligatoriedad =
  | 'validar_aplicabilidad'
  | 'no_nulo'
  | 'clave_foranea'
  | 'regla_lote'
  | 'tabla_aparte'
  | 'ninguno';

export interface CampoMatriz {
  id: string;
  etiqueta: string;
  mecanismo: MecanismoObligatoriedad;
  // true cuando el mecanismo ya esta vigente en la base; false cuando aun no se construye el
  // modulo que lo impone (esos campos quedan listados como pendientes en docs/13).
  vigente: boolean;
  detalle: string;
  aplicabilidad: Record<Categoria, Aplicabilidad>;
}

// Lista completa de campos de la matriz, en el orden declarado en el JSON.
export const CAMPOS: CampoMatriz[] = (datos.campos as CampoMatriz[]).map((c) => ({
  ...c,
}));

export const CATEGORIAS = datos.categorias as Categoria[];

// MATRIZ: para cada categoria, la aplicabilidad de cada campo por su id. La consume el
// formulario para decidir que campos habilita y cuales marca NO APLICA en gris.
export const MATRIZ: Record<Categoria, Record<string, Aplicabilidad>> = (() => {
  const salida = {} as Record<Categoria, Record<string, Aplicabilidad>>;
  for (const categoria of CATEGORIAS) {
    salida[categoria] = {};
    for (const campo of CAMPOS) {
      salida[categoria][campo.id] = campo.aplicabilidad[categoria];
    }
  }
  return salida;
})();

// Solo los campos condicionados por categoria (mecanismo validar_aplicabilidad). Son los
// unicos que participan de la validacion, igual que en la funcion de base.
const CAMPOS_CONDICIONADOS = CAMPOS.filter(
  (c) => c.mecanismo === 'validar_aplicabilidad',
);

// Un valor cuenta como ausente si no viene, es nulo, o es una cadena en blanco.
function ausente(valor: unknown): boolean {
  if (valor === undefined || valor === null) return true;
  if (typeof valor === 'string') return valor.trim() === '';
  return false;
}

// Equivalente en el front de public.validar_aplicabilidad. Devuelve si el conjunto de valores
// respeta la matriz de la categoria: que campos obligatorios faltan y que campos que no aplican
// llegaron con valor (lo segundo delata un error de integracion que debe rechazarse).
export function validarAplicabilidad(
  categoria: Categoria,
  valores: Record<string, unknown>,
): { valido: boolean; faltantes: string[]; noAplicablesConValor: string[] } {
  const faltantes: string[] = [];
  const noAplicablesConValor: string[] = [];

  for (const campo of CAMPOS_CONDICIONADOS) {
    const aplica = campo.aplicabilidad[categoria];
    const valor = valores[campo.id];
    if (aplica === 'obligatorio' && ausente(valor)) {
      faltantes.push(campo.id);
    } else if (aplica === 'no_aplica' && !ausente(valor)) {
      noAplicablesConValor.push(campo.id);
    }
  }

  return {
    valido: faltantes.length === 0 && noAplicablesConValor.length === 0,
    faltantes,
    noAplicablesConValor,
  };
}
