-- =================================================================================================
-- 0046. STOCK MINIMO INSTITUCIONAL Y TEXTOS DE LA ALERTA DE SOLICITUD PENDIENTE (Paso 17A)
-- =================================================================================================
-- CORRIGE TRES COSAS DE LA MIGRACION 0045, QUE YA ESTA APLICADA Y POR LO TANTO ES HISTORIA
-- INMUTABLE (restriccion 5 del motor): una migracion que ya figura en interno._migraciones_aplicadas
-- no se vuelve a ejecutar nunca, de modo que corregir su texto no repararia ninguna base. Las tres
-- correcciones van aqui, en una migracion nueva e idempotente.
--
-- NOTA DE IMPLEMENTACION. 2026-11-25, Paso 17A. Las tres correcciones las dispuso el propietario en
-- la orden de la etapa; la forma de implementarlas es decision de Claude, sujeta a revision.
--
-- -------------------------------------------------------------------------------------------------
-- 1. LA EXISTENCIA CONTRA LA QUE SE COMPARA EL STOCK MINIMO ES LA DE LA INSTITUCION, NO LA DEL
--    ALCANCE DEL USUARIO
-- -------------------------------------------------------------------------------------------------
-- QUE DECIA LA 0045 Y POR QUE NO SERVIA. La alerta 6 sumaba la existencia con
-- interno.existencia_tablero(null, p_categoria), que esta acotada a los almacenes ASIGNADOS al
-- usuario de la sesion. De ahi se seguian tres consecuencias indeseables. La primera es que la
-- cifra cambiaba de un usuario a otro: el auxiliar, asignado a dos almacenes, veia un producto bajo
-- minimo que el lider, asignado a tres, no veia, y los dos tenian razon desde su propio alcance, de
-- modo que la pregunta «esta este producto bajo minimo» no tenia una sola respuesta. La segunda es
-- que la cifra era incoherente con el dato con el que se compara: el stock minimo es un atributo del
-- maestro de producto, la cantidad que LA INSTITUCION quiere tener, y compararlo con la existencia
-- de un subconjunto de almacenes declara bajo minimo lo que no lo esta. La tercera es que la alerta
-- propone «generar pedido»: pedirle al proveedor lo que la institucion ya tiene en otro almacen es
-- precisamente el error que la alerta deberia evitar.
--
-- QUE ENTRA Y QUE NO ENTRA EN LA CIFRA, Y POR QUE.
--   - NO ENTRA LA CUARENTENA. Lo retenido en un almacen de cuarentena no esta disponible para
--     consumo -la regla R12 y el codigo MDCUA prohiben despacharlo y trasladarlo-, de modo que
--     contarlo como existencia diria que hay con que atender la demanda cuando no lo hay. Es la
--     misma razon por la que la alerta de proximos a vencer excluye la cuarentena: no se propone una
--     accion sobre existencia que la base va a negar.
--   - NO ENTRAN LOS LOTES VENCIDOS. La regla innegociable 3 los bloquea para dispensacion: son
--     existencia fisica pero no son existencia disponible, y un minimo cubierto con lotes vencidos
--     es un minimo descubierto.
--   - SI ENTRAN TODOS LOS ALMACENES QUE NO SON DE CUARENTENA, esten o no asignados al usuario.
--
-- POR QUE ESTO NO VIOLA LA SEGURIDAD DE FILA, QUE ES LA PREGUNTA OBLIGADA DEL NUMERAL 7. La funcion
-- devuelve UNICAMENTE EL AGREGADO POR PRODUCTO: una cifra y nada mas. No devuelve el lote, ni el
-- almacen, ni el saldo de un almacen que el usuario no tiene asignado, de modo que nadie puede
-- reconstruir desde ella la existencia de un almacen ajeno. Y es exactamente el reparto que el
-- numeral 7 prescribe: la pantalla no deduce la regla de una tabla recortada, le pide a la base la
-- respuesta ya calculada, con una funcion de solo lectura que devuelve lo que la pantalla necesita
-- mostrar y nada mas. El efecto buscado es que la cifra sea IDENTICA para todos, que es lo que hace
-- util un minimo institucional.
--
-- Y POR QUE LA ALERTA SOLO LA VE QUIEN PUEDE CREAR ORDENES DE PEDIDO. La decision T4 de la etapa
-- dice que una alerta sin accion para ese usuario no se muestra, y es el mismo criterio con el que
-- la alerta de solicitudes pendientes se calcula solo para quien tiene solicitudes/decidir. La
-- accion de esta alerta es generar una orden de pedido, y su enlace lleva a /ordenes con el contexto
-- que carga los productos bajo minimo: a quien no puede crear ordenes el aviso no le ofrece nada que
-- hacer, y ademas le mostraria una cifra de toda la institucion sin que tenga como actuar sobre
-- ella. Hoy ordenes/crear lo tienen el auxiliar de almacen, el lider de almacen y el
-- superadministrador por la fila comodin de la matriz de permisos.
--
-- -------------------------------------------------------------------------------------------------
-- 2. EL DETALLE DE LA SOLICITUD PENDIENTE NO MUESTRA EL IDENTIFICADOR DEL ENUMERADO
-- -------------------------------------------------------------------------------------------------
-- La 0045 escribia `s.tipo::text`, es decir «baja_deterioro», en un texto que el operario lee en la
-- pantalla y en el Excel. Un identificador interno en un texto visible obliga a quien lo lee a
-- traducirlo, y en un archivo que puede acabar en una visita de habilitacion es peor que feo: es un
-- dato que el lector no puede interpretar. El rotulo se compone aqui, con el mismo criterio que la
-- interfaz ya usa en src/dominio/solicitudes.ts: el ajuste nombra su SENTIDO, porque un ajuste de
-- entrada y uno de salida son hechos opuestos y «ajuste de inventario» los deja indistinguibles en
-- un aviso que no muestra el signo de la cantidad.
--
-- -------------------------------------------------------------------------------------------------
-- 3. LA SOLICITUD PENDIENTE LLEVA LA FECHA DE VENCIMIENTO REAL DE SU LOTE
-- -------------------------------------------------------------------------------------------------
-- La 0045 devolvia `null::date` en la columna fecha_vencimiento de esa alerta, y la pantalla
-- escribia «No aplica». Eso afirma algo falso: el lote de una baja por vencimiento SI tiene fecha de
-- vencimiento, y es precisamente el dato que explica la solicitud. Se resuelve con
-- public.vencimiento_de_lote, la MISMA funcion con la que registrar_salida decide si un lote esta
-- vencido, para que no existan dos definiciones de cual es el vencimiento de un lote. Queda nula
-- solo cuando el lote de verdad no tiene vencimiento, que es el caso del insumo sin control de lote,
-- y entonces «No aplica» es cierto.
--
-- POR QUE PL/pgSQL Y NO SQL, QUE ES LA INVARIANTE DE ARQUITECTURA Y NO UNA PREFERENCIA DE ESTILO
-- (restriccion 13 del motor, y el mismo razonamiento que dejo escrito interno.saldo_balde_a_fecha en
-- la 0045). public.vencimiento_de_lote y public.tiene_permiso viven en las capas de funciones y de
-- politicas, que se aplican DESPUES de todas las migraciones. El cuerpo de una funcion
-- `language sql` se ANALIZA al crearla y el create fallaria con «function does not exist» en la
-- reconstruccion desde base vacia; el de una PL/pgSQL es una cadena opaca para el motor y sus
-- nombres se resuelven AL EJECUTARLA, cuando la capa de funciones lleva aplicada desde el primer
-- despliegue. tablero_alertas ya era PL/pgSQL por esta misma razon.

-- =================================================================================================
-- 1. EXISTENCIA DISPONIBLE DE TODA LA INSTITUCION, POR PRODUCTO
-- =================================================================================================
-- DEVUELVE SOLO EL AGREGADO, una fila por producto con existencia disponible. Un producto sin
-- ninguna no devuelve fila: quien la consulta trata la ausencia como cero, y asi la funcion no tiene
-- que recorrer el maestro completo para producir ceros.
--
-- SOLO SALDO POSITIVO, con el mismo criterio que interno.existencia_tablero dejo escrito: un balde
-- en cero no es existencia y uno negativo no puede existir por la regla innegociable 8. Se repite
-- aqui el criterio y no la consulta, porque esta funcion NO PUEDE delegar en existencia_tablero: esa
-- esta acotada al alcance del usuario, que es justamente lo que aqui no debe aplicarse.
--
-- VA EN `interno` Y NO SE ABRE A NADIE. La interfaz no la invoca: la invoca tablero_alertas, que es
-- la que decide a quien le muestra la alerta. Abrirla seria ofrecer a cualquier usuario la
-- existencia institucional de cualquier producto sin pasar por esa decision.
create or replace function interno.existencia_institucional(
  p_categoria categoria_producto
)
returns table (
  producto_codigo text,
  existencia numeric
)
language plpgsql
stable
security definer
set search_path = public, interno
as $$
begin
  return query
    select v.producto_codigo, sum(v.saldo)
      from vw_saldo v
      join producto p on p.codigo_interno = v.producto_codigo
      join almacen a on a.codigo = v.almacen_codigo
     where v.saldo > 0
       and a.tipo <> 'cuarentena'
       and (v.fecha_vencimiento is null
            or v.fecha_vencimiento > public.hoy_institucional())
       and (p_categoria is null or p.categoria = p_categoria)
     group by v.producto_codigo;
end;
$$;

comment on function interno.existencia_institucional(categoria_producto) is
  'Existencia DISPONIBLE de toda la institucion por producto: la suma de los almacenes que no son de '
  'cuarentena, sin los lotes vencidos, e independiente de los almacenes asignados al usuario. Es el '
  'termino con el que se compara el stock minimo del maestro de producto, que es un dato '
  'institucional. Devuelve solo el agregado por producto -ningun lote y ningun almacen-, de modo que '
  'no revela el detalle de un almacen ajeno.';

revoke all on function interno.existencia_institucional(categoria_producto)
  from public, anon, authenticated;

-- =================================================================================================
-- 2. tablero_alertas, RECREADA CON LAS TRES CORRECCIONES
-- =================================================================================================
-- LA LISTA DE COLUMNAS NO CAMBIA -ni su orden, ni su tipo-, de modo que `create or replace` basta y
-- no hace falta el `drop` previo que exige la restriccion 1 del motor. Se reproduce el cuerpo
-- COMPLETO, porque una funcion no se puede reemplazar a trozos; los bloques que no cambian se
-- conservan palabra por palabra, con sus razones, para que esta version sea legible por si sola y
-- nadie tenga que leer dos migraciones a la vez para saber que hace la funcion.
--
-- EL REVOKE Y EL GRANT SE REPITEN AQUI aunque `create or replace` CONSERVE los privilegios de la
-- funcion que reemplaza. Es la restriccion 9 del motor y su segunda forma: lo que reabre una funcion
-- es el par drop + create, no el replace, pero escribir el cierre en toda migracion que toque una
-- funcion de public cuesta dos lineas y elimina la pregunta. El alcance es el mismo que autorizan
-- supabase/funciones/9999 y la lista blanca FUNCIONES_ABIERTAS_AUTORIZADAS, que no cambian: esta
-- migracion no crea ninguna funcion nueva en el esquema public.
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
  v_pide boolean;
begin
  perform public.usuario_de_sesion();
  -- EL ALCANCE SE RESUELVE AL ENTRAR, para que un almacen ajeno se rechace con MDPER SIEMPRE y no
  -- solo cuando el plan de la consulta llegue a evaluar el predicado del alcance. Devolver ceros
  -- ante un almacen que no se tiene asignado diria que ese almacen esta vacio, y es falso.
  perform 1 from interno.almacenes_tablero(p_almacen);
  select * into v_param from interno.parametros_tablero();
  v_hoy := public.hoy_institucional();
  v_decide := public.tiene_permiso('solicitudes', 'decidir');
  -- QUIEN PUEDE PEDIR es quien recibe la alerta de bajo minimo, por la decision T4: una alerta sin
  -- accion para ese usuario no se muestra, y la accion de esa alerta es generar una orden de pedido.
  v_pide := public.tiene_permiso('ordenes', 'crear');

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
  --
  --    EL TIPO SE NOMBRA CON PALABRAS Y NO CON EL IDENTIFICADOR DEL ENUMERADO, y el ajuste nombra su
  --    SENTIDO: un ajuste de entrada suma existencia y uno de salida la retira, de modo que
  --    «ajuste de inventario» los dejaria indistinguibles. Es el mismo rotulo que la bandeja de
  --    aprobaciones ya usa. El `else` final no es decoracion: si alguna vez se agrega un valor al
  --    enumerado y nadie actualiza este caso, la fila dira «aprobacion pendiente de decision», que
  --    es cierto aunque sea impreciso, en lugar de quedar nula y borrar el consecutivo del aviso.
  --
  --    LA FECHA DE VENCIMIENTO ES LA REAL DEL LOTE, resuelta con public.vencimiento_de_lote, la
  --    misma funcion con la que registrar_salida decide si un lote esta vencido. Devolverla nula
  --    hacia que la pantalla escribiera «No aplica» sobre un lote que si tiene vencimiento, y en una
  --    baja por vencimiento esa fecha es justamente la razon del tramite. Queda nula solo cuando el
  --    lote no tiene vencimiento -el insumo sin control de lote-, y entonces «No aplica» es cierto.
  if v_decide then
    return query
      select 2, 'solicitud_pendiente', 'info',
             s.producto_codigo, p.descripcion, p.categoria::text, s.lote,
             s.almacen_codigo, a.nombre,
             public.vencimiento_de_lote(s.producto_codigo, s.lote, s.almacen_codigo),
             null::int,
             abs(s.cantidad), um.nombre,
             'Solicitud ' || s.consecutivo || ' de '
               || case
                    when s.tipo = 'baja_vencimiento' then 'baja por vencimiento'
                    when s.tipo = 'baja_deterioro' then 'baja por deterioro'
                    when s.tipo = 'ajuste' and s.sentido = 'entrada' then 'ajuste de entrada'
                    when s.tipo = 'ajuste' and s.sentido = 'salida' then 'ajuste de salida'
                    when s.tipo = 'ajuste' then 'ajuste de inventario'
                    when s.tipo = 'liberacion_cuarentena' then 'liberación de cuarentena'
                    else 'aprobación'
                  end
               || ' pendiente de decisión.',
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
  --        corresponde.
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
  --    base, y se compara contra la existencia DISPONIBLE DE TODA LA INSTITUCION.
  --    LA COMPARACION ES SEGURA EN UNIDADES (decision T2): los dos terminos estan en la unidad base
  --    del mismo producto. Es la unica cifra del tablero donde se suman cantidades sin desglosar por
  --    unidad, y se puede porque nunca cruza productos.
  --    SOLO PRODUCTOS ACTIVOS: pedir existencia de un producto que la institucion dio de baja del
  --    maestro no es una accion que nadie quiera.
  --    NI EL FILTRO DE ALMACEN NI LOS ALMACENES ASIGNADOS ACOTAN ESTA CIFRA, y el encabezado de esta
  --    migracion explica por que: el minimo es institucional y la cifra tiene que ser la misma para
  --    todos. La fila dice de que esta hecha la existencia, para que nadie la lea como la del
  --    almacen filtrado.
  --    LA VE SOLO QUIEN PUEDE CREAR ORDENES DE PEDIDO, que es la accion que propone (decision T4).
  if v_pide then
    return query
      select 6, 'bajo_minimo', 'rojo',
             p.codigo_interno, p.descripcion, p.categoria::text, null::text,
             null::text, null::text, null::date, null::int,
             coalesce(s.existencia, 0), um.nombre,
             'Existencia disponible '
               || rtrim(trim(to_char(coalesce(s.existencia, 0), 'FM999999990.999')), '.')
               || ' frente a un mínimo de '
               || rtrim(trim(to_char(p.stock_minimo, 'FM999999990.999')), '.')
               || ', medida en toda la institución sin la cuarentena ni los lotes vencidos: el '
               || 'mínimo es del maestro de producto y no se reparte por almacén.',
             'Generar pedido', '/ordenes',
             jsonb_build_object('cargar', 'stock_minimo')
        from producto p
        join unidad_medida um on um.id = p.unidad_base_id
        left join interno.existencia_institucional(p_categoria) s
          on s.producto_codigo = p.codigo_interno
       where p.estado = 'activo'
         and p.stock_minimo > 0
         and (p_categoria is null or p.categoria = p_categoria)
         and coalesce(s.existencia, 0) < p.stock_minimo
       order by p.codigo_interno;
  end if;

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
  'sabe recibir. Dos alertas se calculan solo para quien puede actuar sobre ellas: las solicitudes '
  'pendientes para quien tiene solicitudes/decidir, y el bajo stock minimo para quien tiene '
  'ordenes/crear. El bajo minimo compara el minimo del maestro de producto contra la existencia '
  'disponible de TODA la institucion -sin cuarentena y sin lotes vencidos-, de modo que la cifra es '
  'identica para todos los usuarios. El periodo no aplica a este bloque -una alerta describe el '
  'estado de hoy- y el area aplica solo a las solicitudes de area.';

revoke all on function public.tablero_alertas(text, categoria_producto, uuid)
  from public, anon, authenticated;
grant execute on function public.tablero_alertas(text, categoria_producto, uuid) to authenticated;
