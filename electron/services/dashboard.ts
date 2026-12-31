import type Database from 'better-sqlite3'
import { getLocale, t } from '../../src/i18n/catalog.js'
import { toBoolean, toNumber } from './database-rows.js'
import { addDays, addMonths, nextMonthlyDateOnOrAfter, todayIso } from './dates.js'
import { ValidationError } from './errors.js'
import { DASHBOARD_EXPENSE_PERIODS, getDashboardBalanceEvolutionPeriod } from './preferences.js'

export function getDashboardSummary(db: Database.Database): Record<string, number> {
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

export function getDashboardUpcomingCommitments(db: Database.Database): Record<string, unknown> {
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

export function getDashboardExpensesByCategory(db: Database.Database, period: string): Record<string, unknown>[] {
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

export function monthSequence(count: number, includeCurrent = true): Array<{ start: string; label: string }> {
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

export function getDashboardCashFlow(db: Database.Database): Record<string, unknown>[] {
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

export function getDashboardBalanceEvolution(db: Database.Database): Record<string, unknown> {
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
