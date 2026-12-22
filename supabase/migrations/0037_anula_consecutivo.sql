-- Migracion 0037. Enlace estructurado entre una anulacion y el documento que anula, y vw_kardex
-- recreada para exponerlo (Paso 14, modulo M09). Cierra el asunto P28 de docs/13.
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Construida sobre la decision
-- D7 de la orden de etapa, que es del PROPIETARIO. Se deja anotada aqui de forma autosuficiente
-- porque la conversacion que la origino se borra al cerrar el paso.
--
-- QUE PROBLEMA RESUELVE. Hasta hoy, el vinculo entre un documento de anulacion y el documento que
-- deshace vivia DENTRO DE UN TEXTO LIBRE: anular_documento lo escribia como prefijo de la
-- justificacion ('Anula el documento X. ' || lo que escribio la persona) y lo repetia en la bitacora
-- como clave de un JSON. De ahi tres consecuencias: nadie podia consultar "que documento anulo a
-- este" sin leer texto libre; un cambio de redaccion de ese prefijo rompia en silencio a cualquiera
-- que lo interpretara; y la pantalla del kardex no podia ofrecer el salto del movimiento de
-- reversion al documento original. La tabla documento ya tenia el precedente de como se hace bien:
-- orden_pedido_ref enlaza la recepcion con su orden como COLUMNA, no como frase.
--
-- =======================================================================================
-- 1. documento.anula_consecutivo
-- =======================================================================================
-- Es una autorreferencia, igual que orden_pedido_ref: la clave foranea garantiza que el documento
-- anulado existe de verdad, cosa que un texto libre no puede garantizar.
alter table documento
  add column if not exists anula_consecutivo text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_documento_anula_consecutivo'
  ) then
    alter table documento
      add constraint fk_documento_anula_consecutivo
      foreign key (anula_consecutivo) references documento (consecutivo);
  end if;
end
$$;

create index if not exists ix_documento_anula_consecutivo
  on documento (anula_consecutivo)
  where anula_consecutivo is not null;

-- ---------------------------------------------------------------------------------------
-- RELLENO DE LAS ANULACIONES QUE YA EXISTEN, UNA SOLA VEZ
-- ---------------------------------------------------------------------------------------
-- POR QUE VA EN LA MIGRACION. Las semillas no corren al actualizar un despliegue que ya opera
-- (CLAUDE.md, restricciones del motor, numeral 4). En la base de un cliente que ya anulo documentos,
-- dejar la columna nula haria que el kardex no ofreciera el salto justamente en las anulaciones
-- historicas, que son las que un auditor revisa primero. La migracion trae el dato consigo.
--
-- DOS FUENTES, EN ORDEN DE FIABILIDAD. Primero la BITACORA, donde anular_documento ya dejaba el
-- consecutivo como dato estructurado (clave 'anula' del JSON de detalle): eso no depende de ninguna
-- redaccion. Solo si ahi no esta, se recurre al prefijo del texto, que es la fuente fragil y por eso
-- va segunda. En los dos casos el valor se acepta UNICAMENTE si corresponde a un documento que
-- existe y que esta anulado: si no, se deja nulo antes que escribir un enlace inventado.
--
-- LA JUSTIFICACION HISTORICA NO SE REESCRIBE, Y ES DELIBERADO. Seria tentador quitarle el prefijo a
-- las anulaciones antiguas para dejarlas como quedaran las nuevas, y seria un error: ese texto es un
-- registro grabado, y la regla innegociable 5 dice que ningun registro grabado se borra ni se
-- reescribe. Las anulaciones antiguas conservan su prefijo y ganan ademas la columna; las nuevas
-- nacen con la justificacion limpia y la columna. La diferencia es visible y no engana a nadie.
--
-- Es idempotente por la condicion "anula_consecutivo is null": una segunda ejecucion no encuentra
-- nada que rellenar. Sobre una base recien creada no afecta ninguna fila, que es lo correcto.
update documento d
   set anula_consecutivo = v.consecutivo_anulado
  from (
    select
      a.consecutivo,
      coalesce(
        (
          select b.detalle ->> 'anula'
          from bitacora b
          where b.accion = 'anular_documento'
            and b.entidad = 'documento'
            and b.entidad_id = a.consecutivo
            and b.detalle ->> 'anula' is not null
          order by b.id
          limit 1
        ),
        substring(a.justificacion from '^Anula el documento ([^ ]+)\. ')
      ) as consecutivo_anulado
    from documento a
    where a.tipo = 'anulacion'
      and a.anula_consecutivo is null
  ) v
 where d.consecutivo = v.consecutivo
   and v.consecutivo_anulado is not null
   and exists (
     select 1 from documento o
      where o.consecutivo = v.consecutivo_anulado
        and o.estado = 'anulada'
   );

-- ---------------------------------------------------------------------------------------
-- LA BARRERA: la columna solo tiene sentido en un documento de anulacion
-- ---------------------------------------------------------------------------------------
-- Un acta de recepcion o un traslado que declarara "anula al documento X" seria un error de
-- programacion, no un caso de uso. La restriccion lo impide para toda ruta de escritura, incluida
-- una funcion nueva mal escrita. Nombra el valor del ENUMERADO directamente y no su texto
-- (restriccion 8 del motor). Las filas historicas la cumplen todas, porque la columna acaba de
-- nacer y solo se rellenaron documentos de tipo anulacion.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ck_documento_anula_solo_en_anulacion'
  ) then
    alter table documento
      add constraint ck_documento_anula_solo_en_anulacion
      check (anula_consecutivo is null or tipo = 'anulacion');
  end if;
end
$$;

comment on column documento.anula_consecutivo is
  'Documento que esta anulacion deshace. Nulo en cualquier otro tipo de documento. Reemplaza al '
  'prefijo de texto que antes llevaba la justificacion (asunto P28 de docs/13).';

-- =======================================================================================
-- 2. vw_kardex ampliada para exponer anula_consecutivo
-- =======================================================================================
-- POR QUE "create or replace" Y NO "drop view" + "create view", QUE ES LO QUE PARECIA
-- CORRESPONDER. La restriccion 2 del motor anotada en CLAUDE.md dice que cambiar las columnas de una
-- vista exige eliminarla y recrearla, porque "create or replace view" no deja intercalar una columna
-- en medio, ni quitarla, ni reordenar, ni renombrar (falla con 42P16). Lo que ese numeral tambien
-- dice, y es la parte que aplica aqui, es que SI admite AGREGAR columnas AL FINAL de la lista. Esta
-- migracion agrega una sola columna y la pone al final, de modo que no hace falta eliminar la vista.
--
-- Y HACE FALTA NO ELIMINARLA, por una razon que no se ve leyendo este archivo: vw_cuarentena
-- (migracion 0035) LEE vw_kardex. Un "drop view vw_kardex" a secas habria fallado con 2BP01
-- ("cannot drop view vw_kardex because other objects depend on it") y un "drop ... cascade" se
-- habria llevado vw_cuarentena por delante, dejando el modulo de cuarentena sin su vista y
-- obligando a recrearla y a reponer su grant en esta misma migracion. Agregar la columna al final es
-- la via que el motor permite sin tocar nada de eso.
--
-- EL PRECIO DE HACERLO ASI, DICHO DE FRENTE: anula_consecutivo queda como ULTIMA columna de la
-- vista y no junto a documento_tipo, documento_estado y orden_pedido_ref, que es el bloque de
-- atributos de cabecera donde quien lea el SQL la buscaria. Es una incomodidad de lectura y no un
-- defecto de funcionamiento: toda consulta del sistema pide las columnas POR NOMBRE
-- (src/api/kardex.ts), de modo que la posicion no altera nada.
--
-- SE CONSERVA la clausula with (security_invoker = true), declarada de forma explicita: sin ella la
-- vista correria con los privilegios de su dueno y a traves de ella se verian movimientos de
-- almacenes que las politicas le niegan al usuario. Y el grant select se repone al final, como en la
-- migracion 0028, aunque un "create or replace" no lo borre: politicas/0002 lo vuelve a conceder en
-- cada reaplicacion de seguridad y aqui se deja escrito por simetria.
--
-- NADA MAS CAMBIA. El cuerpo es el mismo de la migracion 0028 con UNA linea mas. Se conservan
-- integras las decisiones de aquel archivo -el acumulado se calcula sobre movimiento_kardex SOLA
-- antes de cruzar con documento, el orden es (fecha_hora, id), el cruce es LEFT JOIN- porque cada
-- una sigue siendo la razon por la que las dos cuentas del saldo no se pueden separar. La prueba
-- M06-3 del banco compara vw_kardex contra vw_saldo y contra saldo_a_fecha, y es el unico camino por
-- el que un error aqui se detecta: si este cambio hubiera tocado el acumulado, esa prueba lo diria.
--
-- Y SIGUE SIN ALMACENAR NADA: ni tabla, ni columna de saldo, ni cache (regla innegociable 7). No
-- trae ningun dato de valor (regla innegociable 9) ni ninguna columna de semaforo.
create or replace view vw_kardex
with (security_invoker = true) as
with acumulado as (
  select
    m.id,
    m.documento_consecutivo,
    m.producto_codigo,
    m.lote,
    m.fecha_vencimiento,
    m.registro_sanitario_id,
    m.almacen_codigo,
    m.signo,
    m.cantidad,
    m.clase,
    m.fecha_hora,
    m.usuario_id,
    -- Saldo acumulado del balde (producto, lote, almacen) hasta este movimiento inclusive. La
    -- expresion que suma es la MISMA de vw_saldo (entrada en positivo, salida en negativo); lo unico
    -- que cambia es que aqui se acumula en el orden del kardex en lugar de agregarse de una vez. El
    -- marco se declara explicito aunque coincida con el de omision: deja escrito que el acumulado va
    -- desde el primer movimiento del balde hasta el actual, sin asomarse a los posteriores.
    sum(case when m.signo = 'entrada' then m.cantidad else -m.cantidad end) over (
      partition by m.producto_codigo, m.lote, m.almacen_codigo
      order by m.fecha_hora, m.id
      rows between unbounded preceding and current row
    ) as saldo_acumulado
  from movimiento_kardex m
)
select
  a.id,
  a.fecha_hora,
  a.documento_consecutivo,
  d.tipo as documento_tipo,
  d.estado as documento_estado,
  d.fecha_documento,
  d.numero_factura,
  d.numero_remision,
  d.justificacion,
  d.orden_pedido_ref,
  d.proveedor_id,
  d.area_id,
  d.almacen_origen,
  d.almacen_destino,
  a.producto_codigo,
  a.lote,
  a.fecha_vencimiento,
  a.registro_sanitario_id,
  a.almacen_codigo,
  a.signo,
  a.clase,
  a.cantidad,
  -- Entrada y salida como dos columnas separadas, que es como se leen las dos columnas del kardex en
  -- papel y en la maqueta. No es informacion nueva: es la misma cantidad repartida segun el signo.
  case when a.signo = 'entrada' then a.cantidad else 0 end as entrada,
  case when a.signo = 'salida' then a.cantidad else 0 end as salida,
  a.saldo_acumulado,
  a.usuario_id,
  -- LA COLUMNA NUEVA VA AL FINAL, Y ESA POSICION NO ES UN DESCUIDO: es la unica que "create or
  -- replace view" admite (ver el encabezado de esta seccion). Documento que esta anulacion deshace.
  -- Llega nulo en todo movimiento que no nazca de una anulacion, y tambien cuando la RLS de
  -- documento le oculta la cabecera a quien consulta, que es la misma razon por la que el cruce es
  -- LEFT JOIN. La pantalla del kardex la usa para ofrecer el salto del movimiento de reversion al
  -- documento original (asunto P28).
  d.anula_consecutivo
from acumulado a
left join documento d on d.consecutivo = a.documento_consecutivo;

grant select on vw_kardex to authenticated;
