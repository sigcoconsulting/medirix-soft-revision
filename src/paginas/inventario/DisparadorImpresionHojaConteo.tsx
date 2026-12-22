import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import type { LineaToma, TomaListado } from '../../api/toma';
import { obtenerConfiguracion, obtenerContenidoLogotipo } from '../../api/configuracion';
import { useHoyInstitucional } from '../../hooks/useHoyInstitucional';
import { useSesion } from '../../contexto/SesionContexto';
import { zonaHoraria } from '../../api/parametros';
import { diaInstitucional } from '../../dominio/hoyInstitucional';
import HojaConteoImpresa from '../../documentos/HojaConteoImpresa';
import { esperarFuentesDelDocumento } from '../../documentos/esperarFuentes';
import {
  activarModoImpresion,
  desactivarModoImpresion,
} from '../../documentos/modoImpresion';

// Monta la hoja de conteo fuera del armazon de la aplicacion -un portal al body- y dispara el
// dialogo de impresion del navegador. Replica el patron probado de los tres disparadores anteriores
// (recepcion, orden de pedido y acta de entrega), incluida la ESPERA DE LAS CARAS TIPOGRAFICAS y la
// proteccion contra doble impresion en StrictMode.
//
// LA ESPERA DE LAS FUENTES NO ES OPCIONAL, y la razon esta medida: el documento se monta oculto
// -.documento-impresion es display:none en pantalla- y un subarbol oculto no genera cajas, de modo
// que el navegador NUNCA pide las caras que ese subarbol necesita. Al imprimir las necesita por
// primera vez, pero window.print() calcula el diseno de forma SINCRONA y la descarga no cabe dentro
// de esa llamada. Eso dejo un acta de recepcion impresa sin UNA SOLA palabra en negrita el
// 2026-11-02, con las diecinueve pruebas del acta en verde porque el texto SI estaba en el
// documento: lo que faltaba era el glifo. Es la restriccion 1 de documentos impresos de CLAUDE.md,
// y alcanza a todo documento nuevo. El porque completo esta en src/documentos/esperarFuentes.ts.
//
// Y LLEVA TOPE (el de esperarFuentesDelDocumento): si una cara no llega nunca, el operario no se
// queda con el boton sin responder. Agotado el tope se imprime igual, con tipografia sustituta en
// lugar de texto en blanco, porque perder fidelidad tipografica es recuperable y perder palabras no.

export default function DisparadorImpresionHojaConteo({
  toma,
  lineas,
  alTerminar,
}: {
  toma: TomaListado;
  lineas: LineaToma[];
  alTerminar: () => void;
}) {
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
  // El sello de la hoja lleva la hora del SERVIDOR, nunca la del equipo (regla innegociable 4).
  const diaHoy = useHoyInstitucional();
  // El dia en que se inicio la toma, resuelto en la zona de la INSTITUCION con el mismo calculo
  // unico que usa el resto de la interfaz (asunto P42). No se recorta la marca de tiempo: hacerlo
  // imprimiria el dia del calendario de Greenwich.
  const { parametros } = useSesion();
  const diaDeLaToma = diaInstitucional(toma.fecha_inicio, zonaHoraria(parametros));

  const logoPendiente = logoId != null && !logo.isSuccess && !logo.isError;
  // SE IMPRIME TAMBIEN SI LA CONFIGURACION FALLA, y es deliberado. Antes se exigia
  // config.isSuccess, y con eso un fallo de esa consulta dejaba el boton de imprimir sin responder
  // para siempre: el operario pulsaba y no pasaba nada, que es el defecto que la restriccion 2 de
  // documentos impresos manda evitar. La hoja ya sabe imprimirse sin identidad institucional
  // -declara «Identidad institucional sin configurar» en lugar de dejar rayas-, de modo que el papel
  // sale utilizable para contar. Lo encontro la auditoria del Paso 15.
  const configResuelta = config.isSuccess || config.isError;
  const listo = configResuelta && !logoPendiente && !diaHoy.cargando;
  const yaImprimio = useRef(false);

  useEffect(() => {
    if (!listo || yaImprimio.current) {
      return;
    }
    // Dos marcas y no una: la clase del cuerpo oculta el armazon, y el atributo del elemento
    // raiz nombra la pagina con nombre de este documento para que html, body y el contenedor
    // del portal queden en el MISMO contexto de pagina. El porque esta en
    // src/documentos/modoImpresion.ts y junto a las reglas de src/estilos/impresion.css.
    activarModoImpresion('conteo');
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
  }, [listo, alTerminar]);

  if (!listo) {
    return null;
  }
  const logoDataUrl = logo.data
    ? `data:${logo.data.tipo_mime};base64,${logo.data.contenido}`
    : null;
  return createPortal(
    <div className="documento-impresion">
      <HojaConteoImpresa
        toma={toma}
        lineas={lineas}
        configuracion={config.data ?? null}
        logoDataUrl={logoDataUrl}
        horaServidor={diaHoy.horaServidor}
        fechaInicioDia={diaDeLaToma}
      />
    </div>,
    document.body,
  );
}
