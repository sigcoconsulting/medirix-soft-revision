import { describe, expect, it, vi } from 'vitest';

// El cliente real no se necesita: estas pruebas ejercitan funciones puras de la capa de exportacion.
vi.mock('./cliente', () => ({ cliente: { rpc: vi.fn() } }));

const { nombreArchivoExportacion, serializarExportacion } = await import('./exportacion');
import type { ManifiestoExportacion } from './exportacion';

// =================================================================================================
// NOMBRE Y FORMA DEL ARCHIVO DE EXPORTACION (Paso 17B, decision E3)
// =================================================================================================
// El nombre es medirix-exportacion-SIGLA-AAAAMMDD-HHMM.json y la fecha sale de `marca_archivo`, que
// calcula la BASE en la zona de la institucion: el reloj del equipo no interviene (regla 4).

function manifiesto(parcial: Partial<ManifiestoExportacion> = {}): ManifiestoExportacion {
  return {
    formato: 'medirix-exportacion',
    version_formato: 1,
    exportacion_id: 7,
    fecha_hora: '2026-11-26T19:05:00+00:00',
    zona_horaria: 'America/Bogota',
    fecha_hora_institucional: '2026-11-26T14:05:00',
    marca_archivo: '20261126-1405',
    usuario: {
      id: 'u1',
      nombre_completo: 'Ana Ruiz',
      correo: 'ana@ips.co',
      rol: 'lider_almacen',
    },
    institucion: { sigla: 'LV', razon_social: 'IPS Ejemplo Salud' },
    version_esquema: '0046_stock_minimo_institucional.sql',
    conteo_por_tabla: { 'public.usuario': 3 },
    total_registros: 3,
    ...parcial,
  };
}

const PATRON = /^medirix-exportacion-[A-Z0-9]+-\d{8}-\d{4}\.json$/;

describe('nombre del archivo de exportación', () => {
  it('sigue el patrón medirix-exportacion-SIGLA-AAAAMMDD-HHMM.json con la marca de la base', () => {
    const nombre = nombreArchivoExportacion(manifiesto());
    expect(nombre).toBe('medirix-exportacion-LV-20261126-1405.json');
    expect(nombre).toMatch(PATRON);
  });

  it('normaliza una sigla con tildes, espacios o signos y conserva el patrón', () => {
    const nombre = nombreArchivoExportacion(
      manifiesto({ institucion: { sigla: 'Ejé m/1', razon_social: null } }),
    );
    expect(nombre).toBe('medirix-exportacion-EJEM1-20261126-1405.json');
    expect(nombre).toMatch(PATRON);
  });

  it('no omite la sigla cuando la institución no la declaró', () => {
    const nombre = nombreArchivoExportacion(
      manifiesto({ institucion: { sigla: null, razon_social: null } }),
    );
    expect(nombre).toBe('medirix-exportacion-SINSIGLA-20261126-1405.json');
  });

  it('no toma la fecha del reloj del equipo si la marca de la base falta o viene mal formada', () => {
    const nombre = nombreArchivoExportacion(manifiesto({ marca_archivo: '' }));
    expect(nombre).toBe('medirix-exportacion-LV-00000000-0000.json');
    expect(nombre).toMatch(PATRON);
  });
});

describe('forma del archivo', () => {
  it('escribe el manifiesto al inicio, antes de los datos, con sangría legible', () => {
    // La base devuelve jsonb, que ordenaria «datos» antes que «manifiesto».
    const texto = serializarExportacion({
      datos: { 'public.usuario': [{ id: 'u1' }] },
      manifiesto: manifiesto(),
    } as never);
    expect(texto.indexOf('"manifiesto"')).toBeLessThan(texto.indexOf('"datos"'));
    expect(texto.startsWith('{\n  "manifiesto"')).toBe(true);
    expect(JSON.parse(texto).datos['public.usuario']).toHaveLength(1);
  });
});
