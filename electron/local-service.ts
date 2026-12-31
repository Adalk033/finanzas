import { t } from '../src/i18n/catalog.js'
import type { ApiResponse } from '../src/types/config.js'
import { getDatabase } from './local-db.js'
import { todayIso } from './services/dates.js'
import { ValidationError, safeError } from './services/errors.js'
import { processDueRecurringIncomes } from './services/recurring-incomes.js'
import { ensureAutomaticReminders } from './services/reminders.js'
import { routeRequest } from './services/routes.js'
import { ensureAutomaticStatements } from './services/statements.js'
import { processDueSubscriptions } from './services/subscriptions.js'

export { getLocalDatabaseInfo } from './services/database-info.js'
export { todayIso }
export { getDueReminderNotifications } from './services/reminders.js'
export { exportTransactionsCsv, importTransactionsCsv } from './services/transaction-csv.js'

export type LocalRequestPayload = {
  path: string
  method?: string
  body?: string
}

const MULTIPLE_FILTER_ROUTES = new Set(['/transactions', '/family-expenses', '/budgets'])
const MAX_FILTER_ROUTE_LENGTH = 24_576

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
