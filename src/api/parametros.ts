import { cliente } from './cliente';

// Lectura de los parametros del sistema. El codigo no cablea umbrales, plazos ni tiempos:
// los toma de esta tabla, que el superadministrador ajusta sin tocar el codigo
// (CLAUDE.md, numeral 8). En el Paso 5 el unico parametro que gobierna la interfaz es
// minutos_bloqueo_sesion, pero la capa devuelve el mapa completo para reutilizarlo.

export type Parametros = Record<string, string>;

const MINUTOS_BLOQUEO_POR_DEFECTO = 15;
// Respaldo de los umbrales de semaforizacion si la clave falta o no es valida. El valor real
// lo fijan las semillas (supabase/semillas/0003_parametros.sql) y lo ajusta el
// superadministrador; estos numeros solo evitan que la escala quede sin umbral.
const SEMAFORO_VERDE_MESES_POR_DEFECTO = 6;
const SEMAFORO_AMARILLO_MESES_POR_DEFECTO = 3;

export async function obtenerParametros(): Promise<Parametros> {
  const { data, error } = await cliente.from('parametro').select('clave, valor');
  if (error) {
    throw new Error(error.message);
  }
  const mapa: Parametros = {};
  for (const fila of data ?? []) {
    mapa[fila.clave] = fila.valor;
  }
  return mapa;
}

// Minutos de inactividad antes de bloquear la sesion. Si la clave falta o no es un entero
// positivo, cae al valor por defecto para no dejar la sesion sin bloqueo.
export function minutosBloqueoSesion(parametros: Parametros): number {
  const crudo = parametros['minutos_bloqueo_sesion'];
  const valor = Number.parseInt(crudo ?? '', 10);
  if (!Number.isFinite(valor) || valor <= 0) {
    return MINUTOS_BLOQUEO_POR_DEFECTO;
  }
  return valor;
}

// Zona horaria declarada por la institucion. ES EL UNICO PARAMETRO DE ESTE ARCHIVO QUE NO TIENE
// RESPALDO, y eso es deliberado (asunto P42, Paso 15): devolver 'America/Bogota' cuando la clave
// falte cablearia en el codigo la zona de un cliente concreto, y MEDIRIX Soft se despliega por
// institucion con su zona declarada en configuracion. La base toma la misma decision en
// zona_horaria_institucional (migracion 0029), que falla en voz alta con MDZON antes que adivinar.
// Si falta, diaInstitucional devuelve nulo y la pantalla no afirma ningun estado de vencimiento.
export function zonaHoraria(parametros: Parametros): string | null {
  const valor = (parametros['zona_horaria'] ?? '').trim();
  return valor === '' ? null : valor;
}

// Lee un umbral en meses desde los parametros, cayendo al respaldo si la clave falta o no es un
// entero positivo. Reutilizado por los dos umbrales de la escala de semaforizacion.
function mesesUmbral(parametros: Parametros, clave: string, respaldo: number): number {
  const valor = Number.parseInt(parametros[clave] ?? '', 10);
  if (!Number.isFinite(valor) || valor <= 0) {
    return respaldo;
  }
  return valor;
}

// Umbral verde de la escala de semaforizacion, en meses: por encima de este plazo el lote esta
// vigente. Lo consume calcularSemaforo (src/dominio/semaforo.ts).
export function mesesSemaforoVerde(parametros: Parametros): number {
  return mesesUmbral(
    parametros,
    'semaforo_verde_meses',
    SEMAFORO_VERDE_MESES_POR_DEFECTO,
  );
}

// Umbral amarillo de la escala de semaforizacion, en meses: por debajo de este plazo el lote es
// critico. Lo consume calcularSemaforo (src/dominio/semaforo.ts).
export function mesesSemaforoAmarillo(parametros: Parametros): number {
  return mesesUmbral(
    parametros,
    'semaforo_amarillo_meses',
    SEMAFORO_AMARILLO_MESES_POR_DEFECTO,
  );
}
