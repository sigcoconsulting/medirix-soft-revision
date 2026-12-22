import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import RutaProtegida from './rutas/RutaProtegida';
import Aplicacion from './componentes/estructura/Aplicacion';
import Ingreso from './paginas/acceso/Ingreso';
import Tablero from './paginas/tablero/Tablero';
import Usuarios from './paginas/usuarios/Usuarios';
import Configuracion from './paginas/configuracion/Configuracion';
import Maestros from './paginas/maestros/Maestros';
import Ordenes from './paginas/ordenes/Ordenes';
import Recepcion from './paginas/recepcion/Recepcion';
import Kardex from './paginas/kardex/Kardex';
import Salidas from './paginas/salidas/Salidas';
import Traslados from './paginas/traslados/Traslados';
import Cuarentena from './paginas/cuarentena/Cuarentena';
import BajasAjustes from './paginas/bajas/BajasAjustes';
import Aprobaciones from './paginas/aprobaciones/Aprobaciones';
import TomaInventario from './paginas/inventario/TomaInventario';
import Respaldo from './paginas/respaldo/Respaldo';
import Marcador from './paginas/Marcador';
import { NAVEGACION } from './dominio/navegacion';

// Catalogo de componentes: pantalla interna, solo en desarrollo. La carga diferida con import()
// dinamico, condicionada a import.meta.env.DEV, hace que el empaquetado de produccion no incluya
// ni la pantalla ni su codigo. En produccion vale null y la ruta no se registra.
const Catalogo = import.meta.env.DEV
  ? lazy(() => import('./paginas/catalogo/Catalogo'))
  : null;

// Rutas de la aplicacion. /ingreso es publica; todo lo demas pasa por RutaProtegida, que
// decide segun el estado de la sesion, y se dibuja dentro del armazon Aplicacion. Las dos
// pantallas del Paso 5 son el tablero (raiz) y usuarios; el Paso 7 suma configuracion
// institucional. Los demas modulos muestran una pagina provisional hasta su paso del plan.
// Las rutas provisionales salen del modelo de navegacion para no repetir la lista.
const RUTAS_PROVISIONALES = NAVEGACION.flatMap((g) => g.modulos)
  .map((m) => m.ruta)
  .filter(
    (ruta) =>
      ruta !== '/' &&
      ruta !== '/usuarios' &&
      ruta !== '/configuracion' &&
      ruta !== '/maestros' &&
      ruta !== '/ordenes' &&
      ruta !== '/recepcion' &&
      ruta !== '/kardex' &&
      ruta !== '/salidas' &&
      ruta !== '/traslados' &&
      ruta !== '/cuarentena' &&
      ruta !== '/bajas' &&
      ruta !== '/aprobaciones' &&
      ruta !== '/inventario' &&
      ruta !== '/exportar',
  );

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/ingreso" element={<Ingreso />} />
        <Route element={<RutaProtegida />}>
          <Route element={<Aplicacion />}>
            <Route path="/" element={<Tablero />} />
            <Route path="/usuarios" element={<Usuarios />} />
            <Route path="/configuracion" element={<Configuracion />} />
            <Route path="/maestros" element={<Maestros />} />
            <Route path="/ordenes" element={<Ordenes />} />
            <Route path="/recepcion" element={<Recepcion />} />
            <Route path="/kardex" element={<Kardex />} />
            <Route path="/salidas" element={<Salidas />} />
            <Route path="/traslados" element={<Traslados />} />
            <Route path="/cuarentena" element={<Cuarentena />} />
            <Route path="/bajas" element={<BajasAjustes />} />
            {/* La bandeja se enruta para TODO usuario autenticado a proposito: quien no tiene
                solicitudes/decidir no la ve en el menu y, si escribe la ruta a mano, la propia
                pantalla le muestra el aviso de acceso no permitido sin disparar ninguna consulta
                (decision D12). La barrera real sigue siendo MDPER en la base. */}
            <Route path="/aprobaciones" element={<Aprobaciones />} />
            {/* Toma de inventario fisico (Paso 15, M10). Se enruta para todo usuario autenticado,
                igual que la bandeja de aprobaciones: la pantalla ofrece la captura del conteo a
                quien tiene toma_inventario/crear y los controles de iniciar, cancelar y grabar solo
                a quien tiene toma_inventario/cerrar (decision D5, asunto P6). Quien no tiene
                ninguno de los dos no ve la entrada en el menu, y la barrera real son MDPER en las
                cinco funciones de la base y la politica de lectura por almacen asignado. */}
            <Route path="/inventario" element={<TomaInventario />} />
            {/* Exportar datos (Paso 17B, M11). Se enruta para todo usuario autenticado: quien no tiene
                exportacion/ejecutar no ve la entrada en el menu y, si escribe la ruta, la pantalla le
                explica a quien pedir la copia sin ofrecerle el boton. La barrera es MDPER en la base. */}
            <Route path="/exportar" element={<Respaldo />} />
            {Catalogo && (
              <Route
                path="/catalogo"
                element={
                  <Suspense
                    fallback={<div className="placeholder">Cargando el catálogo…</div>}
                  >
                    <Catalogo />
                  </Suspense>
                }
              />
            )}
            {RUTAS_PROVISIONALES.map((ruta) => (
              <Route key={ruta} path={ruta} element={<Marcador />} />
            ))}
            <Route path="*" element={<Marcador />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
