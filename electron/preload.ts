import type { Language } from '../src/i18n/catalog.js'
import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from './ipc-channels.js'
import type { ApiResponse, DatabaseInfo } from '../src/types/config.js'
import type { LocalRequestPayload } from './local-service.js'

contextBridge.exposeInMainWorld('localDatabase', {
  onDailyMaintenance: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on(IPC_CHANNELS.DAILY_MAINTENANCE_COMPLETED, listener)
    return () => ipcRenderer.removeListener(IPC_CHANNELS.DAILY_MAINTENANCE_COMPLETED, listener)
  },
  request: (payload: LocalRequestPayload): Promise<ApiResponse<unknown>> =>
    ipcRenderer.invoke(IPC_CHANNELS.DATABASE_REQUEST, payload),
  getInfo: (): Promise<DatabaseInfo> =>
    ipcRenderer.invoke(IPC_CHANNELS.DATABASE_INFO),
  backup: (): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke(IPC_CHANNELS.DATABASE_BACKUP),
  restore: (): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke(IPC_CHANNELS.DATABASE_RESTORE),
  exportCsv: (): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke(IPC_CHANNELS.TRANSACTIONS_EXPORT_CSV),
  importCsv: (): Promise<Record<string, unknown>> =>
    ipcRenderer.invoke(IPC_CHANNELS.TRANSACTIONS_IMPORT_CSV),
})

contextBridge.exposeInMainWorld('languagePreferences', {
  get: (): Promise<ApiResponse<Language>> => ipcRenderer.invoke(IPC_CHANNELS.GET_LANGUAGE),
  set: (language: Language): Promise<ApiResponse<Language>> =>
    ipcRenderer.invoke(IPC_CHANNELS.SET_LANGUAGE, language),
})
