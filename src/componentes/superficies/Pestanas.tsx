import type { ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';

// Pestanas. El comportamiento accesible -navegacion con flechas del teclado, foco, roles aria,
// asociacion entre pestana y panel- lo aporta @radix-ui/react-tabs. La apariencia es 100%
// propia, con las clases .pestana de aplicacion.css; ningun estilo de la libreria se usa. Es,
// junto con el modal, el unico lugar donde se acepto una dependencia externa, porque reescribir
// ese comportamiento a mano es fragil (docs/06).
//
// Cada pestana declara su valor, su etiqueta y su contenido. Es un componente controlado o no
// controlado segun se pase `valor`/`alCambiar` o solo `valorInicial`.

export interface DefinicionPestana {
  valor: string;
  etiqueta: string;
  contenido: ReactNode;
}

interface Props {
  pestanas: DefinicionPestana[];
  valorInicial?: string;
  valor?: string;
  alCambiar?: (valor: string) => void;
}

export default function Pestanas({ pestanas, valorInicial, valor, alCambiar }: Props) {
  const porDefecto = valorInicial ?? pestanas[0]?.valor;
  return (
    <Tabs.Root
      defaultValue={valor === undefined ? porDefecto : undefined}
      value={valor}
      onValueChange={alCambiar}
    >
      <Tabs.List className="pestanas-lista">
        {pestanas.map((p) => (
          <Tabs.Trigger key={p.valor} value={p.valor} className="pestana">
            {p.etiqueta}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      {pestanas.map((p) => (
        <Tabs.Content key={p.valor} value={p.valor} className="pestana-panel">
          {p.contenido}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}
