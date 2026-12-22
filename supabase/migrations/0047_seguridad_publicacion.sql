-- =================================================================================================
-- 0047. SEGURIDAD PREVIA A LA PUBLICACION: LOGOTIPO SOLO PNG Y RUTA DE BUSQUEDA FIJA (Orden 18A)
-- =================================================================================================
-- NOTA DE IMPLEMENTACION. 2026-11-27. Orden 18A. Las dos medidas las dispuso el propietario en la
-- orden (cerrar en la base los formatos de logotipo que puedan contener codigo, y corregir los
-- hallazgos de seguridad de los asesores que esten al alcance sin cambiar reglas de negocio); la
-- forma de implementarlas es decision de Claude, sujeta a revision.
--
-- No crea ninguna funcion, de modo que no tiene nada que revocar (restriccion 9 del motor). No
-- elimina ni renombra columnas, de modo que no toca politicas (restriccion 11). No introduce datos
-- indispensables (restriccion 4).
--
-- -------------------------------------------------------------------------------------------------
-- 1. EL LOGOTIPO INSTITUCIONAL SE ADMITE SOLO EN PNG
-- -------------------------------------------------------------------------------------------------
-- QUE DECIA LA 0015. chk_logotipo_mime admitia 'image/png' e 'image/svg+xml'. Un SVG es un
-- documento XML y puede llevar codigo ejecutable: elementos <script>, manejadores como onload,
-- enlaces javascript:. Pintado dentro de una etiqueta <img>, como lo hace hoy la aplicacion, el
-- navegador no ejecuta ese codigo; pero el contenido vive en la base, sale en la exportacion total
-- y puede abrirse directamente o reutilizarse en otro contexto donde SI se ejecutaria. Un PNG es una
-- matriz de pixeles y no tiene donde llevar codigo; su firma ya la exige chk_logotipo_firma_png.
--
-- POR QUE UNA RESTRICCION VALIDADA Y NO "NOT VALID". Una restriccion NOT VALID dejaria convivir
-- versiones SVG anteriores con la regla nueva. No hay ninguna: la base de desarrollo no tiene ni una
-- version SVG (consultado el 2026-11-27 con el conector de solo lectura) y la base de produccion no
-- existe todavia. Si una base tuviera alguna, la verificacion previa de abajo se detiene diciendolo,
-- en lugar de dejar que el motor falle con un 23514 que no nombra la causa; la salida en ese caso es
-- una decision del propietario (convertir el logotipo a PNG y retirar la version vieja), no algo que
-- esta migracion pueda resolver sola, porque ningun registro grabado se borra (regla innegociable 5).
do $$
begin
  if exists (select 1 from public.logotipo_version where tipo_mime <> 'image/png') then
    raise exception
      'Migracion 0047: existen versiones del logotipo en un formato distinto de PNG. Antes de aplicar '
      'esta migracion hay que cargar el logotipo en PNG y decidir que hacer con las versiones '
      'anteriores. Consulte: select id, tipo_mime from logotipo_version where tipo_mime <> ''image/png'';';
  end if;
end;
$$;

alter table public.logotipo_version drop constraint if exists chk_logotipo_mime;
alter table public.logotipo_version drop constraint if exists chk_logotipo_solo_png;
alter table public.logotipo_version
  add constraint chk_logotipo_solo_png check (tipo_mime = 'image/png');

comment on column public.logotipo_version.tipo_mime is
  'Tipo de la imagen: solo image/png desde la migracion 0047 (el SVG puede contener codigo).';

-- -------------------------------------------------------------------------------------------------
-- 2. RUTA DE BUSQUEDA FIJA EN TRES FUNCIONES QUE NO LA DECLARABAN
-- -------------------------------------------------------------------------------------------------
-- El asesor de seguridad de Supabase (function_search_path_mutable) senala tres funciones sin
-- search_path fijo: public.hora_servidor (migracion 0000), interno.sumar_meses_a_dia e
-- interno.franja_vencimiento (migracion 0045). Una funcion sin ruta fija resuelve los nombres que
-- no califica segun la ruta de QUIEN LA INVOCA, de modo que un usuario que pudiera crear objetos en
-- un esquema anterior de su ruta podria sustituir un operador o una funcion. Ninguna de las tres es
-- security definer, de modo que el riesgo real es bajo, pero la correccion es inocua: sus cuerpos
-- solo usan objetos de pg_catalog, que siempre se resuelve primero, y la unica llamada a otra
-- funcion propia (interno.sumar_meses_a_dia dentro de franja_vencimiento) ya va calificada.
--
-- Se hace con alter function y no recreandolas: alter conserva el cuerpo y los privilegios, de modo
-- que no reabre ninguna funcion (restriccion 9, segunda forma) ni hay que reponer grants. Ninguna de
-- las tres se vuelve a definir en la capa de funciones, que la pisaria al reaplicarse.
alter function public.hora_servidor() set search_path = '';
alter function interno.sumar_meses_a_dia(date, int) set search_path = '';
alter function interno.franja_vencimiento(date, date, int, int) set search_path = '';
