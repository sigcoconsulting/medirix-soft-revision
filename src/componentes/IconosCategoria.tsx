// Iconos de las cuatro categorias de producto. A diferencia de los iconos de navegacion de
// Iconos.tsx (SVG dibujados a mano para calcar la maqueta), estos cuatro provienen de
// lucide-react, la libreria de iconos ya instalada y aprobada para este uso puntual. Lucide se
// empaqueta con la aplicacion; no se carga nada desde un CDN (CLAUDE.md, numeral 8). Se eligieron
// cuatro simbolos inequivocos y distinguibles entre si, uno por categoria.
//
// El grosor de trazo se fija en 2 para que acompanen a los iconos dibujados a mano, cuyo trazo
// la hoja global tambien fija en 2. Heredan el color del texto (color actual).

import {
  PillBottle,
  Activity,
  FlaskConical,
  Package,
  type LucideProps,
} from 'lucide-react';
import type { Categoria } from '../dominio/aplicabilidad';

// Un frasco de pastillas para el medicamento, la linea de signos vitales para el dispositivo
// medico, un matraz de laboratorio para el reactivo de diagnostico y una caja para el insumo.
export const ICONO_CATEGORIA: Record<Categoria, (p: LucideProps) => JSX.Element> = {
  medicamento: (p) => <PillBottle strokeWidth={2} {...p} />,
  dispositivo_medico: (p) => <Activity strokeWidth={2} {...p} />,
  reactivo_diagnostico: (p) => <FlaskConical strokeWidth={2} {...p} />,
  insumo: (p) => <Package strokeWidth={2} {...p} />,
};

// Rotulo legible de cada categoria, para acompanar al icono.
export const ETIQUETA_CATEGORIA: Record<Categoria, string> = {
  medicamento: 'Medicamento',
  dispositivo_medico: 'Dispositivo médico',
  reactivo_diagnostico: 'Reactivo de diagnóstico',
  insumo: 'Insumo',
};

// Dibuja el icono de una categoria. Encapsula el acceso al mapa para que las pantallas no
// dependan de la libreria de iconos directamente.
export function IconoCategoria({
  categoria,
  className,
}: {
  categoria: Categoria;
  className?: string;
}) {
  const Icono = ICONO_CATEGORIA[categoria];
  return <Icono className={className} aria-hidden="true" />;
}
