-- Migracion 0002. Tipos enumerados del dominio.
--
-- Se crean primero porque las tablas de los pasos siguientes los usan como tipo de columna.
-- Los valores de cada enumerado provienen literalmente de docs/02_modelo_de_datos.md y de
-- docs/03_reglas_de_negocio.md. No se agregan valores que no esten en la documentacion.
-- Un enumerado restringe el dominio de la columna en la propia base: ninguna ruta de
-- escritura, ni siquiera una funcion mal escrita, puede guardar un valor fuera de la lista.

create type rol_usuario as enum (
  'auxiliar_almacen',
  'lider_almacen',
  'responsable_tecnico',
  'lider_biomedico',
  'superadministrador'
);

create type estado_activo as enum ('activo', 'inactivo');

-- No existe el tipo refrigerado. El registro de temperatura queda fuera del MVP.
create type tipo_almacen as enum ('general', 'subalmacen_area', 'cuarentena');

create type estado_vigencia_proveedor as enum (
  'en_evaluacion',
  'aprobado',
  'suspendido',
  'inactivo'
);

-- base: unidad en que se cuenta y se lleva el saldo del kardex. comercial: presentacion en
-- que se compra. normativa: unidad descriptiva que exige el Estandar de Medicamentos.
create type tipo_unidad as enum ('base', 'comercial', 'normativa');

create type categoria_producto as enum (
  'medicamento',
  'dispositivo_medico',
  'reactivo_diagnostico',
  'insumo'
);

create type clase_riesgo as enum ('I', 'IIa', 'IIb', 'III');

create type condicion_conservacion as enum (
  'ambiente_menor_25',
  'refrigerado_2_8',
  'congelado'
);

create type estado_registro_sanitario as enum ('vigente', 'vencido', 'na_rs');

create type tipo_documento as enum (
  'recepcion',
  'orden_pedido',
  'acta_entrega',
  'traslado',
  'ajuste',
  'baja',
  'toma_inventario',
  'anulacion'
);

create type estado_documento as enum (
  'borrador',
  'cerrada',
  'anulada',
  'abierta',
  'parcial'
);

create type signo_movimiento as enum ('entrada', 'salida');

create type clase_movimiento as enum (
  'recepcion',
  'apertura',
  'salida_consumo',
  'traslado',
  'ajuste',
  'baja',
  'devolucion',
  'reversion'
);

create type tipo_solicitud_aprobacion as enum (
  'baja_vencimiento',
  'baja_deterioro',
  'ajuste'
);

create type estado_solicitud_aprobacion as enum ('pendiente', 'aprobada', 'rechazada');

create type estado_solicitud_area as enum ('abierta', 'parcial', 'atendida', 'cerrada');

create type estado_toma as enum ('en_conteo', 'cerrada');
