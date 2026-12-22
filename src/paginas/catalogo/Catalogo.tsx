import { useState } from 'react';
import Pagina from '../../componentes/estructura/Pagina';
import Tarjeta from '../../componentes/superficies/Tarjeta';
import Pestanas from '../../componentes/superficies/Pestanas';
import Pasos from '../../componentes/superficies/Pasos';
import Tabla from '../../componentes/datos/Tabla';
import IndicadorClave from '../../componentes/datos/IndicadorClave';
import BarraProporcion from '../../componentes/datos/BarraProporcion';
import ChipVencimiento from '../../componentes/datos/ChipVencimiento';
import Campo from '../../componentes/formulario/Campo';
import CampoSeleccion from '../../componentes/formulario/CampoSeleccion';
import CampoFecha from '../../componentes/formulario/CampoFecha';
import CampoTextoLargo from '../../componentes/formulario/CampoTextoLargo';
import Boton from '../../componentes/acciones/Boton';
import Aviso from '../../componentes/comunicacion/Aviso';
import Chip from '../../componentes/comunicacion/Chip';
import Modal from '../../componentes/comunicacion/Modal';
import { IconoMas, IconoKardex } from '../../componentes/Iconos';
import { IconoCategoria, ETIQUETA_CATEGORIA } from '../../componentes/IconosCategoria';
import { CATEGORIAS } from '../../dominio/aplicabilidad';

// Catalogo de componentes. Es una pantalla de uso interno, no de produccion: la ruta solo se
// registra cuando la aplicacion corre en modo desarrollo (import.meta.env.DEV). Reune cada
// componente de la biblioteca en todos sus estados para revisarlos de un vistazo y para que el
// propietario confirme en pantalla que la apariencia corresponde a la maqueta aprobada.
//
// Incluye, al final, una tabla marcada .para-imprimir: sirve para abrir la vista previa de
// impresion del navegador y comprobar que el documento impreso sale en negro, sin relleno
// alterno de filas, con bordes finos y encabezado gris (docs/07, hoja impresion.css).

interface Muestra {
  id: string;
  producto: string;
  lote: string;
  saldo: number;
}

const FILAS_MUESTRA: Muestra[] = [
  { id: '1', producto: 'Acetaminofén 500 mg tableta', lote: 'L-2041', saldo: 320 },
  { id: '2', producto: 'Jeringa 5 mL con aguja', lote: 'J-7788', saldo: 150 },
  { id: '3', producto: 'Tira reactiva de glucometría', lote: 'R-0912', saldo: 48 },
];

// Datos de ejemplo para mostrar la escala de semaforizacion (docs/03, R17). En produccion los
// umbrales se leen de los parametros de configuracion (semaforo_verde_meses y
// semaforo_amarillo_meses); aqui se fijan a los valores por defecto, seis y tres meses, solo
// para exhibir el componente. La fecha de hoy tambien se fija para que el catalogo muestre
// siempre las mismas bandas.
const HOY_DEMO = '2026-10-20';
const UMBRAL_VERDE_DEMO = 6;
const UMBRAL_AMARILLO_DEMO = 3;
const VENCIMIENTOS_MUESTRA: { fecha: string | null; nota: string }[] = [
  { fecha: '2027-06-20', nota: 'vence en más de 6 meses' },
  { fecha: '2027-02-20', nota: 'vence entre 3 y 6 meses' },
  { fecha: '2026-12-10', nota: 'vence en menos de 3 meses' },
  { fecha: '2026-10-05', nota: 'ya vencido, bloqueado' },
  { fecha: null, nota: 'insumo, sin fecha de vencimiento' },
];

export default function Catalogo() {
  const [texto, setTexto] = useState('');
  const [largo, setLargo] = useState('');
  const [modalAbierto, setModalAbierto] = useState(false);

  return (
    <Pagina
      titulo="Catálogo de componentes"
      descripcion="Pantalla interna de desarrollo. Reúne la biblioteca de componentes en todos sus estados para contrastarla con la maqueta aprobada. No se publica en producción."
    >
      <Tarjeta titulo="Iconos de categoría" subtitulo="Lucide, a tamaño de pantalla">
        <p className="catalogo-nota">
          Los cuatro iconos de categoría provienen de lucide-react, empaquetada con la
          aplicación. Acompañan a los iconos dibujados a mano sin reemplazarlos.
        </p>
        <div className="catalogo-iconos">
          {CATEGORIAS.map((c) => (
            <div key={c} className="catalogo-icono">
              <IconoCategoria categoria={c} />
              <span>{ETIQUETA_CATEGORIA[c]}</span>
            </div>
          ))}
          <div className="catalogo-icono">
            <IconoKardex />
            <span>Kardex (dibujado a mano)</span>
          </div>
        </div>
      </Tarjeta>

      <Tarjeta titulo="Botones">
        <div className="catalogo-muestra">
          <Boton variante="principal" icono={<IconoMas />}>
            Agregar
          </Boton>
          <Boton variante="secundaria">Cancelar</Boton>
          <Boton variante="oscura">Exportar</Boton>
          <Boton variante="peligro">Anular</Boton>
          <Boton variante="principal" disabled>
            Deshabilitado
          </Boton>
          <Boton variante="secundaria" tamano="pequeno">
            Pequeño
          </Boton>
        </div>
      </Tarjeta>

      <Tarjeta
        titulo="Semaforización de vencimientos"
        subtitulo="Escala de cinco estados (R17)"
      >
        <p className="catalogo-nota">
          Los chips se arman desde la fuente única de la escala (src/dominio/semaforo.ts):
          el estado, el color y la etiqueta se deciden a partir de la fecha de vencimiento
          del lote, la fecha del servidor y los umbrales de configuración. Vigente en
          verde, Alerta en amarillo, Crítico en rojo, Vencido en negro y Sin vencimiento
          en gris, con los días restantes al lado.
        </p>
        <div className="catalogo-muestra" style={{ flexDirection: 'column', gap: 10 }}>
          {VENCIMIENTOS_MUESTRA.map((v) => (
            <div key={v.nota} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <ChipVencimiento
                fechaVencimiento={v.fecha}
                hoy={HOY_DEMO}
                umbralVerdeMeses={UMBRAL_VERDE_DEMO}
                umbralAmarilloMeses={UMBRAL_AMARILLO_DEMO}
              />
              <span style={{ fontSize: 12, color: 'var(--texto-secundario)' }}>
                {v.nota}
              </span>
            </div>
          ))}
        </div>
      </Tarjeta>

      <Tarjeta
        titulo="Chips de otros estados"
        subtitulo="Fuera de la escala de vencimientos"
      >
        <p className="catalogo-nota">
          Estos estados no pertenecen a la semaforización de vencimientos y se eligen de
          forma directa.
        </p>
        <div className="catalogo-muestra">
          <Chip color="info">En cuarentena</Chip>
          <Chip color="gris">Inactivo</Chip>
        </div>
      </Tarjeta>

      <Tarjeta titulo="Avisos">
        <Aviso nivel="informacion" titulo="Información">
          Mensaje informativo para orientar al operario.
        </Aviso>
        <div style={{ height: 10 }} />
        <Aviso nivel="exito" titulo="Operación registrada">
          La recepción quedó asentada en el kardex.
        </Aviso>
        <div style={{ height: 10 }} />
        <Aviso nivel="advertencia" titulo="Lote en alerta">
          Revise la fecha de vencimiento antes de despachar.
        </Aviso>
        <div style={{ height: 10 }} />
        <Aviso nivel="error" titulo="No fue posible guardar">
          La base de datos rechazó la operación. Verifique los campos obligatorios.
        </Aviso>
      </Tarjeta>

      <Tarjeta titulo="Indicadores del tablero">
        <div className="grid g2">
          <IndicadorClave
            rotulo="Referencias activas"
            valor="186"
            pie="de 200 posibles"
            icono={<IconoKardex />}
          />
          <IndicadorClave
            rotulo="Lotes en alerta"
            valor="7"
            pie="vencen entre 3 y 6 meses"
            estado="alerta"
          />
          <IndicadorClave
            rotulo="Lotes críticos"
            valor="3"
            pie="vencen en menos de 3 meses"
            estado="critico"
          />
          <IndicadorClave
            rotulo="Lotes vencidos"
            valor="2"
            pie="bloqueados"
            estado="vencido"
          />
          <IndicadorClave rotulo="Recepciones del mes" valor="41" estado="ok" />
        </div>
        <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <BarraProporcion
            valor={80}
            total={100}
            estado="ok"
            izquierda="Cumplimiento"
            derecha="80 de 100"
          />
          <BarraProporcion
            valor={55}
            total={100}
            estado="alerta"
            izquierda="Avance de toma"
            derecha="55 de 100"
          />
          <BarraProporcion
            valor={18}
            total={100}
            estado="critico"
            izquierda="Pendiente"
            derecha="18 de 100"
          />
        </div>
      </Tarjeta>

      <Tarjeta titulo="Pasos de un flujo">
        <Pasos pasos={['Factura', 'Líneas', 'Confirmación']} actual={1} />
      </Tarjeta>

      <Tarjeta titulo="Pestañas">
        <Pestanas
          pestanas={[
            {
              valor: 'resumen',
              etiqueta: 'Resumen',
              contenido: <p>Contenido del resumen.</p>,
            },
            {
              valor: 'detalle',
              etiqueta: 'Detalle',
              contenido: <p>Contenido del detalle.</p>,
            },
            {
              valor: 'historial',
              etiqueta: 'Historial',
              contenido: <p>Contenido del historial.</p>,
            },
          ]}
        />
      </Tarjeta>

      <Tarjeta titulo="Campos de formulario">
        <div className="f grid g2">
          <Campo
            id="cat-texto"
            etiqueta="Descripción"
            obligatorio
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Escriba aquí"
          />
          <Campo
            id="cat-error"
            etiqueta="Fabricante"
            obligatorio
            error="Este campo es obligatorio."
            defaultValue=""
          />
          <Campo
            id="cat-ro"
            etiqueta="Código del sistema"
            soloLectura
            value="MED-00042"
          />
          <Campo id="cat-na" etiqueta="Serie" noAplica />
          <CampoSeleccion
            id="cat-sel"
            etiqueta="Categoría"
            obligatorio
            marcador="Seleccione…"
            opciones={CATEGORIAS.map((c) => ({
              valor: c,
              etiqueta: ETIQUETA_CATEGORIA[c],
            }))}
          />
          <CampoFecha id="cat-fecha" etiqueta="Fecha de vencimiento" obligatorio />
        </div>
        <div style={{ marginTop: 14 }}>
          <CampoTextoLargo
            id="cat-largo"
            etiqueta="Observaciones"
            maximo={120}
            value={largo}
            onChange={(e) => setLargo(e.target.value)}
            ayuda="Máximo 120 caracteres."
          />
        </div>
      </Tarjeta>

      <Tarjeta titulo="Modal">
        <Boton variante="secundaria" onClick={() => setModalAbierto(true)}>
          Abrir ventana
        </Boton>
        <Modal
          abierto={modalAbierto}
          alCambiar={setModalAbierto}
          titulo="Ejemplo de ventana modal"
          icono={<IconoKardex />}
          descripcion="Descripción accesible para lectores de pantalla."
          pie={
            <>
              <Boton variante="secundaria" onClick={() => setModalAbierto(false)}>
                Cancelar
              </Boton>
              <Boton variante="principal" onClick={() => setModalAbierto(false)}>
                Aceptar
              </Boton>
            </>
          }
        >
          <p>Cuerpo de la ventana. El foco queda atrapado y Escape la cierra.</p>
        </Modal>
      </Tarjeta>

      <Tarjeta titulo="Tabla">
        <Tabla
          columnas={[
            { clave: 'producto', encabezado: 'Producto' },
            { clave: 'lote', encabezado: 'Lote' },
            { clave: 'saldo', encabezado: 'Saldo', centrar: true },
          ]}
          filas={FILAS_MUESTRA}
          claveFila={(f) => f.id}
        />
      </Tarjeta>

      <Tarjeta
        titulo="Tabla para impresión"
        subtitulo="Abrir la vista previa de impresión"
      >
        <p className="catalogo-nota">
          Esta tabla está marcada para impresión. Abra la vista previa de impresión del
          navegador (Ctrl+P) y confirme que sale en negro sobre blanco, sin relleno
          alterno de filas, con bordes finos y encabezado gris.
        </p>
        <div className="para-imprimir">
          <Tabla
            columnas={[
              { clave: 'producto', encabezado: 'Producto' },
              { clave: 'lote', encabezado: 'Lote' },
              { clave: 'saldo', encabezado: 'Saldo', centrar: true },
            ]}
            filas={FILAS_MUESTRA}
            claveFila={(f) => f.id}
          />
        </div>
      </Tarjeta>
    </Pagina>
  );
}
