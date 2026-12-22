// Iconos de linea del sistema, transcritos de la maqueta (diseno/maqueta). Son SVG en
// linea, sin ningun recurso externo ni CDN (CLAUDE.md, numeral 8). El trazo, el grosor y
// los remates los fija la hoja de estilos (src/estilos/aplicacion.css); aqui solo va la
// geometria. Cada icono hereda el color del texto con stroke: currentColor.

type Props = { className?: string };

const base = 'http://www.w3.org/2000/svg';

function Svg({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <svg xmlns={base} viewBox="0 0 24 24" className={className} aria-hidden="true">
      {children}
    </svg>
  );
}

export const IconoTablero = (p: Props) => (
  <Svg className={p.className}>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </Svg>
);

export const IconoOrdenes = (p: Props) => (
  <Svg className={p.className}>
    <path d="M9 3h6a1 1 0 0 1 1 1v1H8V4a1 1 0 0 1 1-1z" />
    <path d="M16 5h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2" />
    <path d="M9 11h6M9 15h4" />
  </Svg>
);

export const IconoRecepcion = (p: Props) => (
  <Svg className={p.className}>
    <path d="M3 13h4l1.5 3h7L17 13h4" />
    <path d="M5.4 5.6 3 13v5a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1v-5l-2.4-7.4A1 1 0 0 0 16.7 5H7.3a1 1 0 0 0-.9.6z" />
  </Svg>
);

export const IconoKardex = (p: Props) => (
  <Svg className={p.className}>
    <path d="M12 3 3 8l9 5 9-5-9-5z" />
    <path d="M3 13l9 5 9-5" />
  </Svg>
);

export const IconoSalidas = (p: Props) => (
  <Svg className={p.className}>
    <path d="M21 15v4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-4" />
    <path d="M8 8l4-4 4 4" />
    <path d="M12 4v12" />
  </Svg>
);

export const IconoTraslados = (p: Props) => (
  <Svg className={p.className}>
    <path d="M7 4 3 8l4 4" />
    <path d="M3 8h13" />
    <path d="M17 20l4-4-4-4" />
    <path d="M21 16H8" />
  </Svg>
);

export const IconoAprobaciones = (p: Props) => (
  <Svg className={p.className}>
    <path d="M9 3h6a1 1 0 0 1 1 1v1H8V4a1 1 0 0 1 1-1z" />
    <path d="M16 5h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2" />
    <path d="M8.5 13l2.2 2.2L15.5 10" />
  </Svg>
);

export const IconoCuarentena = (p: Props) => (
  <Svg className={p.className}>
    <path d="M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z" />
    <path d="M12 9v3.5M12 16h.01" />
  </Svg>
);

export const IconoBajas = (p: Props) => (
  <Svg className={p.className}>
    <path d="M12 4 2.5 20h19L12 4z" />
    <path d="M12 10v4M12 17h.01" />
  </Svg>
);

export const IconoMaestros = (p: Props) => (
  <Svg className={p.className}>
    <ellipse cx="12" cy="5.5" rx="8" ry="3" />
    <path d="M4 5.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
    <path d="M4 11.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
  </Svg>
);

export const IconoUsuarios = (p: Props) => (
  <Svg className={p.className}>
    <circle cx="9" cy="8" r="3.2" />
    <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
    <path d="M16 5.3a3.2 3.2 0 0 1 0 5.6M17.5 14.6A5.5 5.5 0 0 1 20.5 20" />
  </Svg>
);

export const IconoConfiguracion = (p: Props) => (
  <Svg className={p.className}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 2.5v2.4M12 19.1v2.4M4.3 6.8l2 1.2M17.7 15.9l2 1.2M4.3 17.1l2-1.2M17.7 8.1l2-1.2" />
  </Svg>
);

export const IconoExportar = (p: Props) => (
  <Svg className={p.className}>
    <path d="M12 4v11" />
    <path d="M7.5 11 12 15.5 16.5 11" />
    <path d="M4 20h16" />
  </Svg>
);

export const IconoAlmacen = (p: Props) => (
  <Svg className={p.className}>
    <path d="M3 10.5 12 4l9 6.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-9.5z" />
    <path d="M8 21v-7h8v7" />
  </Svg>
);

export const IconoSalir = (p: Props) => (
  <Svg className={p.className}>
    <path d="M15 4h3a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-3" />
    <path d="M10 17l-5-5 5-5" />
    <path d="M5 12h12" />
  </Svg>
);

export const IconoMas = (p: Props) => (
  <Svg className={p.className}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const IconoOjo = (p: Props) => (
  <Svg className={p.className}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);

export const IconoSi = (p: Props) => (
  <Svg className={p.className}>
    <path d="M4 12.5 9 17.5 20 6.5" />
  </Svg>
);

export const IconoNo = (p: Props) => (
  <Svg className={p.className}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);

export const IconoInfo = (p: Props) => (
  <Svg className={p.className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 11v5M12 8h.01" />
  </Svg>
);

export const IconoCandado = (p: Props) => (
  <Svg className={p.className}>
    <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </Svg>
);

export const IconoDocumento = (p: Props) => (
  <Svg className={p.className}>
    <path d="M14 3H7a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7l-4-4z" />
    <path d="M14 3v4h4" />
    <path d="M9 13h6M9 17h4" />
  </Svg>
);

export const IconoVencidos = (p: Props) => (
  <Svg className={p.className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M5.6 5.6l12.8 12.8" />
  </Svg>
);

// Reloj. Lo usa el indicador de tiempo transcurrido entre la orden de pedido y el acta de
// recepcion (maqueta 04_recepcion_listado). No se dibuja en la barra superior: alli el reloj
// del servidor se muestra como texto.
export const IconoReloj = (p: Props) => (
  <Svg className={p.className}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5.2l3.2 2" />
  </Svg>
);

export const IconoActa = (p: Props) => (
  <Svg className={p.className}>
    <path d="M7 9V3h10v6" />
    <rect x="3" y="9" width="18" height="7" rx="1" />
    <path d="M7 14h10v7H7z" />
  </Svg>
);
