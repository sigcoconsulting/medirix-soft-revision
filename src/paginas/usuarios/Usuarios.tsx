import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSesion } from '../../contexto/SesionContexto';
import {
  listarUsuarios,
  listarMatrizPermisos,
  listarBitacora,
  fijarPermiso,
  type FilaPermiso,
  type UsuarioListado,
  type AsientoBitacora,
} from '../../api/usuarios';
import {
  ETIQUETA_ROL,
  ROLES_OPERATIVOS,
  etiquetaRol,
  type Rol,
} from '../../dominio/roles';
import {
  etiquetaModulo,
  etiquetaAccion,
  etiquetaEntidad,
  etiquetaEstado,
} from '../../dominio/etiquetas';
import { formatearFechaHora } from '../../dominio/fechas';
import {
  IconoUsuarios,
  IconoCandado,
  IconoConfiguracion,
  IconoDocumento,
  IconoMas,
  IconoSi,
  IconoNo,
  IconoInfo,
} from '../../componentes/Iconos';
import Pagina from '../../componentes/estructura/Pagina';
import Boton from '../../componentes/acciones/Boton';
import Modal from '../../componentes/comunicacion/Modal';
import Tarjeta from '../../componentes/superficies/Tarjeta';

// Pantalla de usuarios y permisos. Reproduce diseno/maqueta/20_usuarios.html. Todo lo que
// se ve sale de las politicas: un usuario sin privilegio de administracion solo se vera a
// si mismo y no vera la bitacora. El boton de crear y los de editar se muestran unicamente
// al superadministrador, pero esa es una comodidad: la barrera real son las politicas.
export default function Usuarios() {
  const { perfil, parametros } = useSesion();
  const esSuper = perfil?.esSuperadministrador ?? false;
  const [dialogoCrear, setDialogoCrear] = useState(false);

  const usuarios = useQuery({ queryKey: ['usuarios'], queryFn: listarUsuarios });
  const matriz = useQuery({
    queryKey: ['matriz-permisos'],
    queryFn: listarMatrizPermisos,
  });
  const bitacora = useQuery({
    queryKey: ['bitacora'],
    queryFn: () => listarBitacora(50),
  });

  const minutosBloqueo = parametros['minutos_bloqueo_sesion'] ?? '15';

  return (
    <Pagina
      titulo="Usuarios y permisos"
      descripcion="Permisos por módulo y por acción, aplicados mediante políticas de seguridad en la base de datos. Toda acción queda registrada en la bitácora con marca temporal del servidor."
      acciones={
        esSuper ? (
          <Boton
            variante="principal"
            icono={<IconoMas />}
            onClick={() => setDialogoCrear(true)}
          >
            Crear usuario
          </Boton>
        ) : undefined
      }
    >
      <TarjetaUsuarios estado={usuarios.status} usuarios={usuarios.data ?? []} />

      <TarjetaMatriz estado={matriz.status} filas={matriz.data ?? []} esSuper={esSuper} />

      <div className="grid" style={{ gridTemplateColumns: '1fr 1.3fr' }}>
        <TarjetaParametros minutos={minutosBloqueo} />
        <TarjetaBitacora
          estado={bitacora.status}
          asientos={bitacora.data ?? []}
          usuarios={usuarios.data ?? []}
          esSuper={esSuper}
        />
      </div>

      <DialogoCrearUsuario abierto={dialogoCrear} alCambiar={setDialogoCrear} />
    </Pagina>
  );
}

function TarjetaUsuarios({
  estado,
  usuarios,
}: {
  estado: 'pending' | 'error' | 'success';
  usuarios: UsuarioListado[];
}) {
  return (
    <Tarjeta titulo="Usuarios" icono={<IconoUsuarios />} ajustada>
      {estado === 'pending' && <div className="placeholder">Cargando usuarios…</div>}
      {estado === 'error' && (
        <div className="placeholder">No fue posible cargar la lista de usuarios.</div>
      )}
      {estado === 'success' && (
        <table>
          <thead>
            <tr>
              <th>Nombre</th>
              <th style={{ width: 230 }}>Correo de acceso</th>
              <th style={{ width: 200 }}>Rol</th>
              <th style={{ width: 170 }}>Almacenes asignados</th>
              <th style={{ width: 110 }}>Estado</th>
              <th style={{ width: 150 }}>Último ingreso</th>
            </tr>
          </thead>
          <tbody>
            {usuarios.map((u) => (
              <tr key={u.id}>
                <td className="t-strong">{u.nombre_completo}</td>
                <td className="t-mono t-sec">{u.correo}</td>
                <td>{etiquetaRol(u.rol)}</td>
                <td className="t-sec">
                  {u.almacenes.length ? u.almacenes.join(', ') : '—'}
                </td>
                <td>
                  {u.estado === 'activo' ? (
                    <span className="chip c-verde">
                      <IconoSi />
                      Activo
                    </span>
                  ) : (
                    <span className="chip c-gris">
                      <IconoNo />
                      {etiquetaEstado(u.estado)}
                    </span>
                  )}
                </td>
                <td className="t-mono t-sec">{formatearFechaHora(u.ultimo_ingreso)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Tarjeta>
  );
}

function TarjetaMatriz({
  estado,
  filas,
  esSuper,
}: {
  estado: 'pending' | 'error' | 'success';
  filas: FilaPermiso[];
  esSuper: boolean;
}) {
  const clienteConsultas = useQueryClient();
  // Escribe un cambio de permiso en la base. La politica de la tabla permiso es la barrera
  // real: solo el superadministrador puede insertar o actualizar, y si otro rol llegara aqui
  // la base rechazaria la escritura. Al terminar, invalida la matriz y la bitacora para que
  // la casilla y el nuevo asiento aparezcan sin recargar la pagina.
  const mutacion = useMutation({
    mutationFn: ({
      rol,
      modulo,
      accion,
      permitido,
    }: {
      rol: Rol;
      modulo: string;
      accion: string;
      permitido: boolean;
    }) => fijarPermiso(rol, modulo, accion, permitido),
    onSuccess: () => {
      void clienteConsultas.invalidateQueries({ queryKey: ['matriz-permisos'] });
      void clienteConsultas.invalidateQueries({ queryKey: ['bitacora'] });
    },
  });

  // Pares modulo/accion distintos, excluido el comodin del superadministrador.
  const combos = new Map<string, { modulo: string; accion: string }>();
  for (const f of filas) {
    if (f.modulo === 'todos' && f.accion === 'todas') continue;
    combos.set(`${f.modulo}/${f.accion}`, { modulo: f.modulo, accion: f.accion });
  }
  const renglones = [...combos.values()].sort((a, b) =>
    `${a.modulo}/${a.accion}`.localeCompare(`${b.modulo}/${b.accion}`),
  );

  const concedido = (rol: Rol, modulo: string, accion: string): boolean => {
    if (rol === 'superadministrador') return true;
    return filas.some(
      (f) => f.rol === rol && f.modulo === modulo && f.accion === accion && f.permitido,
    );
  };

  // Indica si la casilla de esta celda tiene una escritura en curso, para deshabilitarla.
  const enCurso = (rol: Rol, modulo: string, accion: string): boolean =>
    mutacion.isPending &&
    mutacion.variables?.rol === rol &&
    mutacion.variables?.modulo === modulo &&
    mutacion.variables?.accion === accion;

  const columnas: Rol[] = [...ROLES_OPERATIVOS, 'superadministrador'];

  return (
    <Tarjeta
      titulo="Matriz de permisos por módulo y acción"
      icono={<IconoCandado />}
      subtitulo="Aplicada en la base de datos, no solo en la pantalla"
      ajustada
    >
      {estado === 'pending' && <div className="placeholder">Cargando la matriz…</div>}
      {estado === 'error' && (
        <div className="placeholder">No fue posible cargar la matriz de permisos.</div>
      )}
      {mutacion.isError && (
        <div className="alert a-err" style={{ margin: '0 0 12px' }}>
          <IconoNo />
          <div>
            <b>No fue posible cambiar el permiso</b>
            <p>
              La base de datos rechazó la escritura. Solo el superadministrador puede
              modificar la matriz de permisos.
            </p>
          </div>
        </div>
      )}
      {estado === 'success' && (
        <table>
          <thead>
            <tr>
              <th>Acción</th>
              {columnas.map((rol) => (
                <th key={rol} className="ctr" style={{ width: 150 }}>
                  {ETIQUETA_ROL[rol]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {renglones.map(({ modulo, accion }) => (
              <tr key={`${modulo}/${accion}`}>
                <td className="t-strong">
                  {etiquetaModulo(modulo)} · {etiquetaAccion(accion)}
                </td>
                {columnas.map((rol) => {
                  const marcado = concedido(rol, modulo, accion);
                  // El superadministrador tiene comodin: su permiso no se edita. Para el
                  // resto de roles, solo el superadministrador ve una casilla editable; los
                  // demas ven la matriz en modo lectura. La barrera real es la politica.
                  if (rol === 'superadministrador' || !esSuper) {
                    return (
                      <td key={rol} className="ctr">
                        {marcado ? (
                          <span className="chip c-verde">
                            <IconoSi />
                            Sí
                          </span>
                        ) : (
                          <span className="chip c-gris">
                            <IconoNo />
                            No
                          </span>
                        )}
                      </td>
                    );
                  }
                  return (
                    <td key={rol} className="ctr">
                      <input
                        type="checkbox"
                        className="chk-permiso"
                        checked={marcado}
                        disabled={enCurso(rol, modulo, accion)}
                        onChange={(e) =>
                          mutacion.mutate({
                            rol,
                            modulo,
                            accion,
                            permitido: e.target.checked,
                          })
                        }
                        aria-label={`${etiquetaModulo(modulo)} · ${etiquetaAccion(
                          accion,
                        )} para ${ETIQUETA_ROL[rol]}`}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Tarjeta>
  );
}

function TarjetaParametros({ minutos }: { minutos: string }) {
  return (
    <Tarjeta titulo="Parámetros de seguridad" icono={<IconoConfiguracion />}>
      <div className="f">
        <label>Bloqueo de sesión por inactividad</label>
        <div className="inp ro">{minutos} minutos</div>
        <div className="hint">
          Valor actual del parámetro minutos_bloqueo_sesion. Aquí solo se consulta; se
          cambia en el módulo de Configuración, sin tocar el código.
        </div>
      </div>
      <div style={{ marginTop: 14 }}>
        <div className="alert a-inf">
          <IconoInfo />
          <div>
            <b>El sistema no almacena contraseñas</b>
            <p>
              La autenticación la provee el servicio de base de datos. MEDIRIX Soft no
              implementa su propio mecanismo de credenciales ni guarda contraseñas en
              ninguna tabla.
            </p>
          </div>
        </div>
      </div>
    </Tarjeta>
  );
}

function TarjetaBitacora({
  estado,
  asientos,
  usuarios,
  esSuper,
}: {
  estado: 'pending' | 'error' | 'success';
  asientos: AsientoBitacora[];
  usuarios: UsuarioListado[];
  esSuper: boolean;
}) {
  const nombrePorId = new Map(usuarios.map((u) => [u.id, u.correo.split('@')[0]]));

  return (
    <Tarjeta titulo="Bitácora de auditoría" icono={<IconoDocumento />} ajustada>
      {!esSuper ? (
        <div className="placeholder">
          La bitácora de auditoría es visible solo para el superadministrador.
        </div>
      ) : estado === 'pending' ? (
        <div className="placeholder">Cargando la bitácora…</div>
      ) : estado === 'error' ? (
        <div className="placeholder">No fue posible cargar la bitácora.</div>
      ) : asientos.length === 0 ? (
        <div className="placeholder">Sin asientos de auditoría registrados.</div>
      ) : (
        <table>
          <thead>
            <tr>
              <th style={{ width: 150 }}>Fecha y hora</th>
              <th style={{ width: 150 }}>Usuario</th>
              <th style={{ width: 180 }}>Acción</th>
              <th>Registro afectado</th>
            </tr>
          </thead>
          <tbody>
            {asientos.map((a) => (
              <tr key={a.id}>
                <td className="t-mono">{formatearFechaHora(a.fecha_hora)}</td>
                <td>{a.usuario_id ? (nombrePorId.get(a.usuario_id) ?? '—') : '—'}</td>
                <td>{etiquetaAccion(a.accion)}</td>
                <td className="t-sec">
                  {etiquetaEntidad(a.entidad)}
                  {a.entidad_id ? ` ${a.entidad_id}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Tarjeta>
  );
}

function DialogoCrearUsuario({
  abierto,
  alCambiar,
}: {
  abierto: boolean;
  alCambiar: (abierto: boolean) => void;
}) {
  return (
    <Modal
      abierto={abierto}
      alCambiar={alCambiar}
      titulo="Crear un usuario"
      icono={<IconoUsuarios />}
      pie={
        <Boton variante="principal" onClick={() => alCambiar(false)}>
          Entendido
        </Boton>
      }
    >
      <p>
        El alta de un usuario es un procedimiento de dos pasos que realiza el
        administrador del sistema. MEDIRIX Soft no crea cuentas de acceso desde esta
        pantalla, porque no gestiona contraseñas.
      </p>
      <ol>
        <li>
          Crear la cuenta de acceso en el servicio de autenticación del despliegue, con el
          correo institucional de la persona.
        </li>
        <li>
          Registrar el perfil de la aplicación (nombre, cargo, rol y almacenes asignados)
          enlazado a esa cuenta por su identificador.
        </li>
      </ol>
      <p style={{ marginTop: 12 }}>
        El procedimiento completo está documentado en el manual de despliegue y operación
        (docs/11).
      </p>
    </Modal>
  );
}
