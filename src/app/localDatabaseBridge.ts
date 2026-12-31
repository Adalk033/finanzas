import { t } from '../i18n/catalog'
import type { ApiResponse, DatabaseInfo } from '../types/config'

export type LocalRequestPayload = {
  path: string
  method?: string
  body?: string
}

export type LocalDatabaseBridge = {
  onDailyMaintenance: (callback: () => void) => () => void
  request: (payload: LocalRequestPayload) => Promise<ApiResponse<unknown>>
  getInfo: () => Promise<DatabaseInfo>
  backup: () => Promise<FileActionResult>
  restore: () => Promise<FileActionResult>
  exportCsv: () => Promise<FileActionResult>
  importCsv: () => Promise<FileActionResult>
}

export type FileActionResult = {
  success: boolean
  canceled?: boolean
  path?: string
  imported?: number
  skipped?: number
  error?: string
}

type ElectronWindow = Window & {
  localDatabase?: LocalDatabaseBridge
}

export const MISSING_DATABASE_BRIDGE_MESSAGE =
  t('feedback.localStorageIsUnavailableOpenTheDesktopApp')

export function getLocalDatabaseBridge(): LocalDatabaseBridge | null {
  return (window as ElectronWindow).localDatabase ?? null
}
