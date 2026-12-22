import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { obtenerActaEntrega } from '../../api/salida';
import { obtenerConfiguracion, obtenerContenidoLogotipo } from '../../api/configuracion';
import ActaEntregaImpresa from '../../documentos/ActaEntregaImpresa';
import { esperarFuentesDelDocumento } from '../../documentos/esperarFuentes';
import {
  activarModoImpresion,
  desactivarModoImpresion,
} from '../../documentos/modoImpresion';

// Monta el acta de entrega fuera del armazon de la aplicacion -un portal al body- y dispara el
// dialogo de impresion del navegador. Replica el patron probado del disparador de la recepcion
// (DisparadorImpresionActa), incluida la espera de caras tipograficas y la proteccion contra
// doble impresion en StrictMode. El porque completo de cada guardia esta en ese archivo y en
// src/documentos/esperarFuentes.ts.

export default function DisparadorImpresionActaEntrega({
  consecutivo,
  alTerminar,
}: {
  consecutivo: string;
  alTerminar: () => void;
}) {
  const detalle = useQuery({
    queryKey: ['acta-entrega', consecutivo],
    queryFn: () => obtenerActaEntrega(consecutivo),
  });
  const config = useQuery({
    queryKey: ['configuracion'],
    queryFn: obtenerConfiguracion,
  });
  const logoId = config.data?.logotipo_version_id ?? null;
  const logo = useQuery({
    queryKey: ['logotipo', logoId],
    queryFn: () => obtenerContenidoLogotipo(logoId as number),
    enabled: logoId != null,
  });

  const logoPendiente = logoId != null && !logo.isSuccess && !logo.isError;
  const listo = detalle.isSuccess && config.isSuccess && !logoPendiente;
  const yaImprimio = useRef(false);

  useEffect(() => {
    if (!listo || yaImprimio.current) {
      return;
    }
    if (!detalle.data) {
      alTerminar();
      return;
    }
    // Dos marcas y no una: la clase del cuerpo oculta el armazon, y el atributo del elemento
    // raiz nombra la pagina con nombre de este documento para que html, body y el contenedor
    // del portal queden en el MISMO contexto de pagina. El porque esta en
    // src/documentos/modoImpresion.ts y junto a las reglas de src/estilos/impresion.css.
    activarModoImpresion('entrega');
    const limpiar = () => {
      desactivarModoImpresion();
      window.removeEventListener('afterprint', limpiar);
      alTerminar();
    };
    window.addEventListener('afterprint', limpiar);
    let cancelado = false;
    const temporizador = window.setTimeout(() => {
      void esperarFuentesDelDocumento().then(() => {
        if (cancelado) {
          return;
        }
        yaImprimio.current = true;
        window.print();
      });
    }, 60);
    return () => {
      cancelado = true;
      window.clearTimeout(temporizador);
      window.removeEventListener('afterprint', limpiar);
      desactivarModoImpresion();
    };
  }, [listo, detalle.data, alTerminar]);

  if (!listo || !detalle.data) {
    return null;
  }
  const logoDataUrl = logo.data
    ? `data:${logo.data.tipo_mime};base64,${logo.data.contenido}`
    : null;
  return createPortal(
    <div className="documento-impresion">
      <ActaEntregaImpresa
        acta={detalle.data}
        configuracion={config.data ?? null}
        logoDataUrl={logoDataUrl}
      />
    </div>,
    document.body,
  );
}
