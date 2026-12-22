-- Funciones, archivo 9999. Cierre por defecto de la ejecucion de funciones y reapertura explicita.
--
-- NOTA DE IMPLEMENTACION. 2026-10-18. Paso 4. Correccion de raiz aprobada por el propietario.
-- Renumerado de 0014 a 9999 el 2026-10-19 (Paso 5): el cierre DEBE aplicarse al final de la
-- carpeta de funciones, despues de cualquier funcion que los modulos siguientes agreguen. El
-- numero alto lo garantiza por el orden alfabetico de aplicacion, sin depender de que alguien lo
-- recuerde (con 0014, una funcion 0015 se colaba tras el cierre y nacia abierta). La red de
-- seguridad no cambia: el verificador de scripts/_verificar-cierre-funciones.mjs falla si algo
-- quedara abierto de mas, venga el cambio por donde venga.
--
-- PROBLEMA QUE RESUELVE. La interfaz de datos de Supabase concede ejecucion por defecto a los
-- roles public, anon y authenticated sobre TODA funcion que nazca en un esquema expuesto. En
-- consecuencia, la AUSENCIA de un "grant" no protege una funcion: nace abierta, y cualquiera con
-- la clave publica del navegador -incluso sin haber iniciado sesion, con el rol anon- podria
-- invocarla por HTTP. Antes de este archivo, las veintiseis funciones del esquema public eran
-- ejecutables por anon y authenticated. Las mas peligrosas en ese estado:
--   registrar_bitacora    contaminar el registro probatorio con asientos a nombre de nadie, lo
--                         que destruye el valor como evidencia de todo lo demas;
--   siguiente_consecutivo quemar numeros de acta sin crear documento, dejando huecos en la
--                         numeracion consecutiva;
--   saldo_de y las demas  lecturas SECURITY DEFINER que saltan el filtro por almacen y dejarian
--   funciones de lectura  ver existencias de almacenes no asignados al usuario.
--
-- CRITERIO DE DISENO (numeral 4 del CLAUDE.md aplicado a las funciones, no solo a las tablas).
-- Toda funcion nace CERRADA. Este bloque revoca la ejecucion de TODAS las funciones del esquema
-- public a public, anon y authenticated, y a continuacion REABRE una por una, con su razon
-- escrita, solo las que son un punto de entrada legitimo. Agregar una funcion nueva al conjunto
-- abierto es, por tanto, una decision visible y deliberada; olvidarse de abrirla deja la funcion
-- cerrada, que es el lado seguro del error. Este es el equivalente, para funciones, del
-- "revoke all ... from anon, authenticated" que la migracion de privilegios aplica a las tablas.
--
-- POR QUE ALCANZA A public Y NO SOLO A anon Y authenticated. El grant por defecto llega por tres
-- vias: el PUBLIC implicito de PostgreSQL y los grants directos de Supabase a anon y a
-- authenticated. Revocar solo de anon y authenticated dejaria vivo el grant a PUBLIC, del que
-- ambos roles heredan ejecucion: la prohibicion no serviria de nada. Por eso se revoca de los
-- tres. service_role no se toca: es la clave privilegiada del backend, nunca se expone en el
-- navegador (docs/05, "Lo que nunca se hace") y de todos modos corre elevada.
--
-- ORDEN GARANTIZADO. bd-aplicar-seguridad aplica primero la carpeta supabase/politicas y luego
-- supabase/funciones, cada una en orden alfabetico de archivo. Este archivo, 9999, es el ultimo
-- de funciones, de modo que se ejecuta DESPUES de todas las definiciones de funcion: las de
-- politicas/0001 (ayudantes de las politicas) y las de funciones/0001..NNNN. Importa porque, la
-- primera vez que una funcion se crea, recibe los grants por defecto; ejecutar este cierre al
-- final garantiza que ningun "create or replace" posterior deje una funcion abierta. El bloque es
-- idempotente: revoca y vuelve a conceder el mismo estado en cada reaplicacion.

-- 1. Cerrar TODO. A partir de aqui ninguna funcion del esquema es ejecutable por la API.
revoke all on all functions in schema public from public, anon, authenticated;

-- 2. Reabrir, funcion por funcion, solo los puntos de entrada legitimos.

-- 2.1 Comprobacion de conexion. La pantalla de arranque la invoca SIN sesion para confirmar la
--     conexion contra el reloj de la base; es el unico caso que requiere el rol anon. No lee
--     dato alguno del dominio: solo devuelve now().
grant execute on function public.hora_servidor() to anon, authenticated;

-- 2.2 Ayudantes de las politicas de seguridad a nivel de fila. Las politicas corren en el
--     contexto del rol authenticated y llaman a estas funciones para decidir que filas se ven; si
--     quedaran cerradas, toda lectura del dominio fallaria. No reciben del cliente ningun dato que
--     altere la decision: leen el perfil y las asignaciones del usuario de la sesion (auth.uid()).
grant execute on function public.perfil_rol() to authenticated;
grant execute on function public.perfil_activo() to authenticated;
grant execute on function public.es_superadministrador() to authenticated;
grant execute on function public.tiene_permiso(text, text) to authenticated;
grant execute on function public.almacen_asignado(text) to authenticated;

-- 2.3 Validacion de la matriz de aplicabilidad. Funcion pura (immutable), sin efectos ni lectura
--     de tablas; la interfaz la invoca para dar retroalimentacion en linea al diligenciar el
--     maestro de producto. No escribe nada ni revela datos: la barrera dura es la restriccion
--     chk_producto_aplicabilidad de la tabla.
grant execute on function public.validar_aplicabilidad(categoria_producto, jsonb) to authenticated;

-- 2.4 Funciones de negocio. Son los unicos puntos de entrada de ESCRITURA del dominio. Cada una
--     empieza identificando al usuario de la sesion (usuario_de_sesion) y exigiendo su permiso
--     (exigir_permiso) antes de tocar dato alguno; por eso es seguro que authenticated las invoque.
grant execute on function public.crear_producto(jsonb) to authenticated; -- alta de maestro de producto
grant execute on function public.actualizar_producto(text, jsonb) to authenticated; -- edicion de maestro de producto
grant execute on function public.registrar_recepcion(jsonb, jsonb) to authenticated; -- acta de recepcion y entradas
grant execute on function public.registrar_salida(jsonb, jsonb) to authenticated; -- acta de entrega y salidas
grant execute on function public.registrar_traslado(jsonb, jsonb) to authenticated; -- traslado entre almacenes
-- liberar_cuarentena YA NO SE ABRE. Hasta el Paso 13 figuraba aqui y la liberacion tenia dos vias.
-- Al cerrar el asunto P38 el propietario ratifico que tiene UNA sola: la solicitud con motivo escrito
-- y la decision de quien puede aprobar. Esta linea se retiro a proposito, y basta con eso para
-- cerrarla: el "revoke all" del punto 1 de este archivo se la quita en cada bd:aplicar-seguridad y
-- nada se la devuelve. La funcion sigue existiendo y la invoca decidir_solicitud, que es propiedad de
-- postgres y la ejecuta con el privilegio del dueno. Ver supabase/funciones/0009_liberar_cuarentena.sql.
grant execute on function public.solicitar_baja_o_ajuste(jsonb) to authenticated; -- paso 1 de la aprobacion dual
grant execute on function public.decidir_solicitud(text, jsonb) to authenticated; -- paso 2 de la aprobacion dual
-- TOMA DE INVENTARIO FISICO (Paso 15, M10). Cinco puntos de entrada y una guardia que NO se abre.
-- grabar_toma_inventario cambio de firma en el Paso 15: recibe el identificador interno de la toma
-- (bigint) y ya no un consecutivo (text), porque una toma abierta no tiene consecutivo. La firma
-- vieja la elimina el propio archivo 0012 con un drop, de modo que no queda sobrecargada ni abierta.
--
-- exigir_toma_operable NO figura aqui a proposito: es la guardia interna que comprueba que la toma
-- existe, esta en conteo y pertenece a un almacen asignado, y NO exige ningun permiso, porque cada
-- punto de entrada exige el suyo (crear o cerrar) antes de invocarla. Abrirla a la API dejaria tomar
-- el bloqueo de cualquier toma sin facultad alguna. Si algun dia apareciera abierta, el verificador
-- scripts/_verificar-cierre-funciones.mjs debe fallar.
grant execute on function public.iniciar_toma_inventario(jsonb) to authenticated; -- abre la toma y congela la fotografia
grant execute on function public.agregar_linea_toma(jsonb) to authenticated; -- balde que la fotografia no tenia
grant execute on function public.registrar_conteo_toma(bigint, numeric) to authenticated; -- conteo de una linea
grant execute on function public.cancelar_toma_inventario(bigint, jsonb) to authenticated; -- detiene la toma con justificacion
grant execute on function public.grabar_toma_inventario(bigint) to authenticated; -- cierre de toma fisica y ajustes
-- linea_toma_desactualizada (migracion 0042) la invoca vw_toma_inventario_linea, y quien consulta
-- una vista necesita poder ejecutar las funciones que la vista usa: sin este grant la pantalla de la
-- toma no cargaria ni cabecera ni detalle, con error 42501. Devuelve un booleano sobre el balde y la
-- marca que la pantalla ya tiene, y su ayudante interno.marca_kardex_balde -que si devuelve una
-- cifra del kardex- se queda cerrado en el esquema interno. Su revoke y su grant viven ademas en la
-- propia migracion, porque la restriccion 9 del motor lo exige para toda funcion de public creada en
-- una migracion.
grant execute on function public.linea_toma_desactualizada(numeric, bigint, text, text, text) to authenticated; -- marca de linea desactualizada para la pantalla
grant execute on function public.anular_documento(text, jsonb) to authenticated; -- anulacion con reversion

-- 2.5 Registro del ingreso (Paso 5). Sin parametros: solo sella usuario.ultimo_ingreso del usuario
--     de la sesion con la hora del servidor, tras confirmar que existe y esta activo. Es seguro
--     que authenticated la invoque porque no recibe ningun identificador del cliente: toca
--     unicamente la fila de auth.uid(). La politica de actualizacion de usuario reserva la
--     escritura al superadministrador, de modo que esta funcion SECURITY DEFINER es el unico
--     camino por el que un usuario corriente sella su propia hora de ingreso.
grant execute on function public.registrar_ingreso() to authenticated; -- sella la hora de ingreso del propio usuario

-- 2.6 Estado de la numeracion (Paso 7, M02). Lectura de SOLO consulta: muestra el ultimo consecutivo
--     emitido y el proximo que se formaria, sin avanzar ninguna secuencia (no llama a nextval). Es
--     seguro que authenticated la invoque porque no tiene efecto y no revela dato sensible, solo
--     contadores de numeracion. Su gemela con efecto, siguiente_consecutivo, sigue cerrada (punto 3).
grant execute on function public.consecutivos_estado() to authenticated; -- estado de la numeracion, solo lectura

-- 2.7 Ordenes de pedido (Paso 9, M04). Puntos de entrada de escritura de la orden: su creacion y
--     su cierre manual. Cada una identifica al usuario de la sesion y exige el permiso ordenes/crear
--     antes de tocar dato alguno; por eso es seguro que authenticated las invoque. El estado de la
--     orden no se escribe por estas funciones mas alla de nacer 'abierta': lo deriva la vista
--     vw_orden_pedido.
grant execute on function public.crear_orden_pedido(jsonb, jsonb) to authenticated; -- alta de orden de pedido
grant execute on function public.cerrar_orden_pedido(text, jsonb) to authenticated; -- cierre manual con justificacion

-- 2.8 Saldo a una fecha de corte (Paso 11, M06). Lectura de SOLO consulta: reconstruye en la base el
--     saldo que tenia una seleccion a una fecha pasada, leyendo el acumulado que ya calculo vw_kardex.
--     Es seguro que authenticated la invoque, y aqui esta la diferencia con saldo_de (punto 3): esta
--     funcion es SECURITY INVOKER, de modo que corre con la identidad de quien la llama y la RLS de
--     movimiento_kardex la alcanza a traves de vw_kardex. Cada usuario reconstruye el saldo de sus
--     almacenes y de ningun otro. No escribe nada y no valoriza nada.
grant execute on function public.saldo_a_fecha(text, text, text, date) to authenticated; -- saldo a fecha de corte, solo lectura

-- 2.9 Fecha del calendario en la institucion (asunto P27, migracion 0029). Estas dos nacen en una
--     MIGRACION y no aqui -porque el valor por omision de documento.fecha_documento las invoca y
--     una migracion no puede depender de la capa de funciones-, pero el "revoke all" del punto 1
--     tambien las alcanza, de modo que su reapertura tiene que repetirse en este archivo. Se abren
--     porque saldo_a_fecha es SECURITY INVOKER y las llama para resolver la fecha de corte del
--     kardex: si quedaran cerradas, el kardex dejaria de reconstruir saldos a fecha pasada. Es
--     seguro: fecha_institucional convierte la marca que recibe y hoy_institucional devuelve la
--     fecha de hoy; ninguna lee dato del dominio ni escribe nada. zona_horaria_institucional, que
--     es la que consulta la tabla parametro, sigue cerrada (punto 3).
grant execute on function public.fecha_institucional(timestamptz) to authenticated; -- marca de tiempo a fecha, en la zona de la institucion
grant execute on function public.hoy_institucional() to authenticated; -- fecha de hoy en la institucion

-- 2.10 Cuarentena (Paso 13, M08). Dos puntos de entrada nuevos. Cada uno identifica al usuario de
--      la sesion y exige su permiso antes de tocar dato alguno, por eso es seguro que authenticated
--      los invoque:
--        solicitar_liberacion_cuarentena  exige solicitudes/crear. NO afecta el inventario: crea la
--                                         solicitud en estado pendiente y deja el lote bloqueado.
--                                         Quien la aprueba es quien mueve la existencia.
--        registrar_devolucion_proveedor   exige cuarentena/devolver (responsable tecnico y
--                                         superadministrador). Solo opera desde un almacen de
--                                         cuarentena y exige justificacion escrita.
grant execute on function public.solicitar_liberacion_cuarentena(jsonb) to authenticated; -- paso 1 de la liberacion de cuarentena
grant execute on function public.registrar_devolucion_proveedor(jsonb, jsonb) to authenticated; -- devolucion al proveedor desde cuarentena

-- 2.11 Nombre para mostrar de un usuario (Paso 14, M09, migracion 0038). Nace en una MIGRACION, no
--      aqui, porque la vista vw_solicitud_aprobacion la invoca y una vista es esquema persistente
--      que vive en la capa de migraciones; pero el "revoke all" del punto 1 tambien la alcanza, de
--      modo que su reapertura tiene que repetirse en este archivo (mismo caso que el punto 2.9).
--      Se abre porque vw_solicitud_aprobacion es security_invoker: la funcion se ejecuta con la
--      identidad de quien consulta la vista, y si quedara cerrada la bandeja de aprobaciones
--      fallaria entera al leerse.
--
--      POR QUE ES SEGURO ABRIRLA. Devuelve UNICAMENTE el nombre para mostrar de un usuario y nada
--      mas: ni correo, ni rol, ni estado, ni ultimo ingreso. No admite buscar por nombre ni
--      enumerar usuarios: hay que traer el identificador, que solo se obtiene de una fila que la
--      RLS ya dejo ver. Resuelve un caso concreto: que el responsable tecnico -que no es
--      superadministrador y por tanto no lee la tabla usuario- pueda ver quien firmo la solicitud
--      que esta decidiendo, que es el dato con el que decide. El encabezado de la migracion 0038
--      explica por que no se amplio en su lugar la politica de la tabla usuario.
grant execute on function public.nombre_de_usuario(uuid) to authenticated; -- nombre para mostrar, para la bandeja de aprobaciones
grant execute on function public.nombres_de_usuario(uuid[]) to authenticated; -- la misma, por lote, para los listados

-- 2.12 Baldes bloqueados por una solicitud pendiente (Paso 14, M09, funciones/0022). Se abre porque
--      TODA pantalla que ofrece lotes para una operacion necesita saber cual no puede ofrecer: el
--      numeral 17 exige que un lote en tramite no se ofrezca y figure entre los bloqueados. Antes
--      eso se deducia leyendo solicitud_aprobacion, y desde este paso la politica de esa tabla deja
--      ver a cada quien solo sus propias solicitudes, de modo que el bloqueo de una solicitud ajena
--      era invisible para la pantalla (defecto encontrado en el recorrido manual del cierre).
--
--      POR QUE ES SEGURO ABRIRLA. Devuelve el balde -producto, lote, almacen- y el tipo de tramite,
--      y nada mas: ni motivo escrito, ni solicitante, ni cantidad, ni consecutivo. Y se acota con
--      almacen_asignado, la misma funcion con la que las politicas deciden que ve cada usuario, de
--      modo que no ensancha su alcance: un auxiliar del almacen 01 no se entera de los bloqueos del
--      02. Es menos informacion que la que ya da vw_saldo sobre los mismos lotes.
grant execute on function public.baldes_bloqueados_por_solicitud() to authenticated; -- lotes que no se deben ofrecer

-- 2.13 Firmantes del acta de recepcion (Paso 16, migracion 0043). Se abre porque el acta impresa
--      lleva el nombre y el cargo de sus tres firmantes, y la pantalla no puede leerlos: la politica
--      de la tabla usuario deja ver a cada quien UNICAMENTE su propia fila. Hasta el Paso 15 el acta
--      los leia de esa tabla, de modo que salia con los nombres cuando la imprimia el
--      superadministrador y SIN ELLOS cuando la imprimia el auxiliar que habia hecho la recepcion,
--      que es el caso normal. Es el defecto del numeral 7 del contrato, y la migracion 0043 lo
--      explica entero.
--
--      POR QUE ES SEGURO ABRIRLA. Devuelve, para UN acta concreta, el rotulo del rol, el nombre para
--      mostrar, el cargo y si hay designado: ni identificador de usuario, ni correo, ni rol, ni
--      estado. No admite enumerar usuarios ni buscar por nombre: hay que traer el consecutivo de un
--      acta, y un consecutivo solo se obtiene de una fila que la RLS ya dejo ver. Y se acota con
--      almacen_asignado, la misma funcion con la que las politicas deciden que documentos ve cada
--      usuario, de modo que quien no puede ver el acta tampoco puede preguntar quien la firma.
grant execute on function public.firmantes_acta_recepcion(text) to authenticated; -- firmantes del acta impresa

-- 2.14 Firmantes del acta de entrega y de la orden de pedido (Paso 16, migracion 0043). Se abren por
--      la MISMA razon que la anterior, y las encontro la auditoria del paso al preguntar, documento
--      por documento, de donde sale cada dato impreso: el acta de entrega sacaba la linea de firma
--      «Entregado por» EN BLANCO cuando la reimprimia un auxiliar distinto del que la grabo, y la
--      orden de pedido salia sin el nombre de quien autoriza el pedido en toda reimpresion ajena.
--      La orden es el caso de mayor alcance de los tres: no pertenece a ningun almacen, de modo que
--      la ve cualquier usuario activo y cualquiera podia reimprimirla sin esa firma.
--
--      POR QUE ES SEGURO ABRIRLAS. Devuelven, para UN documento concreto, el rotulo del rol, el
--      nombre para mostrar, el cargo y si hay persona detras; nada de identificador, correo, rol ni
--      estado. No admiten enumerar usuarios ni buscar por nombre. Y las dos se acotan con
--      interno.documento_para_impresion, que reune en un solo sitio el predicado de la politica
--      documento_lectura: quien no puede ver el documento tampoco puede preguntar quien lo firma.
grant execute on function public.firmantes_acta_entrega(text) to authenticated; -- firmante del acta de entrega
grant execute on function public.firmantes_orden_pedido(text) to authenticated; -- firmantes de la orden impresa
-- Tablero de indicadores (Paso 17A, M11, migracion 0045). Nueve funciones de SOLO LECTURA que
-- devuelven unicamente agregados, acotadas a los almacenes asignados del usuario por
-- interno.almacenes_tablero. Sus seis ayudantes de `interno` no se abren a nadie.
grant execute on function public.tablero_encabezado() to authenticated; -- ultima exportacion y su alerta
grant execute on function public.tablero_historico(text) to authenticated; -- advertencia de historico insuficiente (R19)
grant execute on function public.tablero_alertas(text, categoria_producto, uuid) to authenticated; -- alertas accionables
grant execute on function public.tablero_existencias(text, categoria_producto) to authenticated; -- existencias y composicion
grant execute on function public.tablero_inmovilizado(text, categoria_producto) to authenticated; -- inventario inmovilizado
grant execute on function public.tablero_rotacion(date, date, text, categoria_producto, uuid) to authenticated; -- rotacion y cobertura
grant execute on function public.tablero_consumo_por_area(date, date, text, categoria_producto, uuid) to authenticated; -- consumo por area
grant execute on function public.tablero_tendencia_consumo(date, date, text, categoria_producto, uuid) to authenticated; -- tendencia mensual
grant execute on function public.tablero_desempeno(date, date, text, categoria_producto, uuid) to authenticated; -- desempeno del proceso
-- Exportacion total (Paso 17B, M11, funciones/0024). Las dos exigen exportacion/ejecutar en su
-- primera linea. exportar_datos lee la base entera como propietaria -es la copia institucional- y
-- por eso el permiso es su unica puerta. interno.cargar_exportacion y interno.tablas_exportacion no
-- se abren a nadie: la carga inversa la invoca solo el script de terminal, como dueno de la base.
grant execute on function public.exportar_datos() to authenticated; -- copia institucional completa en JSON
grant execute on function public.historial_exportaciones() to authenticated; -- historial institucional de exportaciones
-- Cambio obligatorio de contrasena en el primer ingreso (orden 18B, funciones/0025). Las dos operan
-- solo sobre auth.uid() y no reciben parametros. interno.fijar_cambio_contrasena no se abre: es la
-- via del dueno de la base (bd:usuarios-dev y el futuro alta de usuarios).
grant execute on function public.cambio_contrasena_pendiente() to authenticated; -- consulta la marca y toma la huella
grant execute on function public.confirmar_cambio_contrasena() to authenticated; -- borra la marca si la contrasena cambio

-- 3. Quedan CERRADAS de forma deliberada: no aparecen en la lista de reapertura y, por tanto,
--    ningun rol de la API (anon ni authenticated) puede ejecutarlas. Son todas de uso interno;
--    las invocan unicamente las funciones de negocio de arriba, que por ser SECURITY DEFINER y
--    propiedad de postgres las ejecutan con el privilegio del dueno, no del rol de la API. Por eso
--    cerrarlas a la API no rompe ninguna operacion. La lista, con el motivo de cada una:
--      usuario_de_sesion, exigir_permiso  -> ayudantes internos de identidad y de permiso.
--      registrar_bitacora                 -> solo la escriben las funciones de negocio; abrirla
--                                            permitiria falsear el registro probatorio.
--      bloquear_saldo                     -> bloqueo de concurrencia de uso interno.
--      siguiente_consecutivo              -> abrirla permitiria quemar numeros de acta (huecos).
--      saldo_de, vencimiento_de_lote,     -> lecturas SECURITY DEFINER que saltan el filtro por
--      lote_bloqueado_por_solicitud,         almacen. La interfaz obtiene saldo, lote y
--      lote_propuesto_fefo                   vencimiento por la vista vw_saldo, declarada con
--                                            security_invoker = true, que SI respeta ese filtro.
--      tipo_de_almacen_activo             -> ayudante interno (Paso 13): devuelve el tipo del
--                                            almacen y falla si no existe o esta inactivo. La
--                                            interfaz lee el maestro de almacenes directamente.
--      liberar_cuarentena                 -> ejecutora de la liberacion (Paso 13, asunto P38). Hasta
--                                            este paso estaba ABIERTA y la liberacion tenia dos
--                                            vias; el propietario ratifico que tiene una sola, el
--                                            tramite de solicitud y decision, de modo que ahora solo
--                                            la invoca decidir_solicitud. Abrirla de nuevo
--                                            reinstalaria una liberacion sin solicitud y sin motivo
--                                            escrito: es la funcion mas peligrosa de este modulo si
--                                            queda abierta, y por eso se nombra aqui de forma
--                                            explicita.
--      zona_horaria_institucional         -> lee la tabla parametro como SECURITY DEFINER. No hace
--                                            falta abrirla: las dos funciones del punto 2.9 la
--                                            invocan como propietarias, y la pantalla de
--                                            configuracion lee la zona de la tabla parametro
--                                            directamente, igual que lee los umbrales del semaforo.
