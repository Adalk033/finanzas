import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { type InstrumentRow, getBalanceInstrument, getInstrument } from './balances.js'
import { type DbRow, asRow, fromCents, requireEntity, toNullableNumber, toNumber } from './database-rows.js'
import { ValidationError } from './errors.js'
import { ensureAutomaticStatements, refreshInstrumentStatements } from './statements.js'
import {
  type Input,
  moneyToCents,
  optionalInteger,
  optionalString,
  requiredDate,
  requiredEnum,
  requiredInteger,
} from './validation.js'

const TRANSFER_TYPES = new Set(['card_payment', 'inter_account', 'other'])
export const AUTO_ADJUSTMENT_NOTE_PREFIX = 'AUTO_ADJUSTMENT_TRANSFER:'
export const AUTO_ADJUSTMENT_DESCRIPTION = 'Otros (por ajuste)'

export function mapTransfer(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    sourceInstrumentId: toNumber(row.source_instrument_id),
    sourceInstrumentName: row.source_instrument_name ?? null,
    sourceInstrumentType: row.source_instrument_type ?? null,
    destinationInstrumentId: toNumber(row.destination_instrument_id),
    destinationInstrumentName: row.destination_instrument_name ?? null,
    destinationInstrumentType: row.destination_instrument_type ?? null,
    amount: fromCents(row.amount_cents),
    currencyId: toNumber(row.currency_id),
    transferDate: row.transfer_date,
    type: row.type,
    statementId: toNullableNumber(row.statement_id),
    loanId: toNullableNumber(row.loan_id),
    description: row.description ?? null,
    notes: row.notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function transferSelect(where = ''): string {
  return `
    SELECT tr.*, source.name AS source_instrument_name, source.type AS source_instrument_type,
           destination.name AS destination_instrument_name, destination.type AS destination_instrument_type
    FROM transfers tr
    JOIN financial_instruments source ON source.id = tr.source_instrument_id
    JOIN financial_instruments destination ON destination.id = tr.destination_instrument_id
    ${where}
  `
}

function applyTransferImpact(
  db: Database.Database,
  source: InstrumentRow,
  destination: InstrumentRow,
  amountCents: number,
  direction: 1 | -1,
): void {
  source = getBalanceInstrument(db, source)
  destination = getBalanceInstrument(db, destination)
  if (source.type !== 'account' && source.type !== 'debit_card') {
    throw new ValidationError(t('validation.aTransferMustComeFromAnAccountOr'))
  }
  const sourceAmount = toNumber(source.current_amount_cents) - amountCents * direction
  db.prepare(`
    UPDATE financial_instruments
    SET current_amount_cents = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(sourceAmount, source.id)

  if (destination.type === 'credit_card') {
    const balance = Math.max(0, toNumber(destination.current_balance_cents) - amountCents * direction)
    const limit = toNumber(destination.credit_limit_cents)
    db.prepare(`
      UPDATE financial_instruments
      SET current_balance_cents = ?, available_credit_cents = MAX(? - ?, 0),
          updated_at = datetime('now')
      WHERE id = ?
    `).run(balance, limit, balance, destination.id)
  } else {
    const destinationAmount = toNumber(destination.current_amount_cents) + amountCents * direction
    db.prepare(`
      UPDATE financial_instruments
      SET current_amount_cents = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(destinationAmount, destination.id)
  }
}

function validateTransfer(db: Database.Database, body: Input, transferId?: number): {
  sourceId: number
  destinationId: number
  amountCents: number
  currencyId: number
  transferDate: string
  type: string
  statementId: number | null
  loanId: number | null
  description: string | null
  notes: string | null
} {
  const sourceId = requiredInteger(body, 'sourceInstrumentId')
  const destinationId = requiredInteger(body, 'destinationInstrumentId')
  if (sourceId === destinationId) {
    throw new ValidationError(t('validation.theSourceAndDestinationMustBeDifferent'))
  }
  const source = getInstrument(db, sourceId)
  const destination = getInstrument(db, destinationId)
  const sourceBalanceInstrument = getBalanceInstrument(db, source)
  const destinationBalanceInstrument = getBalanceInstrument(db, destination)
  if (sourceBalanceInstrument.id === destinationBalanceInstrument.id) {
    throw new ValidationError(t('validation.theSourceAndDestinationReferToTheSame'))
  }
  if (source.type !== 'account' && source.type !== 'debit_card') {
    throw new ValidationError(t('validation.theSourceMustBeAnAccountOrDebit'))
  }
  const type = requiredEnum(body, 'type', TRANSFER_TYPES)
  if (type === 'card_payment' && destination.type !== 'credit_card') {
    throw new ValidationError(t('validation.aCardPaymentMustGoToACredit'))
  }
  if (destination.type === 'credit_card' && type !== 'card_payment') {
    throw new ValidationError(t('validation.transfersToACreditCardMustBeRecorded'))
  }
  const amountCents = moneyToCents(body.amount, 'amount')
  if (type === 'card_payment') {
    let payableBalance = toNumber(destination.current_balance_cents)
    let sourceAvailable = toNumber(sourceBalanceInstrument.current_amount_cents)
    if (transferId) {
      const previous = requireEntity(db, 'transfers', transferId)
      if (previous.type === 'card_payment') {
        const previousAmount = toNumber(previous.amount_cents)
        if (toNumber(previous.destination_instrument_id) === destinationId) {
          payableBalance += previousAmount
        }
        const previousSource = getBalanceInstrument(
          db,
          getInstrument(db, toNumber(previous.source_instrument_id), false),
        )
        if (previousSource.id === sourceBalanceInstrument.id) {
          sourceAvailable += previousAmount
        }
      }
    }
    if (amountCents > payableBalance) {
      throw new ValidationError(t('validation.thePaymentCannotExceedTheCurrentCardBalance'))
    }
    if (amountCents > sourceAvailable) {
      throw new ValidationError(t('validation.theSourceAccountHasInsufficientFundsForThis'))
    }
  }
  const transferDate = requiredDate(body, 'transferDate')
  const statementId = optionalInteger(body, 'statementId')
  if (statementId !== null) {
    const statement = requireEntity(db, 'credit_card_statements', statementId)
    if (toNumber(statement.instrument_id) !== destinationId) {
      throw new ValidationError(t('validation.theStatementDoesNotBelongToTheDestination'))
    }
  }
  const loanId = optionalInteger(body, 'loanId')
  if (loanId !== null) {
    requireEntity(db, 'loans', loanId)
  }
  const currencyId = requiredInteger(body, 'currencyId')
  if (
    currencyId !== toNumber(sourceBalanceInstrument.currency_id)
    || currencyId !== toNumber(destinationBalanceInstrument.currency_id)
  ) {
    throw new ValidationError(t('validation.transfersRequireInstrumentsInTheSameCurrency'))
  }
  if (type === 'loan_payment' && loanId === null) {
    throw new ValidationError(t('validation.aLoanPaymentMustSpecifyTheAssociatedLoan'))
  }
  return {
    sourceId,
    destinationId,
    amountCents,
    currencyId,
    transferDate,
    type,
    statementId,
    loanId,
    description: optionalString(body, 'description', 255),
    notes: optionalString(body, 'notes', 2000),
  }
}

export function listTransfers(db: Database.Database, instrumentId?: number): Record<string, unknown>[] {
  const rows = instrumentId
    ? db.prepare(`${transferSelect('WHERE tr.source_instrument_id = ? OR tr.destination_instrument_id = ?')} ORDER BY tr.transfer_date DESC, tr.id DESC`)
      .all(instrumentId, instrumentId)
    : db.prepare(`${transferSelect()} ORDER BY tr.transfer_date DESC, tr.id DESC`).all()
  return (rows as DbRow[]).map(mapTransfer)
}

export function saveTransfer(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const operation = db.transaction(() => {
    const input = validateTransfer(db, body, id)
    const statementId = input.type === 'card_payment' ? null : input.statementId
    const requestedStatementId = input.type === 'card_payment' ? input.statementId : null
    let previousCardId: number | null = null
    if (id) {
      const previous = requireEntity(db, 'transfers', id)
      if (previous.type === 'card_payment') {
        previousCardId = toNumber(previous.destination_instrument_id)
      }
      db.prepare('DELETE FROM statement_payment_allocations WHERE transfer_id = ?').run(id)
      applyTransferImpact(
        db,
        getInstrument(db, toNumber(previous.source_instrument_id), false),
        getInstrument(db, toNumber(previous.destination_instrument_id), false),
        toNumber(previous.amount_cents),
        -1,
      )
      db.prepare(`
        UPDATE transfers
        SET source_instrument_id = ?, destination_instrument_id = ?, amount_cents = ?,
            currency_id = ?, transfer_date = ?, type = ?, statement_id = ?, requested_statement_id = ?, loan_id = ?,
            description = ?, notes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        input.sourceId, input.destinationId, input.amountCents, input.currencyId,
        input.transferDate, input.type, statementId, requestedStatementId, input.loanId,
        input.description, input.notes, id,
      )
    } else {
      const result = db.prepare(`
        INSERT INTO transfers (
          source_instrument_id, destination_instrument_id, amount_cents, currency_id,
          transfer_date, type, statement_id, requested_statement_id, loan_id, description, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        input.sourceId, input.destinationId, input.amountCents, input.currencyId,
        input.transferDate, input.type, statementId, requestedStatementId, input.loanId,
        input.description, input.notes,
      )
      id = Number(result.lastInsertRowid)
    }
    applyTransferImpact(
      db,
      getInstrument(db, input.sourceId),
      getInstrument(db, input.destinationId),
      input.amountCents,
      1,
    )
    if (input.type === 'card_payment') {
      ensureAutomaticStatements(db)
    } else if (previousCardId !== null) {
      refreshInstrumentStatements(db, previousCardId)
    }
  })
  operation()
  return mapTransfer(asRow(db.prepare(transferSelect('WHERE tr.id = ?')).get(id)))
}

export function deleteTransfer(db: Database.Database, id: number): { id: number } {
  const operation = db.transaction(() => {
    const row = requireEntity(db, 'transfers', id)
    applyTransferImpact(
      db,
      getInstrument(db, toNumber(row.source_instrument_id), false),
      getInstrument(db, toNumber(row.destination_instrument_id), false),
      toNumber(row.amount_cents),
      -1,
    )
    db.prepare('DELETE FROM transfers WHERE id = ?').run(id)
    if (row.type === 'card_payment') {
      refreshInstrumentStatements(db, toNumber(row.destination_instrument_id))
    }
  })
  operation()
  return { id }
}
