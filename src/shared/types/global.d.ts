import type { PosApi } from './pos-api'

declare global {
  interface Window {
    posApi: PosApi
    api: PosApi
  }
}

export {}
