import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import type { DashboardUpcomingCommitment, DashboardUpcomingCommitments } from '../../src/types/domain.js'
import { getInstrumentTotals } from './balances.js'
import { toBoolean, toNumber } from './database-rows.js'
import { addDays, addMonths, todayIso } from './dates.js'
import { estimateCardPayments } from './statements.js'
import { nextSubscriptionDate } from './subscriptions.js'

type Commitment = Omit<DashboardUpcomingCommitment, 'amount' | 'overdue'> & { amountCents: number }

function reservedSavingsCents(db: Database.Database): number {
  // Only linked goals represent money already included in the liquid balance.
  const row = db.prepare(`
    SELECT COALESCE(SUM(g.current_amount_cents), 0) AS reserved
    FROM savings_goals g
    JOIN financial_instruments i ON i.id = g.instrument_id
    JOIN financial_instruments account ON account.id = COALESCE(i.linked_account_id, i.id)
    WHERE g.is_active = 1 AND i.is_active = 1 AND account.is_active = 1
      AND account.type IN ('account', 'debit_card')
  `).get() as { reserved: number }
  return row.reserved
}

export function scheduledCommitments(db: Database.Database, startDate: string, endDate: string): Commitment[] {
  const commitments: Commitment[] = []

  const subscriptions = db.prepare(`
    SELECT s.id, s.name, s.next_billing, s.billing_cycle, s.billing_day, s.amount_cents, i.name AS instrument_name
    FROM subscriptions s
    JOIN financial_instruments i ON i.id = s.instrument_id
    WHERE s.is_active = 1 AND i.is_active = 1 AND s.next_billing BETWEEN ? AND ?
  `).all(startDate, endDate) as Array<{
    id: number
    name: string
    next_billing: string
    billing_cycle: string
    billing_day: number | null
    amount_cents: number
    instrument_name: string | null
  }>
  for (const subscription of subscriptions) {
    let date = subscription.next_billing
    while (date <= endDate) {
      commitments.push({
        id: `subscription-${subscription.id}-${date}`,
        name: subscription.name,
        date,
        amountCents: subscription.amount_cents,
        type: 'subscription',
        instrumentName: subscription.instrument_name,
        affectsAvailableBalance: true,
      })
      date = nextSubscriptionDate(date, subscription.billing_cycle, subscription.billing_day)
    }
  }

  const fixedExpenses = db.prepare(`
    SELECT f.id, f.name, f.payment_day, f.estimated_amount_cents, i.name AS instrument_name
    FROM fixed_expenses f
    LEFT JOIN financial_instruments i ON i.id = f.instrument_id
    WHERE f.is_active = 1 AND f.payment_day IS NOT NULL AND (f.instrument_id IS NULL OR i.is_active = 1)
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
    // Fixed expenses have no start date. Include the current unpaid month without inventing older arrears.
    const firstDate = addMonths(startDate, 0, expense.payment_day)
    for (let paymentDate = firstDate; paymentDate <= endDate; paymentDate = addMonths(paymentDate, 1, expense.payment_day)) {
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
    WHERE p.is_paid = 0 AND l.is_active = 1 AND p.payment_date <= ?
  `).all(endDate) as Array<{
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
    WHERE st.is_paid = 0 AND i.is_active = 1 AND st.payment_due_date <= ?
      AND st.total_amount_cents > COALESCE(st.paid_amount_cents, 0) + st.reconciliation_applied_cents
  `).all(endDate) as Array<{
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

  for (const estimate of estimateCardPayments(db, startDate, endDate)) {
    commitments.push({
      ...estimate,
      type: 'card_payment',
      name: t('generated.cardPayment', { name: estimate.name }),
      instrumentName: estimate.name,
      affectsAvailableBalance: true,
      estimated: true,
    })
  }

  commitments.sort((first, second) => first.date.localeCompare(second.date) || first.name.localeCompare(second.name))
  return commitments
}

export function getDashboardUpcomingCommitments(db: Database.Database): DashboardUpcomingCommitments {
  const startDate = todayIso()
  const endDate = addDays(startDate, 30)
  const commitments = scheduledCommitments(db, startDate, endDate)
  const totalCents = commitments.reduce(
    (sum, commitment) => sum + (commitment.affectsAvailableBalance ? commitment.amountCents : 0),
    0,
  )
  const liquidCents = getInstrumentTotals(db).available
  const savingsCents = reservedSavingsCents(db)
  const remainingCents = liquidCents - totalCents - savingsCents
  return {
    throughDate: endDate,
    liquidBalance: liquidCents / 100,
    reservedSavings: savingsCents / 100,
    spendableToday: Math.max(remainingCents, 0) / 100,
    shortfall: Math.max(0, -remainingCents) / 100,
    total: totalCents / 100,
    availableAfterCommitments: (liquidCents - totalCents) / 100,
    items: commitments.map(({ amountCents, ...commitment }) => ({
      ...commitment,
      overdue: commitment.date < startDate,
      amount: amountCents / 100,
    })),
  }
}
