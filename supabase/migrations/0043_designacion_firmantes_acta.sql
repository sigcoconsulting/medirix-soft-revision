-- Migracion 0043. Designacion de los firmantes del acta de recepcion, y la funcion de solo lectura
-- que los resuelve. Paso 16, decision D1 del propietario.
--
-- =========================================================================================
-- 1. QUE PROBLEMA RESUELVE, Y POR QUE NO BASTABA LO QUE HABIA
-- =========================================================================================
-- El acta de recepcion imprime tres bloques de firma: el auxiliar que la registro, el responsable
-- tecnico y el lider biomedico (decision D1). De cada uno imprime el nombre y el cargo tomados del
-- maestro de usuarios. Hasta el Paso 15, la pantalla resolvia esos dos ultimos asi:
--
--     select nombre_completo, cargo, rol from usuario
--      where rol in ('responsable_tecnico','lider_biomedico') and estado = 'activo'
--
-- Esa consulta tiene DOS defectos distintos, y el segundo es grave.
--
-- EL PRIMERO: EL ROL NO ES UNA DESIGNACION. Puede haber dos responsables tecnicos activos, y la
-- consulta trae los dos sin ningun criterio para elegir. El acta no sabe cual de los dos imprimir.
-- Un rol dice que facultades tiene una persona; no dice que esa persona sea LA que firma las actas
-- de la institucion. Eso ultimo es una designacion institucional y no existia en ninguna parte.
--
-- EL SEGUNDO, Y ES EL DEFECTO DEL NUMERAL 7 DEL CONTRATO: LA PANTALLA DEDUCIA LO QUE IMPRIMIA DE UNA
-- TABLA QUE LA SEGURIDAD DE FILA LE OCULTA. La politica de lectura de `usuario` es
--
--     using (id = auth.uid() or public.es_superadministrador())
--
-- de modo que un auxiliar de almacen NO PUEDE LEER LA FILA DE NADIE MAS. La consulta de arriba, con
-- la identidad del auxiliar que acaba de hacer la recepcion, devuelve CERO filas. Con la identidad
-- del superadministrador devuelve las dos. Consecuencia en el papel: la misma acta, el mismo
-- consecutivo, impresa por el auxiliar sale con los dos bloques de firma SIN NOMBRE, e impresa por
-- el administrador sale con los nombres completos. Y el defecto alcanzaba tambien al nombre de
-- quien registro -que la pantalla leia de la misma tabla por su identificador- de modo que un
-- auxiliar que reimprimiera el acta de OTRO auxiliar la sacaba sin el nombre del responsable del
-- registro, en el bloque de metadatos y en la linea final de registro del sistema.
-- Es exactamente el defecto que describe el numeral 7 de CLAUDE.md: invisible en las pruebas
-- -las barreras siguen en verde, y las pruebas de interfaz alimentan los firmantes a mano- y solo
-- observable con dos usuarios distintos.
--
-- LA SALIDA NO ES ABRIR LA LECTURA DE `usuario`, y no se abre: esa tabla reserva correo, rol, estado
-- y ultimo ingreso, y ensanchar su politica para resolver un nombre en un documento seria pagar un
-- precio desproporcionado. La salida es la que ordena el numeral 7: PEDIRLE A LA BASE LA RESPUESTA
-- YA CALCULADA, con una funcion de solo lectura que devuelva EXACTAMENTE lo que el documento
-- necesita imprimir y nada mas, acotada con la misma funcion de alcance que usan las politicas. El
-- precedente bien hecho es public.baldes_bloqueados (supabase/funciones/0022) y, para el caso de un
-- nombre concreto, public.nombre_de_usuario (migracion 0038).
--
-- =========================================================================================
-- 2. DONDE VIVE LA DESIGNACION, Y POR QUE EN LA CONFIGURACION Y NO EN UN PARAMETRO
-- =========================================================================================
-- En `configuracion_institucion`, como dos claves foraneas hacia `usuario`. Tres razones:
--   - Es un dato de identidad institucional, de la misma naturaleza que la razon social, la sigla o
--     el logotipo: dice quien firma los documentos de ESTA institucion. La tabla `parametro` guarda
--     umbrales y plazos como texto, sin integridad referencial; una designacion que apunta a una
--     persona exige clave foranea, y aqui la tiene.
--   - La politica de esa tabla ya reparte el acceso como hace falta: lectura para cualquier usuario
--     activo (perfil_activo), escritura solo para el superadministrador. Es justo lo que D1 pide
--     -editable por el superadministrador- y no hay que escribir ninguna politica nueva.
--   - La tabla tiene una sola fila, con id fijo en 1.
--
-- LAS DOS COLUMNAS SON NULLABLE A PROPOSITO, y de ahi se desprende algo que importa para la
-- restriccion 4 del motor: ESTA MIGRACION NO TRAE NINGUN DATO CONSIGO, y no le hace falta. La
-- restriccion 4 obliga a que una migracion que vuelve INDISPENSABLE un dato lo inserte ella misma,
-- porque las semillas no corren en la actualizacion de un despliegue que ya existe. Aqui el dato no
-- es indispensable: sin designacion, la funcion devuelve el bloque con el nombre en blanco, el acta
-- se imprime igual -con su linea en blanco para diligenciar a mano- y la pantalla advierte antes de
-- imprimir. Nada deja de funcionar. Si en cambio se hubiera resuelto con una fila de `parametro`
-- leida por una funcion que falla en voz alta, habria que insertarla aqui, y seria el caso de la
-- migracion 0029 otra vez.
--
-- UN USUARIO DESIGNADO QUE LUEGO SE INACTIVA SE TRATA COMO NO DESIGNADO. Decision de Claude sujeta a
-- revision del propietario: la alternativa es imprimir su nombre igual. Se eligio no imprimirlo
-- porque un acta nueva con la firma de alguien que ya no trabaja en la institucion es un documento
-- que nadie puede rubricar, y la pantalla avisa para que el administrador designe a otra persona. La
-- fila NO se borra ni se pone en nulo: la designacion se conserva, y basta reactivar al usuario para
-- que vuelva a imprimirse. Queda anotado en docs/13.
--
-- Y DE AHI UNA ASIMETRIA DELIBERADA, QUE CONVIENE LEER ANTES DE "CORREGIRLA": EL AUXILIAR NO SE
-- COMPORTA ASI. El nombre de quien registro el acta se devuelve aunque ese usuario este inactivo, y
-- su `designado` es verdadero siempre que el usuario exista. No es un descuido, son dos cosas de
-- naturaleza distinta:
--   - El auxiliar es un HECHO HISTORICO del documento: esa persona hizo esa recepcion ese dia, y el
--     acta es su soporte probatorio. Que despues deje la institucion no borra lo que hizo, y un
--     acta reimpresa el ano siguiente tiene que seguir diciendo quien la grabo. Ocultar su nombre
--     por estar inactivo falsearia el registro, y chocaria con la regla innegociable 5.
--   - Los otros dos son una DESIGNACION VIGENTE: dicen quien debe firmar esta acta ahora. Una
--     designacion que apunta a alguien inactivo no sirve para firmar nada.
-- Por eso `designado` tampoco sirve para detectar un auxiliar inactivo, y no debe usarse para eso:
-- en la primera fila significa solamente que el acta tiene registrado a su autor.
--
-- =========================================================================================
-- 3. RESTRICCIONES DEL MOTOR REVISADAS, UNA POR UNA
-- =========================================================================================
--   1 (tipo de retorno): la funcion es NUEVA, no reemplaza a ninguna, de modo que no hay tipo de
--     retorno que cambiar y no hace falta drop function.
--   2 (columnas de vista): no se toca ninguna vista.
--   3 (columnas eliminadas): no se elimina ninguna columna; ninguna semilla ni prueba escribe en
--     una columna retirada.
--   4 (dato indispensable): revisada arriba. Esta migracion no vuelve indispensable ningun dato.
--   5 (migracion aplicada es historia): esta es una migracion nueva; no se corrige ninguna anterior.
--   7 (valores de enumerado): no se agrega ningun valor a ningun enumerado.
--   8 (restricciones de verificacion): la integridad de la designacion la da la clave foranea, que
--     SI puede mirar otra tabla; no se intenta expresarla como check, que no podria.
--   9 (funcion de public abierta al nacer): ESTA MIGRACION CIERRA SU PROPIA FUNCION, abajo, con el
--     revoke a los tres roles y el grant que corresponde. Es la restriccion que detuvo la
--     reconstruccion del 2026-11-18 con la migracion 0038.
--  10 (NaN e infinitos): no se introduce ninguna columna ni parametro numerico.
--  11 (dependencias de la capa reaplicable): no se elimina, renombra ni cambia de tipo ninguna
--     columna, de modo que ninguna politica, vista, disparador, indice ni restriccion depende de
--     algo que esta migracion retire. No hace falta ningun drop policy previo. Se recorrio el
--     inventario completo de todas formas: las politicas de configuracion_institucion leen la fila,
--     no columnas concretas; el disparador interno.proteger_sigla_institucional mira unicamente
--     sigla_institucional; y la auditoria de cambios de administracion registra la fila entera.
--
-- =========================================================================================

-- -----------------------------------------------------------------------------------------
-- 1. Las dos columnas de designacion
-- -----------------------------------------------------------------------------------------
-- `on delete set null` no se declara porque ninguna fila se borra jamas en este sistema (regla
-- innegociable 5): un usuario que deja la institucion se inactiva, no se elimina. La clave foranea
-- esta para impedir designar a alguien que no existe, que es el caso real.

alter table configuracion_institucion
  add column if not exists firmante_responsable_tecnico_id uuid references usuario (id);

alter table configuracion_institucion
  add column if not exists firmante_lider_biomedico_id uuid references usuario (id);

comment on column configuracion_institucion.firmante_responsable_tecnico_id is
  'Usuario designado para firmar como responsable tecnico el acta de recepcion. Nulo mientras no se '
  'designe: el acta imprime entonces el bloque con la linea de nombre en blanco, nunca un nombre '
  'supuesto. Lo designa el superadministrador en la configuracion institucional.';

comment on column configuracion_institucion.firmante_lider_biomedico_id is
  'Usuario designado para firmar como lider biomedico el acta de recepcion. Nulo mientras no se '
  'designe, con el mismo efecto. El bloque se imprime SIEMPRE, incluya o no la recepcion equipos '
  'biomedicos, y lleva una casilla para marcar a mano que no aplica (decision D1 del Paso 16).';

-- -----------------------------------------------------------------------------------------
-- 1 bis. El ayudante interno que decide si quien pregunta puede ver el documento
-- -----------------------------------------------------------------------------------------
-- POR QUE EXISTE. Las tres funciones de abajo -una por documento impreso que lleva nombres de
-- personas- hacen las mismas cuatro comprobaciones antes de responder: que hay sesion activa, que
-- el consecutivo viene, que el documento existe y es del tipo esperado, y que quien pregunta puede
-- VER ese documento. La cuarta es la delicada, y por eso se escribe UNA SOLA VEZ: es el predicado
-- de la politica `documento_lectura`, copiado tal cual de supabase/politicas/0003_politicas.sql.
--
-- EL GUARDADO CONTRA NULOS NO ES ADORNO, Y COPIARLO MAL ABRIRIA LA PUERTA. `almacen_asignado(nulo)`
-- devuelve VERDADERO para cualquier usuario activo, porque un documento sin almacen -una orden de
-- pedido- no pertenece a ninguno. De ahi que la politica NO invoque esa funcion sobre una columna
-- que este en nulo: si lo hiciera, una recepcion -que no tiene almacen de origen- se filtraria a
-- todos los usuarios por la rama del origen. Escribir aqui un `coalesce(origen, destino)` pareceria
-- equivalente y no lo es en cuanto exista un documento con los dos almacenes, como un traslado. Se
-- copia el predicado entero para que no haya dos definiciones de la regla, que es lo que exige el
-- numeral 7 del contrato.
--
-- NO SE ABRE A LA API. Vive en el esquema `interno`, que la API no alcanza, y lo invocan las
-- funciones de `public` de abajo, que son SECURITY DEFINER y propiedad de postgres: lo ejecutan con
-- el privilegio del dueno, de modo que no hace falta concederlo a nadie. Devuelve la fila entera del
-- documento para que cada funcion tome de ella lo que necesite.

create or replace function interno.documento_para_impresion(
  p_consecutivo text,
  p_tipo tipo_documento
)
returns documento
language plpgsql
stable
security definer
set search_path = public, interno
as $$
declare
  v_doc documento;
begin
  if not public.perfil_activo() then
    raise exception 'No hay una sesión iniciada, o su usuario no existe o está inactivo. Inicie '
      'sesión para continuar.'
      using errcode = 'MDSES';
  end if;

  if p_consecutivo is null or btrim(p_consecutivo) = '' then
    raise exception 'Indique el consecutivo del documento.' using errcode = 'MDVAL';
  end if;

  select * into v_doc from documento d where d.consecutivo = p_consecutivo;

  if not found then
    raise exception 'El documento % no existe.', p_consecutivo using errcode = 'MDVAL';
  end if;

  if v_doc.tipo <> p_tipo then
    raise exception 'El documento % no es del tipo %.', p_consecutivo, p_tipo
      using errcode = 'MDVAL';
  end if;

  -- Predicado de la politica documento_lectura, copiado tal cual. Ver la nota de arriba.
  if not (
    public.es_superadministrador()
    or (
      v_doc.almacen_origen is null
      and v_doc.almacen_destino is null
      and public.perfil_activo()
    )
    or (v_doc.almacen_origen is not null and public.almacen_asignado(v_doc.almacen_origen))
    or (v_doc.almacen_destino is not null and public.almacen_asignado(v_doc.almacen_destino))
  ) then
    raise exception 'No tiene acceso al almacén del documento %.', p_consecutivo
      using errcode = 'MDPER';
  end if;

  return v_doc;
end;
$$;

comment on function interno.documento_para_impresion(text, tipo_documento) is
  'Devuelve la fila del documento indicado si quien pregunta puede verla, y se niega con MDSES, '
  'MDVAL o MDPER en caso contrario. Reune en un solo sitio el predicado de la politica '
  'documento_lectura, para que las funciones que resuelven los firmantes de los documentos '
  'impresos no lo escriban cada una por su cuenta.';

-- -----------------------------------------------------------------------------------------
-- 2. La funcion que resuelve los tres firmantes
-- -----------------------------------------------------------------------------------------
-- DEVUELVE SIEMPRE TRES FILAS, en orden: auxiliar que registro, responsable tecnico, lider
-- biomedico. Siempre tres, aunque falten designaciones, porque el documento imprime siempre tres
-- bloques y es la base la que debe decir que va en cada uno. Si la pantalla tuviera que completar
-- los que faltan, volveria a haber dos definiciones de la misma regla.
--
-- QUE DEVUELVE, Y NADA MAS: el rotulo del rol, el nombre para mostrar, el cargo y si hay designado.
-- No devuelve el identificador del usuario, ni su correo, ni su rol, ni su estado. No admite buscar
-- por nombre ni enumerar usuarios: hay que traer el consecutivo de un acta, y el acta solo se
-- obtiene de una fila que la RLS ya dejo ver.
--
-- SE ACOTA CON public.almacen_asignado, QUE ES LA MISMA FUNCION CON LA QUE LAS POLITICAS DECIDEN
-- QUE DOCUMENTOS VE CADA USUARIO. Asi la funcion no ensancha el alcance de nadie: quien no puede
-- ver el acta tampoco puede preguntar quien la firma. Esto es lo que el numeral 7 llama apoyarse en
-- el mismo predicado que la base usa al grabar, para que no existan dos definiciones de la regla.
--
-- security definer, porque su razon de existir es precisamente leer `usuario` por encima de la
-- politica de esa tabla. search_path fijo para que una ruta manipulada por el invocante no pueda
-- desviar a que tablas apunta, igual que en las funciones de apoyo de las politicas.

create or replace function public.firmantes_acta_recepcion(p_consecutivo text)
returns table (
  rol_firmante text,
  nombre text,
  cargo text,
  designado boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_doc documento;
  v_rt uuid;
  v_lb uuid;
begin
  -- Sesion, existencia, tipo y alcance, en un solo sitio: ver interno.documento_para_impresion.
  v_doc := interno.documento_para_impresion(p_consecutivo, 'recepcion');

  select c.firmante_responsable_tecnico_id, c.firmante_lider_biomedico_id
    into v_rt, v_lb
    from configuracion_institucion c
   where c.id = 1;

  -- El orden se fija con una columna de orden y un order by explicito. Un union all suele conservar
  -- el orden de sus ramas, pero no esta garantizado, y aqui el orden es parte del contrato: el
  -- documento imprime los bloques en el orden en que llegan.
  return query
  select f.rol_firmante, f.nombre, f.cargo, f.designado
    from (
      select
        1 as orden,
        'auxiliar_registro'::text as rol_firmante,
        (select u.nombre_completo from usuario u where u.id = v_doc.usuario_id)::text as nombre,
        (select u.cargo from usuario u where u.id = v_doc.usuario_id)::text as cargo,
        exists (select 1 from usuario u where u.id = v_doc.usuario_id) as designado
      union all
      select
        2,
        'responsable_tecnico'::text,
        (
          select u.nombre_completo from usuario u
           where u.id = v_rt and u.estado = 'activo'
        )::text,
        (select u.cargo from usuario u where u.id = v_rt and u.estado = 'activo')::text,
        exists (select 1 from usuario u where u.id = v_rt and u.estado = 'activo')
      union all
      select
        3,
        'lider_biomedico'::text,
        (
          select u.nombre_completo from usuario u
           where u.id = v_lb and u.estado = 'activo'
        )::text,
        (select u.cargo from usuario u where u.id = v_lb and u.estado = 'activo')::text,
        exists (select 1 from usuario u where u.id = v_lb and u.estado = 'activo')
    ) f
   order by f.orden;
end;
$$;

comment on function public.firmantes_acta_recepcion(text) is
  'Los tres firmantes del acta de recepcion indicada, ya resueltos: rotulo del rol, nombre, cargo y '
  'si hay usuario designado. Siempre tres filas. Existe para que el acta no tenga que leer la tabla '
  'usuario, cuya politica oculta a cada usuario las filas de los demas: sin esta funcion el acta '
  'sale con los nombres cuando la imprime el administrador y sin ellos cuando la imprime el auxiliar '
  '(CLAUDE.md numeral 7). Se acota con almacen_asignado, el mismo predicado de las politicas.';

-- -----------------------------------------------------------------------------------------
-- 2 bis. LOS OTROS DOS DOCUMENTOS IMPRESOS QUE LLEVAN NOMBRES DE PERSONAS
-- -----------------------------------------------------------------------------------------
-- ESTO LO ENCONTRO LA AUDITORIA DEL PASO 16, Y ES EL MISMO DEFECTO DEL NUMERAL 7 EN OTROS DOS
-- DOCUMENTOS. Al cerrar el caso del acta de recepcion se audito, documento por documento, de donde
-- sale cada dato que se imprime, con la pregunta que el contrato manda hacer: este dato, lo vera
-- tambien el usuario que NO creo el dato del que depende. La respuesta fue que no en dos sitios mas:
--
--   - EL ACTA DE ENTREGA imprimia el nombre y el cargo de quien entrega leyendo la tabla `usuario`
--     por su identificador. Un auxiliar que reimprimiera el acta de OTRO auxiliar del mismo almacen
--     obtenia nulo, y el acta salia con la linea de firma «Entregado por» en blanco y la linea de
--     registro del sistema diciendo «grabada por —».
--   - LA ORDEN DE PEDIDO imprimia asi DOS datos: quien autoriza el pedido y, cuando la orden se
--     cerro a mano, quien la cerro. Y es el caso de MAYOR alcance de los tres, porque una orden de
--     pedido no pertenece a ningun almacen y la ve cualquier usuario activo: toda reimpresion hecha
--     por alguien distinto del autor salia sin el nombre de quien autoriza, que es justamente la
--     firma que la orden existe para soportar.
--
-- En los dos casos el defecto es invisible en pruebas -las pruebas de interfaz alimentan el nombre
-- a mano- y solo aparece con dos usuarios distintos. Se cierran igual que el primero: la base
-- devuelve la respuesta ya calculada, con el mismo ayudante de alcance.
--
-- SON TRES FUNCIONES Y NO UNA, A PROPOSITO. Una sola funcion que mirara el tipo del documento y
-- devolviera unas filas u otras tendria tres contratos escondidos en un condicional: quien lea el
-- codigo del acta de entrega tendria que leer tambien las ramas de los otros dos para saber que
-- recibe. Cada documento declara aqui lo suyo, y lo que de verdad no se debe repetir -la decision de
-- quien puede ver que- vive una sola vez, en interno.documento_para_impresion.

create or replace function public.firmantes_acta_entrega(p_consecutivo text)
returns table (
  rol_firmante text,
  nombre text,
  cargo text,
  designado boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_doc documento;
begin
  -- EL TIPO ES 'acta_entrega' Y NO 'salida'. El enumerado tipo_documento (migracion 0002) no tiene
  -- ningun valor 'salida': la funcion registrar_salida graba el documento con tipo 'acta_entrega',
  -- y asi lo filtra tambien vw_acta_entrega. Aqui estuvo escrito 'salida' y lo encontro el banco de
  -- pruebas del Paso 16 ANTES de que el propietario corriera nada. Conviene saber como falla, porque
  -- es un defecto que ninguna verificacion estatica puede ver: `npm run verificar` no abre conexion,
  -- de modo que tsc y las pruebas de interfaz quedan en verde; y en PL/pgSQL el literal no se
  -- convierte al crear la funcion, sino al EJECUTARLA, de modo que la migracion se aplica sin una
  -- queja y es la primera impresion de un acta de entrega la que falla, con 22P02.
  v_doc := interno.documento_para_impresion(p_consecutivo, 'acta_entrega');

  -- UNA SOLA FILA: quien entrega. Quien recibe NO se resuelve aqui y no es un olvido: el acta de
  -- entrega lleva su linea «Recibido por» EN BLANCO a proposito, para que la firme de su puno quien
  -- recibe en el area, con su nombre y su documento de identidad. El sistema no sabe quien va a ser.
  return query
  select
    'responsable_entrega'::text,
    (select u.nombre_completo from usuario u where u.id = v_doc.usuario_id)::text,
    (select u.cargo from usuario u where u.id = v_doc.usuario_id)::text,
    exists (select 1 from usuario u where u.id = v_doc.usuario_id);
end;
$$;

comment on function public.firmantes_acta_entrega(text) is
  'Nombre y cargo de quien entrega, para el acta de entrega impresa. Existe porque la politica de '
  'la tabla usuario oculta a cada usuario las filas de los demas: sin esta funcion, un auxiliar que '
  'reimprime el acta de otro la saca con la linea de firma en blanco (CLAUDE.md numeral 7).';

create or replace function public.firmantes_orden_pedido(p_consecutivo text)
returns table (
  rol_firmante text,
  nombre text,
  cargo text,
  designado boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_doc documento;
  v_cerrada_por uuid;
begin
  v_doc := interno.documento_para_impresion(p_consecutivo, 'orden_pedido');

  -- Quien cerro la orden a mano es la columna cerrada_por de la propia cabecera (migracion 0025),
  -- nula mientras la orden no se cierre a mano, y acotada por una restriccion a que solo traiga
  -- dato en una orden de pedido.
  v_cerrada_por := v_doc.cerrada_por;

  -- DOS FILAS, SIEMPRE LAS DOS. La segunda llega con `designado` en false cuando la orden no se
  -- cerro a mano, que es el caso corriente; el documento solo imprime ese dato cuando el cierre es
  -- manual, de modo que una fila sin designado no estorba y evita que la pantalla tenga que
  -- adivinar si la pregunta tenia respuesta.
  return query
  select f.rol_firmante, f.nombre, f.cargo, f.designado
    from (
      select
        1 as orden,
        'responsable_orden'::text as rol_firmante,
        (select u.nombre_completo from usuario u where u.id = v_doc.usuario_id)::text as nombre,
        (select u.cargo from usuario u where u.id = v_doc.usuario_id)::text as cargo,
        exists (select 1 from usuario u where u.id = v_doc.usuario_id) as designado
      union all
      select
        2,
        'cerrada_por'::text,
        (select u.nombre_completo from usuario u where u.id = v_cerrada_por)::text,
        (select u.cargo from usuario u where u.id = v_cerrada_por)::text,
        exists (select 1 from usuario u where u.id = v_cerrada_por)
    ) f
   order by f.orden;
end;
$$;

comment on function public.firmantes_orden_pedido(text) is
  'Nombre y cargo de quien autoriza la orden de pedido y de quien la cerro a mano, para la orden '
  'impresa. Existe por la misma razon que firmantes_acta_entrega, y es el caso de mayor alcance: '
  'una orden no pertenece a ningun almacen y la ve cualquier usuario activo, de modo que toda '
  'reimpresion ajena salia sin el nombre de quien autoriza (CLAUDE.md numeral 7).';

-- -----------------------------------------------------------------------------------------
-- 3. Cierre de las funciones. RESTRICCION 9 DEL MOTOR.
-- -----------------------------------------------------------------------------------------
-- Una funcion de `public` NACE ABIERTA: PostgreSQL concede la ejecucion al rol PUBLIC por omision y
-- Supabase agrega la suya a anon y a authenticated, de modo que no escribir ningun grant no protege
-- nada. El cierre general de supabase/funciones/9999 resuelve el estado FINAL de la base y no
-- alcanza a esta fase, porque la capa de funciones se aplica DESPUES de todas las migraciones y
-- bd:migrar corre el verificador de funciones abiertas al terminar de migrar. Los tres roles del
-- revoke hacen falta: el de PUBLIC quita el grant implicito del que los otros dos heredan, y los
-- otros dos quitan los grants directos de Supabase.
-- El grant a authenticated se repite en supabase/funciones/9999, que es la lista blanca del estado
-- final: sin esa segunda entrada, bd:aplicar-seguridad cerraria la funcion y el acta se quedaria sin
-- firmantes.

revoke all on function public.firmantes_acta_recepcion(text) from public, anon, authenticated;
grant execute on function public.firmantes_acta_recepcion(text) to authenticated;

revoke all on function public.firmantes_acta_entrega(text) from public, anon, authenticated;
grant execute on function public.firmantes_acta_entrega(text) to authenticated;

revoke all on function public.firmantes_orden_pedido(text) from public, anon, authenticated;
grant execute on function public.firmantes_orden_pedido(text) to authenticated;

-- El ayudante de `interno` NO se abre a nadie, y por eso no lleva grant. Vive en un esquema que la
-- API no alcanza y lo invocan las tres funciones de arriba, que al ser SECURITY DEFINER lo ejecutan
-- con el privilegio de su dueno. Se revoca de todas formas, por si un despliegue anterior hubiera
-- concedido algo sobre el esquema: una funcion nace abierta tambien aqui, y el habito de cerrar no
-- debe depender de que el esquema parezca inalcanzable (restriccion 9 del motor).
revoke all on function interno.documento_para_impresion(text, tipo_documento)
  from public, anon, authenticated;
