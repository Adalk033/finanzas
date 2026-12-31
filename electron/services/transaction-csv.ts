import { t } from '../../src/i18n/catalog.js'
import { getDatabase } from '../local-db.js'
import { getInstrument } from './balances.js'
import { type DbRow, toNumber } from './database-rows.js'
import { ValidationError } from './errors.js'
import { syncMsiRemaining } from './msi.js'
import { TRANSACTION_TYPES, saveTransaction } from './transactions.js'
import { moneyToCents, optionalDate, requiredDate, requiredEnum, searchInteger } from './validation.js'

function escapeCsv(value: unknown): string {
  const text = String(value ?? '')
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function parseCsvRows(content: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let current = ''
  let quoted = false
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index]
    if (character === '"') {
      if (quoted && content[index + 1] === '"') {
        current += '"'
        index += 1
      } else {
        quoted = !quoted
      }
      continue
    }
    if (character === ',' && !quoted) {
      row.push(current)
      current = ''
      continue
    }
    if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && content[index + 1] === '\n') index += 1
      row.push(current)
      if (row.some((value) => value.trim())) rows.push(row)
      row = []
      current = ''
      continue
    }
    current += character
  }
  row.push(current)
  if (row.some((value) => value.trim())) rows.push(row)
  if (quoted) {
    throw new ValidationError(t('validation.theCsvContainsAnUnclosedQuotationMark'))
  }
  return rows
}

export function exportTransactionsCsv(): string {
  const db = getDatabase()
  const headers = [
    'date',
    'type',
    'amount',
    'instrument_id',
    'instrument',
    'category_id',
    'subcategory_id',
    'description',
    'notes',
    'affects_balance',
    'is_msi',
    'msi_months',
    'msi_start_date',
  ]
  const rows = db.prepare(`
    SELECT t.*, i.name AS instrument_name
    FROM transactions t
    JOIN financial_instruments i ON i.id = t.instrument_id
    ORDER BY t.transaction_date, t.id
  `).all() as DbRow[]
  return [
    headers.join(','),
    ...rows.map((row) => [
      row.transaction_date,
      row.type,
      toNumber(row.amount_cents) / 100,
      row.instrument_id,
      row.instrument_name,
      row.category_id ?? '',
      row.subcategory_id ?? '',
      row.description ?? '',
      row.notes ?? '',
      row.affects_balance,
      row.is_msi,
      row.msi_months ?? '',
      row.msi_start_date ?? '',
    ].map(escapeCsv).join(',')),
  ].join('\n')
}

export function importTransactionsCsv(content: string): { imported: number; skipped: number } {
  const rows = parseCsvRows(content.replace(/^\uFEFF/, ''))
  if (rows.length < 2 || rows.length > 50_001) {
    throw new ValidationError(t('validation.theCsvMustContain1To50000'))
  }
  const headers = rows[0]
  const requiredHeaders = ['date', 'type', 'amount', 'instrument_id']
  if (!requiredHeaders.every((header) => headers.includes(header)) || new Set(headers).size !== headers.length) {
    throw new ValidationError(t('validation.theCsvIsMissingRequiredColumns'))
  }
  const db = getDatabase()
  const hasMsi = headers.includes('is_msi')
  const invalid = () => new ValidationError(t('desktop.theCsvIsInvalidOrCouldNotBe'))
  if (hasMsi !== headers.includes('msi_months') || (!hasMsi && headers.includes('msi_start_date'))) {
    throw invalid()
  }
  const countMatches = db.prepare(`
    SELECT COUNT(*) FROM transactions
    WHERE instrument_id = @instrumentId AND transaction_date = @transactionDate
      AND type = @type AND amount_cents = @amountCents
      AND COALESCE(description, '') = @description AND COALESCE(notes, '') = @notes
      AND category_id IS @categoryId AND subcategory_id IS @subcategoryId
      AND affects_balance = @affectsBalance
      AND (@hasMsi = 0 OR (is_msi = @isMsi AND msi_months IS @msiMonths
        AND (@msiStartDate IS NULL OR msi_start_date = @msiStartDate)))
  `).pluck()
  // Each existing movement can match at most one row of this file.
  const remaining = new Map<string, number>()
  let imported = 0
  let skipped = 0
  let importedMsi = false
  const operation = db.transaction(() => {
    for (const values of rows.slice(1)) {
      if (values.length !== headers.length) throw invalid()
      const field = (name: string) => values[headers.indexOf(name)] ?? ''
      const flag = (name: string, fallback: boolean) => {
        if (!headers.includes(name)) return fallback
        if (field(name) !== '0' && field(name) !== '1') throw invalid()
        return field(name) === '1'
      }
      const id = (name: string) => searchInteger(field(name), name, 1, Number.MAX_SAFE_INTEGER)
      const instrumentId = id('instrument_id')
      const categoryId = field('category_id') ? id('category_id') : null
      const subcategoryId = field('subcategory_id') ? id('subcategory_id') : null
      if (!/^\d+(?:\.\d{1,2})?$/.test(field('amount').trim())) throw invalid()
      const amount = Number(field('amount'))
      const amountCents = moneyToCents(amount, 'amount')
      const transactionDate = requiredDate({ transactionDate: field('date') }, 'transactionDate')
      const type = requiredEnum({ type: field('type') }, 'type', TRANSACTION_TYPES)
      const description = field('description').trim()
      const notes = field('notes').trim()
      const affectsBalance = flag('affects_balance', true)
      const isMsi = flag('is_msi', false)
      const msiMonths = isMsi ? searchInteger(field('msi_months'), 'msiMonths', 2, Number.MAX_SAFE_INTEGER) : null
      const msiStartDate = optionalDate({ msiStartDate: field('msi_start_date') }, 'msiStartDate')
      if ((!isMsi && (field('msi_months') || msiStartDate)) ||
          (isMsi && headers.includes('msi_start_date') && !msiStartDate)) throw invalid()
      const match = {
        instrumentId, transactionDate, type, amountCents, description, notes, categoryId,
        subcategoryId, affectsBalance: Number(affectsBalance), hasMsi: Number(hasMsi),
        isMsi: Number(isMsi), msiMonths, msiStartDate,
      }
      const key = JSON.stringify(match)
      const available = remaining.get(key) ?? Number(countMatches.get(match))
      remaining.set(key, Math.max(available - 1, 0))
      if (available > 0) {
        skipped += 1
        continue
      }
      const instrument = getInstrument(db, instrumentId)
      saveTransaction(db, {
        instrumentId, categoryId, subcategoryId, currencyId: instrument.currency_id,
        type, amount, description, transactionDate, notes, affectsBalance,
        isMsi, msiMonths, msiStartDate, sourceType: 'csv_import',
      }, undefined, true)
      importedMsi ||= isMsi
      imported += 1
    }
    if (importedMsi) syncMsiRemaining(db)
  })
  operation()
  return { imported, skipped }
}
