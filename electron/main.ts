import { updateApplicationMenu } from './application-menu.js'
import { getLanguage, isLanguage, setLanguage, t } from '../src/i18n/catalog.js'
import { loadLanguage, saveLanguage } from './language-preference.js'
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, ipcMain, Notification, powerMonitor, type IpcMainInvokeEvent } from 'electron'
import { IPC_CHANNELS } from './ipc-channels.js'
import { AUTOMATIC_BACKUP_LIMIT, createAutomaticBackups } from './automatic-backups.js'
import {
  backupLocalDb,
  closeLocalDb,
  initializeLocalDb,
  restoreLocalDb,
} from './local-db.js'
import {
  createDailyMaintenanceCheck,
  getLocalDatabaseInfo,
  exportTransactionsCsv,
  getDueReminderNotifications,
  handleLocalRequest,
  importTransactionsCsv,
  runLocalMaintenance,
  type LocalRequestPayload,
} from './local-service.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const shownNotificationIds = new Set<number>()
const checkDailyMaintenance = createDailyMaintenanceCheck()
let notificationErrorShown = false
let maintenanceErrorShown = false

function resolvePreloadPath(): string {
  const candidates = [
    path.join(__dirname, 'preload.cjs'),
    path.join(__dirname, 'preload.js'),
    path.join(process.cwd(), 'electron', 'preload.cjs'),
  ]
  const resolved = candidates.find((candidate) => fs.existsSync(candidate))
  if (!resolved) {
    throw new Error('No se encontro preload.cjs para inicializar el bridge de Electron.')
  }
  return resolved
}

function createMainWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#11141a',
    webPreferences: {
      preload: resolvePreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      sandbox: true,
    },
  })
  mainWindow.webContents.on('will-navigate', (event) => {
    event.preventDefault()
  })
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  const devServerUrl = process.env.VITE_DEV_SERVER_URL
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'))
  }
}

function isTrustedIpcEvent(event: IpcMainInvokeEvent): boolean {
  if (event.senderFrame !== event.sender.mainFrame) return false
  const url = event.senderFrame?.url ?? ''
  if (url.startsWith('file://')) return true
  const devServerUrl = process.env.VITE_DEV_SERVER_URL
  if (!devServerUrl) return false
  try {
    return new URL(url).origin === new URL(devServerUrl).origin
  } catch {
    return false
  }
}

function assertTrustedIpcEvent(event: IpcMainInvokeEvent): void {
  if (!isTrustedIpcEvent(event)) {
    throw new Error('Origen IPC no autorizado.')
  }
}

function showDueNotifications(): void {
  if (!Notification.isSupported()) return
  for (const reminder of getDueReminderNotifications()) {
    if (shownNotificationIds.has(reminder.id)) continue
    const notification = new Notification({
      title: reminder.title,
      body: reminder.body || t('desktop.youHaveAPendingFinancialReminder'),
      silent: true,
    })
    notification.on('click', () => {
      const mainWindow = BrowserWindow.getAllWindows()[0]
      mainWindow?.show()
      mainWindow?.focus()
    })
    notification.show()
    shownNotificationIds.add(reminder.id)
  }
}

function notifyAfterCommit(): void {
  try {
    showDueNotifications()
    notificationErrorShown = false
  } catch {
    if (!notificationErrorShown) {
      notificationErrorShown = true
      dialog.showErrorBox('Finanzas Lit', t('desktop.notificationsFailed'))
    }
  }
}

function updateDueItems(): void {
  try {
    if (!checkDailyMaintenance()) return
    maintenanceErrorShown = false
  } catch {
    if (!maintenanceErrorShown) {
      maintenanceErrorShown = true
      dialog.showErrorBox('Finanzas Lit', t('desktop.dailyMaintenanceFailed'))
    }
    return
  }
  for (const window of BrowserWindow.getAllWindows()) {
    window.webContents.send(IPC_CHANNELS.DAILY_MAINTENANCE_COMPLETED)
  }
  notifyAfterCommit()
}

function removeObsoleteConnectionDatabase(userDataPath: string): void {
  for (const suffix of ['', '-wal', '-shm']) {
    const obsoletePath = path.join(userDataPath, `config.sqlite${suffix}`)
    if (fs.existsSync(obsoletePath)) {
      fs.rmSync(obsoletePath, { force: true })
    }
  }
}

function protectDatabaseFiles(dbPath: string): void {
  if (process.platform === 'win32') {
    return
  }
  for (const suffix of ['', '-wal', '-shm']) {
    const filePath = `${dbPath}${suffix}`
    if (fs.existsSync(filePath)) {
      fs.chmodSync(filePath, 0o600)
    }
  }
}

function registerIpcHandlers(backups: ReturnType<typeof createAutomaticBackups>): void {
  ipcMain.handle(IPC_CHANNELS.GET_LANGUAGE, (event) => {
    assertTrustedIpcEvent(event)
    return { success: true, data: getLanguage() }
  })
  ipcMain.handle(IPC_CHANNELS.SET_LANGUAGE, (event, value: unknown) => {
    assertTrustedIpcEvent(event)
    if (!isLanguage(value)) {
      return { success: false, error: t('settings.unsupportedLanguage') }
    }
    if (value === getLanguage()) return { success: true, data: value }
    try {
      saveLanguage(app.getPath('userData'), value)
    } catch {
      return { success: false, error: t('settings.languageSaveFailed') }
    }
    setLanguage(value)
    updateApplicationMenu()
    // The renderer's navigation guard also blocks renderer-initiated reloads.
    event.sender.reload()
    return { success: true, data: value }
  })
  ipcMain.handle(
    IPC_CHANNELS.DATABASE_REQUEST,
    (event, payload: LocalRequestPayload) => {
      assertTrustedIpcEvent(event)
      const response = handleLocalRequest(payload)
      if (response.success) notifyAfterCommit()
      return response
    },
  )
  ipcMain.handle(IPC_CHANNELS.DATABASE_INFO, (event) => {
    assertTrustedIpcEvent(event)
    return {
      ...getLocalDatabaseInfo(),
      automaticBackups: { directory: backups.directory, limit: AUTOMATIC_BACKUP_LIMIT },
    }
  })
  ipcMain.handle(IPC_CHANNELS.DATABASE_BACKUP, async (event) => {
    assertTrustedIpcEvent(event)
    const result = await dialog.showSaveDialog({
      title: t('desktop.saveFinanzasLitBackup'),
      defaultPath: `finanzas-lit-${new Date().toISOString().slice(0, 10)}.sqlite`,
      filters: [{ name: 'SQLite', extensions: ['sqlite'] }],
    })
    if (result.canceled || !result.filePath) return { success: true, canceled: true }
    if (backups.isReservedPath(result.filePath)) {
      return { success: false, error: t('desktop.reservedBackupName') }
    }
    try {
      await backupLocalDb(result.filePath)
      return { success: true, path: result.filePath }
    } catch {
      return { success: false, error: t('desktop.theBackupCouldNotBeCreated') }
    }
  })
  ipcMain.handle(IPC_CHANNELS.DATABASE_RESTORE, async (event) => {
    assertTrustedIpcEvent(event)
    const result = await dialog.showOpenDialog({
      title: t('desktop.restoreFinanzasLitBackup'),
      defaultPath: backups.directory,
      properties: ['openFile'],
      filters: [{ name: 'SQLite', extensions: ['sqlite', 'db'] }],
    })
    if (result.canceled || !result.filePaths[0]) return { success: true, canceled: true }
    // A running SQLite backup must release the connection before it is replaced.
    if (backups.pending) await Promise.allSettled([backups.pending])
    try {
      restoreLocalDb(result.filePaths[0], runLocalMaintenance)
      shownNotificationIds.clear()
      notifyAfterCommit()
      return { success: true }
    } catch {
      return { success: false, error: t('desktop.theBackupIsInvalidOrCouldNotBe') }
    }
  })
  ipcMain.handle(IPC_CHANNELS.TRANSACTIONS_EXPORT_CSV, async (event) => {
    assertTrustedIpcEvent(event)
    const result = await dialog.showSaveDialog({
      title: t('desktop.exportTransactions'),
      defaultPath: `movimientos-${new Date().toISOString().slice(0, 10)}.csv`,
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    })
    if (result.canceled || !result.filePath) return { success: true, canceled: true }
    try {
      fs.writeFileSync(result.filePath, exportTransactionsCsv(), { encoding: 'utf8', mode: 0o600 })
      return { success: true, path: result.filePath }
    } catch {
      return { success: false, error: t('desktop.transactionsCouldNotBeExported') }
    }
  })
  ipcMain.handle(IPC_CHANNELS.TRANSACTIONS_IMPORT_CSV, async (event) => {
    assertTrustedIpcEvent(event)
    const result = await dialog.showOpenDialog({
      title: t('desktop.importTransactions'),
      properties: ['openFile'],
      filters: [{ name: 'CSV', extensions: ['csv'] }],
    })
    if (result.canceled || !result.filePaths[0]) return { success: true, canceled: true }
    try {
      const stat = fs.statSync(result.filePaths[0])
      if (stat.size > 20 * 1024 * 1024) {
        return { success: false, error: t('desktop.theCsvFileExceedsThe20MbLimit') }
      }
      return {
        success: true,
        ...importTransactionsCsv(fs.readFileSync(result.filePaths[0], 'utf8')),
      }
    } catch {
      return { success: false, error: t('desktop.theCsvIsInvalidOrCouldNotBe') }
    }
  })
}

async function startApp(): Promise<void> {
  if (!app.isPackaged) {
    // Electron uses userData to coordinate its single-instance lock.
    const devUserDataPath = path.join(app.getPath('appData'), 'Finanzas Lit Dev')
    fs.mkdirSync(devUserDataPath, { recursive: true, mode: 0o700 })
    app.setPath('userData', devUserDataPath)
  }
  if (!app.requestSingleInstanceLock()) {
    app.quit()
    return
  }

  await app.whenReady()
  if (process.platform !== 'win32') {
    process.umask(0o077)
  }
  if (app.isPackaged) {
    removeObsoleteConnectionDatabase(app.getPath('userData'))
  }
  setLanguage(loadLanguage(app.getPath('userData')))
  updateApplicationMenu()
  const dbPath = app.isPackaged
    ? path.join(app.getPath('userData'), 'finanzas.sqlite')
    : path.join(app.getAppPath(), 'finanzas.dev.sqlite')
  initializeLocalDb(dbPath)
  protectDatabaseFiles(dbPath)
  checkDailyMaintenance()
  const backups = createAutomaticBackups(app.getPath('userData'))
  let backupErrorShown = false
  const checkBackup = async (): Promise<void> => {
    try {
      await backups.run()
      backupErrorShown = false
    } catch {
      if (!backupErrorShown) {
        backupErrorShown = true
        dialog.showErrorBox('Finanzas Lit', t('desktop.automaticBackupFailed'))
      }
    }
  }
  registerIpcHandlers(backups)
  createMainWindow()
  notifyAfterCommit()
  void checkBackup()
  const checkDailyTasks = () => {
    updateDueItems()
    void checkBackup()
  }
  const timer = setInterval(checkDailyTasks, 60_000)
  powerMonitor.on('resume', checkDailyTasks)
  app.on('before-quit', (event) => {
    clearInterval(timer)
    powerMonitor.off('resume', checkDailyTasks)
    if (backups.pending) {
      event.preventDefault()
      void Promise.allSettled([backups.pending]).then(() => app.quit())
      return
    }
    closeLocalDb()
  })

  app.on('second-instance', () => {
    const mainWindow = BrowserWindow.getAllWindows()[0]
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore()
      }
      mainWindow.focus()
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow()
    }
  })
}

void startApp().catch(() => {
  closeLocalDb()
  console.error('No se pudo inicializar el almacenamiento local de Finanzas Lit.')
  dialog.showErrorBox(
    t('desktop.finanzasLitCouldNotStart'),
    t('desktop.localStorageCouldNotBeInitialized'),
  )
  app.quit()
})

app.on('window-all-closed', () => {
  app.quit()
})
