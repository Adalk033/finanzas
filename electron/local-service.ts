import type Database from 'better-sqlite3'
import { getLocale, t } from '../src/i18n/catalog.js'
import type { ApiResponse } from '../src/types/config.js'
import { simulationMessagesForDisplay } from './generated-messages.js'
import { getDatabase } from './local-db.js'
import { getInstrument } from './services/balances.js'
import { deleteBank, listBanks, saveBank } from './services/banks.js'
import { deleteBudget, listBudgets, saveBudget } from './services/budgets.js'
import {
  deleteCategory,
  deleteSubcategory,
  listCategories,
  listSubcategories,
  saveCategory,
  saveSubcategory,
} from './services/categories.js'
import { databaseInfo } from './services/database-info.js'
import {
  type DbRow,
  asRow,
  requireEntity,
  toBoolean,
  toNullableNumber,
  toNumber,
} from './services/database-rows.js'
import { addDays, addMonths, nextMonthlyDateOnOrAfter, todayIso } from './services/dates.js'
import { NotFoundError, ValidationError, safeError } from './services/errors.js'
import {
  deleteFamilyExpense,
  duplicateTransactionToFamily,
  getFamilyDashboard,
  listFamilyExpenses,
  saveFamilyExpense,
} from './services/family-expenses.js'
import {
  deleteFixedExpense,
  deleteFixedExpensePayment,
  listAllFixedExpensePayments,
  listFixedExpensePayments,
  listFixedExpenses,
  saveFixedExpense,
  saveFixedExpensePayment,
} from './services/fixed-expenses.js'
import {
  deleteInstrument,
  listInstruments,
  mapInstrument,
  reconcileInstrument,
  saveInstrument,
} from './services/instruments.js'
import {
  deleteLoan,
  listLoanPayments,
  listLoans,
  payLoanInstallment,
  reconcileLoan,
  saveLoan,
  undoLoanInstallment,
} from './services/loans.js'
import { calculateMsiMonthlyAmountCents } from './services/msi.js'
import {
  DASHBOARD_EXPENSE_PERIODS,
  DASHBOARD_EXPENSE_PERIOD_DEFAULT,
  getDashboardBalanceEvolutionPeriod,
  getDashboardPreferences,
  getSidebarPreferences,
  saveDashboardPreferences,
  saveSidebarPreference,
} from './services/preferences.js'
import {
  deleteRecurringIncome,
  listRecurringIncomes,
  nextRecurringIncomeDate,
  processDueRecurringIncomes,
  saveRecurringIncome,
} from './services/recurring-incomes.js'
import {
  deleteDismissedReminders,
  deletePendingReminders,
  deleteReminder,
  dismissAllReminders,
  ensureAutomaticReminders,
  listReminders,
  saveReminder,
} from './services/reminders.js'
import { deleteSavingsGoal, listSavingsGoals, saveSavingsGoal } from './services/savings-goals.js'
import {
  deleteStatement,
  ensureAutomaticStatements,
  listStatementMovements,
  listStatements,
  saveStatement,
} from './services/statements.js'
import {
  deleteSubscription,
  listSubscriptions,
  processDueSubscriptions,
  saveSubscription,
} from './services/subscriptions.js'
import { deleteTransaction, listTransactions, saveTransaction } from './services/transactions.js'
import { deleteTransfer, listTransfers, saveTransfer } from './services/transfers.js'
import {
  type Input,
  moneyToCents,
  optionalDate,
  optionalInteger,
  optionalRate,
  optionalString,
  parseBody,
  requiredEnum,
  requiredString,
} from './services/validation.js'

export { getLocalDatabaseInfo } from './services/database-info.js'
export { todayIso } from './services/dates.js'
export { getDueReminderNotifications } from './services/reminders.js'
export { exportTransactionsCsv, importTransactionsCsv } from './services/transaction-csv.js'

export type LocalRequestPayload = {
  path: string
  method?: string
  body?: string
}

const SIMULATION_TYPES = new Set(['direct_purchase', 'msi', 'loan'])
const LEGACY_MSI_MONTHS = [3, 6, 9, 12, 18, 24]
const MULTIPLE_FILTER_ROUTES = new Set(['/transactions', '/family-expenses', '/budgets'])
const MAX_FILTER_ROUTE_LENGTH = 24_576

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

function listSimulations(db: Database.Database): Record<string, unknown>[] {
  return (db.prepare('SELECT * FROM simulations ORDER BY simulation_date DESC, id DESC').all() as DbRow[])
    .map(mapSimulation)
}

function saveSimulation(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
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

function deleteSimulation(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'simulations', id)
  db.prepare('DELETE FROM simulations WHERE id = ?').run(id)
  return { id }
}

function getDashboardSummary(db: Database.Database): Record<string, number> {
  const instruments = db.prepare(`
    SELECT
      COALESCE(SUM(CASE
        WHEN type = 'account' OR (type = 'debit_card' AND linked_account_id IS NULL)
        THEN current_amount_cents ELSE 0 END), 0) AS available,
      COALESCE(SUM(CASE WHEN type = 'credit_card' THEN MAX(current_balance_cents, 0) ELSE 0 END), 0) AS credit_debt,
      COALESCE(SUM(CASE WHEN type = 'credit_card' THEN available_credit_cents ELSE 0 END), 0) AS available_credit
    FROM financial_instruments WHERE is_active = 1
  `).get() as { available: number; credit_debt: number; available_credit: number }
  const loans = db.prepare(`
    SELECT COALESCE(SUM(remaining_amount_cents), 0) AS total FROM loans WHERE is_active = 1
  `).get() as { total: number }
  const totalAvailable = toNumber(instruments.available) / 100
  const totalCreditDebt = toNumber(instruments.credit_debt) / 100
  const totalLoanDebt = toNumber(loans.total) / 100
  return {
    totalAvailable,
    totalCreditDebt,
    totalLoanDebt,
    totalAvailableCredit: toNumber(instruments.available_credit) / 100,
    netBalance: totalAvailable - totalCreditDebt - totalLoanDebt,
  }
}

function getDashboardUpcomingCommitments(db: Database.Database): Record<string, unknown> {
  const startDate = todayIso()
  const endDate = addDays(startDate, 30)
  type Commitment = {
    id: string
    name: string
    date: string
    amountCents: number
    type: 'subscription' | 'fixed_expense' | 'loan_payment' | 'card_payment'
    instrumentName: string | null
    affectsAvailableBalance: boolean
  }
  const commitments: Commitment[] = []

  const subscriptions = db.prepare(`
    SELECT s.id, s.name, s.next_billing, s.amount_cents, i.name AS instrument_name
    FROM subscriptions s
    JOIN financial_instruments i ON i.id = s.instrument_id
    WHERE s.is_active = 1 AND s.next_billing BETWEEN ? AND ?
  `).all(startDate, endDate) as Array<{
    id: number
    name: string
    next_billing: string
    amount_cents: number
    instrument_name: string | null
  }>
  for (const subscription of subscriptions) {
    commitments.push({
      id: `subscription-${subscription.id}`,
      name: subscription.name,
      date: subscription.next_billing,
      amountCents: toNumber(subscription.amount_cents),
      type: 'subscription',
      instrumentName: subscription.instrument_name,
      affectsAvailableBalance: true,
    })
  }

  const fixedExpenses = db.prepare(`
    SELECT f.id, f.name, f.payment_day, f.estimated_amount_cents, i.name AS instrument_name
    FROM fixed_expenses f
    LEFT JOIN financial_instruments i ON i.id = f.instrument_id
    WHERE f.is_active = 1 AND f.payment_day IS NOT NULL
  `).all() as Array<{
    id: number
    name: string
    payment_day: number
    estimated_amount_cents: number
    instrument_name: string | null
  }>
  const paidFixedExpenseAmount = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total_cents
    FROM fixed_expense_payments
    WHERE fixed_expense_id = ?
      AND period_month = ?
      AND period_year = ?
      AND is_paid = 1
  `)
  for (const expense of fixedExpenses) {
    const paymentDate = nextMonthlyDateOnOrAfter(startDate, toNumber(expense.payment_day))
    if (paymentDate <= endDate) {
      const periodMonth = Number(paymentDate.slice(5, 7))
      const periodYear = Number(paymentDate.slice(0, 4))
      const paidAmount = paidFixedExpenseAmount.get(expense.id, periodMonth, periodYear) as { total_cents: number }
      const paidCents = toNumber(paidAmount.total_cents)
      const remainingCents = Math.max(toNumber(expense.estimated_amount_cents) - paidCents, 0)
      if (remainingCents === 0) {
        continue
      }
      commitments.push({
        id: `fixed-expense-${expense.id}-${paymentDate}`,
        name: expense.name,
        date: paymentDate,
        amountCents: remainingCents,
        type: 'fixed_expense',
        instrumentName: expense.instrument_name,
        affectsAvailableBalance: true,
      })
    }
  }

  const loanPayments = db.prepare(`
    SELECT p.id, l.name, p.payment_date, p.amount_cents, l.affects_instrument_balance,
           i.name AS instrument_name
    FROM loan_payments p
    JOIN loans l ON l.id = p.loan_id
    LEFT JOIN financial_instruments i ON i.id = l.instrument_id
    WHERE p.is_paid = 0 AND l.is_active = 1 AND p.payment_date BETWEEN ? AND ?
  `).all(startDate, endDate) as Array<{
    id: number
    name: string
    payment_date: string
    amount_cents: number
    affects_instrument_balance: number
    instrument_name: string | null
  }>
  for (const payment of loanPayments) {
    commitments.push({
      id: `loan-payment-${payment.id}`,
      name: payment.name,
      date: payment.payment_date,
      amountCents: toNumber(payment.amount_cents),
      type: 'loan_payment',
      instrumentName: payment.instrument_name,
      affectsAvailableBalance: toBoolean(payment.affects_instrument_balance),
    })
  }

  const cardPayments = db.prepare(`
    SELECT st.id, i.name, st.payment_due_date,
           MAX(st.total_amount_cents - COALESCE(st.paid_amount_cents, 0) - st.reconciliation_applied_cents, 0) AS amount_cents
    FROM credit_card_statements st
    JOIN financial_instruments i ON i.id = st.instrument_id
    WHERE st.is_paid = 0 AND st.payment_due_date BETWEEN ? AND ?
      AND st.total_amount_cents > COALESCE(st.paid_amount_cents, 0) + st.reconciliation_applied_cents
  `).all(startDate, endDate) as Array<{
    id: number
    name: string
    payment_due_date: string
    amount_cents: number
  }>
  for (const payment of cardPayments) {
    commitments.push({
      id: `card-payment-${payment.id}`,
      name: t('generated.cardPayment', { name: payment.name }),
      date: payment.payment_due_date,
      amountCents: toNumber(payment.amount_cents),
      type: 'card_payment',
      instrumentName: payment.name,
      affectsAvailableBalance: true,
    })
  }

  commitments.sort((first, second) => first.date.localeCompare(second.date) || first.name.localeCompare(second.name))
  const totalCents = commitments.reduce(
    (sum, commitment) => sum + (commitment.affectsAvailableBalance ? commitment.amountCents : 0),
    0,
  )
  const summary = getDashboardSummary(db)
  return {
    total: totalCents / 100,
    availableAfterCommitments: summary.totalAvailable - totalCents / 100,
    items: commitments.map(({ amountCents, ...commitment }) => ({
      ...commitment,
      amount: amountCents / 100,
    })),
  }
}

function getDashboardExpensesByCategory(db: Database.Database, period: string): Record<string, unknown>[] {
  if (!DASHBOARD_EXPENSE_PERIODS.has(period)) {
    throw new ValidationError(t('validation.theExpensePeriodIsInvalid'))
  }
  const currentMonth = `${todayIso().slice(0, 7)}-01`
  const periods: Record<string, { start: string; end: string }> = {
    current_month: { start: currentMonth, end: addMonths(currentMonth, 1) },
    previous_month: { start: addMonths(currentMonth, -1), end: currentMonth },
    last_3_months: { start: addMonths(currentMonth, -2), end: addMonths(currentMonth, 1) },
    last_year: { start: addMonths(currentMonth, -11), end: addMonths(currentMonth, 1) },
  }
  const selectedPeriod = periods[period]
  const rows = db.prepare(`
    SELECT c.name AS category, SUM(t.amount_cents) AS total
    FROM transactions t
    LEFT JOIN categories c ON c.id = t.category_id
    WHERE t.type = 'expense'
      AND COALESCE(t.source_type, '') <> 'opening_balance'
      AND t.transaction_date >= ?
      AND t.transaction_date < ?
    GROUP BY c.name
    ORDER BY total DESC
  `).all(selectedPeriod.start, selectedPeriod.end) as Array<{ category: string | null; total: number }>
  return rows.map((row) => ({ category: row.category ?? t('common.noCategory'), total: row.total / 100 }))
}

function monthSequence(count: number, includeCurrent = true): Array<{ start: string; label: string }> {
  const current = `${todayIso().slice(0, 7)}-01`
  const months: Array<{ start: string; label: string }> = []
  const firstOffset = includeCurrent ? -(count - 1) : 1
  for (let index = 0; index < count; index += 1) {
    const start = addMonths(current, firstOffset + index)
    const date = new Date(`${start}T00:00:00Z`)
    const label = new Intl.DateTimeFormat(getLocale(), {
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    }).format(date)
    months.push({ start, label })
  }
  return months
}

function getDashboardCashFlow(db: Database.Database): Record<string, unknown>[] {
  return monthSequence(6).map(({ start, label }) => {
    const end = addMonths(start, 1)
    const row = db.prepare(`
      SELECT
        COALESCE(SUM(CASE
          WHEN t.type = 'income' AND t.affects_balance = 1
            AND (i.type IN ('account', 'debit_card') OR t.source_type = 'reconciliation')
          THEN t.amount_cents ELSE 0 END), 0) AS income,
        COALESCE(SUM(CASE
          WHEN t.type = 'income' AND t.affects_balance = 1
            AND i.type IN ('account', 'debit_card')
          THEN t.amount_cents ELSE 0 END), 0) AS cash_income,
        COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount_cents ELSE 0 END), 0) AS expense,
        COALESCE(SUM(CASE
          WHEN t.affects_balance = 1 AND t.type = 'expense'
            AND i.type IN ('account', 'debit_card')
          THEN t.amount_cents ELSE 0 END), 0) AS cash_expenses
      FROM transactions t
      JOIN financial_instruments i ON i.id = t.instrument_id
      WHERE t.transaction_date >= ? AND t.transaction_date < ?
        AND COALESCE(t.source_type, '') <> 'opening_balance'
    `).get(start, end) as { income: number; cash_income: number; expense: number; cash_expenses: number }
    const debt = db.prepare(`
      SELECT
        (SELECT COALESCE(SUM(amount_cents), 0)
          FROM transfers
          WHERE type = 'card_payment' AND transfer_date >= ? AND transfer_date < ?) +
        (SELECT COALESCE(SUM(p.amount_cents), 0)
          FROM loan_payments p
          JOIN loans l ON l.id = p.loan_id
          WHERE p.is_paid = 1 AND p.affects_instrument_balance = 1 AND l.instrument_id IS NOT NULL
            AND p.paid_date >= ? AND p.paid_date < ?) AS total
    `).get(start, end, start, end) as { total: number }
    const incomeCents = toNumber(row.income)
    // Credit reconciliations change recognized income, but do not deposit cash into an account.
    const cashIncomeCents = toNumber(row.cash_income)
    const expenseCents = toNumber(row.expense)
    const debtPaymentsCents = toNumber(debt.total)
    const cashExpensesCents = toNumber(row.cash_expenses)
    const netSavingsCents = incomeCents - expenseCents
    return {
      month: label,
      income: incomeCents / 100,
      expense: expenseCents / 100,
      debtPayments: debtPaymentsCents / 100,
      netCashFlow: (cashIncomeCents - cashExpensesCents - debtPaymentsCents) / 100,
      netSavings: netSavingsCents / 100,
      savingsRate: incomeCents > 0 ? Math.round(netSavingsCents / incomeCents * 10_000) / 100 : null,
    }
  })
}

function balanceEvolutionSequence(period: string): Array<{ date: string; label: string }> {
  const monthsByPeriod: Record<string, number> = {
    one_month: 1,
    three_months: 3,
    six_months: 6,
  }
  const months = monthsByPeriod[period]
  if (!months) {
    throw new ValidationError(t('validation.theBalanceHistoryPeriodIsInvalid'))
  }

  const end = todayIso()
  const start = addMonths(end, -months)
  const points: Array<{ date: string; label: string }> = []
  for (let date = start; date < end; date = addDays(date, 5)) {
    points.push({
      date,
      label: new Intl.DateTimeFormat(getLocale(), {
        day: 'numeric',
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC',
      }).format(new Date(`${date}T00:00:00Z`)),
    })
  }
  points.push({
    date: end,
    label: new Intl.DateTimeFormat(getLocale(), {
      day: 'numeric',
      month: 'short',
      year: '2-digit',
      timeZone: 'UTC',
    }).format(new Date(`${end}T00:00:00Z`)),
  })
  return points
}

function getDashboardBalanceEvolution(db: Database.Database): Record<string, unknown> {
  const instruments = db.prepare(`
    SELECT
      id,
      name,
      current_amount_cents,
      (
        SELECT MIN(t.transaction_date)
        FROM transactions t
        WHERE t.instrument_id = financial_instruments.id
          AND t.source_type = 'opening_balance'
      ) AS opening_date
    FROM financial_instruments
    WHERE is_active = 1
      AND (type = 'account' OR (type = 'debit_card' AND linked_account_id IS NULL))
    ORDER BY name
  `).all() as Array<{
    id: number
    name: string
    current_amount_cents: number
    opening_date: string | null
  }>
  const period = getDashboardBalanceEvolutionPeriod(db)
  const dates = balanceEvolutionSequence(period)
  const series = instruments.map((instrument) => ({
    key: `instrument_${instrument.id}`,
    label: instrument.name,
  }))
  const laterTransactionsStatement = db.prepare(`
    SELECT COALESCE(SUM(CASE
      WHEN t.type = 'income' THEN t.amount_cents ELSE -t.amount_cents END), 0) AS net
    FROM transactions t
    JOIN financial_instruments movement_instrument ON movement_instrument.id = t.instrument_id
    WHERE (t.instrument_id = ? OR movement_instrument.linked_account_id = ?)
      AND t.affects_balance = 1 AND t.transaction_date > ?
  `)
  const laterTransfersStatement = db.prepare(`
    SELECT
      COALESCE(SUM(CASE
        WHEN destination_instrument_id = ? OR destination.linked_account_id = ? THEN amount_cents
        WHEN source_instrument_id = ? OR source.linked_account_id = ? THEN -amount_cents
        ELSE 0
      END), 0) AS net
    FROM transfers
    JOIN financial_instruments source ON source.id = source_instrument_id
    JOIN financial_instruments destination ON destination.id = destination_instrument_id
    WHERE transfer_date > ?
  `)
  const laterLoanPaymentsStatement = db.prepare(`
    SELECT COALESCE(SUM(-p.amount_cents), 0) AS net
    FROM loan_payments p
    JOIN loans l ON l.id = p.loan_id
    LEFT JOIN financial_instruments payment_instrument ON payment_instrument.id = l.instrument_id
    WHERE p.is_paid = 1 AND p.paid_date > ?
      AND p.affects_instrument_balance = 1
      AND (l.instrument_id = ? OR payment_instrument.linked_account_id = ?)
  `)
  const points = dates.map(({ date, label }) => {
    const point: Record<string, string | number> = { date, label }
    for (const instrument of instruments) {
      if (instrument.opening_date !== null && date < instrument.opening_date) {
        point[`instrument_${instrument.id}`] = 0
        continue
      }
      const laterTransactions = laterTransactionsStatement
        .get(instrument.id, instrument.id, date) as { net: number }
      const laterTransfers = laterTransfersStatement
        .get(instrument.id, instrument.id, instrument.id, instrument.id, date) as { net: number }
      const laterLoanPayments = laterLoanPaymentsStatement
        .get(date, instrument.id, instrument.id) as { net: number }
      point[`instrument_${instrument.id}`] = (
        instrument.current_amount_cents
        - laterTransactions.net
        - laterTransfers.net
        - laterLoanPayments.net
      ) / 100
    }
    return point
  })
  return { series, points }
}

function getMonthlyObligationsBreakdown(db: Database.Database): { recurring: number; loans: number } {
  const subscriptions = db.prepare(`
    SELECT COALESCE(SUM(CASE
      WHEN billing_cycle = 'weekly' THEN amount_cents * 52 / 12
      WHEN billing_cycle = 'yearly' THEN amount_cents / 12
      ELSE amount_cents
    END), 0) AS total
    FROM subscriptions WHERE is_active = 1
  `).get() as { total: number }
  const fixed = db.prepare(`
    SELECT COALESCE(SUM(estimated_amount_cents), 0) AS total
    FROM fixed_expenses WHERE is_active = 1
  `).get() as { total: number }
  const loans = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total
    FROM loan_payments p
    JOIN loans l ON l.id = p.loan_id
    WHERE p.is_paid = 0 AND l.is_active = 1 AND l.affects_instrument_balance = 1
      AND p.installment_num = (
        SELECT MIN(next_payment.installment_num)
        FROM loan_payments next_payment
        WHERE next_payment.loan_id = p.loan_id AND next_payment.is_paid = 0
      )
  `).get() as { total: number }
  return {
    recurring: Math.round(toNumber(subscriptions.total) + toNumber(fixed.total)),
    loans: Math.round(toNumber(loans.total)),
  }
}

function getDashboardFutureExpenses(db: Database.Database): Record<string, unknown>[] {
  const months = monthSequence(6, false)
  const subscriptions = db.prepare(`
    SELECT s.amount_cents, s.billing_cycle, s.billing_day, s.next_billing, i.type AS instrument_type
    FROM subscriptions s
    JOIN financial_instruments i ON i.id = s.instrument_id
    WHERE s.is_active = 1
  `).all() as Array<{
    amount_cents: number
    billing_cycle: string
    billing_day: number | null
    next_billing: string
    instrument_type: string
  }>
  const fixedExpenses = db.prepare(`
    SELECT f.id, f.estimated_amount_cents, f.payment_day, i.type AS instrument_type
    FROM fixed_expenses f
    LEFT JOIN financial_instruments i ON i.id = f.instrument_id
    WHERE f.is_active = 1 AND f.payment_day IS NOT NULL
  `).all() as Array<{
    id: number
    estimated_amount_cents: number
    payment_day: number
    instrument_type: string | null
  }>
  const paidFixedExpenseAmount = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total_cents
    FROM fixed_expense_payments
    WHERE fixed_expense_id = ?
      AND period_month = ?
      AND period_year = ?
      AND is_paid = 1
  `)
  const loanPayments = db.prepare(`
    SELECT p.payment_date, p.amount_cents
    FROM loan_payments p
    JOIN loans l ON l.id = p.loan_id
    WHERE p.is_paid = 0 AND l.is_active = 1 AND l.affects_instrument_balance = 1
  `).all() as Array<{ payment_date: string; amount_cents: number }>
  const cardPayments = db.prepare(`
    SELECT st.payment_due_date,
           MAX(st.total_amount_cents - COALESCE(st.paid_amount_cents, 0) - st.reconciliation_applied_cents, 0) AS amount_cents
    FROM credit_card_statements st
    WHERE st.is_paid = 0
      AND st.total_amount_cents > COALESCE(st.paid_amount_cents, 0) + st.reconciliation_applied_cents
    GROUP BY st.id
  `).all() as Array<{ payment_due_date: string; amount_cents: number }>
  const recurringIncomes = db.prepare(`
    SELECT r.amount_cents, r.frequency, r.payment_day, r.second_payment_day, r.next_payment
    FROM recurring_incomes r
    JOIN financial_instruments i ON i.id = r.instrument_id
    WHERE r.is_active = 1 AND i.type IN ('account', 'debit_card')
  `).all() as Array<{
    amount_cents: number
    frequency: string
    payment_day: number | null
    second_payment_day: number | null
    next_payment: string
  }>
  let projectedAvailableCents = Math.round(getDashboardSummary(db).totalAvailable * 100)

  const recurringAmountInMonth = (
    amountCents: number,
    firstDate: string,
    frequency: string,
    paymentDay: number | null,
    secondPaymentDay: number | null,
    start: string,
    end: string,
  ): number => {
    let occurrence = firstDate
    let total = 0
    let iterations = 0
    while (occurrence < start && iterations < 120) {
      occurrence = nextRecurringIncomeDate(occurrence, frequency, paymentDay, secondPaymentDay)
      iterations += 1
    }
    while (occurrence >= start && occurrence < end && iterations < 180) {
      total += toNumber(amountCents)
      occurrence = nextRecurringIncomeDate(occurrence, frequency, paymentDay, secondPaymentDay)
      iterations += 1
    }
    return total
  }

  return months.map(({ start, label }) => {
    const end = addMonths(start, 1)
    const subscriptionCents = subscriptions.reduce((total, subscription) => {
      if (subscription.instrument_type === 'credit_card') return total
      return total + recurringAmountInMonth(
        subscription.amount_cents,
        subscription.next_billing,
        subscription.billing_cycle,
        toNullableNumber(subscription.billing_day),
        null,
        start,
        end,
      )
    }, 0)
    const fixedExpenseCents = fixedExpenses.reduce((total, expense) => {
      if (expense.instrument_type === 'credit_card' || expense.instrument_type === null) return total
      const paymentDate = nextMonthlyDateOnOrAfter(start, toNumber(expense.payment_day))
      if (paymentDate >= end) return total
      const paid = paidFixedExpenseAmount.get(
        expense.id,
        Number(paymentDate.slice(5, 7)),
        Number(paymentDate.slice(0, 4)),
      ) as { total_cents: number }
      return total + Math.max(toNumber(expense.estimated_amount_cents) - toNumber(paid.total_cents), 0)
    }, 0)
    const loanPaymentCents = loanPayments.reduce(
      (total, payment) => payment.payment_date >= start && payment.payment_date < end
        ? total + toNumber(payment.amount_cents)
        : total,
      0,
    )
    const cardPaymentCents = cardPayments.reduce(
      (total, payment) => payment.payment_due_date >= start && payment.payment_due_date < end
        ? total + toNumber(payment.amount_cents)
        : total,
      0,
    )
    const recurringIncomeCents = recurringIncomes.reduce(
      (total, income) => total + recurringAmountInMonth(
        income.amount_cents,
        income.next_payment,
        income.frequency,
        toNullableNumber(income.payment_day),
        toNullableNumber(income.second_payment_day),
        start,
        end,
      ),
      0,
    )
    const totalCents = subscriptionCents + fixedExpenseCents + loanPaymentCents + cardPaymentCents
    projectedAvailableCents += recurringIncomeCents - totalCents
    return {
      month: label,
      subscriptions: subscriptionCents / 100,
      fixedExpenses: fixedExpenseCents / 100,
      loanPayments: loanPaymentCents / 100,
      creditCardPayments: cardPaymentCents / 100,
      recurringIncome: recurringIncomeCents / 100,
      total: totalCents / 100,
      projectedAvailable: projectedAvailableCents / 100,
    }
  })
}

function requireId(match: RegExpMatchArray | null): number {
  if (!match) {
    throw new NotFoundError(t('validation.theRequestedLocalRouteDoesNotExist'))
  }
  const id = Number(match[1])
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError(t('validation.theIdIsInvalid'))
  }
  return id
}

function routeRequest(
  db: Database.Database,
  url: URL,
  method: string,
  body?: string,
): unknown {
  const path = url.pathname
  const input = (): Input => parseBody(body)
  const entityRoute = (
    collection: string,
    list: () => unknown,
    create: (value: Input) => unknown,
    update: (id: number, value: Input) => unknown,
    remove: (id: number) => unknown,
  ): unknown | undefined => {
    if (path === collection && method === 'GET') return list()
    if (path === collection && method === 'POST') return create(input())
    const match = path.match(new RegExp(`^${collection}/(\\d+)$`))
    if (match && method === 'PUT') return update(requireId(match), input())
    if (match && method === 'DELETE') return remove(requireId(match))
    return undefined
  }

  if (path === '/health' && method === 'GET') return { status: 'ready' }
  if (path === '/database/info' && method === 'GET') return databaseInfo(db)
  if (path === '/sidebar/preferences' && method === 'GET') return getSidebarPreferences(db)
  if (path === '/sidebar/preferences' && method === 'PUT') return saveSidebarPreference(db, input())
  if (path === '/dashboard/summary' && method === 'GET') return getDashboardSummary(db)
  if (path === '/dashboard/charts/expenses-by-category' && method === 'GET') {
    return getDashboardExpensesByCategory(db, url.searchParams.get('period') ?? DASHBOARD_EXPENSE_PERIOD_DEFAULT)
  }
  if (path === '/dashboard/preferences' && method === 'GET') return getDashboardPreferences(db)
  if (path === '/dashboard/preferences' && method === 'PUT') return saveDashboardPreferences(db, input())
  if (path === '/dashboard/charts/cash-flow' && method === 'GET') return getDashboardCashFlow(db)
  if (path === '/dashboard/charts/balance-evolution' && method === 'GET') return getDashboardBalanceEvolution(db)
  if (path === '/dashboard/charts/future-expenses' && method === 'GET') return getDashboardFutureExpenses(db)
  if (path === '/dashboard/upcoming-commitments' && method === 'GET') return getDashboardUpcomingCommitments(db)
  if (path === '/family/dashboard' && method === 'GET') {
    return getFamilyDashboard(db, url.searchParams.get('month') ?? todayIso().slice(0, 7))
  }

  const bankResult = entityRoute(
    '/banks',
    () => listBanks(db),
    (value) => saveBank(db, value),
    (id, value) => saveBank(db, value, id),
    (id) => deleteBank(db, id),
  )
  if (bankResult !== undefined) return bankResult

  if (path === '/instruments' && method === 'GET') {
    const bankId = Number(url.searchParams.get('bank_id'))
    return listInstruments(db, Number.isInteger(bankId) && bankId > 0 ? bankId : undefined)
  }
  const reconciliation = path.match(/^\/instruments\/(\d+)\/reconcile$/)
  if (reconciliation && method === 'POST') {
    return reconcileInstrument(db, requireId(reconciliation), input())
  }
  const instrumentResult = entityRoute(
    '/instruments',
    () => listInstruments(db),
    (value) => saveInstrument(db, value),
    (id, value) => saveInstrument(db, value, id),
    (id) => deleteInstrument(db, id),
  )
  if (instrumentResult !== undefined) return instrumentResult

  const categoryResult = entityRoute(
    '/categories',
    () => listCategories(db),
    (value) => saveCategory(db, value),
    (id, value) => saveCategory(db, value, id),
    (id) => deleteCategory(db, id),
  )
  if (categoryResult !== undefined) return categoryResult

  if (path === '/subcategories' && method === 'GET') {
    const categoryId = Number(url.searchParams.get('category_id'))
    return listSubcategories(db, Number.isInteger(categoryId) && categoryId > 0 ? categoryId : undefined)
  }
  const subcategoryResult = entityRoute(
    '/subcategories',
    () => listSubcategories(db),
    (value) => saveSubcategory(db, value),
    (id, value) => saveSubcategory(db, value, id),
    (id) => deleteSubcategory(db, id),
  )
  if (subcategoryResult !== undefined) return subcategoryResult

  const transactionToFamily = path.match(/^\/transactions\/(\d+)\/duplicate-to-family$/)
  if (transactionToFamily && method === 'POST') {
    return duplicateTransactionToFamily(db, requireId(transactionToFamily))
  }
  if (path === '/transactions' && method === 'GET') return listTransactions(db, url)
  const transactionResult = entityRoute(
    '/transactions',
    () => listTransactions(db, url),
    (value) => saveTransaction(db, value),
    (id, value) => saveTransaction(db, value, id),
    (id) => deleteTransaction(db, id),
  )
  if (transactionResult !== undefined) return transactionResult

  const familyExpenseResult = entityRoute(
    '/family-expenses',
    () => listFamilyExpenses(db, url),
    (value) => saveFamilyExpense(db, value),
    (id, value) => saveFamilyExpense(db, value, id),
    (id) => deleteFamilyExpense(db, id),
  )
  if (familyExpenseResult !== undefined) return familyExpenseResult

  const statementMovements = path.match(/^\/statements\/(\d+)\/movements$/)
  if (statementMovements && method === 'GET') {
    return listStatementMovements(db, requireId(statementMovements))
  }
  if (path === '/statements' && method === 'GET') {
    const instrumentId = Number(url.searchParams.get('instrument_id'))
    return listStatements(db, Number.isInteger(instrumentId) && instrumentId > 0 ? instrumentId : undefined)
  }
  const statementResult = entityRoute(
    '/statements',
    () => listStatements(db),
    (value) => saveStatement(db, value),
    (id, value) => saveStatement(db, value, id),
    (id) => deleteStatement(db, id),
  )
  if (statementResult !== undefined) return statementResult

  if (path === '/transfers' && method === 'GET') {
    const instrumentId = Number(url.searchParams.get('instrument_id'))
    return listTransfers(db, Number.isInteger(instrumentId) && instrumentId > 0 ? instrumentId : undefined)
  }
  const transferResult = entityRoute(
    '/transfers',
    () => listTransfers(db),
    (value) => saveTransfer(db, value),
    (id, value) => saveTransfer(db, value, id),
    (id) => deleteTransfer(db, id),
  )
  if (transferResult !== undefined) return transferResult

  const payLoan = path.match(/^\/loans\/(\d+)\/payments\/(\d+)\/pay$/)
  if (payLoan && method === 'POST') {
    return payLoanInstallment(db, Number(payLoan[1]), Number(payLoan[2]), input())
  }
  const undoLoanPayment = path.match(/^\/loans\/(\d+)\/payments\/(\d+)\/unpay$/)
  if (undoLoanPayment && method === 'POST') {
    return undoLoanInstallment(
      db,
      Number(undoLoanPayment[1]),
      Number(undoLoanPayment[2]),
    )
  }
  const loanReconciliation = path.match(/^\/loans\/(\d+)\/reconcile$/)
  if (loanReconciliation && method === 'POST') {
    return reconcileLoan(db, requireId(loanReconciliation), input())
  }
  const loanPayments = path.match(/^\/loans\/(\d+)\/payments$/)
  if (loanPayments && method === 'GET') return listLoanPayments(db, requireId(loanPayments))
  const loanResult = entityRoute(
    '/loans',
    () => listLoans(db),
    (value) => saveLoan(db, value),
    (id, value) => saveLoan(db, value, id),
    (id) => deleteLoan(db, id),
  )
  if (loanResult !== undefined) return loanResult

  const subscriptionResult = entityRoute(
    '/subscriptions',
    () => listSubscriptions(db),
    (value) => saveSubscription(db, value),
    (id, value) => saveSubscription(db, value, id),
    (id) => deleteSubscription(db, id),
  )
  if (subscriptionResult !== undefined) return subscriptionResult

  const recurringIncomeResult = entityRoute(
    '/recurring-incomes',
    () => listRecurringIncomes(db),
    (value) => saveRecurringIncome(db, value),
    (id, value) => saveRecurringIncome(db, value, id),
    (id) => deleteRecurringIncome(db, id),
  )
  if (recurringIncomeResult !== undefined) return recurringIncomeResult

  const fixedPayment = path.match(/^\/fixed-expenses\/(\d+)\/payments\/(\d+)$/)
  if (fixedPayment && method === 'PUT') {
    return saveFixedExpensePayment(db, Number(fixedPayment[1]), input(), Number(fixedPayment[2]))
  }
  if (fixedPayment && method === 'DELETE') {
    return deleteFixedExpensePayment(db, Number(fixedPayment[1]), Number(fixedPayment[2]))
  }
  if (path === '/fixed-expense-payments' && method === 'GET') return listAllFixedExpensePayments(db)
  const fixedPayments = path.match(/^\/fixed-expenses\/(\d+)\/payments$/)
  if (fixedPayments && method === 'GET') return listFixedExpensePayments(db, requireId(fixedPayments))
  if (fixedPayments && method === 'POST') return saveFixedExpensePayment(db, requireId(fixedPayments), input())
  const fixedResult = entityRoute(
    '/fixed-expenses',
    () => listFixedExpenses(db),
    (value) => saveFixedExpense(db, value),
    (id, value) => saveFixedExpense(db, value, id),
    (id) => deleteFixedExpense(db, id),
  )
  if (fixedResult !== undefined) return fixedResult

  if (path === '/budgets' && method === 'GET') return listBudgets(db, url)
  const budgetResult = entityRoute(
    '/budgets',
    () => listBudgets(db, url),
    (value) => saveBudget(db, value),
    (id, value) => saveBudget(db, value, id),
    (id) => deleteBudget(db, id),
  )
  if (budgetResult !== undefined) return budgetResult

  const savingsGoalResult = entityRoute(
    '/savings-goals',
    () => listSavingsGoals(db),
    (value) => saveSavingsGoal(db, value),
    (id, value) => saveSavingsGoal(db, value, id),
    (id) => deleteSavingsGoal(db, id),
  )
  if (savingsGoalResult !== undefined) return savingsGoalResult

  if (path === '/simulations' && method === 'GET') return listSimulations(db)
  if (path === '/simulations' && method === 'POST') return saveSimulation(db, input())
  const simulation = path.match(/^\/simulations\/(\d+)$/)
  if (simulation && method === 'PUT') return saveSimulation(db, input(), requireId(simulation))
  if (simulation && method === 'DELETE') return deleteSimulation(db, requireId(simulation))

  if (path === '/reminders/pending' && method === 'GET') return listReminders(db, true)
  if (path === '/reminders/pending' && method === 'DELETE') return deletePendingReminders(db)
  if (path === '/reminders/dismissed' && method === 'DELETE') return deleteDismissedReminders(db)
  if (path === '/reminders/dismiss-all' && method === 'PUT') return dismissAllReminders(db)
  const reminderResult = entityRoute(
    '/reminders',
    () => listReminders(db, false),
    (value) => saveReminder(db, value),
    (id, value) => saveReminder(db, value, id),
    (id) => deleteReminder(db, id),
  )
  if (reminderResult !== undefined) return reminderResult

  throw new NotFoundError(t('validation.theRequestedLocalOperationDoesNotExist'))
}

export function handleLocalRequest(payload: LocalRequestPayload): ApiResponse<unknown> {
  try {
    if (!payload || typeof payload !== 'object' || typeof payload.path !== 'string'
      || (payload.method !== undefined && typeof payload.method !== 'string')) {
      throw new ValidationError(t('validation.theLocalRequestIsInvalid'))
    }
    const method = (payload.method ?? 'GET').toUpperCase()
    if (!new Set(['GET', 'POST', 'PUT', 'DELETE']).has(method)) {
      throw new ValidationError(t('validation.theRequestedMethodIsNotAllowed'))
    }
    if (!payload.path.startsWith('/') || payload.path.length > MAX_FILTER_ROUTE_LENGTH
      || (payload.path.length > 500 && (method !== 'GET' || !MULTIPLE_FILTER_ROUTES.has(payload.path.split('?', 1)[0])))) {
      throw new ValidationError(t('validation.theLocalRouteIsInvalid'))
    }
    const db = getDatabase()
    const url = new URL(payload.path, 'local://finanzas')
    const execute = () => routeRequest(db, url, method, payload.body)
    if (method === 'GET' || url.pathname === '/sidebar/preferences') {
      return { success: true, data: execute() }
    }
    // A failed response must never leave a committed movement behind.
    const data = db.transaction(() => {
      const result = execute()
      processDueSubscriptions(db)
      processDueRecurringIncomes(db)
      ensureAutomaticReminders(db)
      return result
    })()
    return { success: true, data }
  } catch (error) {
    return { success: false, error: safeError(error) }
  }
}

export function runLocalMaintenance(db = getDatabase()): void {
  db.transaction(() => {
    processDueSubscriptions(db)
    processDueRecurringIncomes(db)
    ensureAutomaticStatements(db)
    ensureAutomaticReminders(db)
  })()
}

export function createDailyMaintenanceCheck(): () => boolean {
  let completedDate = ''
  return () => {
    const date = todayIso()
    if (date === completedDate) return false
    runLocalMaintenance()
    completedDate = date
    return true
  }
}
