-- Migracion 0012. Correspondencia de tipo de unidad impuesta de forma declarativa en la tabla.
--
-- NOTA DE IMPLEMENTACION. 2026-10-18. Paso 3. Correccion aprobada por el propietario tras la
-- verificacion del esquema. La regla de que unidad_base_id apunte a una unidad de tipo base,
-- presentacion_comercial_id a una de tipo comercial y unidad_medida_normativa_id a una de tipo
-- normativa estaba prevista para las funciones del Paso 4. Se traslada a la propia tabla, como
-- exige el numeral 4 del contrato: ninguna ruta de escritura, ni siquiera una directa que las
-- politicas lleguen a permitir, puede guardar un producto con una unidad mal tipificada, y una
-- unidad mal tipificada corromperia el saldo del kardex.
--
-- Tecnica elegida: clave foranea compuesta, que es declarativa y no necesita disparadores ni
-- codigo de aplicacion. unidad_medida gana una restriccion unica sobre el par (id, tipo), que
-- sirve de destino. producto gana tres columnas generadas con el tipo esperado constante de
-- cada referencia, y tres claves foraneas compuestas que atan cada identificador de unidad al
-- tipo correcto. La columna generada no es un dato que pueda desviarse: su valor es constante y
-- la base lo calcula sola, de modo que no hay forma de escribir un producto cuya unidad base no
-- sea de tipo base, etcetera. Se evaluo y se descarto el disparador por ser mas debil y menos
-- transparente que esta restriccion declarativa. Probado en PostgreSQL 17: las columnas
-- generadas STORED son validas como columnas referenciantes de una clave foranea.

-- Superclave que la clave foranea compuesta necesita como destino. El id ya es unico por ser
-- clave primaria; esta restriccion expone el par (id, tipo) como destino referenciable.
alter table unidad_medida add constraint ux_unidad_medida_id_tipo unique (id, tipo);

-- Tipo esperado de cada referencia: constante, calculado por la base, no capturable por nadie.
alter table producto
  add column tipo_unidad_base_esperado tipo_unidad
    generated always as ('base'::tipo_unidad) stored,
  add column tipo_unidad_comercial_esperado tipo_unidad
    generated always as ('comercial'::tipo_unidad) stored,
  add column tipo_unidad_normativa_esperado tipo_unidad
    generated always as ('normativa'::tipo_unidad) stored;

comment on column producto.tipo_unidad_base_esperado is
  'Columna generada constante (base). Solo existe para la clave foranea compuesta que obliga a '
  'que unidad_base_id referencie una unidad de tipo base.';
comment on column producto.tipo_unidad_comercial_esperado is
  'Columna generada constante (comercial). Solo existe para la clave foranea compuesta que '
  'obliga a que presentacion_comercial_id referencie una unidad de tipo comercial.';
comment on column producto.tipo_unidad_normativa_esperado is
  'Columna generada constante (normativa). Solo existe para la clave foranea compuesta que '
  'obliga a que unidad_medida_normativa_id referencie una unidad de tipo normativa.';

-- Se retiran las claves foraneas simples originales, que solo validaban la existencia del id, y
-- se reemplazan por las compuestas, que validan existencia y tipo a la vez. Para la normativa,
-- que es opcional, la coincidencia por omision (MATCH SIMPLE) deja pasar la fila cuando el id es
-- nulo, de modo que sigue siendo opcional y solo se exige el tipo cuando hay unidad normativa.
alter table producto drop constraint producto_unidad_base_id_fkey;
alter table producto drop constraint producto_presentacion_comercial_id_fkey;
alter table producto drop constraint producto_unidad_medida_normativa_id_fkey;

alter table producto
  add constraint fk_producto_unidad_base
    foreign key (unidad_base_id, tipo_unidad_base_esperado)
    references unidad_medida (id, tipo),
  add constraint fk_producto_presentacion_comercial
    foreign key (presentacion_comercial_id, tipo_unidad_comercial_esperado)
    references unidad_medida (id, tipo),
  add constraint fk_producto_unidad_normativa
    foreign key (unidad_medida_normativa_id, tipo_unidad_normativa_esperado)
    references unidad_medida (id, tipo);
