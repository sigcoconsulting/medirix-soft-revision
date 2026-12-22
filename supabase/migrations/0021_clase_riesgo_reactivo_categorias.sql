-- Migracion 0021. Reemplaza el valor provisional de la clase de riesgo de reactivos por la
-- escala real de tres categorias y cierra el asunto P1.
--
-- NOTA DE IMPLEMENTACION. 2026-10-27. Aprobada por el propietario (Paso 9, cierre de P1).
--
-- FUNDAMENTO NORMATIVO. La clasificacion de riesgo de los reactivos de diagnostico in vitro la
-- fija el articulo 3 del Decreto 3770 de 2004 en tres categorias: Categoria I (bajo riesgo),
-- Categoria II (mediano riesgo) y Categoria III (alto riesgo). El Decreto 581 de 2017 modifico ese
-- decreto en otros articulos pero no toco la clasificacion. Es una escala distinta de la del
-- dispositivo medico (I, IIa, IIb, III), por eso los dos enumerados siguen separados: la migracion
-- 0011 creo clase_riesgo_reactivo con un unico valor provisional, 'pendiente_definicion', a la
-- espera de esta definicion. Aqui ese marcador se reemplaza por las tres categorias reales.
--
-- POR QUE LA MIGRACION SE NIEGA A CORRER SI HAY PRODUCTOS CON EL VALOR PROVISIONAL. Convertir en
-- silencio un 'pendiente_definicion' en una de las tres categorias seria inventar un dato
-- normativo: el marcador significa "sin clasificar todavia", no una categoria concreta. Por eso la
-- guarda de abajo cuenta cuantos reactivos conservan el valor provisional y, si existe al menos
-- uno, DETIENE la migracion con un mensaje que dice cuantos son. La transaccion completa (bd:migrar
-- envuelve cada migracion en begin/commit) hace rollback y nada cambia. En ese caso, quien opere
-- debe asignar la categoria real (I, II o III) a esos productos antes de reintentar. En un
-- despliegue nuevo la tabla producto esta vacia en este punto y la guarda no encuentra ninguna
-- fila, de modo que el esquema no queda atado a los datos de prueba.

do $$
declare
  v_filas bigint;
begin
  select count(*)
    into v_filas
    from producto
   where clase_riesgo_reactivo::text = 'pendiente_definicion';

  if v_filas > 0 then
    raise exception
      'Migracion 0021 abortada: % producto(s) de reactivo conservan la clase de riesgo provisional ''pendiente_definicion''. Asigneles la categoria real (I, II o III) del Decreto 3770 de 2004 antes de reintentar. No se cambio nada.',
      v_filas
      using errcode = 'MDRRE';
  end if;
end;
$$;

-- Reemplazo del enumerado. PostgreSQL no permite quitar un valor de un enum existente, de modo que
-- se renombra el viejo, se crea el nuevo con las tres categorias, se migra la columna al tipo nuevo
-- y se elimina el viejo. La guarda anterior garantiza que ninguna fila conserva el valor
-- provisional, de modo que el cast al tipo nuevo no encuentra ningun valor fuera de la lista.
alter type clase_riesgo_reactivo rename to clase_riesgo_reactivo_provisional;

create type clase_riesgo_reactivo as enum ('I', 'II', 'III');

alter table producto
  alter column clase_riesgo_reactivo type clase_riesgo_reactivo
  using clase_riesgo_reactivo::text::clase_riesgo_reactivo;

drop type clase_riesgo_reactivo_provisional;

comment on type clase_riesgo_reactivo is
  'Clase de riesgo de reactivos de diagnostico in vitro segun el articulo 3 del Decreto 3770 de '
  '2004: I (bajo riesgo), II (mediano riesgo), III (alto riesgo). Escala propia, distinta de la de '
  'dispositivos medicos. Cuando un estuche contiene varios reactivos se clasifica segun el de mayor '
  'riesgo.';

comment on column producto.clase_riesgo_reactivo is
  'Clase de riesgo propia del reactivo de diagnostico in vitro (Categoria I, II o III del Decreto '
  '3770 de 2004). Solo aplica a esa categoria.';
