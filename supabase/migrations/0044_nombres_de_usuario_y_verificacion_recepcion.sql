-- =================================================================================================
-- 0044. LOS DOS PENDIENTES DE PRIORIDAD ALTA DEL PASO 17A
-- =================================================================================================
-- Esta migracion cierra dos asuntos abiertos que no son del tablero y que el propietario ordeno
-- resolver ANTES de escribir codigo nuevo del paso:
--
--   A. P48. El nombre del usuario que no es el autor del dato se muestra como guion en cinco
--      pantallas. Se agrega `nombres_de_usuario(uuid[])`, la variante por lote de la funcion
--      `nombre_de_usuario(uuid)` que el Paso 14 creo para la bandeja de aprobaciones.
--   B. P49. El acta de la demostracion imprime «Cumple adm. Sin dato». Se impone en la base la
--      obligatoriedad de las dos marcas de verificacion de una linea de RECEPCION.
--
-- NOTA DE IMPLEMENTACION. 2026-11-25, Paso 17A. Decisiones de Claude sujetas a revision del
-- propietario, salvo donde se indica que la decision ya estaba tomada en la documentacion.

-- =================================================================================================
-- A. NOMBRES DE USUARIO POR LOTE (P48)
-- =================================================================================================
-- EL DEFECTO, Y POR QUE ES EL NUMERAL 7 DEL CONTRATO. La politica de lectura de la tabla `usuario`
-- deja ver a cada identidad SOLO SU PROPIA FILA. Cinco capas de la interfaz -recepcion, salidas,
-- ordenes, traslados y kardex- resolvian el nombre del responsable leyendo esa tabla con un
-- `select id, nombre_completo` sin filtro, armando un mapa en el navegador. Para el usuario que
-- creo el dato el mapa trae su nombre; para cualquier otro trae NADA, y la pantalla imprime un
-- guion que el operario lee como «no hay responsable» cuando lo que hay es un responsable oculto.
-- Es exactamente el defecto del numeral 7: la pantalla deduce lo que ve de una tabla recortada, y
-- el caso peligroso -el dato ajeno- es el que se degrada en silencio.
--
-- POR QUE UNA VARIANTE POR LOTE Y NO LA FUNCION DE UNA EN UNA. `nombre_de_usuario(uuid)` resuelve
-- un nombre por llamada y la invoca `vw_solicitud_aprobacion` dentro de su cuerpo, donde el motor
-- la evalua fila por fila sin salir de la base. Aqui el consumidor es el NAVEGADOR, que tiene un
-- listado de hasta doscientas filas: una llamada por fila serian doscientas peticiones de red para
-- resolver cinco nombres distintos. La variante recibe el conjunto de identificadores que el
-- listado trae y devuelve el mapa en una sola respuesta, que es lo que la pantalla necesita.
--
-- NO AMPLIA NADA DE LO QUE YA ESTABA CONCEDIDO. Devuelve lo mismo que la funcion de una en una
-- -nombre para mostrar, y nada mas: ni correo, ni rol, ni estado, ni almacenes- y para el mismo
-- universo de usuarios. Quien pudiera obtener N nombres llamando N veces a `nombre_de_usuario`
-- obtiene exactamente esos N nombres aqui en una llamada. De ahi que no lleve filtro por almacen:
-- ponerle uno seria mas restrictivo que la funcion que ya existe y dejaria el guion en pie justo en
-- los casos que este asunto viene a corregir.
--
-- SE DEVUELVE TAMBIEN EL CARGO, y es la unica diferencia con la funcion de una en una. El cargo ya
-- sale impreso en los tres documentos que llevan firmantes (migracion 0043), de modo que no es un
-- dato nuevo que se abra aqui; y las fichas de detalle lo muestran junto al nombre. Pedirlo en la
-- misma llamada evita una segunda funcion con el mismo alcance.
--
-- UN IDENTIFICADOR QUE NO EXISTE NO PRODUCE FILA, en lugar de producir una fila con nombre nulo:
-- asi el navegador distingue «no hay usuario con ese identificador» de «el usuario existe y su
-- nombre esta vacio», que no puede ocurrir porque la columna es not null. Un arreglo nulo o vacio
-- devuelve cero filas sin error, que es lo que hace un listado sin responsables.
create or replace function public.nombres_de_usuario(p_ids uuid[])
returns table (
  id uuid,
  nombre text,
  cargo text
)
language sql
stable
security definer
set search_path = public
as $$
  select u.id, u.nombre_completo, u.cargo
  from usuario u
  where u.id = any(coalesce(p_ids, array[]::uuid[]));
$$;

comment on function public.nombres_de_usuario(uuid[]) is
  'Nombre para mostrar y cargo de un conjunto de usuarios, y nada mas. Es la variante por lote de '
  'nombre_de_usuario(uuid) y existe por el numeral 7 del contrato: la politica de la tabla usuario '
  'deja ver a cada identidad solo su propia fila, de modo que un listado que resolviera el nombre '
  'leyendo la tabla imprime un guion para todo autor que no sea quien mira. No amplia el alcance de '
  'la funcion de una en una: devuelve lo mismo para el mismo universo, en una sola respuesta.';

-- CIERRE DE LA FUNCION EN SU PROPIA MIGRACION (restriccion 9 del motor en CLAUDE.md). Una funcion
-- de `public` NACE ABIERTA: PostgreSQL concede la ejecucion a PUBLIC por omision y Supabase agrega
-- la suya a `anon` y a `authenticated`. El cierre general de supabase/funciones/9999 se aplica
-- DESPUES de todas las migraciones, de modo que no alcanza a esta fase y `bd:migrar` se detendria
-- denunciando la funcion abierta. Los tres roles del revoke hacen falta: el de PUBLIC quita el
-- grant implicito del que los otros dos heredan, y los otros dos quitan los grants directos de
-- Supabase. Esto es lo que falto en la migracion 0038 y costo una reconstruccion detenida.
revoke all on function public.nombres_de_usuario(uuid[]) from public, anon, authenticated;
grant execute on function public.nombres_de_usuario(uuid[]) to authenticated;

-- =================================================================================================
-- B. LA VERIFICACION ADMINISTRATIVA Y LA TECNICA SON OBLIGATORIAS EN UNA LINEA DE RECEPCION (P49)
-- =================================================================================================
-- EL DIAGNOSTICO, CON SU EVIDENCIA. La ficha M05 lo dice sin matices: «Los campos Cumple
-- Administrativa y Cumple Tecnica son de tipo Si o No». La base no lo imponia por ningun lado:
--   - `documento_linea.cumple_administrativa` y `cumple_tecnica` nacieron nulables (migracion 0006)
--     y asi deben seguir, porque la MISMA tabla guarda las lineas del acta de entrega, del
--     traslado, de la baja, del ajuste y de la orden de pedido, donde esas dos marcas no tienen
--     sentido alguno y son nulas con razon.
--   - `registrar_recepcion` escribia `(v_linea ->> 'cumple_administrativa')::boolean` sin
--     comprobar nada: una clave ausente o nula entraba como nulo.
--   - `scripts/bd-demo.mjs` enviaba `cumple_tecnica` en sus diez lineas y NO enviaba
--     `cumple_administrativa` en ninguna.
-- De modo que las dos causas que P49 planteaba como alternativas eran las dos ciertas a la vez: la
-- demostracion cargaba el dato mal Y la funcion lo admitia. Las dos se corrigen, cada una en su
-- sitio: la funcion y la restriccion aqui, la demostracion en su guion.
--
-- POR QUE UN DISPARADOR Y NO UNA RESTRICCION DE VERIFICACION «NOT VALID».
-- La orden de etapa pedia una restriccion de tabla NOT VALID, para que la regla rija sobre las
-- filas nuevas sin inventar valores en las existentes. El OBJETIVO se cumple entero; el MECANISMO
-- no puede ser un `check`, y la razon esta escrita en la restriccion 8 del motor de CLAUDE.md: una
-- restriccion de verificacion solo puede mirar su propia fila. La obligatoriedad de estas dos
-- marcas depende del TIPO DEL DOCUMENTO al que la linea pertenece, que vive en la tabla
-- `documento`; `documento_linea` no tiene ninguna columna que diga si es una linea de recepcion.
-- Un `check (cumple_administrativa is not null and cumple_tecnica is not null)`, aunque fuera NOT
-- VALID, alcanzaria a TODA linea nueva de cualquier documento y dejaria al sistema sin poder
-- despachar, trasladar, ajustar ni dar de baja desde el instante en que se aplicara. El mecanismo
-- de la base para una regla que cruza tablas es el disparador, con el precedente de
-- `interno.validar_motivo_retencion_linea` (migracion 0034), que resuelve el caso gemelo.
-- EL EFECTO DE «NOT VALID» SE CONSERVA, Y SIN NECESIDAD DE VALIDARLO DESPUES: un disparador
-- `before insert or update` no mira jamas las filas que ya estan escritas, de modo que las diez
-- lineas de recepcion que hoy tienen el dato vacio en la base de desarrollo siguen ahi, intactas,
-- sin que nadie les invente un «Si» ni un «No» que nunca se verifico (regla innegociable 5: ningun
-- registro grabado se borra ni se reescribe). Lo que esas lineas producen en el papel lo dice ahora
-- el recuadro de observaciones del acta, que dejo de afirmar un cumplimiento que nadie diligencio.
--
-- LA EXIGENCIA SE ACOTA A LA INSERCION Y A LA ACTUALIZACION QUE TOCA DE VERDAD UNA DE LAS DOS
-- MARCAS, por el mismo razonamiento que la migracion 0034 dejo escrito: una regla que alcanzara a
-- toda actualizacion seria retroactiva y rechazaria con MDVAL cualquier correccion legitima futura
-- sobre una fila antigua, por no cumplir una regla que no existia cuando se escribio. Una regla que
-- castiga el pasado no protege nada: solo bloquea el arreglo.
--
-- POR QUE TAMBIEN PROHIBE LA MARCA DONDE NO CORRESPONDE. La segunda mitad del disparador rechaza
-- una marca de verificacion en una linea que NO es de recepcion. Sin ella la regla seria coja: la
-- misma funcion mal escrita que podria omitir el dato donde hace falta podria escribirlo donde no
-- significa nada, y un acta de entrega con «Cumple adm.: Si» afirmaria una verificacion
-- administrativa que nadie hizo porque en una entrega no existe tal acto.
create or replace function interno.validar_verificacion_linea_recepcion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tipo_documento tipo_documento;
  v_toca_marcas boolean;
begin
  select tipo into v_tipo_documento
    from documento where consecutivo = new.documento_consecutivo;

  v_toca_marcas := tg_op = 'INSERT'
    or new.cumple_administrativa is distinct from old.cumple_administrativa
    or new.cumple_tecnica is distinct from old.cumple_tecnica;

  if v_tipo_documento = 'recepcion' then
    -- La anulacion de una recepcion copia las lineas del documento original para dejar constancia
    -- (funciones/0013) pero lo hace en un documento de tipo 'anulacion', de modo que no entra por
    -- aqui y no necesita excepcion.
    if v_toca_marcas
       and (new.cumple_administrativa is null or new.cumple_tecnica is null) then
      raise exception 'La línea % del acta de recepción % debe declarar la verificación '
        'administrativa y la técnica, cada una como Sí o No. No se admite dejarlas sin '
        'diligenciar: el acta impresa es el soporte auditable de qué se verificó.',
        new.numero_linea, new.documento_consecutivo
        using errcode = 'MDVAL';
    end if;
  elsif v_toca_marcas
        and (new.cumple_administrativa is not null or new.cumple_tecnica is not null) then
    raise exception 'La verificación administrativa y la técnica solo se registran en una línea de '
      'acta de recepción. La línea % pertenece a un documento de tipo %.',
      new.numero_linea, v_tipo_documento
      using errcode = 'MDVAL';
  end if;

  return new;
end;
$$;

comment on function interno.validar_verificacion_linea_recepcion() is
  'Impone en la base que toda linea de un acta de recepcion declare la verificacion administrativa '
  'y la tecnica como Si o No (ficha M05), y que ningun otro tipo de documento las escriba. Es un '
  'disparador y no una restriccion de verificacion porque la regla depende del tipo del documento, '
  'que vive en otra tabla (restriccion 8 del motor en CLAUDE.md).';

-- Un disparador no es un punto de entrada: nadie debe poder invocarlo por su cuenta. Vive en el
-- esquema `interno`, que la interfaz de datos no publica, y se le revoca la ejecucion a los roles
-- de la API, igual que a los demas disparadores del sistema.
revoke all on function interno.validar_verificacion_linea_recepcion()
  from public, anon, authenticated;

drop trigger if exists trg_validar_verificacion_linea_recepcion on documento_linea;
create trigger trg_validar_verificacion_linea_recepcion
  before insert or update on documento_linea
  for each row execute function interno.validar_verificacion_linea_recepcion();
