import { getLocale, t } from '../i18n/catalog'
import type {
  Bank,
  BankInput,
  BudgetFilters,
  BudgetInput,
  BudgetStatus,
  Category,
  CategoryInput,
  CategoryType,
  CreditCardStatementInput,
  CreditCardStatementUpdateInput,
  DashboardPreferences,
  DashboardSummary,
  FinancialInstrument,
  FinancialInstrumentInput,
  FamilyExpenseFilters,
  FamilyExpenseInput,
  FixedExpense,
  FixedExpenseInput,
  FixedExpensePaymentInput,
  LoanInput,
  LoanPaymentRegisterInput,
  ReminderInput,
  ReminderType,
  SimulationInput,
  SimulationScenarioType,
  Subcategory,
  SubcategoryInput,
  Subscription,
  SubscriptionInput,
  TransactionFilters,
  TransactionInput,
  TransferInput,
  RecurringIncomeInput,
  RecurringIncomeFrequency,
  SavingsGoalInput,
} from '../types/domain'

export type AppSection =
  | 'dashboard'
  | 'calendar'
  | 'settings'
  | 'banks'
  | 'instruments'
  | 'categories'
  | 'transactions'
  | 'creditCards'
  | 'debitCards'
  | 'transfers'
  | 'subscriptions'
  | 'fixedExpenses'
  | 'loans'
  | 'budgets'
  | 'reminders'
  | 'simulator'
  | 'familyDashboard'
  | 'familyExpenses'

export function localDateInputValue(currentDate = new Date()): string {
  return [
    currentDate.getFullYear(),
    String(currentDate.getMonth() + 1).padStart(2, '0'),
    String(currentDate.getDate()).padStart(2, '0'),
  ].join('-')
}

const TODAY_ISO = localDateInputValue()
export const CURRENT_MONTH_ISO = TODAY_ISO.slice(0, 7)

export const EMPTY_BANK_FORM: BankInput = {
  name: '',
  shortName: '',
  isActive: true,
}

export const EMPTY_INSTRUMENT_FORM: FinancialInstrumentInput = {
  bankId: 0,
  name: '',
  type: 'credit_card',
  lastFour: '',
  currencyId: 1,
  creditLimit: 0,
  currentBalance: 0,
  availableCredit: 0,
  cutOffDay: 1,
  paymentDueDay: 1,
  annualRate: null,
  currentAmount: 0,
  linkedAccountId: null,
  notes: '',
  isActive: true,
}

export const EMPTY_CATEGORY_FORM: CategoryInput = {
  name: '',
  type: 'expense',
  isActive: true,
}

export const EMPTY_SUBCATEGORY_FORM: SubcategoryInput = {
  categoryId: 0,
  name: '',
  iconName: '',
  isActive: true,
}

export const EMPTY_TRANSACTION_FORM: TransactionInput = {
  instrumentId: 0,
  categoryId: null,
  subcategoryId: null,
  currencyId: 1,
  type: 'expense',
  amount: 0,
  description: '',
  transactionDate: TODAY_ISO,
  notes: '',
  isMsi: false,
  msiMonths: null,
  affectsBalance: true,
}

export const EMPTY_TRANSACTION_FILTERS: TransactionFilters = {
  fromDate: '',
  toDate: '',
  search: '',
}

export const EMPTY_FAMILY_EXPENSE_FORM: FamilyExpenseInput = {
  categoryId: null,
  subcategoryId: null,
  amount: 0,
  description: '',
  expenseDate: TODAY_ISO,
  notes: '',
}

export const EMPTY_FAMILY_EXPENSE_FILTERS: FamilyExpenseFilters = {
  months: [CURRENT_MONTH_ISO],
  search: '',
}

export const EMPTY_STATEMENT_FORM: CreditCardStatementInput = {
  instrumentId: 0,
  cutOffDate: TODAY_ISO,
  paymentDueDate: '',
  minimumPayment: null,
  noInterestPayment: null,
}

export const EMPTY_STATEMENT_UPDATE_FORM: CreditCardStatementUpdateInput = {
  paymentDueDate: '',
  minimumPayment: null,
  noInterestPayment: null,
  isPaid: null,
  paidAmount: null,
  paidDate: '',
}

export const EMPTY_TRANSFER_FORM: TransferInput = {
  sourceInstrumentId: 0,
  destinationInstrumentId: 0,
  amount: 0,
  currencyId: 1,
  transferDate: TODAY_ISO,
  type: 'card_payment',
  statementId: null,
  loanId: null,
  description: '',
  notes: '',
}

export const EMPTY_LOAN_FORM: LoanInput = {
  name: '',
  lender: '',
  currencyId: 1,
  originalAmount: 0,
  annualRate: null,
  totalInstallments: 12,
  paymentType: 'fixed',
  fixedPayment: 0,
  paymentDay: 1,
  secondPaymentDay: null,
  paymentFrequency: 'monthly',
  startDate: TODAY_ISO,
  endDate: '',
  instrumentId: null,
  affectsInstrumentBalance: true,
  notes: '',
  isActive: true,
}

export const EMPTY_LOAN_PAYMENT_REGISTER: LoanPaymentRegisterInput = {
  paidDate: TODAY_ISO,
  amount: null,
  notes: '',
}

export const EMPTY_SUBSCRIPTION_FORM: SubscriptionInput = {
  name: '',
  instrumentId: 0,
  categoryId: null,
  subcategoryId: null,
  currencyId: 1,
  amount: 0,
  billingCycle: 'monthly',
  billingDay: 1,
  nextBilling: TODAY_ISO,
  isActive: true,
  notes: '',
}

export const EMPTY_FIXED_EXPENSE_FORM: FixedExpenseInput = {
  name: '',
  instrumentId: null,
  categoryId: null,
  subcategoryId: null,
  currencyId: 1,
  estimatedAmount: 0,
  isVariable: false,
  paymentDay: 1,
  isActive: true,
  notes: '',
}

export const EMPTY_FIXED_EXPENSE_PAYMENT_FORM: FixedExpensePaymentInput = {
  amount: 0,
  periodMonth: new Date().getMonth() + 1,
  periodYear: new Date().getFullYear(),
  paymentDate: TODAY_ISO,
  isPaid: true,
  notes: '',
}

export const EMPTY_BUDGET_FORM: BudgetInput = {
  categoryId: null,
  currencyId: 1,
  amount: 0,
  month: new Date().getMonth() + 1,
  year: new Date().getFullYear(),
  notes: '',
}

export const DEFAULT_BUDGET_FILTERS: BudgetFilters = {
  months: [EMPTY_BUDGET_FORM.month],
  years: [EMPTY_BUDGET_FORM.year],
}

export const EMPTY_SIMULATION_FORM: SimulationInput = {
  creditUtilizationWarningThreshold: 50,
  name: '',
  description: '',
  simulationDate: TODAY_ISO,
  scenarioType: 'direct_purchase',
  amount: 0,
  instrumentId: null,
  msiMonths: null,
  loanMonths: null,
  annualRate: null,
}

export const EMPTY_REMINDER_FORM: ReminderInput = {
  title: '',
  description: '',
  reminderDate: TODAY_ISO,
  type: 'custom',
  referenceId: null,
  referenceType: '',
  isRead: false,
  isDismissed: false,
}

export const EMPTY_RECURRING_INCOME_FORM: RecurringIncomeInput = {
  name: '',
  instrumentId: 0,
  categoryId: null,
  subcategoryId: null,
  currencyId: 1,
  amount: 0,
  frequency: 'monthly',
  paymentDay: 1,
  secondPaymentDay: null,
  nextPayment: TODAY_ISO,
  isActive: true,
  notes: '',
}

export const EMPTY_SAVINGS_GOAL_FORM: SavingsGoalInput = {
  name: '',
  targetAmount: 0,
  currentAmount: 0,
  targetDate: '',
  instrumentId: null,
  notes: '',
  isActive: true,
}

export const FREQUENCY_LABELS: Record<RecurringIncomeFrequency, string> = {
  weekly: t('common.weekly'),
  biweekly: t('common.twiceAMonth'),
  monthly: t('common.monthly'),
  yearly: t('common.yearly'),
}
export const DASHBOARD_CHART_COLORS = [
  'var(--color-chart-neutral)',
  'var(--color-chart-series-2)',
  'var(--color-chart-net)',
  'var(--color-chart-expense)',
  'var(--color-chart-label)',
]
export const DASHBOARD_BALANCE_CHART_COLORS = [
  'var(--color-chart-net)',
  'var(--color-chart-series-2)',
  'var(--color-chart-debt)',
  'var(--color-chart-neutral)',
]
export const DEFAULT_DASHBOARD_FILTERS: DashboardPreferences = {
  expensePeriod: 'current_month',
  balanceEvolutionPeriod: 'one_month',
}
export const EMPTY_DASHBOARD_SUMMARY: DashboardSummary = {
  totalAvailable: 0,
  totalCreditDebt: 0,
  totalLoanDebt: 0,
  totalAvailableCredit: 0,
  netBalance: 0,
}

export const EMPTY_DASHBOARD_UPCOMING_COMMITMENTS = {
  throughDate: '',
  liquidBalance: 0,
  reservedSavings: 0,
  spendableToday: 0,
  shortfall: 0,
  total: 0,
  availableAfterCommitments: 0,
  items: [],
}

export function toEditableBank(bank: Bank): BankInput {
  return {
    name: bank.name,
    shortName: bank.shortName ?? '',
    isActive: bank.isActive,
  }
}

export function toEditableInstrument(instrument: FinancialInstrument): FinancialInstrumentInput {
  return {
    bankId: instrument.bankId,
    name: instrument.name,
    type: instrument.type,
    lastFour: instrument.lastFour ?? '',
    currencyId: instrument.currencyId,
    creditLimit: instrument.creditLimit,
    currentBalance: instrument.currentBalance,
    availableCredit: instrument.availableCredit,
    cutOffDay: instrument.cutOffDay,
    paymentDueDay: instrument.paymentDueDay,
    annualRate: instrument.annualRate,
    currentAmount: instrument.currentAmount,
    linkedAccountId: instrument.linkedAccountId,
    notes: instrument.notes ?? '',
    isActive: instrument.isActive,
  }
}

export function toEditableCategory(category: Category): CategoryInput {
  return {
    name: category.name,
    type: category.type,
    isActive: category.isActive,
  }
}

export function toEditableSubcategory(subcategory: Subcategory): SubcategoryInput {
  return {
    categoryId: subcategory.categoryId,
    name: subcategory.name,
    iconName: subcategory.iconName ?? '',
    isActive: subcategory.isActive,
  }
}

export function toEditableSubscription(subscription: Subscription): SubscriptionInput {
  return {
    name: subscription.name,
    instrumentId: subscription.instrumentId,
    categoryId: subscription.categoryId,
    subcategoryId: subscription.subcategoryId,
    currencyId: subscription.currencyId,
    amount: subscription.amount,
    billingCycle: subscription.billingCycle,
    billingDay: subscription.billingDay,
    nextBilling: subscription.nextBilling ?? '',
    isActive: subscription.isActive,
    notes: subscription.notes ?? '',
  }
}

export function toEditableFixedExpense(expense: FixedExpense): FixedExpenseInput {
  return {
    name: expense.name,
    instrumentId: expense.instrumentId,
    categoryId: expense.categoryId,
    subcategoryId: expense.subcategoryId,
    currencyId: expense.currencyId,
    estimatedAmount: expense.estimatedAmount,
    isVariable: expense.isVariable,
    paymentDay: expense.paymentDay,
    isActive: expense.isActive,
    notes: expense.notes ?? '',
  }
}

export function formatCurrency(amount: number | null): string {
  if (amount === null) {
    return '-'
  }

  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)
}

export function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase(getLocale())
    .replace(/[^a-z0-9]+/g, ' ').trim()
}

const utilizationFormatter = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 })

export function formatCreditUtilization(value: number | null): string {
  return value === null ? t('common.noLimitSet') : t('creditCards.used', { p0: utilizationFormatter.format(value) })
}

export function formatIsoDate(value: string | null | undefined): string {
  if (!value) {
    return '-'
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat(getLocale(), {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'UTC',
  }).format(date)
}

export function formatMonthCount(count: number | null): string {
  if (count === null) return '-'
  return t(count === 1 ? 'common.oneMonth' : 'common.monthCount', { count })
}

export function formatMonth(month: string): string {
  return new Intl.DateTimeFormat(getLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${month}-01T00:00:00Z`))
}

export function getCategoryTypeLabel(type: CategoryType): string {
  if (type === 'income') {
    return t('common.income')
  }

  if (type === 'both') {
    return t('common.both')
  }

  return t('common.expense')
}

export function getBudgetStatusLabel(status: BudgetStatus): string {
  if (status === 'exceeded') {
    return t('common.overBudget')
  }

  if (status === 'warning') {
    return t('common.nearLimit')
  }

  return t('common.onTrack')
}

export function getSimulationScenarioLabel(type: SimulationScenarioType): string {
  if (type === 'msi') {
    return t('common.interestFreeInstallments')
  }

  if (type === 'loan') {
    return t('common.loan')
  }

  return t('common.directPurchase')
}

export function getReminderTypeLabel(type: ReminderType): string {
  if (type === 'payment') {
    return t('common.payment')
  }

  if (type === 'cutoff') {
    return t('common.statementClosing')
  }

  if (type === 'subscription') {
    return t('common.subscription')
  }

  if (type === 'loan') {
    return t('common.loan')
  }

  return t('common.custom')
}
