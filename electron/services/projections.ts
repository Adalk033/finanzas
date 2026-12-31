import type Database from 'better-sqlite3'
import type { CalendarDay, CalendarEntry, DashboardFutureExpensePoint } from '../../src/types/domain.js'
import { getLocale } from '../../src/i18n/catalog.js'
import { scheduledCommitments } from './available-funds.js'
import { getInstrumentTotals } from './balances.js'
import { toNumber } from './database-rows.js'
import { addDays, addMonths, todayIso } from './dates.js'
import { nextRecurringIncomeDate } from './recurring-incomes.js'

export function getMonthlyObligationsBreakdown(db: Database.Database): { recurring: number; loans: number } {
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

type ForecastEntry = Omit<CalendarEntry, 'amount' | 'overdue'> & { amountCents: number }

function scheduledIncome(db: Database.Database, today: string, end: string): ForecastEntry[] {
  const incomes = db.prepare(`
    SELECT r.id, r.name, r.amount_cents, r.frequency, r.payment_day, r.second_payment_day, r.next_payment,
           i.name AS instrument_name
    FROM recurring_incomes r
    JOIN financial_instruments i ON i.id = r.instrument_id
    WHERE r.is_active = 1 AND i.is_active = 1 AND i.type IN ('account', 'debit_card')
      AND r.next_payment BETWEEN ? AND ?
  `).all(today, end) as Array<{
    id: number
    name: string
    amount_cents: number
    frequency: string
    payment_day: number | null
    second_payment_day: number | null
    next_payment: string
    instrument_name: string
  }>
  const entries: ForecastEntry[] = []
  for (const income of incomes) {
    let date = income.next_payment
    while (date <= end) {
      entries.push({
        id: `income-${income.id}-${date}`,
        date,
        name: income.name,
        amountCents: income.amount_cents,
        type: 'income',
        instrumentName: income.instrument_name,
        affectsAvailableBalance: true,
      })
      date = nextRecurringIncomeDate(date, income.frequency, income.payment_day, income.second_payment_day)
    }
  }
  return entries
}

export function getDashboardFutureExpenses(db: Database.Database): DashboardFutureExpensePoint[] {
  const today = todayIso()
  const first = `${today.slice(0, 7)}-01`
  const end = addDays(addMonths(first, 12), -1)
  const byDate = new Map<string, ForecastEntry[]>()
  for (const item of [...scheduledIncome(db, today, end), ...scheduledCommitments(db, today, end)]) {
    // Carry overdue payments into today once, retaining their original due dates for the agenda.
    const date = item.date < today ? today : item.date
    const entries = byDate.get(date) ?? []
    entries.push(item)
    byDate.set(date, entries)
  }

  const formatter = new Intl.DateTimeFormat(getLocale(), { month: 'short', year: '2-digit', timeZone: 'UTC' })
  let balance = getInstrumentTotals(db).available
  return Array.from({ length: 12 }, (_, index) => {
    const start = addMonths(first, index)
    const next = addMonths(start, 1)
    const days: CalendarDay[] = []
    const totals = { income: 0, subscription: 0, fixed_expense: 0, loan_payment: 0, card_payment: 0 }
    let total = 0
    for (let date = start; date < next; date = addDays(date, 1)) {
      let income = 0
      let payments = 0
      const entries = (byDate.get(date) ?? []).map(({ amountCents, ...item }) => {
        if (item.affectsAvailableBalance) {
          totals[item.type] += amountCents
          if (item.type === 'income') income += amountCents
          else payments += amountCents
        }
        return { ...item, amount: amountCents / 100, overdue: item.date < today }
      })
      balance += income - payments
      total += payments
      days.push({
        date, entries, income: income / 100, payments: payments / 100,
        closingBalance: date < today ? null : balance / 100,
      })
    }
    return {
      month: formatter.format(new Date(`${start}T00:00:00Z`)),
      start,
      asOf: today,
      days,
      subscriptions: totals.subscription / 100,
      fixedExpenses: totals.fixed_expense / 100,
      loanPayments: totals.loan_payment / 100,
      creditCardPayments: totals.card_payment / 100,
      recurringIncome: totals.income / 100,
      total: total / 100,
      projectedAvailable: balance / 100,
    }
  })
}
