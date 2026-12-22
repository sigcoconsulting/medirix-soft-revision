-- Migracion 0036. Sentido del ajuste como dato acotado (Paso 14, modulo M09).
--
-- NOTA DE IMPLEMENTACION. 2026-11-16. Paso 14 (bajas y ajustes, M09). Construida sobre la decision
-- D2 de la orden de etapa, que el propietario dejo marcada como "decision de Claude sujeta a su
-- revision". Se deja anotada aqui de forma autosuficiente porque la conversacion que la origino se
-- borra al cerrar el paso.
--
-- QUE PROBLEMA RESUELVE. Un ajuste de inventario corrige en los DOS sentidos: registra un faltante
-- (resta) y tambien un sobrante encontrado (suma). Antes de esta migracion el sistema ya admitia
-- ambos, pero por el SIGNO IMPLICITO de solicitud_aprobacion.cantidad: un numero negativo
-- significaba "restar". Eso tiene tres defectos concretos, y ninguno es teorico:
--   1. El sentido no es consultable. "Cuantos ajustes de entrada hubo este trimestre" obliga a
--      interpretar el signo de una columna que en las bajas significa otra cosa.
--   2. La pantalla tiene que ensenarle al operario a escribir un menos para restar, que es
--      exactamente la clase de convencion tacita que produce errores de captura.
--   3. Nada en la base impide que una baja llegue con cantidad negativa o un ajuste con cero: la
--      coherencia depende de que la funcion de grabado este bien escrita, y una funcion nueva mal
--      escrita la eludiria.
-- El sentido pasa a ser un DATO ACOTADO con dos valores, 'entrada' y 'salida', impuesto por la base.
--
-- POR QUE TEXTO CON RESTRICCION Y NO UN ENUMERADO NUEVO. Se sigue el precedente de
-- documento_linea.regla_aplicada (migracion 0032) y de motivo_retencion (migracion 0034). Un
-- enumerado nuevo obliga a una migracion propia por cada valor que se agregue y a la trampa del
-- motor que describe la migracion 0033 (un valor de enumerado no se puede usar en la misma
-- transaccion que lo agrega). La barrera es igual de dura: la base rechaza cualquier otro valor,
-- venga de donde venga, incluida una funcion mal escrita o una escritura directa como postgres.
--
-- POR QUE UNA RESTRICCION DE VERIFICACION Y NO UN DISPARADOR. La orden pedia ademas un disparador
-- "que lo imponga tambien a la escritura directa", y aqui hay que ser preciso para no construir algo
-- que no sirve: UNA RESTRICCION DE VERIFICACION YA ES LA BARRERA CONTRA LA ESCRITURA DIRECTA. Se
-- evalua en toda insercion y toda actualizacion, venga de una funcion, de la API o del propio dueno
-- de la tabla. El disparador hace falta cuando la regla DEPENDE DE OTRA TABLA, que es el caso de
-- interno.validar_motivo_retencion_linea (migracion 0034), porque un check no puede consultar otra
-- tabla (restriccion 8 del motor en CLAUDE.md). Esta regla no sale de la fila: mira `tipo` y
-- `sentido`, las dos columnas de la misma fila. Un disparador que repitiera la misma comprobacion no
-- agregaria ninguna barrera y si agregaria un segundo lugar donde la regla puede quedar desalineada.
-- Queda anotado como divergencia explicada en la ficha M09 y en docs/13.
--
-- LA BAJA NO LLEVA SENTIDO, Y ESO TAMBIEN SE IMPONE. Una baja siempre retira existencia; declarar su
-- sentido seria admitir que pudiera no hacerlo. La liberacion de cuarentena tampoco lo lleva: su
-- efecto es un traslado, no un ajuste. Por eso la restriccion exige el sentido en el ajuste y lo
-- PROHIBE en los demas tipos, que es la unica forma de que la columna no acumule datos sin
-- significado.
--
-- NO ES UN CAMPO DE SALDO NI DE ESTADO DERIVADO. No almacena cantidad, ni saldo, ni bloqueo: guarda
-- la direccion de la correccion que la persona pidio, que no es derivable de ningun otro dato una
-- vez que la cantidad deja de llevar signo. El saldo sigue siendo la suma de los movimientos (regla
-- innegociable 7) y el bloqueo del lote se sigue deduciendo de la tabla de solicitudes.

alter table solicitud_aprobacion
  add column if not exists sentido text;

-- ---------------------------------------------------------------------------------------
-- RELLENO DE LAS SOLICITUDES DE AJUSTE QUE YA EXISTEN
-- ---------------------------------------------------------------------------------------
-- POR QUE HACE FALTA, Y POR QUE VA AQUI Y NO EN UNA SEMILLA. Las semillas corren UNICAMENTE cuando
-- se construye una base desde cero: no corren al actualizar un despliegue que ya opera (CLAUDE.md,
-- restricciones del motor, numeral 4). En la base de un cliente que ya opera pueden existir
-- solicitudes de ajuste grabadas antes de hoy, que no pudieron declarar el sentido porque la columna
-- no existia. Si se dejaran nulas, LA RESTRICCION DE MAS ABAJO NO SE PODRIA CREAR: una restriccion
-- de verificacion valida las filas existentes al agregarse, y la migracion fallaria en la base del
-- cliente mientras pasa en verde sobre una base recien construida. Es exactamente la clase de
-- defecto que la corrida de actualizacion existe para encontrar, y aqui se evita de raiz.
--
-- EL CRITERIO ES EL MISMO QUE APLICABA decidir_solicitud: cantidad negativa significaba restar, y
-- cualquier otro valor, sumar. De ese modo lo heredado y lo nuevo se leen igual y ninguna solicitud
-- antigua cambia de efecto. Es idempotente por la condicion "sentido is null": una segunda ejecucion
-- no encuentra nada que rellenar, y no pisa ningun dato porque solo escribe donde no habia ninguno.
--
-- Sobre una base recien creada esta orden no afecta ninguna fila, y eso es lo correcto: no hay
-- historia que reparar. Mismo reparto de trabajo que la migracion 0034.
update solicitud_aprobacion
   set sentido = case when cantidad < 0 then 'salida' else 'entrada' end
 where sentido is null
   and tipo = 'ajuste';

-- ---------------------------------------------------------------------------------------
-- LA BARRERA
-- ---------------------------------------------------------------------------------------
-- La restriccion nombra los valores del ENUMERADO directamente (tipo = 'ajuste') y no su texto
-- (tipo::text = 'ajuste'): la conversion de un enumerado a texto pasa por la funcion de salida del
-- tipo, que no esta marcada inmutable, y una restriccion de verificacion exige expresiones
-- inmutables. Es la restriccion 8 del motor anotada en CLAUDE.md, que ya costo una correccion en el
-- Paso 13.
--
-- EL "sentido is not null" VA ESCRITO APARTE, Y NO ES REDUNDANTE: ES LO QUE HACE QUE LA RESTRICCION
-- SIRVA. Una restriccion de verificacion rechaza la fila solo cuando su expresion evalua a FALSO; si
-- evalua a NULO, la fila se ACEPTA. Y en la logica de tres valores de SQL,
-- `null in ('entrada','salida')` no vale falso: vale NULO. De modo que la version obvia de esta
-- regla -preguntar solo por el `in`- habria admitido en silencio exactamente la fila que existe para
-- prohibir: un ajuste SIN sentido declarado. Con el `is not null` por delante, esa fila evalua a
-- falso y la base la rechaza. La prueba M09-22 del banco lo demuestra escribiendo como dueno de la
-- tabla, por fuera de toda funcion de grabado.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ck_solicitud_sentido_por_tipo'
  ) then
    alter table solicitud_aprobacion
      add constraint ck_solicitud_sentido_por_tipo
      check (
        case
          when tipo = 'ajuste'
            then sentido is not null and sentido in ('entrada', 'salida')
          else sentido is null
        end
      );
  end if;
end
$$;

comment on column solicitud_aprobacion.sentido is
  'Direccion de la correccion que pide un ajuste: entrada suma al inventario, salida resta. '
  'Obligatoria en el tipo ajuste y prohibida en los demas tipos (la baja siempre resta y la '
  'liberacion de cuarentena no es un ajuste). No almacena saldo ni estado derivado.';

-- ---------------------------------------------------------------------------------------
-- LA CANTIDAD DE LA SOLICITUD TIENE QUE SER UN NUMERO DE VERDAD
-- ---------------------------------------------------------------------------------------
-- NOTA DE IMPLEMENTACION. 2026-11-17. Paso 14 (M09). Hallazgo de la auditoria de barreras de este
-- mismo paso. Propuesta por Claude; sujeta a revision del propietario.
--
-- EL AGUJERO QUE CIERRA, Y NO ES TEORICO. La columna cantidad era `numeric not null` sin ninguna
-- restriccion: la unica validacion vivia en la funcion de solicitud, que comprueba
-- `v_cantidad <= 0`. El tipo numeric de PostgreSQL admite los valores NO FINITOS 'NaN' e 'Infinity',
-- y en su orden ambos son MAYORES que cualquier numero, de modo que `NaN <= 0` es FALSO y la
-- validacion de la funcion los deja pasar. Un cliente con la clave publica del navegador puede
-- mandar la cadena "NaN" en el dato de entrada, porque la funcion la convierte con
-- `(p_datos ->> 'cantidad')::numeric`.
--
-- Para una baja o un ajuste de salida el valor se frena despues contra el saldo. Para un AJUSTE DE
-- ENTRADA no, porque una entrada no se mide contra el saldo. Ese camino terminaba en un movimiento
-- de kardex con cantidad NaN -que satisface `chk_movimiento_cantidad_positiva`, porque NaN > 0 es
-- verdadero- y, desde ese instante, el saldo de ese balde seria NaN PARA SIEMPRE en vw_saldo, en
-- vw_kardex y en saldo_de. No hay anulacion que lo repare: sumar o restar cualquier cosa a NaN
-- sigue dando NaN. Es el defecto mas grave que la auditoria de este paso encontro.
--
-- POR QUE LA RESTRICCION NO EXIGE QUE LA CANTIDAD SEA POSITIVA. Seria lo natural, y no se puede: en
-- la base de un cliente que ya opera pueden existir solicitudes de ajuste grabadas con cantidad
-- NEGATIVA, que era la forma de decir "restar" antes de que existiera la columna sentido. Una
-- restriccion que exigiera `cantidad > 0` fallaria al crearse sobre esas filas y dejaria la
-- migracion -y con ella la actualizacion del cliente- detenida. Y normalizarlas con abs() seria
-- reescribir un registro grabado, que la regla innegociable 5 prohibe. La positividad de las
-- solicitudes NUEVAS la sigue imponiendo la funcion, que ademas rechaza con un mensaje util; lo que
-- esta restriccion impone es lo que NINGUNA representacion legitima, vieja o nueva, puede ser: cero
-- o un valor no finito.
--
-- COMO SE DETECTAN LOS NO FINITOS SIN DEPENDER DE LA VERSION DEL MOTOR. `cantidad <> 'NaN'::numeric`
-- descarta NaN (en numeric, a diferencia de la norma de coma flotante, NaN SI es igual a si mismo,
-- de modo que la comparacion funciona). Para los infinitos NO se escribe `'Infinity'::numeric`,
-- porque numeric solo admite ese literal desde PostgreSQL 14 y la migracion fallaria en un motor
-- anterior: se acotan con `abs(cantidad) < 1e15`, que los descarta por ser mayores que todo. El
-- limite no es una regla de negocio -no hay inventario sanitario de mil billones de unidades- sino
-- la forma portatil de decir "finito"; queda escrito aqui para que nadie lo lea como un tope
-- institucional cableado.
-- SI ESTA MIGRACION SE DETIENE AQUI, con un error de violacion de restriccion (23514) al crearla,
-- la causa es que la base ya tiene una fila de solicitud con cantidad cero o no finita, es decir que
-- el agujero descrito arriba llego a usarse. No se puede reparar automaticamente -decidir que
-- cantidad "deberia" tener una solicitud grabada con NaN es inventar un dato, y borrarla violaria la
-- regla innegociable 5-, de modo que corresponde mirarla y decidir con el propietario:
--   select consecutivo, tipo, producto_codigo, lote, almacen_codigo, cantidad, estado
--     from solicitud_aprobacion
--    where cantidad = 0 or cantidad = 'NaN'::numeric or abs(cantidad) >= 1e15;
-- Lo esperable es que no devuelva ninguna fila.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'ck_solicitud_cantidad_finita'
  ) then
    alter table solicitud_aprobacion
      add constraint ck_solicitud_cantidad_finita
      check (cantidad <> 0 and cantidad <> 'NaN'::numeric and abs(cantidad) < 1e15);
  end if;
end
$$;
