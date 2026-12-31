import type { Language } from '../i18n/catalog'
import type { ApiResponse } from './config'
import type { LocalDatabaseBridge } from '../app/localDatabaseBridge'

declare global {
  interface Window {
    localDatabase?: LocalDatabaseBridge
    languagePreferences?: {
      get: () => Promise<ApiResponse<Language>>
      set: (language: Language) => Promise<ApiResponse<Language>>
    }
  }
}

export {}
