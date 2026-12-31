import { getLocale, t } from '../../i18n/catalog'
import { useState } from 'react'
import { ActionButton } from '../ActionButton'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  ReferenceLine,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { DASHBOARD_BALANCE_CHART_COLORS, formatCurrency, formatIsoDate } from '../../app/appHelpers'
import type {
  DashboardBalanceEvolution,
  DashboardBalanceEvolutionPeriod,
  DashboardCashFlowPoint,
  DashboardExpenseByCategory,
  DashboardExpensePeriod,
  DashboardSummary,
  DashboardUpcomingCommitment,
  DashboardUpcomingCommitments,
} from '../../types/domain'

type DashboardSectionProps = {
  hasConfig: boolean
  isDashboardLoading: boolean
  dashboardError: string
  dashboardSummary: DashboardSummary
  dashboardExpensesByCategory: DashboardExpenseByCategory[]
  dashboardExpensePeriod: DashboardExpensePeriod
  dashboardBalanceEvolutionPeriod: DashboardBalanceEvolutionPeriod
  dashboardCashFlow: DashboardCashFlowPoint[]
  dashboardBalanceEvolution: DashboardBalanceEvolution
  dashboardUpcomingCommitments: DashboardUpcomingCommitments
  onReload: () => void
  onDashboardExpensePeriodChange: (period: DashboardExpensePeriod) => Promise<void>
  onDashboardBalanceEvolutionPeriodChange: (period: DashboardBalanceEvolutionPeriod) => Promise<void>
}

const DASHBOARD_EXPENSE_PERIOD_OPTIONS: Array<{ value: DashboardExpensePeriod; label: string }> = [
  { value: 'current_month', label: t('common.currentMonth') },
  { value: 'previous_month', label: t('common.lastMonth') },
  { value: 'last_3_months', label: t('common.past3Months') },
  { value: 'last_year', label: t('common.pastYear') },
]

const DASHBOARD_BALANCE_EVOLUTION_PERIOD_OPTIONS: Array<{ value: DashboardBalanceEvolutionPeriod; label: string }> = [
  { value: 'one_month', label: t('common.1Month') },
  { value: 'three_months', label: t('common.3Months') },
  { value: 'six_months', label: t('common.6Months') },
]

const savingsPercentageFormatter = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 })

function formatSavingsPercentage(value: number): string {
  return `${savingsPercentageFormatter.format(value)}%`
}

const COMMITMENT_TYPE_LABELS: Record<DashboardUpcomingCommitment['type'], string> = {
  subscription: t('common.subscription'),
  fixed_expense: t('common.fixedExpense'),
  loan_payment: t('common.loan'),
  card_payment: t('common.card'),
}

export function DashboardSection({
  hasConfig,
  isDashboardLoading,
  dashboardError,
  dashboardSummary,
  dashboardExpensesByCategory,
  dashboardExpensePeriod,
  dashboardBalanceEvolutionPeriod,
  dashboardCashFlow,
  dashboardBalanceEvolution,
  dashboardUpcomingCommitments,
  onReload,
  onDashboardExpensePeriodChange,
  onDashboardBalanceEvolutionPeriodChange,
}: DashboardSectionProps) {
  const [showAllCommitments, setShowAllCommitments] = useState(false)
  const funds = dashboardUpcomingCommitments
  const hasEstimate = hasConfig && !dashboardError && Boolean(funds.throughDate)
  const visibleCommitments = showAllCommitments ? funds.items : funds.items.slice(0, 6)
  const balanceEvolutionPoints = dashboardBalanceEvolution.points.map((point) => ({
    ...point,
    label: formatIsoDate(point.date),
  }))
  const filtersDisabled = !hasConfig || isDashboardLoading

  return (
    <section className="card dashboard-page">
      <header className="card__header dashboard-header">
        <div>
          <p className="dashboard-header__eyebrow">{t('common.personalOverview')}</p>
          <h2 className="card__title"></h2>
          <p className="card__subtitle"></p>
        </div>
        <ActionButton iconOnly className="button button--secondary dashboard-header__reload" type="button" disabled={!hasConfig || isDashboardLoading} onClick={onReload}
          icon="refresh"
          label={isDashboardLoading ? t('common.loading') : t('common.reload')}
        />
      </header>

      {!hasConfig ? <p className="message message--info">{t('dashboard.openTheDesktopAppToAccessYourLocal')}</p> : null}
      {isDashboardLoading ? <p className="message message--info">{t('common.loadingOverviewAndCharts')}</p> : null}
      {dashboardError ? <p className="message message--error">{dashboardError}</p> : null}
      {hasEstimate
        && funds.shortfall === 0
        && dashboardSummary.totalAvailable === 0
        && dashboardSummary.totalCreditDebt === 0
        && dashboardSummary.totalLoanDebt === 0 ? (
          <p className="message message--info">
            {t('dashboard.toGetStartedCreateABankAddYour')}
          </p>
        ) : null}

      <div className="dashboard-primary-metrics">
        <article className="summary-card summary-card--primary">
          <p className="summary-card__label">{t('dashboard.spendableToday')}</p>
          <p className={`summary-card__value ${funds.shortfall > 0 ? 'summary-card__value--negative' : 'summary-card__value--positive'}`}>
            {formatCurrency(hasEstimate ? funds.spendableToday : null)}
          </p>
          {hasEstimate && (
            <p className={`summary-card__hint${funds.shortfall > 0 ? ' summary-card__hint--shortfall' : ''}`}>
              {funds.shortfall > 0
                ? t('dashboard.shortfall', { amount: formatCurrency(funds.shortfall) })
                : t('dashboard.spendableThrough', { date: formatIsoDate(funds.throughDate) })}
            </p>
          )}
        </article>
        <article className="summary-card summary-card--primary">
          <p className="summary-card__label">{t('common.netBalance')}</p>
          <p className={`summary-card__value ${dashboardSummary.netBalance >= 0 ? 'summary-card__value--positive' : 'summary-card__value--negative'}`}>
            {formatCurrency(dashboardSummary.netBalance)}
          </p>
          <p className="summary-card__hint">{t('common.whatRemainsAfterYourDebts')}</p>
        </article>
      </div>

      <div className="dashboard-secondary-metrics">
        <article className="summary-card summary-card--secondary">
          <p className="summary-card__label">{t('common.creditCardDebt')}</p>
          <p className="summary-card__value summary-card__value--warning">{formatCurrency(dashboardSummary.totalCreditDebt)}</p>
        </article>
        <article className="summary-card summary-card--secondary">
          <p className="summary-card__label">{t('common.loanDebt')}</p>
          <p className="summary-card__value summary-card__value--warning">{formatCurrency(dashboardSummary.totalLoanDebt)}</p>
        </article>
        <article className="summary-card summary-card--secondary">
          <p className="summary-card__label">{t('common.availableCredit')}</p>
          <p className="summary-card__value summary-card__value--credit">{formatCurrency(dashboardSummary.totalAvailableCredit)}</p>
        </article>
      </div>

      {hasEstimate && <article className="dashboard-commitments">
        <header className="mini-card__header">
          <h3 className="mini-card__title">{t('dashboard.fundsBreakdown', { date: formatIsoDate(funds.throughDate) })}</h3>
          <p className="mini-card__subtitle">{t('dashboard.scheduledPaymentsAndChargesToAccountFor')}</p>
        </header>
        <div className="dashboard-commitments__summary">
          <div>
            <p className="summary-card__label">{t('dashboard.liquidBalance')}</p>
            <p className="summary-card__value">{formatCurrency(funds.liquidBalance)}</p>
          </div>
          <div>
            <p className="summary-card__label">{t('common.estimatedCommitments')}</p>
            <p className="summary-card__value summary-card__value--warning">{formatCurrency(funds.total)}</p>
          </div>
          <div>
            <p className="summary-card__label">{t('dashboard.reservedSavings')}</p>
            <p className="summary-card__value">{formatCurrency(funds.reservedSavings)}</p>
          </div>
        </div>
        {funds.items.length === 0 ? (
          <p className="card__subtitle">{t('dashboard.noPaymentsOrChargesAreScheduledInThe')}</p>
        ) : (
          <div className="dashboard-commitments__list">
            {visibleCommitments.map((commitment) => (
              <div key={commitment.id} className="dashboard-commitment">
                <time className="dashboard-commitment__date" dateTime={commitment.date}>{formatIsoDate(commitment.date)}</time>
                <div className="dashboard-commitment__details">
                  <p className="dashboard-commitment__name">{commitment.name}</p>
                  <p className="dashboard-commitment__meta">
                    {COMMITMENT_TYPE_LABELS[commitment.type]}{commitment.instrumentName ? ` · ${commitment.instrumentName}` : ''}
                    {!commitment.affectsAvailableBalance ? t('common.deductedFromIncome') : ''}
                    {commitment.estimated && <span> · {t('dashboard.estimatedStatement')}</span>}
                    {commitment.overdue && <span className="dashboard-commitment__overdue"> · {t('dashboard.overdue')}</span>}
                  </p>
                </div>
                <strong className="dashboard-commitment__amount">{formatCurrency(commitment.amount)}</strong>
              </div>
            ))}
            {funds.items.length > 6 ? (
              <button type="button" className="button button--secondary dashboard-commitments__toggle"
                aria-expanded={showAllCommitments} onClick={() => setShowAllCommitments(!showAllCommitments)}>
                {showAllCommitments ? t('dashboard.fewerCommitments') : t('dashboard.moreCommitments', { count: funds.items.length })}
              </button>
            ) : null}
          </div>
        )}
      </article>}

      <div className="dashboard-charts">
        <article className="mini-card">
          <header className="mini-card__header dashboard-expenses-header">
            <h3 className="mini-card__title">{t('common.spendingByCategory')}</h3>
            <div className="filter-actions filter-actions--period">
              <nav className="dashboard-expense-periods" aria-label={t('common.spendingPeriodByCategory')}>
                {DASHBOARD_EXPENSE_PERIOD_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    className={dashboardExpensePeriod === option.value ? 'dashboard-expense-periods__item--active' : ''}
                    type="button"
                    disabled={filtersDisabled}
                    aria-pressed={dashboardExpensePeriod === option.value}
                    onClick={() => {
                      void onDashboardExpensePeriodChange(option.value)
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </nav>
            </div>
          </header>
          {dashboardExpensesByCategory.length === 0 ? (
            <p className="card__subtitle">{t('common.noDataForTheSelectedPeriod')}</p>
          ) : (
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={dashboardExpensesByCategory}
                  layout="vertical"
                  margin={{ top: 8, right: 16, left: 8, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="2 4" stroke="var(--color-chart-grid)" strokeOpacity={0.72} horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={formatCurrency}
                    stroke="var(--color-chart-axis)"
                    tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="category"
                    width={112}
                    stroke="var(--color-chart-axis)"
                    tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }}
                    tickLine={false}
                  />
                  <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                  <Bar dataKey="total" fill="var(--color-chart-expense)" fillOpacity={0.88} name={t('common.expense')} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>

        <article className="mini-card">
          <header className="mini-card__header">
            <h3 className="mini-card__title">{t('common.cashFlowAndRecognizedSpending')}</h3>
            <p className="mini-card__subtitle">{t('dashboard.reconciliationsAreIncludedAsIncomeOrExpensesCredit')}</p>
          </header>
          {dashboardCashFlow.length === 0 ? (
            <p className="card__subtitle">{t('dashboard.insufficientDataForMonthlyCashFlow')}</p>
          ) : (
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dashboardCashFlow}>
                  <CartesianGrid strokeDasharray="2 4" stroke="var(--color-chart-grid)" strokeOpacity={0.72} />
                  <XAxis dataKey="month" stroke="var(--color-chart-axis)" tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }} tickLine={false} />
                  <YAxis width={100} tickFormatter={formatCurrency} stroke="var(--color-chart-axis)" tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }} tickLine={false} />
                  <Tooltip formatter={(value) => typeof value === 'number' ? formatCurrency(value) : '-'} />
                  <Legend />
                  <Bar dataKey="income" fill="var(--color-chart-income)" fillOpacity={0.88} name={t('common.recognizedIncome')} />
                  <Bar dataKey="expense" fill="var(--color-chart-expense)" fillOpacity={0.88} name={t('common.recognizedSpending')} />
                  <Bar dataKey="debtPayments" fill="var(--color-chart-debt)" fillOpacity={0.88} name={t('common.debtPayments')} />
                  <Line type="monotone" dataKey="netCashFlow" stroke="var(--color-chart-net)" strokeWidth={2.4} name={t('common.netCashFlow')} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>

        <article className="mini-card">
          <header className="mini-card__header dashboard-balance-evolution-header">
            <h3 className="mini-card__title">{t('common.balanceHistoryByAccount')}</h3>
            <div className="filter-actions filter-actions--period">
              <nav className="dashboard-balance-evolution-periods" aria-label={t('common.balanceHistoryPeriodByAccount')}>
                {DASHBOARD_BALANCE_EVOLUTION_PERIOD_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    className={dashboardBalanceEvolutionPeriod === option.value ? 'dashboard-balance-evolution-periods__item--active' : ''}
                    type="button"
                    disabled={filtersDisabled}
                    aria-pressed={dashboardBalanceEvolutionPeriod === option.value}
                    onClick={() => {
                      void onDashboardBalanceEvolutionPeriodChange(option.value)
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </nav>
            </div>
          </header>
          {dashboardBalanceEvolution.series.length === 0 ? (
            <p className="card__subtitle">{t('dashboard.noBankAccountsOrDebitCardsToChart')}</p>
          ) : (
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={balanceEvolutionPoints}>
                  <CartesianGrid strokeDasharray="2 4" stroke="var(--color-chart-grid)" strokeOpacity={0.72} />
                  <XAxis dataKey="label" minTickGap={24} stroke="var(--color-chart-axis)" tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }} tickLine={false} />
                  <YAxis stroke="var(--color-chart-axis)" tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }} tickLine={false} />
                  <Tooltip />
                  <Legend />
                  {dashboardBalanceEvolution.series.map((series, index) => (
                    <Line
                      key={series.key}
                      type="monotone"
                      dataKey={series.key}
                      name={series.label}
                      stroke={DASHBOARD_BALANCE_CHART_COLORS[index % DASHBOARD_BALANCE_CHART_COLORS.length]}
                      strokeWidth={2.2}
                      dot={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>

        <article className="mini-card">
          <header className="mini-card__header">
            <h3 className="mini-card__title">{t('common.monthlySavings')}</h3>
            <p className="mini-card__subtitle">{t('dashboard.past6MonthsNetSavingsEqualIncomeMinus')}</p>
          </header>
          {dashboardCashFlow.length === 0 ? (
            <p className="card__subtitle">{t('dashboard.insufficientDataToShowMonthlySavings')}</p>
          ) : (
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={dashboardCashFlow}>
                  <CartesianGrid strokeDasharray="2 4" stroke="var(--color-chart-grid)" strokeOpacity={0.72} />
                  <XAxis dataKey="month" stroke="var(--color-chart-axis)" tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }} tickLine={false} />
                  <YAxis yAxisId="savings" width={100} tickFormatter={formatCurrency} stroke="var(--color-chart-axis)" tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }} tickLine={false} />
                  <YAxis yAxisId="rate" orientation="right" width={72} tickFormatter={formatSavingsPercentage} stroke="var(--color-chart-net)" tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }} tickLine={false} />
                  <ReferenceLine yAxisId="savings" y={0} stroke="var(--color-chart-axis)" />
                  <Tooltip
                    labelFormatter={(label, payload) => {
                      const point = payload[0]?.payload as DashboardCashFlowPoint | undefined
                      return point ? (
                        <>
                          {label}<br />
                          {t('common.income2')}{' '}{formatCurrency(point.income)}<br />
                          {t('common.expenses')}{' '}{formatCurrency(point.expense)}
                          {point.savingsRate === null ? <><br />{t('common.rateNotApplicableNoIncome')}</> : null}
                        </>
                      ) : label
                    }}
                    formatter={(value, name) => typeof value === 'number'
                      ? name === t('common.savingsRate') ? formatSavingsPercentage(value) : formatCurrency(value)
                      : '-'}
                  />
                  <Legend />
                  <Bar yAxisId="savings" dataKey="netSavings" name={t('common.netSavings')} fill="var(--color-chart-income)" fillOpacity={0.88}>
                    {dashboardCashFlow.map((point) => (
                      <Cell key={point.month} fill={point.netSavings >= 0 ? 'var(--color-chart-income)' : 'var(--color-chart-expense)'} />
                    ))}
                  </Bar>
                  <Line yAxisId="rate" type="linear" dataKey="savingsRate" stroke="var(--color-chart-net)" strokeWidth={2.8} dot name={t('common.savingsRate')} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>
      </div>
    </section>
  )
}
