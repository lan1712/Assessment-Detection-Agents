/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_STAGE_AUTH?: string
  readonly VITE_TV5_V2?: string
  readonly VITE_API_BASE_URL?: string
  readonly VITE_AUTH_MODE?: 'api' | 'mock'
}
