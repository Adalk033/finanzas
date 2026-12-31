import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { validateCategoryLinks } from './categories.js'
import {
  type DbRow,
  asRow,
  fromCents,
  requireEntity,
  sqlPlaceholders,
  toNullableNumber,
  toNumber,
} from './database-rows.js'
import { addMonths } from './dates.js'
import { ValidationError } from './errors.js'
import {
  type Input,
  integerFilterChoices,
  moneyToCents,
  optionalInteger,
  optionalString,
  requiredInteger,
} from './validation.js'

function budgetSpent(db: Database.Database, categoryId: number | null, month: number, year: number): number {
  const start = `${year}-${String(month).padStart(2, '0')}-01`
  const end = addMonths(start, 1)
  const row = categoryId === null
    ? db.prepare(`
        SELECT COALESCE(SUM(amount_cents), 0) AS total FROM transactions
        WHERE type = 'expense' AND transaction_date >= ? AND transaction_date < ?
          AND COALESCE(source_type, '') NOT IN ('reconciliation', 'opening_balance')
      `).get(start, end)
    : db.prepare(`
        SELECT COALESCE(SUM(amount_cents), 0) AS total FROM transactions
        WHERE type = 'expense' AND category_id = ? AND transaction_date >= ? AND transaction_date < ?
          AND COALESCE(source_type, '') NOT IN ('reconciliation', 'opening_balance')
      `).get(categoryId, start, end)
  return toNumber(asRow(row).total)
}

function mapBudget(db: Database.Database, row: DbRow): Record<string, unknown> {
  const amountCents = toNumber(row.amount_cents)
  const spentCents = budgetSpent(
    db,
    toNullableNumber(row.category_id),
    toNumber(row.month),
    toNumber(row.year),
  )
  const progress = amountCents > 0 ? Math.round((spentCents / amountCents) * 10_000) / 100 : 0
  return {
    id: toNumber(row.id),
    categoryId: toNullableNumber(row.category_id),
    categoryName: row.category_name ?? null,
    currencyId: toNumber(row.currency_id),
    amount: fromCents(amountCents),
    month: toNumber(row.month),
    year: toNumber(row.year),
    notes: row.notes ?? null,
    spentAmount: fromCents(spentCents),
    progressPercent: progress,
    status: progress >= 100 ? 'exceeded' : progress >= 80 ? 'warning' : 'under',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listBudgets(db: Database.Database, url: URL): Record<string, unknown>[] {
  const clauses: string[] = []
  const params: number[] = []
  const months = integerFilterChoices(url, 'month', 1, 12)
  const years = integerFilterChoices(url, 'year', 2000, 2200)
  if (months.length) {
    clauses.push(`b.month IN (${sqlPlaceholders(months)})`)
    params.push(...months)
  }
  if (years.length) {
    clauses.push(`b.year IN (${sqlPlaceholders(years)})`)
    params.push(...years)
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : ''
  const rows = db.prepare(`
    SELECT b.*, c.name AS category_name
    FROM budgets b LEFT JOIN categories c ON c.id = b.category_id
    ${where}
    ORDER BY b.year DESC, b.month DESC, c.name
  `).all(...params) as DbRow[]
  return rows.map((row) => mapBudget(db, row))
}

export function saveBudget(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const categoryId = optionalInteger(body, 'categoryId')
  if (categoryId !== null) {
    validateCategoryLinks(db, categoryId, null)
    const category = requireEntity(db, 'categories', categoryId)
    if (category.type !== 'expense' && category.type !== 'both') {
      throw new ValidationError(t('validation.aBudgetRequiresAnExpenseCategory'))
    }
  }
  const currencyId = requiredInteger(body, 'currencyId')
  if (!db.prepare('SELECT id FROM currencies WHERE id = ?').get(currencyId)) {
    throw new ValidationError(t('validation.theSelectedCurrencyDoesNotExist'))
  }
  const amountCents = moneyToCents(body.amount, 'amount')
  const month = requiredInteger(body, 'month', 1, 12)
  const year = requiredInteger(body, 'year', 2000, 2200)
  const notes = optionalString(body, 'notes', 2000)
  if (id) {
    requireEntity(db, 'budgets', id)
    db.prepare(`
      UPDATE budgets
      SET category_id = ?, currency_id = ?, amount_cents = ?, month = ?, year = ?,
          notes = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(categoryId, currencyId, amountCents, month, year, notes, id)
  } else {
    const result = db.prepare(`
      INSERT INTO budgets (category_id, currency_id, amount_cents, month, year, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(categoryId, currencyId, amountCents, month, year, notes)
    id = Number(result.lastInsertRowid)
  }
  const row = asRow(db.prepare(`
    SELECT b.*, c.name AS category_name
    FROM budgets b LEFT JOIN categories c ON c.id = b.category_id
    WHERE b.id = ?
  `).get(id))
  return mapBudget(db, row)
}

export function deleteBudget(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'budgets', id)
  db.prepare('DELETE FROM budgets WHERE id = ?').run(id)
  return { id }
}
