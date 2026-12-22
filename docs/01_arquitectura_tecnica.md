# Arquitectura tecnica

## Modelo de despliegue

La plataforma es una aplicacion web. Cada institucion cliente recibe un despliegue
independiente: su propio proyecto de base de datos y su propia direccion web, construidos
desde un mismo repositorio de codigo.

No existe base de datos compartida entre clientes ni separacion logica por institucion
dentro de una misma base. Esa decision elimina de raiz el riesgo de que los datos de una
IPS sean visibles para otra, a cambio de un costo mensual por despliegue.

No se construye un servidor de aplicacion propio. La interfaz se publica como sitio
estatico y conversa directamente con la base de datos.

El reloj de la base de datos es la unica fuente de fecha y hora para movimientos y
bitacora. La hora del equipo cliente nunca se usa para decidir ni para registrar.

## Pila tecnologica

| Capa | Tecnologia | Razon de la eleccion |
|---|---|---|
| Codigo | GitHub, repositorio privado | Historial de cambios y origen del despliegue automatico |
| Interfaz | React 18, Vite 5, TypeScript | Estandar maduro; sin framework de servidor porque no hay servidor |
| Enrutamiento | React Router 6 | Navegacion entre modulos |
| Estado de servidor | TanStack Query 5 | Cache y revalidacion sin estado global artificial |
| Estilos | Tailwind CSS con tokens de marca | Rapidez de construccion sobre un sistema visual ya definido |
| Componentes | shadcn/ui reescrito con los tokens | Copia el codigo al proyecto, por lo que es reescribible |
| Iconos | Lucide | Trazo de dos unidades sobre reticula de veinticuatro, que corresponde al manual de identidad |
| Base de datos | PostgreSQL en Supabase | Relacional, con secuencias transaccionales y funciones del lado del servidor |
| Autenticacion | Supabase Auth | El sistema no implementa su propio mecanismo de credenciales |
| Publicacion | Cloudflare Pages | Despliegue automatico desde GitHub, sin la restriccion de uso no comercial de otras plataformas |
| Documentos | Composicion en el navegador con hoja de estilos de impresion | El usuario imprime o guarda en PDF sin generacion en servidor |
| Pruebas | Vitest y pruebas SQL | Las reglas se prueban donde viven, que es la base de datos |

## Por que no hay servidor propio

Con doscientas referencias y cincuenta movimientos mensuales, un servidor de aplicacion
anadiria una pieza que mantener, desplegar y vigilar sin resolver ningun problema real. La
contrapartida es que las reglas de negocio no pueden vivir en la interfaz, y por eso viven
dentro de la base de datos. Ver `05_seguridad_y_reglas_en_la_base.md`.

## Estructura del repositorio

```
medirix-soft/
  CLAUDE.md
  .env.ejemplo
  package.json
  index.html
  src/
    paginas/           una carpeta por modulo
    componentes/       biblioteca de interfaz
    estilos/           tokens.css, tailwind.css, impresion.css
    dominio/           funciones puras de calculo y clasificacion
    api/               cliente tipado que invoca funciones de base de datos
    documentos/        plantillas de los documentos impresos
    main.tsx
  supabase/
    migrations/        archivos SQL numerados y versionados (nombre en ingles impuesto por la herramienta)
    funciones/         funciones de base de datos, una por operacion
    politicas/         politicas de seguridad a nivel de fila
    semillas/          datos iniciales y de prueba
    pruebas/           pruebas SQL de reglas y politicas
  docs/
  diseno/
```

La carpeta `src/dominio` contiene funciones puras que la interfaz usa para clasificar y
mostrar, por ejemplo el calculo del semaforo. No contiene reglas que protejan el
inventario: esas viven en `supabase/funciones`.

## Transaccionalidad

Las siguientes operaciones son atomicas y fallan completas o no ocurren. Cada una es una
funcion de base de datos:

- Grabar una recepcion: asignar consecutivo, escribir cabecera, escribir lineas, escribir
  los movimientos de kardex.
- Confirmar una salida: crear el acta de entrega con consecutivo, escribir el detalle,
  registrar los movimientos de salida, actualizar el estado de la solicitud.
- Confirmar un traslado: escribir los dos movimientos por linea, salida del origen y
  entrada al destino.
- Aprobar una baja o un ajuste: registrar la decision, generar el movimiento y liberar el
  bloqueo del lote.
- Grabar una toma de inventario: cerrar la toma y generar los movimientos de ajuste que
  igualan la existencia real.
- Anular un documento: crear el documento de anulacion y los movimientos de reversion.

## Consecutivos

Cada tipo de documento tiene su propia secuencia de PostgreSQL. El consecutivo se genera
dentro de la transaccion de grabado, con restriccion de unicidad en la tabla. Nunca se
calcula leyendo el maximo existente, porque dos usuarios simultaneos obtendrian el mismo
numero.

## Costos de operacion

Para desarrollo y demostracion, las capas gratuitas de los proveedores son suficientes.

Para operacion real con un cliente que paga, la base de datos debe estar en plan de pago,
porque la capa gratuita suspende el proyecto tras una semana de inactividad y no garantiza
respaldos. Con cincuenta movimientos mensuales habra semanas sin uso y esa suspension
ocurrira. El costo aproximado es de veinticinco dolares mensuales por despliegue.

La capa gratuita de la plataforma de publicacion si es suficiente para operacion, pero sus
terminos deben verificarse antes del primer cliente que pague.

## Riesgos tecnicos conocidos

1. La clave publica de la base de datos es visible en el codigo de la pagina. Toda la
   seguridad descansa en las politicas de seguridad a nivel de fila. Una politica mal
   escrita expone o corrompe datos. Por eso se prueban una por una.
2. Las funciones de base de datos se escriben en el lenguaje de PostgreSQL, que es una
   tecnologia adicional a TypeScript. Es el costo de no tener servidor propio.
3. La suspension por inactividad de la capa gratuita afecta la demostracion si pasa una
   semana sin uso. Se mitiga con el plan de pago o con una consulta programada.
4. Al alojar los datos fuera de la institucion, el propietario del producto pasa a ser
   encargado del tratamiento de los datos personales que el sistema contenga. Se mitigo
   reduciendo el maestro de proveedores a datos comerciales, pero subsisten los datos de
   los usuarios del sistema. Requiere clausula contractual con cada cliente.
