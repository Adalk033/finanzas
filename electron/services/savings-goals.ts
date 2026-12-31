import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { getInstrument } from './balances.js'
import {
  type DbRow,
  asRow,
  fromCents,
  requireEntity,
  toBoolean,
  toNullableNumber,
  toNumber,
} from './database-rows.js'
import { ValidationError } from './errors.js'
import {
  type Input,
  moneyToCents,
  optionalDate,
  optionalInteger,
  optionalString,
  requiredBoolean,
  requiredString,
} from './validation.js'

function mapSavingsGoal(row: DbRow): Record<string, unknown> {
  const target = toNumber(row.target_amount_cents)
  const current = toNumber(row.current_amount_cents)
  return {
    id: toNumber(row.id),
    name: row.name,
    targetAmount: fromCents(target),
    currentAmount: fromCents(current),
    targetDate: row.target_date ?? null,
    instrumentId: toNullableNumber(row.instrument_id),
    instrumentName: row.instrument_name ?? null,
    progressPercent: target > 0 ? Math.min(100, Math.round((current / target) * 10_000) / 100) : 0,
    notes: row.notes ?? null,
    isActive: toBoolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listSavingsGoals(db: Database.Database): Record<string, unknown>[] {
  return (db.prepare(`
    SELECT g.*, i.name AS instrument_name
    FROM savings_goals g
    LEFT JOIN financial_instruments i ON i.id = g.instrument_id
    ORDER BY g.is_active DESC, g.target_date, g.name
  `).all() as DbRow[]).map(mapSavingsGoal)
}

export function saveSavingsGoal(
  db: Database.Database,
  body: Input,
  id?: number,
): Record<string, unknown> {
  const instrumentId = optionalInteger(body, 'instrumentId')
  if (instrumentId !== null) {
    const instrument = getInstrument(db, instrumentId)
    if (instrument.type === 'credit_card') {
      throw new ValidationError(t('validation.aGoalMustBeLinkedToASavings'))
    }
  }
  const values = {
    name: requiredString(body, 'name', 150),
    targetAmountCents: moneyToCents(body.targetAmount, 'targetAmount'),
    currentAmountCents: moneyToCents(body.currentAmount, 'currentAmount', true),
    targetDate: optionalDate(body, 'targetDate'),
    instrumentId,
    notes: optionalString(body, 'notes', 2000),
    isActive: requiredBoolean(body, 'isActive', true),
  }
  if (id) {
    requireEntity(db, 'savings_goals', id)
    db.prepare(`
      UPDATE savings_goals
      SET name = ?, target_amount_cents = ?, current_amount_cents = ?,
          target_date = ?, instrument_id = ?, notes = ?, is_active = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      values.name, values.targetAmountCents, values.currentAmountCents,
      values.targetDate, values.instrumentId, values.notes, Number(values.isActive), id,
    )
  } else {
    const result = db.prepare(`
      INSERT INTO savings_goals (
        name, target_amount_cents, current_amount_cents, target_date,
        instrument_id, notes, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      values.name, values.targetAmountCents, values.currentAmountCents,
      values.targetDate, values.instrumentId, values.notes, Number(values.isActive),
    )
    id = Number(result.lastInsertRowid)
  }
  return mapSavingsGoal(asRow(db.prepare(`
    SELECT g.*, i.name AS instrument_name
    FROM savings_goals g
    LEFT JOIN financial_instruments i ON i.id = g.instrument_id
    WHERE g.id = ?
  `).get(id)))
}

export function deleteSavingsGoal(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'savings_goals', id)
  db.prepare(`
    UPDATE savings_goals SET is_active = 0, updated_at = datetime('now') WHERE id = ?
  `).run(id)
  return { id }
}
