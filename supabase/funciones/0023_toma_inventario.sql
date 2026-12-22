-- Funciones, archivo 0023. Ciclo de vida de la toma de inventario fisico: iniciar, agregar una
-- linea, registrar el conteo y cancelar (Paso 15, modulo M10). El cierre -grabar- vive aparte, en
-- el archivo 0012, porque es la unica de las cinco que toca el kardex.
--
-- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (toma de inventario fisico, M10). Se construye sobre
-- las decisiones D1 a D5 de la orden de etapa, que son del PROPIETARIO. Se deja anotada aqui de
-- forma autosuficiente porque la conversacion que la origino se borra al cerrar el paso.
--
-- =======================================================================================
-- POR QUE ESTAS CUATRO OPERACIONES SON FUNCIONES Y NO ESCRITURA DIRECTA
-- =======================================================================================
-- Hasta el Paso 14 las dos tablas de la toma admitian escritura directa del cliente: la apertura y
-- la captura del conteo no tocan el kardex, de modo que parecian inofensivas. No lo eran, y la orden
-- de etapa del Paso 15 las cierra. Con la clave publica que cualquiera lee en la pagina, una
-- escritura directa podia:
--
--   * escribir un conteo SIN la marca de agua del kardex, con lo cual el rechazo por movimiento
--     ocurrido durante la toma (MDTOM) se quedaba sin con que compararse, es decir desactivado;
--   * inventar la fotografia de saldo teorico, que es la cifra contra la que el operario firma la
--     hoja de conteo y contra la que un auditor lee la diferencia;
--   * abrir dos tomas del mismo almacen a la vez;
--   * agregar una linea de un lote que nunca existio, que al grabarse produciria existencia sin
--     fecha de vencimiento y por tanto fuera del bloqueo de la regla innegociable 3.
--
-- Ninguna de las cuatro es un error de digitacion: son las cuatro cosas que hay que impedir para que
-- el documento de la toma signifique algo. De ahi que todo pase por aqui (numeral critico 4).
--
-- QUE PERMISO EXIGE CADA UNA (decision D5, cierra el asunto P6). La separacion es el punto del
-- asunto: capturar el conteo es trabajo de piso y cerrar la toma modifica el inventario sin
-- aprobacion dual.
--   toma_inventario/crear  -> agregar_linea_toma, registrar_conteo_toma.   Auxiliar y lider.
--   toma_inventario/cerrar -> iniciar, cancelar y grabar.                  Lider y superadministrador.
--
-- Y LAS CINCO EXIGEN ADEMAS EL ALMACEN ASIGNADO. El permiso dice QUE puede hacer el rol; el almacen
-- asignado dice DONDE. Sin lo segundo, un auxiliar del almacen 01 podria contar el inventario del
-- 02, que no ve ni visita. Se comprueba con la MISMA funcion almacen_asignado que usan las politicas
-- de documento y de movimiento_kardex, de modo que no hay dos definiciones del alcance.
--
-- NO SE EXIGE QUE QUIEN CUENTA Y QUIEN GRABA SEAN PERSONAS DISTINTAS, y queda anotado como decision
-- (D5): el soporte del ajuste es la hoja de conteo firmada de puno y letra, no la separacion de
-- funciones del tramite de bajas. El lider puede contar y grabar la misma toma. Es la diferencia
-- deliberada con MDDUA, que si exige dos personas en una baja o un ajuste (regla R13).

-- =======================================================================================
-- exigir_toma_operable. La guardia que repiten las cinco funciones del modulo
-- =======================================================================================
-- Devuelve la fila de la toma si se puede operar sobre ella, y falla con un mensaje que nombra el
-- obstaculo si no. Escrita una vez para que las cinco funciones comprueben exactamente lo mismo: que
-- la toma existe, que esta EN CONTEO y que el usuario tiene asignado su almacen.
--
-- TOMA EL BLOQUEO DE LA FILA (`for update`), y eso es parte del trabajo y no un detalle. Serializa
-- las operaciones sobre una misma toma, de modo que no se puede cancelar una toma mientras otra
-- transaccion la esta grabando, ni grabarla dos veces, ni recontar una linea de una toma que acaba
-- de cerrarse. El bloqueo se libera al terminar la transaccion. Dos capturas simultaneas de lineas
-- DISTINTAS de la misma toma se serializan tambien, lo que con dos operarios contando a la vez
-- cuesta microsegundos y evita que una lea un estado que la otra esta cambiando.
--
-- NO EXIGE NINGUN PERMISO: cada punto de entrada exige el suyo -crear o cerrar- antes de llamarla,
-- porque son distintos. Que esta funcion no pida permiso es la razon por la que NO se abre a la API:
-- queda cerrada por el archivo 9999 y fuera de la lista blanca del verificador.
create or replace function public.exigir_toma_operable(p_toma bigint)
returns toma_inventario
language plpgsql
security definer
set search_path = public
as $$
declare
  v_toma toma_inventario%rowtype;
begin
  if p_toma is null then
    raise exception 'Indique la toma de inventario.' using errcode = 'MDVAL';
  end if;

  select * into v_toma from toma_inventario where id = p_toma for update;
  if not found then
    raise exception 'No existe la toma de inventario %.', p_toma using errcode = 'MDVAL';
  end if;

  -- El estado se nombra en el mensaje para que el operario sepa que paso: una toma cerrada ya
  -- produjo su documento y una cancelada la detuvo alguien con su justificacion escrita. Decirle
  -- solo "no se puede" lo dejaria buscando.
  if v_toma.estado = 'cerrada' then
    raise exception 'La toma de inventario % ya está cerrada: generó el documento % y sus ajustes '
      'están en el kardex. Para corregir una diferencia posterior, inicie una toma nueva o registre '
      'una solicitud de ajuste con aprobación dual.',
      p_toma, coalesce(v_toma.documento_consecutivo, 'de ajuste') using errcode = 'MDVAL';
  end if;
  if v_toma.estado <> 'en_conteo' then
    raise exception 'La toma de inventario % está en estado % y no admite más operaciones.',
      p_toma, v_toma.estado using errcode = 'MDVAL';
  end if;

  -- El alcance por almacen se juzga con la misma funcion que usan las politicas de fila. Se devuelve
  -- MDPER y no MDVAL porque lo que falta es una FACULTAD sobre ese almacen, no un dato mal escrito,
  -- y la pantalla tiene que decir "ese almacén no está entre los suyos" y no "dato invalido".
  if not public.almacen_asignado(v_toma.almacen_codigo) then
    raise exception 'El almacén % no está entre los que tiene asignados, de modo que no puede '
      'operar su toma de inventario. Solicite la asignación al administrador.',
      v_toma.almacen_codigo using errcode = 'MDPER';
  end if;

  return v_toma;
end;
$$;

-- =======================================================================================
-- iniciar_toma_inventario. Abre la toma y congela la fotografia (decisiones D1 y D2)
-- =======================================================================================
-- p_datos: almacen_codigo (obligatorio) y nombre (opcional, rotulo libre de la toma).
-- Devuelve el identificador interno de la toma. NO devuelve ningun consecutivo, porque una toma
-- abierta no tiene: la serie TI- se asigna solo al grabar (decision D1).
--
-- LA FOTOGRAFIA SALE DE vw_saldo Y NO DE UNA TERCERA SUMA DEL KARDEX (decision D2, regla innegociable
-- 7 y asunto P29). El saldo del sistema tiene una sola definicion -la suma de los movimientos- y
-- esta funcion la CONSULTA en lugar de repetirla. Se agrupa por producto y lote sumando las filas de
-- la vista, porque vw_saldo agrupa ademas por fecha_vencimiento: un balde con dos vencimientos
-- -que la regla de "un lote, un vencimiento" impide hoy, pero que esta funcion no puede dar por
-- supuesto- produciria dos filas y escribiria dos lineas del mismo balde, cada una con su propio
-- ajuste al grabar.
--
-- EL ORDEN DE LAS DOS LECTURAS IMPORTA, Y ESTA ELEGIDO. Primero se lee la MARCA DE AGUA (el id
-- maximo del kardex) y despues el saldo. Al contrario, un movimiento confirmado por otra transaccion
-- entre las dos lecturas quedaria FUERA de la fotografia y con un id MENOR que la marca, de modo que
-- nada lo delataria y la toma se grabaria sobre una base desactualizada en silencio. En el orden
-- elegido ese movimiento queda DENTRO de la fotografia y con id MAYOR que la marca, de modo que la
-- pantalla lo anuncia como posterior y pide reconteo: un aviso de mas, que es el lado seguro.
--
-- QUE ALMACENES ADMITEN TOMA. Todos los activos, incluido uno de cuarentena: lo retenido tambien se
-- cuenta, y de hecho es donde una diferencia importa mas. El tipo de almacen no restringe aqui
-- porque la toma no MUEVE existencia de un almacen a otro -que es lo que la regla R12 gobierna-:
-- ajusta la cantidad dentro del mismo almacen. De ahi que no aparezcan ni MDR12 ni MDCUA en esta
-- funcion.
create or replace function public.iniciar_toma_inventario(p_datos jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_almacen text;
  v_nombre text;
  v_abierta bigint;
  v_marca bigint;
  v_toma bigint;
  v_lineas int;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('toma_inventario', 'cerrar');

  v_almacen := nullif(btrim(p_datos ->> 'almacen_codigo'), '');
  v_nombre := nullif(btrim(p_datos ->> 'nombre'), '');
  if v_almacen is null then
    raise exception 'Indique el almacén cuyo inventario se va a contar.' using errcode = 'MDVAL';
  end if;

  -- Existe y esta activo. Falla con MDVAL nombrando el almacen si no.
  perform public.tipo_de_almacen_activo(v_almacen);

  if not public.almacen_asignado(v_almacen) then
    raise exception 'El almacén % no está entre los que tiene asignados, de modo que no puede '
      'iniciar su toma de inventario. Solicite la asignación al administrador.', v_almacen
      using errcode = 'MDPER';
  end if;

  -- UNA SOLA TOMA ABIERTA POR ALMACEN (decision D1). El indice unico parcial
  -- ux_toma_abierta_por_almacen (migracion 0041) es la barrera que no se puede eludir y la que
  -- resuelve dos inicios simultaneos; esta comprobacion existe para poder NOMBRAR la toma que ya
  -- esta abierta, porque un error de indice unico no le dice nada al operario.
  select id into v_abierta
    from toma_inventario
   where almacen_codigo = v_almacen and estado = 'en_conteo'
   limit 1;
  if v_abierta is not null then
    raise exception 'El almacén % ya tiene la toma de inventario % abierta. Termínela o cancélela '
      'antes de iniciar otra: dos conteos simultáneos del mismo almacén producirían dos ajustes '
      'sobre la misma existencia.', v_almacen, v_abierta using errcode = 'MDVAL';
  end if;

  -- La marca de agua, ANTES del saldo. Ver la nota del encabezado.
  select coalesce(max(id), 0) into v_marca from movimiento_kardex;

  insert into toma_inventario (
    almacen_codigo, nombre, fecha_inicio, responsable_id, estado, marca_kardex, creado_por
  ) values (
    v_almacen, v_nombre, now(), v_usuario, 'en_conteo', v_marca, v_usuario
  )
  returning id into v_toma;

  -- LA FOTOGRAFIA. Una linea por balde con saldo distinto de cero, con su vencimiento congelado.
  -- fecha_vencimiento sale de vencimiento_de_lote y no de vw_saldo: la vista agrupa por vencimiento
  -- y podria traer dos, mientras que vencimiento_de_lote aplica la regla de "un lote, un
  -- vencimiento" descartando lo anulado y lo revertido, que es el criterio con el que la base juzga
  -- el bloqueo por vencimiento. Un insumo no lleva fecha y la columna queda nula con toda
  -- legitimidad.
  insert into toma_inventario_linea (
    toma_id, producto_codigo, lote, saldo_teorico, fecha_vencimiento, creado_por
  )
  select
    v_toma,
    s.producto_codigo,
    s.lote,
    s.saldo,
    public.vencimiento_de_lote(s.producto_codigo, s.lote, v_almacen),
    v_usuario
  from (
    select producto_codigo, lote, sum(saldo) as saldo
    from vw_saldo
    where almacen_codigo = v_almacen
    group by producto_codigo, lote
  ) s
  where s.saldo <> 0;

  select count(*) into v_lineas from toma_inventario_linea where toma_id = v_toma;

  perform public.registrar_bitacora(
    'iniciar_toma_inventario', 'toma_inventario', v_toma::text,
    jsonb_build_object(
      'almacen', v_almacen, 'nombre', v_nombre, 'lineas', v_lineas, 'marca_kardex', v_marca));

  return v_toma;
end;
$$;

-- =======================================================================================
-- agregar_linea_toma. Un balde que la fotografia no tenia (decision D2)
-- =======================================================================================
-- p_datos: toma_id, producto_codigo y lote (nulo para el producto sin lote).
-- Devuelve el identificador de la linea creada.
--
-- PARA QUE SIRVE, CON EL CASO CONCRETO. El operario encuentra en el estante unidades de un lote cuyo
-- saldo el sistema tiene en CERO -una salida registrada de mas, o una entrada que nunca se grabo- y
-- por eso ese balde no aparecio en la fotografia, que solo trae los baldes con saldo. La linea se
-- agrega con saldo teorico cero y el conteo la convierte en un sobrante.
--
-- LO QUE NO SE PUEDE AGREGAR, Y POR QUE ES UNA REGLA Y NO UNA INCOMODIDAD. Un lote que NUNCA existio
-- en el kardex de ese almacen. No es un capricho de simetria: el ajuste de entrada que esa linea
-- produciria crearia existencia que ninguna recepcion amparo, y -esto es lo grave- sin fecha de
-- vencimiento, porque vencimiento_de_lote no tendria de donde tomarla. Un lote sin fecha queda FUERA
-- del bloqueo automatico por vencimiento, que solo alcanza al lote con fecha conocida: seria
-- producto despachable para siempre. Es el mismo agujero que el Paso 14 cerro para el ajuste de
-- entrada (pruebas M09-27 y M09-29) y se cierra con el MISMO predicado,
-- interno.balde_con_historia_viva, para que no existan dos definiciones. El camino correcto lo dice
-- el mensaje: recepcion, que exige factura y fecha de vencimiento, o apertura de inventario.
create or replace function public.agregar_linea_toma(p_datos jsonb)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_toma toma_inventario%rowtype;
  v_producto text;
  v_lote text;
  v_saldo numeric;
  v_linea bigint;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('toma_inventario', 'crear');

  v_toma := public.exigir_toma_operable((p_datos ->> 'toma_id')::bigint);

  v_producto := nullif(btrim(p_datos ->> 'producto_codigo'), '');
  v_lote := nullif(btrim(p_datos ->> 'lote'), '');
  if v_producto is null then
    raise exception 'Indique el producto de la línea.' using errcode = 'MDVAL';
  end if;
  if not exists (select 1 from producto where codigo_interno = v_producto) then
    raise exception 'No existe el producto %.', v_producto using errcode = 'MDVAL';
  end if;

  -- Ya en la toma: se rechaza nombrando el hecho, porque el operario lo que quiere es recontarla y
  -- la pantalla lo puede llevar a esa linea. El indice unico ux_toma_linea_balde es la barrera.
  if exists (
    select 1 from toma_inventario_linea
    where toma_id = v_toma.id
      and producto_codigo = v_producto
      and lote is not distinct from v_lote
  ) then
    raise exception 'El lote % del producto % ya tiene una línea en esta toma. Registre el conteo '
      'en esa línea en lugar de agregar otra.', coalesce(v_lote, 'sin lote'), v_producto
      using errcode = 'MDVAL';
  end if;

  -- La condicion fuerte: historia VIVA en el kardex de ESE almacen.
  if not interno.balde_con_historia_viva(v_producto, v_lote, v_toma.almacen_codigo) then
    raise exception 'El lote % del producto % no tiene movimientos vigentes en el kardex del '
      'almacén %, de modo que no se puede agregar a la toma. Un lote que nunca entró no se crea '
      'contándolo: nacería sin fecha de vencimiento y quedaría fuera del bloqueo automático por '
      'vencimiento. Ingréselo por recepción, que exige factura y fecha de vencimiento, o por la '
      'apertura de inventario.',
      coalesce(v_lote, 'sin lote'), v_producto, v_toma.almacen_codigo using errcode = 'MDVAL';
  end if;

  -- El saldo teorico de una linea agregada a mano es el saldo VIGENTE del balde en este instante, no
  -- cero por omision: si el balde tiene saldo y no aparecio en la fotografia es porque se creo
  -- despues de iniciar la toma, y la diferencia debe medirse contra lo que el sistema dice tener.
  -- Se usa saldo_de, que es la misma expresion de vw_saldo para un solo balde (funciones/0001): no
  -- es una tercera definicion del saldo.
  v_saldo := public.saldo_de(v_producto, v_lote, v_toma.almacen_codigo);

  insert into toma_inventario_linea (
    toma_id, producto_codigo, lote, saldo_teorico, fecha_vencimiento, creado_por
  ) values (
    v_toma.id, v_producto, v_lote, v_saldo,
    public.vencimiento_de_lote(v_producto, v_lote, v_toma.almacen_codigo), v_usuario
  )
  returning id into v_linea;

  perform public.registrar_bitacora(
    'agregar_linea_toma', 'toma_inventario', v_toma.id::text,
    jsonb_build_object(
      'linea', v_linea, 'producto', v_producto, 'lote', v_lote, 'saldo_teorico', v_saldo));

  return v_linea;
end;
$$;

-- =======================================================================================
-- registrar_conteo_toma. El conteo de una linea, con su marca de agua (decision D3)
-- =======================================================================================
-- p_linea: identificador de la linea. p_cantidad: unidades contadas en la unidad base del producto,
-- o NULO para dejar la linea otra vez pendiente de conteo.
--
-- LO QUE GUARDA, Y POR QUE CADA DATO. Junto al conteo guarda el usuario y la marca del SERVIDOR de
-- la captura (regla innegociable 4: la hora del equipo no determina nada) y, sobre todo, el ID
-- MAXIMO DE MOVIMIENTO_KARDEX DE ESE BALDE en este instante. Ese ultimo dato es la barrera de la
-- decision D3: al grabar, si el balde tiene un movimiento con id mayor, el conteo ya no es verdadero
-- -alguien despacho o recibio de ese lote despues de contarlo- y la base rechaza con MDTOM.
--
-- ES EL ID Y NO LA MARCA DE TIEMPO, por la misma razon por la que la anulacion mide asi el
-- movimiento posterior: fecha_hora toma now(), que es CONSTANTE durante toda una transaccion, de
-- modo que dos movimientos nacidos juntos empatan. El id nunca empata.
--
-- EL CERO ES UN CONTEO Y EL NULO NO LO ES. «Conté y no había nada» y «todavía no lo he contado» son
-- dos hechos opuestos, y confundirlos haria que una toma con estantes vacios se pudiera grabar como
-- si estuviera completa. Por eso cero se acepta como cualquier otra cantidad y el nulo se trata
-- aparte: deja la linea pendiente, borra la marca de agua y el rastro de la captura, y no deja
-- rastro de un conteo que se deshizo porque nada se habia grabado todavia.
--
-- LAS CANTIDADES SE VALIDAN COMO EN EL PASO 14 (restriccion 10 del motor). Una columna numeric
-- acepta 'NaN' e 'Infinity' y los ordena POR ENCIMA de cualquier numero, de modo que `>= 0` los deja
-- pasar a los tres. Un conteo NaN se convertiria en un ajuste NaN y eso envenena el saldo de ese
-- balde PARA SIEMPRE: toda suma que lo incluya devuelve NaN y no hay anulacion que lo arregle,
-- porque la reversion tambien sumaria NaN. Se descartan con las DOS comprobaciones, y la restriccion
-- ck_toma_linea_conteo_finito de la tabla lo vuelve a impedir por si una funcion nueva se olvidara.
create or replace function public.registrar_conteo_toma(p_linea bigint, p_cantidad numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_toma toma_inventario%rowtype;
  v_fila toma_inventario_linea%rowtype;
  v_marca bigint;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('toma_inventario', 'crear');

  if p_linea is null then
    raise exception 'Indique la línea de la toma.' using errcode = 'MDVAL';
  end if;
  select * into v_fila from toma_inventario_linea where id = p_linea;
  if not found then
    raise exception 'No existe la línea % de ninguna toma de inventario.', p_linea
      using errcode = 'MDVAL';
  end if;

  v_toma := public.exigir_toma_operable(v_fila.toma_id);

  if p_cantidad is null then
    update toma_inventario_linea
       set conteo_fisico = null,
           marca_kardex_linea = null,
           contado_por = null,
           contado_en = null
     where id = p_linea;

    perform public.registrar_bitacora(
      'registrar_conteo_toma', 'toma_inventario', v_toma.id::text,
      jsonb_build_object('linea', p_linea, 'conteo', null));
    return;
  end if;

  -- Las dos comprobaciones. `abs(x) < 1e15` descarta los dos infinitos SIN nombrarlos, porque el
  -- literal 'Infinity' en numeric solo existe desde PostgreSQL 14 y escribirlo romperia la cadena en
  -- un servidor anterior.
  if not (
    p_cantidad >= 0
    and p_cantidad <> 'NaN'::numeric
    and abs(p_cantidad) < 1e15
  ) then
    raise exception 'El conteo físico del lote % del producto % debe ser una cantidad finita y no '
      'negativa. Si el estante está vacío, registre cero: cero es un conteo válido y distinto de '
      '"pendiente de conteo".',
      coalesce(v_fila.lote, 'sin lote'), v_fila.producto_codigo using errcode = 'MDVAL';
  end if;

  -- EL BLOQUEO DEL BALDE SE TOMA ANTES DE LEER LA MARCA DE AGUA.
  --
  -- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. Lo agrego la auditoria de barreras del paso, y
  -- cierra el defecto clasico de usar un id de secuencia como marca de agua. El id de un movimiento
  -- se asigna al INSERTAR pero se hace visible al CONFIRMAR: una transaccion que ya tomo el id N y
  -- todavia no ha confirmado puede confirmar DESPUES de que este conteo guarde la marca M, con M
  -- mayor que N. Al grabar, «k.id > marca» es falso para ese movimiento y MDTOM no lo detecta,
  -- aunque haya ocurrido despues del conteo. La ventana es de milisegundos y es real, y la barrera
  -- de la decision D3 descansa entera en esta marca.
  --
  -- Con el bloqueo tomado, cualquier operacion sobre ESTE balde se serializa contra esta captura: o
  -- confirma antes -y entonces su id entra en la marca- o espera a que esta transaccion termine, y
  -- entonces su id es mayor que la marca y MDTOM la ve. El bloqueo es el MISMO que toman la salida,
  -- el traslado, la devolucion, la decision de una solicitud y el grabado de la toma, de modo que no
  -- hay una segunda forma de serializar un balde en el sistema.
  perform public.bloquear_saldo(
    v_fila.producto_codigo, v_fila.lote, v_toma.almacen_codigo);

  -- La marca de agua del balde en ESTE instante. Se consulta con el mismo ayudante que usa la vista
  -- para marcar la linea y la funcion de grabado para rechazarla, de modo que las tres miran la
  -- misma cifra (migracion 0042).
  v_marca := interno.marca_kardex_balde(
    v_fila.producto_codigo, v_fila.lote, v_toma.almacen_codigo);

  update toma_inventario_linea
     set conteo_fisico = p_cantidad,
         marca_kardex_linea = v_marca,
         contado_por = v_usuario,
         contado_en = now()
   where id = p_linea;

  perform public.registrar_bitacora(
    'registrar_conteo_toma', 'toma_inventario', v_toma.id::text,
    jsonb_build_object(
      'linea', p_linea, 'producto', v_fila.producto_codigo, 'lote', v_fila.lote,
      'conteo', p_cantidad, 'marca_kardex_linea', v_marca));
end;
$$;

-- =======================================================================================
-- cancelar_toma_inventario. Detener una toma, dejandola visible (decision D1)
-- =======================================================================================
-- p_toma: identificador de la toma. p_datos: motivo (texto obligatorio).
--
-- NO BORRA NADA Y NO MUEVE NADA. La toma queda en estado cancelada con su motivo, su fecha y quien
-- la cancelo, y sus lineas se conservan tal como estaban: es la regla innegociable 5 aplicada a un
-- tramite que no llego a documento. Un auditor que pregunte por que el almacen 01 no tiene toma de
-- marzo encuentra la respuesta escrita.
--
-- NO CONSUME NUMERACION, y esa es la mitad practica de la decision D1. Una toma abierta no tiene
-- consecutivo -la serie TI- se asigna solo al grabar-, de modo que cancelar no deja ningun numero
-- quemado y la serie sigue sin huecos. Es el mismo razonamiento del contador transaccional del Paso
-- 7 (asunto P16) y del borrador que no es un estado de documento (asunto P22).
--
-- EL MOTIVO SE EXIGE NO VACIO Y NO SE LE IMPONE LONGITUD MINIMA. Decision propuesta por Claude,
-- SUJETA A REVISION DEL PROPIETARIO: la orden de etapa pide "justificacion obligatoria" y nada mas.
-- Reutilizar el minimo parametrizado de las bajas -hoy 120 caracteres- seria inventar una exigencia
-- que el propietario no fijo, y para un conteo que se abandona porque el almacen cerro antes de
-- terminar, obligar a escribir un parrafo empuja a rellenar con texto sin valor. La restriccion
-- ck_toma_cancelada_con_motivo de la tabla impide igualmente el motivo vacio por cualquier ruta.
create or replace function public.cancelar_toma_inventario(p_toma bigint, p_datos jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_usuario uuid;
  v_toma toma_inventario%rowtype;
  v_motivo text;
begin
  v_usuario := public.usuario_de_sesion();
  perform public.exigir_permiso('toma_inventario', 'cerrar');

  v_toma := public.exigir_toma_operable(p_toma);

  v_motivo := nullif(btrim(p_datos ->> 'motivo'), '');
  if v_motivo is null then
    raise exception 'La cancelación de una toma de inventario exige una justificación escrita. '
      'Explique por qué se detiene el conteo: la toma queda registrada como cancelada y ese texto '
      'es el único soporte de por qué no se completó.' using errcode = 'MDVAL';
  end if;

  update toma_inventario
     set estado = 'cancelada',
         cancelada_en = now(),
         cancelada_por = v_usuario,
         motivo_cancelacion = v_motivo
   where id = p_toma;

  perform public.registrar_bitacora(
    'cancelar_toma_inventario', 'toma_inventario', p_toma::text,
    jsonb_build_object('almacen', v_toma.almacen_codigo, 'motivo', v_motivo));
end;
$$;
