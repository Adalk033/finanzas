import fs from 'node:fs'
import path from 'node:path'
import { backupLocalDb, verifyLocalBackup } from './local-db.js'
import { todayIso } from './services/dates.js'

export const AUTOMATIC_BACKUP_LIMIT = 30
const AUTOMATIC_NAME = /^finanzas-lit-auto-\d{4}-\d{2}-\d{2}\.sqlite$/

function pruneBackups(directory: string, currentName: string): void {
  const previous = fs.readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== currentName && AUTOMATIC_NAME.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .reverse()
  for (const name of previous.slice(AUTOMATIC_BACKUP_LIMIT - 1)) {
    fs.unlinkSync(path.join(directory, name))
  }
}

async function saveDailyBackup(directory: string, date: string): Promise<void> {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 })
  if (!fs.lstatSync(directory).isDirectory()) throw new Error('Directorio de respaldos no válido.')
  if (process.platform !== 'win32') fs.chmodSync(directory, 0o700)
  const name = `finanzas-lit-auto-${date}.sqlite`
  const destination = path.join(directory, name)
  const existing = fs.lstatSync(destination, { throwIfNoEntry: false })
  if (existing) {
    if (!existing.isFile()) throw new Error('Destino de respaldo no válido.')
    verifyLocalBackup(destination)
  } else {
    const staging = fs.mkdtempSync(path.join(directory, '.pending-'))
    try {
      const snapshot = path.join(staging, name)
      await backupLocalDb(snapshot)
      verifyLocalBackup(snapshot)
      // Only publish a complete, validated file on the same filesystem.
      fs.renameSync(snapshot, destination)
    } finally {
      fs.rmSync(staging, { recursive: true, force: true })
    }
  }
  pruneBackups(directory, name)
}

export function createAutomaticBackups(userDataPath: string) {
  const directory = path.join(userDataPath, 'backups')
  let completedDate = ''
  let pending: Promise<void> | undefined

  function run(): Promise<void> {
    const date = todayIso()
    if (pending) return pending
    if (completedDate === date) return Promise.resolve()
    pending = saveDailyBackup(directory, date)
      .then(() => { completedDate = date })
      .finally(() => { pending = undefined })
    return pending
  }

  return {
    directory,
    run,
    isReservedPath: (filePath: string) =>
      path.resolve(path.dirname(filePath)) === path.resolve(directory) && AUTOMATIC_NAME.test(path.basename(filePath)),
    get pending() { return pending },
  }
}
