import type Database from 'better-sqlite3'
import { getLocale, t } from '../../src/i18n/catalog.js'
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
import { addMonths, todayIso } from './dates.js'
import { ValidationError } from './errors.js'
import {
  type Input,
  filterChoices,
  integerFilterChoices,
  moneyToCents,
  optionalInteger,
  optionalString,
  requiredDate,
  requiredMonth,
  requiredString,
} from './validation.js'

function mapFamilyExpense(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    categoryId: toNullableNumber(row.category_id),
    categoryName: row.category_name ?? null,
    subcategoryId: toNullableNumber(row.subcategory_id),
    subcategoryName: row.subcategory_name ?? null,
    currencyId: toNumber(row.currency_id),
    amount: fromCents(row.amount_cents),
    description: row.description,
    expenseDate: row.expense_date,
    notes: row.notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function duplicateTransactionToFamily(db: Database.Database, id: number): Record<string, unknown> {
  return db.transaction(() => {
    const row = requireEntity(db, 'transactions', id)
    if (row.type !== 'expense' || row.source_type != null) {
      throw new ValidationError(t('validation.onlyManualExpensesCanBeCopiedToFamily'))
    }
    if (toNumber(row.currency_id) !== 1) {
      throw new ValidationError(t('validation.familyExpensesMustBeInMxn'))
    }
    const expense = saveFamilyExpense(db, {
      categoryId: row.category_id,
      subcategoryId: row.subcategory_id,
      amount: fromCents(row.amount_cents),
      description: row.description || t('generated.expenseCopiedFromTransactions'),
      expenseDate: row.transaction_date,
      notes: row.notes,
    })
    return expense
  })()
}

function familyExpenseSelect(where = ''): string {
  return `
    SELECT fe.*, c.name AS category_name, s.name AS subcategory_name
    FROM family_expenses fe
    LEFT JOIN categories c ON c.id = fe.category_id
    LEFT JOIN subcategories s ON s.id = fe.subcategory_id
    ${where}
  `
}

function validateFamilyExpense(db: Database.Database, body: Input): {
  categoryId: number | null
  subcategoryId: number | null
  amountCents: number
  description: string
  expenseDate: string
  notes: string | null
} {
  const categoryId = optionalInteger(body, 'categoryId')
  const subcategoryId = optionalInteger(body, 'subcategoryId')
  validateCategoryLinks(db, categoryId, subcategoryId)
  if (categoryId !== null) {
    const category = db.prepare('SELECT type FROM categories WHERE id = ?').get(categoryId) as { type: string }
    if (category.type !== 'expense' && category.type !== 'both') {
      throw new ValidationError(t('validation.theSelectedCategoryIsNotAnExpenseCategory'))
    }
  }
  return {
    categoryId,
    subcategoryId,
    amountCents: moneyToCents(body.amount, 'amount'),
    description: requiredString(body, 'description', 255),
    expenseDate: requiredDate(body, 'expenseDate'),
    notes: optionalString(body, 'notes', 2000),
  }
}

export function listFamilyExpenses(db: Database.Database, url: URL): Record<string, unknown>[] {
  const selectedMonths = filterChoices(url, 'month', requiredMonth)
  const months = selectedMonths.length ? selectedMonths : [todayIso().slice(0, 7)]
  const categoryIds = integerFilterChoices(url, 'category_id')
  const search = url.searchParams.get('search')?.trim()
  const clauses = [`(${months.map(() => 'fe.expense_date BETWEEN ? AND ?').join(' OR ')})`]
  const params: unknown[] = months.flatMap((month) => {
    const start = `${month}-01`
    const end = new Date(`${start}T00:00:00Z`)
    end.setUTCMonth(end.getUTCMonth() + 1, 0)
    return [start, end.toISOString().slice(0, 10)]
  })
  if (categoryIds.length) {
    clauses.push(`fe.category_id IN (${sqlPlaceholders(categoryIds)})`)
    params.push(...categoryIds)
  }
  if (search) {
    if (search.length > 100) throw new ValidationError(t('validation.searchTermsCannotExceed100Characters'))
    clauses.push('(fe.description LIKE ? OR fe.notes LIKE ?)')
    params.push(`%${search}%`, `%${search}%`)
  }
  const where = `WHERE ${clauses.join(' AND ')}`
  return (db.prepare(`${familyExpenseSelect(where)} ORDER BY fe.expense_date DESC, fe.id DESC`).all(...params) as DbRow[])
    .map(mapFamilyExpense)
}

export function saveFamilyExpense(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const input = validateFamilyExpense(db, body)
  const operation = db.transaction(() => {
    if (id) {
      requireEntity(db, 'family_expenses', id)
      db.prepare(`
        UPDATE family_expenses
        SET category_id = ?, subcategory_id = ?, amount_cents = ?, description = ?,
            expense_date = ?, notes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        input.categoryId, input.subcategoryId, input.amountCents, input.description,
        input.expenseDate, input.notes, id,
      )
    } else {
      const result = db.prepare(`
        INSERT INTO family_expenses (
          category_id, subcategory_id, currency_id, amount_cents, description, expense_date, notes
        ) VALUES (?, ?, 1, ?, ?, ?, ?)
      `).run(
        input.categoryId, input.subcategoryId, input.amountCents, input.description,
        input.expenseDate, input.notes,
      )
      id = Number(result.lastInsertRowid)
    }
  })
  operation()
  return mapFamilyExpense(asRow(db.prepare(familyExpenseSelect('WHERE fe.id = ?')).get(id)))
}

export function deleteFamilyExpense(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'family_expenses', id)
  db.prepare('DELETE FROM family_expenses WHERE id = ?').run(id)
  return { id }
}

export function getFamilyDashboard(db: Database.Database, month: string): Record<string, unknown> {
  const start = `${requiredMonth(month)}-01`
  const end = addMonths(start, 1)
  const summary = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total, COUNT(*) AS expense_count
    FROM family_expenses
    WHERE expense_date >= ? AND expense_date < ?
  `).get(start, end) as { total: number; expense_count: number }
  const categories = db.prepare(`
    SELECT c.name AS category, SUM(fe.amount_cents) AS total
    FROM family_expenses fe
    LEFT JOIN categories c ON c.id = fe.category_id
    WHERE fe.expense_date >= ? AND fe.expense_date < ?
    GROUP BY c.name
    ORDER BY total DESC
  `).all(start, end) as Array<{ category: string | null; total: number }>
  const monthlyTrend = Array.from({ length: 6 }, (_, index) => {
    const trendStart = addMonths(start, index - 5)
    const date = new Date(`${trendStart}T00:00:00Z`)
    const label = new Intl.DateTimeFormat(getLocale(), {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    }).format(date)
    const row = db.prepare(`
      SELECT COALESCE(SUM(amount_cents), 0) AS total
      FROM family_expenses
      WHERE expense_date >= ? AND expense_date < ?
    `).get(trendStart, addMonths(trendStart, 1)) as { total: number }
    return { month: label, total: toNumber(row.total) / 100 }
  })
  const total = toNumber(summary.total) / 100
  const expenseCount = toNumber(summary.expense_count)
  return {
    month,
    summary: {
      total,
      expenseCount,
      averageExpense: expenseCount > 0 ? Math.round(toNumber(summary.total) / expenseCount) / 100 : 0,
    },
    expensesByCategory: categories.map((row) => ({ category: row.category ?? t('common.noCategory'), total: toNumber(row.total) / 100 })),
    monthlyTrend,
  }
}
