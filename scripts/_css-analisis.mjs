// Analisis lexico minimo de CSS, compartido por los guardianes de impresion. Paso 16.
//
// =============================================================================================
// POR QUE EXISTE, Y QUE DEFECTO REAL CORRIGE
// =============================================================================================
// Los guardianes de impresion leen la hoja de estilos con expresiones regulares y contando llaves.
// Eso funciona mientras el CSS no tenga llaves DENTRO de una cadena o de un comentario. En el Paso
// 16 dejo de ser cierto: la numeracion de pagina se escribe con cajas de margen de @page, cuyo
// contenido es una cadena —`content: 'Página ' counter(page) ' de ' counter(pages)`—, y nada impide
// que una cadena lleve una llave.
//
// LA AUDITORIA DEL PASO ENCONTRO EL CASO EXACTO, y conviene dejarlo escrito porque es el motivo de
// este archivo. Con esta hoja:
//
//     @page a { size: letter portrait; @bottom-right { content: "{"; } }
//     @page entrega { size: 216mm 140mm; }
//
// el conteo de llaves ingenuo abre un nivel con la llave de la CADENA que nunca se cierra, se traga
// el resto del archivo y la segunda regla —con un papel que no existe— NO SE JUZGA. Con `content:
// "}"` ocurre lo contrario: la primera regla parece quedarse sin `size` y el guardian denuncia una
// falta inexistente. Las dos salidas son peores que no tener guardian: una calla un defecto y la
// otra manda a buscar uno que no esta.
//
// QUE HACE. `limpiarParaAnalisis` devuelve el MISMO TEXTO, con la misma longitud, pero con el
// contenido de los comentarios reemplazado por espacios y el de las cadenas por equis. Conservar la
// longitud importa: los indices que devuelva cualquier busqueda sobre el texto limpio siguen
// valiendo sobre el original. Despues de pasar por aqui, contar llaves y aplicar expresiones
// regulares es seguro, y de paso se resuelve el otro problema que ya se habia visto: el porque de
// cada decision, escrito en un comentario, nombra la propiedad que el guardian vigila, y esa
// mencion no debe hacerlo fallar ni, peor, hacerlo pasar por error.

// Reemplaza el contenido de comentarios y cadenas conservando la longitud del texto.
export function limpiarParaAnalisis(css) {
  const salida = css.split('');
  const n = css.length;
  let i = 0;
  while (i < n) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      let fin = css.indexOf('*/', i + 2);
      fin = fin < 0 ? n : fin + 2;
      for (let k = i; k < fin; k++) {
        // El salto de linea se conserva para no alterar el conteo de lineas de quien lo use.
        salida[k] = css[k] === '\n' ? '\n' : ' ';
      }
      i = fin;
      continue;
    }
    if (c === '"' || c === "'") {
      const comilla = c;
      let j = i + 1;
      while (j < n) {
        if (css[j] === '\\') {
          j += 2;
          continue;
        }
        if (css[j] === comilla) {
          break;
        }
        j += 1;
      }
      for (let k = i + 1; k < Math.min(j, n); k++) {
        salida[k] = css[k] === '\n' ? '\n' : 'x';
      }
      i = Math.min(j + 1, n);
      continue;
    }
    i += 1;
  }
  return salida.join('');
}

// Indice de la llave que cierra el bloque abierto justo antes de `desde`. El texto debe venir ya
// limpio: sobre texto sin limpiar, una llave dentro de una cadena desbalancea el conteo. Si el
// texto esta desbalanceado devuelve el final, de modo que el guardian juzga lo que haya en lugar de
// callarse.
export function finDelBloque(texto, desde) {
  let nivel = 1;
  for (let i = desde; i < texto.length; i++) {
    const c = texto[i];
    if (c === '{') {
      nivel += 1;
    } else if (c === '}') {
      nivel -= 1;
      if (nivel === 0) {
        return i;
      }
    }
  }
  return texto.length;
}

// Retira los bloques anidados de un cuerpo de regla, con su contenido. Se aplica repetidas veces
// porque un bloque anidado podria contener otro.
export function sinBloquesAnidados(cuerpo) {
  let antes;
  let ahora = cuerpo;
  do {
    antes = ahora;
    ahora = ahora.replace(/\{[^{}]*\}/g, ' ');
  } while (ahora !== antes);
  // Lo que queda del encabezado del bloque anidado (por ejemplo `@bottom-right`) ya no estorba,
  // pero se limpia para que no aparezca en ningun mensaje.
  return ahora.replace(/@[a-zA-Z-]+\s*/g, ' ');
}

// Pares selector/cuerpo de una hoja ya limpia, SIN entrar en los bloques anidados de cada regla.
// Devuelve tambien el indice donde empieza el cuerpo, para quien necesite saber si la regla vive
// dentro de otro bloque.
export function reglasDeclaradas(cssLimpio) {
  const reglas = [];
  const patron = /([^{}]+)\{/g;
  let m = patron.exec(cssLimpio);
  while (m !== null) {
    const desde = m.index + m[0].length;
    const hasta = finDelBloque(cssLimpio, desde);
    const cuerpo = cssLimpio.slice(desde, hasta);
    // Un selector que empieza por @ es una regla «at» (@media, @page, @font-face): no es un
    // selector de elementos y su cuerpo contiene otras reglas, de modo que no se devuelve como
    // regla, pero tampoco se salta: el barrido entra en el para encontrar las de dentro.
    const selector = m[1].trim();
    if (!selector.startsWith('@')) {
      reglas.push({ selector, cuerpo, desde, hasta });
      patron.lastIndex = hasta + 1;
    }
    m = patron.exec(cssLimpio);
  }
  return reglas;
}

// Verdadero si la lista de selectores contiene EXACTAMENTE el selector buscado. Comparar con una
// expresion regular no sirve: `\b` casa con el guion, de modo que `.doc-cierre` daria por bueno un
// `.doc-cierre-x`, que es otra regla y no protege nada. Lo encontro la auditoria del Paso 16.
export function declaraSelectorExacto(listaDeSelectores, buscado) {
  return listaDeSelectores
    .split(',')
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .includes(buscado);
}

// Ultimo valor declarado de una propiedad en un cuerpo de regla, o null si no se declara. Se
// devuelve el ULTIMO porque en CSS gana el ultimo; juzgar el primero daria por bueno un cuerpo que
// declara el valor correcto y a continuacion lo deshace. Tolera `!important` y la ultima
// declaracion sin punto y coma, que son CSS valido y no cambian nada.
export function ultimoValorDePropiedad(cuerpo, propiedad) {
  const patron = new RegExp(
    propiedad.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
      '\\s*:\\s*([^;!}]+?)\\s*(?:!\\s*important\\s*)?(?:;|$)',
    'gi',
  );
  let ultimo = null;
  let m = patron.exec(cuerpo);
  while (m !== null) {
    ultimo = m[1].trim();
    m = patron.exec(cuerpo);
  }
  return ultimo;
}
