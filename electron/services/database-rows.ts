import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { NotFoundError } from './errors.js'

export type DbRow = Record<string, unknown>

export function asRow(value: unknown): DbRow {
  return (value ?? {}) as DbRow
}

export function toNumber(value: unknown): number {
  return typeof value === 'number' ? value : Number(value ?? 0)
}

export function toNullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : toNumber(value)
}

export function toBoolean(value: unknown): boolean {
  return value === true || value === 1
}

export function fromCents(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null
  }

  return toNumber(value) / 100
}

export function sqlPlaceholders(values: readonly unknown[]): string {
  return values.map(() => '?').join(', ')
}

export function requireEntity(db: Database.Database, table: string, id: number): DbRow {
  const allowedTables = new Set([
    'banks', 'financial_instruments', 'categories', 'subcategories', 'transactions',
    'credit_card_statements', 'transfers', 'loans', 'subscriptions', 'fixed_expenses',
    'fixed_expense_payments', 'budgets', 'simulations', 'reminders',
    'recurring_incomes', 'savings_goals',
    'family_expenses',
  ])
  if (!allowedTables.has(table)) {
    throw new Error('Tabla interna no permitida.')
  }
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) as DbRow | undefined
  if (!row) {
    throw new NotFoundError(t('validation.theRequestedRecordDoesNotExist'))
  }
  return row
}
