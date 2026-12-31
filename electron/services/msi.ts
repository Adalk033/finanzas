import type Database from 'better-sqlite3'
import { addMonths, latestCutOffDate, todayIso } from './dates.js'

export function computeMsiStartDate(transactionDate: string, cutOffDay: number): string {
  const date = new Date(`${transactionDate}T00:00:00Z`)
  if (date.getUTCDate() <= cutOffDay) {
    return transactionDate
  }
  return addMonths(transactionDate, 1, cutOffDay)
}

export function calculateMsiMonthlyAmountCents(amountCents: number, months: number): number {
  // Keep the final installment nonnegative even when long terms amplify cent rounding.
  return Math.min(Math.round(amountCents / months), Math.floor(amountCents / (months - 1)))
}

export function syncMsiRemaining(db: Database.Database): void {
  const rows = db.prepare(`
    SELECT t.id, t.msi_start_date, t.msi_months, i.cut_off_day
    FROM transactions t
    JOIN financial_instruments i ON i.id = t.instrument_id
    WHERE t.is_msi = 1 AND t.msi_start_date IS NOT NULL
  `).all() as Array<{
    id: number
    msi_start_date: string
    msi_months: number
    cut_off_day: number | null
  }>
  const update = db.prepare(`
    UPDATE transactions SET msi_remaining = ?, updated_at = datetime('now') WHERE id = ?
  `)
  for (const row of rows) {
    const latestCutOff = latestCutOffDate(todayIso(), row.cut_off_day ?? 31)
    const start = new Date(`${row.msi_start_date}T00:00:00Z`)
    const end = new Date(`${latestCutOff}T00:00:00Z`)
    const elapsed = (end.getUTCFullYear() - start.getUTCFullYear()) * 12
      + end.getUTCMonth() - start.getUTCMonth()
    const processed = latestCutOff >= row.msi_start_date ? elapsed + 1 : 0
    update.run(Math.max(row.msi_months - processed, 0), row.id)
  }
}
