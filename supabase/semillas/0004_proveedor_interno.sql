-- Semilla 0004. Proveedor interno. Semilla minima de produccion.
--
-- es_interno representa a la propia IPS y se usa exclusivamente para la carga del inventario
-- inicial con la orden numero cero (regla R18). Debe existir exactamente uno; el indice
-- unico parcial del esquema lo garantiza.
--
-- NOTA DE IMPLEMENTACION. 2026-10-17. Paso 3. La identificacion que va aqui es un marcador
-- de posicion. En la puesta en marcha de cada cliente debe reemplazarse por la razon social y
-- el NIT reales de la institucion, que son los mismos de configuracion_institucion. No se
-- usa el nombre del cliente piloto para no incrustar datos de una institucion en la semilla
-- generica del repositorio.
--
-- Insercion idempotente: solo crea el proveedor interno si todavia no existe ninguno.
insert into proveedor (
  razon_social, tipo_identificacion, numero_identificacion, digito_verificacion,
  ciudad, estado_vigencia, es_interno
)
select
  'Proveedor interno de la IPS', 'NIT', '000000000', '0',
  'Por definir', 'aprobado', true
where not exists (select 1 from proveedor where es_interno);
