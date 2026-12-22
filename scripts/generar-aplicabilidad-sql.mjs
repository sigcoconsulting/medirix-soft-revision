// Regenera supabase/funciones/0003_validar_aplicabilidad.sql desde la fuente unica
// src/dominio/aplicabilidad.matriz.json. Ejecutar tras cualquier cambio a la matriz:
//   npm run generar:aplicabilidad
// Despues, el verificador (cableado en los runners de base de datos y en `npm run verificar`)
// confirmara que el archivo comiteado coincide con el JSON.

import { writeFileSync } from 'node:fs';
import { generarSql, RUTA_SQL } from './_aplicabilidad-sql.mjs';

const contenido = generarSql();
writeFileSync(RUTA_SQL, contenido, 'utf8');
console.log(
  'Generado supabase/funciones/0003_validar_aplicabilidad.sql desde la matriz.',
);
