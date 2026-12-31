import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { getBalanceInstrument, getInstrument } from './balances.js'
import {
  type DbRow,
  asRow,
  fromCents,
  requireEntity,
  toBoolean,
  toNullableNumber,
  toNumber,
} from './database-rows.js'
import { todayIso } from './dates.js'
import { ValidationError } from './errors.js'
import { saveTransaction } from './transactions.js'
import {
  type Input,
  moneyToCents,
  optionalInteger,
  optionalMoneyToCents,
  optionalRate,
  optionalString,
  requiredBoolean,
  requiredDate,
  requiredEnum,
  requiredInteger,
  requiredString,
} from './validation.js'

const LAST_FOUR = /^\d{4}$/
const INSTRUMENT_TYPES = new Set(['credit_card', 'debit_card', 'account'])

export function mapInstrument(row: DbRow): Record<string, unknown> {
  const creditLimit = toNumber(row.credit_limit_cents)
  const creditUtilization = row.type === 'credit_card' && creditLimit > 0
    ? Math.round(Math.max(toNumber(row.current_balance_cents), 0) / creditLimit * 10_000) / 100
    : null

  return {
    id: toNumber(row.id),
    bankId: toNumber(row.bank_id),
    bankName: row.bank_name ?? null,
    name: row.name,
    type: row.type,
    lastFour: row.last_four ?? null,
    currencyId: toNumber(row.currency_id),
    creditLimit: fromCents(row.credit_limit_cents),
    currentBalance: fromCents(row.current_balance_cents),
    availableCredit: fromCents(row.available_credit_cents),
    creditUtilization,
    cutOffDay: toNullableNumber(row.cut_off_day),
    paymentDueDay: toNullableNumber(row.payment_due_day),
    annualRate: toNullableNumber(row.annual_rate),
    currentAmount: fromCents(row.linked_current_amount_cents ?? row.current_amount_cents),
    linkedAccountId: toNullableNumber(row.linked_account_id),
    linkedAccountName: row.linked_account_name ?? null,
    notes: row.notes ?? null,
    isActive: toBoolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function instrumentSelect(where = ''): string {
  return `
    SELECT i.*, b.name AS bank_name, linked.name AS linked_account_name,
           linked.current_amount_cents AS linked_current_amount_cents
    FROM financial_instruments i
    JOIN banks b ON b.id = i.bank_id
    LEFT JOIN financial_instruments linked ON linked.id = i.linked_account_id
    ${where}
  `
}

function validateInstrument(body: Input): {
  bankId: number
  name: string
  type: string
  lastFour: string | null
  currencyId: number
  creditLimit: number | null
  currentBalance: number | null
  cutOffDay: number | null
  paymentDueDay: number | null
  annualRate: number | null
  currentAmount: number | null
  linkedAccountId: number | null
  notes: string | null
  isActive: boolean
} {
  const type = requiredEnum(body, 'type', INSTRUMENT_TYPES)
  const lastFour = optionalString(body, 'lastFour', 4)
  if (lastFour && !LAST_FOUR.test(lastFour)) {
    throw new ValidationError(t('validation.enterExactlyFourDigits'))
  }
  const creditLimit = type === 'credit_card' ? optionalMoneyToCents(body, 'creditLimit') : null
  const currentBalance = type === 'credit_card'
    ? (optionalMoneyToCents(body, 'currentBalance') ?? 0)
    : null
  if (type === 'credit_card' && creditLimit === null) {
    throw new ValidationError(t('validation.aCreditLimitIsRequiredForCreditCards'))
  }
  return {
    bankId: requiredInteger(body, 'bankId'),
    name: requiredString(body, 'name', 100),
    type,
    lastFour,
    currencyId: requiredInteger(body, 'currencyId'),
    creditLimit,
    currentBalance,
    cutOffDay: type === 'credit_card' ? optionalInteger(body, 'cutOffDay', 1, 31) : null,
    paymentDueDay: type === 'credit_card' ? optionalInteger(body, 'paymentDueDay', 1, 31) : null,
    annualRate: type === 'credit_card' ? optionalRate(body, 'annualRate') : null,
    currentAmount: type === 'credit_card' ? null : (optionalMoneyToCents(body, 'currentAmount') ?? 0),
    linkedAccountId: type === 'debit_card' ? optionalInteger(body, 'linkedAccountId') : null,
    notes: optionalString(body, 'notes', 2000),
    isActive: requiredBoolean(body, 'isActive', true),
  }
}

export function listInstruments(db: Database.Database, bankId?: number): Record<string, unknown>[] {
  const rows = bankId
    ? db.prepare(`${instrumentSelect('WHERE i.bank_id = ?')} ORDER BY i.is_active DESC, i.name`).all(bankId)
    : db.prepare(`${instrumentSelect()} ORDER BY b.name, i.is_active DESC, i.name`).all()
  return (rows as DbRow[]).map(mapInstrument)
}

export function saveInstrument(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const input = validateInstrument(body)
  const bank = db.prepare('SELECT id FROM banks WHERE id = ? AND is_active = 1').get(input.bankId)
  if (!bank) {
    throw new ValidationError(t('validation.theSelectedBankDoesNotExistOrIs'))
  }
  const currency = db.prepare('SELECT id FROM currencies WHERE id = ?').get(input.currencyId)
  if (!currency) {
    throw new ValidationError(t('validation.theSelectedCurrencyDoesNotExist'))
  }
  if (input.linkedAccountId !== null) {
    if (id === input.linkedAccountId) {
      throw new ValidationError(t('validation.aDebitCardCannotBeLinkedToItself'))
    }
    const linked = getInstrument(db, input.linkedAccountId)
    if (linked.type !== 'account' || toNumber(linked.currency_id) !== input.currencyId) {
      throw new ValidationError(t('validation.theDebitCardMustBeLinkedToAn'))
    }
    input.currentAmount = 0
  }
  let availableCredit = input.type === 'credit_card'
    ? Math.max((input.creditLimit ?? 0) - (input.currentBalance ?? 0), 0)
    : null

  if (id) {
    const existing = requireEntity(db, 'financial_instruments', id)
    const activity = db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM transactions WHERE instrument_id = ?) +
        (SELECT COUNT(*) FROM transfers
          WHERE source_instrument_id = ? OR destination_instrument_id = ?) +
        (SELECT COUNT(*) FROM loans WHERE instrument_id = ?) AS total
    `).get(id, id, id, id) as { total: number }
    if (activity.total > 0) {
      if (
        existing.type !== input.type
        || toNumber(existing.currency_id) !== input.currencyId
        || toNullableNumber(existing.linked_account_id) !== input.linkedAccountId
      ) {
        throw new ValidationError(t('validation.theTypeCurrencyOrLinkedAccountCannotBe'))
      }
      if (
        (
          input.type === 'credit_card'
          && input.currentBalance !== toNullableNumber(existing.current_balance_cents)
        )
        || (
          input.type !== 'credit_card'
          && input.linkedAccountId === null
          && input.currentAmount !== toNullableNumber(existing.current_amount_cents)
        )
      ) {
        throw new ValidationError(t('validation.useReconcileToAdjustABalanceWithTransaction'))
      }
      input.currentBalance = toNullableNumber(existing.current_balance_cents)
      input.currentAmount = toNullableNumber(existing.current_amount_cents)
      availableCredit = input.type === 'credit_card'
        ? Math.max((input.creditLimit ?? 0) - (input.currentBalance ?? 0), 0)
        : null
    }
    db.prepare(`
      UPDATE financial_instruments
      SET bank_id = ?, name = ?, type = ?, last_four = ?, currency_id = ?,
          credit_limit_cents = ?, current_balance_cents = ?, available_credit_cents = ?,
          cut_off_day = ?, payment_due_day = ?, annual_rate = ?, current_amount_cents = ?,
          linked_account_id = ?, notes = ?, is_active = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      input.bankId, input.name, input.type, input.lastFour, input.currencyId,
      input.creditLimit, input.currentBalance, availableCredit, input.cutOffDay,
      input.paymentDueDay, input.annualRate, input.currentAmount, input.linkedAccountId, input.notes,
      Number(input.isActive), id,
    )
  } else {
    const create = db.transaction(() => {
      const result = db.prepare(`
        INSERT INTO financial_instruments (
          bank_id, name, type, last_four, currency_id, credit_limit_cents,
          current_balance_cents, available_credit_cents, cut_off_day, payment_due_day,
          annual_rate, current_amount_cents, linked_account_id, notes, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        input.bankId, input.name, input.type, input.lastFour, input.currencyId,
        input.creditLimit, input.currentBalance, availableCredit, input.cutOffDay,
        input.paymentDueDay, input.annualRate, input.currentAmount, input.linkedAccountId, input.notes,
        Number(input.isActive),
      )
      const instrumentId = Number(result.lastInsertRowid)
      const openingAmount = input.type === 'credit_card'
        ? toNumber(input.currentBalance)
        : input.linkedAccountId === null
          ? toNumber(input.currentAmount)
          : 0
      if (openingAmount > 0) {
        db.prepare(`
          INSERT INTO transactions (
            instrument_id, currency_id, type, amount_cents, description,
            transaction_date, affects_balance, source_type, source_id
          ) VALUES (?, ?, ?, ?, 'Saldo inicial', ?, 0, 'opening_balance', ?)
        `).run(
          instrumentId,
          input.currencyId,
          input.type === 'credit_card' ? 'expense' : 'income',
          openingAmount,
          todayIso(),
          instrumentId,
        )
      }
      return instrumentId
    })
    id = create()
  }
  return mapInstrument(asRow(db.prepare(instrumentSelect('WHERE i.id = ?')).get(id)))
}

export function deleteInstrument(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'financial_instruments', id)
  db.prepare(`
    UPDATE financial_instruments SET is_active = 0, updated_at = datetime('now') WHERE id = ?
  `).run(id)
  return { id }
}

export function reconcileInstrument(
  db: Database.Database,
  id: number,
  body: Input,
): Record<string, unknown> {
  const instrument = getInstrument(db, id)
  const balanceInstrument = getBalanceInstrument(db, instrument)
  const actualCents = moneyToCents(body.actualBalance, 'actualBalance', true)
  const reconciliationDate = requiredDate(body, 'reconciliationDate')
  const notes = optionalString(body, 'notes', 2000)
  const currentCents = balanceInstrument.type === 'credit_card'
    ? toNumber(balanceInstrument.current_balance_cents)
    : toNumber(balanceInstrument.current_amount_cents)
  const delta = actualCents - currentCents
  if (delta === 0) {
    throw new ValidationError(t('validation.theEnteredBalanceAlreadyMatchesTheRecordedBalance'))
  }
  const type: 'expense' | 'income' = balanceInstrument.type === 'credit_card'
    ? (delta > 0 ? 'expense' : 'income')
    : (delta > 0 ? 'income' : 'expense')
  const transaction = saveTransaction(db, {
    instrumentId: id,
    currencyId: toNumber(balanceInstrument.currency_id),
    type,
    amount: Math.abs(delta) / 100,
    description: 'Ajuste de conciliacion',
    transactionDate: reconciliationDate,
    notes,
    isMsi: false,
    affectsBalance: true,
    sourceType: 'reconciliation',
  }, undefined, true)
  return {
    instrument: mapInstrument(asRow(db.prepare(instrumentSelect('WHERE i.id = ?')).get(id))),
    transaction,
  }
}
