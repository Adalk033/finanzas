import { transactionDescription } from '../generated-messages.js'
import { type DbRow, fromCents, toBoolean, toNullableNumber, toNumber } from './database-rows.js'

export function mapTransaction(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    instrumentId: toNumber(row.instrument_id),
    instrumentName: row.instrument_name ?? null,
    instrumentType: row.instrument_type ?? null,
    categoryId: toNullableNumber(row.category_id),
    categoryName: row.category_name ?? null,
    subcategoryId: toNullableNumber(row.subcategory_id),
    subcategoryName: row.subcategory_name ?? null,
    currencyId: toNumber(row.currency_id),
    type: row.type,
    amount: fromCents(row.amount_cents),
    description: transactionDescription(row.source_type, row.description) ?? null,
    transactionDate: row.transaction_date,
    notes: row.notes ?? null,
    isMsi: toBoolean(row.is_msi),
    msiMonths: toNullableNumber(row.msi_months),
    msiMonthlyAmount: fromCents(row.msi_monthly_amount_cents),
    msiStartDate: row.msi_start_date ?? null,
    msiRemaining: toNullableNumber(row.msi_remaining),
    affectsBalance: row.affects_balance === undefined ? true : toBoolean(row.affects_balance),
    sourceType: row.source_type ?? null,
    sourceId: toNullableNumber(row.source_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function transactionFrom(): string {
  return `
    FROM transactions t
    JOIN financial_instruments i ON i.id = t.instrument_id
    LEFT JOIN categories c ON c.id = t.category_id
    LEFT JOIN subcategories s ON s.id = t.subcategory_id
  `
}

export function transactionSelect(where = ''): string {
  return `
    SELECT t.*, i.name AS instrument_name, i.type AS instrument_type,
           c.name AS category_name, s.name AS subcategory_name
    ${transactionFrom()}
    ${where}
  `
}
