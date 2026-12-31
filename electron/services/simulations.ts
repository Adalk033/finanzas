import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { simulationMessagesForDisplay } from '../generated-messages.js'
import { getInstrument } from './balances.js'
import { getDashboardSummary } from './dashboard.js'
import { type DbRow, asRow, requireEntity, toBoolean, toNumber } from './database-rows.js'
import { addMonths, todayIso } from './dates.js'
import { ValidationError } from './errors.js'
import { mapInstrument } from './instruments.js'
import { calculateMsiMonthlyAmountCents } from './msi.js'
import { getMonthlyObligationsBreakdown } from './projections.js'
import {
  type Input,
  moneyToCents,
  optionalDate,
  optionalInteger,
  optionalRate,
  optionalString,
  requiredEnum,
  requiredString,
} from './validation.js'

const SIMULATION_TYPES = new Set(['direct_purchase', 'msi', 'loan'])
const LEGACY_MSI_MONTHS = [3, 6, 9, 12, 18, 24]

function mapSimulation(row: DbRow): Record<string, unknown> {
  const snapshot = JSON.parse(String(row.snapshot_json)) as Record<string, unknown>
  const result = JSON.parse(String(row.result_json)) as Record<string, unknown>
  const instrument = snapshot.instrument as { id?: number } | null
  // Older snapshots used a fixed set of terms; recover only a unique historical match.
  const legacyMsiMonths = result.scenarioType === 'msi'
    ? LEGACY_MSI_MONTHS.filter((months) =>
        Math.round(toNumber(result.amount) * 100 / months) === Math.round(toNumber(result.monthlyImpact) * 100))
    : []
  const input = snapshot.input ?? {
    name: row.name,
    description: row.description ?? '',
    simulationDate: row.simulation_date,
    scenarioType: result.scenarioType,
    amount: result.amount,
    instrumentId: instrument?.id ?? null,
    msiMonths: legacyMsiMonths.length === 1 ? legacyMsiMonths[0] : null,
    loanMonths: null,
    annualRate: null,
    creditUtilizationWarningThreshold: 50,
  }
  return {
    id: toNumber(row.id),
    name: row.name,
    description: row.description ?? null,
    simulationDate: row.simulation_date,
    snapshotJson: snapshot,
    resultJson: {
      ...result,
      reasons: simulationMessagesForDisplay(result.reasons),
      warnings: simulationMessagesForDisplay(result.warnings),
    },
    input,
    isFavorable: row.is_favorable === null ? null : toBoolean(row.is_favorable),
    createdAt: row.created_at,
  }
}

export function listSimulations(db: Database.Database): Record<string, unknown>[] {
  return (db.prepare('SELECT * FROM simulations ORDER BY simulation_date DESC, id DESC').all() as DbRow[])
    .map(mapSimulation)
}

export function saveSimulation(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  if (id !== undefined) requireEntity(db, 'simulations', id)
  const name = requiredString(body, 'name', 150)
  const description = optionalString(body, 'description', 2000)
  const simulationDate = optionalDate(body, 'simulationDate') ?? todayIso()
  const scenarioType = requiredEnum(body, 'scenarioType', SIMULATION_TYPES)
  const amountCents = moneyToCents(body.amount, 'amount')
  const instrumentId = optionalInteger(body, 'instrumentId')
  const instrument = instrumentId === null || scenarioType === 'loan' ? null : getInstrument(db, instrumentId)
  const msiMonths = optionalInteger(body, 'msiMonths', 2)
  const loanMonths = optionalInteger(body, 'loanMonths', 1, 600)
  const annualRate = optionalRate(body, 'annualRate')
  if (scenarioType === 'msi' && msiMonths === null) {
    throw new ValidationError(t('validation.enterAWholeNumberOfAtLeast2'))
  }
  if (scenarioType === 'msi' && instrument?.type !== 'credit_card') {
    throw new ValidationError(t('validation.theInterestFreeInstallmentSimulationRequiresACredit'))
  }
  if (scenarioType === 'loan' && annualRate === null) {
    throw new ValidationError(t('validation.theLoanSimulationRequiresAnAnnualRate'))
  }
  if (scenarioType === 'loan' && !loanMonths) {
    throw new ValidationError(t('validation.theLoanSimulationRequiresATermInMonths'))
  }
  const creditUtilizationWarningThreshold = optionalInteger(body, 'creditUtilizationWarningThreshold', 1, 100) ?? 50
  const summary = getDashboardSummary(db)
  const commitments = getMonthlyObligationsBreakdown(db)
  const msiRows = db.prepare(`
    SELECT t.amount_cents, t.msi_monthly_amount_cents, t.msi_months, t.msi_remaining
    FROM transactions t
    JOIN financial_instruments i ON i.id = t.instrument_id
    WHERE t.type = 'expense' AND t.is_msi = 1 AND t.msi_remaining > 0
      AND i.type = 'credit_card' AND i.is_active = 1
      AND COALESCE(t.source_type, '') NOT IN ('reconciliation', 'opening_balance')
  `).all() as DbRow[]
  const existingMsiCents = msiRows.reduce((total, row) => total + (
    toNumber(row.msi_remaining) === 1
      ? toNumber(row.amount_cents) - toNumber(row.msi_monthly_amount_cents) * (toNumber(row.msi_months) - 1)
      : toNumber(row.msi_monthly_amount_cents)
  ), 0)
  const monthlyDebtCents = commitments.loans + existingMsiCents
  const obligations = commitments.recurring + monthlyDebtCents
  const periodEnd = `${todayIso().slice(0, 7)}-01`
  const threeMonthsAgo = addMonths(periodEnd, -3)
  const averages = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN type = 'income' THEN amount_cents ELSE 0 END), 0) / 3 AS income,
      COALESCE(SUM(CASE WHEN type = 'expense' AND is_msi = 0 THEN amount_cents ELSE 0 END), 0) / 3 AS expense
    FROM transactions
    WHERE transaction_date >= ? AND transaction_date < ?
      AND COALESCE(source_type, '') NOT IN ('reconciliation', 'opening_balance')
  `).get(threeMonthsAgo, periodEnd) as { income: number; expense: number }
  let monthlyImpact = amountCents
  if (scenarioType === 'msi' && msiMonths !== null) {
    monthlyImpact = calculateMsiMonthlyAmountCents(amountCents, msiMonths)
  } else if (scenarioType === 'loan') {
    const rate = (annualRate ?? 0) / 100 / 12
    monthlyImpact = rate === 0
      ? Math.round(amountCents / (loanMonths ?? 1))
      : Math.round(amountCents * rate * ((1 + rate) ** (loanMonths ?? 1)) / (((1 + rate) ** (loanMonths ?? 1)) - 1))
  }
  const projectedAvailableCents = Math.round(toNumber(summary.totalAvailable) * 100)
    - (scenarioType === 'direct_purchase' && instrument?.type !== 'credit_card' ? amountCents : 0)
  const creditAvailableCents = instrument?.type === 'credit_card'
    ? toNumber(instrument.credit_limit_cents) - toNumber(instrument.current_balance_cents) - amountCents
    : null
  const averageIncomeCents = Math.round(toNumber(averages.income))
  const averageExpenseCents = Math.round(toNumber(averages.expense))
  // Historical ordinary spending already includes recurring charges; MSI principal is excluded above.
  const monthlyLivingCostsCents = Math.max(averageExpenseCents, commitments.recurring)
  const monthlyDisposableCents = averageIncomeCents - monthlyLivingCostsCents - monthlyDebtCents
  const emergencyReserveCents = (monthlyLivingCostsCents + monthlyDebtCents) * 3
  const newDebtPaymentCents = scenarioType === 'direct_purchase' && instrument?.type !== 'credit_card' ? 0 : monthlyImpact
  const debtServiceRatio = averageIncomeCents > 0
    ? (monthlyDebtCents + newDebtPaymentCents) / averageIncomeCents
    : 1
  const projectedCreditUtilization = instrument?.type === 'credit_card'
    ? (
        toNumber(instrument.current_balance_cents) + amountCents
      ) / Math.max(toNumber(instrument.credit_limit_cents), 1)
    : null
  const reasons: string[] = []
  const warnings: string[] = []
  if (projectedAvailableCents < 0) reasons.push('El disponible proyectado quedaría negativo.')
  if (creditAvailableCents !== null && creditAvailableCents < 0) reasons.push('La compra excede el crédito disponible de la tarjeta.')
  if (averageIncomeCents <= 0) reasons.push('No hay ingresos registrados en los tres meses completos analizados para evaluar la capacidad de pago.')
  if (monthlyDisposableCents < monthlyImpact) reasons.push('El margen mensual no alcanza para cubrir el nuevo compromiso.')
  if (averageIncomeCents > 0 && debtServiceRatio > 0.4) reasons.push('Los pagos de deuda con el nuevo compromiso superan el 40% del ingreso promedio.')
  if (scenarioType === 'direct_purchase' && instrument?.type !== 'credit_card'
    && projectedAvailableCents < emergencyReserveCents) {
    reasons.push('La compra dejaría menos de tres meses de gastos y pagos comprometidos como reserva.')
  }
  if (projectedCreditUtilization !== null && projectedCreditUtilization > creditUtilizationWarningThreshold / 100) {
    warnings.push(`La utilización proyectada de la tarjeta supera el umbral de advertencia de ${creditUtilizationWarningThreshold}%.`)
  }
  if (toNumber(summary.totalCreditDebt) > 0) {
    warnings.push('Se incluyen los MSI vigentes. Los pagos de saldos revolventes o estados de cuenta pendientes deben revisarse por separado.')
  }
  const favorable = reasons.length === 0
  const snapshot = {
    input: {
      name, description: description ?? '', simulationDate, scenarioType,
      amount: amountCents / 100,
      instrumentId: scenarioType === 'loan' ? null : instrumentId,
      msiMonths: scenarioType === 'msi' ? msiMonths : null,
      loanMonths: scenarioType === 'loan' ? loanMonths : null,
      annualRate: scenarioType === 'loan' ? annualRate : null,
      creditUtilizationWarningThreshold,
    },
    summary,
    calculationVersion: 2,
    averagePeriodStart: threeMonthsAgo,
    averagePeriodEndExclusive: periodEnd,
    monthlyRecurringExpenses: commitments.recurring / 100,
    monthlyLoanPayments: commitments.loans / 100,
    monthlyMsiPayments: existingMsiCents / 100,
    monthlyDebtPayments: monthlyDebtCents / 100,
    monthlyObligations: obligations / 100,
    averageMonthlyIncome: averageIncomeCents / 100,
    averageMonthlyExpense: averageExpenseCents / 100,
    emergencyReserveTarget: emergencyReserveCents / 100,
    instrument: instrument ? mapInstrument(instrument) : null,
  }
  const resultJson = {
    calculationVersion: 2,
    reasons,
    warnings,
    creditUtilizationWarningThreshold,
    scenarioType,
    amount: amountCents / 100,
    monthlyImpact: monthlyImpact / 100,
    projectedAvailable: projectedAvailableCents / 100,
    projectedCreditAvailable: creditAvailableCents === null ? null : creditAvailableCents / 100,
    monthlyDisposable: monthlyDisposableCents / 100,
    debtServiceRatio: Math.round(debtServiceRatio * 10_000) / 100,
    projectedCreditUtilization: projectedCreditUtilization === null
      ? null
      : Math.round(projectedCreditUtilization * 10_000) / 100,
    isFavorable: favorable,
  }
  if (id !== undefined) {
    db.prepare(`
      UPDATE simulations SET name = ?, description = ?, simulation_date = ?,
        snapshot_json = ?, result_json = ?, is_favorable = ? WHERE id = ?
    `).run(name, description, simulationDate, JSON.stringify(snapshot), JSON.stringify(resultJson), Number(favorable), id)
    return mapSimulation(asRow(db.prepare('SELECT * FROM simulations WHERE id = ?').get(id)))
  }
  const result = db.prepare(`
    INSERT INTO simulations (
      name, description, simulation_date, snapshot_json, result_json, is_favorable
    ) VALUES (?, ?, ?, ?, ?, ?)
  `).run(name, description, simulationDate, JSON.stringify(snapshot), JSON.stringify(resultJson), Number(favorable))
  return mapSimulation(asRow(db.prepare('SELECT * FROM simulations WHERE id = ?').get(result.lastInsertRowid)))
}

export function deleteSimulation(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'simulations', id)
  db.prepare('DELETE FROM simulations WHERE id = ?').run(id)
  return { id }
}
