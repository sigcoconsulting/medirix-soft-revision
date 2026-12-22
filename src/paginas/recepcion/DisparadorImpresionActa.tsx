import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { obtenerRecepcion } from '../../api/recepcion';
import { obtenerConfiguracion, obtenerContenidoLogotipo } from '../../api/configuracion';
import ActaRecepcionImpresa from '../../documentos/ActaRecepcionImpresa';
import { esperarFuentesDelDocumento } from '../../documentos/esperarFuentes';
import {
  activarModoImpresion,
  desactivarModoImpresion,
} from '../../documentos/modoImpresion';
import Modal from '../../componentes/comunicacion/Modal';
import Aviso from '../../componentes/comunicacion/Aviso';
import Boton from '../../componentes/acciones/Boton';

// Monta el acta de recepcion fuera del armazon de la aplicacion -un portal al body- y dispara el
// dialogo de impresion del navegador. Es el UNICO camino de impresion del modulo: tanto el boton
// Imprimir de la fila del listado como el de la ficha de detalle y el que aparece despues de
// grabar montan este mismo componente, de modo que probarlo los cubre a los tres.
//
// Replica el patron ya probado del disparador de la orden de pedido (M04), incluida la correccion
// del defecto que dejaba el boton sin efecto. No se generalizo en una pieza comun porque cada
// documento resuelve datos distintos; lo que si es comun -ocultar el armazon y evitar la primera
// hoja en blanco- vive en la hoja de impresion compartida y se hereda sin duplicar nada.

export default function DisparadorImpresionActa({
  consecutivo,
  alTerminar,
}: {
  consecutivo: string;
  alTerminar: () => void;
}) {
  const detalle = useQuery({
    queryKey: ['recepcion', consecutivo],
    queryFn: () => obtenerRecepcion(consecutivo),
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
  const datosListos = detalle.isSuccess && config.isSuccess && !logoPendiente;
  const yaImprimio = useRef(false);

  // =================================================================================
  // ADVERTENCIA ANTES DE IMPRIMIR SI FALTA UN FIRMANTE DESIGNADO (decision D1).
  // =================================================================================
  // El acta imprime siempre los tres bloques de firma, y un bloque sin designado sale con la linea
  // de nombre en blanco. Eso es correcto -el papel debe poder firmarse igual- pero NO debe ocurrir
  // en silencio: quien imprime tiene que saber que ese acta sale incompleta y poder decidir si la
  // imprime asi o si pide al administrador que designe primero. De ahi esta advertencia.
  //
  // NO ES UNA BARRERA Y NO PRETENDE SERLO: se puede imprimir de todos modos, porque hay recepciones
  // que hay que archivar hoy y la designacion puede tardar. Lo que no se admite es que el operario
  // descubra el blanco cuando ya tiene el papel en la mano.
  //
  // DE DONDE SALE EL DATO, Y POR QUE NO SE DEDUCE AQUI. De `designado`, que viene en la respuesta de
  // la base junto a los firmantes. La pantalla NO lo deduce de la configuracion ni de la tabla
  // usuario: la primera le diria si hay un identificador designado pero no si esa persona sigue
  // activa, y la segunda le esta oculta por la seguridad de fila. Es el numeral 7 del contrato: la
  // advertencia la calcula quien ve todo, que es la base, para que aparezca igual sea el dato propio
  // o ajeno.
  const faltantes = (detalle.data?.firmantes ?? []).filter(
    (f) => f.rol !== 'auxiliar_registro' && !f.designado,
  );
  const [advertenciaResuelta, setAdvertenciaResuelta] = useState(false);
  const debeAdvertir = datosListos && faltantes.length > 0 && !advertenciaResuelta;
  const listo = datosListos && !debeAdvertir;

  useEffect(() => {
    if (!listo || yaImprimio.current) {
      return;
    }
    // Un acta que no se puede leer (RLS o inexistente) no imprime nada: se cancela el flujo.
    if (!detalle.data) {
      alTerminar();
      return;
    }
    // El modo de impresion enciende DOS marcas y no una: la clase del cuerpo, que oculta el armazon,
    // y el atributo del elemento raiz que nombra la pagina con nombre de este documento, para que
    // html, body y el contenedor del portal queden en el MISMO contexto de pagina que el acta. El
    // porque esta en src/documentos/modoImpresion.ts y junto a las reglas de la hoja de impresion.
    activarModoImpresion('acta');
    const limpiar = () => {
      desactivarModoImpresion();
      window.removeEventListener('afterprint', limpiar);
      alTerminar();
    };
    window.addEventListener('afterprint', limpiar);
    // Un respiro para que el portal pinte antes de abrir el dialogo de impresion. La marca "ya
    // imprimio" se enciende DENTRO del temporizador, justo antes de imprimir, nunca al entrar al
    // efecto: en StrictMode React ejecuta el efecto dos veces (montar, limpiar, montar) y la
    // limpieza cancela el temporizador. Si la marca se encendiera arriba, la segunda corrida la
    // veria encendida, saldria sin reprogramar la impresion y el dialogo no se abriria. Asi una
    // corrida cancelada no bloquea la siguiente, y una reejecucion posterior a haber impreso si
    // queda bloqueada, de modo que el acta no se imprime dos veces.
    //
    // ANTES DE IMPRIMIR SE ESPERAN LAS CARAS TIPOGRAFICAS. El acta se compone oculta y el navegador
    // no pide sus fuentes hasta el instante de imprimir, cuando ya no hay tiempo de descargarlas:
    // eso mando al papel un acta sin una sola palabra en negrita. El porque completo esta en
    // src/documentos/esperarFuentes.ts. La espera tiene tope: si se agota se imprime igual.
    //
    // La bandera "cancelado" hace falta porque la espera es asincrona: una vez disparado el
    // temporizador, clearTimeout ya no alcanza para detener la impresion, y sin ella la corrida que
    // StrictMode cancela podria imprimir despues de haberse limpiado.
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

  if (debeAdvertir && detalle.data) {
    const rotulo = (rol: string) =>
      rol === 'responsable_tecnico' ? 'responsable técnico' : 'líder biomédico';
    const lista = faltantes.map((f) => rotulo(f.rol)).join(' ni el ');
    return (
      <Modal
        abierto
        alCambiar={(abierto) => {
          if (!abierto) {
            alTerminar();
          }
        }}
        titulo="Falta un firmante designado"
        descripcion={`El acta ${detalle.data.consecutivo} se imprimirá con una línea de firma en blanco.`}
        pie={
          <>
            <Boton variante="secundaria" onClick={alTerminar}>
              Cancelar
            </Boton>
            <Boton onClick={() => setAdvertenciaResuelta(true)}>
              Imprimir de todos modos
            </Boton>
          </>
        }
      >
        <Aviso nivel="advertencia" titulo="El acta saldrá incompleta">
          La institución no tiene designado el {lista} en la configuración institucional,
          o el usuario designado está inactivo. El acta {detalle.data.consecutivo} se
          imprimirá con los tres bloques de firma, pero ese bloque saldrá con la línea de
          nombre en blanco para diligenciarla a mano.
        </Aviso>
        <p className="t-sec" style={{ fontSize: 13, lineHeight: 1.6, marginTop: 12 }}>
          Para que el nombre y el cargo salgan impresos, el superadministrador debe
          designarlos en Configuración institucional, pestaña Documentos y pie de página.
          Puede imprimir ahora y archivar el acta firmada a mano; la designación afectará
          a las actas que se impriman después.
        </p>
      </Modal>
    );
  }

  if (!listo || !detalle.data) {
    return null;
  }
  const logoDataUrl = logo.data
    ? `data:${logo.data.tipo_mime};base64,${logo.data.contenido}`
    : null;
  return createPortal(
    <div className="documento-impresion">
      <ActaRecepcionImpresa
        acta={detalle.data}
        configuracion={config.data ?? null}
        logoDataUrl={logoDataUrl}
      />
    </div>,
    document.body,
  );
}
