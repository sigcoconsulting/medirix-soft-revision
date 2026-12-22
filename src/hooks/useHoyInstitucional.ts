import { useQuery } from '@tanstack/react-query';
import { obtenerHoraServidor } from '../api/horaServidor';
import { zonaHoraria } from '../api/parametros';
import { useSesion } from '../contexto/SesionContexto';
import { diaInstitucional, type DiaIso } from '../dominio/hoyInstitucional';

// Como una pantalla obtiene el dia de hoy EN LA INSTITUCION (asunto P42, Paso 15).
//
// NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10), Tarea B. La decision de que «hoy» se calcule en
// un solo lugar de la interfaz es del PROPIETARIO; este enlace es la forma de llevarlo a las
// pantallas, y lo propuso Claude.
//
// JUNTA LOS DOS INSUMOS QUE EL CALCULO NECESITA, Y NINGUNO ES DEL EQUIPO. El primero es la marca de
// tiempo del reloj de la base, que entrega la funcion `hora_servidor`; se pide con la MISMA clave de
// consulta `['hora-servidor']` que ya usan las pantallas, de modo que TanStack Query reutiliza la
// respuesta en lugar de abrir una segunda llamada. El segundo es el parametro `zona_horaria`, que la
// sesion ya trae cargado en `parametros` desde que el usuario entra: no hace falta ninguna consulta
// nueva para obtenerlo, y se refresca solo cuando la pantalla de configuracion lo cambia, porque esa
// pantalla invoca `refrescarParametros`.
//
// LOS TRES ESTADOS SE DISTINGUEN A PROPOSITO, y no es un adorno. `cargando` dura un instante y la
// pantalla simplemente no muestra todavia el estado de vencimiento. `fallo` dura toda la sesion: la
// consulta de la hora no respondio o la zona no esta declarada, y en ese caso la pantalla tiene que
// DECIR que no puede evaluar los vencimientos (AVISO_SIN_DIA_INSTITUCIONAL) en lugar de quedarse
// callada, porque un chip ausente sin explicacion es indistinguible de un lote sin vencimiento. Es
// la misma distincion que el Paso 14 tuvo que hacer con el mapa de baldes bloqueados, por la misma
// razon: no afirmar lo que no se sabe, pero decir que no se sabe.
export interface DiaDeHoy {
  // Dia de calendario en la institucion, o nulo si todavia no se sabe o no se pudo establecer.
  hoy: DiaIso | null;
  // Marca de tiempo completa del servidor, para lo que necesite el instante y no el dia (por
  // ejemplo el sello de la hora de generacion de un documento).
  horaServidor: string | null;
  cargando: boolean;
  fallo: boolean;
}

// `habilitado` en falso impide que se pida la hora del servidor. Existe por la decision D12 del
// Paso 14: la bandeja de aprobaciones no dispara NINGUNA consulta cuando el usuario no tiene el
// permiso de decidir, de modo que escribir la ruta a mano no produce ni una llamada. Sin esta
// opcion, meter el enlace en esa pantalla habria reintroducido esa consulta.
export function useHoyInstitucional(opciones: { habilitado?: boolean } = {}): DiaDeHoy {
  const { habilitado = true } = opciones;
  const { parametros } = useSesion();
  const hora = useQuery({
    queryKey: ['hora-servidor'],
    queryFn: obtenerHoraServidor,
    enabled: habilitado,
  });
  const zona = zonaHoraria(parametros);
  const horaServidor = hora.data ?? null;
  const hoy = diaInstitucional(horaServidor, zona);
  return {
    hoy,
    horaServidor,
    cargando: hora.isPending,
    // Fallo y no "cargando": la consulta termino mal, o termino bien y la zona no esta declarada.
    // En los dos casos la situacion no se arregla esperando.
    fallo: hora.isError || (!hora.isPending && hoy === null),
  };
}
