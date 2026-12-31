import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { SIDEBAR_GROUP_IDS, type SidebarPreferences } from '../../src/types/navigation.js'
import { ValidationError } from './errors.js'
import { type Input, requiredEnum } from './validation.js'

export const DASHBOARD_EXPENSE_PERIODS = new Set(['current_month', 'previous_month', 'last_3_months', 'last_year'])
export const DASHBOARD_EXPENSE_PERIOD_DEFAULT = 'current_month'
const DASHBOARD_BALANCE_EVOLUTION_PERIODS = new Set(['one_month', 'three_months', 'six_months'])
const DASHBOARD_BALANCE_EVOLUTION_PERIOD_DEFAULT = 'one_month'

function getDashboardExpensePeriod(db: Database.Database): string {
  const row = db.prepare(`
    SELECT value FROM app_metadata WHERE key = 'dashboard_expense_period'
  `).get() as { value: string } | undefined
  return row && DASHBOARD_EXPENSE_PERIODS.has(row.value) ? row.value : DASHBOARD_EXPENSE_PERIOD_DEFAULT
}

export function getDashboardBalanceEvolutionPeriod(db: Database.Database): string {
  const row = db.prepare(`
    SELECT value FROM app_metadata WHERE key = 'dashboard_balance_evolution_period'
  `).get() as { value: string } | undefined
  return row && DASHBOARD_BALANCE_EVOLUTION_PERIODS.has(row.value)
    ? row.value
    : DASHBOARD_BALANCE_EVOLUTION_PERIOD_DEFAULT
}

export function getDashboardPreferences(db: Database.Database): Record<string, unknown> {
  return {
    expensePeriod: getDashboardExpensePeriod(db),
    balanceEvolutionPeriod: getDashboardBalanceEvolutionPeriod(db),
  }
}

export function getSidebarPreferences(db: Database.Database): SidebarPreferences {
  const readPreference = db.prepare('SELECT value FROM app_metadata WHERE key = ?')
  const collapsedGroups = {} as SidebarPreferences['collapsedGroups']
  for (const groupId of SIDEBAR_GROUP_IDS) {
    const row = readPreference.get(`sidebar_group_${groupId}_collapsed`) as { value: string } | undefined
    collapsedGroups[groupId] = row?.value === 'true'
  }
  return { collapsedGroups }
}

export function saveSidebarPreference(db: Database.Database, body: Input): SidebarPreferences {
  if (Object.keys(body).some((key) => key !== 'groupId' && key !== 'collapsed')) {
    throw new ValidationError(t('validation.theMenuPreferenceContainsUnsupportedFields'))
  }
  if (!SIDEBAR_GROUP_IDS.some((groupId) => groupId === body.groupId)) {
    throw new ValidationError(t('validation.theMenuSectionIsInvalid'))
  }
  if (typeof body.collapsed !== 'boolean') {
    throw new ValidationError(t('validation.theMenuCollapseSettingMustBeYesOr'))
  }
  db.prepare(`
    INSERT INTO app_metadata (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(`sidebar_group_${body.groupId}_collapsed`, String(body.collapsed))
  return getSidebarPreferences(db)
}

export function saveDashboardPreferences(db: Database.Database, body: Input): Record<string, unknown> {
  const hasExpensePeriod = body.expensePeriod !== undefined
  const hasBalanceEvolutionPeriod = body.balanceEvolutionPeriod !== undefined
  if (!hasExpensePeriod && !hasBalanceEvolutionPeriod) {
    throw new ValidationError(t('validation.atLeastOneOverviewPreferenceIsRequired'))
  }

  const expensePeriod = hasExpensePeriod
    ? requiredEnum(body, 'expensePeriod', DASHBOARD_EXPENSE_PERIODS)
    : getDashboardExpensePeriod(db)
  const balanceEvolutionPeriod = hasBalanceEvolutionPeriod
    ? requiredEnum(body, 'balanceEvolutionPeriod', DASHBOARD_BALANCE_EVOLUTION_PERIODS)
    : getDashboardBalanceEvolutionPeriod(db)

  db.transaction(() => {
    if (hasExpensePeriod) {
      db.prepare(`
        INSERT INTO app_metadata (key, value)
        VALUES ('dashboard_expense_period', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(expensePeriod)
    }
    if (hasBalanceEvolutionPeriod) {
      db.prepare(`
        INSERT INTO app_metadata (key, value)
        VALUES ('dashboard_balance_evolution_period', ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
      `).run(balanceEvolutionPeriod)
    }
  })()
  return { expensePeriod, balanceEvolutionPeriod }
}
