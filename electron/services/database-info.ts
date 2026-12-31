import type Database from 'better-sqlite3'
import type { DatabaseInfo } from '../../src/types/config.js'
import { getDatabase, getDatabasePath } from '../local-db.js'

export function databaseInfo(db: Database.Database): DatabaseInfo {
  const schema = db.prepare(`
    SELECT value FROM app_metadata WHERE key = 'schema_version'
  `).get() as { value: string } | undefined
  const counts = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM banks) AS banks,
      (SELECT COUNT(*) FROM financial_instruments) AS instruments,
      (SELECT COUNT(*) FROM transactions) AS transactions
  `).get() as { banks: number; instruments: number; transactions: number }
  return {
    path: getDatabasePath(),
    schemaVersion: schema?.value ?? '1',
    journalMode: String(db.pragma('journal_mode', { simple: true })),
    banks: counts.banks,
    instruments: counts.instruments,
    transactions: counts.transactions,
  }
}

export function getLocalDatabaseInfo(): DatabaseInfo {
  return databaseInfo(getDatabase())
}
