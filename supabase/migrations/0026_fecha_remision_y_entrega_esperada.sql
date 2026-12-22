-- Migracion 0026. Fecha de remision del acta de recepcion y fecha de entrega esperada de la
-- orden de pedido (Paso 10, modulo M05).
--
-- NOTA DE IMPLEMENTACION. 2026-11-02. Paso 10 (recepcion, M05). Las dos columnas se agregan por
-- decision expresa del propietario tomada al abrir el paso. No forman parte del contrato original
-- escrito; se dejan anotadas aqui de forma autosuficiente porque la conversacion que las origino
-- se borra al cerrar el paso.
--
-- QUE RESUELVE fecha_remision. La pantalla de recepcion captura, junto al numero de remision que
-- la tabla ya tenia (migracion 0006), la FECHA de esa remision. Es el dato del soporte fisico que
-- acompana la mercancia y que el auxiliar transcribe del papel. Faltaba la columna: el numero se
-- guardaba sin su fecha. No es obligatoria -no toda entrega trae remision-, pero cuando viene debe
-- quedar guardada junto al numero y no en observaciones.
--
-- QUE RESUELVE fecha_entrega_esperada. El indicador de cumplimiento del proveedor que el tablero
-- (modulo M11, Paso 15) debe mostrar tiene dos mitades: cumplimiento en CANTIDAD (lo recibido
-- frente a lo solicitado, que ya es derivable de los datos que hay) y cumplimiento en OPORTUNIDAD
-- (lo recibido a tiempo frente a lo comprometido), que hoy no es derivable porque en ninguna parte
-- del modelo consta cuando se esperaba la entrega.
--
-- POR QUE EN LA ORDEN Y NO EN EL MAESTRO DE PROVEEDORES. La alternativa natural -un plazo de
-- entrega pactado por proveedor- quedo DESCARTADA por el propietario: el numeral 11 de
-- docs/02_modelo_de_datos.md excluye de forma deliberada los acuerdos comerciales del maestro de
-- proveedores (plazos, cupos, descuentos), para reducir la exposicion frente a la Ley 1581 de 2012,
-- y un plazo pactado por proveedor es exactamente eso. La fecha de entrega esperada, en cambio, es
-- un dato que el comprador conoce y escribe al crear SU propia orden: no incorpora informacion de
-- un tercero al modelo. Es opcional, porque no toda orden se emite con una fecha comprometida.
--
-- POR QUE AHORA Y NO EN EL PASO 15. Un indicador historico no se puede construir hacia atras. Si la
-- columna naciera en el Paso 15, ninguna orden anterior la traeria y el indicador no tendria nada
-- que calcular durante meses. Se agrega ahora para que empiece a acumular historia desde la primera
-- orden; el indicador que la consume se construye en el Paso 15, donde el contrato lo situa.
-- Mientras tanto, el listado de recepcion del Paso 10 muestra UNICAMENTE la mitad de cantidad, y su
-- pie de indicador nombra exactamente eso y no "cantidad y oportunidad".
--
-- POR QUE ACOTADAS POR TIPO. documento es la cabecera generica de todo hecho del inventario. Con el
-- mismo criterio de las migraciones 0022 y 0025, dos restricciones de verificacion impiden que una
-- columna propia de un tipo traiga dato en otro: la fecha de remision solo en una recepcion, la
-- fecha de entrega esperada solo en una orden de pedido. Un intento de escribir fuera de su tipo es
-- rechazado por la base con 23514, no por la interfaz.
--
-- LA ESCRITURA SIGUE CERRADA A LA API. documento no concede escritura directa (politicas/0002, solo
-- select). Las dos columnas las escriben unicamente las funciones de negocio: registrar_recepcion
-- (funciones/0006) la fecha de remision, y crear_orden_pedido (funciones/0017) la fecha de entrega
-- esperada.

alter table documento
  add column fecha_remision date,
  add column fecha_entrega_esperada date;

comment on column documento.fecha_remision is
  'Fecha del documento de remision que acompana la mercancia. Solo aplica a recepcion.';
comment on column documento.fecha_entrega_esperada is
  'Fecha de entrega comprometida al emitir la orden. Opcional. Alimenta la mitad de oportunidad '
  'del indicador de cumplimiento del proveedor, que se construye en el Paso 15 (modulo M11).';

-- La fecha de remision solo puede traer dato en una recepcion.
alter table documento
  add constraint chk_documento_fecha_remision_solo_recepcion
    check (fecha_remision is null or tipo = 'recepcion');

-- La fecha de entrega esperada solo puede traer dato en una orden de pedido.
alter table documento
  add constraint chk_documento_entrega_esperada_solo_orden
    check (fecha_entrega_esperada is null or tipo = 'orden_pedido');
