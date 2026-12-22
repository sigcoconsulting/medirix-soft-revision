-- Migracion 0034. Motivo acotado de la retencion en cuarentena, su barrera de base, y el permiso
-- de devolucion al proveedor (Paso 13, modulo M08).
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (traslados y cuarentena, M08). Construida sobre
-- decisiones expresas del propietario tomadas al abrir el paso (D2 y D5 de la orden de etapa) y su
-- correccion posterior, que traslado el motivo de la cabecera a la LINEA. Se deja anotada aqui de
-- forma autosuficiente porque la conversacion que la origino se borra al cerrar el paso.
--
-- =======================================================================================
-- 1. documento_linea.motivo_retencion
-- =======================================================================================
-- POR QUE EL MOTIVO VA EN LA LINEA Y NO EN LA CABECERA. Una acta de recepcion puede llevar unas
-- lineas al almacen general y otras al de cuarentena por incumplimiento tecnico: es el caso normal,
-- no el raro (lo produce registrar_recepcion al enrutar por cumple_tecnica, regla R11). Un motivo en
-- la cabecera marcaria TODA el acta con una causa que solo aplica a una de sus lineas, y la pantalla
-- de cuarentena no podria decir por que esta retenido ESE lote sin interpretar. En la linea, el dato
-- pertenece exactamente al hecho que describe. Es el mismo lugar y el mismo mecanismo que
-- regla_aplicada de la migracion 0032, que es el precedente que se sigue.
--
-- POR QUE TEXTO CON RESTRICCION Y NO UN ENUMERADO. El mismo motivo de regla_aplicada: un enumerado
-- nuevo obliga a una migracion propia por cada valor que se agregue y a la trampa del motor que
-- describe la migracion 0033 (un valor de enumerado no se puede usar en la transaccion que lo
-- agrego), mientras que ampliar una lista CHECK es una sola migracion que reemplaza la restriccion.
-- La barrera es igual de dura: la base rechaza cualquier valor fuera de la lista, venga de donde
-- venga, incluida una funcion mal escrita.
--
-- LOS CINCO VALORES Y DE DONDE SALEN. Los cuatro primeros son las vias por las que la ficha M08 y el
-- asunto P23 dicen que un lote llega a cuarentena; 'otro' existe para que la institucion no se quede
-- sin poder retener un lote por una causa que esta lista no previo, y en ese caso la justificacion
-- escrita es la que explica el caso:
--   no_conformidad_tecnica          lo escribe registrar_recepcion cuando una linea no cumple la
--                                   verificacion tecnica y se enruta a cuarentena (regla R11).
--   alerta_sanitaria                alerta del Invima sobre el producto o el lote.
--   recall_proveedor                retiro del mercado solicitado por el fabricante o proveedor.
--   registro_sanitario_no_vigente   cierra la mitad del asunto P23 que quedo diferida a este paso:
--                                   el lote amparado por un registro que perdio vigencia se puede
--                                   retener, con su motivo a la vista, por decision de UNA PERSONA.
--                                   El sistema NO lo mueve por su cuenta (decision D9).
--   otro                            cualquier otra causa; la justificacion escrita la explica.
--
-- LA JUSTIFICACION ESCRITA NO SE REEMPLAZA. Sigue siendo campo aparte: observaciones en la linea
-- (donde registrar_recepcion ya exige el motivo de la no conformidad, codigo MDR11) y justificacion
-- en la cabecera del traslado. El motivo acotado sirve para consultar, agrupar y semaforizar; el
-- texto sirve para explicar el caso concreto. Ninguno sustituye al otro.
--
-- NO ES UN CAMPO DE SALDO NI DE ESTADO DERIVADO. No almacena si el lote esta retenido: eso se deduce
-- del tipo del almacen donde esta la existencia (decision D1, regla innegociable 7). Solo guarda la
-- CAUSA declarada por la persona que ordeno la retencion, que no es derivable de ningun otro dato.

alter table documento_linea
  add column if not exists motivo_retencion text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ck_motivo_retencion_valores'
  ) then
    alter table documento_linea
      add constraint ck_motivo_retencion_valores
      check (
        motivo_retencion is null
        or motivo_retencion in (
          'no_conformidad_tecnica',
          'alerta_sanitaria',
          'recall_proveedor',
          'registro_sanitario_no_vigente',
          'otro'
        )
      );
  end if;
end
$$;

comment on column documento_linea.motivo_retencion is
  'Causa acotada por la que el lote de esta linea quedo retenido en un almacen de cuarentena. No '
  'almacena estado derivado: la retencion se deduce del tipo del almacen donde esta el saldo.';

-- ---------------------------------------------------------------------------------------
-- 1-bis. RELLENO DE LAS LINEAS HISTORICAS QUE YA ESTAN EN CUARENTENA
-- ---------------------------------------------------------------------------------------
-- POR QUE HACE FALTA, Y POR QUE VA EN ESTA MIGRACION Y NO EN UNA SEMILLA. Esta migracion agrega la
-- columna como nula. En la base de un cliente que YA OPERA existen lineas de recepcion no conforme
-- grabadas antes de hoy, que apuntan a un almacen de cuarentena y que no pudieron declarar el motivo
-- porque la columna no existia cuando se escribieron. Si se dejaran nulas, quedarian en un estado que
-- la regla del disparador considera invalido: una fila que la base no admitiria si se volviera a
-- escribir. Peor aun, la pantalla de cuarentena mostraria "Sin motivo declarado" en toda la
-- existencia retenida heredada, que es justo la columna que un auditor va a leer primero.
--
-- El criterio del relleno es el MISMO que deriva registrar_recepcion para las lineas nuevas, de modo
-- que lo heredado y lo nuevo se leen igual: 'no_conformidad_tecnica' cuando la linea no cumplio la
-- verificacion tecnica, que es la via por la que llego a cuarentena, y 'otro' cuando no consta ese
-- incumplimiento. Se acota a las lineas de recepcion y de traslado, que son las dos vias de ingreso,
-- y solo a las que apuntan a un almacen de tipo cuarentena: ninguna otra fila se toca.
--
-- Es idempotente por la condicion "motivo_retencion is null": una segunda ejecucion no encuentra
-- nada que rellenar. Y no pisa ningun dato, porque solo escribe donde no habia ninguno.
--
-- Sobre una base recien creada esta orden no afecta ninguna fila, y eso es lo correcto: no hay
-- historia que reparar. Es el mismo reparto de trabajo de la migracion 0017, que calculo e inserto
-- sus propias filas de servicio en lugar de esperarlas de una semilla.
update documento_linea dl
   set motivo_retencion = case
         when dl.cumple_tecnica is false then 'no_conformidad_tecnica'
         else 'otro'
       end
 where dl.motivo_retencion is null
   and dl.almacen_destino is not null
   and exists (
     select 1 from almacen a
      where a.codigo = dl.almacen_destino and a.tipo = 'cuarentena'
   )
   and exists (
     select 1 from documento d
      where d.consecutivo = dl.documento_consecutivo
        and d.tipo in ('recepcion', 'traslado')
   );

-- =======================================================================================
-- 2. Barrera de base: el motivo es OBLIGATORIO cuando la linea entra a cuarentena
-- =======================================================================================
-- POR QUE UN DISPARADOR Y NO UNA RESTRICCION DE VERIFICACION. La obligatoriedad depende del TIPO DEL
-- ALMACEN de destino de la linea, que vive en otra tabla (almacen.tipo), y del TIPO DEL DOCUMENTO al
-- que la linea pertenece, que vive en otra tabla (documento.tipo). Una restriccion de verificacion
-- solo puede mirar columnas de su propia fila: no puede consultar otra tabla. El mecanismo correcto
-- de la base para una regla que cruza tablas es un disparador, y el proyecto ya tiene el precedente
-- bien hecho en interno.proteger_sigla_institucional (migraciones 0016 y 0017) y en
-- interno.validar_zona_horaria (migracion 0029). La alternativa -dejar la obligatoriedad solo en la
-- funcion de grabado- seria mas debil: una funcion nueva mal escrita podria escribir una linea en
-- cuarentena sin motivo y nada lo detendria. Con el disparador, no hay ruta de escritura que pueda.
--
-- LAS DOS REGLAS QUE IMPONE, Y POR QUE LA SEGUNDA ES ACOTADA.
--   a) Un motivo de retencion solo se puede escribir en una linea cuyo almacen de destino sea de
--      tipo cuarentena, y solo en un documento de recepcion, traslado o anulacion. Fuera de ahi el
--      dato no significaria nada: un motivo de retencion en una orden de pedido o en un acta de
--      entrega es un error de programacion, no un caso de uso.
--   b) Una linea de RECEPCION o de TRASLADO cuyo almacen de destino es de tipo cuarentena DEBE
--      declarar el motivo. Son las dos unicas vias de INGRESO a cuarentena que reconoce la ficha
--      M08, y por tanto los dos unicos momentos en que hay una causa que declarar.
--      La lista se detiene ahi a proposito. Una baja o un ajuste cuya linea apunta al almacen de
--      cuarentena NO es un ingreso a cuarentena: es la salida o la correccion de algo que ya estaba
--      retenido, y su causa es el motivo escrito de la solicitud que la aprobo. Si la regla (b)
--      alcanzara a esos tipos, el modulo de bajas y ajustes del Paso 14 no podria dar de baja un
--      lote retenido sin inventar un motivo de retencion que no corresponde. La anulacion queda
--      fuera de (b) por lo mismo: copia las lineas del documento original para dejar constancia
--      (funciones/0013) y hereda el motivo que ese documento tenia, sin declarar uno nuevo.
--
-- VIVE EN EL ESQUEMA interno, QUE LA INTERFAZ DE DATOS NO PUBLICA, y se le revoca la ejecucion a los
-- roles de la API, igual que a los otros disparadores del sistema: un disparador no es un punto de
-- entrada y nadie debe poder invocarlo por su cuenta.
create or replace function interno.validar_motivo_retencion_linea()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tipo_destino tipo_almacen;
  v_tipo_documento tipo_documento;
begin
  -- Tipo del almacen de destino de la linea. Nulo si la linea no declara almacen (ocurre en la
  -- orden de pedido, que es una intencion de compra y no afecta ningun almacen todavia).
  if new.almacen_destino is not null then
    select tipo into v_tipo_destino from almacen where codigo = new.almacen_destino;
  end if;

  select tipo into v_tipo_documento
    from documento where consecutivo = new.documento_consecutivo;

  -- (a) El motivo solo cabe en una linea que entra o esta en cuarentena, y solo en los tipos de
  --     documento que pueden declararlo o heredarlo.
  if new.motivo_retencion is not null then
    if v_tipo_destino is distinct from 'cuarentena' then
      raise exception 'El motivo de retención solo se registra en una línea cuyo almacén de destino '
        'sea de cuarentena. El almacén % no lo es.', coalesce(new.almacen_destino, 'no indicado')
        using errcode = 'MDVAL';
    end if;
    if v_tipo_documento not in ('recepcion', 'traslado', 'anulacion') then
      raise exception 'El motivo de retención no corresponde a un documento de tipo %. Lo declaran '
        'la recepción no conforme y el traslado a cuarentena.', v_tipo_documento
        using errcode = 'MDVAL';
    end if;
  end if;

  -- (b) Una linea de recepcion o de traslado que entra a cuarentena DEBE declarar su motivo.
  --
  -- LA EXIGENCIA SE ACOTA A LA INSERCION Y A LA ACTUALIZACION QUE TOCA DE VERDAD EL DESTINO O EL
  -- MOTIVO, y eso no es una concesion: es lo que impide que la regla se vuelva RETROACTIVA. En la
  -- base de un cliente que ya opera hay lineas grabadas antes de que esta columna existiera; la
  -- orden de relleno de mas arriba las repara, pero si la exigencia alcanzara a toda actualizacion,
  -- cualquier correccion legitima futura sobre una fila antigua -una que esta migracion no hubiera
  -- alcanzado, o una fila de un tipo de documento que el relleno no toca- seria rechazada con MDVAL
  -- por no cumplir una regla que no existia cuando se escribio. Una regla que castiga el pasado no
  -- protege nada: solo bloquea el arreglo. En la insercion, en cambio, la exigencia es absoluta, y
  -- es ahi donde nace la existencia retenida.
  if v_tipo_destino = 'cuarentena'
     and v_tipo_documento in ('recepcion', 'traslado')
     and new.motivo_retencion is null
     and (
       tg_op = 'INSERT'
       or new.almacen_destino is distinct from old.almacen_destino
       or new.motivo_retencion is distinct from old.motivo_retencion
     ) then
    raise exception 'La línea % del documento % entra al almacén de cuarentena % y no declara el '
      'motivo de la retención. Indique no conformidad técnica, alerta sanitaria, recall del '
      'proveedor, registro sanitario no vigente u otro.',
      new.numero_linea, new.documento_consecutivo, new.almacen_destino
      using errcode = 'MDVAL';
  end if;

  return new;
end;
$$;

revoke all on function interno.validar_motivo_retencion_linea() from public, anon, authenticated;

drop trigger if exists trg_validar_motivo_retencion_linea on documento_linea;
create trigger trg_validar_motivo_retencion_linea
  before insert or update on documento_linea
  for each row execute function interno.validar_motivo_retencion_linea();

-- =======================================================================================
-- 3. Permiso cuarentena/devolver
-- =======================================================================================
-- LA MIGRACION TRAE EL DATO CONSIGO, Y ESO NO ES REDUNDANCIA CON LA SEMILLA. Las semillas corren
-- UNICAMENTE cuando se construye una base desde cero: no corren al actualizar un despliegue que ya
-- opera (CLAUDE.md, restricciones del motor, numeral 4). Si la fila de permiso viviera solo en
-- supabase/semillas/0002_permisos.sql, en la base de todo cliente en operacion la devolucion al
-- proveedor quedaria sin poder ejecutarse por NADIE salvo el superadministrador, y el repositorio se
-- veria correcto mientras eso ocurre. Ese es exactamente el defecto que costo 61 de 90 pruebas de
-- base en rojo el 2026-11-09 con el parametro zona_horaria. La semilla conserva su trabajo distinto:
-- fijar el conjunto inicial de un despliegue nuevo.
--
-- "do nothing" Y NO "do update", a proposito: si la institucion ya ajusto este permiso desde la
-- matriz editable, esta migracion no pisa su decision.
--
-- A QUIEN SE CONCEDE Y POR QUE. La devolucion al proveedor saca mercancia de la institucion y es la
-- contracara de la liberacion: las dos son decisiones del responsable tecnico sobre producto
-- retenido. Por eso se concede a responsable_tecnico, y el superadministrador la tiene por la fila
-- comodin. Se niega de forma explicita al auxiliar y al lider de almacen -que capturan movimientos
-- operativos, no deciden el destino de un producto no conforme- y al lider biomedico, por ajustarse
-- a la decision D5 de la orden de etapa, que nombra unicamente al responsable tecnico y al
-- superadministrador. Las filas en falso no son olvidos invertidos: dejan la decision escrita y
-- visible en la matriz editable, como ya hacen las de solicitudes/decidir.
insert into permiso (rol, modulo, accion, permitido) values
  ('auxiliar_almacen', 'cuarentena', 'devolver', false),
  ('lider_almacen', 'cuarentena', 'devolver', false),
  ('responsable_tecnico', 'cuarentena', 'devolver', true),
  ('lider_biomedico', 'cuarentena', 'devolver', false)
on conflict (rol, modulo, accion) do nothing;
