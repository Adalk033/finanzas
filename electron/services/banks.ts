import type Database from 'better-sqlite3'
import { type DbRow, asRow, requireEntity, toBoolean, toNumber } from './database-rows.js'
import { type Input, optionalString, requiredBoolean, requiredString } from './validation.js'

function mapBank(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    name: row.name,
    shortName: row.short_name ?? null,
    isActive: toBoolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listBanks(db: Database.Database): Record<string, unknown>[] {
  return (db.prepare('SELECT * FROM banks ORDER BY is_active DESC, name').all() as DbRow[]).map(mapBank)
}

export function saveBank(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const name = requiredString(body, 'name', 100)
  const shortName = optionalString(body, 'shortName', 20)
  const isActive = requiredBoolean(body, 'isActive', true)

  if (id) {
    requireEntity(db, 'banks', id)
    db.prepare(`
      UPDATE banks
      SET name = ?, short_name = ?, is_active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(name, shortName, Number(isActive), id)
  } else {
    const result = db.prepare(`
      INSERT INTO banks (name, short_name, is_active)
      VALUES (?, ?, ?)
    `).run(name, shortName, Number(isActive))
    id = Number(result.lastInsertRowid)
  }
  return mapBank(asRow(db.prepare('SELECT * FROM banks WHERE id = ?').get(id)))
}

export function deleteBank(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'banks', id)
  db.prepare(`
    UPDATE banks SET is_active = 0, updated_at = datetime('now') WHERE id = ?
  `).run(id)
  db.prepare(`
    UPDATE financial_instruments SET is_active = 0, updated_at = datetime('now') WHERE bank_id = ?
  `).run(id)
  return { id }
}
