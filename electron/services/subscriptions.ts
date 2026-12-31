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
import { refreshInstrumentStatements } from './statements.js'
import {
  type Input,
  moneyToCents,
  optionalDate,
  optionalInteger,
  optionalString,
  requiredBoolean,
  requiredEnum,
  requiredInteger,
  requiredString,
} from './validation.js'

const BILLING_CYCLES = new Set(['monthly', 'yearly', 'weekly'])

function mapSubscription(row: DbRow): Record<string, unknown> {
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
    billingCycle: row.billing_cycle,
    billingDay: toNullableNumber(row.billing_day),
    nextBilling: row.next_billing ?? null,
    isActive: toBoolean(row.is_active),
    notes: row.notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function subscriptionSelect(where = ''): string {
  return `
    SELECT s.*, i.name AS instrument_name, c.name AS category_name, sc.name AS subcategory_name
    FROM subscriptions s
    JOIN financial_instruments i ON i.id = s.instrument_id
    LEFT JOIN categories c ON c.id = s.category_id
    LEFT JOIN subcategories sc ON sc.id = s.subcategory_id
    ${where}
  `
}

function validateSubscription(db: Database.Database, body: Input): {
  name: string
  instrumentId: number
  categoryId: number | null
  subcategoryId: number | null
  currencyId: number
  amountCents: number
  billingCycle: string
  billingDay: number | null
  nextBilling: string | null
  isActive: boolean
  notes: string | null
} {
  const instrumentId = requiredInteger(body, 'instrumentId')
  const instrument = getInstrument(db, instrumentId)
  const categoryId = optionalInteger(body, 'categoryId')
  const subcategoryId = optionalInteger(body, 'subcategoryId')
  validateCategoryLinks(db, categoryId, subcategoryId)
  if (categoryId !== null) {
    const category = requireEntity(db, 'categories', categoryId)
    if (category.type !== 'expense' && category.type !== 'both') {
      throw new ValidationError(t('validation.aSubscriptionRequiresAnExpenseCategory'))
    }
  }
  const currencyId = requiredInteger(body, 'currencyId')
  if (currencyId !== toNumber(instrument.currency_id)) {
    throw new ValidationError(t('validation.theCurrencyMustMatchTheInstrumentCurrency'))
  }
  return {
    name: requiredString(body, 'name', 150),
    instrumentId,
    categoryId,
    subcategoryId,
    currencyId,
    amountCents: moneyToCents(body.amount, 'amount'),
    billingCycle: requiredEnum(body, 'billingCycle', BILLING_CYCLES),
    billingDay: optionalInteger(body, 'billingDay', 1, 31),
    nextBilling: optionalDate(body, 'nextBilling'),
    isActive: requiredBoolean(body, 'isActive', true),
    notes: optionalString(body, 'notes', 2000),
  }
}

export function listSubscriptions(db: Database.Database): Record<string, unknown>[] {
  return (db.prepare(`${subscriptionSelect()} ORDER BY s.is_active DESC, s.next_billing, s.name`).all() as DbRow[])
    .map(mapSubscription)
}

export function saveSubscription(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const input = validateSubscription(db, body)
  if (id) {
    requireEntity(db, 'subscriptions', id)
    db.prepare(`
      UPDATE subscriptions
      SET name = ?, instrument_id = ?, category_id = ?, subcategory_id = ?, currency_id = ?,
          amount_cents = ?, billing_cycle = ?, billing_day = ?, next_billing = ?,
          is_active = ?, notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      input.name, input.instrumentId, input.categoryId, input.subcategoryId, input.currencyId,
      input.amountCents, input.billingCycle, input.billingDay, input.nextBilling,
      Number(input.isActive), input.notes, id,
    )
  } else {
    const result = db.prepare(`
      INSERT INTO subscriptions (
        name, instrument_id, category_id, subcategory_id, currency_id, amount_cents,
        billing_cycle, billing_day, next_billing, is_active, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.name, input.instrumentId, input.categoryId, input.subcategoryId, input.currencyId,
      input.amountCents, input.billingCycle, input.billingDay, input.nextBilling,
      Number(input.isActive), input.notes,
    )
    id = Number(result.lastInsertRowid)
  }
  return mapSubscription(asRow(db.prepare(subscriptionSelect('WHERE s.id = ?')).get(id)))
}

export function deleteSubscription(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'subscriptions', id)
  db.prepare('UPDATE subscriptions SET is_active = 0, updated_at = datetime(\'now\') WHERE id = ?').run(id)
  return { id }
}

export function nextSubscriptionDate(current: string, cycle: string, billingDay: number | null): string {
  if (cycle === 'weekly') {
    return addDays(current, 7)
  }
  if (cycle === 'yearly') {
    return addMonths(current, 12, billingDay)
  }
  return addMonths(current, 1, billingDay)
}

export function processDueSubscriptions(db: Database.Database): void {
  const due = db.prepare(`
    SELECT s.* FROM subscriptions s
    JOIN financial_instruments i ON i.id = s.instrument_id AND i.is_active = 1
    WHERE s.is_active = 1 AND s.next_billing IS NOT NULL AND s.next_billing <= ?
    ORDER BY s.next_billing
    LIMIT 100
  `).all(todayIso()) as DbRow[]
  if (due.length === 0) {
    return
  }
  const operation = db.transaction(() => {
    for (const subscription of due) {
      let chargeDate = String(subscription.next_billing)
      let processed = 0
      while (chargeDate <= todayIso() && processed < 24) {
        const note = `LOCAL_SUBSCRIPTION:${subscription.id}:${chargeDate}`
        const exists = db.prepare('SELECT id FROM transactions WHERE notes = ?').get(note)
        if (!exists) {
          const result = db.prepare(`
            INSERT INTO transactions (
              instrument_id, category_id, subcategory_id, currency_id, type,
              amount_cents, description, transaction_date, notes,
              affects_balance, source_type, source_id
            ) VALUES (?, ?, ?, ?, 'expense', ?, ?, ?, ?, 1, 'subscription', ?)
          `).run(
            subscription.instrument_id, subscription.category_id, subscription.subcategory_id,
            subscription.currency_id, subscription.amount_cents,
            `Cargo automatico: ${subscription.name}`, chargeDate, note, subscription.id,
          )
          if (result.changes > 0) {
            const instrumentId = toNumber(subscription.instrument_id)
            applyInstrumentImpact(
              db,
              getInstrument(db, instrumentId),
              'expense',
              toNumber(subscription.amount_cents),
              1,
            )
            refreshInstrumentStatements(db, instrumentId)
          }
        }
        chargeDate = nextSubscriptionDate(
          chargeDate,
          String(subscription.billing_cycle),
          toNullableNumber(subscription.billing_day),
        )
        processed += 1
      }
      db.prepare(`
        UPDATE subscriptions SET next_billing = ?, updated_at = datetime('now') WHERE id = ?
      `).run(chargeDate, subscription.id)
      db.prepare(`
        UPDATE reminders
        SET is_dismissed = 1, updated_at = datetime('now')
        WHERE reference_type = 'subscription' AND reference_id = ? AND reminder_date < ?
      `).run(subscription.id, chargeDate)
    }
  })
  operation()
}
