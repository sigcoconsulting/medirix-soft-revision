-- Migracion 0016. La sigla institucional no cambia despues de la primera acta de recepcion (M02).
--
-- NOTA DE IMPLEMENTACION. 2026-10-20. Aprobada por el propietario (Paso 7, tercer asunto a resolver).
--
-- EL RIESGO QUE EVITA. El consecutivo de recepcion incorpora la sigla institucional con el formato
-- AAAA-SIGLA-000000 (funcion siguiente_consecutivo, migracion de funciones 0002). La sigla, por
-- tanto, es parte del identificador del documento, no un simple adorno. Si la sigla se cambia
-- despues de haber emitido actas, la serie queda PARTIDA: unas actas del mismo ano llevan una sigla
-- y otras otra, y dos documentos podrian terminar con numeros que se leen como equivalentes aunque
-- pertenezcan a siglas distintas. Eso rompe la numeracion consecutiva unica que exige la trazabilidad
-- (CLAUDE.md, numeral 5; regla R5 de no perder el rastro). Antes de que exista la primera acta, en
-- cambio, cambiar la sigla es inofensivo: no hay ningun documento emitido que contradecir.
--
-- LA BARRERA, NO LA ADVERTENCIA. La interfaz puede avisar al superadministrador, pero el aviso es
-- comodidad: la clave publica del navegador permitiria escribir la sigla directamente en la tabla
-- parametro saltandose la pantalla (CLAUDE.md, numeral 4). Por eso la prohibicion vive aqui, en un
-- trigger de la base que ninguna ruta de escritura puede eludir.
--
-- COMO SABE QUE YA HUBO UNA RECEPCION. No consulta la tabla de documentos -que podria vaciarse o
-- cuyo estado podria confundir-, sino la secuencia seq_recepcion, que es la fuente del numero de
-- cada acta. Una secuencia recien creada no ha entregado ningun numero y su last_value en la vista
-- pg_sequences es nulo; en cuanto siguiente_consecutivo pide el primer numero de recepcion, deja de
-- serlo. Esa marca es exactamente "ya se emitio al menos una acta de recepcion".
--
-- POR QUE EN EL ESQUEMA interno. Igual que la auditoria de la migracion 0014: una funcion de trigger
-- en interno no se expone a la API (anon y authenticated no tienen USAGE sobre el esquema), de modo
-- que nadie la invoca por HTTP y no interviene en el verificador de cierre de funciones del esquema
-- public. La disparan los triggers, que corren con el privilegio del dueno.
--
-- EL CAMBIO EXCEPCIONAL. Si la institucion debe cambiar la sigla pese a tener actas emitidas, el
-- procedimiento controlado -hacerlo con la clave privilegiada del backend, fuera de sesion, dejando
-- constancia- queda documentado en docs/11_despliegue_y_operacion.md. Este trigger no se aplica a
-- esa via porque esos cambios no tienen auth.uid() (sesion), igual que las semillas.

create or replace function interno.proteger_sigla_institucional()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recepcion_emitida boolean;
begin
  -- Solo interviene sobre la clave de la sigla y solo cuando su valor cambia de verdad.
  if new.clave <> 'sigla_institucional' or new.valor is not distinct from old.valor then
    return new;
  end if;

  -- Cambios sin sesion (clave privilegiada del backend, semillas, migraciones) son la via
  -- excepcional documentada en docs/11 y no se bloquean: no tienen autor de sesion.
  if auth.uid() is null then
    return new;
  end if;

  -- Ya hubo al menos una acta de recepcion si la secuencia entrego algun numero.
  select last_value is not null
    into v_recepcion_emitida
    from pg_sequences
    where schemaname = 'public' and sequencename = 'seq_recepcion';

  if coalesce(v_recepcion_emitida, false) then
    raise exception
      'No es posible cambiar la sigla institucional: ya existen actas de recepcion emitidas con la sigla actual y cambiarla partiria la numeracion consecutiva. El cambio excepcional se realiza segun el procedimiento del manual de despliegue (docs/11).'
      using errcode = 'MDSIG';
  end if;

  return new;
end;
$$;

revoke all on function interno.proteger_sigla_institucional() from public, anon, authenticated;

create trigger trg_proteger_sigla_institucional
  before update on parametro
  for each row execute function interno.proteger_sigla_institucional();
