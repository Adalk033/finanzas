import type Database from 'better-sqlite3'
import { t } from '../src/i18n/catalog.js'
import type { ApiResponse } from '../src/types/config.js'
import { getDatabase } from './local-db.js'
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
import {
  getDashboardBalanceEvolution,
  getDashboardCashFlow,
  getDashboardExpensesByCategory,
  getDashboardSummary,
  getDashboardUpcomingCommitments,
} from './services/dashboard.js'
import { databaseInfo } from './services/database-info.js'
import { todayIso } from './services/dates.js'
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
import { deleteInstrument, listInstruments, reconcileInstrument, saveInstrument } from './services/instruments.js'
import {
  deleteLoan,
  listLoanPayments,
  listLoans,
  payLoanInstallment,
  reconcileLoan,
  saveLoan,
  undoLoanInstallment,
} from './services/loans.js'
import {
  DASHBOARD_EXPENSE_PERIOD_DEFAULT,
  getDashboardPreferences,
  getSidebarPreferences,
  saveDashboardPreferences,
  saveSidebarPreference,
} from './services/preferences.js'
import { getDashboardFutureExpenses } from './services/projections.js'
import {
  deleteRecurringIncome,
  listRecurringIncomes,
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
import { deleteSimulation, listSimulations, saveSimulation } from './services/simulations.js'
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
import { type Input, parseBody } from './services/validation.js'

export { getLocalDatabaseInfo } from './services/database-info.js'
export { todayIso } from './services/dates.js'
export { getDueReminderNotifications } from './services/reminders.js'
export { exportTransactionsCsv, importTransactionsCsv } from './services/transaction-csv.js'

export type LocalRequestPayload = {
  path: string
  method?: string
  body?: string
}

const MULTIPLE_FILTER_ROUTES = new Set(['/transactions', '/family-expenses', '/budgets'])
const MAX_FILTER_ROUTE_LENGTH = 24_576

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
