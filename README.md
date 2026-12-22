# MEDIRIX Soft

Plataforma web de gestion de medicamentos, dispositivos medicos, insumos y reactivos de
diagnostico in vitro para IPS colombianas. Cada institucion cliente recibe un despliegue
independiente, con su propia base de datos y su propia direccion web, construido desde este
mismo repositorio.

Este repositorio es una copia de revision del codigo. No contiene credenciales ni datos de
ninguna institucion: para ejecutarlo hace falta un proyecto propio de Supabase.

## Arquitectura en una frase

La interfaz es un sitio estatico (React 18, Vite 5, TypeScript, TanStack Query, Tailwind) que
conversa directamente con PostgreSQL en Supabase. No hay servidor de aplicacion propio, de modo
que todas las reglas de negocio se imponen dentro de la base: seguridad a nivel de fila,
funciones `security definer` que validan y graban cada operacion en una sola transaccion, y
restricciones de verificacion en las tablas. La interfaz repite las validaciones solo como
comodidad para el operario.

## Donde esta cada cosa

| Ruta | Contenido |
|---|---|
| `src/` | Interfaz: paginas, componentes, acceso a datos (`src/api`) y documentos impresos |
| `supabase/migrations/` | Esquema completo: tablas, vistas, tipos, indices y restricciones |
| `supabase/funciones/` | Funciones de negocio reaplicables (recepcion, salidas, traslados, bajas, toma) |
| `supabase/politicas/` | Seguridad a nivel de fila y privilegios por rol |
| `supabase/semillas/` | Datos iniciales (unidades, permisos, parametros) y datos ficticios de prueba |
| `scripts/` | Guiones de base de datos (`bd:*`) y guardianes estaticos de `npm run verificar` |
| `docs/` | Documentacion tecnica: modelo de datos, reglas de negocio, seguridad, modulos |
| `diseno/` | Tokens del sistema de diseno y la maqueta aprobada en HTML estatico |

Lectura recomendada para entender el sistema: `docs/00_vision_y_alcance.md`,
`docs/02_modelo_de_datos.md`, `docs/03_reglas_de_negocio.md` y
`docs/05_seguridad_y_reglas_en_la_base.md`. La maqueta se recorre abriendo
`diseno/maqueta/index.html` en el navegador, sin instalar nada.

## Puesta en marcha

Requisitos: Node.js 20 o superior (la version usada esta en `.node-version`) y un proyecto de
Supabase de desarrollo.

1. `npm install`
2. Copie `.env.ejemplo` como `.env` y escriba la direccion y la clave publica de su proyecto.
   Las pruebas de interfaz necesitan que esas dos variables existan, aunque no se conectan a la
   base; para solo correr las pruebas bastan valores ficticios.
3. `npm run verificar` comprueba tipos, formato, guardianes y pruebas de interfaz. No necesita
   conexion a la base.
4. En `supabase/conexion.json` y `supabase/bases-desarrollo.json` reemplace `SU-REF-DE-PROYECTO`
   y `SU-REGION` por los de su proyecto. Los guiones destructivos se niegan a operar contra un
   proyecto que no figure en `bases-desarrollo.json`.
5. Construya la base. ADVERTENCIA: `bd:reiniciar` borra la base de datos completa del proyecto
   configurado; se usa aqui porque el proyecto es nuevo y esta vacio. Los guiones piden la
   contrasena de la base por teclado. Corra cada comando y continue solo si termino sin error:

       npm run bd:reiniciar -- --confirmar
       npm run bd:aplicar-seguridad
       npm run bd:usuarios-dev -- --confirmar
       npm run bd:probar-sql

   Antes de `bd:usuarios-dev`, cree a mano en el panel de Supabase (Authentication, Users) las
   cuentas listadas en `docs/11_despliegue_y_operacion.md`, seccion «Usuarios de prueba».
6. `npm run dev` levanta la interfaz en `http://localhost:5173`. Opcionalmente,
   `npm run bd:demo` carga movimientos de demostracion.

El detalle de cada comando esta en `docs/11_despliegue_y_operacion.md`.
