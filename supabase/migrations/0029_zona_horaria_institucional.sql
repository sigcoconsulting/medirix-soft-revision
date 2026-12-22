-- Migracion 0029. La zona horaria de la institucion es un parametro de configuracion, y toda
-- conversion de marca de tiempo a fecha del lado de la base la usa. Cierra el asunto P27 de
-- docs/13_asuntos_pendientes.md.
--
-- NOTA DE IMPLEMENTACION. 2026-11-03. Decision expresa del propietario, tomada al cerrar el Paso 11
-- sobre el inventario que el pidio. Claude habia propuesto resolverlo en la puesta en marcha con un
-- "alter database ... set timezone"; el propietario rechazo esa via con dos razones que quedan
-- escritas aqui porque son el motivo de la forma de este archivo: primera, que un truncamiento o una
-- comparacion contra la fecha del servidor es CODIGO y no configuracion, y afecta a la regla
-- innegociable 3; segunda, que un ajuste que vive en el panel del proveedor de la base NO VIAJA con
-- el despliegue, nadie lo ve y nadie lo audita. La zona viaja entonces con el cliente, en la tabla
-- parametro, y queda a la vista en la pantalla de configuracion.
--
-- EL DEFECTO QUE CORRIGE, CON NUMEROS. Un proyecto de Supabase recien creado tiene la sesion del
-- servidor en UTC, cinco horas adelante de Colombia. Con esa sesion, `current_date` cambia de dia a
-- las siete de la noche hora de Bogota. Las consecuencias no eran cosmeticas:
--
--   1. BLOQUEO POR VENCIMIENTO (regla innegociable 3, el caso grave). Las tres funciones que
--      bloquean la salida de un lote vencido comparaban `v_vencimiento <= current_date`. Un lote que
--      vence hoy quedaba bloqueado desde las siete de la noche de AYER: cinco horas de inventario
--      disponible que el sistema negaba sin fundamento. Y en el sentido contrario, el ultimo dia de
--      vida del lote se acortaba de hecho en esas cinco horas.
--   2. LOTE PROPUESTO POR FEFO (regla R6). `lote_propuesto_fefo` excluye los vencidos con la misma
--      comparacion, de modo que proponia el lote siguiente cinco horas antes de lo debido.
--   3. PLAZO DE ANULACION (regla R16). Truncaba `fecha_registro::date` con la zona del servidor, de
--      modo que un documento grabado despues de las siete de la noche de Colombia contaba un dia mas
--      de antiguedad del real y podia quedar fuera de plazo un dia antes.
--   4. FECHA DEL DOCUMENTO. Un acta grabada entre las siete de la noche y la medianoche quedaba
--      fechada al dia siguiente. Un auditor que compara el acta con la factura ve una discrepancia
--      de un dia que nadie puede explicar.
--   5. ANO DEL CONSECUTIVO. `extract(year from now())` rodaba al ano nuevo a las siete de la noche
--      del 31 de diciembre. Como el ano forma parte del identificador del acta (AAAA-SIGLA-000000),
--      eso parte la numeracion consecutiva, que es exactamente lo que la migracion 0016 existe para
--      evitar por el lado de la sigla.
--   6. FECHA DE CORTE DEL KARDEX. `saldo_a_fecha` truncaba `fecha_hora::date` con la zona del
--      servidor, de modo que los movimientos de las ultimas cinco horas de un dia se contaban en el
--      dia siguiente y el saldo reconstruido a una fecha de corte no coincidia con el que el
--      operario vio ese dia en pantalla.
--
-- POR QUE LOS AYUDANTES NACEN EN UNA MIGRACION Y NO EN supabase/funciones/. Porque el valor por
-- omision de documento.fecha_documento tiene que invocarlos, y la capa de funciones se aplica
-- DESPUES de todas las migraciones (bd:aplicar-seguridad corre tras bd:migrar): una migracion no
-- puede depender de un objeto creado alli (CLAUDE.md, cierre de modulo). Es el mismo motivo por el
-- que hora_servidor vive en la migracion 0000. La contrapartida es que estas tres funciones no se
-- reaplican en cada bd:aplicar-seguridad, y por eso se escriben con `create or replace`: una
-- correccion futura entra como migracion nueva.
--
-- POR QUE FALLA EN VOZ ALTA Y NO VUELVE EN SILENCIO A LA ZONA DEL SERVIDOR. Si el parametro no
-- existe o esta vacio, hoy_institucional() y fecha_institucional() lanzan error con el codigo MDZON.
-- La alternativa -tomar la zona del servidor cuando el parametro falte- reintroduciria EXACTAMENTE
-- el defecto que este archivo corrige, y lo haria de la peor forma: invisible. Un error con mensaje
-- claro se corrige en un minuto desde la pantalla de configuracion; un bloqueo por vencimiento cinco
-- horas corrido no se descubre nunca. La semilla 0003 siembra el parametro, de modo que una base
-- recien construida ya lo trae, y la tabla parametro no admite borrado desde la API (no hay politica
-- ni privilegio de delete), de modo que la unica forma de dejarlo invalido es escribirle un valor
-- malo, que es justo lo que el trigger de abajo impide.
--
-- DONDE SE COMPRUEBA QUE EL NOMBRE DE LA ZONA EXISTE, Y POR QUE SOLO ALLI. La comprobacion contra
-- pg_timezone_names vive en el trigger de ESCRITURA y no en la funcion de lectura. El motivo es de
-- costo: pg_timezone_names es una funcion de conjunto de mas de mil filas, y la funcion de lectura
-- se evalua una vez POR FILA dentro de saldo_a_fecha. Validar al escribir es suficiente porque un
-- trigger no se puede eludir por ninguna ruta de la API, y si pese a todo un valor invalido llegara
-- a la tabla, `at time zone` falla por su cuenta con un mensaje que nombra la zona no reconocida: se
-- pierde la redaccion amable, no la barrera.

-- ---------------------------------------------------------------------------------------
-- zona_horaria_institucional. Nombre de la zona horaria declarada por la institucion. Es
-- SECURITY DEFINER para poder leer parametro aunque la invoque una funcion de solo lectura
-- que corre con la identidad del consultante, y NO se abre a la API: la pantalla lee la
-- tabla parametro directamente, como lee los umbrales del semaforo.
-- ---------------------------------------------------------------------------------------
create or replace function public.zona_horaria_institucional()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_zona text;
begin
  select nullif(btrim(valor), '') into v_zona from parametro where clave = 'zona_horaria';

  if v_zona is null then
    raise exception 'No esta declarada la zona horaria de la institucion. Registrela en '
      'Configuracion, en los parametros de operacion (por ejemplo America/Bogota).'
      using errcode = 'MDZON';
  end if;

  return v_zona;
end;
$$;

-- ---------------------------------------------------------------------------------------
-- fecha_institucional. Convierte una marca de tiempo con zona a la FECHA DE CALENDARIO que
-- esa marca tuvo en la institucion. Es la unica forma autorizada de truncar una marca a
-- fecha del lado de la base: `x::date` a secas usa la zona de la sesion del servidor.
-- ---------------------------------------------------------------------------------------
create or replace function public.fecha_institucional(p_marca timestamptz)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select (p_marca at time zone public.zona_horaria_institucional())::date;
$$;

-- ---------------------------------------------------------------------------------------
-- hoy_institucional. La fecha de HOY en la institucion. Sustituye a current_date en toda
-- regla de negocio. No recibe parametros y no lee dato alguno del dominio.
-- ---------------------------------------------------------------------------------------
create or replace function public.hoy_institucional()
returns date
language sql
stable
security definer
set search_path = public
as $$
  select public.fecha_institucional(now());
$$;

-- PRIVILEGIOS. Toda funcion del esquema public NACE ABIERTA: PostgreSQL concede ejecucion al rol
-- PUBLIC por omision y Supabase agrega la suya a anon y authenticated. La ausencia de un grant no
-- protege nada, de modo que las tres se cierran aqui de forma explicita y solo dos se reabren.
-- Hacerlo en esta migracion y no esperar al archivo 9999 de la capa de funciones no es un adorno:
-- bd-migrar corre el verificador de cierre al terminar, ANTES de que 9999 exista en la cadena, y
-- una funcion de public abierta a anon lo hace fallar, con razon.
--
-- fecha_institucional y hoy_institucional se reabren a authenticated porque saldo_a_fecha
-- (funciones/0019) es SECURITY INVOKER, esta abierta a la API y las invoca para resolver la fecha de
-- corte del kardex. Ninguna de las dos revela dato del dominio: una convierte la marca que recibe y
-- la otra devuelve la fecha de hoy. zona_horaria_institucional queda cerrada: la invocan las otras
-- dos como propietarias, y la pantalla de configuracion lee la zona de la tabla parametro
-- directamente. El archivo 9999 repite estos mismos grants porque su "revoke all on all functions"
-- tambien las alcanza, y scripts/_verificar-cierre-funciones.mjs comprueba contra el catalogo real
-- que sigan abiertas solo estas dos.
revoke all on function public.zona_horaria_institucional() from public, anon, authenticated;
revoke all on function public.fecha_institucional(timestamptz) from public, anon, authenticated;
revoke all on function public.hoy_institucional() from public, anon, authenticated;
grant execute on function public.fecha_institucional(timestamptz) to authenticated;
grant execute on function public.hoy_institucional() to authenticated;

-- ---------------------------------------------------------------------------------------
-- La barrera que impide guardar una zona invalida. Sin ella, un valor mal escrito desde la
-- API -con la clave publica que cualquiera lee en la pagina- dejaria el sistema entero sin
-- poder grabar un documento, porque toda regla de fecha pasaria por una funcion que lanza
-- error. La validacion vive en la base y no en la pantalla por el numeral 4 del CLAUDE.md.
-- Va en el esquema interno para no exponerla a la API, igual que la proteccion de la sigla
-- (migracion 0016).
-- ---------------------------------------------------------------------------------------
create or replace function interno.validar_zona_horaria()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_zona text := nullif(btrim(new.valor), '');
begin
  if new.clave <> 'zona_horaria' then
    return new;
  end if;

  if v_zona is null then
    raise exception 'La zona horaria de la institucion no puede quedar vacia. Escriba un nombre '
      'valido, por ejemplo America/Bogota.'
      using errcode = 'MDZON';
  end if;

  if not exists (select 1 from pg_timezone_names where name = v_zona) then
    raise exception 'La base de datos no reconoce la zona horaria "%". Use un nombre de la lista '
      'estandar, por ejemplo America/Bogota.', v_zona
      using errcode = 'MDZON';
  end if;

  -- Se guarda normalizada sin espacios al borde: un espacio invisible al final del nombre haria
  -- fallar la comparacion en cada lectura posterior.
  new.valor := v_zona;
  return new;
end;
$$;

revoke all on function interno.validar_zona_horaria() from public, anon, authenticated;

-- El drop previo sigue la forma de la migracion 0018: `create trigger` no admite `or replace` en
-- todas las versiones del motor y una migracion debe poder volver a aplicarse sobre una base que ya
-- la tenga sin abortar la cadena. Es BEFORE, de modo que corre antes del disparador de auditoria de
-- la migracion 0014 (que es AFTER) y este asienta en la bitacora el valor ya normalizado.
drop trigger if exists trg_validar_zona_horaria on parametro;
create trigger trg_validar_zona_horaria
  before insert or update on parametro
  for each row execute function interno.validar_zona_horaria();

-- ---------------------------------------------------------------------------------------
-- EL VALOR VIAJA CON LA MIGRACION, no solo con la semilla.
--
-- NOTA DE IMPLEMENTACION. 2026-11-09. Esto lo corrige un defecto real, encontrado por el
-- propietario al correr la cadena sobre su base CON DATOS antes de reconstruirla desde cero.
-- La version anterior de este archivo creaba el parametro como concepto -las funciones que lo
-- leen y el trigger que lo valida- pero dejaba su VALOR INICIAL unicamente en la semilla
-- supabase/semillas/0003_parametros.sql. Las semillas solo corren al construir una base desde
-- cero: al aplicar esta migracion sobre una base existente, la fila nunca se inserto, y como
-- hoy_institucional() falla en voz alta por diseno, 61 de las 90 pruebas de base cayeron con el
-- codigo MDZON. En la base de un cliente ya operando el efecto habria sido que el sistema deja
-- de grabar documentos: ni recepcion ni despacho, hasta que alguien descubriera por que.
--
-- De ahi la regla que quedo escrita en CLAUDE.md: una migracion que introduce un dato sin el
-- cual el sistema no funciona debe traer ese dato consigo. La semilla define el conjunto
-- inicial de produccion; la migracion garantiza la existencia de lo que ella misma vuelve
-- indispensable. Precedente que ya lo hacia bien: la migracion 0017, que calcula e inserta sus
-- propias filas de interno.consecutivo_control en lugar de esperarlas de una semilla.
--
-- `do nothing` y no `do update`: si la institucion ya declaro su zona, esta migracion NO la
-- pisa. Solo repone la fila cuando falta. La semilla conserva su `do update` porque su trabajo
-- es distinto: fijar el conjunto inicial de un despliegue nuevo.
--
-- El insert va DESPUES del trigger a proposito, de modo que el dato que trae la migracion pase
-- por la misma barrera que se exige a cualquier escritura posterior. Si el nombre de la zona no
-- existiera en el catalogo del motor, esta migracion fallaria aqui en lugar de sembrar un valor
-- que rompe el sistema mas adelante.
-- ---------------------------------------------------------------------------------------
insert into parametro (clave, valor, tipo, descripcion)
values (
  'zona_horaria',
  'America/Bogota',
  'texto',
  'Zona horaria de la institución; define qué día es hoy para las reglas de vencimiento, plazos y fechas de documento'
)
on conflict (clave) do nothing;

-- ---------------------------------------------------------------------------------------
-- El valor por omision de la fecha del documento deja de ser la fecha del servidor. Las
-- funciones de negocio ya calculan la fecha y la pasan explicita, de modo que este valor por
-- omision casi nunca se evalua; se corrige igual porque una omision que contradiga la regla
-- es una segunda definicion de "hoy" esperando a que alguien la use.
-- ---------------------------------------------------------------------------------------
alter table documento alter column fecha_documento set default public.hoy_institucional();
