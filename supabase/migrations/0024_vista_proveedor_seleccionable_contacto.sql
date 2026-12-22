-- Migracion 0024. Datos de contacto en el selector de proveedores (Paso 9, modulo M04).
--
-- NOTA DE IMPLEMENTACION. 2026-10-27. Paso 9 (ordenes de pedido, M04). Propuesta por Claude; se
-- construye sobre una decision expresa del propietario. No forma parte del contrato original.
--
-- QUE RESUELVE. La ficha M04 exige que al elegir un proveedor en la orden se trasladen al
-- documento impreso su direccion, ciudad, telefono, correo e identificacion. La vista
-- vw_proveedor_seleccionable (migracion 0019) ya recorta a los proveedores aprobados pero solo
-- exponia la identificacion; aqui se amplia con los datos de contacto para que el selector los
-- entregue en una sola consulta, sin abrir una lectura adicional de la tabla proveedor. Se
-- conserva security_invoker = true y el recorte por estado de vigencia 'aprobado'; solo se agregan
-- columnas al final, de modo que nada de lo que ya consumia la vista cambia.

create or replace view vw_proveedor_seleccionable
with (security_invoker = true) as
select
  id,
  razon_social,
  tipo_identificacion,
  numero_identificacion,
  digito_verificacion,
  es_interno,
  direccion,
  ciudad,
  telefono,
  correo
from proveedor
where estado_vigencia = 'aprobado';

grant select on vw_proveedor_seleccionable to authenticated;
