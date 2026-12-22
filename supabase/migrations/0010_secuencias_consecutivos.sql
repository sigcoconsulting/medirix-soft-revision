-- Migracion 0010. Secuencias de consecutivos, una por tipo de documento.
--
-- Cada tipo de documento tiene su propia secuencia de PostgreSQL. El consecutivo se genera
-- dentro de la transaccion de grabado, nunca leyendo el maximo existente, porque dos
-- usuarios simultaneos obtendrian el mismo numero. La funcion siguiente_consecutivo del
-- Paso 4 tomara el numero de la secuencia correspondiente, lo formateara segun la estructura
-- de docs/modulos/M02_configuracion.md e insertara el ano.
--
-- Las estructuras y el tipo al que sirve cada secuencia:
--   seq_recepcion          Acta de recepcion     AAAA-SIGLA-000000
--   seq_orden_pedido       Orden de pedido        OP-AAAA-000000
--   seq_acta_entrega       Acta de entrega        AE-AAAA-000000
--   seq_traslado           Traslado               TR-AAAA-000000
--   seq_solicitud_baja     Solicitud de baja      SB-AAAA-000000
--   seq_solicitud_ajuste   Solicitud de ajuste    SA-AAAA-000000
--   seq_baja               Baja ejecutada         BJ-AAAA-000000
--   seq_ajuste             Ajuste ejecutado       AJ-AAAA-000000
--   seq_toma_inventario    Toma de inventario     TI-AAAA-000000
--   seq_anulacion          Anulacion              AN-AAAA-000000
--
-- Todos los consecutivos reinician en uno el primero de enero. Ese reinicio anual lo
-- resuelve siguiente_consecutivo en el Paso 4 (por ejemplo, reiniciando la secuencia al
-- detectar cambio de ano). Aqui se crean las secuencias con su valor inicial y la tabla de
-- control que guarda, por tipo, el ano del ultimo consecutivo entregado.
--
-- NOTA DE IMPLEMENTACION. 2026-10-28. La tabla interno.consecutivo_control se crea AQUI, en la
-- capa de migraciones, y no en supabase/funciones/0001 como estaba antes. El motivo es un defecto
-- de construccion: funciones/0001 pertenece a la fase bd:aplicar-seguridad, que corre DESPUES de
-- todas las migraciones, pero la migracion 0017 hace "alter table interno.consecutivo_control" en
-- la fase de migracion. Sobre una base vacia esa migracion fallaba (la tabla aun no existia); solo
-- funcionaba en la base de desarrollo porque un bd:aplicar-seguridad previo la habia creado antes de
-- que 0017 se aplicara de forma incremental, de modo que la cadena nunca construyo desde cero. Una
-- tabla es esquema persistente y debe nacer en una migracion; la capa de funciones queda reservada a
-- objetos reaplicables (funciones y politicas). La forma de la tabla es la original (tipo, anio); la
-- columna ultimo_numero la sigue agregando la migracion 0017, que conserva su historia intacta.

-- Control de consecutivos. Tabla de servicio en el esquema interno (nunca expuesto). Guarda, por
-- tipo de documento, el ano del ultimo consecutivo entregado, para que siguiente_consecutivo detecte
-- el cambio de ano y reinicie la numeracion el primero de enero (criterio M02.3).
create table interno.consecutivo_control (
  tipo text primary key,
  anio int not null
);
revoke all on interno.consecutivo_control from anon, authenticated;

create sequence seq_recepcion as bigint start with 1 increment by 1 minvalue 1;
create sequence seq_orden_pedido as bigint start with 1 increment by 1 minvalue 1;
create sequence seq_acta_entrega as bigint start with 1 increment by 1 minvalue 1;
create sequence seq_traslado as bigint start with 1 increment by 1 minvalue 1;
create sequence seq_solicitud_baja as bigint start with 1 increment by 1 minvalue 1;
create sequence seq_solicitud_ajuste as bigint start with 1 increment by 1 minvalue 1;
create sequence seq_baja as bigint start with 1 increment by 1 minvalue 1;
create sequence seq_ajuste as bigint start with 1 increment by 1 minvalue 1;
create sequence seq_toma_inventario as bigint start with 1 increment by 1 minvalue 1;
create sequence seq_anulacion as bigint start with 1 increment by 1 minvalue 1;
