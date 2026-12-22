-- Migracion 0041. Ciclo de vida de la toma de inventario fisico: identidad propia, fotografia
-- congelada, marca de agua del kardex, cancelacion con justificacion y la facultad de cerrar
-- (Paso 15, modulo M10). Cierra el asunto P6 de docs/13 por el lado de la base.
--
-- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (toma de inventario fisico, M10). Se construye sobre
-- las decisiones D1 a D5 de la orden de etapa, que son del PROPIETARIO. Se deja anotada aqui de
-- forma autosuficiente porque la conversacion que la origino se borra al cerrar el paso.
--
-- =======================================================================================
-- QUE CAMBIA RESPECTO DE LA MIGRACION 0009, Y POR QUE
-- =======================================================================================
-- La 0009 creo las dos tablas de la toma con la forma que el Paso 4 podia anticipar: la cabecera
-- llevaba un `consecutivo text` como clave primaria, el detalle lo referenciaba por ese consecutivo,
-- y no habia ni vencimiento, ni marca de agua, ni rastro de quien conto cada linea. Esta migracion
-- las lleva a la forma que el modulo necesita. Los cuatro cambios de fondo:
--
--   1. LA TOMA ABIERTA NO TIENE CONSECUTIVO (decision D1). Un consecutivo que se toma y despues se
--      descarta PARTE LA SERIE, que es exactamente lo que el Paso 7 corrigio al adoptar el contador
--      transaccional (asunto P16) y lo que el Paso 10 decidio para el borrador de documento (asunto
--      P22: el borrador no es un estado de documento). Una toma puede cancelarse, de modo que si
--      naciera con numero habria numeros de toma emitidos que no corresponden a ningun documento, y
--      un auditor que recorra la serie TI- encontraria huecos inexplicables. Por eso la cabecera
--      pasa a tener una identidad INTERNA (`id`), que no se imprime en ningun papel, y el
--      consecutivo de la serie TI- se asigna UNICAMENTE al grabar, cuando nace el documento de tipo
--      toma_inventario con sus movimientos. La columna `documento_consecutivo` guarda ese vinculo.
--      La columna `consecutivo` de la 0009 desaparece: no era un consecutivo de serie -lo escribia
--      el operario a mano, porque la tabla tenia insercion directa concedida- y ninguna serie del
--      sistema la alimentaba. Ninguna institucion la ha usado: el modulo no existia en la interfaz
--      (apuntaba al marcador provisional), de modo que la unica escritura posible era directa y el
--      banco de pruebas, que es quien la hacia, siempre revierte su transaccion.
--
--   2. LA FOTOGRAFIA SE GUARDA COMPLETA (decision D2). Cada linea conserva el saldo teorico
--      congelado al iniciar -que la base copia de vw_saldo, sin escribir una tercera suma del saldo
--      (regla innegociable 7 y asunto P29)- y ademas el VENCIMIENTO del lote, que antes no se
--      guardaba y que la hoja de conteo necesita imprimir. La cabecera guarda la MARCA DE AGUA del
--      kardex: el id maximo de movimiento_kardex en el instante de iniciar.
--
--   3. SE SABE QUIEN CONTO CADA LINEA, CUANDO Y CONTRA QUE (decision D3). Cada linea guarda el
--      usuario y la marca del servidor de la captura, y el id maximo de movimiento_kardex DE ESE
--      BALDE en ese instante. Esa ultima columna es la barrera real contra el movimiento ocurrido
--      durante la toma: al grabar, una linea cuyo balde tenga un movimiento con id mayor esta
--      desactualizada y la base rechaza el grabado con el codigo nuevo MDTOM.
--
--      ES EL ID Y NO LA MARCA DE TIEMPO, por la misma razon por la que la anulacion mide asi el
--      «movimiento posterior»: fecha_hora toma now(), que es CONSTANTE durante toda una transaccion
--      (regla innegociable 4), de modo que dos movimientos nacidos juntos empatan. El id de
--      insercion es estrictamente creciente y nunca empata.
--
--   4. LA TOMA SE PUEDE CANCELAR (decision D1). Con justificacion obligatoria, quedando visible como
--      cancelada y sin consumir numeracion. Nada se borra (regla innegociable 5).
--
-- LO QUE NO CAMBIA, Y CONVIENE DECIRLO: no se agrega ninguna columna ni tabla que ALMACENE saldo
-- (regla innegociable 7). `saldo_teorico` no es un saldo vigente: es la FOTOGRAFIA de un instante,
-- un dato historico del documento de la toma, del mismo tipo que `fecha_vencimiento` en
-- movimiento_kardex. El saldo vigente se sigue calculando sumando el kardex, y el ajuste que la
-- toma genera se calcula contra ese saldo vigente y no contra la fotografia (decision D3). Tampoco
-- se agrega ningun campo monetario (regla innegociable 9).

-- =======================================================================================
-- 0. LA GUARDA: esta migracion TRANSFORMA dos tablas y se niega a hacerlo a ciegas
-- =======================================================================================
-- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15. La agrego la auditoria del paso, y es la clase de
-- cosa que solo se ve simulando la corrida de ACTUALIZACION sobre una base con datos.
--
-- QUE PASA SI HAY FILAS. Esta migracion cambia la clave primaria de la cabecera, elimina dos
-- columnas y agrega restricciones que las filas VIEJAS no pueden cumplir, porque se escribieron
-- cuando esas columnas no existian. Tres ejemplos concretos: una toma ya `cerrada` por la version
-- del Paso 4 no tiene `documento_consecutivo` -la columna nace aqui- y `ck_toma_cerrada_con_documento`
-- la rechazaria con 23514; una linea con `conteo_fisico` escrito no tiene `contado_por` ni marca de
-- agua, y `ck_toma_linea_contada_con_rastro` la rechazaria igual; y el `consecutivo` viejo de la
-- toma, que era un rotulo que el operario escribia a mano, no tiene columna donde sobrevivir, lo que
-- choca con la regla innegociable 5.
--
-- POR QUE SE DETIENE EN LUGAR DE ADAPTAR LAS FILAS. Porque no hay forma honesta de adaptarlas:
-- inventar un `documento_consecutivo` para una toma cerrada sin documento seria fabricar un
-- documento que nunca existio, y rellenar `contado_por` seria atribuirle a alguien un conteo que no
-- hizo. Antes que eso, la migracion se niega, dice exactamente que encontro y deja la base intacta:
-- su transaccion se revierte entera y no queda nada a medio migrar.
--
-- POR QUE EN LA PRACTICA NO SE VA A DISPARAR. El modulo no existia en la interfaz -la ruta apuntaba
-- al marcador provisional-, de modo que la unica escritura posible era directa, y quien la hacia era
-- el banco de pruebas, cuyas transacciones SIEMPRE se revierten. Las dos tablas deben estar vacias
-- en cualquier despliegue. Si no lo estan, las filas vienen de una prueba manual y hay que mirarlas
-- antes de transformarlas, que es justo lo que esta guarda obliga a hacer.
do $$
declare
  v_tomas bigint;
  v_lineas bigint;
begin
  select count(*) into v_tomas from toma_inventario;
  select count(*) into v_lineas from toma_inventario_linea;
  if v_tomas > 0 or v_lineas > 0 then
    raise exception 'La migracion 0041 no se aplica: las tablas de la toma de inventario tienen '
      'datos (% toma(s) y % linea(s)) y esta migracion transforma su estructura -cambia la clave '
      'primaria, elimina dos columnas y agrega restricciones que las filas escritas antes de este '
      'paso no pueden cumplir-. No se adaptan solas porque no hay forma honesta de hacerlo: habria '
      'que inventar el documento de una toma cerrada o atribuirle a alguien un conteo que no hizo. '
      'La base queda INTACTA. Esas filas no pueden venir de la aplicacion, porque el modulo no '
      'existia en la interfaz: revise de donde salieron antes de migrar.',
      v_tomas, v_lineas using errcode = 'MDVAL';
  end if;
end
$$;

-- =======================================================================================
-- 0-bis. LAS POLITICAS QUE DEPENDEN DE LAS COLUMNAS QUE ESTA MIGRACION ELIMINA
-- =======================================================================================
-- NOTA DE IMPLEMENTACION. 2026-11-19. Paso 15. ESTA SECCION NO ESTABA Y SU AUSENCIA DETUVO LA
-- CORRIDA DE ACTUALIZACION con el error 2BP01: «cannot drop column consecutivo of table
-- toma_inventario because other objects depend on it», nombrando las tres politicas de
-- toma_inventario_linea. Es la clase de defecto que SOLO la corrida de actualizacion puede ver, y
-- conviene entender por que, porque la asimetria se repite con cualquier columna que se elimine.
--
-- EL PORQUE. Las politicas de seguridad a nivel de fila viven en la capa REAPLICABLE
-- (supabase/politicas), que se aplica DESPUES de todas las migraciones. De ahi que los dos caminos
-- de la cadena lleguen a esta migracion en estados distintos:
--
--   * RECONSTRUCCION desde base vacia: cuando esta migracion corre, las politicas todavia NO
--     EXISTEN -nadie las ha creado-, de modo que nada depende de la columna y el drop pasa. La
--     migracion se veia correcta.
--   * ACTUALIZACION sobre una base en operacion: las politicas YA EXISTEN, creadas por el ultimo
--     bd:aplicar-seguridad. Tres de ellas leen `toma_inventario.consecutivo` dentro de su
--     subconsulta, de modo que PostgreSQL registra una dependencia real y se niega a eliminar la
--     columna.
--
-- Dicho de otro modo: la reconstruccion no podia delatarlo y la actualizacion si. Es exactamente el
-- motivo por el que el contrato exige las dos corridas y en ese orden, y es lo que le habria
-- ocurrido al primer cliente que recibiera esta version: su base se habria quedado sin poder
-- actualizarse, con el inventario dentro.
--
-- QUE SE ELIMINA Y POR QUE ESTAS CINCO. Se eliminan las politicas con `drop policy if exists`, que
-- es idempotente y no falla si no existen (el caso de la reconstruccion). bd:aplicar-seguridad las
-- recrea despues desde supabase/politicas/0003, que es su dueno; esta migracion no las recrea, y no
-- debe hacerlo: seria una segunda definicion de la misma politica en dos capas distintas.
--
--   DEPENDEN DE VERDAD de las columnas que se eliminan, y son las tres que el motor nombro. Las
--   tres leen `t.consecutivo = toma_inventario_linea.toma_consecutivo`, es decir las DOS columnas
--   que esta migracion retira:
--     - toma_inventario_linea_lectura
--     - toma_inventario_linea_insercion
--     - toma_inventario_linea_actualizacion
--
--   NO DEPENDEN de ninguna columna que se elimine -las dos leen unicamente `almacen_codigo`, que
--   sobrevive- y se eliminan igual, por dos razones distintas de la anterior: la primera es que el
--   Paso 15 RETIRA la de insercion (las tablas de la toma quedan en solo lectura), de modo que
--   dejarla viva aqui solo retrasaria su desaparicion hasta bd:aplicar-seguridad; y la segunda es
--   que eliminar las dos deja la tabla en un estado conocido y no en uno que dependa de lo que
--   hubiera antes:
--     - toma_inventario_insercion
--     - toma_inventario_lectura
--
-- EL ESTADO ENTRE ESTA MIGRACION Y bd:aplicar-seguridad, dicho de frente: las dos tablas quedan con
-- la seguridad de fila activada y SIN NINGUNA POLITICA, es decir CERRADAS para todo rol de la API.
-- Es el lado seguro -una tabla sin politica niega, no concede- y dura lo que tarde el comando
-- siguiente de la cadena. Si la cadena se detuviera ahi, la pantalla de la toma no leeria nada, que
-- es preferible a lo contrario.
--
-- LO QUE NO HACE FALTA ELIMINAR, y queda escrito para que nadie lo agregue por si acaso:
--   * `toma_inventario_pkey` (la clave primaria sobre `consecutivo`) y
--     `toma_inventario_linea_toma_consecutivo_fkey` (la clave foranea): son dependencias reales,
--     pero las elimina esta misma migracion mas abajo, de forma explicita y en el orden correcto
--     (la foranea antes que la primaria, o el drop de la primaria fallaria con 2BP01).
--   * `ix_toma_linea_toma`, el indice de la migracion 0009 sobre `toma_consecutivo`: PostgreSQL
--     elimina en silencio un indice cuyo unica columna desaparece, sin pedir `cascade` y sin error.
--     Su relevo es `ix_toma_linea_toma_id`, que esta migracion crea.
--   * `public.grabar_toma_inventario(text)`, que nombra `toma_consecutivo` en su cuerpo: un cuerpo
--     de funcion en PL/pgSQL es una CADENA OPACA para el motor, que no registra dependencia alguna
--     sobre las columnas que menciona, de modo que no bloquea el drop. Queda rota entre esta
--     migracion y bd:aplicar-seguridad, donde supabase/funciones/0012 elimina esa firma y crea la
--     nueva; en esa ventana nadie puede invocarla, porque los comandos de la cadena corren uno tras
--     otro. (La excepcion serian las funciones en lenguaje SQL con cuerpo `begin atomic`, que si
--     generan dependencias; este proyecto no usa ninguna: todas declaran su cuerpo como cadena.)
--   * Ninguna VISTA: en el conjunto de migraciones ya aplicadas no hay vista alguna que lea las
--     tablas de la toma. Las tres primeras las crea la migracion 0042, que corre despues.
--   * Ningun DISPARADOR: el primero sobre estas tablas lo crea esta misma migracion, mas abajo.
drop policy if exists toma_inventario_linea_lectura on toma_inventario_linea;
drop policy if exists toma_inventario_linea_insercion on toma_inventario_linea;
drop policy if exists toma_inventario_linea_actualizacion on toma_inventario_linea;
drop policy if exists toma_inventario_insercion on toma_inventario;
drop policy if exists toma_inventario_lectura on toma_inventario;

-- =======================================================================================
-- 1. toma_inventario_linea: identidad de la toma por id, no por consecutivo
-- =======================================================================================
-- El orden importa: primero se agrega la columna nueva y se traspasa el dato que hubiera, y solo
-- despues se sueltan la clave foranea y la columna vieja. Hacerlo al contrario perderia el vinculo
-- de cualquier fila existente.
alter table toma_inventario_linea
  add column if not exists toma_id bigint;

-- =======================================================================================
-- 2. toma_inventario: identidad interna propia
-- =======================================================================================
-- `generated by default as identity` y no bigserial, porque es la forma vigente del estandar y
-- porque "by default" (en lugar de "always") permite que una restauracion de respaldo reponga los
-- identificadores originales. Al agregarse sobre una tabla con filas, el motor rellena la columna
-- con valores de la secuencia, de modo que ninguna fila queda sin identidad.
alter table toma_inventario
  add column if not exists id bigint generated by default as identity;

-- Traspaso del vinculo: solo tiene efecto si la columna vieja todavia existe, es decir en la
-- primera aplicacion. En una segunda aplicacion no encuentra la columna y no hace nada.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'toma_inventario_linea'
      and column_name = 'toma_consecutivo'
  ) then
    execute $sql$
      update toma_inventario_linea l
         set toma_id = t.id
        from toma_inventario t
       where t.consecutivo = l.toma_consecutivo
         and l.toma_id is null
    $sql$;
  end if;
end
$$;

-- Clave primaria nueva. Se suelta la vieja (sobre `consecutivo`) y se pone la nueva sobre `id`. La
-- clave foranea del detalle ya no apunta a `consecutivo`, de modo que soltarla no deja nada colgando.
alter table toma_inventario_linea
  drop constraint if exists toma_inventario_linea_toma_consecutivo_fkey;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conname = 'toma_inventario_pkey' and conrelid = 'public.toma_inventario'::regclass
  ) then
    alter table toma_inventario drop constraint toma_inventario_pkey;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'pk_toma_inventario' and conrelid = 'public.toma_inventario'::regclass
  ) then
    alter table toma_inventario add constraint pk_toma_inventario primary key (id);
  end if;
end
$$;

alter table toma_inventario
  drop column if exists consecutivo;

-- =======================================================================================
-- 3. toma_inventario: columnas del ciclo de vida
-- =======================================================================================
-- nombre: rotulo libre con el que la institucion identifica la toma en la hoja de conteo impresa y
--   en el listado ("Arqueo trimestral", "Conteo ciclico de antibioticos"). Opcional.
-- marca_kardex: id maximo de movimiento_kardex al iniciar. Es la referencia con la que la pantalla
--   lista los documentos que ingresaron al almacen DESPUES de la fotografia.
-- documento_consecutivo: el documento de tipo toma_inventario que nace al grabar. Nulo mientras la
--   toma esta abierta y en una toma cancelada, para siempre.
-- grabada_por / cancelada_*: quien cerro o cancelo la toma y cuando, con su motivo escrito.
alter table toma_inventario
  add column if not exists nombre text,
  add column if not exists marca_kardex bigint not null default 0,
  add column if not exists documento_consecutivo text,
  add column if not exists grabada_por uuid references usuario (id),
  add column if not exists cancelada_en timestamptz,
  add column if not exists cancelada_por uuid references usuario (id),
  add column if not exists motivo_cancelacion text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_toma_documento'
  ) then
    alter table toma_inventario
      add constraint fk_toma_documento
      foreign key (documento_consecutivo) references documento (consecutivo);
  end if;
  -- Un documento de toma pertenece a UNA toma. Sin esta restriccion, dos tomas podrian declarar el
  -- mismo documento y el kardex no sabria a cual de las dos saltar desde el movimiento de ajuste.
  if not exists (
    select 1 from pg_constraint where conname = 'ux_toma_documento'
  ) then
    alter table toma_inventario
      add constraint ux_toma_documento unique (documento_consecutivo);
  end if;
end
$$;

-- ---------------------------------------------------------------------------------------
-- Las barreras del estado, en la propia tabla
-- ---------------------------------------------------------------------------------------
-- Cada restriccion impide que una ruta de escritura -incluida una funcion nueva mal escrita- deje
-- la cabecera en un estado que no significa nada. Nombran los valores del ENUMERADO directamente y
-- no su texto, por la restriccion 8 del motor: `tipo::text` no es inmutable y una restriccion que lo
-- usara fallaria al crearse.
--
-- OJO CON LA SEMANTICA DE UN `check` QUE SE EVALUA A NULO: se considera CUMPLIDO. Por eso cada
-- restriccion que exige la PRESENCIA de un dato lo dice con `is not null` de forma explicita, y no
-- se confia en una comparacion que con un nulo pasaria de largo. Es la leccion que dejo la
-- restriccion de `sentido` en la migracion 0036.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ck_toma_cerrada_con_documento') then
    alter table toma_inventario
      add constraint ck_toma_cerrada_con_documento
      check (
        estado <> 'cerrada'
        or (documento_consecutivo is not null and fecha_cierre is not null)
      );
  end if;
  -- Una toma abierta o cancelada NO tiene documento: si lo tuviera, habria un documento de ajuste
  -- emitido por una toma que nunca se grabo.
  if not exists (select 1 from pg_constraint where conname = 'ck_toma_abierta_sin_documento') then
    alter table toma_inventario
      add constraint ck_toma_abierta_sin_documento
      check (estado = 'cerrada' or documento_consecutivo is null);
  end if;
  -- La cancelacion exige justificacion escrita (decision D1). El motivo no puede quedar en blanco ni
  -- en cadena vacia, y por eso se compara contra el texto recortado.
  if not exists (select 1 from pg_constraint where conname = 'ck_toma_cancelada_con_motivo') then
    alter table toma_inventario
      add constraint ck_toma_cancelada_con_motivo
      check (
        estado <> 'cancelada'
        or (
          cancelada_en is not null
          and cancelada_por is not null
          and motivo_cancelacion is not null
          and btrim(motivo_cancelacion) <> ''
        )
      );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ck_toma_marca_kardex_no_negativa') then
    alter table toma_inventario
      add constraint ck_toma_marca_kardex_no_negativa check (marca_kardex >= 0);
  end if;
end
$$;

-- ---------------------------------------------------------------------------------------
-- UNA SOLA TOMA ABIERTA POR ALMACEN, IMPUESTO POR LA BASE (decision D1)
-- ---------------------------------------------------------------------------------------
-- Es un indice unico PARCIAL: la unicidad rige solo sobre las filas en conteo, de modo que un
-- almacen puede acumular cuantas tomas cerradas y canceladas haga falta y a la vez no puede tener
-- dos abiertas. La funcion de inicio tambien lo comprueba, para poder dar un mensaje que nombre la
-- toma que ya esta abierta; pero la barrera que no se puede eludir es esta, y es la que impide que
-- dos inicios simultaneos creen dos tomas del mismo almacen.
create unique index if not exists ux_toma_abierta_por_almacen
  on toma_inventario (almacen_codigo)
  where estado = 'en_conteo';

create index if not exists ix_toma_almacen_estado
  on toma_inventario (almacen_codigo, estado);

create index if not exists ix_toma_documento
  on toma_inventario (documento_consecutivo)
  where documento_consecutivo is not null;

-- =======================================================================================
-- 4. toma_inventario_linea: fotografia, conteo y rastro de la captura
-- =======================================================================================
-- fecha_vencimiento: vencimiento del lote en el momento de la fotografia, tomado de
--   vencimiento_de_lote. Se congela como dato del documento, igual que lo hace movimiento_kardex.
-- marca_kardex_linea: id maximo de movimiento_kardex DE ESE BALDE en el instante de registrar el
--   conteo. Es la barrera de la decision D3.
-- contado_por / contado_en: quien conto y cuando, con el reloj del servidor (regla innegociable 4).
-- ajuste_aplicado: la cantidad con signo que el grabado realmente aplico. NO es lo mismo que
--   `diferencia`: la diferencia se mide contra la FOTOGRAFIA y es lo que el operario ve y firma,
--   mientras que el ajuste se calcula contra el saldo VIGENTE en el instante de grabar, que es lo
--   unico que deja el saldo exactamente igual al conteo (decision D3). Cuando no hubo movimiento
--   durante la toma las dos cifras coinciden, y guardar las dos permite demostrar que coincidieron.
alter table toma_inventario_linea
  add column if not exists fecha_vencimiento date,
  add column if not exists marca_kardex_linea bigint,
  add column if not exists contado_por uuid references usuario (id),
  add column if not exists contado_en timestamptz,
  add column if not exists ajuste_aplicado numeric;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'fk_toma_linea_toma') then
    alter table toma_inventario_linea
      add constraint fk_toma_linea_toma
      foreign key (toma_id) references toma_inventario (id);
  end if;
end
$$;

-- La columna vieja se suelta DESPUES de que el dato ya viaja en toma_id, y toma_id pasa a ser
-- obligatoria: una linea sin toma no es nada.
alter table toma_inventario_linea
  drop column if exists toma_consecutivo;

alter table toma_inventario_linea
  alter column toma_id set not null;

-- ---------------------------------------------------------------------------------------
-- UN BALDE, UNA LINEA POR TOMA
-- ---------------------------------------------------------------------------------------
-- Se escribe con coalesce sobre el lote y NO como `unique (toma_id, producto_codigo, lote)`, y la
-- diferencia es la que hace que la restriccion sirva: en un indice unico, dos filas con NULL en una
-- columna NO se consideran iguales, de modo que un producto sin lote -el insumo- habria admitido
-- tantas lineas repetidas como se quisiera, y cada una habria generado su propio ajuste sobre el
-- mismo balde al grabar. Con el coalesce el nulo se compara como cadena vacia y la repeticion queda
-- impedida tambien para el insumo.
create unique index if not exists ux_toma_linea_balde
  on toma_inventario_linea (toma_id, producto_codigo, coalesce(lote, ''));

create index if not exists ix_toma_linea_toma_id
  on toma_inventario_linea (toma_id);

-- ---------------------------------------------------------------------------------------
-- LAS CANTIDADES SE ACOTAN EN LA TABLA, NO SOLO EN LA FUNCION (restriccion 10 del motor)
-- ---------------------------------------------------------------------------------------
-- Una columna `numeric` acepta 'NaN', 'Infinity' y '-Infinity', y los ORDENA POR ENCIMA de cualquier
-- numero: `'NaN' > 1e100` es verdadero. De ahi que una validacion escrita como `cantidad >= 0` los
-- deje pasar a los tres, y que una restriccion `check (conteo_fisico >= 0)` tampoco los detenga. Un
-- conteo `NaN` se convertiria en un ajuste `NaN` en el kardex, y eso envenena el saldo de ese balde
-- PARA SIEMPRE: toda suma que lo incluya devuelve `NaN`, el balde deja de tener saldo calculable y
-- ninguna operacion posterior se puede validar contra el. No hay anulacion que lo arregle, porque el
-- movimiento de reversion tambien sumaria `NaN`.
--
-- Se escribe `abs(x) < 1e15` y NO `x <> 'Infinity'::numeric`, por portabilidad: el literal
-- 'Infinity' en numeric solo existe desde PostgreSQL 14 y nombrarlo romperia la cadena en un
-- servidor anterior. El `<> 'NaN'` si se puede escribir, porque en numeric -a diferencia de los
-- flotantes- NaN es comparable con los operadores de igualdad.
--
-- El precedente es ck_solicitud_cantidad_finita de la migracion 0036, con la prueba M09-26.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'ck_toma_linea_conteo_finito') then
    alter table toma_inventario_linea
      add constraint ck_toma_linea_conteo_finito
      check (
        conteo_fisico is null
        or (
          conteo_fisico >= 0
          and conteo_fisico <> 'NaN'::numeric
          and abs(conteo_fisico) < 1e15
        )
      );
  end if;
  if not exists (select 1 from pg_constraint where conname = 'ck_toma_linea_saldo_finito') then
    alter table toma_inventario_linea
      add constraint ck_toma_linea_saldo_finito
      check (saldo_teorico <> 'NaN'::numeric and abs(saldo_teorico) < 1e15);
  end if;
  -- Una linea contada dice QUIEN la conto, CUANDO y contra que estado del kardex. Sin esta
  -- restriccion, una funcion nueva podria escribir el conteo sin la marca de agua y el rechazo por
  -- movimiento durante la toma quedaria sin con que compararse, es decir desactivado en silencio.
  if not exists (select 1 from pg_constraint where conname = 'ck_toma_linea_contada_con_rastro') then
    alter table toma_inventario_linea
      add constraint ck_toma_linea_contada_con_rastro
      check (
        conteo_fisico is null
        or (
          contado_por is not null
          and contado_en is not null
          and marca_kardex_linea is not null
        )
      );
  end if;
end
$$;

-- =======================================================================================
-- 5. El predicado de «balde con historia viva en el kardex», en un solo lugar
-- =======================================================================================
-- QUE DECIDE. Si un balde (producto, lote, almacen) existe de verdad en el kardex, mirando lo MISMO
-- que mira vencimiento_de_lote: descarta los movimientos de documentos ANULADOS y los de clase
-- `reversion`. Esa es la condicion que el Paso 14 fijo para admitir un ajuste de ENTRADA (pruebas
-- M09-27 y M09-29) y es la misma que la toma necesita para admitir una linea agregada a mano.
--
-- POR QUE NACE AQUI, EN UNA MIGRACION, Y NO EN supabase/funciones/. Porque es una pieza de ESQUEMA
-- que tanto la capa de funciones como un disparador pueden necesitar, y la dependencia solo se puede
-- dar en un sentido: la capa de funciones se aplica DESPUES de todas las migraciones
-- (bd:aplicar-seguridad corre tras bd:migrar), de modo que una migracion no puede invocar nada de
-- ella, mientras que las funciones si pueden invocar lo que nacio en una migracion. Naciendo aqui
-- queda disponible para los dos lados. Es el mismo motivo por el que los ayudantes de zona horaria
-- viven en la migracion 0029. La contrapartida es que no se reaplica en cada bd:aplicar-seguridad, y
-- por eso se escribe con `create or replace`: una correccion futura entra como migracion nueva
-- (restriccion 5 del motor).
--
-- HOY LA INVOCAN agregar_linea_toma y grabar_toma_inventario (capa de funciones), y las dos funciones
-- del Paso 14 que antes repetian el predicado a mano. El disparador de la seccion siguiente NO la
-- invoca, y alli esta escrito por que: exige la condicion mas debil -que el balde exista en el
-- kardex- para no rechazar la fotografia en un caso de borde.
--
-- POR QUE EN EL ESQUEMA `interno` Y NO EN `public`. No es un punto de entrada de la API: la invocan
-- el disparador y las funciones de negocio, que corren como sus duenos. El esquema interno no esta
-- expuesto a PostgREST, de modo que no hay nada que abrir ni que cerrar desde la lista blanca. El
-- `revoke` se escribe igual, de forma defensiva, porque una funcion NACE ABIERTA al rol PUBLIC
-- (restriccion 9 del motor) y dejar la intencion escrita cuesta una linea.
--
-- POR QUE EL PREDICADO SE UNIFICA EN LUGAR DE COPIARSE UNA TERCERA VEZ. La condicion estaba escrita
-- a mano en solicitar_baja_o_ajuste y otra vez en decidir_solicitud. Agregar una tercera copia para
-- la toma habria creado tres definiciones de la misma regla que pueden separarse sin que nadie lo
-- note, que es el defecto que los asuntos P5, P29 y P36 describen. Las dos funciones del Paso 14
-- pasan a invocar esta, de modo que la regla tiene UN solo sitio.
create or replace function interno.balde_con_historia_viva(
  p_producto text, p_lote text, p_almacen text
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from movimiento_kardex k
    join documento d on d.consecutivo = k.documento_consecutivo
    where k.producto_codigo = p_producto
      and k.lote is not distinct from p_lote
      and k.almacen_codigo = p_almacen
      and k.clase <> 'reversion'
      and d.estado <> 'anulada'
  );
$$;

revoke all on function interno.balde_con_historia_viva(text, text, text)
  from public, anon, authenticated;

comment on function interno.balde_con_historia_viva(text, text, text) is
  'Verdadero si el balde (producto, lote, almacen) tiene movimientos VIVOS en el kardex, mirando lo '
  'mismo que vencimiento_de_lote: descarta documentos anulados y movimientos de reversion. Es la '
  'condicion que admite un ajuste de entrada (Paso 14) y una linea agregada a una toma (Paso 15).';

-- =======================================================================================
-- 6. El disparador que protege las lineas de la toma
-- =======================================================================================
-- POR QUE UN DISPARADOR Y NO UNA RESTRICCION DE VERIFICACION. Es la restriccion 8 del motor: un
-- `check` solo puede mirar su PROPIA FILA. Las dos reglas de abajo cruzan tablas -la primera mira el
-- estado de la cabecera de la toma, la segunda mira el kardex- y por lo tanto no se pueden expresar
-- como restriccion. Los precedentes son interno.proteger_sigla_institucional (migracion 0016),
-- interno.validar_zona_horaria (0029) e interno.validar_motivo_retencion_linea (0034).
--
-- POR QUE NO BASTA CON DEJARLO EN LAS FUNCIONES DE GRABADO. Tambien lo dice la restriccion 8: una
-- funcion nueva mal escrita eludiria la regla, y el disparador no. Hoy las tablas de la toma no
-- admiten escritura directa desde la API (politicas/0002 y 0003), de modo que la unica ruta son las
-- funciones; esta barrera existe para la ruta que manana alguien agregue.
--
-- LAS DOS REGLAS:
--   1. No se toca una linea de una toma que no esta EN CONTEO. Agregar o recontar sobre una toma ya
--      cerrada reescribiria el detalle de un documento emitido (regla innegociable 5), y sobre una
--      cancelada resucitaria un tramite que alguien detuvo con su justificacion escrita.
--   2. Una linea NUEVA exige que su balde tenga historia viva en el kardex (decision D2). Un lote
--      que nunca existio no se crea por toma: naceria sin fecha de vencimiento y, por tanto, fuera
--      del bloqueo de la regla innegociable 3, que solo alcanza al lote con fecha conocida. Entra
--      por recepcion o por apertura de inventario, y el mensaje lo dice.
--      SOLO EN LA INSERCION, a proposito: al actualizar no se vuelve a exigir, porque un balde puede
--      quedarse legitimamente sin existencia durante la toma -un despacho que lo agota- y entonces
--      sigue teniendo historia viva, pero tambien porque el grabado ACTUALIZA las lineas para
--      escribir la diferencia y el ajuste aplicado, y una comprobacion de mas ahi solo podria
--      rechazar lo que ya se decidio.
create or replace function interno.validar_linea_toma()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_estado estado_toma;
  v_almacen text;
begin
  select estado, almacen_codigo into v_estado, v_almacen
    from toma_inventario where id = new.toma_id;
  if v_estado is null then
    raise exception 'No existe la toma de inventario %.', new.toma_id using errcode = 'MDVAL';
  end if;
  if v_estado <> 'en_conteo' then
    raise exception 'La toma de inventario % está en estado % y su detalle ya no se puede '
      'modificar.', new.toma_id, v_estado using errcode = 'MDVAL';
  end if;

  -- LO QUE ESTE DISPARADOR EXIGE ES «QUE EL BALDE EXISTA EN EL KARDEX», Y NO LA CONDICION MAS FUERTE
  -- DE HISTORIA VIVA. La frontera esta puesta a proposito y conviene entenderla, porque las dos
  -- reglas se parecen:
  --
  --   * AQUI, en la barrera que ninguna ruta puede eludir, se impide lo unico que seria IRREPARABLE:
  --     que una toma INVENTE un lote que nunca entro al almacen. Para eso basta con que exista
  --     algun movimiento del balde. Se escribe como una consulta directa sobre movimiento_kardex y
  --     no invocando public.saldo_de ni ninguna otra funcion de supabase/funciones/, porque una
  --     migracion -y el disparador que crea- no puede depender de la capa de funciones, que se
  --     aplica DESPUES de todas las migraciones (CLAUDE.md, cierre de modulo).
  --   * LA CONDICION FUERTE -historia VIVA, es decir descartando documentos anulados y movimientos
  --     de reversion- la exigen agregar_linea_toma al agregar la linea y grabar_toma_inventario
  --     sobre cada linea que vaya a producir un ajuste de ENTRADA. Ese es el caso que de verdad
  --     duele, y es el mismo que el Paso 14 cerro para el ajuste de entrada (pruebas M09-27 y
  --     M09-29): un balde cuyos movimientos estan todos anulados devuelve vencimiento NULO, y un
  --     lote sin fecha de vencimiento queda fuera del bloqueo de la regla innegociable 3.
  --
  -- Si la condicion fuerte viviera aqui, el disparador rechazaria la FOTOGRAFIA que
  -- iniciar_toma_inventario escribe desde vw_saldo en un caso de borde -un balde con saldo cuyos
  -- movimientos estan todos anulados- y el inicio de la toma fallaria entero, en lugar de dejar
  -- contar una existencia que el sistema declara tener. Dejar de contarla en silencio seria peor
  -- todavia: el operario no la veria en la hoja y la diferencia no se descubriria nunca.
  if tg_op = 'INSERT' and not exists (
    select 1 from movimiento_kardex k
    where k.producto_codigo = new.producto_codigo
      and k.lote is not distinct from new.lote
      and k.almacen_codigo = v_almacen
  ) then
    raise exception 'El lote % del producto % no existe en el kardex del almacén %, de modo que no '
      'se puede agregar a la toma. Un lote que nunca entró no se crea contándolo: nacería sin fecha '
      'de vencimiento y quedaría fuera del bloqueo automático por vencimiento. Ingrésela por '
      'recepción, que exige factura y fecha de vencimiento, o por la apertura de inventario.',
      coalesce(new.lote, 'sin lote'), new.producto_codigo, v_almacen using errcode = 'MDVAL';
  end if;

  return new;
end;
$$;

revoke all on function interno.validar_linea_toma() from public, anon, authenticated;

-- El drop previo sigue la forma de las migraciones 0018, 0029 y 0034: `create trigger` no admite
-- `or replace` en todas las versiones del motor y una migracion debe poder volver a aplicarse sobre
-- una base que ya la tenga sin abortar la cadena.
drop trigger if exists trg_validar_linea_toma on toma_inventario_linea;
create trigger trg_validar_linea_toma
  before insert or update on toma_inventario_linea
  for each row execute function interno.validar_linea_toma();

-- =======================================================================================
-- 7. La facultad de CERRAR la toma, separada de la de capturar (decision D5, asunto P6)
-- =======================================================================================
-- QUE SEPARA Y POR QUE. El modulo hace dos cosas de peso muy distinto: capturar el conteo fisico,
-- que es trabajo de piso del auxiliar, y grabar la toma, que en una sola transaccion genera los
-- movimientos de ajuste que modifican el inventario SIN aprobacion dual (regla R13, excepcion). Con
-- una sola accion -`crear`, que es lo que habia- quien captura es tambien quien ajusta, y el numeral
-- 19 asigna al lider la aprobacion de la toma fisica, no su ejecucion. Desde este paso:
--   toma_inventario/crear  -> capturar el conteo y agregar lineas. Auxiliar y lider (ya existia).
--   toma_inventario/cerrar -> iniciar, cancelar y grabar la toma. Lider y superadministrador.
--
-- EL AUXILIAR QUEDA EN FALSO DE FORMA EXPLICITA, no ausente. Una fila en falso deja la decision
-- escrita y visible en la matriz editable de la pantalla de usuarios, como ya hacen las filas de
-- solicitudes/decidir y de cuarentena/devolver. Una ausencia se lee como un olvido y alguien la
-- «completaria» mas adelante sin saber por que no estaba.
--
-- EL SUPERADMINISTRADOR NO NECESITA FILA: pasa por la fila comodin (todos, todas) que ya siembra la
-- semilla, y que es como obtiene todas las demas facultades.
--
-- ESTAS FILAS VIAJAN TAMBIEN EN LA SEMILLA 0002, Y NO ES REDUNDANCIA. Es la restriccion 4 del motor:
-- las semillas corren UNICAMENTE al construir una base desde cero, de modo que un permiso que
-- viviera solo alli nunca llegaria a la base de un cliente que ya opera, y el lider se quedaria sin
-- poder cerrar ninguna toma mientras el repositorio se ve correcto. Es el defecto que costo 61
-- pruebas en rojo el 2026-11-09. La semilla conserva su trabajo distinto: fijar el conjunto inicial
-- de un despliegue nuevo.
--
-- `do nothing` y no `do update`: si la institucion ya ajusto estas filas desde la matriz editable,
-- esta migracion NO las pisa. Solo las repone cuando faltan.
insert into permiso (rol, modulo, accion, permitido) values
  ('lider_almacen', 'toma_inventario', 'cerrar', true),
  ('auxiliar_almacen', 'toma_inventario', 'cerrar', false)
on conflict (rol, modulo, accion) do nothing;

comment on column toma_inventario.marca_kardex is
  'Id maximo de movimiento_kardex en el instante de iniciar la toma. Referencia con la que se listan '
  'los documentos que ingresaron al almacen despues de la fotografia (decision D3 del Paso 15).';

comment on column toma_inventario_linea.saldo_teorico is
  'FOTOGRAFIA del saldo del balde al iniciar la toma, copiada de vw_saldo. No es un saldo vigente ni '
  'un cache: es un dato historico del documento, del mismo tipo que fecha_vencimiento en el kardex. '
  'El saldo vigente se sigue calculando sumando el kardex (regla innegociable 7).';

comment on column toma_inventario_linea.marca_kardex_linea is
  'Id maximo de movimiento_kardex de ESE balde en el instante de registrar el conteo. Al grabar, un '
  'movimiento con id mayor deja la linea desactualizada y la base rechaza con MDTOM.';

comment on column toma_inventario_linea.ajuste_aplicado is
  'Cantidad con signo que el grabado aplico, calculada contra el saldo VIGENTE en ese instante. '
  'Distinta de `diferencia`, que se mide contra la fotografia y es lo que el operario firma.';
