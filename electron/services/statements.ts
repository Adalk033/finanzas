import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { settleStatements } from '../statement-settlement.js'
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
import { addMonths, boundedDate, latestCutOffDate, todayIso } from './dates.js'
import { ValidationError } from './errors.js'
import { syncMsiRemaining } from './msi.js'
import { mapTransaction, transactionSelect } from './transaction-records.js'
import { type Input, optionalDate, optionalMoneyToCents, requiredDate, requiredInteger } from './validation.js'

function mapStatement(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    instrumentId: toNumber(row.instrument_id),
    instrumentName: row.instrument_name ?? null,
    cutOffDate: row.cut_off_date,
    paymentDueDate: row.payment_due_date,
    totalAmount: fromCents(row.total_amount_cents),
    minimumPayment: fromCents(row.minimum_payment_cents),
    noInterestPayment: fromCents(row.no_interest_payment_cents),
    isPaid: toBoolean(row.is_paid),
    paidAmount: fromCents(row.paid_amount_cents),
    reconciliationApplied: toNumber(row.reconciliation_applied_cents) / 100,
    outstandingAmount: Math.max(
      toNumber(row.total_amount_cents) - toNumber(row.paid_amount_cents) - toNumber(row.reconciliation_applied_cents),
      0,
    ) / 100,
    paidDate: row.paid_date ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function statementSelect(where = ''): string {
  return `
    SELECT st.*, i.name AS instrument_name
    FROM credit_card_statements st
    JOIN financial_instruments i ON i.id = st.instrument_id
    ${where}
  `
}

function defaultPaymentDueDate(cutOffDate: string, paymentDueDay: number): string {
  const date = new Date(`${cutOffDate}T00:00:00Z`)
  const year = date.getUTCFullYear()
  const month = date.getUTCMonth()
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  let candidate = new Date(Date.UTC(year, month, Math.min(paymentDueDay, lastDay)))
  if (candidate.toISOString().slice(0, 10) <= cutOffDate) {
    const nextMonth = month + 1
    const nextYear = year + Math.floor(nextMonth / 12)
    const normalizedMonth = nextMonth % 12
    const nextLastDay = new Date(Date.UTC(nextYear, normalizedMonth + 1, 0)).getUTCDate()
    candidate = new Date(Date.UTC(nextYear, normalizedMonth, Math.min(paymentDueDay, nextLastDay)))
  }
  return candidate.toISOString().slice(0, 10)
}

function previousCutOffDate(cutOffDate: string): string {
  return addMonths(cutOffDate, -1, Number(cutOffDate.slice(8, 10)))
}

function statementMovementRows(
  db: Database.Database,
  instrumentId: number,
  cutOffDate: string,
): DbRow[] {
  const previous = previousCutOffDate(cutOffDate)
  const rows = db.prepare(`
    ${transactionSelect(`
      WHERE t.instrument_id = ?
        AND (
          (t.is_msi = 0 AND t.transaction_date > ? AND t.transaction_date <= ?)
          OR
          (t.is_msi = 1 AND t.msi_start_date <= ?)
        )
    `)}
    ORDER BY t.transaction_date DESC, t.id DESC
  `).all(instrumentId, previous, cutOffDate, cutOffDate) as DbRow[]
  return rows.filter((row) => {
    if (row.source_type === 'opening_balance') {
      return false
    }
    if (row.source_type === 'reconciliation') {
      return row.type === 'expense' && toBoolean(row.affects_balance)
    }
    if (!toBoolean(row.is_msi)) {
      return true
    }
    const start = new Date(`${String(row.msi_start_date)}T00:00:00Z`)
    const end = new Date(`${cutOffDate}T00:00:00Z`)
    const elapsed = (end.getUTCFullYear() - start.getUTCFullYear()) * 12
      + end.getUTCMonth() - start.getUTCMonth()
    return elapsed >= 0 && elapsed < toNumber(row.msi_months)
  })
}

function calculateStatementTotal(
  db: Database.Database,
  instrumentId: number,
  cutOffDate: string,
): number {
  const previous = previousCutOffDate(cutOffDate)
  const regular = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN type = 'expense' THEN amount_cents ELSE -amount_cents END), 0) AS total
    FROM transactions
    WHERE instrument_id = ? AND is_msi = 0 AND transaction_date > ? AND transaction_date <= ?
      AND COALESCE(source_type, '') <> 'opening_balance'
      AND (COALESCE(source_type, '') <> 'reconciliation' OR (type = 'expense' AND affects_balance = 1))
  `).get(instrumentId, previous, cutOffDate) as { total: number }
  const msiRows = db.prepare(`
    SELECT amount_cents, msi_start_date, msi_months, msi_monthly_amount_cents
    FROM transactions
    WHERE instrument_id = ? AND is_msi = 1 AND msi_start_date <= ?
  `).all(instrumentId, cutOffDate) as Array<{
    msi_start_date: string
    msi_months: number
    msi_monthly_amount_cents: number
    amount_cents: number
  }>
  let msiTotal = 0
  for (const row of msiRows) {
    const start = new Date(`${row.msi_start_date}T00:00:00Z`)
    const end = new Date(`${cutOffDate}T00:00:00Z`)
    const elapsed = (end.getUTCFullYear() - start.getUTCFullYear()) * 12
      + end.getUTCMonth() - start.getUTCMonth()
    if (elapsed >= 0 && elapsed < row.msi_months) {
      msiTotal += elapsed === row.msi_months - 1
        ? row.amount_cents - row.msi_monthly_amount_cents * (row.msi_months - 1)
        : row.msi_monthly_amount_cents
    }
  }
  return Math.max(0, toNumber(regular.total) + msiTotal)
}

type StatementCharge = { id: number; date: string; amountCents: number }

function calculateSettlements(db: Database.Database, instrumentId: number, charges: StatementCharge[]) {
  const payments = db.prepare(`
    SELECT id, transfer_date AS date, amount_cents AS amountCents,
           requested_statement_id AS requestedStatementId
    FROM transfers
    WHERE destination_instrument_id = ? AND type = 'card_payment'
    ORDER BY transfer_date, id
  `).all(instrumentId) as Array<{
    id: number; date: string; amountCents: number; requestedStatementId: number | null
  }>
  const balanceEntries = db.prepare(`
    SELECT source_type, transaction_date AS date, amount_cents AS amountCents
    FROM transactions
    WHERE instrument_id = ? AND (
      (source_type = 'opening_balance' AND type = 'expense')
      OR (source_type = 'reconciliation' AND type = 'income' AND affects_balance = 1)
    )
    ORDER BY transaction_date, id
  `).all(instrumentId) as Array<{ source_type: string; date: string; amountCents: number }>
  const settlements = settleStatements(
    charges,
    payments,
    balanceEntries.filter((entry) => entry.source_type === 'reconciliation'),
    balanceEntries.filter((entry) => entry.source_type === 'opening_balance'),
  )
  return { payments, settlements }
}

// Preview upcoming statements without creating records or changing payment allocations.
export function estimateCardPayments(db: Database.Database, today: string, throughDate: string) {
  const cards = db.prepare(`
    SELECT id, name, cut_off_day, payment_due_day FROM financial_instruments
    WHERE is_active = 1 AND type = 'credit_card' AND cut_off_day IS NOT NULL AND payment_due_day IS NOT NULL
  `).all() as Array<{ id: number; name: string; cut_off_day: number; payment_due_day: number }>
  const knownCharges = db.prepare(`
    SELECT id, cut_off_date AS date, total_amount_cents AS amountCents
    FROM credit_card_statements WHERE instrument_id = ? ORDER BY cut_off_date, id
  `)
  const estimates: Array<{ id: string; name: string; date: string; amountCents: number }> = []
  for (const card of cards) {
    const charges = knownCharges.all(card.id) as StatementCharge[]
    const dueDates = new Map<number, string>()
    let cutoff = latestCutOffDate(today, card.cut_off_day)
    while (cutoff <= throughDate) {
      const dueDate = defaultPaymentDueDate(cutoff, card.payment_due_day)
      if (dueDate > throughDate) break
      // A manually recorded statement may close on a different day of the same month.
      if (!charges.some((charge) => charge.date.slice(0, 7) === cutoff.slice(0, 7))) {
        const amountCents = calculateStatementTotal(db, card.id, cutoff)
        if (amountCents > 0) {
          // Negative IDs distinguish projections from real statements and targeted payments.
          const id = -(dueDates.size + 1)
          charges.push({ id, date: cutoff, amountCents })
          dueDates.set(id, dueDate)
        }
      }
      cutoff = addMonths(cutoff, 1, card.cut_off_day)
    }
    if (!dueDates.size) continue
    const { settlements } = calculateSettlements(db, card.id, charges)
    for (const [id, date] of dueDates) {
      const amountCents = settlements.get(id)!.remainingCents
      if (amountCents > 0) {
        estimates.push({ id: `card-estimate-${card.id}-${date}`, name: card.name, date, amountCents })
      }
    }
  }
  return estimates
}

export function refreshInstrumentStatements(db: Database.Database, instrumentId: number): void {
  const rows = db.prepare(`
    SELECT id, cut_off_date FROM credit_card_statements WHERE instrument_id = ?
    ORDER BY cut_off_date, id
  `).all(instrumentId) as Array<{ id: number; cut_off_date: string }>
  if (rows.length === 0) return

  const charges = rows.map((row) => ({
    id: row.id, date: row.cut_off_date, amountCents: calculateStatementTotal(db, instrumentId, row.cut_off_date),
  }))
  const { payments, settlements } = calculateSettlements(db, instrumentId, charges)

  const saveAllocation = db.prepare(`
    INSERT INTO statement_payment_allocations (transfer_id, statement_id, amount_cents)
    SELECT @transferId, @statementId, @amountCents
    WHERE NOT EXISTS (
      SELECT 1 FROM statement_payment_allocations
      WHERE transfer_id = @transferId AND statement_id = @statementId AND amount_cents = @amountCents
    )
    ON CONFLICT (transfer_id, statement_id) DO UPDATE SET amount_cents = excluded.amount_cents
  `)
  const deleteAllocation = db.prepare(`
    DELETE FROM statement_payment_allocations WHERE transfer_id = ? AND statement_id = ?
  `)
  const previousAllocations = db.prepare(`
    SELECT a.transfer_id, a.statement_id
    FROM statement_payment_allocations a JOIN transfers t ON t.id = a.transfer_id
    WHERE t.destination_instrument_id = ? AND t.type = 'card_payment'
  `).all(instrumentId) as Array<{ transfer_id: number; statement_id: number }>
  for (const allocation of previousAllocations) {
    if (!settlements.get(allocation.statement_id)?.payments.has(allocation.transfer_id)) {
      deleteAllocation.run(allocation.transfer_id, allocation.statement_id)
    }
  }

  const update = db.prepare(`
    UPDATE credit_card_statements
    SET total_amount_cents = @total, paid_amount_cents = @paid, reconciliation_applied_cents = @reconciled,
        is_paid = @isPaid, paid_date = @paidDate, updated_at = datetime('now')
    WHERE id = @id AND (
      total_amount_cents <> @total OR paid_amount_cents IS NOT @paid
      OR reconciliation_applied_cents <> @reconciled OR is_paid <> @isPaid OR paid_date IS NOT @paidDate
    )
  `)
  const dismissReminders = db.prepare(`
    UPDATE reminders SET is_dismissed = 1, updated_at = datetime('now')
    WHERE reference_type = 'statement' AND reference_id = ? AND is_dismissed = 0
  `)
  const firstAllocatedStatement = new Map<number, number>()
  for (const charge of charges) {
    const settlement = settlements.get(charge.id)!
    let paid = 0
    for (const [transferId, amountCents] of settlement.payments) {
      saveAllocation.run({ transferId, statementId: charge.id, amountCents })
      paid += amountCents
      if (!firstAllocatedStatement.has(transferId)) {
        firstAllocatedStatement.set(transferId, charge.id)
      }
    }
    update.run({
      id: charge.id,
      total: charge.amountCents,
      paid,
      reconciled: settlement.reconciliationCents,
      isPaid: Number(charge.amountCents > 0 && settlement.remainingCents === 0),
      paidDate: settlement.settledDate,
    })
    if (settlement.remainingCents === 0 && charge.amountCents > 0) {
      dismissReminders.run(charge.id)
    }
  }
  const updateTransfer = db.prepare(`
    UPDATE transfers SET statement_id = @statementId WHERE id = @id AND statement_id IS NOT @statementId
  `)
  for (const payment of payments) {
    updateTransfer.run({ id: payment.id, statementId: firstAllocatedStatement.get(payment.id) ?? null })
  }
}

export function ensureAutomaticStatements(db: Database.Database): void {
  const cards = db.prepare(`
    SELECT id, cut_off_day, payment_due_day
    FROM financial_instruments
    WHERE type = 'credit_card' AND is_active = 1
      AND cut_off_day IS NOT NULL AND payment_due_day IS NOT NULL
  `).all() as Array<{ id: number; cut_off_day: number; payment_due_day: number }>
  const earliestTransaction = db.prepare(`
    SELECT MIN(transaction_date) AS first_date FROM transactions WHERE instrument_id = ?
  `)
  const insert = db.prepare(`
    INSERT OR IGNORE INTO credit_card_statements (
      instrument_id, cut_off_date, payment_due_date
    ) VALUES (?, ?, ?)
  `)
  db.transaction(() => {
    for (const card of cards) {
      const latest = latestCutOffDate(todayIso(), card.cut_off_day)
      const earliest = earliestTransaction.get(card.id) as { first_date: string | null }
      let candidate = latest
      if (earliest.first_date) {
        const first = new Date(`${earliest.first_date}T00:00:00Z`)
        candidate = boundedDate(first.getUTCFullYear(), first.getUTCMonth(), card.cut_off_day)
        if (candidate < earliest.first_date) {
          candidate = addMonths(candidate, 1, card.cut_off_day)
        }
      }
      let generated = 0
      while (candidate <= latest && generated < 60) {
        insert.run(card.id, candidate, defaultPaymentDueDate(candidate, card.payment_due_day))
        candidate = addMonths(candidate, 1, card.cut_off_day)
        generated += 1
      }
    }
    const statementInstruments = db.prepare(`
      SELECT DISTINCT instrument_id FROM credit_card_statements
    `).all() as Array<{ instrument_id: number }>
    for (const { instrument_id } of statementInstruments) {
      refreshInstrumentStatements(db, instrument_id)
    }
    syncMsiRemaining(db)
  })()
}

export function listStatements(db: Database.Database, instrumentId?: number): Record<string, unknown>[] {
  ensureAutomaticStatements(db)
  const rows = instrumentId
    ? db.prepare(`${statementSelect('WHERE st.instrument_id = ?')} ORDER BY st.cut_off_date DESC`).all(instrumentId)
    : db.prepare(`${statementSelect()} ORDER BY st.cut_off_date DESC, st.id DESC`).all()
  return (rows as DbRow[]).map(mapStatement)
}

export function saveStatement(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  if (id) {
    const existing = requireEntity(db, 'credit_card_statements', id)
    const paymentDueDate = optionalDate(body, 'paymentDueDate') ?? String(existing.payment_due_date)
    const minimumPayment = body.minimumPayment === undefined
      ? toNullableNumber(existing.minimum_payment_cents)
      : optionalMoneyToCents(body, 'minimumPayment')
    const noInterestPayment = body.noInterestPayment === undefined
      ? toNullableNumber(existing.no_interest_payment_cents)
      : optionalMoneyToCents(body, 'noInterestPayment')
    db.prepare(`
      UPDATE credit_card_statements
      SET payment_due_date = ?, minimum_payment_cents = ?, no_interest_payment_cents = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      paymentDueDate, minimumPayment, noInterestPayment, id,
    )
  } else {
    const instrumentId = requiredInteger(body, 'instrumentId')
    const instrument = getInstrument(db, instrumentId)
    if (instrument.type !== 'credit_card') {
      throw new ValidationError(t('validation.statementsAreOnlyAvailableForCreditCards'))
    }
    const cutOffDate = requiredDate(body, 'cutOffDate')
    const paymentDueDate = optionalDate(body, 'paymentDueDate')
      ?? defaultPaymentDueDate(cutOffDate, toNumber(instrument.payment_due_day ?? 1))
    const minimumPayment = optionalMoneyToCents(body, 'minimumPayment')
    const noInterestPayment = optionalMoneyToCents(body, 'noInterestPayment')
    id = db.transaction(() => {
      const result = db.prepare(`
        INSERT INTO credit_card_statements (
          instrument_id, cut_off_date, payment_due_date, minimum_payment_cents, no_interest_payment_cents
        ) VALUES (?, ?, ?, ?, ?)
      `).run(instrumentId, cutOffDate, paymentDueDate, minimumPayment, noInterestPayment)
      refreshInstrumentStatements(db, instrumentId)
      return Number(result.lastInsertRowid)
    })()
  }
  return mapStatement(asRow(db.prepare(statementSelect('WHERE st.id = ?')).get(id)))
}

export function deleteStatement(db: Database.Database, id: number): { id: number } {
  return db.transaction(() => {
    const statement = requireEntity(db, 'credit_card_statements', id)
    const linked = db.prepare(`
      SELECT 1 FROM statement_payment_allocations WHERE statement_id = ? LIMIT 1
    `).get(id)
    if (linked) {
      throw new ValidationError(t('validation.aStatementWithAssociatedPaymentsCannotBeDeleted'))
    }
    db.prepare('DELETE FROM credit_card_statements WHERE id = ?').run(id)
    refreshInstrumentStatements(db, toNumber(statement.instrument_id))
    return { id }
  })()
}

export function listStatementMovements(db: Database.Database, statementId: number): Record<string, unknown>[] {
  const statement = requireEntity(db, 'credit_card_statements', statementId)
  return statementMovementRows(
    db,
    toNumber(statement.instrument_id),
    String(statement.cut_off_date),
  ).map(mapTransaction)
}
