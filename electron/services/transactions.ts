import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { transactionDescription } from '../generated-messages.js'
import { applyInstrumentImpact, getInstrument } from './balances.js'
import { validateCategoryLinks } from './categories.js'
import {
  type DbRow,
  asRow,
  requireEntity,
  sqlPlaceholders,
  toBoolean,
  toNullableNumber,
  toNumber,
} from './database-rows.js'
import { ValidationError } from './errors.js'
import { calculateMsiMonthlyAmountCents, computeMsiStartDate, syncMsiRemaining } from './msi.js'
import { refreshInstrumentStatements } from './statements.js'
import { mapTransaction, transactionFrom, transactionSelect } from './transaction-records.js'
import {
  AUTO_ADJUSTMENT_DESCRIPTION,
  AUTO_ADJUSTMENT_NOTE_PREFIX,
  mapTransfer,
  transferSelect,
} from './transfers.js'
import {
  type Input,
  filterChoices,
  integerFilterChoices,
  moneyToCents,
  optionalInteger,
  optionalString,
  requiredBoolean,
  requiredDate,
  requiredEnum,
  requiredInteger,
  searchInteger,
} from './validation.js'

export const TRANSACTION_TYPES = new Set(['expense', 'income'])
const MOVEMENT_FILTER_TYPES = new Set([...TRANSACTION_TYPES, 'card_payment'])
const TRANSACTIONS_PAGE_SIZE = 10
const TRANSACTIONS_MAX_PAGE = 1_000_000

function validateTransaction(db: Database.Database, body: Input): {
  instrumentId: number
  categoryId: number | null
  subcategoryId: number | null
  currencyId: number
  type: 'expense' | 'income'
  amountCents: number
  description: string | null
  transactionDate: string
  notes: string | null
  isMsi: boolean
  msiMonths: number | null
  msiMonthlyAmountCents: number | null
  msiStartDate: string | null
  affectsBalance: boolean
  sourceType: string | null
  sourceId: number | null
} {
  const instrumentId = requiredInteger(body, 'instrumentId')
  const instrument = getInstrument(db, instrumentId)
  const categoryId = optionalInteger(body, 'categoryId')
  const subcategoryId = optionalInteger(body, 'subcategoryId')
  validateCategoryLinks(db, categoryId, subcategoryId)
  const type = requiredEnum(body, 'type', TRANSACTION_TYPES) as 'expense' | 'income'
  if (categoryId !== null) {
    const category = db.prepare('SELECT type FROM categories WHERE id = ?').get(categoryId) as { type: string }
    if (category.type !== 'both' && category.type !== type) {
      throw new ValidationError(t('validation.theSelectedCategoryDoesNotMatchTheTransaction'))
    }
  }
  const amountCents = moneyToCents(body.amount, 'amount')
  const isMsi = requiredBoolean(body, 'isMsi', false)
  const msiMonths = isMsi ? requiredInteger(body, 'msiMonths', 2) : null
  if (isMsi && (type !== 'expense' || instrument.type !== 'credit_card')) {
    throw new ValidationError(t('validation.interestFreeInstallmentsAreOnlyAvailableForCredit'))
  }
  const transactionDate = requiredDate(body, 'transactionDate')
  const currencyId = requiredInteger(body, 'currencyId')
  if (currencyId !== toNumber(instrument.currency_id)) {
    throw new ValidationError(t('validation.theTransactionCurrencyMustMatchTheInstrumentCurrency'))
  }
  return {
    instrumentId,
    categoryId,
    subcategoryId,
    currencyId,
    type,
    amountCents,
    description: optionalString(body, 'description', 255),
    transactionDate,
    notes: optionalString(body, 'notes', 2000),
    isMsi,
    msiMonths,
    msiMonthlyAmountCents: msiMonths === null ? null : calculateMsiMonthlyAmountCents(amountCents, msiMonths),
    msiStartDate: isMsi ? computeMsiStartDate(transactionDate, toNumber(instrument.cut_off_day ?? 31)) : null,
    affectsBalance: requiredBoolean(body, 'affectsBalance', true),
    sourceType: optionalString(body, 'sourceType', 30),
    sourceId: optionalInteger(body, 'sourceId'),
  }
}

export function listTransactions(db: Database.Database, url: URL): Record<string, unknown>[] | Record<string, unknown> {
  const clauses: string[] = []
  const params: unknown[] = []
  const add = (clause: string, ...values: unknown[]): void => {
    clauses.push(clause)
    params.push(...values)
  }
  const fromDateValue = url.searchParams.get('from_date')
  const toDateValue = url.searchParams.get('to_date')
  const fromDate = fromDateValue === null ? null : requiredDate({ transactionDate: fromDateValue }, 'transactionDate')
  const toDate = toDateValue === null ? null : requiredDate({ transactionDate: toDateValue }, 'transactionDate')
  const categoryIds = integerFilterChoices(url, 'category_id')
  const instrumentIds = integerFilterChoices(url, 'instrument_id')
  const types = filterChoices(url, 'type', (value) => requiredEnum({ type: value }, 'type', MOVEMENT_FILTER_TYPES))
  const transactionTypes = types.filter((type) => TRANSACTION_TYPES.has(type))
  const search = url.searchParams.get('search')?.trim()
  const autoAdjustmentsOnly = url.searchParams.get('auto_adjustments_only')
  const pageValue = url.searchParams.get('page')
  const page = pageValue === null ? null : searchInteger(pageValue, 'page', 1, TRANSACTIONS_MAX_PAGE)
  const automaticAdjustmentClause = '(t.notes LIKE ? OR t.description = ?)'
  if (fromDate) add('t.transaction_date >= ?', fromDate)
  if (toDate) add('t.transaction_date <= ?', toDate)
  if (categoryIds.length) add(`t.category_id IN (${sqlPlaceholders(categoryIds)})`, ...categoryIds)
  if (instrumentIds.length) add(`t.instrument_id IN (${sqlPlaceholders(instrumentIds)})`, ...instrumentIds)
  if (transactionTypes.length) {
    add(`t.type IN (${sqlPlaceholders(transactionTypes)})`, ...transactionTypes)
  } else if (types.length) {
    add('0 = 1')
  }
  if (search && search.length > 255) throw new ValidationError(t('validation.searchTermsCannotExceed255Characters'))
  if (search) {
    const searchValue = `%${search}%`
    add(
      '(t.description LIKE ? OR t.notes LIKE ? OR c.name LIKE ? OR s.name LIKE ? OR i.name LIKE ?)',
      searchValue,
      searchValue,
      searchValue,
      searchValue,
      searchValue,
    )
  }
  if (autoAdjustmentsOnly !== null && autoAdjustmentsOnly !== 'true') {
    throw new ValidationError(t('validation.enableTheAutomaticAdjustmentsFilter'))
  }
  if (autoAdjustmentsOnly === 'true') {
    add(automaticAdjustmentClause, `${AUTO_ADJUSTMENT_NOTE_PREFIX}%`, AUTO_ADJUSTMENT_DESCRIPTION)
  }
  syncMsiRemaining(db)
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  if (page === null) {
    return (db.prepare(`${transactionSelect(where)} ORDER BY t.transaction_date DESC, t.id DESC`).all(...params) as DbRow[])
      .map(mapTransaction)
  }

  const paymentClauses = ["tr.type = 'card_payment'"]
  const paymentParams: unknown[] = []
  const addPayment = (clause: string, ...values: unknown[]): void => {
    paymentClauses.push(clause)
    paymentParams.push(...values)
  }
  if (fromDate) addPayment('tr.transfer_date >= ?', fromDate)
  if (toDate) addPayment('tr.transfer_date <= ?', toDate)
  if (instrumentIds.length) {
    const placeholders = sqlPlaceholders(instrumentIds)
    addPayment(
      `(tr.source_instrument_id IN (${placeholders}) OR tr.destination_instrument_id IN (${placeholders}))`,
      ...instrumentIds, ...instrumentIds,
    )
  }
  // Card payments are transfers and have no transaction category.
  if ((types.length && !types.includes('card_payment')) || categoryIds.length
    || autoAdjustmentsOnly === 'true') {
    addPayment('0 = 1')
  }
  if (search) {
    const searchValue = `%${search}%`
    addPayment(
      '(tr.description LIKE ? OR tr.notes LIKE ? OR tr.source_instrument_name LIKE ? OR tr.destination_instrument_name LIKE ?)',
      searchValue, searchValue, searchValue, searchValue,
    )
  }
  const movementsQuery = `
    SELECT t.id, t.transaction_date AS movement_date, 'transaction' AS entry_type
    ${transactionFrom()} ${where}
    UNION ALL
    SELECT tr.id, tr.transfer_date AS movement_date, 'card_payment' AS entry_type
    FROM (${transferSelect()}) tr
    WHERE ${paymentClauses.join(' AND ')}
  `
  const movementParams = [...params, ...paymentParams]
  const totalRow = db.prepare(`SELECT COUNT(*) AS total FROM (${movementsQuery})`)
    .get(...movementParams) as { total: number }
  const total = toNumber(totalRow.total)
  const totalPages = Math.max(1, Math.ceil(total / TRANSACTIONS_PAGE_SIZE))
  const resolvedPage = Math.min(page, totalPages)
  const offset = (resolvedPage - 1) * TRANSACTIONS_PAGE_SIZE
  const movementRows = db.prepare(`
    SELECT * FROM (${movementsQuery})
    ORDER BY movement_date DESC, id DESC, entry_type ASC
    LIMIT ? OFFSET ?
  `).all(...movementParams, TRANSACTIONS_PAGE_SIZE, offset) as DbRow[]
  const selectTransaction = db.prepare(transactionSelect('WHERE t.id = ?'))
  const selectPayment = db.prepare(transferSelect('WHERE tr.id = ?'))
  const transactions = movementRows.map((row) => row.entry_type === 'card_payment'
    ? mapTransfer(asRow(selectPayment.get(row.id)))
    : mapTransaction(asRow(selectTransaction.get(row.id))))
  const activeMsiWhere = `${where}${where ? ' AND' : 'WHERE'} t.is_msi = 1 AND t.msi_remaining > 0`
  const activeMsiTransactions = (db.prepare(`
    ${transactionSelect(activeMsiWhere)}
    ORDER BY t.transaction_date DESC, t.id DESC
  `).all(...params) as DbRow[]).map(mapTransaction)
  return {
    transactions,
    activeMsiTransactions,
    page: resolvedPage,
    pageSize: TRANSACTIONS_PAGE_SIZE,
    total,
    totalPages,
  }
}

export function saveTransaction(
  db: Database.Database,
  body: Input,
  id?: number,
  allowInternalSource = false,
): Record<string, unknown> {
  const input = validateTransaction(db, body)
  if (allowInternalSource && input.isMsi && body.msiStartDate) {
    // A card's cut-off day may have changed since the original purchase.
    const start = requiredDate(body, 'msiStartDate')
    if (start !== input.transactionDate && start !== computeMsiStartDate(input.transactionDate, Number(start.slice(-2)))) {
      throw new ValidationError(t('desktop.theCsvIsInvalidOrCouldNotBe'))
    }
    input.msiStartDate = start
  }
  if (!allowInternalSource) {
    input.sourceType = null
    input.sourceId = null
  }
  const operation = db.transaction(() => {
    let previousInstrumentId: number | null = null
    if (id) {
      const previous = requireEntity(db, 'transactions', id)
      if (previous.source_type === 'loan_interest') {
        throw new ValidationError(t('validation.toCorrectInterestReverseTheLoanPayment'))
      }
      if (previous.source_type === 'opening_balance') {
        throw new ValidationError(t('validation.theOpeningBalanceIsAProtectedEntryFor'))
      }
      if (previous.source_type === 'fixed_expense') {
        throw new ValidationError(t('validation.editThisTransactionThroughTheFixedExpensePayment'))
      }
      if (input.description === transactionDescription(previous.source_type, previous.description)) {
        input.description = previous.description as string | null
      }
      input.sourceType ??= previous.source_type as string | null
      input.sourceId ??= toNullableNumber(previous.source_id)
      previousInstrumentId = toNumber(previous.instrument_id)
      if (previous.affects_balance === undefined || toBoolean(previous.affects_balance)) {
        applyInstrumentImpact(
          db,
          getInstrument(db, toNumber(previous.instrument_id), false),
          previous.type as 'expense' | 'income',
          toNumber(previous.amount_cents),
          -1,
        )
      }
      db.prepare(`
        UPDATE transactions
        SET instrument_id = ?, category_id = ?, subcategory_id = ?, currency_id = ?, type = ?,
            amount_cents = ?, description = ?, transaction_date = ?, notes = ?, is_msi = ?,
            msi_months = ?, msi_monthly_amount_cents = ?, msi_start_date = ?, msi_remaining = ?,
            affects_balance = ?, source_type = ?, source_id = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(
        input.instrumentId, input.categoryId, input.subcategoryId, input.currencyId, input.type,
        input.amountCents, input.description, input.transactionDate, input.notes, Number(input.isMsi),
        input.msiMonths, input.msiMonthlyAmountCents, input.msiStartDate, input.msiMonths,
        Number(input.affectsBalance), input.sourceType, input.sourceId, id,
      )
    } else {
      const result = db.prepare(`
        INSERT INTO transactions (
          instrument_id, category_id, subcategory_id, currency_id, type, amount_cents,
          description, transaction_date, notes, is_msi, msi_months,
          msi_monthly_amount_cents, msi_start_date, msi_remaining,
          affects_balance, source_type, source_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        input.instrumentId, input.categoryId, input.subcategoryId, input.currencyId, input.type,
        input.amountCents, input.description, input.transactionDate, input.notes, Number(input.isMsi),
        input.msiMonths, input.msiMonthlyAmountCents, input.msiStartDate, input.msiMonths,
        Number(input.affectsBalance), input.sourceType, input.sourceId,
      )
      id = Number(result.lastInsertRowid)
    }
    if (input.affectsBalance) {
      applyInstrumentImpact(db, getInstrument(db, input.instrumentId), input.type, input.amountCents, 1)
    }
    if (previousInstrumentId !== null && previousInstrumentId !== input.instrumentId) {
      refreshInstrumentStatements(db, previousInstrumentId)
    }
    refreshInstrumentStatements(db, input.instrumentId)
  })
  operation()
  return mapTransaction(asRow(db.prepare(transactionSelect('WHERE t.id = ?')).get(id)))
}

export function deleteTransaction(db: Database.Database, id: number): { id: number } {
  const operation = db.transaction(() => {
    const row = requireEntity(db, 'transactions', id)
    if (row.source_type === 'loan_interest') {
      throw new ValidationError(t('validation.toRemoveInterestReverseTheLoanPayment'))
    }
    if (row.source_type === 'opening_balance') {
      throw new ValidationError(t('validation.theOpeningBalanceIsAProtectedEntryFor'))
    }
    if (row.source_type === 'fixed_expense' && row.source_id) {
      db.prepare(`
        UPDATE fixed_expense_payments
        SET is_paid = 0, transaction_id = NULL, updated_at = datetime('now')
        WHERE id = ?
      `).run(row.source_id)
    }
    const instrumentId = toNumber(row.instrument_id)
    if (row.affects_balance === undefined || toBoolean(row.affects_balance)) {
      applyInstrumentImpact(
        db,
        getInstrument(db, instrumentId, false),
        row.type as 'expense' | 'income',
        toNumber(row.amount_cents),
        -1,
      )
    }
    db.prepare('DELETE FROM transactions WHERE id = ?').run(id)
    refreshInstrumentStatements(db, instrumentId)
  })
  operation()
  return { id }
}
