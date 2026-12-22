-- Migracion 0019. Vista de proveedores seleccionables (Paso 8, modulo M03).
--
-- NOTA DE IMPLEMENTACION. 2026-10-27. Paso 8 (maestros, M03). Propuesta por Claude; sujeta a
-- revision del propietario. No forma parte del contrato original. Se deja anotada aqui de forma
-- autosuficiente porque la conversacion que la origino se borra al cerrar el paso.
--
-- QUE RESUELVE. La ficha del modulo M03 exige que en los selectores de proveedor (por ejemplo el
-- de la recepcion, modulo M05) solo aparezcan los proveedores aprobados, y que esa restriccion
-- viva en la base y no en la consulta de una pantalla: una pantalla puede reescribirse para
-- mostrar de mas, pero la base no. Esta vista entrega exactamente ese subconjunto.
--
-- POR QUE UNA VISTA Y NO UN FILTRO EN LA PANTALLA. La pantalla de maestros muestra TODOS los
-- proveedores, en cualquier estado de vigencia, porque alli se administran. El selector de otras
-- pantallas, en cambio, solo debe ofrecer los que estan en condicion de recibir mercancia. Si ese
-- recorte se dejara como un .eq('estado_vigencia','aprobado') en el codigo del navegador, seria
-- una sugerencia eludible (numeral critico 4). Al vivir como vista con su propio privilegio de
-- lectura, el recorte lo hace el servidor.
--
-- security_invoker. La vista se declara con security_invoker = true para que respete la RLS de la
-- tabla proveedor con la identidad de quien consulta y no con la del dueno de la vista. Como la
-- politica proveedor_lectura ya permite leer a cualquier usuario activo, el efecto neto de la
-- vista es unicamente el recorte por estado de vigencia.
--
-- LIMITE DE ESTA BARRERA. La vista impide que un proveedor no aprobado APAREZCA en el selector,
-- que es lo que pide la ficha. La barrera dura que ademas RECHACE intentar recibir de un proveedor
-- no aprobado pertenece a la funcion de recepcion del modulo M05 (aun no construido): cuando esa
-- funcion exista, debera verificar el estado de vigencia antes de grabar, con su propia prueba.
-- Aqui solo se construye el selector.

create or replace view vw_proveedor_seleccionable
with (security_invoker = true) as
select
  id,
  razon_social,
  tipo_identificacion,
  numero_identificacion,
  digito_verificacion,
  es_interno
from proveedor
where estado_vigencia = 'aprobado';

grant select on vw_proveedor_seleccionable to authenticated;
