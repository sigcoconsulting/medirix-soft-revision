-- Funciones, archivo 0019. saldo_a_fecha. Reconstruccion del saldo a una fecha de corte
-- (Paso 11, M06, kardex).
--
-- NOTA DE IMPLEMENTACION. 2026-11-02. Paso 11 (kardex, M06). Propuesta por Claude; responde a una
-- instruccion expresa del propietario al abrir el paso ("la reconstruccion a fecha pasada la
-- calcula la base; la pantalla pregunta, no suma"). No forma parte del contrato original; se deja
-- anotada aqui de forma autosuficiente porque la conversacion que la origino se borra al cerrar el
-- paso.
--
-- POR QUE UNA FUNCION Y NO UNA VISTA. El propietario dejo la eleccion abierta entre una vista y una
-- funcion de lectura, y pidio que se justificara la elegida. Se elige FUNCION por una razon tecnica
-- que no admite alternativa: una vista no recibe parametros. La fecha de corte la escoge el operario
-- en la pantalla, de modo que una vista solo podria resolver la reconstruccion de dos maneras, y
-- ambas son peores. La primera, publicar todos los movimientos con su acumulado y dejar que el
-- navegador escoja el ultimo anterior al corte; eso devuelve la cuenta al navegador y reintroduce la
-- segunda definicion del saldo que este modulo existe para evitar. La segunda, una vista por cada
-- corte posible, que es absurda. Una funcion recibe la fecha, resuelve en la base y devuelve un
-- numero: la pantalla pregunta y no suma, que es exactamente lo pedido.
--
-- NO ES UNA TERCERA DEFINICION DEL SALDO. Esta funcion no vuelve a sumar movimientos por su cuenta:
-- lee vw_kardex y devuelve el SALDO ACUMULADO que esa vista ya calculo, tomando el ultimo movimiento
-- anterior o igual a la fecha de corte en cada balde. Por construccion, entonces, el saldo a una
-- fecha pasada y el saldo que muestra el kardex son la MISMA cuenta vista en dos momentos, y el
-- acumulado de vw_kardex a su vez coincide con vw_saldo porque suma la misma expresion sobre la
-- misma tabla bajo la misma RLS (ver el encabezado de la migracion 0028). Hay una sola definicion
-- del saldo en todo el sistema, y las pruebas M06-1 a M06-3 del banco la verifican de punta a punta.
--
-- COMO SE DELIMITA "ESE DIA". La condicion es fecha_institucional(fecha_hora) <= fecha de corte, es
-- decir el saldo al CIERRE del dia de corte, incluyendo todo lo grabado ese mismo dia. "Ese dia" es
-- el dia del calendario EN LA INSTITUCION, resuelto con la zona horaria declarada en configuracion
-- (parametro zona_horaria, migracion 0029), que es la misma convencion con la que todo el sistema
-- entiende "hoy": hoy_institucional() en las funciones de negocio y en la comparacion de vencimiento
-- de la regla innegociable 3. Se adopta esa convencion y no otra a proposito: una funcion que
-- definiera el dia de forma distinta del resto haria que el saldo a la fecha de hoy difiriera del
-- saldo corriente en las horas de borde.
--
-- ESTE ARCHIVO NACIO CON EL DEFECTO QUE LA MIGRACION 0029 CORRIGE. En su primera version la
-- condicion era fecha_hora::date <= coalesce(p_fecha, current_date), es decir el dia segun la zona
-- de la sesion del servidor. Con esa sesion en UTC -el valor de un proyecto de Supabase recien
-- creado- los movimientos de las ultimas cinco horas de cada dia colombiano caian en el dia
-- siguiente, y el saldo reconstruido a una fecha de corte no coincidia con el que el operario vio
-- ese dia en pantalla. El asunto esta anotado como P27 en docs/13 y quedo resuelto.
--
-- La comparacion se escribe sobre la fecha y no sobre la marca completa, lo que
-- impide usar el indice compuesto de la migracion 0013 para este filtro. Es deliberado: con
-- cincuenta movimientos mensuales por cliente (CLAUDE.md, numeral 3) la diferencia no existe, y la
-- forma escrita es la que se lee igual a la regla que expresa. No se introduce complejidad que el
-- volumen no justifica.
--
-- LOS TRES FILTROS, Y QUE SIGNIFICA NULO EN CADA UNO. p_producto es obligatorio: sin producto la
-- pregunta no tiene sentido y la funcion devuelve nulo. p_lote y p_almacen nulos significan "sin
-- filtrar", de modo que la funcion suma el ultimo saldo acumulado de CADA balde (lote, almacen) que
-- quede tras el filtro. De aqui se sigue una limitacion aparente: no se puede pedir de forma
-- aislada el balde cuyo lote es nulo, porque nulo ya significa "todos los lotes". La limitacion es
-- vacia en la practica y conviene dejar escrito por que: la obligatoriedad del lote la fija la
-- matriz de aplicabilidad por CATEGORIA, y la categoria de un producto no cambia, de modo que los
-- movimientos de un producto dado o todos llevan lote o ninguno lo lleva. Para un producto sin lote,
-- "todos los lotes" y "sin lote" son el mismo conjunto.
--
-- POR QUE security invoker Y NO security definer. Es lo contrario de saldo_de (funciones/0001), que
-- es SECURITY DEFINER y por eso esta deliberadamente CERRADA a la API: corriendo como su dueno
-- saltaria el filtro por almacen y dejaria ver existencias de almacenes no asignados. Esta funcion
-- corre con la identidad de QUIEN LA INVOCA, de modo que la RLS de movimiento_kardex la alcanza a
-- traves de vw_kardex (declarada security_invoker) y cada usuario reconstruye el saldo de sus
-- almacenes y de ningun otro. Esa es la condicion que la hace segura de abrir a authenticated, y por
-- eso se abre en 9999 con su entrada correspondiente en scripts/_verificar-cierre-funciones.mjs.
--
-- NO ESCRIBE NADA Y NO VALORIZA NADA. Es de solo lectura (stable, sin efectos) y devuelve una
-- cantidad en unidad base del producto. El inventario no se valoriza (regla innegociable 9).

create or replace function public.saldo_a_fecha(
  p_producto text,
  p_lote text default null,
  p_almacen text default null,
  p_fecha date default null
)
returns numeric
language sql
stable
security invoker
set search_path = public
as $$
  -- Por cada balde (lote, almacen) se toma el ULTIMO movimiento anterior o igual al corte, en el
  -- orden del kardex (fecha_hora, id), y se lee su saldo acumulado; la suma de esos saldos es el
  -- saldo de la seleccion a esa fecha. Un balde sin ningun movimiento hasta el corte no aporta fila
  -- y por tanto no aporta saldo, que es lo correcto: antes de su primera entrada no existia.
  --
  -- Sin producto la pregunta no esta formada y se devuelve NULO, que la pantalla lee como "no hay
  -- consulta" y muestra como guion. El envoltorio con case es necesario: una consulta de agregacion
  -- sin group by devuelve una fila aunque su where no deje pasar ninguna, de modo que sin el case la
  -- funcion contestaria cero -"no hay saldo"- a una pregunta que nunca se hizo.
  select case
    when p_producto is null then null
    else (
      select coalesce(sum(u.saldo_acumulado), 0)
      from (
        select distinct on (k.almacen_codigo, k.lote) k.saldo_acumulado
          from vw_kardex k
         where k.producto_codigo = p_producto
           and (p_lote is null or k.lote = p_lote)
           and (p_almacen is null or k.almacen_codigo = p_almacen)
           and public.fecha_institucional(k.fecha_hora)
                 <= coalesce(p_fecha, public.hoy_institucional())
         order by k.almacen_codigo, k.lote, k.fecha_hora desc, k.id desc
      ) u
    )
  end;
$$;
