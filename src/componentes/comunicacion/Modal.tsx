import type { ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';

// Ventana modal. El comportamiento accesible -atrapar el foco dentro de la ventana, cerrar con
// Escape, devolver el foco al control que la abrio, marcar el fondo como inerte y anunciar
// titulo y descripcion a los lectores de pantalla- lo aporta @radix-ui/react-dialog. La
// apariencia es 100% propia, con las clases .modal de aplicacion.css calcadas de la maqueta;
// ningun estilo de la libreria se usa. Es el unico lugar, junto con las pestanas, donde se
// acepto una dependencia externa, porque reescribir ese comportamiento a mano es fragil
// (docs/06). Es un componente controlado: la pantalla decide cuando esta abierto.

interface Props {
  abierto: boolean;
  alCambiar: (abierto: boolean) => void;
  titulo: string;
  // Icono opcional junto al titulo.
  icono?: ReactNode;
  // Descripcion accesible opcional, bajo el titulo. Ayuda a lectores de pantalla.
  descripcion?: string;
  children: ReactNode;
  // Pie con los botones de accion (por ejemplo Cancelar / Guardar). Opcional.
  pie?: ReactNode;
}

export default function Modal({
  abierto,
  alCambiar,
  titulo,
  icono,
  descripcion,
  children,
  pie,
}: Props) {
  return (
    <Dialog.Root open={abierto} onOpenChange={alCambiar}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-fondo" />
        <Dialog.Content className="modal modal-centrado">
          <div className="modal-h">
            {icono}
            <Dialog.Title asChild>
              <h2>{titulo}</h2>
            </Dialog.Title>
          </div>
          <div className="modal-b">
            {descripcion ? (
              <Dialog.Description className="hint" style={{ marginBottom: 12 }}>
                {descripcion}
              </Dialog.Description>
            ) : null}
            {children}
          </div>
          {pie ? <div className="modal-f">{pie}</div> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
