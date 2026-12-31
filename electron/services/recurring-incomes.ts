import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { applyInstrumentImpact, getInstrument } from './balances.js'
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
import { addDays, addMonths, todayIso } from './dates.js'
import { ValidationError } from './errors.js'
import {
  type Input,
  moneyToCents,
  optionalInteger,
  optionalString,
  requiredBoolean,
  requiredDate,
  requiredEnum,
  requiredInteger,
  requiredString,
} from './validation.js'

const RECURRING_INCOME_FREQUENCIES = new Set(['weekly', 'biweekly', 'monthly', 'yearly'])

function mapRecurringIncome(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    name: row.name,
    instrumentId: toNumber(row.instrument_id),
    instrumentName: row.instrument_name ?? null,
    categoryId: toNullableNumber(row.category_id),
    categoryName: row.category_name ?? null,
    subcategoryId: toNullableNumber(row.subcategory_id),
    subcategoryName: row.subcategory_name ?? null,
    currencyId: toNumber(row.currency_id),
    amount: fromCents(row.amount_cents),
    frequency: row.frequency,
    paymentDay: toNullableNumber(row.payment_day),
    secondPaymentDay: toNullableNumber(row.second_payment_day),
    nextPayment: row.next_payment,
    isActive: toBoolean(row.is_active),
    notes: row.notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function recurringIncomeSelect(where = ''): string {
  return `
    SELECT r.*, i.name AS instrument_name, c.name AS category_name,
           s.name AS subcategory_name
    FROM recurring_incomes r
    JOIN financial_instruments i ON i.id = r.instrument_id
    LEFT JOIN categories c ON c.id = r.category_id
    LEFT JOIN subcategories s ON s.id = r.subcategory_id
    ${where}
  `
}

export function nextRecurringIncomeDate(
  current: string,
  frequency: string,
  paymentDay: number | null,
  secondPaymentDay: number | null,
): string {
  if (frequency === 'weekly') return addDays(current, 7)
  if (frequency === 'biweekly') {
    if (paymentDay === null || secondPaymentDay === null) return addDays(current, 14)
    const monthStart = `${current.slice(0, 7)}-01`
    const firstPayment = addMonths(monthStart, 0, paymentDay)
    const secondPayment = addMonths(monthStart, 0, secondPaymentDay)
    if (current < firstPayment) return firstPayment
    if (current < secondPayment) return secondPayment
    return addMonths(monthStart, 1, paymentDay)
  }
  if (frequency === 'yearly') return addMonths(current, 12, paymentDay)
  return addMonths(current, 1, paymentDay)
}

export function listRecurringIncomes(db: Database.Database): Record<string, unknown>[] {
  return (db.prepare(`
    ${recurringIncomeSelect()}
    ORDER BY r.is_active DESC, r.next_payment, r.name
  `).all() as DbRow[]).map(mapRecurringIncome)
}

export function saveRecurringIncome(
  db: Database.Database,
  body: Input,
  id?: number,
): Record<string, unknown> {
  const instrumentId = requiredInteger(body, 'instrumentId')
  const instrument = getInstrument(db, instrumentId)
  if (instrument.type === 'credit_card') {
    throw new ValidationError(t('validation.recurringIncomeRequiresAnAccountOrDebitCard'))
  }
  const categoryId = optionalInteger(body, 'categoryId')
  const subcategoryId = optionalInteger(body, 'subcategoryId')
  validateCategoryLinks(db, categoryId, subcategoryId)
  if (categoryId !== null) {
    const category = requireEntity(db, 'categories', categoryId)
    if (category.type !== 'income' && category.type !== 'both') {
      throw new ValidationError(t('validation.recurringIncomeRequiresAnIncomeCategory'))
    }
  }
  const currencyId = requiredInteger(body, 'currencyId')
  if (currencyId !== toNumber(instrument.currency_id)) {
    throw new ValidationError(t('validation.theCurrencyMustMatchTheInstrumentCurrency'))
  }
  const frequency = requiredEnum(body, 'frequency', RECURRING_INCOME_FREQUENCIES)
  const paymentDay = optionalInteger(body, 'paymentDay', 1, 31)
  const secondPaymentDay = frequency === 'biweekly'
    ? optionalInteger(body, 'secondPaymentDay', 1, 31)
    : null
  if (frequency === 'biweekly' && (paymentDay === null) !== (secondPaymentDay === null)) {
    throw new ValidationError(t('validation.twiceMonthlyIncomeWithFixedDatesRequiresBoth'))
  }
  if (paymentDay !== null && secondPaymentDay !== null && paymentDay >= secondPaymentDay) {
    throw new ValidationError(t('validation.theSecondTwiceMonthlyPaymentDayMustBe'))
  }
  if (id === undefined && frequency === 'biweekly' && paymentDay === null && secondPaymentDay === null) {
    throw new ValidationError(t('validation.setBothPaymentDaysForNewTwiceMonthly'))
  }
  const values = {
    name: requiredString(body, 'name', 150),
    instrumentId,
    categoryId,
    subcategoryId,
    currencyId,
    amountCents: moneyToCents(body.amount, 'amount'),
    frequency,
    paymentDay,
    secondPaymentDay,
    nextPayment: requiredDate(body, 'nextPayment'),
    isActive: requiredBoolean(body, 'isActive', true),
    notes: optionalString(body, 'notes', 2000),
  }
  if (id) {
    requireEntity(db, 'recurring_incomes', id)
    db.prepare(`
      UPDATE recurring_incomes
      SET name = ?, instrument_id = ?, category_id = ?, subcategory_id = ?,
          currency_id = ?, amount_cents = ?, frequency = ?, payment_day = ?, second_payment_day = ?,
          next_payment = ?, is_active = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      values.name, values.instrumentId, values.categoryId, values.subcategoryId,
      values.currencyId, values.amountCents, values.frequency, values.paymentDay, values.secondPaymentDay,
      values.nextPayment, Number(values.isActive), values.notes, id,
    )
  } else {
    const result = db.prepare(`
      INSERT INTO recurring_incomes (
        name, instrument_id, category_id, subcategory_id, currency_id,
        amount_cents, frequency, payment_day, second_payment_day, next_payment, is_active, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      values.name, values.instrumentId, values.categoryId, values.subcategoryId,
      values.currencyId, values.amountCents, values.frequency, values.paymentDay, values.secondPaymentDay,
      values.nextPayment, Number(values.isActive), values.notes,
    )
    id = Number(result.lastInsertRowid)
  }
  return mapRecurringIncome(asRow(
    db.prepare(recurringIncomeSelect('WHERE r.id = ?')).get(id),
  ))
}

export function deleteRecurringIncome(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'recurring_incomes', id)
  db.prepare(`
    UPDATE recurring_incomes
    SET is_active = 0, updated_at = datetime('now')
    WHERE id = ?
  `).run(id)
  return { id }
}

export function processDueRecurringIncomes(db: Database.Database): void {
  const due = db.prepare(`
    SELECT r.* FROM recurring_incomes r
    JOIN financial_instruments i ON i.id = r.instrument_id AND i.is_active = 1
    WHERE r.is_active = 1 AND r.next_payment <= ?
    ORDER BY r.next_payment
    LIMIT 100
  `).all(todayIso()) as DbRow[]
  if (due.length === 0) return
  const operation = db.transaction(() => {
    for (const income of due) {
      let paymentDate = String(income.next_payment)
      let processed = 0
      while (paymentDate <= todayIso() && processed < 24) {
        const note = `LOCAL_RECURRING_INCOME:${income.id}:${paymentDate}`
        const exists = db.prepare('SELECT id FROM transactions WHERE notes = ?').get(note)
        if (!exists) {
          const result = db.prepare(`
            INSERT INTO transactions (
              instrument_id, category_id, subcategory_id, currency_id, type,
              amount_cents, description, transaction_date, notes, affects_balance,
              source_type, source_id
            ) VALUES (?, ?, ?, ?, 'income', ?, ?, ?, ?, 1, 'recurring_income', ?)
          `).run(
            income.instrument_id, income.category_id, income.subcategory_id,
            income.currency_id, income.amount_cents,
            `Ingreso automatico: ${String(income.name)}`, paymentDate, note, income.id,
          )
          if (result.changes > 0) {
            applyInstrumentImpact(
              db,
              getInstrument(db, toNumber(income.instrument_id)),
              'income',
              toNumber(income.amount_cents),
              1,
            )
          }
        }
        paymentDate = nextRecurringIncomeDate(
          paymentDate,
          String(income.frequency),
          toNullableNumber(income.payment_day),
          toNullableNumber(income.second_payment_day),
        )
        processed += 1
      }
      db.prepare(`
        UPDATE recurring_incomes
        SET next_payment = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(paymentDate, income.id)
    }
  })
  operation()
}
