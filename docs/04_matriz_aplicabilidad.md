# Matriz de aplicabilidad de campos por categoria

Fundamento normativo: Estandar de Medicamentos, Dispositivos Medicos e Insumos de la
Resolucion 3100 de 2019.

La categoria del producto determina que campos son obligatorios y cuales quedan
deshabilitados. Esta matriz se implementa como una estructura de datos en
`src/dominio/aplicabilidad.ts` y se consume tanto en la validacion del servidor como en el
renderizado del formulario. No se duplica la logica en dos lugares.

> NOTA DE IMPLEMENTACION (Paso 6). La ruta anterior corrige la que figuraba en versiones
> previas de este documento (`packages/dominio/src/aplicabilidad.ts`): el proyecto no adopto
> una estructura de monorepo, de modo que el dominio vive bajo `src/dominio/`. Ademas, la
> fuente unica de verdad es el archivo de datos `src/dominio/aplicabilidad.matriz.json`. De
> ese archivo se derivan, sin reescritura manual, tanto el modulo de TypeScript que usa la
> interfaz como la funcion SQL `validar_aplicabilidad` del servidor
> (`supabase/funciones/0003_validar_aplicabilidad.sql`), que es la barrera real. Un
> verificador (`scripts/verificar-aplicabilidad.mjs`) compara el SQL generado contra la
> matriz y detiene la migracion y la verificacion si divergen, para que la pantalla y la
> base nunca queden describiendo reglas distintas. Cada campo declara ademas el mecanismo
> que impone su obligatoriedad; ver `docs/13`.

| Campo | Medicamento | Dispositivo medico | Reactivo de diagnostico | Insumo |
|---|---|---|---|---|
| Descripcion | Obligatorio | Obligatorio, exacta segun INVIMA | Obligatorio, nombre comercial | Obligatorio |
| Marca | No aplica | Obligatorio | Obligatorio | Obligatorio |
| Serie | No aplica | Obligatorio cuando aplique | No aplica | No aplica |
| Principio activo | Obligatorio | No aplica | No aplica | No aplica |
| Forma farmaceutica | Obligatorio | No aplica | No aplica | No aplica |
| Concentracion | Obligatorio | No aplica | No aplica | No aplica |
| Presentacion comercial | Obligatorio | Obligatorio | Obligatorio | Obligatorio |
| Unidad de medida normativa | Obligatorio | No aplica | No aplica | Obligatorio |
| Lote | Obligatorio | Obligatorio | Obligatorio | Obligatorio |
| Fecha de vencimiento | Obligatorio | Obligatorio | Obligatorio | No aplica |
| Vida util | No aplica | Obligatorio | No aplica | Obligatorio |
| Clasificacion de riesgo | No aplica | Obligatorio, I, IIa, IIb o III | Obligatorio, I, II o III (Decreto 3770 de 2004) | No aplica |
| Registro sanitario INVIMA | Obligatorio | Obligatorio, registro o permiso | Obligatorio, registro o permiso | Obligatorio cuando aplique |
| Fabricante o laboratorio | Obligatorio | Obligatorio | Obligatorio | Obligatorio |
| Condicion de conservacion | Obligatorio | Obligatorio | Obligatorio | Obligatorio |

## Notas de resolucion

> **NOTA DE IMPLEMENTACION. 2026-10-17. Paso 2, revision del paquete de contexto.**
> Esta seccion la redacto Claude Code; no estaba en el paquete original. Su origen esta en
> dos momentos distintos. El parrafo de los dos conceptos de unidad desarrolla una decision
> que el propietario aprobo expresamente: separar la unidad base, `unidad_base_id`,
> obligatoria en las cuatro categorias y usada para contar las existencias y llevar el saldo
> del kardex, de la unidad de medida normativa, `unidad_medida_normativa_id`, que es
> informativa y aplica solo a medicamento e insumo. El parrafo sobre la serie del dispositivo
> es una resolucion que Claude Code derivo del material vigente, no una instruccion del
> propietario; se deja marcado para que no se confunda con el texto original del contrato.

Dos conceptos distintos de unidad. El maestro de producto distingue la unidad operativa de
la unidad normativa, que antes se confundian bajo un mismo nombre. La unidad operativa,
`unidad_base_id`, es aquella en que el sistema cuenta las existencias y lleva el saldo del
kardex, por ejemplo unidad, vial, tableta o caja. Es obligatoria en las cuatro categorias
sin excepcion, porque sin ella no existe saldo posible y el saldo es el nucleo del sistema;
un dispositivo medico se cuenta en unidades aunque la norma no le exija declarar unidad de
medida. Por eso la unidad operativa no forma parte de esta matriz: no es un campo
condicionado por la categoria, sino un requisito universal que impone la regla innegociable
R7. Junto a ella, `presentacion_comercial_id` y `factor_conversion` tambien son
obligatorios para toda categoria, y el factor de conversion es uno cuando la presentacion
comercial coincide con la unidad base.

La fila Unidad de medida normativa de la matriz se refiere al otro concepto:
`unidad_medida_normativa_id`, el dato descriptivo que exige el Estandar de Medicamentos, por
ejemplo mililitro o miligramo. Este si depende de la categoria y por eso figura en la
matriz: es obligatorio para medicamento e insumo, y no aplica a dispositivo medico ni a
reactivo de diagnostico. Es informativo y no interviene en el conteo ni en el calculo del
saldo.

Serie del dispositivo. Obligatorio cuando aplique significa obligatorio cuando el
dispositivo tiene numero de serie individual rastreable. Lo determina quien crea el
producto en el maestro; el sistema no lo exige de forma incondicional y no lo captura para
las demas categorias. Esta resolucion se deriva del material vigente; la distincion de
unidades, en cambio, es una decision tomada por el propietario del producto.

## Como se aplica en cada capa

En la interfaz: al seleccionar la categoria de la linea, el formulario habilita los
campos obligatorios y marca los no aplicables con el rotulo NO APLICA en gris, sin
posibilidad de captura. El operario no tiene que recordar la matriz.

En la base de datos: la validacion no vive solo en la pantalla. El sistema bloquea el
ingreso de cualquier producto al inventario si falta alguno de los campos obligatorios
de su categoria, cualquiera sea el origen del registro.

En el documento impreso: el acta imprime N/A en las columnas que no corresponden a la
categoria, de modo que el auditor distinga un campo no aplicable de un campo omitido por
descuido.

## Firma de la funcion de dominio

```ts
type Categoria = 'medicamento' | 'dispositivo_medico' | 'reactivo_diagnostico' | 'insumo';
type Aplicabilidad = 'obligatorio' | 'opcional' | 'no_aplica';

export const MATRIZ: Record<Categoria, Record<string, Aplicabilidad>>;

export function validarAplicabilidad(
  categoria: Categoria,
  valores: Record<string, unknown>
): { valido: boolean; faltantes: string[]; noAplicablesConValor: string[] };
```

La funcion equivalente en la base de datos se llama `validar_aplicabilidad` y la invocan
las funciones de recepcion y de creacion de producto.

La funcion devuelve tambien `noAplicablesConValor` porque un campo que no aplica y que
llega con dato indica un error de integracion que debe rechazarse, no ignorarse.
