import { NavLink } from 'react-router-dom';
import logo from '../../assets/medirix-negativo.svg';
import { NAVEGACION } from '../../dominio/navegacion';
import { useSesion } from '../../contexto/SesionContexto';

// Menu lateral: los tres grupos de modulos del sistema. El modulo activo se resalta segun
// la ruta actual (NavLink marca la clase "on"). La barra muestra cada modulo segun lo que
// el usuario puede hacer: los marcados solo-super se reservan al superadministrador; los
// demas aparecen cuando el usuario tiene al menos uno de sus permisos en la matriz, y los
// que no declaran permisos (el Tablero) se muestran siempre. Que un usuario pueda o no
// ejecutar una accion dentro de cada pantalla lo deciden las politicas de la base; ocultar
// un modulo del menu es coherencia visual con la matriz, no la barrera real.
export default function BarraLateral() {
  const { perfil, tienePermiso } = useSesion();
  const esSuper = perfil?.esSuperadministrador ?? false;

  // Decide si una entrada del menu se muestra al usuario actual. El superadministrador lo ve
  // todo. Un modulo solo-super se oculta a los demas. Un modulo con lista de permisos aparece
  // si el usuario tiene al menos uno concedido. Sin lista de permisos y sin solo-super, es
  // visible para cualquier usuario autenticado.
  function visible(modulo: (typeof NAVEGACION)[number]['modulos'][number]): boolean {
    if (esSuper) return true;
    if (modulo.soloSuper) return false;
    if (!modulo.permisos) return true;
    return modulo.permisos.some((p) => tienePermiso(p.modulo, p.accion));
  }

  return (
    <aside className="sidebar">
      <div className="sb-logo">
        <img src={logo} alt="MEDIRIX Soft" />
      </div>

      {NAVEGACION.map((grupo) => {
        const modulos = grupo.modulos.filter(visible);
        if (modulos.length === 0) return null;
        return (
          <div key={grupo.titulo}>
            <div className="sb-sec">{grupo.titulo}</div>
            {modulos.map((modulo) => {
              const Icono = modulo.icono;
              return (
                <NavLink
                  key={modulo.ruta}
                  to={modulo.ruta}
                  end={modulo.ruta === '/'}
                  className={({ isActive }) => (isActive ? 'sb-item on' : 'sb-item')}
                >
                  <Icono />
                  <span>{modulo.etiqueta}</span>
                </NavLink>
              );
            })}
          </div>
        );
      })}

      <div className="sb-foot">
        MEDIRIX Soft v1.0 (MVP)
        <br />
        {window.location.hostname}
        <br />
        Despliegue exclusivo del cliente
      </div>
    </aside>
  );
}
