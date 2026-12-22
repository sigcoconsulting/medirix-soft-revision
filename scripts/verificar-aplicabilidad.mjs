// Verifica que supabase/funciones/0003_validar_aplicabilidad.sql coincida con la fuente unica
// src/dominio/aplicabilidad.matriz.json. No toca la base de datos. Sale con codigo 1 y un
// mensaje ruidoso si divergen, de modo que ningun cambio a la matriz pueda quedar a medias.
//   npm run verificar:aplicabilidad

import { verificarAplicabilidad } from './_aplicabilidad-sql.mjs';

const { ok, mensaje } = verificarAplicabilidad();
if (ok) {
  console.log('OK: ' + mensaje);
  process.exit(0);
}
console.error('\n  FALLO DE MATRIZ DE APLICABILIDAD\n  ' + mensaje + '\n');
process.exit(1);
