-- Politicas, archivo 0002. Activacion de RLS y reparto de privilegios por tabla.
--
-- Dos mecanismos distintos y complementarios:
--
--   1. El PRIVILEGIO (grant) decide si el rol puede intentar siquiera una operacion sobre la
--      tabla. Sin privilegio de insercion, por ejemplo, ninguna politica llega a evaluarse:
--      la base rechaza la operacion antes.
--   2. La POLITICA (row level security) decide, para un privilegio ya concedido, QUE filas
--      puede tocar. Con RLS activada y sin politica permisiva, la tabla queda inaccesible por
--      defecto, que es justo lo que queremos: se prefiere un error de permiso a una fuga.
--
-- Las tablas de movimiento del inventario (documento, documento_linea, movimiento_kardex,
-- solicitud_aprobacion, solicitud, solicitud_linea) NO reciben privilegio de insercion,
-- actualizacion ni eliminacion para ningun rol de la API. Solo se escriben desde las funciones
-- del archivo de funciones, que corren con los privilegios de su propietario y por eso eluden
-- esta barrera. Es el numeral critico 4 del contrato.
--
-- La eliminacion no se concede en NINGUNA tabla. Ningun registro grabado se borra (regla R5).
--
-- Punto de diseno sobre el propietario. Todas las tablas pertenecen al rol postgres. Un dueno
-- de tabla elude su propia RLS salvo que se fuerce con FORCE ROW LEVEL SECURITY. No se fuerza
-- a proposito: las funciones SECURITY DEFINER son propiedad de postgres y deben poder escribir
-- en el kardex precisamente porque el usuario que las invoca no puede. Las conexiones de la
-- API (anon, authenticated) no son dueñas y por tanto si quedan sujetas a la RLS.

-- ---------------------------------------------------------------------------------------
-- Paso 1. Activar RLS en TODAS las tablas del esquema expuesto, sin excepcion.
-- ---------------------------------------------------------------------------------------
alter table usuario                   enable row level security;
alter table permiso                   enable row level security;
alter table bitacora                  enable row level security;
alter table configuracion_institucion enable row level security;
alter table logotipo_version          enable row level security;
alter table parametro                 enable row level security;
alter table unidad_medida             enable row level security;
alter table proveedor                 enable row level security;
alter table area_servicio             enable row level security;
alter table almacen                   enable row level security;
alter table usuario_almacen           enable row level security;
alter table producto                  enable row level security;
alter table registro_sanitario        enable row level security;
alter table area_plantilla_item       enable row level security;
alter table documento                 enable row level security;
alter table documento_linea           enable row level security;
alter table movimiento_kardex         enable row level security;
alter table solicitud_aprobacion      enable row level security;
alter table solicitud                 enable row level security;
alter table solicitud_linea           enable row level security;
alter table toma_inventario           enable row level security;
alter table toma_inventario_linea     enable row level security;
alter table exportacion               enable row level security;

-- ---------------------------------------------------------------------------------------
-- Paso 2. Partir de cero. Revocar cualquier privilegio heredado sobre las tablas y vistas.
-- ---------------------------------------------------------------------------------------
-- Defensivo: deja la intencion escrita y no depende de la configuracion por omision. anon no
-- recibe ningun privilegio sobre ninguna tabla del dominio; la aplicacion exige sesion.
revoke all on all tables in schema public from anon, authenticated;

-- ---------------------------------------------------------------------------------------
-- Paso 3. Conceder privilegios al rol authenticated, tabla por tabla.
-- ---------------------------------------------------------------------------------------
-- Seguridad y configuracion.
-- usuario: insercion y actualizacion por COLUMNA, no por tabla (orden 18B). La columna
-- debe_cambiar_contrasena (migracion 0048) queda fuera a proposito: solo la escriben funciones
-- (funciones/0025). El revoke general del Paso 2 ya retiro el privilegio de tabla, que de quedar
-- vivo haria inutil el de columna.
grant select on usuario to authenticated;
grant insert (id, correo, nombre_completo, cargo, rol, estado, ultimo_ingreso, creado_en, creado_por)
  on usuario to authenticated;
grant update (id, correo, nombre_completo, cargo, rol, estado, ultimo_ingreso, creado_en, creado_por)
  on usuario to authenticated;
grant select, insert, update on permiso                   to authenticated;
grant select                 on bitacora                  to authenticated; -- insercion solo por funcion
grant select, insert, update on configuracion_institucion to authenticated;
grant select, insert         on logotipo_version          to authenticated;
grant select, insert, update on parametro                 to authenticated;

-- Maestros.
grant select, insert, update on unidad_medida       to authenticated;
grant select, insert, update on proveedor            to authenticated;
grant select, insert, update on area_servicio        to authenticated;
grant select, insert, update on almacen              to authenticated;
grant select, insert, update on usuario_almacen      to authenticated;
grant select, insert, update on producto             to authenticated;
grant select, insert, update on registro_sanitario   to authenticated;
grant select, insert, update on area_plantilla_item  to authenticated;

-- Documentos y movimientos. Solo lectura directa; la escritura es exclusiva de las funciones.
grant select on documento            to authenticated;
grant select on documento_linea      to authenticated;
grant select on movimiento_kardex    to authenticated;
grant select on solicitud_aprobacion to authenticated;
grant select on solicitud            to authenticated;
grant select on solicitud_linea      to authenticated;

-- Toma de inventario. SOLO LECTURA, desde el Paso 15 (modulo M10).
--
-- NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10). Hasta este paso la cabecera admitia insercion
-- directa y las lineas admitian insercion y actualizacion directa, porque la apertura de la toma y
-- la captura del conteo no tocan el kardex y se podian escribir desde el cliente. La orden de etapa
-- del Paso 15 lo cierra: las tablas de la toma quedan como las de movimiento -ninguna escritura
-- directa- y toda operacion pasa por una funcion de la base (numeral critico 4).
--
-- POR QUE SE CIERRA ALGO QUE «NO TOCA EL KARDEX». Porque la captura si decide lo que el kardex va a
-- recibir, y hay cuatro cosas que una escritura directa podia hacer y una funcion no deja hacer:
-- escribir un conteo SIN la marca de agua del kardex, con lo cual el rechazo por movimiento durante
-- la toma (MDTOM) se quedaba sin con que compararse; abrir dos tomas del mismo almacen antes de que
-- existiera el indice unico parcial; escribir una fotografia de saldo teorico inventada, que es la
-- base contra la que se firma la hoja de conteo; y agregar una linea de un lote que nunca existio en
-- el kardex, que naceria sin fecha de vencimiento y fuera del bloqueo de la regla innegociable 3.
-- Con la clave publica que cualquiera lee en la pagina, las cuatro estaban al alcance de cualquiera.
--
-- La secuencia de toma_inventario_linea tampoco se concede: sin insercion directa, nadie necesita
-- nextval, y las funciones la usan como duenas.
grant select on toma_inventario       to authenticated;
grant select on toma_inventario_linea to authenticated;

-- Exportacion. Registro de descargas. Desde el Paso 17B lo escribe solo public.exportar_datos, como
-- propietaria; la API conserva la lectura (acotada por su politica) y pierde la insercion directa.
grant select on exportacion to authenticated;

-- Vista de saldos. Se declaro con security_invoker en la migracion 0007, de modo que respeta
-- la RLS del kardex de cada consultante: cada usuario ve el saldo de sus almacenes y no mas.
grant select on vw_saldo to authenticated;

-- Vista de proveedores seleccionables (Paso 8, M03). La migracion 0019 la crea con el privilegio
-- de lectura, pero el "revoke all on all tables" del Paso 2 de este archivo -que alcanza tambien a
-- las vistas- lo borra cada vez que se reaplica la seguridad. Por eso el privilegio se vuelve a
-- conceder AQUI, en la capa que se reaplica junto con el revoke, y no solo en la migracion: de otro
-- modo la vista quedaria sin lectura tras cada bd:aplicar-seguridad. Se declaro con security_invoker
-- (migracion 0019), de modo que respeta la RLS de la tabla proveedor con la identidad de quien
-- consulta; el unico efecto neto de la vista es el recorte por estado de vigencia 'aprobado'.
grant select on vw_proveedor_seleccionable to authenticated;

-- Vista del estado derivado de la orden de pedido (Paso 9, M04). La migracion 0023 la crea con
-- security_invoker, pero el "revoke all on all tables" de este archivo tambien la alcanza; por eso
-- su lectura se vuelve a conceder aqui, en la capa que se reaplica junto con el revoke. Respeta la
-- RLS de documento con la identidad de quien consulta: nadie ve a traves de ella una orden que las
-- politicas de documento le niegan.
grant select on vw_orden_pedido to authenticated;

-- Vista del acta de recepcion con sus agregados de detalle (Paso 10, M05). La migracion 0027 la crea
-- con security_invoker, pero el "revoke all on all tables" de este archivo tambien la alcanza; por
-- eso su lectura se vuelve a conceder aqui. Respeta la RLS de documento, documento_linea y proveedor
-- con la identidad de quien consulta: a traves de ella nadie ve un acta de un almacen que no tiene
-- asignado. Lo que la vista agrega -numero de lineas, totales y tipo de no conformidad- es
-- agregacion resuelta en la base, no en el navegador.
grant select on vw_recepcion to authenticated;

-- Vista del kardex con saldo acumulado (Paso 11, M06). La migracion 0028 la crea con security_invoker,
-- pero el "revoke all on all tables" de este archivo tambien la alcanza; por eso su lectura se vuelve
-- a conceder aqui. Respeta la RLS de movimiento_kardex y de documento con la identidad de quien
-- consulta: nadie ve a traves de ella movimientos de un almacen que no tiene asignado. La vista no
-- almacena saldo alguno (regla innegociable 7): acumula los movimientos en el orden del kardex con una
-- funcion de ventana, de modo que la cuenta de la pantalla y la de la base son la misma.
grant select on vw_kardex to authenticated;

-- Vista del acta de entrega con sus agregados de detalle y el estado de la solicitud de area
-- (Paso 12, M07). La migracion 0031 la crea con security_invoker, pero el "revoke all on all
-- tables" de este archivo tambien la alcanza; por eso su lectura se vuelve a conceder aqui.
-- Respeta la RLS de documento, documento_linea, solicitud y area_servicio con la identidad de
-- quien consulta: nadie ve a traves de ella un acta de un almacen que no tiene asignado.
grant select on vw_acta_entrega to authenticated;

-- Vistas de cuarentena (Paso 13, M08). La migracion 0035 las crea con security_invoker, pero el
-- "revoke all on all tables" de este archivo tambien las alcanza; por eso su lectura se vuelve a
-- conceder aqui. Respetan la RLS de movimiento_kardex, documento, documento_linea y
-- solicitud_aprobacion con la identidad de quien consulta: nadie ve a traves de ellas existencias
-- retenidas en un almacen que no tiene asignado.
--
-- Ninguna de las dos almacena nada. vw_cuarentena TOMA la cantidad retenida de vw_saldo y no vuelve
-- a sumar el kardex (regla innegociable 7 y asunto P29): la cuarentena no es un estado almacenado,
-- es la existencia cuyo almacen es de tipo cuarentena. vw_cuarentena_liberacion cuenta liberaciones
-- ya grabadas y resuelve en la base, con la zona horaria de la institucion, a que mes pertenece
-- cada una, para que la pantalla no repita ese calculo con el calendario del equipo del operario.
grant select on vw_cuarentena to authenticated;
grant select on vw_cuarentena_liberacion to authenticated;

-- Vista de la bandeja y del historial de solicitudes de aprobacion (Paso 14, M09). La migracion 0038
-- la crea con security_invoker, pero el "revoke all on all tables" de este archivo tambien la
-- alcanza; por eso su lectura se vuelve a conceder aqui. Respeta la RLS de solicitud_aprobacion con
-- la identidad de quien consulta, de modo que el recorte de quien ve que NO lo hace la vista: cada
-- usuario ve las solicitudes que creo y quien tiene solicitudes/decidir las ve todas, que es la
-- politica solicitud_aprobacion_lectura de 0003.
--
-- No almacena nada: toma el saldo del balde de vw_saldo sin volver a sumar el kardex (regla
-- innegociable 7, asunto P29) y resuelve en la base, con el reloj del servidor, los minutos que cada
-- solicitud lleva esperando decision, para que ninguna pantalla los calcule con el reloj del equipo
-- del operario (regla innegociable 4).
grant select on vw_solicitud_aprobacion to authenticated;

-- Vistas de la toma de inventario fisico (Paso 15, M10). La migracion 0042 las crea con
-- security_invoker, pero el "revoke all on all tables" de este archivo tambien las alcanza; por eso
-- su lectura se vuelve a conceder aqui. Respetan la RLS de toma_inventario, movimiento_kardex y
-- documento con la identidad de quien consulta: nadie ve a traves de ellas una toma ni un movimiento
-- de un almacen que no tiene asignado.
--
-- Ninguna almacena nada. El saldo vigente lo TOMAN de vw_saldo sin volver a sumar el kardex (regla
-- innegociable 7, asunto P29) y la clasificacion de cada linea -sin diferencia, faltante, sobrante,
-- pendiente de conteo- se resuelve al leer, en la base y no en el navegador, para que la cifra que
-- el operario ve y la que el documento guarda tengan una sola definicion.
grant select on vw_toma_inventario to authenticated;
grant select on vw_toma_inventario_linea to authenticated;
grant select on vw_toma_movimiento_posterior to authenticated;

-- ---------------------------------------------------------------------------------------
-- Paso 4. Uso de las secuencias de las tablas bigserial que el rol inserta directamente.
-- ---------------------------------------------------------------------------------------
-- Una columna bigserial inserta con nextval() sobre una secuencia aparte; sin USAGE sobre ella
-- la insercion falla. Solo se conceden las de las tablas con insercion directa concedida. Las
-- secuencias de documento_linea, movimiento_kardex, bitacora, solicitud y solicitud_linea NO
-- se conceden: esas tablas solo las escribe una funcion, que usa la secuencia como su dueno.
-- La numeracion de consecutivos ya no vive en secuencias: desde la migracion 0017 es un contador
-- transaccional en interno.consecutivo_control que solo tocan las funciones de grabado (como
-- duenas), de modo que nadie puede agotar ni adelantar la numeracion por fuera de ellas.
grant usage on sequence area_plantilla_item_id_seq  to authenticated;
grant usage on sequence logotipo_version_id_seq     to authenticated;
-- exportacion_id_seq YA NO SE CONCEDE (Paso 17B, M11): la fila de historial la escribe solo
-- public.exportar_datos como duena. Se revoca de forma explicita para que una base que ya la tenia
-- concedida la pierda al reaplicar esta capa, y nadie pueda quemar identificadores del historial.
revoke usage on sequence exportacion_id_seq from anon, authenticated;
-- toma_inventario_linea_id_seq YA NO SE CONCEDE (Paso 15, M10): la tabla dejo de admitir insercion
-- directa, de modo que ningun rol de la API necesita avanzar su secuencia. Las funciones del modulo
-- la usan como duenas. Si apareciera concedida, seria un resto de la configuracion anterior.
