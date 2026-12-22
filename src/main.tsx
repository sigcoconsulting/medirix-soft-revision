import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './estilos/tokens.css';
import './estilos/fuentes.css';
import './estilos/tailwind.css';
import './estilos/aplicacion.css';
import './estilos/impresion.css';
import App from './App';
import { ProveedorSesion } from './contexto/SesionContexto';

const clienteConsultas = new QueryClient();

const contenedor = document.getElementById('raiz');
if (!contenedor) {
  throw new Error('No se encontro el elemento raiz en index.html');
}

createRoot(contenedor).render(
  <StrictMode>
    <QueryClientProvider client={clienteConsultas}>
      <ProveedorSesion>
        <App />
      </ProveedorSesion>
    </QueryClientProvider>
  </StrictMode>,
);
