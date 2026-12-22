import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { anularDocumento } from '../../api/solicitudes';
import { usePermiso } from '../../contexto/SesionContexto';
import Modal from '../comunicacion/Modal';
import Aviso from '../comunicacion/Aviso';
import Boton from '../acciones/Boton';
import CampoTextoLargo from '../formulario/CampoTextoLargo';
import { IconoNo } from '../Iconos';

// Accion de anular un documento cerrado, con su dialogo de justificacion (Paso 14, M09).
//
// ES UN COMPONENTE COMPARTIDO, Y POR ESO ESTA AQUI Y NO DENTRO DE UNA PANTALLA. La anulacion es
// GENERICA (decision D6): la misma funcion revierte una recepcion, un acta de entrega, un traslado,
// una devolucion, una baja y un ajuste. Si cada pantalla escribiera su propio dialogo, el texto que
// el superadministrador lee antes de deshacer un movimiento del kardex dependeria de por cual
// pantalla entro, y los mensajes de rechazo habria que mantenerlos en cuatro sitios.
//
// NO SE RENDERIZA PARA QUIEN NO PUEDE ANULAR (decision D12). El permiso documentos/anular lo tiene
// solo el superadministrador. Quien no lo tiene no ve el boton: no lo ve inactivo, no lo ve. Eso es
// coherencia visual con la matriz, NUNCA la barrera: la barrera es anular_documento, que rechaza
// con MDPER a quien no tiene la facultad, venga de donde venga la llamada (CLAUDE.md, numeral
// critico 4). La prueba M09-19 del banco demuestra el rechazo invocando la base directamente.
//
// LOS MENSAJES DE RECHAZO LOS ESCRIBE LA BASE (decision D9). Cuando la anulacion no procede -por
// movimiento posterior, por plazo vencido o porque el documento ya esta anulado- el texto que
// explica el obstaculo y la alternativa viaja dentro del error con el codigo MDR16. Esta pantalla
// lo muestra TAL CUAL y no intenta reconstruirlo: si lo compusiera por su cuenta a partir del
// codigo, diria lo mismo para los tres casos y perderia el lote y el documento concretos que la
// base ya identifico.

interface Props {
  consecutivo: string;
  // Tipo legible del documento, para el titulo del dialogo ("Anular el acta de entrega AE-...").
  tipoLegible: string;
  // Solo un documento cerrado se anula. La pantalla pasa su estado y aqui se decide si la accion
  // tiene sentido; la base lo vuelve a comprobar (MDR16).
  estado: string;
  // Claves de consulta a invalidar tras anular, para que el listado y el kardex se refresquen.
  invalidar?: string[][];
  // Se invoca tras una anulacion registrada con exito, con el consecutivo del documento de
  // anulacion que la base genero.
  alAnulado?: (consecutivoAnulacion: string) => void;
}

export default function AccionAnular({
  consecutivo,
  tipoLegible,
  estado,
  invalidar = [],
  alAnulado,
}: Props) {
  const qc = useQueryClient();
  // documentos/anular es, por la matriz, exclusivo del superadministrador. Se consulta el PERMISO y
  // no el rol, para que la decision siga a la matriz editable y no a un rol cableado en el codigo.
  const puedeAnular = usePermiso('documentos', 'anular');
  const [abierto, setAbierto] = useState(false);
  const [justificacion, setJustificacion] = useState('');
  const [error, setError] = useState('');

  const mutacion = useMutation({
    mutationFn: async () => {
      if (!justificacion.trim()) {
        throw new Error(
          'La anulación exige una justificación escrita. Explique por qué se anula el documento.',
        );
      }
      return anularDocumento(consecutivo, justificacion.trim());
    },
    onSuccess: (anulacion) => {
      for (const clave of invalidar) {
        qc.invalidateQueries({ queryKey: clave });
      }
      setAbierto(false);
      setJustificacion('');
      setError('');
      alAnulado?.(anulacion);
    },
    onError: (e) => setError((e as Error).message),
  });

  // Ni permiso, ni documento cerrado: no hay accion que ofrecer.
  if (!puedeAnular || estado !== 'cerrada') {
    return null;
  }

  return (
    <>
      <Boton
        variante="peligro"
        tamano="pequeno"
        icono={<IconoNo />}
        onClick={() => {
          setError('');
          setAbierto(true);
        }}
      >
        Anular
      </Boton>

      <Modal
        abierto={abierto}
        alCambiar={(v) => {
          if (!v) {
            setAbierto(false);
            setError('');
          }
        }}
        titulo={`Anular ${tipoLegible} ${consecutivo}`}
        icono={<IconoNo />}
        descripcion="La anulación genera un documento propio con los movimientos de reversión. No borra nada y queda registrada con su usuario y la fecha y hora del servidor."
        pie={
          <>
            <Boton variante="secundaria" onClick={() => setAbierto(false)}>
              Cancelar
            </Boton>
            <Boton
              variante="peligro"
              onClick={() => {
                setError('');
                mutacion.mutate();
              }}
              disabled={mutacion.isPending}
            >
              {mutacion.isPending ? 'Anulando…' : 'Confirmar anulación'}
            </Boton>
          </>
        }
      >
        <div style={{ marginBottom: 12 }}>
          <Aviso nivel="advertencia" titulo="La anulación no borra nada">
            El sistema genera un documento de anulación con consecutivo propio y escribe
            los movimientos de reversión que devuelven el saldo al estado anterior. Los
            movimientos originales siguen visibles en el kardex junto a los de reversión:
            la historia completa permanece. La anulación solo procede si ningún lote del
            documento ha tenido movimiento posterior y si no ha vencido el plazo
            parametrizado.
          </Aviso>
        </div>

        <CampoTextoLargo
          id={`anular-${consecutivo}`}
          etiqueta="Justificación de la anulación"
          obligatorio
          ayuda="Explique por qué se anula el documento. Queda registrada de forma permanente con su usuario y la fecha y hora del servidor."
          value={justificacion}
          onChange={(e) => setJustificacion(e.target.value)}
        />

        {error && (
          <div style={{ marginTop: 12 }}>
            <Aviso nivel="error" titulo="No fue posible anular el documento">
              {error}
            </Aviso>
          </div>
        )}
      </Modal>
    </>
  );
}
