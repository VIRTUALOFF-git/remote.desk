/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "mock" — тестовые данные; иначе консоль работает с настоящим remote-service. */
  readonly VITE_API?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
