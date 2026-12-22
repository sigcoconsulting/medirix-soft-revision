-- Semilla 0003. Parametros por defecto. Semilla minima de produccion.
-- Fuente: datos/parametros_por_defecto.csv. Los ajusta despues el superadministrador sin
-- tocar el codigo. Idempotente: si la clave ya existe se actualizan valor, tipo y descripcion.

insert into parametro (clave, valor, tipo, descripcion) values
  ('semaforo_verde_meses', '6', 'entero', 'Vencimiento superior a este valor se muestra verde'),
  ('semaforo_amarillo_meses', '3', 'entero', 'Vencimiento entre este valor y el verde se muestra amarillo'),
  ('dias_anticipacion_alerta', '30', 'entero', 'Días antes del vencimiento para generar alerta'),
  ('plazo_anulacion_dias', '30', 'entero', 'Plazo máximo en días calendario para anular un documento cerrado'),
  ('dias_inventario_inmovilizado', '90', 'entero', 'Días sin salidas para considerar inventario inmovilizado'),
  ('minutos_bloqueo_sesion', '15', 'entero', 'Minutos de inactividad antes de bloquear la sesión'),
  ('dias_alerta_sin_exportar', '7', 'entero', 'Días sin exportación antes de alertar en el tablero'),
  ('longitud_minima_motivo', '120', 'entero', 'Caracteres mínimos del motivo de una solicitud de baja o ajuste'),
  ('sigla_institucional', 'LV', 'texto', 'Sigla que se incorpora al consecutivo de recepción'),
  -- Zona horaria de la institucion (migracion 0029, asunto P27). No es un dato decorativo: toda
  -- conversion de marca de tiempo a fecha del lado de la base la usa, incluido el bloqueo por
  -- vencimiento de la regla innegociable 3. Sin esta fila, las funciones de negocio fallan con el
  -- codigo MDZON, a proposito: volver en silencio a la zona del servidor correria el bloqueo cinco
  -- horas sin que nadie lo note. El valor por defecto corresponde al primer cliente; un despliegue
  -- en otra zona lo ajusta desde la pantalla de configuracion, sin tocar el codigo.
  ('zona_horaria', 'America/Bogota', 'texto', 'Zona horaria de la institución; define qué día es hoy para las reglas de vencimiento, plazos y fechas de documento')
on conflict (clave) do update
  set valor = excluded.valor, tipo = excluded.tipo, descripcion = excluded.descripcion;
