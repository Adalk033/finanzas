import { getLocale, t } from '../i18n/catalog'
import type { AppSection } from './appHelpers'
import type { SidebarGroupId } from '../types/navigation'

type NavItem = {
  key: AppSection
  label: string
  description: string
  keywords: string
  showPendingBadge?: boolean
}

type NavGroup = {
  id: SidebarGroupId
  label: string
  items: NavItem[]
}

export function getNavigationGroups(): NavGroup[] {
  return [
    {
      id: 'main',
      label: t('navigation.main'),
      items: [
        {
          key: 'dashboard',
          label: t('navigation.overview'),
          description: t('navigation.seeBalancesDebtSavingsChartsAndUpcomingCommitments'),
          keywords: t('search.dashboard'),
        },
        {
          key: 'transactions',
          label: t('navigation.transactions'),
          description: t('navigation.recordAndReviewExpensesIncomeAndInterestFree'),
          keywords: t('search.transactions'),
        },
      ],
    },
    {
      id: 'accounts',
      label: t('navigation.accountsAndDebt'),
      items: [
        {
          key: 'creditCards',
          label: t('navigation.creditCards'),
          description: t('navigation.reviewDebtAvailableCreditStatementsClosingDatesAnd'),
          keywords: t('search.creditCards'),
        },
        {
          key: 'debitCards',
          label: t('navigation.debitCards'),
          description: t('navigation.checkAvailableBalancesRecordTransactionsAndReconcileDebit'),
          keywords: t('search.debitCards'),
        },
        {
          key: 'transfers',
          label: t('navigation.transfers'),
          description: t('navigation.moveMoneyBetweenAccountsAndRecordCreditCard'),
          keywords: t('search.transfers'),
        },
        {
          key: 'loans',
          label: t('navigation.loans'),
          description: t('navigation.manageLoansInstallmentsAmortizationAndLoanPayments'),
          keywords: t('search.loans'),
        },
        {
          key: 'instruments',
          label: t('navigation.instruments'),
          description: t('navigation.createAndEditBankAccountsCreditCardsAnd'),
          keywords: t('search.instruments'),
        },
      ],
    },
    {
      id: 'family',
      label: t('navigation.family'),
      items: [
        {
          key: 'familyDashboard',
          label: t('navigation.home'),
          description: t('navigation.seeHouseholdExpensesCategoriesAndMonthlyTrends'),
          keywords: t('search.familyDashboard'),
        },
        {
          key: 'familyExpenses',
          label: t('navigation.expenses'),
          description: t('navigation.recordAndReviewFamilyExpensesByMonthAnd'),
          keywords: t('search.familyExpenses'),
        },
      ],
    },
    {
      id: 'planning',
      label: t('navigation.planning'),
      items: [
        {
          key: 'calendar',
          label: t('calendar.title'),
          description: t('calendar.description'),
          keywords: t('search.calendar'),
        },
        {
          key: 'budgets',
          label: t('navigation.budgets'),
          description: t('navigation.setCategorySpendingLimitsReviewTheMonthAnd'),
          keywords: t('search.budgets'),
        },
        {
          key: 'fixedExpenses',
          label: t('navigation.fixedExpenses'),
          description: t('navigation.organizeRecurringHouseholdExpensesAndRecordPartialOr'),
          keywords: t('search.fixedExpenses'),
        },
        {
          key: 'subscriptions',
          label: t('navigation.subscriptions'),
          description: t('navigation.manageMembershipsRecurringChargesRenewalsAndRecurringIncome'),
          keywords: t('search.subscriptions'),
        },
        {
          key: 'reminders',
          label: t('navigation.reminders'),
          description: t('navigation.checkAlertsAndDueDatesForPaymentsStatements'),
          keywords: t('search.reminders'),
          showPendingBadge: true,
        },
        {
          key: 'simulator',
          label: t('navigation.simulator'),
          description: t('navigation.compareADirectPurchaseInterestFreeInstallmentsOr'),
          keywords: t('search.simulator'),
        },
      ],
    },
    {
      id: 'organization',
      label: t('navigation.organization'),
      items: [
        {
          key: 'banks',
          label: t('navigation.banks'),
          description: t('navigation.createAndEditTheListOfBanks'),
          keywords: t('search.banks'),
        },
        {
          key: 'categories',
          label: t('navigation.categories'),
          description: t('navigation.organizeIncomeAndExpenseCategoriesAndSubcategories'),
          keywords: t('search.categories'),
        },
      ],
    },
    {
      id: 'tools',
      label: t('navigation.tools'),
      items: [
        {
          key: 'settings',
          label: t('navigation.settings'),
          description: t('navigation.changeTheLanguageCheckLocalStorageManageBackups'),
          keywords: t('search.settings'),
        },
      ],
    },
  ]
}

function normalizeSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase(getLocale())
    .replace(/[^a-z0-9]+/g, ' ').trim()
}

export function filterNavigationGroups(query: string): NavGroup[] {
  const groups = getNavigationGroups()
  const stopWords = new Set(t('search.stopWords').split(' '))
  const terms = normalizeSearch(query).split(' ').filter((term) => term && !stopWords.has(term))
  if (terms.length === 0) return groups

  return groups.flatMap((group) => {
    const matches = group.items.filter((item) => {
      const words = normalizeSearch([group.label, item.label, item.description, item.keywords].join(' ')).split(' ')
      return terms.every((term) => words.some((word) => word.startsWith(term)))
    })
    return matches.length > 0 ? [{ ...group, items: matches }] : []
  })
}
