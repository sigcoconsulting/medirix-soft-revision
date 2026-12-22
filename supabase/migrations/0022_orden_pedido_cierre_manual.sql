-- Migracion 0022. Cierre manual de la orden de pedido (Paso 9, modulo M04).
--
-- NOTA DE IMPLEMENTACION. 2026-10-27. Paso 9 (ordenes de pedido, M04). Propuesta por Claude; se
-- construye sobre una decision expresa del propietario. No forma parte del contrato original; se
-- deja anotada aqui de forma autosuficiente porque la conversacion que la origino se borra al
-- cerrar el paso.
--
-- QUE RESUELVE. El estado de una orden de pedido (abierta, parcial, cerrada) NO se almacena: se
-- deriva comparando lo solicitado con lo recibido en las recepciones enlazadas (vista
-- vw_orden_pedido, migracion 0023), por el mismo principio de la regla innegociable 7 que prohibe
-- guardar un saldo como campo editable. La UNICA excepcion es el cierre manual: cuando el
-- responsable decide dar por cerrada una orden que todavia tiene saldo pendiente (regla R14), esa
-- es una decision humana que no se puede derivar de ningun dato, de modo que si debe quedar
-- grabada. Para eso se agregan dos columnas a documento: cierre_manual (la bandera) y
-- justificacion_cierre (el motivo escrito, obligatorio por regla R14).
--
-- POR QUE ACOTADAS AL TIPO ORDEN DE PEDIDO. documento es la cabecera generica de todo hecho del
-- inventario (recepcion, salida, traslado, anulacion, etc.). Para que estas dos columnas, propias
-- de la orden, no degraden la tabla generica trayendo dato en documentos a los que no pertenecen,
-- tres restricciones de verificacion las acotan: solo una orden de pedido puede tener la bandera
-- en verdadero y solo una orden de pedido puede traer justificacion de cierre. Es condicion
-- expresa del propietario.
--
-- POR QUE EL CIERRE NO SE ESCRIBE AQUI DIRECTAMENTE. documento no concede escritura a la API
-- (politicas/0002, solo select): la bandera se enciende unicamente desde la funcion
-- cerrar_orden_pedido (funciones/0018), que valida el permiso y la longitud de la justificacion y
-- deja asiento en bitacora. El piso de 120 caracteres de la restriccion de abajo es la barrera
-- dura; la funcion aplica ademas el valor parametrico longitud_minima_motivo, que puede ser mayor.

alter table documento
  add column cierre_manual boolean not null default false,
  add column justificacion_cierre text;

-- La bandera de cierre manual solo puede estar encendida en una orden de pedido.
alter table documento
  add constraint chk_documento_cierre_solo_orden
    check (cierre_manual = false or tipo = 'orden_pedido');

-- La justificacion de cierre solo puede traer dato en una orden de pedido.
alter table documento
  add constraint chk_documento_justificacion_cierre_solo_orden
    check (justificacion_cierre is null or tipo = 'orden_pedido');

-- Si la orden se cierra manualmente, la justificacion es obligatoria y debe alcanzar un piso de
-- 120 caracteres (regla R14, al modo de la solicitud de baja). La funcion cerrar_orden_pedido
-- exige ademas el valor parametrico, que puede ser mayor que este piso.
alter table documento
  add constraint chk_documento_cierre_exige_justificacion
    check (
      cierre_manual = false
      or (justificacion_cierre is not null
          and char_length(btrim(justificacion_cierre)) >= 120)
    );
