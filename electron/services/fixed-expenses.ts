import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { getInstrument } from './balances.js'
import { validateCategoryLinks } from './categories.js'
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
import { deleteTransaction, saveTransaction } from './transactions.js'
import {
  type Input,
  moneyToCents,
  optionalDate,
  optionalInteger,
  optionalString,
  requiredBoolean,
  requiredInteger,
  requiredString,
} from './validation.js'

function mapFixedExpense(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    name: row.name,
    instrumentId: toNullableNumber(row.instrument_id),
    instrumentName: row.instrument_name ?? null,
    categoryId: toNullableNumber(row.category_id),
    categoryName: row.category_name ?? null,
    subcategoryId: toNullableNumber(row.subcategory_id),
    subcategoryName: row.subcategory_name ?? null,
    currencyId: toNumber(row.currency_id),
    estimatedAmount: fromCents(row.estimated_amount_cents),
    isVariable: toBoolean(row.is_variable),
    paymentDay: toNullableNumber(row.payment_day),
    isActive: toBoolean(row.is_active),
    notes: row.notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapFixedExpensePayment(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    fixedExpenseId: toNumber(row.fixed_expense_id),
    fixedExpenseName: row.fixed_expense_name ?? null,
    amount: fromCents(row.amount_cents),
    periodMonth: toNumber(row.period_month),
    periodYear: toNumber(row.period_year),
    paymentDate: row.payment_date ?? null,
    isPaid: toBoolean(row.is_paid),
    notes: row.notes ?? null,
    transactionId: toNullableNumber(row.transaction_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function fixedExpenseSelect(where = ''): string {
  return `
    SELECT f.*, i.name AS instrument_name, c.name AS category_name, s.name AS subcategory_name
    FROM fixed_expenses f
    LEFT JOIN financial_instruments i ON i.id = f.instrument_id
    LEFT JOIN categories c ON c.id = f.category_id
    LEFT JOIN subcategories s ON s.id = f.subcategory_id
    ${where}
  `
}

function validateFixedExpense(db: Database.Database, body: Input): {
  name: string
  instrumentId: number | null
  categoryId: number | null
  subcategoryId: number | null
  currencyId: number
  estimatedAmountCents: number
  isVariable: boolean
  paymentDay: number | null
  isActive: boolean
  notes: string | null
} {
  const instrumentId = optionalInteger(body, 'instrumentId')
  const instrument = instrumentId === null ? null : getInstrument(db, instrumentId)
  const categoryId = optionalInteger(body, 'categoryId')
  const subcategoryId = optionalInteger(body, 'subcategoryId')
  validateCategoryLinks(db, categoryId, subcategoryId)
  if (categoryId !== null) {
    const category = requireEntity(db, 'categories', categoryId)
    if (category.type !== 'expense' && category.type !== 'both') {
      throw new ValidationError(t('validation.aFixedExpenseRequiresAnExpenseCategory'))
    }
  }
  const currencyId = requiredInteger(body, 'currencyId')
  if (instrument && currencyId !== toNumber(instrument.currency_id)) {
    throw new ValidationError(t('validation.theCurrencyMustMatchTheInstrumentCurrency'))
  }
  return {
    name: requiredString(body, 'name', 150),
    instrumentId,
    categoryId,
    subcategoryId,
    currencyId,
    estimatedAmountCents: moneyToCents(body.estimatedAmount, 'estimatedAmount'),
    isVariable: requiredBoolean(body, 'isVariable', false),
    paymentDay: optionalInteger(body, 'paymentDay', 1, 31),
    isActive: requiredBoolean(body, 'isActive', true),
    notes: optionalString(body, 'notes', 2000),
  }
}

export function listFixedExpenses(db: Database.Database): Record<string, unknown>[] {
  return (db.prepare(`${fixedExpenseSelect()} ORDER BY f.is_active DESC, f.payment_day, f.name`).all() as DbRow[])
    .map(mapFixedExpense)
}

export function saveFixedExpense(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const input = validateFixedExpense(db, body)
  if (id) {
    requireEntity(db, 'fixed_expenses', id)
    db.prepare(`
      UPDATE fixed_expenses
      SET name = ?, instrument_id = ?, category_id = ?, subcategory_id = ?, currency_id = ?,
          estimated_amount_cents = ?, is_variable = ?, payment_day = ?, is_active = ?,
          notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      input.name, input.instrumentId, input.categoryId, input.subcategoryId, input.currencyId,
      input.estimatedAmountCents, Number(input.isVariable), input.paymentDay,
      Number(input.isActive), input.notes, id,
    )
  } else {
    const result = db.prepare(`
      INSERT INTO fixed_expenses (
        name, instrument_id, category_id, subcategory_id, currency_id,
        estimated_amount_cents, is_variable, payment_day, is_active, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.name, input.instrumentId, input.categoryId, input.subcategoryId, input.currencyId,
      input.estimatedAmountCents, Number(input.isVariable), input.paymentDay,
      Number(input.isActive), input.notes,
    )
    id = Number(result.lastInsertRowid)
  }
  return mapFixedExpense(asRow(db.prepare(fixedExpenseSelect('WHERE f.id = ?')).get(id)))
}

export function deleteFixedExpense(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'fixed_expenses', id)
  db.prepare('UPDATE fixed_expenses SET is_active = 0, updated_at = datetime(\'now\') WHERE id = ?').run(id)
  return { id }
}

export function listFixedExpensePayments(db: Database.Database, fixedExpenseId: number): Record<string, unknown>[] {
  requireEntity(db, 'fixed_expenses', fixedExpenseId)
  return (db.prepare(`
    SELECT p.*, f.name AS fixed_expense_name
    FROM fixed_expense_payments p
    JOIN fixed_expenses f ON f.id = p.fixed_expense_id
    WHERE p.fixed_expense_id = ?
    ORDER BY p.period_year DESC, p.period_month DESC, p.id DESC
  `).all(fixedExpenseId) as DbRow[]).map(mapFixedExpensePayment)
}

export function listAllFixedExpensePayments(db: Database.Database): Record<string, unknown>[] {
  return (db.prepare(`
    SELECT p.*, f.name AS fixed_expense_name
    FROM fixed_expense_payments p
    JOIN fixed_expenses f ON f.id = p.fixed_expense_id
    ORDER BY p.period_year DESC, p.period_month DESC, p.id DESC
  `).all() as DbRow[]).map(mapFixedExpensePayment)
}

export function saveFixedExpensePayment(
  db: Database.Database,
  fixedExpenseId: number,
  body: Input,
  paymentId?: number,
): Record<string, unknown> {
  const fixedExpense = requireEntity(db, 'fixed_expenses', fixedExpenseId)
  const amountCents = moneyToCents(body.amount, 'amount')
  const periodMonth = requiredInteger(body, 'periodMonth', 1, 12)
  const periodYear = requiredInteger(body, 'periodYear', 2000, 2200)
  const paymentDate = optionalDate(body, 'paymentDate')
  const isPaid = requiredBoolean(body, 'isPaid', false)
  const notes = optionalString(body, 'notes', 2000)
  const operation = db.transaction(() => {
    if (paymentId) {
      const payment = requireEntity(db, 'fixed_expense_payments', paymentId)
      if (toNumber(payment.fixed_expense_id) !== fixedExpenseId) {
        throw new ValidationError(t('validation.thePaymentDoesNotBelongToThisFixed'))
      }
      const transactionId = toNullableNumber(payment.transaction_id)
      if (transactionId !== null) {
        db.prepare(`
          UPDATE fixed_expense_payments SET transaction_id = NULL WHERE id = ?
        `).run(paymentId)
        deleteTransaction(db, transactionId)
      }
      db.prepare(`
        UPDATE fixed_expense_payments
        SET amount_cents = ?, period_month = ?, period_year = ?, payment_date = ?,
            is_paid = ?, notes = ?, transaction_id = NULL, updated_at = datetime('now')
        WHERE id = ?
      `).run(amountCents, periodMonth, periodYear, paymentDate, Number(isPaid), notes, paymentId)
    } else {
      const result = db.prepare(`
        INSERT INTO fixed_expense_payments (
          fixed_expense_id, amount_cents, period_month, period_year, payment_date, is_paid, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(fixedExpenseId, amountCents, periodMonth, periodYear, paymentDate, Number(isPaid), notes)
      paymentId = Number(result.lastInsertRowid)
    }
    const instrumentId = toNullableNumber(fixedExpense.instrument_id)
    if (isPaid && instrumentId !== null) {
      const transaction = saveTransaction(db, {
        instrumentId,
        categoryId: toNullableNumber(fixedExpense.category_id),
        subcategoryId: toNullableNumber(fixedExpense.subcategory_id),
        currencyId: toNumber(fixedExpense.currency_id),
        type: 'expense',
        amount: amountCents / 100,
        description: `Pago de ${String(fixedExpense.name)}`,
        transactionDate: paymentDate ?? `${periodYear}-${String(periodMonth).padStart(2, '0')}-01`,
        notes,
        isMsi: false,
        affectsBalance: true,
        sourceType: 'fixed_expense',
        sourceId: paymentId,
      }, undefined, true)
      db.prepare(`
        UPDATE fixed_expense_payments SET transaction_id = ? WHERE id = ?
      `).run(toNumber(transaction.id), paymentId)
    }
  })
  operation()
  return mapFixedExpensePayment(asRow(
    db.prepare('SELECT * FROM fixed_expense_payments WHERE id = ?').get(paymentId),
  ))
}

export function deleteFixedExpensePayment(
  db: Database.Database,
  fixedExpenseId: number,
  paymentId: number,
): { id: number } {
  const payment = requireEntity(db, 'fixed_expense_payments', paymentId)
  if (toNumber(payment.fixed_expense_id) !== fixedExpenseId) {
    throw new ValidationError(t('validation.thePaymentDoesNotBelongToThisFixed'))
  }
  const operation = db.transaction(() => {
    const transactionId = toNullableNumber(payment.transaction_id)
    if (transactionId !== null) {
      db.prepare(`
        UPDATE fixed_expense_payments SET transaction_id = NULL WHERE id = ?
      `).run(paymentId)
      deleteTransaction(db, transactionId)
    }
    db.prepare('DELETE FROM fixed_expense_payments WHERE id = ?').run(paymentId)
  })
  operation()
  return { id: paymentId }
}
