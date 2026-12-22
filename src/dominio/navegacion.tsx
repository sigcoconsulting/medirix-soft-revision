import type { ComponentType } from 'react';
import {
  IconoTablero,
  IconoOrdenes,
  IconoRecepcion,
  IconoKardex,
  IconoSalidas,
  IconoTraslados,
  IconoAprobaciones,
  IconoCuarentena,
  IconoBajas,
  IconoMaestros,
  IconoUsuarios,
  IconoConfiguracion,
  IconoExportar,
} from '../componentes/Iconos';

// Modelo de navegacion del sistema: los tres grupos del menu lateral y sus modulos, en el
// orden de la maqueta (diseno/maqueta/20_usuarios.html). Cada entrada conoce su ruta, su
// icono y el grupo al que pertenece; de aqui salen tanto el menu lateral como las migas de
// pan de la barra superior. Las rutas de los modulos aun por construir apuntan a paginas
// provisionales en el Paso 5.

export interface ModuloNav {
  etiqueta: string;
  ruta: string;
  icono: ComponentType<{ className?: string }>;
  // Solo visible para el superadministrador. Usuarios y permisos y Configuracion reservan al
  // superadministrador toda escritura (numeral 24 y politicas de las tablas usuario, permiso,
  // parametro y configuracion_institucion). Abrir un modulo que solo muestra valores que el
  // usuario no puede cambiar es el mismo defecto repetido; por eso se ocultan del menu. Si mas
  // adelante algun rol necesita consultarlos, se le abre de forma deliberada. Ocultarlos es
  // coherencia visual con esa reserva, nunca la barrera: esa sigue viviendo en la base.
  soloSuper?: boolean;
  // Permisos que habilitan la entrada en el menu. El modulo aparece si el usuario tiene AL
  // MENOS UNO de estos permisos concedidos en la matriz (tabla permiso). Si la lista esta
  // ausente, el modulo es visible para cualquier usuario autenticado (caso del Tablero de
  // control, que es la pantalla de inicio y no una facultad). El superadministrador los ve
  // todos. Ocultar un modulo del menu es coherencia visual con la matriz, nunca la barrera
  // real: esa la imponen las politicas de la base al leer y escribir cada tabla.
  permisos?: Array<{ modulo: string; accion: string }>;
}

export interface GrupoNav {
  titulo: string;
  modulos: ModuloNav[];
}

export const NAVEGACION: GrupoNav[] = [
  {
    titulo: 'Operación',
    modulos: [
      // El Tablero no lleva permisos: es la pantalla de inicio, visible para todo usuario.
      { etiqueta: 'Tablero de control', ruta: '/', icono: IconoTablero },
      {
        etiqueta: 'Órdenes de pedido',
        ruta: '/ordenes',
        icono: IconoOrdenes,
        permisos: [
          { modulo: 'ordenes', accion: 'crear' },
          { modulo: 'ordenes', accion: 'consultar' },
        ],
      },
      {
        etiqueta: 'Recepción',
        ruta: '/recepcion',
        icono: IconoRecepcion,
        permisos: [
          { modulo: 'recepcion', accion: 'crear' },
          { modulo: 'recepcion', accion: 'consultar' },
        ],
      },
      {
        etiqueta: 'Kardex',
        ruta: '/kardex',
        icono: IconoKardex,
        permisos: [{ modulo: 'kardex', accion: 'consultar' }],
      },
      {
        etiqueta: 'Salidas y entregas',
        ruta: '/salidas',
        icono: IconoSalidas,
        permisos: [
          { modulo: 'salidas', accion: 'crear' },
          { modulo: 'salidas', accion: 'consultar' },
        ],
      },
      {
        etiqueta: 'Traslados',
        ruta: '/traslados',
        icono: IconoTraslados,
        permisos: [
          { modulo: 'traslados', accion: 'crear' },
          { modulo: 'traslados', accion: 'consultar' },
        ],
      },
    ],
  },
  {
    titulo: 'Control',
    modulos: [
      {
        etiqueta: 'Aprobaciones',
        ruta: '/aprobaciones',
        icono: IconoAprobaciones,
        permisos: [{ modulo: 'solicitudes', accion: 'decidir' }],
      },
      {
        // NOTA DE IMPLEMENTACION. 2026-11-16. Paso 13 (M08). La entrada se abre a cuatro permisos y
        // no solo a cuarentena/liberar. Razon: desde este paso la pantalla de cuarentena no es solo
        // la del que libera. Quien tiene solicitudes/crear SOLICITA la liberacion (que es el tramite
        // normal), quien tiene solicitudes/decidir la aprueba o la rechaza, quien tiene
        // cuarentena/devolver devuelve al proveedor, y quien tiene cuarentena/liberar conserva el
        // camino directo. Dejar la entrada reservada al que libera habria ocultado la pantalla
        // justamente a quien debe iniciar el tramite. Ocultar o mostrar el menu es coherencia visual
        // con la matriz, nunca la barrera: esa la imponen las politicas y las funciones de la base.
        etiqueta: 'Cuarentena',
        ruta: '/cuarentena',
        icono: IconoCuarentena,
        permisos: [
          { modulo: 'cuarentena', accion: 'liberar' },
          { modulo: 'cuarentena', accion: 'devolver' },
          { modulo: 'solicitudes', accion: 'crear' },
          { modulo: 'solicitudes', accion: 'decidir' },
        ],
      },
      {
        etiqueta: 'Bajas y ajustes',
        ruta: '/bajas',
        icono: IconoBajas,
        permisos: [{ modulo: 'solicitudes', accion: 'crear' }],
      },
      {
        // NOTA DE IMPLEMENTACION. 2026-11-18. Paso 15 (M10). La entrada se abre a las DOS
        // facultades del modulo y no solo a 'crear'. Desde la decision D5 (asunto P6) capturar el
        // conteo y cerrar la toma son acciones distintas, y un rol que tuviera unicamente
        // toma_inventario/cerrar -que la institucion puede configurar asi en la matriz editable- no
        // veria la pantalla donde debe grabar. Mostrar u ocultar el menu es coherencia visual con la
        // matriz, nunca la barrera: esa la imponen las funciones de la base con MDPER.
        etiqueta: 'Inventario físico',
        ruta: '/inventario',
        icono: IconoAprobaciones,
        permisos: [
          { modulo: 'toma_inventario', accion: 'crear' },
          { modulo: 'toma_inventario', accion: 'cerrar' },
        ],
      },
    ],
  },
  {
    titulo: 'Administración',
    modulos: [
      {
        etiqueta: 'Maestros',
        ruta: '/maestros',
        icono: IconoMaestros,
        permisos: [
          { modulo: 'maestros', accion: 'consultar' },
          { modulo: 'maestros', accion: 'editar' },
        ],
      },
      {
        etiqueta: 'Usuarios y permisos',
        ruta: '/usuarios',
        icono: IconoUsuarios,
        soloSuper: true,
      },
      {
        etiqueta: 'Configuración',
        ruta: '/configuracion',
        icono: IconoConfiguracion,
        soloSuper: true,
      },
      {
        etiqueta: 'Exportar datos',
        ruta: '/exportar',
        icono: IconoExportar,
        permisos: [{ modulo: 'exportacion', accion: 'ejecutar' }],
      },
    ],
  },
];

// Busca el grupo y la etiqueta de una ruta para componer las migas de pan. Devuelve null
// cuando la ruta no pertenece a ningun modulo del menu.
export function ubicarRuta(ruta: string): { grupo: string; etiqueta: string } | null {
  for (const grupo of NAVEGACION) {
    const modulo = grupo.modulos.find((m) => m.ruta === ruta);
    if (modulo) {
      return { grupo: grupo.titulo, etiqueta: modulo.etiqueta };
    }
  }
  return null;
}
