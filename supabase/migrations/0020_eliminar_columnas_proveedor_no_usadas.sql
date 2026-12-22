-- Migracion 0020. Elimina del maestro de proveedores tres columnas que la migracion 0005 creo
-- pero que ninguna ficha aprobada justifica: tipos_producto, codigo_ciiu y observaciones.
--
-- NOTA DE IMPLEMENTACION. 2026-10-27. Aprobada por el propietario (Paso 8, maestros, punto a decision).
--
-- POR QUE SE ELIMINAN, PARA QUE NADIE LAS VUELVA A AGREGAR. El numeral 11 enumera los campos del
-- proveedor de forma taxativa y excluye de forma deliberada representante legal, contactos y acuerdos
-- comerciales para reducir la exposicion frente a la Ley 1581 de 2012. Una columna de observaciones de
-- texto libre en el maestro de proveedores es, en la practica, una invitacion a que alguien escriba ahi
-- el nombre y el telefono del vendedor: justamente el dato personal que el numeral 11 evita. Una columna
-- que no debe usarse pero sigue disponible termina usandose. Por eso no basta con quitar los campos de la
-- interfaz (ya hecho en el Paso 8): la columna fisica debe desaparecer del esquema. Si un modulo futuro
-- cree necesitar un campo de este tipo, debe pasar por una ficha aprobada y una evaluacion de la Ley 1581,
-- no reintroducirse en silencio.
--
-- NO DESTRUYE INFORMACION EN SILENCIO. Esta misma migracion correra algun dia sobre la base de un cliente,
-- no solo sobre este despliegue de desarrollo donde las tres columnas estan en nulo. Si alguna fila
-- contiene contenido real en cualquiera de las tres columnas, la guarda de abajo DETIENE la migracion con
-- un mensaje claro en lugar de borrar: la transaccion completa (bd:migrar envuelve cada migracion en
-- begin/commit) hace rollback y las columnas quedan intactas. En ese caso, quien opere debe revisar y
-- respaldar ese contenido antes de volver a intentar. Se considera "contenido real" todo valor no nulo y
-- no vacio; una cadena en blanco no es informacion y no bloquea.

do $$
declare
  v_filas bigint;
begin
  select count(*)
    into v_filas
    from proveedor
   where nullif(trim(tipos_producto), '') is not null
      or nullif(trim(codigo_ciiu), '') is not null
      or nullif(trim(observaciones), '') is not null;

  if v_filas > 0 then
    raise exception
      'Migracion 0020 abortada: % fila(s) de proveedor contienen datos en tipos_producto, codigo_ciiu u observaciones. Estas columnas se van a eliminar; respalde y vacie ese contenido antes de reintentar. No se borro nada.',
      v_filas
      using errcode = 'MDPRV';
  end if;
end;
$$;

alter table proveedor
  drop column tipos_producto,
  drop column codigo_ciiu,
  drop column observaciones;
