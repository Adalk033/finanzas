import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { type DbRow, toNullableNumber, toNumber } from './database-rows.js'
import { ValidationError } from './errors.js'

export type InstrumentRow = DbRow & {
  id: number
  type: string
  current_amount_cents: number | null
  current_balance_cents: number | null
  credit_limit_cents: number | null
  currency_id: number
  linked_account_id: number | null
}

export function getInstrumentTotals(db: Database.Database) {
  return db.prepare(`
    SELECT
      COALESCE(SUM(CASE
        WHEN type = 'account' OR (type = 'debit_card' AND linked_account_id IS NULL)
        THEN current_amount_cents ELSE 0 END), 0) AS available,
      COALESCE(SUM(CASE WHEN type = 'credit_card' THEN MAX(current_balance_cents, 0) ELSE 0 END), 0) AS credit_debt,
      COALESCE(SUM(CASE WHEN type = 'credit_card' THEN available_credit_cents ELSE 0 END), 0) AS available_credit
    FROM financial_instruments WHERE is_active = 1
  `).get() as { available: number; credit_debt: number; available_credit: number }
}

export function getInstrument(db: Database.Database, id: number, requireActive = true): InstrumentRow {
  const row = db.prepare(`
    SELECT * FROM financial_instruments
    WHERE id = ? AND (? = 0 OR is_active = 1)
  `).get(id, Number(requireActive))
  if (!row) {
    throw new ValidationError(t('validation.theSelectedInstrumentDoesNotExistOrIs'))
  }
  return row as InstrumentRow
}

export function getBalanceInstrument(db: Database.Database, instrument: InstrumentRow): InstrumentRow {
  const linkedAccountId = toNullableNumber(instrument.linked_account_id)
  if (instrument.type !== 'debit_card' || linkedAccountId === null) {
    return instrument
  }
  return getInstrument(db, linkedAccountId, false)
}

export function applyInstrumentImpact(
  db: Database.Database,
  instrument: InstrumentRow,
  type: 'expense' | 'income',
  amountCents: number,
  direction: 1 | -1,
): void {
  instrument = getBalanceInstrument(db, instrument)
  const signed = (type === 'expense' ? 1 : -1) * amountCents * direction
  if (instrument.type === 'credit_card') {
    const balance = toNumber(instrument.current_balance_cents) + signed
    const limit = toNumber(instrument.credit_limit_cents)
    db.prepare(`
      UPDATE financial_instruments
      SET current_balance_cents = ?, available_credit_cents = MAX(? - ?, 0), updated_at = datetime('now')
      WHERE id = ?
    `).run(balance, limit, balance, instrument.id)
    return
  }

  const amount = toNumber(instrument.current_amount_cents) - signed
  db.prepare(`
    UPDATE financial_instruments
    SET current_amount_cents = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(amount, instrument.id)
}
