import { useQuery } from '@tanstack/react-query';
import { obtenerHoraServidor } from '../../api/horaServidor';

// Reloj de la barra superior. Muestra la hora del SERVIDOR, no la del equipo del operario
// (regla 4 de CLAUDE.md): toda marca temporal nace del reloj de la base. Se refresca cada
// 30 segundos consultando la funcion hora_servidor. Si la consulta falla, muestra un aviso
// discreto en lugar de una hora inventada.
function formatear(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const aaaa = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${aaaa} ${hh}:${mi}`;
}

export default function RelojServidor() {
  const { data, isError } = useQuery({
    queryKey: ['hora-servidor'],
    queryFn: obtenerHoraServidor,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });

  return (
    <div className="reloj">
      Hora del servidor
      <b>{isError ? 'sin conexión' : data ? formatear(data) : '—'}</b>
    </div>
  );
}
