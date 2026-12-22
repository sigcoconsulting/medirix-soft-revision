/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_URL_BASE_DATOS: string;
  readonly VITE_CLAVE_PUBLICA: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module '*.svg' {
  const contenido: string;
  export default contenido;
}
