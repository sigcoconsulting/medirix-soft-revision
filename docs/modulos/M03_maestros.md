# M03. Maestros

## Alcance
Almacenes, proveedores, areas o servicios, productos, registros sanitarios y unidades de
medida.

## Pantallas
`15_maestro_productos.html`, `16_ficha_producto.html`, `17_maestro_almacenes.html`,
`18_maestro_proveedores.html`.

## Almacenes
Codigo de dos digitos, nombre, tipo, responsable y estado. Tres tipos: general, subalmacen
de area y cuarentena. No existe el tipo refrigerado. El saldo se lleva por combinacion de
producto, lote y almacen. Reglas por tipo en R12 de `03_reglas_de_negocio.md`.

## Proveedores
El sistema almacena unicamente datos comerciales de la empresa, que son informacion
publica: razon social, identificacion con digito de verificacion, direccion, ciudad,
telefono, correo y estado de vigencia.

Quedan expresamente excluidos del modelo el representante legal, los contactos autorizados,
los acuerdos comerciales, descuentos, cupos de credito y plazos de pago. Esa exclusion es
deliberada y reduce la exposicion frente a la Ley 1581 de 2012. No se agregan esos campos
aunque un cliente los solicite, sin consultarlo previamente.

Solo los proveedores aprobados y vigentes aparecen en los selectores. Al seleccionarlo se
arrastran direccion, ciudad, telefono, correo e identificacion al documento.

Debe existir exactamente un proveedor interno que representa a la propia IPS, destinado a
la carga del inventario inicial. El sistema impide crear un segundo.

## Areas o servicios
Nombre, tipo de servicio, responsable autorizado, ubicacion, estado, indicador de si opera
como almacen y plantilla de items habituales. No se precargan areas.

## Productos
El maestro conserva los atributos permanentes. El evento de recepcion captura lo variable
del ingreso. El codigo es autogenerado. El campo de codigo de barras queda reservado.

La ficha aplica la matriz de `04_matriz_aplicabilidad.md`: al cambiar la categoria, los
campos obligatorios se habilitan y los no aplicables se muestran deshabilitados con el
rotulo NO APLICA.

La condicion de conservacion se conserva como atributo informativo porque la norma la
exige. Al no existir el almacen refrigerado, no hay validacion de compatibilidad entre la
condicion del producto y el almacen de destino.

## Registros sanitarios
Entidad independiente en relacion de uno a muchos con el producto. Un producto puede tener
varios registros vigentes simultaneos. Estados vigente, vencido y N/A RS. En la recepcion
se selecciona cual registro ampara el lote y esa asociacion se guarda en el movimiento.

## Unidades de medida
Unidad base, en la cual se lleva el saldo, y presentacion comercial, que es como se compra.
Cada producto define su factor de conversion. Ambas listas son administrables desde la
interfaz y no estan cableadas en el codigo.

## Criterios de aceptacion
1. Crear un medicamento sin principio activo es rechazado por la base de datos.
2. Crear un dispositivo con principio activo diligenciado es rechazado.
3. Un proveedor en evaluacion no aparece en el selector de recepcion.
4. No se puede crear un segundo proveedor interno.
5. Un producto admite dos registros sanitarios vigentes a la vez.
6. No existe ningun campo de representante legal ni de contactos en el modelo.
