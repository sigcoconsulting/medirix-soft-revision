-- =================================================================================================
-- 0045. TABLERO DE INDICADORES (M11, Paso 17A)
-- =================================================================================================
-- TODO INDICADOR SE CALCULA AQUI, EN LA BASE, CON AGREGACION. Es la decision T1 de la orden de
-- etapa y se desprende del numeral critico 4 del contrato: la interfaz conversa directamente con la
-- base usando una clave publica, de modo que traer los movimientos al navegador para sumarlos alli
-- seria a la vez lento y una regla escrita donde cualquiera puede eludirla. Estas funciones
-- devuelven SOLO AGREGADOS: ni un movimiento, ni una fila de kardex.
--
-- NO SE CREA NINGUNA TABLA, COLUMNA NI CACHE DE AGREGADOS (decision T1, regla innegociable 7). Todo
-- lo que el tablero muestra se calcula al preguntar, sumando los movimientos.
--
-- NINGUN INDICADOR DEVUELVE UN CAMPO MONETARIO (decision T9, regla innegociable 9, criterio de
-- aceptacion 1 de la ficha M11). El inventario no se valoriza: no existe valor unitario en el
-- modelo y ninguna de estas funciones devuelve una columna que lo insinue. Lo comprueba una prueba
-- del banco que revisa el nombre y el tipo de cada columna que el tablero devuelve.
--
-- POR QUE FUNCIONES Y NO VISTAS. Los cuatro bloques se filtran por periodo, area, almacen y
-- categoria (decision T3), y una vista no recibe argumentos: filtrar por fuera obligaria a devolver
-- el detalle sin agregar -justo lo que T1 prohibe- o a crear una vista por combinacion. Una funcion
-- recibe el filtro y agrega con el ya aplicado.
--
-- POR QUE `security definer` Y COMO SE ACOTA EL ALCANCE. Dos de las alertas no se pueden calcular
-- con la identidad del consultante: la de solicitudes de baja o ajuste pendientes vive en
-- `solicitud_aprobacion`, cuya politica deja ver a cada usuario SOLO LAS SUYAS, y la del tablero
-- tiene que avisar de las que decide OTRO. Es el numeral 7 del contrato y su precedente bien hecho
-- es `baldes_bloqueados_por_solicitud`: la pantalla no puede deducir una regla de una tabla que la
-- politica le recorta, de modo que se le pide a la base la respuesta YA CALCULADA. A cambio, estas
-- funciones NO heredan la seguridad de fila y el alcance por almacen lo imponen ellas mismas, con
-- `interno.almacenes_tablero`, que se apoya en `public.almacen_asignado`: el MISMO predicado que
-- usan las politicas, escrito una sola vez.
--
-- NOTA DE IMPLEMENTACION. 2026-11-25, Paso 17A. Decisiones de Claude sujetas a revision del
-- propietario, salvo las que la orden de etapa ya tomo (T1 a T9) y las de la ficha M11.

-- =================================================================================================
-- 1. LOS PARAMETROS QUE EL TABLERO CONSULTA VIAJAN CON ESTA MIGRACION
-- =================================================================================================
-- RESTRICCION 4 DEL MOTOR, LA QUE COSTO 61 PRUEBAS EN ROJO. Las semillas corren UNICAMENTE al
-- construir una base desde cero: no corren al actualizar un despliegue que ya opera. Una funcion
-- creada aqui que consulte un parametro que solo viva en `supabase/semillas/0003_parametros.sql`
-- dejaria el tablero inservible en la base de todo cliente en operacion, y el repositorio se veria
-- correcto mientras eso ocurre. Los cuatro parametros que el tablero lee existen en la semilla desde
-- el primer paso, de modo que es casi seguro que ya estan; «casi seguro» no es una garantia, y la
-- regla no admite excepciones. Se insertan con `do nothing` y NO con `do update`, para no pisar el
-- valor que la institucion haya ajustado en configuracion.
insert into parametro (clave, valor, tipo, descripcion) values
  ('semaforo_verde_meses', '6', 'entero',
   'Vencimiento superior a este valor se muestra verde'),
  ('semaforo_amarillo_meses', '3', 'entero',
   'Vencimiento entre este valor y el verde se muestra amarillo'),
  ('dias_inventario_inmovilizado', '90', 'entero',
   'Días sin salidas a consumo para considerar un lote inmovilizado'),
  ('dias_alerta_sin_exportar', '7', 'entero',
   'Días sin exportación antes de alertar en el tablero')
on conflict (clave) do nothing;

-- =================================================================================================
-- 2. AYUDANTES INTERNOS
-- =================================================================================================
-- Viven en el esquema `interno`, que la interfaz de datos no publica, y se les revoca la ejecucion a
-- los roles de la API al final de esta migracion. No son puntos de entrada.
--
-- UNA ADVERTENCIA QUE EL NUMERAL 8 DEL CONTRATO DEJA ESCRITA: una funcion de `interno` NO la puede
-- ejecutar la identidad de la API, de modo que ninguna VISTA declarada `security_invoker` puede
-- invocarla en su cuerpo sin fallar entera con 42501. Estos ayudantes los invocan unicamente las
-- funciones `security definer` de `public` que crea esta migracion, que corren como su dueno y por
-- tanto si pueden ejecutarlos. Esta migracion no crea ninguna vista.

-- -------------------------------------------------------------------------------------------------
-- 2.1. Los cuatro parametros, leidos de una sola vez y con la clave escrita LITERAL
-- -------------------------------------------------------------------------------------------------
-- LA CLAVE SE ESCRIBE LITERAL A PROPOSITO, y no con un ayudante generico que reciba el nombre del
-- parametro: `scripts/_verificar-parametros.mjs` descubre que parametros exige el sistema buscando
-- `clave = '...'` dentro del cuerpo de cada funcion, y se detiene nombrando el que falte y las
-- funciones que lo consultan. Un ayudante con la clave en un argumento seria invisible para ese
-- guardian y el tablero podria quedar sin umbral sin que nada lo denunciara.
--
-- FALLA EN VOZ ALTA SI FALTA UN PARAMETRO, EN LUGAR DE CAER A UN VALOR POR OMISION. El numeral 8 del
-- contrato lo exige: «El codigo no contiene listas cableadas de unidades, areas, almacenes,
-- proveedores, umbrales ni plazos». Un `coalesce(..., 6)` seria exactamente un umbral cableado, y
-- ademas ocultaria una configuracion incompleta en la pantalla que mas se mira. Es la misma decision
-- que tomo `zona_horaria_institucional` (migracion 0029), que se niega con MDZON antes que adivinar.
create or replace function interno.parametros_tablero()
returns table (
  semaforo_verde_meses int,
  semaforo_amarillo_meses int,
  dias_inventario_inmovilizado int,
  dias_alerta_sin_exportar int
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
declare
  v_verde int;
  v_amarillo int;
  v_inmovilizado int;
  v_exportar int;
begin
  select p.valor::int into v_verde from parametro p where p.clave = 'semaforo_verde_meses';
  select p.valor::int into v_amarillo from parametro p where p.clave = 'semaforo_amarillo_meses';
  select p.valor::int into v_inmovilizado
    from parametro p where p.clave = 'dias_inventario_inmovilizado';
  select p.valor::int into v_exportar
    from parametro p where p.clave = 'dias_alerta_sin_exportar';

  if v_verde is null or v_amarillo is null or v_inmovilizado is null or v_exportar is null then
    raise exception 'Falta un parámetro de configuración que el tablero necesita: %. Declárelo en '
      'configuración institucional.',
      concat_ws(', ',
        case when v_verde is null then 'semaforo_verde_meses' end,
        case when v_amarillo is null then 'semaforo_amarillo_meses' end,
        case when v_inmovilizado is null then 'dias_inventario_inmovilizado' end,
        case when v_exportar is null then 'dias_alerta_sin_exportar' end)
      using errcode = 'MDVAL';
  end if;

  return query select v_verde, v_amarillo, v_inmovilizado, v_exportar;
end;
$$;

comment on function interno.parametros_tablero() is
  'Los cuatro parametros que el tablero consulta, leidos de una sola vez. Las claves van literales '
  'para que scripts/_verificar-parametros.mjs las descubra. Se niega con MDVAL si falta alguno, en '
  'lugar de caer a un valor por omision, que seria un umbral cableado (numeral 8 del contrato).';

-- -------------------------------------------------------------------------------------------------
-- 2.2. Suma de meses a un dia, con la MISMA aritmetica que la interfaz
-- -------------------------------------------------------------------------------------------------
-- POR QUE NO VALE `p_dia + make_interval(months => n)`. PostgreSQL RECORTA al sumar meses: el 31 de
-- enero mas un mes da el 28 de febrero. JavaScript DESBORDA: `Date.UTC(2026, 1, 31)` da el 3 de
-- marzo. La escala de semaforizacion (R17) la calcula hoy `src/dominio/semaforo.ts` con
-- `sumarMesesADia` de `src/dominio/hoyInstitucional.ts`, que usa la aritmetica de JavaScript, y el
-- tablero tiene que calcularla AQUI porque sus cifras son agregados (decision T1). Dos aritmeticas
-- distintas para la misma regla significan que un lote que vence a fin de mes puede salir amarillo
-- en el chip del kardex y rojo en el tablero, sobre la misma base y el mismo dia. Eso es tener la
-- regla escrita dos veces, que es justo lo que este proyecto evita.
-- DE MODO QUE ESTA FUNCION REPRODUCE LA ARITMETICA DE LA INTERFAZ, no la del motor: se toma el
-- primero del mes de destino y se le suman los dias del mes de origen menos uno, que es exactamente
-- lo que hace `Date.UTC(anio, mes - 1 + meses, dia)`. Lo fija una prueba del banco con el caso de
-- fin de mes, hermana de la que ya existe para `sumarMesesADia`.
create or replace function interno.sumar_meses_a_dia(p_dia date, p_meses int)
returns date
language sql
immutable
as $$
  select (
    make_date(extract(year from p_dia)::int, 1, 1)
    + make_interval(months => extract(month from p_dia)::int - 1 + p_meses)
    + make_interval(days => extract(day from p_dia)::int - 1)
  )::date;
$$;

comment on function interno.sumar_meses_a_dia(date, int) is
  'Suma meses a un dia reproduciendo la aritmetica de sumarMesesADia de la interfaz, que DESBORDA el '
  'fin de mes (31 de enero mas un mes = 3 de marzo) en lugar de recortarlo como hace el motor. '
  'Existe para que la escala de semaforizacion de R17 sea la misma en la pantalla y en el tablero.';

-- -------------------------------------------------------------------------------------------------
-- 2.3. Franja de semaforizacion de un vencimiento (R17)
-- -------------------------------------------------------------------------------------------------
-- LOS LIMITES PERTENECEN AL ESTADO MAS URGENTE, como R17 lo fijo y el propietario lo ratifico: a los
-- seis meses exactos es alerta (amarillo) y a los tres meses exactos es critico (rojo). Los nombres
-- de las franjas son los mismos que usa `EstadoVencimiento` en la interfaz, para que la pantalla no
-- tenga que traducir nada.
create or replace function interno.franja_vencimiento(
  p_vence date, p_hoy date, p_verde int, p_amarillo int
)
returns text
language sql
immutable
as $$
  select case
    when p_vence is null then 'sin-vencimiento'
    when p_vence <= p_hoy then 'vencido'
    when p_vence > interno.sumar_meses_a_dia(p_hoy, p_verde) then 'vigente'
    when p_vence > interno.sumar_meses_a_dia(p_hoy, p_amarillo) then 'alerta'
    else 'critico'
  end;
$$;

comment on function interno.franja_vencimiento(date, date, int, int) is
  'Franja de semaforizacion de un vencimiento segun R17, con los umbrales parametricos. Los limites '
  'pertenecen al estado mas urgente. Devuelve los mismos nombres que EstadoVencimiento en la '
  'interfaz: vigente, alerta, critico, vencido, sin-vencimiento.';

-- -------------------------------------------------------------------------------------------------
-- 2.4. Alcance de almacenes del tablero
-- -------------------------------------------------------------------------------------------------
-- EL FILTRO POR ALMACEN SOLO OFRECE LOS ASIGNADOS (decision T3) y esta funcion lo IMPONE, porque la
-- pantalla es comodidad y no barrera (numeral 4 del contrato). Un codigo de almacen que el usuario
-- no tiene asignado se rechaza con MDPER en lugar de devolver cifras en cero: cero y «no tiene
-- acceso» son hechos distintos, y mostrar cero donde hay existencia es peor que negarse.
-- NO FILTRA POR ESTADO DEL ALMACEN: un almacen inactivo que todavia tiene existencia sigue siendo
-- parte del inventario de la institucion, y ocultarlo del tablero haria que las unidades no cuadren
-- con el kardex. Es el mismo criterio de la politica de lectura del kardex, que se apoya solo en
-- almacen_asignado.
create or replace function interno.almacenes_tablero(p_almacen text)
returns setof text
language plpgsql
stable
security definer
set search_path = public, interno
as $$
begin
  if p_almacen is not null then
    if not public.almacen_asignado(p_almacen) then
      raise exception 'No tiene asignado el almacén %. El tablero solo muestra los almacenes '
        'asignados a su usuario.', p_almacen using errcode = 'MDPER';
    end if;
    return query select p_almacen;
    return;
  end if;
  return query select a.codigo from almacen a where public.almacen_asignado(a.codigo);
end;
$$;

comment on function interno.almacenes_tablero(text) is
  'Codigos de almacen que el tablero puede mostrar al usuario de la sesion, opcionalmente acotados a '
  'uno. Se apoya en almacen_asignado, el mismo predicado de las politicas de fila, para que el '
  'alcance del tablero y el de la seguridad de fila no sean dos definiciones distintas.';

-- -------------------------------------------------------------------------------------------------
-- 2.4-bis. Saldo de UN BALDE a una fecha de corte
-- -------------------------------------------------------------------------------------------------
-- POR QUE NO BASTA public.saldo_a_fecha, Y POR QUE ESTO NO ES UNA SEGUNDA DEFINICION DEL SALDO.
-- La decision T7 dice que la existencia promedio se calcula «con saldo_a_fecha», y para casi todos
-- los baldes es exactamente lo que se hace: se la invoca tal cual. Pero esa funcion (0019)
-- interpreta su argumento de lote nulo como «TODOS LOS LOTES» -su predicado es «p_lote is null or
-- k.lote = p_lote»-, y hay baldes cuyo lote ES nulo: un insumo sin control de lote genera
-- movimientos con lote nulo y vw_saldo los agrupa como un balde propio. Pedirle el saldo de ese
-- balde pasandole lote nulo devolveria la suma de TODOS los lotes del producto en ese almacen, de
-- modo que la existencia promedio -y con ella el porcentaje de perdida- saldrian infladas, sin
-- error y sin que nada lo delatara. Lo encontro la auditoria de este paso leyendo el predicado de
-- la 0019.
-- DE AHI EL REPARTO: con lote, se delega en saldo_a_fecha, que sigue siendo la definicion del saldo
-- a fecha de corte; SIN lote, se repite su misma consulta con «lote is null», que es la unica
-- diferencia. No se cambia saldo_a_fecha porque su convencion -nulo significa «todos»- es la que
-- necesita el kardex, donde el operario consulta un producto sin filtrar por lote.
create or replace function interno.saldo_balde_a_fecha(
  p_producto text,
  p_lote text,
  p_almacen text,
  p_fecha date
)
returns numeric
-- =================================================================================================
-- VA EN PL/pgSQL Y NO EN SQL, Y ESO ES LA INVARIANTE DE ARQUITECTURA, NO UNA PREFERENCIA DE ESTILO
-- =================================================================================================
-- CLAUDE.md lo dice sin matices: una migracion solo puede depender de objetos creados por
-- MIGRACIONES anteriores, nunca de uno creado en la capa de funciones (`supabase/funciones/`), que
-- se aplica DESPUES de todas las migraciones, en `bd:aplicar-seguridad`. Y `public.saldo_a_fecha`
-- vive precisamente ahi, en `supabase/funciones/0019`.
-- LA DIFERENCIA ENTRE LOS DOS LENGUAJES ES CUANDO SE RESUELVE EL NOMBRE. El cuerpo de una funcion
-- `language sql` se ANALIZA AL CREARLA: si nombra una funcion que todavia no existe, el `create`
-- falla. El cuerpo de una funcion PL/pgSQL es una CADENA OPACA para el motor y sus nombres se
-- resuelven AL EJECUTARLA. Escrita en SQL, esta funcion habria pasado sin ruido en la corrida de
-- ACTUALIZACION -donde saldo_a_fecha ya existe de una aplicacion anterior- y habria DETENIDO la
-- reconstruccion desde base vacia, que es el orden en que la cadena encuentra esta clase de
-- defecto; y la habria detenido en la fase de migraciones, antes de la siembra, con la cascada de
-- comandos en rojo que CLAUDE.md describe en la restriccion 9. Es el mismo razonamiento que la
-- restriccion 13 del motor dejo escrito para un literal de enumerado: crear la funcion antes de
-- que su dependencia exista es seguro siempre que la dependencia exista cuando se la invoque, y
-- cuando alguien abra el tablero la capa de funciones llevara aplicada desde el primer despliegue.
language plpgsql
stable
security definer
set search_path = public, interno
as $$
begin
  if p_lote is not null then
    return public.saldo_a_fecha(p_producto, p_lote, p_almacen, p_fecha);
  end if;
  return (
    select coalesce(sum(u.saldo_acumulado), 0)
    from (
      select distinct on (k.almacen_codigo) k.saldo_acumulado
        from vw_kardex k
       where k.producto_codigo = p_producto
         and k.lote is null
         and k.almacen_codigo = p_almacen
         and public.fecha_institucional(k.fecha_hora) <= p_fecha
       order by k.almacen_codigo, k.fecha_hora desc, k.id desc
    ) u
  );
end;
$$;

comment on function interno.saldo_balde_a_fecha(text, text, text, date) is
  'Saldo de UN balde (producto, lote, almacen) a una fecha de corte. Delega en public.saldo_a_fecha '
  'cuando el lote tiene valor, y resuelve aparte el balde cuyo lote es NULO, que esa funcion no '
  'puede atender porque interpreta el lote nulo como todos los lotes.';
-- -------------------------------------------------------------------------------------------------
-- 2.5. Consumo del periodo, acotado al alcance y a los filtros
-- -------------------------------------------------------------------------------------------------
-- QUE ES CONSUMO Y QUE NO (decision T6). Consumo son UNICAMENTE las salidas a consumo de las actas
-- de entrega. No son consumo el traslado -que mueve existencia de un almacen a otro sin que nadie la
-- use-, ni la baja -que retira lo que ya no sirve-, ni el ajuste -que corrige un error de registro-,
-- ni la devolucion al proveedor. Contar cualquiera de esos como consumo infla la rotacion y, con
-- ella, la cobertura en dias que alguien va a usar para decidir una compra.
-- SE EXCLUYE EL DOCUMENTO ANULADO: una acta anulada tiene sus movimientos de reversion en el kardex,
-- pero su consumo no ocurrio.
-- LA FECHA ES LA INSTITUCIONAL, resuelta con public.fecha_institucional sobre la marca de tiempo del
-- movimiento, nunca la del equipo del operario (regla innegociable 4, asunto P42).
create or replace function interno.consumo_tablero(
  p_desde date,
  p_hasta date,
  p_almacen text,
  p_categoria categoria_producto,
  p_area uuid
)
returns table (
  producto_codigo text,
  area_id uuid,
  almacen_codigo text,
  dia date,
  cantidad numeric
)
language sql
stable
security definer
set search_path = public, interno
as $$
  select k.producto_codigo, d.area_id, k.almacen_codigo,
         public.fecha_institucional(k.fecha_hora) as dia,
         k.cantidad
  from movimiento_kardex k
  join documento d on d.consecutivo = k.documento_consecutivo
  join producto p on p.codigo_interno = k.producto_codigo
  where k.clase = 'salida_consumo'
    and k.signo = 'salida'
    and d.tipo = 'acta_entrega'
    and d.estado <> 'anulada'
    and k.almacen_codigo in (select * from interno.almacenes_tablero(p_almacen))
    and (p_categoria is null or p.categoria = p_categoria)
    and (p_area is null or d.area_id = p_area)
    and (p_desde is null or public.fecha_institucional(k.fecha_hora) >= p_desde)
    and (p_hasta is null or public.fecha_institucional(k.fecha_hora) <= p_hasta);
$$;

comment on function interno.consumo_tablero(date, date, text, categoria_producto, uuid) is
  'Salidas a consumo del periodo, acotadas al alcance de almacenes del usuario y a los filtros de '
  'categoria y area. Es la definicion UNICA de consumo del tablero (decision T6): solo las salidas '
  'a consumo de actas de entrega no anuladas, nunca traslados, bajas, ajustes ni devoluciones.';

-- -------------------------------------------------------------------------------------------------
-- 2.6. Existencia por balde dentro del alcance
-- -------------------------------------------------------------------------------------------------
-- SE LEE DE vw_saldo, QUE SUMA LOS MOVIMIENTOS (regla innegociable 7: ningun saldo se almacena).
-- Solo saldo positivo: un balde en cero no es existencia, y uno negativo no puede existir por la
-- regla innegociable 8.
create or replace function interno.existencia_tablero(
  p_almacen text,
  p_categoria categoria_producto
)
returns table (
  producto_codigo text,
  descripcion text,
  categoria categoria_producto,
  unidad_base text,
  stock_minimo numeric,
  producto_activo boolean,
  lote text,
  almacen_codigo text,
  almacen_nombre text,
  fecha_vencimiento date,
  saldo numeric
)
language sql
stable
security definer
set search_path = public, interno
as $$
  select p.codigo_interno, p.descripcion, p.categoria, um.nombre, p.stock_minimo,
         (p.estado = 'activo'), v.lote, v.almacen_codigo, a.nombre, v.fecha_vencimiento, v.saldo
  from vw_saldo v
  join producto p on p.codigo_interno = v.producto_codigo
  join unidad_medida um on um.id = p.unidad_base_id
  join almacen a on a.codigo = v.almacen_codigo
  where v.saldo > 0
    and v.almacen_codigo in (select * from interno.almacenes_tablero(p_almacen))
    and (p_categoria is null or p.categoria = p_categoria);
$$;

comment on function interno.existencia_tablero(text, categoria_producto) is
  'Existencia por balde (producto, lote, almacen) dentro del alcance del usuario, con el nombre de '
  'la unidad de medida base de cada producto. La unidad viaja siempre porque ninguna cifra del '
  'tablero suma cantidades de unidades distintas (decision T2).';

-- =================================================================================================
-- 3. ENCABEZADO: LA ULTIMA EXPORTACION Y SU ALERTA
-- =================================================================================================
-- LA FICHA M11 LO PIDE Y LA ORDEN DE ETAPA LO ACOTA: de la exportacion, en esta etapa solo se
-- construye este encabezado. La exportacion total, su historial y la carga inversa son del Paso 17B.
-- DONDE SE LEE. La tabla `exportacion` existe desde la migracion 0009 y registra fecha y hora,
-- usuario, tamano del archivo y conteo por tabla. Hoy esta vacia porque todavia nadie exporta: el
-- encabezado muestra entonces que no hay exportaciones y la alerta queda ACTIVA, que es lo que la
-- orden de etapa dispone y ademas lo correcto -una institucion que nunca ha exportado es
-- precisamente la que debe verlo-.
-- NO SE ACOTA POR ALMACEN: la exportacion es de la institucion entera, no de un almacen. Por la
-- misma razon la alerta la ve todo usuario activo: el aviso de que nadie custodia los datos no es un
-- dato reservado. Quien PUEDE exportar es otra cosa y la decide el permiso exportacion/ejecutar,
-- que la pantalla consulta para ofrecer o no el boton.
create or replace function public.tablero_encabezado()
returns table (
  ultima_exportacion timestamptz,
  ultima_exportacion_dia date,
  dias_sin_exportar int,
  dias_parametro int,
  alerta boolean,
  total_exportaciones bigint
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
declare
  v_param record;
  v_ultima timestamptz;
  v_total bigint;
  v_dia date;
  v_dias int;
begin
  perform public.usuario_de_sesion();
  select * into v_param from interno.parametros_tablero();
  select max(e.fecha_hora), count(*) into v_ultima, v_total from exportacion e;
  if v_ultima is not null then
    v_dia := public.fecha_institucional(v_ultima);
    v_dias := public.hoy_institucional() - v_dia;
  end if;
  return query select
    v_ultima,
    v_dia,
    v_dias,
    v_param.dias_alerta_sin_exportar,
    (v_dias is null or v_dias > v_param.dias_alerta_sin_exportar),
    v_total;
end;
$$;

comment on function public.tablero_encabezado() is
  'Fecha de la ultima exportacion de datos, dias transcurridos, el parametro vigente y si la alerta '
  'esta activa. Sin ninguna exportacion registrada la alerta queda activa: una institucion que nunca '
  'ha exportado es la que mas necesita verlo.';

-- =================================================================================================
-- 4. HISTORICO: LA ADVERTENCIA DE ROTACION NO CONFIABLE (R19)
-- =================================================================================================
-- LA ADVERTENCIA LA DECIDE LA BASE Y NO LA PANTALLA (decision T6). Comparar el primer movimiento con
-- hoy exige saber que dia es hoy en la institucion, y eso solo lo sabe la base
-- (`hoy_institucional`, asunto P42): si la pantalla lo calculara con el reloj del equipo, la
-- advertencia aparecera o no segun la zona horaria de quien mira.
-- LOS TRES MESES NO SON UN PARAMETRO: son la regla R19 literal, «cuando el historico sea inferior a
-- tres meses». No se agrega un parametro para no inventar configuracion que la documentacion no
-- pide; si algun dia se quisiera ajustable, se agrega el parametro y se lee aqui.
-- LA COMPARACION ES POR MESES Y NO POR DIAS, con la misma aritmetica de meses de la interfaz: el
-- historico es insuficiente mientras el primer movimiento mas tres meses siga siendo posterior a
-- hoy. Asi «tres meses» significa lo mismo en febrero que en julio.
create or replace function public.tablero_historico(p_almacen text)
returns table (
  primer_movimiento date,
  dias_historico int,
  meses_historico numeric,
  historico_insuficiente boolean
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
declare
  v_primero date;
  v_hoy date;
begin
  perform public.usuario_de_sesion();
  -- EL ALCANCE SE RESUELVE AL ENTRAR, para que un almacen ajeno se rechace con MDPER SIEMPRE y no
  -- solo cuando el plan de la consulta llegue a evaluar el predicado del alcance. Devolver ceros
  -- ante un almacen que no se tiene asignado diria que ese almacen esta vacio, y es falso.
  perform 1 from interno.almacenes_tablero(p_almacen);
  v_hoy := public.hoy_institucional();
  select min(public.fecha_institucional(k.fecha_hora)) into v_primero
    from movimiento_kardex k
    join documento d on d.consecutivo = k.documento_consecutivo
   where d.estado <> 'anulada'
     and k.almacen_codigo in (select * from interno.almacenes_tablero(p_almacen));
  return query select
    v_primero,
    case when v_primero is null then null else (v_hoy - v_primero) end,
    case
      when v_primero is null then null
      else round((v_hoy - v_primero)::numeric / 30.4375, 1)
    end,
    (v_primero is null or interno.sumar_meses_a_dia(v_primero, 3) > v_hoy);
end;
$$;

comment on function public.tablero_historico(text) is
  'Antiguedad del historico de movimientos dentro del alcance del usuario y si es inferior a tres '
  'meses (R19). La advertencia la decide la base porque depende de hoy_institucional: calculada en '
  'la pantalla aparecería o no segun la zona horaria del equipo del operario.';

-- =================================================================================================
-- 5. ALERTAS ACCIONABLES, UNA SOLA TABLA ORDENADA POR CRITICIDAD
-- =================================================================================================
-- EL ORDEN ES EL DE LA DECISION T4 y la columna `orden` lo lleva explicito, de modo que la pantalla
-- no lo reinventa: 1 lotes vencidos con existencia, 2 solicitudes de baja o ajuste pendientes,
-- 3 existencias en cuarentena, 4 proximos a vencer en rojo, 5 proximos a vencer en amarillo,
-- 6 productos bajo stock minimo, 7 solicitudes de area con saldo pendiente.
--
-- UNA ALERTA SIN ACCION PARA ESE USUARIO NO SE MUESTRA (ficha M11, decision T4). La de solicitudes
-- pendientes se calcula SOLO si el usuario tiene `solicitudes/decidir`: a quien no decide no le
-- sirve saber que hay algo por decidir, y ademas la politica de `solicitud_aprobacion` le oculta
-- esas filas. Las demas alertas las ve todo usuario con el almacen asignado, porque la accion que
-- proponen -solicitar una baja, priorizar una salida, pedir existencia- esta a su alcance.
--
-- EL FILTRO DE PERIODO NO APLICA A ESTE BLOQUE Y LA PANTALLA LO DICE (decision T3). Una alerta
-- describe el ESTADO DE HOY: un lote vencido lo esta hoy, no «durante agosto». De ahi que la
-- funcion no reciba el periodo. El filtro de AREA aplica solo a la ultima alerta -las solicitudes de
-- area-, que es la unica que tiene area; en las demas se ignora, y la pantalla tambien lo dice.
--
-- EL ENLACE Y SU CONTEXTO. Cada fila trae `ruta`, la pantalla que resuelve esa alerta, y `contexto`,
-- un objeto con los datos que la pantalla de destino sabe recibir. Solo se envia contexto donde la
-- pantalla lo honra: un enlace que promete llevar a un registro y no lleva es peor que un enlace
-- pelado. Hoy lo honran el kardex (producto, lote, almacen), bajas y ajustes (producto, lote,
-- almacen) y las ordenes de pedido (cargar: stock_minimo).
create or replace function public.tablero_alertas(
  p_almacen text,
  p_categoria categoria_producto,
  p_area uuid
)
returns table (
  orden int,
  tipo text,
  severidad text,
  producto_codigo text,
  producto_descripcion text,
  categoria text,
  lote text,
  almacen_codigo text,
  almacen_nombre text,
  fecha_vencimiento date,
  dias_restantes int,
  cantidad numeric,
  unidad_base text,
  detalle text,
  accion text,
  ruta text,
  contexto jsonb
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
declare
  v_param record;
  v_hoy date;
  v_decide boolean;
begin
  perform public.usuario_de_sesion();
  -- EL ALCANCE SE RESUELVE AL ENTRAR, para que un almacen ajeno se rechace con MDPER SIEMPRE y no
  -- solo cuando el plan de la consulta llegue a evaluar el predicado del alcance. Devolver ceros
  -- ante un almacen que no se tiene asignado diria que ese almacen esta vacio, y es falso.
  perform 1 from interno.almacenes_tablero(p_almacen);
  select * into v_param from interno.parametros_tablero();
  v_hoy := public.hoy_institucional();
  v_decide := public.tiene_permiso('solicitudes', 'decidir');

  -- 1. LOTES VENCIDOS CON EXISTENCIA. Son los mas criticos: la regla innegociable 3 ya los bloquea
  --    para dispensacion, de modo que son existencia inmovilizada que hay que retirar.
  return query
    select 1, 'lote_vencido', 'negro',
           e.producto_codigo, e.descripcion, e.categoria::text, e.lote,
           e.almacen_codigo, e.almacen_nombre, e.fecha_vencimiento,
           (e.fecha_vencimiento - v_hoy)::int, e.saldo, e.unidad_base,
           'Bloqueado para salida por vencimiento.',
           'Solicitar baja', '/bajas',
           jsonb_build_object('producto', e.producto_codigo, 'lote', e.lote,
                              'almacen', e.almacen_codigo)
      from interno.existencia_tablero(p_almacen, p_categoria) e
     where e.fecha_vencimiento is not null
       and e.fecha_vencimiento <= v_hoy
     order by e.fecha_vencimiento, e.producto_codigo, e.lote;

  -- 2. SOLICITUDES DE BAJA O AJUSTE PENDIENTES DE DECISION. Solo para quien puede decidir.
  --    SE LEE CON security definer A PROPOSITO: la politica de solicitud_aprobacion deja ver a cada
  --    usuario solo las suyas, y la aprobacion dual exige que decida OTRO (MDDUA, regla R13), de
  --    modo que las que le interesan a quien decide son justamente las que no vera. Es el numeral 7
  --    del contrato; la alerta no revela el motivo ni nada mas que el tramite y el balde.
  if v_decide then
    return query
      select 2, 'solicitud_pendiente', 'info',
             s.producto_codigo, p.descripcion, p.categoria::text, s.lote,
             s.almacen_codigo, a.nombre, null::date, null::int,
             abs(s.cantidad), um.nombre,
             'Solicitud ' || s.consecutivo || ' de tipo ' || s.tipo::text || ' pendiente de decisión.',
             -- SIN CONTEXTO A PROPOSITO. La bandeja de aprobaciones no admite hoy ningun
             -- parametro de llegada, y T4 lo acota: el enlace lleva el contexto del registro
             -- CUANDO LA PANTALLA DESTINO LO ADMITE. Mandar aqui el consecutivo haria que la
             -- pantalla lo ignorara en silencio, es decir un enlace que promete lo que no cumple.
             -- El consecutivo si va en el detalle de la fila, de modo que el operario sabe cual
             -- buscar en la bandeja. Abrir por si solo el dialogo de decision tampoco seria
             -- correcto: decidir una baja es un acto con separacion de funciones, no el destino
             -- natural de un clic en una alerta.
             'Revisar solicitud', '/aprobaciones',
             null::jsonb
        from solicitud_aprobacion s
        join producto p on p.codigo_interno = s.producto_codigo
        join unidad_medida um on um.id = p.unidad_base_id
        join almacen a on a.codigo = s.almacen_codigo
       where s.estado = 'pendiente'
         and s.almacen_codigo in (select * from interno.almacenes_tablero(p_almacen))
         and (p_categoria is null or p.categoria = p_categoria)
       order by s.fecha_solicitud, s.consecutivo;
  end if;

  -- 3. EXISTENCIAS RETENIDAS EN CUARENTENA.
  --    UN LOTE VENCIDO QUE ESTA EN CUARENTENA NO SE REPITE AQUI: ya figura en la alerta 1, que es
  --    mas critica y propone la misma accion. Una tabla de alertas que nombra dos veces el mismo
  --    balde hace perder el tiempo a quien la lee.
  return query
    select 3, 'cuarentena', 'info',
           e.producto_codigo, e.descripcion, e.categoria::text, e.lote,
           e.almacen_codigo, e.almacen_nombre, e.fecha_vencimiento,
           case when e.fecha_vencimiento is null then null
                else (e.fecha_vencimiento - v_hoy)::int end,
           e.saldo, e.unidad_base,
           'Existencia retenida en cuarentena, no disponible para consumo.',
           'Revisar caso', '/cuarentena',
           null::jsonb
      from interno.existencia_tablero(p_almacen, p_categoria) e
      join almacen al on al.codigo = e.almacen_codigo
     where al.tipo = 'cuarentena'
       and (e.fecha_vencimiento is null or e.fecha_vencimiento > v_hoy)
     order by e.producto_codigo, e.lote;

  -- 4 y 5. PROXIMOS A VENCER, PRIMERO EN ROJO Y LUEGO EN AMARILLO, cada uno ordenado por los dias
  --        que faltan. La franja la calcula interno.franja_vencimiento con los umbrales de
  --        configuracion (R17), no un numero cableado.
  --        LO RETENIDO EN CUARENTENA QUEDA FUERA DE ESTA ALERTA, y no es solo para no repetir
  --        fila: la accion que esta alerta propone es «priorizar salida», y una existencia
  --        retenida NO SE PUEDE despachar. Ofrecerla seria proponerle al operario una operacion
  --        que la base va a rechazar con MDCUA, que es exactamente lo que el numeral 7 del
  --        contrato prohibe. Su alerta es la 3, cuya accion -revisar el caso- si es la que
  --        corresponde. Lo encontro la auditoria de este paso: el comentario anterior solo
  --        excluia los vencidos.
  return query
    select
      case when f.franja = 'critico' then 4 else 5 end,
      'por_vencer',
      case when f.franja = 'critico' then 'rojo' else 'amarillo' end,
      f.producto_codigo, f.descripcion, f.categoria::text, f.lote,
      f.almacen_codigo, f.almacen_nombre, f.fecha_vencimiento,
      (f.fecha_vencimiento - v_hoy)::int, f.saldo, f.unidad_base,
      case
        when f.franja = 'critico'
          then 'Vence en menos de '::text || v_param.semaforo_amarillo_meses || ' meses.'
        else 'Vence entre '::text || v_param.semaforo_amarillo_meses || ' y '
             || v_param.semaforo_verde_meses || ' meses.'
      end,
      'Priorizar salida', '/salidas',
      jsonb_build_object('producto', f.producto_codigo, 'lote', f.lote,
                         'almacen', f.almacen_codigo)
    from (
      select e.*,
             interno.franja_vencimiento(e.fecha_vencimiento, v_hoy,
                                        v_param.semaforo_verde_meses,
                                        v_param.semaforo_amarillo_meses) as franja
        from interno.existencia_tablero(p_almacen, p_categoria) e
        join almacen av on av.codigo = e.almacen_codigo
       where av.tipo <> 'cuarentena'
    ) f
    where f.franja in ('critico', 'alerta')
    order by case when f.franja = 'critico' then 4 else 5 end,
             f.fecha_vencimiento, f.producto_codigo, f.lote;

  -- 6. PRODUCTOS BAJO STOCK MINIMO. ES UNA ALERTA DE PRODUCTO Y NO DE BALDE, y por eso no lleva lote
  --    ni almacen: el stock minimo esta declarado en el maestro de producto, en su unidad de medida
  --    base, y se compara contra la existencia TOTAL del producto dentro del alcance del usuario.
  --    Comparar por lote no tendria sentido -el minimo no es por lote- y comparar por almacen
  --    produciria una alerta por almacen para una sola carencia.
  --    LA COMPARACION ES SEGURA EN UNIDADES (decision T2): los dos terminos estan en la unidad base
  --    del mismo producto. Es la unica cifra del tablero donde se suman cantidades sin desglosar por
  --    unidad, y se puede porque nunca cruza productos.
  --    SOLO PRODUCTOS ACTIVOS: pedir existencia de un producto que la institucion dio de baja del
  --    maestro no es una accion que nadie quiera.
  --    EL FILTRO DE ALMACEN NO SE APLICA A ESTA ALERTA, Y ES DELIBERADO. El stock minimo es un
  --    atributo del MAESTRO DE PRODUCTO: la cantidad que la institucion quiere tener disponible, sin
  --    reparto por almacen. Compararlo contra la existencia de UN SOLO almacen declararia bajo
  --    minimo un producto que tiene existencia sobrada en otro, y el operario pediria mercancia que
  --    ya tiene. De modo que la existencia se mide sobre TODO el alcance del usuario -sus almacenes
  --    asignados- aunque el tablero este filtrado por uno, y el detalle de la fila lo dice para que
  --    nadie lea la cifra como la del almacen filtrado. Decision de Claude sujeta a revision.
  return query
    select 6, 'bajo_minimo', 'rojo',
           p.codigo_interno, p.descripcion, p.categoria::text, null::text,
           null::text, null::text, null::date, null::int,
           coalesce(s.existencia, 0), um.nombre,
           'Existencia '
             || rtrim(trim(to_char(coalesce(s.existencia, 0), 'FM999999990.999')), '.')
             || ' frente a un mínimo de '
             || rtrim(trim(to_char(p.stock_minimo, 'FM999999990.999')), '.')
             || ', medida sobre todos los almacenes asignados: el mínimo es del maestro de '
             || 'producto y no se reparte por almacén.',
           'Generar pedido', '/ordenes',
           jsonb_build_object('cargar', 'stock_minimo')
      from producto p
      join unidad_medida um on um.id = p.unidad_base_id
      left join lateral (
        select sum(e.saldo) as existencia
          from interno.existencia_tablero(null, p_categoria) e
         where e.producto_codigo = p.codigo_interno
      ) s on true
     where p.estado = 'activo'
       and p.stock_minimo > 0
       and (p_categoria is null or p.categoria = p_categoria)
       and coalesce(s.existencia, 0) < p.stock_minimo
     order by p.codigo_interno;

  -- 7. SOLICITUDES DE AREA CON SALDO PENDIENTE.
  --    EL SALDO SE DERIVA Y NO SE LEE DE solicitud_linea.saldo_pendiente (decision T4, asunto P4):
  --    esa columna existe desde la migracion 0008 pero NADA garantiza que este al dia -no hay
  --    disparador ni restriccion que la mantenga- porque nacio para las solicitudes en linea de las
  --    areas, que el MVP difiere. Un tablero que alertara sobre una columna sin regla de
  --    mantenimiento estaria afirmando un hecho que la base no sostiene. Se calcula entonces como lo
  --    solicitado menos lo ENTREGADO EN EL ACTA, que son movimientos reales.
  --    EL ACTA ANULADA NO ENTREGO NADA: si el acta esta anulada, lo entregado vuelve a cero y la
  --    solicitud queda con todo su saldo pendiente, que es la verdad.
  --    EL ALCANCE ES EL DEL ALMACEN DE ORIGEN DEL ACTA, que es el almacen que debe completar la
  --    entrega.
  return query
    select 7, 'solicitud_area', 'info',
           sl.producto_codigo, p.descripcion, p.categoria::text, null::text,
           d.almacen_origen, al.nombre, null::date, null::int,
           (sl.cantidad_solicitada - coalesce(ent.entregada, 0)), um.nombre,
           'Solicitud del área ' || coalesce(ar.nombre, 'sin área') || ', acta '
             || coalesce(s.acta_entrega_ref, 'sin acta') || ': pendiente de entregar.',
           'Completar entrega', '/salidas',
           null::jsonb
      from solicitud_linea sl
      join solicitud s on s.id = sl.solicitud_id
      join producto p on p.codigo_interno = sl.producto_codigo
      join unidad_medida um on um.id = p.unidad_base_id
      left join area_servicio ar on ar.id = s.area_id
      left join documento d on d.consecutivo = s.acta_entrega_ref
      left join almacen al on al.codigo = d.almacen_origen
      left join lateral (
        select sum(dl.cantidad_recibida) as entregada
          from documento_linea dl
         where dl.documento_consecutivo = s.acta_entrega_ref
           and dl.producto_codigo = sl.producto_codigo
           and d.estado <> 'anulada'
      ) ent on true
     where s.estado in ('abierta', 'parcial')
       and (sl.cantidad_solicitada - coalesce(ent.entregada, 0)) > 0
       and (p_categoria is null or p.categoria = p_categoria)
       and (p_area is null or s.area_id = p_area)
       and (
         d.almacen_origen is null
         or d.almacen_origen in (select * from interno.almacenes_tablero(p_almacen))
       )
     order by s.fecha_solicitud, sl.producto_codigo;
end;
$$;

comment on function public.tablero_alertas(text, categoria_producto, uuid) is
  'Las alertas accionables del tablero en una sola tabla, ordenadas por criticidad con la columna '
  'orden (decision T4). Cada fila trae la ruta que resuelve la alerta y el contexto que esa pantalla '
  'sabe recibir. La alerta de solicitudes pendientes solo se calcula para quien tiene '
  'solicitudes/decidir: una alerta sin accion para ese usuario no se muestra. El periodo no aplica a '
  'este bloque -una alerta describe el estado de hoy- y el area aplica solo a las solicitudes de '
  'area.';

-- =================================================================================================
-- 6. EXISTENCIAS Y COMPOSICION
-- =================================================================================================
-- EL PRINCIPIO DE UNIDADES, QUE GOBIERNA TODO ESTE BLOQUE (decision T2). NUNCA se suman cantidades
-- expresadas en unidades de medida distintas. Una cifra que sume ampollas con cajas y con tirillas
-- no significa nada, y el tablero no la produce: toda fila de unidades viaja con su `unidad_base` y
-- la pantalla presenta una linea por unidad. Lo que SI se agrega sin reparos son los CONTEOS -cuantas
-- referencias, cuantos lotes-, que no tienen unidad.
--
-- CUATRO DIMENSIONES EN UNA SOLA FUNCION, discriminadas por la columna `dimension`: 'total',
-- 'categoria', 'almacen' y 'vencimiento'. Es una sola forma de fila para los cuatro desgloses, de
-- modo que la pantalla y la exportacion a Excel tratan los cuatro igual y la prueba que verifica que
-- ninguna columna es monetaria revisa un solo contrato.
--
-- EL PERIODO Y EL AREA NO APLICAN A ESTE BLOQUE (decision T3). La existencia es un estado de hoy, no
-- un hecho del periodo; y un area no tiene existencia, tiene consumo. La pantalla y el Excel lo
-- dicen de forma expresa, en lugar de ignorar los dos filtros en silencio. De ahi que la funcion no
-- los reciba.
--
-- LAS REFERENCIAS SON LAS ACTIVAS CON EXISTENCIA, como la ficha M11 pide, Y LO INACTIVO NO SE
-- ESCONDE. Un producto inactivo con existencia es una rareza -no se deberia desactivar un producto
-- con saldo- pero si ocurre, sus unidades existen fisicamente y callarlas haria que el tablero no
-- cuadre con el kardex. De modo que las dimensiones 'total', 'categoria', 'almacen' y 'vencimiento'
-- cuentan los productos activos, y una fila adicional de dimension 'total' con clave
-- 'inactivas_con_existencia' informa de lo demas. Decision de Claude sujeta a revision.
create or replace function public.tablero_existencias(
  p_almacen text,
  p_categoria categoria_producto
)
returns table (
  dimension text,
  clave text,
  etiqueta text,
  unidad_base text,
  unidades numeric,
  referencias bigint,
  lotes bigint
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
declare
  v_param record;
  v_hoy date;
begin
  perform public.usuario_de_sesion();
  -- EL ALCANCE SE RESUELVE AL ENTRAR, para que un almacen ajeno se rechace con MDPER SIEMPRE y no
  -- solo cuando el plan de la consulta llegue a evaluar el predicado del alcance. Devolver ceros
  -- ante un almacen que no se tiene asignado diria que ese almacen esta vacio, y es falso.
  perform 1 from interno.almacenes_tablero(p_almacen);
  select * into v_param from interno.parametros_tablero();
  v_hoy := public.hoy_institucional();

  return query
  with base as (
    select * from interno.existencia_tablero(p_almacen, p_categoria)
  ),
  activas as (
    select * from base b where b.producto_activo
  )
  select 'total', 'total', 'Total', a.unidad_base,
         sum(a.saldo), count(distinct a.producto_codigo),
         count(distinct a.producto_codigo || '|' || coalesce(a.lote, ''))
    from activas a
   group by a.unidad_base
  union all
  select 'total', 'inactivas_con_existencia', 'Referencias inactivas con existencia',
         b.unidad_base, sum(b.saldo), count(distinct b.producto_codigo),
         count(distinct b.producto_codigo || '|' || coalesce(b.lote, ''))
    from base b
   where not b.producto_activo
   group by b.unidad_base
  union all
  select 'categoria', a.categoria::text, a.categoria::text, a.unidad_base,
         sum(a.saldo), count(distinct a.producto_codigo),
         count(distinct a.producto_codigo || '|' || coalesce(a.lote, ''))
    from activas a
   group by a.categoria, a.unidad_base
  union all
  select 'almacen', a.almacen_codigo, a.almacen_codigo || ' ' || a.almacen_nombre, a.unidad_base,
         sum(a.saldo), count(distinct a.producto_codigo),
         count(distinct a.producto_codigo || '|' || coalesce(a.lote, ''))
    from activas a
   group by a.almacen_codigo, a.almacen_nombre, a.unidad_base
  union all
  select 'vencimiento', f.franja, f.franja, f.unidad_base,
         sum(f.saldo), count(distinct f.producto_codigo),
         count(distinct f.producto_codigo || '|' || coalesce(f.lote, ''))
    from (
      select a.*,
             interno.franja_vencimiento(a.fecha_vencimiento, v_hoy,
                                        v_param.semaforo_verde_meses,
                                        v_param.semaforo_amarillo_meses) as franja
        from activas a
    ) f
   group by f.franja, f.unidad_base;
end;
$$;

comment on function public.tablero_existencias(text, categoria_producto) is
  'Existencias agregadas en cuatro dimensiones -total, categoria, almacen y franja de vencimiento-, '
  'siempre desglosadas por unidad de medida base porque ninguna cifra suma unidades distintas '
  '(decision T2). El periodo y el area no aplican a este bloque y la pantalla lo dice. Una fila de '
  'dimension total informa de las referencias inactivas con existencia, para no ocultarlas.';

-- =================================================================================================
-- 7. INVENTARIO INMOVILIZADO
-- =================================================================================================
-- DEFINICION (decision T5, ficha M11): ausencia de salidas A CONSUMO durante los dias del parametro
-- `dias_inventario_inmovilizado`. Se mide por balde, que es donde vive la existencia.
-- DE DONDE SE CUENTAN LOS DIAS CUANDO EL BALDE NUNCA TUVO UNA SALIDA. De su PRIMERA ENTRADA, no de
-- hoy ni de una fecha arbitraria. Si se contara desde una fecha fija, un lote recibido ayer figuraria
-- como inmovilizado desde el primer dia, lo cual es falso y volveria el indicador inutil: el almacen
-- veria toda su existencia nueva marcada como dormida.
create or replace function public.tablero_inmovilizado(
  p_almacen text,
  p_categoria categoria_producto
)
returns table (
  producto_codigo text,
  producto_descripcion text,
  categoria text,
  lote text,
  almacen_codigo text,
  almacen_nombre text,
  saldo numeric,
  unidad_base text,
  fecha_ultima_salida date,
  fecha_primera_entrada date,
  dias_sin_salida int,
  dias_parametro int
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
declare
  v_param record;
  v_hoy date;
begin
  perform public.usuario_de_sesion();
  -- EL ALCANCE SE RESUELVE AL ENTRAR, para que un almacen ajeno se rechace con MDPER SIEMPRE y no
  -- solo cuando el plan de la consulta llegue a evaluar el predicado del alcance. Devolver ceros
  -- ante un almacen que no se tiene asignado diria que ese almacen esta vacio, y es falso.
  perform 1 from interno.almacenes_tablero(p_almacen);
  select * into v_param from interno.parametros_tablero();
  v_hoy := public.hoy_institucional();

  return query
  select f.producto_codigo, f.descripcion, f.categoria::text, f.lote,
         f.almacen_codigo, f.almacen_nombre, f.saldo, f.unidad_base,
         f.ultima_salida, f.primera_entrada,
         (v_hoy - coalesce(f.ultima_salida, f.primera_entrada))::int,
         v_param.dias_inventario_inmovilizado
    from (
      select e.*,
             (select max(public.fecha_institucional(k.fecha_hora))
                from movimiento_kardex k
                join documento d on d.consecutivo = k.documento_consecutivo
               where k.producto_codigo = e.producto_codigo
                 and k.lote is not distinct from e.lote
                 and k.almacen_codigo = e.almacen_codigo
                 and k.clase = 'salida_consumo'
                 and d.estado <> 'anulada') as ultima_salida,
             (select min(public.fecha_institucional(k.fecha_hora))
                from movimiento_kardex k
                join documento d on d.consecutivo = k.documento_consecutivo
               where k.producto_codigo = e.producto_codigo
                 and k.lote is not distinct from e.lote
                 and k.almacen_codigo = e.almacen_codigo
                 and k.signo = 'entrada'
                 and d.estado <> 'anulada') as primera_entrada
        from interno.existencia_tablero(p_almacen, p_categoria) e
    ) f
   where coalesce(f.ultima_salida, f.primera_entrada) is not null
     and (v_hoy - coalesce(f.ultima_salida, f.primera_entrada))
           >= v_param.dias_inventario_inmovilizado
   order by (v_hoy - coalesce(f.ultima_salida, f.primera_entrada)) desc,
            f.producto_codigo, f.lote;
end;
$$;

comment on function public.tablero_inmovilizado(text, categoria_producto) is
  'Baldes con existencia sin ninguna salida a consumo durante los dias del parametro '
  'dias_inventario_inmovilizado. Cuando el balde nunca tuvo salida, los dias se cuentan desde su '
  'primera entrada: contarlos desde una fecha fija marcaria como dormida toda la existencia recien '
  'recibida.';

-- =================================================================================================
-- 8. ROTACION Y CONSUMO
-- =================================================================================================
-- COBERTURA EN DIAS = SALDO SOBRE CONSUMO PROMEDIO DIARIO (ficha M11, decision T6). Un producto SIN
-- CONSUMO en el periodo NO tiene cobertura infinita ni cero: no tiene cobertura calculable, y la
-- division por cero no se hace. Se devuelve `sin_consumo` en verdadero y la cobertura en nulo, para
-- que la pantalla escriba «Sin consumo en el periodo» en lugar de un numero inventado.
-- SE INCLUYEN LOS PRODUCTOS CON CONSUMO Y LOS QUE SOLO TIENEN EXISTENCIA, porque el bloque alimenta
-- a la vez el top de mayor rotacion y el de MENOR rotacion, y el de menor rotacion sin los productos
-- quietos no dice nada.
-- EL PERIODO ES OBLIGATORIO AQUI: un consumo promedio diario exige saber sobre cuantos dias se
-- promedia. Sin periodo la funcion se niega con MDVAL en lugar de promediar sobre un intervalo que
-- nadie declaro.
create or replace function public.tablero_rotacion(
  p_desde date,
  p_hasta date,
  p_almacen text,
  p_categoria categoria_producto,
  p_area uuid
)
returns table (
  producto_codigo text,
  producto_descripcion text,
  categoria text,
  unidad_base text,
  consumo numeric,
  consumo_diario numeric,
  saldo numeric,
  cobertura_dias numeric,
  sin_consumo boolean,
  dias_periodo int
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
declare
  v_dias int;
begin
  perform public.usuario_de_sesion();
  -- EL ALCANCE SE RESUELVE AL ENTRAR, para que un almacen ajeno se rechace con MDPER SIEMPRE y no
  -- solo cuando el plan de la consulta llegue a evaluar el predicado del alcance. Devolver ceros
  -- ante un almacen que no se tiene asignado diria que ese almacen esta vacio, y es falso.
  perform 1 from interno.almacenes_tablero(p_almacen);
  if p_desde is null or p_hasta is null then
    raise exception 'Indique el periodo: el consumo promedio diario se calcula sobre un número de '
      'días y sin periodo no hay sobre qué promediar.' using errcode = 'MDVAL';
  end if;
  if p_hasta < p_desde then
    raise exception 'El periodo está invertido: la fecha final es anterior a la inicial.'
      using errcode = 'MDVAL';
  end if;
  v_dias := (p_hasta - p_desde) + 1;

  return query
  with cons as (
    select c.producto_codigo, sum(c.cantidad) as consumo
      from interno.consumo_tablero(p_desde, p_hasta, p_almacen, p_categoria, p_area) c
     group by c.producto_codigo
  ),
  exi as (
    select e.producto_codigo, sum(e.saldo) as saldo
      from interno.existencia_tablero(p_almacen, p_categoria) e
     group by e.producto_codigo
  ),
  universo as (
    select cons.producto_codigo from cons
    union
    select exi.producto_codigo from exi
  )
  select p.codigo_interno, p.descripcion, p.categoria::text, um.nombre,
         coalesce(cons.consumo, 0),
         round(coalesce(cons.consumo, 0) / v_dias, 4),
         coalesce(exi.saldo, 0),
         case
           when coalesce(cons.consumo, 0) = 0 then null
           else round(coalesce(exi.saldo, 0) * v_dias / cons.consumo, 1)
         end,
         coalesce(cons.consumo, 0) = 0,
         v_dias
    from universo u
    join producto p on p.codigo_interno = u.producto_codigo
    join unidad_medida um on um.id = p.unidad_base_id
    left join cons on cons.producto_codigo = u.producto_codigo
    left join exi on exi.producto_codigo = u.producto_codigo
   order by coalesce(cons.consumo, 0) desc, p.codigo_interno;
end;
$$;

comment on function public.tablero_rotacion(date, date, text, categoria_producto, uuid) is
  'Consumo del periodo, consumo promedio diario, saldo y cobertura en dias por producto. Un producto '
  'sin consumo en el periodo devuelve sin_consumo en verdadero y cobertura nula: no se divide por '
  'cero ni se inventa un numero. Incluye los productos que solo tienen existencia, porque el top de '
  'MENOR rotacion sin los productos quietos no dice nada.';

-- Consumo por area del servicio. Desglosado por unidad base (decision T2).
create or replace function public.tablero_consumo_por_area(
  p_desde date,
  p_hasta date,
  p_almacen text,
  p_categoria categoria_producto,
  p_area uuid
)
returns table (
  area_id uuid,
  area_nombre text,
  unidad_base text,
  consumo numeric,
  referencias bigint
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
begin
  perform public.usuario_de_sesion();
  -- EL ALCANCE SE RESUELVE AL ENTRAR, para que un almacen ajeno se rechace con MDPER SIEMPRE y no
  -- solo cuando el plan de la consulta llegue a evaluar el predicado del alcance. Devolver ceros
  -- ante un almacen que no se tiene asignado diria que ese almacen esta vacio, y es falso.
  perform 1 from interno.almacenes_tablero(p_almacen);
  return query
  select c.area_id, coalesce(ar.nombre, 'Sin área'), um.nombre,
         sum(c.cantidad), count(distinct c.producto_codigo)
    from interno.consumo_tablero(p_desde, p_hasta, p_almacen, p_categoria, p_area) c
    join producto p on p.codigo_interno = c.producto_codigo
    join unidad_medida um on um.id = p.unidad_base_id
    left join area_servicio ar on ar.id = c.area_id
   group by c.area_id, ar.nombre, um.nombre
   order by sum(c.cantidad) desc, coalesce(ar.nombre, 'Sin área');
end;
$$;

comment on function public.tablero_consumo_por_area(date, date, text, categoria_producto, uuid) is
  'Consumo del periodo por area del servicio, desglosado por unidad de medida base. El consumo es el '
  'de interno.consumo_tablero: solo salidas a consumo de actas de entrega no anuladas.';

-- Tendencia mensual del consumo. El mes es el PRIMER DIA del mes en el calendario de la institucion,
-- derivado de la fecha institucional del movimiento y nunca del reloj del equipo del operario.
create or replace function public.tablero_tendencia_consumo(
  p_desde date,
  p_hasta date,
  p_almacen text,
  p_categoria categoria_producto,
  p_area uuid
)
returns table (
  mes date,
  unidad_base text,
  consumo numeric,
  referencias bigint
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
begin
  perform public.usuario_de_sesion();
  -- EL ALCANCE SE RESUELVE AL ENTRAR, para que un almacen ajeno se rechace con MDPER SIEMPRE y no
  -- solo cuando el plan de la consulta llegue a evaluar el predicado del alcance. Devolver ceros
  -- ante un almacen que no se tiene asignado diria que ese almacen esta vacio, y es falso.
  perform 1 from interno.almacenes_tablero(p_almacen);
  return query
  select date_trunc('month', c.dia)::date, um.nombre,
         sum(c.cantidad), count(distinct c.producto_codigo)
    from interno.consumo_tablero(p_desde, p_hasta, p_almacen, p_categoria, p_area) c
    join producto p on p.codigo_interno = c.producto_codigo
    join unidad_medida um on um.id = p.unidad_base_id
   group by date_trunc('month', c.dia), um.nombre
   order by date_trunc('month', c.dia), um.nombre;
end;
$$;

comment on function public.tablero_tendencia_consumo(date, date, text, categoria_producto, uuid) is
  'Consumo mensual del periodo, desglosado por unidad de medida base. El mes se deriva de la fecha '
  'institucional del movimiento (regla innegociable 4).';

-- =================================================================================================
-- 9. DESEMPENO DEL PROCESO
-- =================================================================================================
-- UNA FILA POR INDICADOR, con su etiqueta, su formato y -cuando la cifra es de unidades- la unidad
-- de medida base a la que pertenece. Asi un indicador en unidades devuelve una fila por unidad y
-- NUNCA una cifra que sume ampollas con cajas (decision T2), mientras los indicadores que son
-- porcentajes de LINEAS o de ACTAS devuelven una sola fila con la unidad en nulo, porque contar
-- lineas no tiene unidad.
--
-- `formato` dice como se lee la cifra: 'porcentaje', 'dias', 'unidades' o 'conteo'. NINGUNO es
-- monetario y no puede serlo: el inventario no se valoriza (regla innegociable 9).
-- `aplicable` en falso significa que el indicador NO SE PUDO MEDIR porque su denominador esta vacio,
-- y entonces `nota` dice por que. La pantalla escribe ese motivo en lugar de un cero, que seria una
-- afirmacion falsa: «cero por ciento de cumplimiento» y «ninguna orden declaro fecha de entrega» son
-- hechos distintos.
--
-- EL NIVEL DE SERVICIO SE MIDE EN LINEAS Y NO EN UNIDADES (decision T2). «Cantidad entregada sobre
-- solicitada» sumando todas las lineas mezclaria ampollas con cajas y con tirillas. Se dan las dos
-- medidas que SI son legitimas: el porcentaje de lineas atendidas completas, y el promedio del
-- cumplimiento por linea, que promedia razones adimensionales y acota cada una a uno para que una
-- entrega de mas no compense un faltante de otra linea.
--
-- LA OPORTUNIDAD CIERRA EL ASUNTO P21. Se cuenta sobre las recepciones cuya orden declaro
-- `fecha_entrega_esperada` -el campo es OPCIONAL y la decision del propietario fue dejarlo asi-, y
-- cumple la recepcion cuya fecha de documento no excede esa fecha. Sobre las ordenes que no la
-- declararon no se puede medir puntualidad, y contarlas como cumplidas o incumplidas seria inventar
-- el dato: quedan fuera del denominador, que es lo que P21 dispuso.
create or replace function public.tablero_desempeno(
  p_desde date,
  p_hasta date,
  p_almacen text,
  p_categoria categoria_producto,
  p_area uuid
)
returns table (
  orden int,
  indicador text,
  etiqueta text,
  unidad_base text,
  valor numeric,
  numerador numeric,
  denominador numeric,
  formato text,
  aplicable boolean,
  nota text
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
declare
  v_hoy date;
begin
  perform public.usuario_de_sesion();
  -- EL ALCANCE SE RESUELVE AL ENTRAR, para que un almacen ajeno se rechace con MDPER SIEMPRE y no
  -- solo cuando el plan de la consulta llegue a evaluar el predicado del alcance. Devolver ceros
  -- ante un almacen que no se tiene asignado diria que ese almacen esta vacio, y es falso.
  perform 1 from interno.almacenes_tablero(p_almacen);
  if p_desde is null or p_hasta is null then
    raise exception 'Indique el periodo del bloque de desempeño.' using errcode = 'MDVAL';
  end if;
  v_hoy := public.hoy_institucional();

  -- Actas de entrega del periodo dentro del alcance, y lo que cada linea de su solicitud pidio y
  -- recibio. Es la base de los dos indicadores de nivel de servicio.
  return query
  with actas as (
    select d.consecutivo, d.area_id
      from documento d
     where d.tipo = 'acta_entrega'
       and d.estado <> 'anulada'
       and d.fecha_documento between p_desde and p_hasta
       and (d.almacen_origen is null
            or d.almacen_origen in (select * from interno.almacenes_tablero(p_almacen)))
       and (p_area is null or d.area_id = p_area)
  ),
  lineas as (
    select sl.cantidad_solicitada,
           coalesce((
             select sum(dl.cantidad_recibida)
               from documento_linea dl
              where dl.documento_consecutivo = s.acta_entrega_ref
                and dl.producto_codigo = sl.producto_codigo
           ), 0) as entregada
      from solicitud s
      join actas a on a.consecutivo = s.acta_entrega_ref
      join solicitud_linea sl on sl.solicitud_id = s.id
      join producto p on p.codigo_interno = sl.producto_codigo
     where sl.cantidad_solicitada > 0
       and (p_categoria is null or p.categoria = p_categoria)
  )
  select 1, 'nivel_servicio_lineas_completas',
         'Líneas atendidas completas', null::text,
         case when count(*) = 0 then null
              else round(100.0 * count(*) filter (where l.entregada >= l.cantidad_solicitada)
                         / count(*), 1) end,
         (count(*) filter (where l.entregada >= l.cantidad_solicitada))::numeric,
         count(*)::numeric,
         'porcentaje', count(*) > 0,
         case when count(*) = 0
              then 'No hay líneas de solicitud atendidas en el periodo dentro del alcance.' end
    from lineas l
  union all
  select 2, 'nivel_servicio_promedio_linea',
         'Cumplimiento promedio por línea', null::text,
         case when count(*) = 0 then null
              else round(100.0 * avg(least(l.entregada / l.cantidad_solicitada, 1)), 1) end,
         null::numeric, count(*)::numeric,
         'porcentaje', count(*) > 0,
         case when count(*) = 0
              then 'No hay líneas de solicitud atendidas en el periodo dentro del alcance.' end
    from lineas l;

  -- Tiempo entre la orden de pedido y la recepcion, en dias de calendario institucional.
  return query
  with rec as (
    select d.consecutivo, d.fecha_documento, o.fecha_documento as fecha_orden,
           o.fecha_entrega_esperada
      from documento d
      join documento o on o.consecutivo = d.orden_pedido_ref
     where d.tipo = 'recepcion'
       and d.estado <> 'anulada'
       and d.fecha_documento between p_desde and p_hasta
       and (d.almacen_destino is null
            or d.almacen_destino in (select * from interno.almacenes_tablero(p_almacen)))
  )
  select 3, 'tiempo_orden_recepcion', 'Tiempo entre pedido y recepción', null::text,
         case when count(*) = 0 then null
              else round(avg(r.fecha_documento - r.fecha_orden)::numeric, 1) end,
         null::numeric, count(*)::numeric,
         'dias', count(*) > 0,
         case when count(*) = 0
              then 'Ninguna recepción del periodo está enlazada con una orden de pedido.' end
    from rec r
  union all
  select 4, 'cumplimiento_proveedor_oportunidad',
         'Cumplimiento del proveedor en oportunidad', null::text,
         case when count(*) filter (where r.fecha_entrega_esperada is not null) = 0 then null
              else round(100.0
                * count(*) filter (where r.fecha_entrega_esperada is not null
                                     and r.fecha_documento <= r.fecha_entrega_esperada)
                / count(*) filter (where r.fecha_entrega_esperada is not null), 1) end,
         (count(*) filter (where r.fecha_entrega_esperada is not null
                             and r.fecha_documento <= r.fecha_entrega_esperada))::numeric,
         (count(*) filter (where r.fecha_entrega_esperada is not null))::numeric,
         'porcentaje',
         count(*) filter (where r.fecha_entrega_esperada is not null) > 0,
         case when count(*) filter (where r.fecha_entrega_esperada is not null) = 0
              then 'Ninguna orden de pedido del periodo declaró fecha de entrega esperada: la '
                   || 'puntualidad no se puede medir sin una fecha comprometida.' end
    from rec r;

  -- Cumplimiento del proveedor en cantidad y actas con no conformidad. Se miden sobre las lineas y
  -- las actas de recepcion, de modo que son conteos sin unidad.
  return query
  with reclin as (
    select d.consecutivo, dl.cantidad_solicitada, dl.cantidad_recibida,
           dl.cumple_administrativa, dl.cumple_tecnica
      from documento d
      join documento_linea dl on dl.documento_consecutivo = d.consecutivo
      join producto p on p.codigo_interno = dl.producto_codigo
     where d.tipo = 'recepcion'
       and d.estado <> 'anulada'
       and d.fecha_documento between p_desde and p_hasta
       and (d.almacen_destino is null
            or d.almacen_destino in (select * from interno.almacenes_tablero(p_almacen)))
       and (p_categoria is null or p.categoria = p_categoria)
  )
  select 5, 'cumplimiento_proveedor_cantidad',
         'Cumplimiento del proveedor en cantidad', null::text,
         case when count(*) filter (where r.cantidad_solicitada is not null) = 0 then null
              else round(100.0
                * count(*) filter (where r.cantidad_solicitada is not null
                                     and r.cantidad_recibida >= r.cantidad_solicitada)
                / count(*) filter (where r.cantidad_solicitada is not null), 1) end,
         (count(*) filter (where r.cantidad_solicitada is not null
                             and r.cantidad_recibida >= r.cantidad_solicitada))::numeric,
         (count(*) filter (where r.cantidad_solicitada is not null))::numeric,
         'porcentaje',
         count(*) filter (where r.cantidad_solicitada is not null) > 0,
         case when count(*) filter (where r.cantidad_solicitada is not null) = 0
              then 'Ninguna línea de recepción del periodo declaró cantidad solicitada.' end
    from reclin r
  union all
  select 6, 'actas_no_conformidad_administrativa',
         'Actas con no conformidad administrativa', null::text,
         (count(distinct r.consecutivo) filter (where r.cumple_administrativa is false))::numeric,
         null::numeric, null::numeric, 'conteo', true, null::text
    from reclin r
  union all
  select 7, 'actas_no_conformidad_tecnica',
         'Actas con no conformidad técnica', null::text,
         (count(distinct r.consecutivo) filter (where r.cumple_tecnica is false))::numeric,
         null::numeric, null::numeric, 'conteo', true, null::text
    from reclin r;

  -- Unidades dadas de baja, por motivo, Y LA PERDIDA SOBRE LA EXISTENCIA PROMEDIO.
  --
  -- COMO SE SABE EL MOTIVO DE UNA BAJA. El movimiento de kardex solo dice `clase = 'baja'`. El
  -- motivo -vencimiento o deterioro- vive en el TIPO de la solicitud de aprobacion que la autorizo,
  -- que apunta al documento con `documento_generado`. Es la unica via: no hay columna de motivo en
  -- el movimiento, y deducirlo de la fecha de vencimiento del lote seria adivinar.
  --
  -- LA EXISTENCIA PROMEDIO ES EL PROMEDIO DEL SALDO AL INICIO Y AL FINAL DEL PERIODO (decision T7),
  -- calculado balde por balde con `saldo_a_fecha` -a traves de interno.saldo_balde_a_fecha, que la
  -- invoca y resuelve aparte el unico caso que esa funcion no puede atender, el balde sin lote; el
  -- porque esta en su encabezado- y sumado DENTRO DE CADA UNIDAD DE MEDIDA BASE. El
  -- saldo al inicio es el del dia ANTERIOR a `p_desde`: el saldo de `p_desde` ya incluye los
  -- movimientos de ese dia, que pertenecen al periodo.
  -- EL UNIVERSO DE BALDES son los que tuvieron movimiento en el periodo o tienen existencia hoy: un
  -- balde que se agoto antes del periodo y no se movio no forma parte de la existencia de ese
  -- periodo, y meterlo con saldo cero en los dos extremos solo diluiria el porcentaje.
  return query
  with baldes as (
    select distinct k.producto_codigo, k.lote, k.almacen_codigo
      from movimiento_kardex k
      join documento d on d.consecutivo = k.documento_consecutivo
      join producto p on p.codigo_interno = k.producto_codigo
     where d.estado <> 'anulada'
       and k.almacen_codigo in (select * from interno.almacenes_tablero(p_almacen))
       and (p_categoria is null or p.categoria = p_categoria)
       and (
         public.fecha_institucional(k.fecha_hora) between p_desde and p_hasta
         or exists (
           select 1 from vw_saldo v
            where v.producto_codigo = k.producto_codigo
              and v.lote is not distinct from k.lote
              and v.almacen_codigo = k.almacen_codigo
              and v.saldo > 0
         )
       )
  ),
  promedio as (
    select um.nombre as unidad_base,
           sum((
             interno.saldo_balde_a_fecha(b.producto_codigo, b.lote, b.almacen_codigo,
                                         p_desde - 1)
             + interno.saldo_balde_a_fecha(b.producto_codigo, b.lote, b.almacen_codigo, p_hasta)
           ) / 2.0) as existencia_promedio
      from baldes b
      join producto p on p.codigo_interno = b.producto_codigo
      join unidad_medida um on um.id = p.unidad_base_id
     group by um.nombre
  ),
  bajas as (
    select um.nombre as unidad_base, s.tipo::text as tipo, sum(k.cantidad) as unidades
      from movimiento_kardex k
      join documento d on d.consecutivo = k.documento_consecutivo
      join solicitud_aprobacion s on s.documento_generado = d.consecutivo
      join producto p on p.codigo_interno = k.producto_codigo
      join unidad_medida um on um.id = p.unidad_base_id
     where k.clase = 'baja'
       and k.signo = 'salida'
       and d.estado <> 'anulada'
       and s.tipo in ('baja_vencimiento', 'baja_deterioro')
       and k.almacen_codigo in (select * from interno.almacenes_tablero(p_almacen))
       and (p_categoria is null or p.categoria = p_categoria)
       and public.fecha_institucional(k.fecha_hora) between p_desde and p_hasta
     group by um.nombre, s.tipo
  )
  select 8, 'unidades_baja_vencimiento', 'Unidades dadas de baja por vencimiento',
         pr.unidad_base,
         coalesce((select b.unidades from bajas b
                    where b.unidad_base = pr.unidad_base
                      and b.tipo = 'baja_vencimiento'), 0),
         null::numeric, null::numeric, 'unidades', true, null::text
    from promedio pr
  union all
  select 9, 'unidades_baja_deterioro', 'Unidades dadas de baja por deterioro',
         pr.unidad_base,
         coalesce((select b.unidades from bajas b
                    where b.unidad_base = pr.unidad_base
                      and b.tipo = 'baja_deterioro'), 0),
         null::numeric, null::numeric, 'unidades', true, null::text
    from promedio pr
  union all
  select 10, 'perdida_sobre_existencia_promedio',
         'Pérdida sobre existencia promedio', pr.unidad_base,
         case when pr.existencia_promedio is null or pr.existencia_promedio <= 0 then null
              else round(100.0 * coalesce((select sum(b.unidades) from bajas b
                                            where b.unidad_base = pr.unidad_base), 0)
                         / pr.existencia_promedio, 2) end,
         coalesce((select sum(b.unidades) from bajas b
                    where b.unidad_base = pr.unidad_base), 0),
         pr.existencia_promedio,
         'porcentaje',
         (pr.existencia_promedio is not null and pr.existencia_promedio > 0),
         case when pr.existencia_promedio is null or pr.existencia_promedio <= 0
              then 'La existencia promedio del periodo es cero en esta unidad: el porcentaje no se '
                   || 'puede calcular.' end
    from promedio pr;
end;
$$;

comment on function public.tablero_desempeno(date, date, text, categoria_producto, uuid) is
  'Indicadores de desempeno del proceso, una fila por indicador. Los que son porcentajes de lineas o '
  'conteos de actas no tienen unidad; los que son unidades devuelven una fila por unidad de medida '
  'base, porque ninguna cifra suma unidades distintas (decision T2). aplicable en falso significa que '
  'el denominador esta vacio y la nota dice por que: cero por ciento y no medible son hechos '
  'distintos. La oportunidad se cuenta solo sobre las ordenes que declararon fecha de entrega '
  'esperada, que cierra el asunto P21. Ningun indicador es monetario (regla innegociable 9).';

-- =================================================================================================
-- 10. CIERRE DE LAS FUNCIONES EN ESTA MISMA MIGRACION
-- =================================================================================================
-- RESTRICCION 9 DEL MOTOR, LA QUE COSTO UNA RECONSTRUCCION DETENIDA. Toda funcion de `public` nace
-- ABIERTA -PostgreSQL concede a PUBLIC y Supabase a `anon` y `authenticated`- y el cierre general de
-- `supabase/funciones/9999` se aplica DESPUES de todas las migraciones, de modo que no alcanza a
-- esta fase: `bd:migrar` se detendria denunciando cada funcion abierta de mas. Los tres roles del
-- revoke hacen falta. Y las mismas concesiones se repiten en 9999 y se declaran en la lista blanca
-- `FUNCIONES_ABIERTAS_AUTORIZADAS`: escribir uno solo de los dos sitios detuvo la corrida del
-- 2026-11-21.
revoke all on function public.tablero_encabezado() from public, anon, authenticated;
grant execute on function public.tablero_encabezado() to authenticated;

revoke all on function public.tablero_historico(text) from public, anon, authenticated;
grant execute on function public.tablero_historico(text) to authenticated;

revoke all on function public.tablero_alertas(text, categoria_producto, uuid)
  from public, anon, authenticated;
grant execute on function public.tablero_alertas(text, categoria_producto, uuid) to authenticated;

revoke all on function public.tablero_existencias(text, categoria_producto)
  from public, anon, authenticated;
grant execute on function public.tablero_existencias(text, categoria_producto) to authenticated;

revoke all on function public.tablero_inmovilizado(text, categoria_producto)
  from public, anon, authenticated;
grant execute on function public.tablero_inmovilizado(text, categoria_producto) to authenticated;

revoke all on function public.tablero_rotacion(date, date, text, categoria_producto, uuid)
  from public, anon, authenticated;
grant execute on function public.tablero_rotacion(date, date, text, categoria_producto, uuid)
  to authenticated;

revoke all on function public.tablero_consumo_por_area(date, date, text, categoria_producto, uuid)
  from public, anon, authenticated;
grant execute on function public.tablero_consumo_por_area(
  date, date, text, categoria_producto, uuid) to authenticated;

revoke all on function public.tablero_tendencia_consumo(date, date, text, categoria_producto, uuid)
  from public, anon, authenticated;
grant execute on function public.tablero_tendencia_consumo(
  date, date, text, categoria_producto, uuid) to authenticated;

revoke all on function public.tablero_desempeno(date, date, text, categoria_producto, uuid)
  from public, anon, authenticated;
grant execute on function public.tablero_desempeno(date, date, text, categoria_producto, uuid)
  to authenticated;

-- Los ayudantes de `interno` NO se conceden a nadie: no son puntos de entrada y la interfaz de datos
-- no publica ese esquema. Las funciones `security definer` de `public` que los invocan corren como
-- su dueno y por tanto si pueden ejecutarlos (numeral 8 del contrato).
revoke all on function interno.parametros_tablero() from public, anon, authenticated;
revoke all on function interno.sumar_meses_a_dia(date, int) from public, anon, authenticated;
revoke all on function interno.franja_vencimiento(date, date, int, int)
  from public, anon, authenticated;
revoke all on function interno.almacenes_tablero(text) from public, anon, authenticated;
revoke all on function interno.consumo_tablero(date, date, text, categoria_producto, uuid)
  from public, anon, authenticated;
revoke all on function interno.existencia_tablero(text, categoria_producto)
  from public, anon, authenticated;
revoke all on function interno.saldo_balde_a_fecha(text, text, text, date)
  from public, anon, authenticated;
