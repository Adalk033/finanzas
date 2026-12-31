import { t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FilterChips } from '../FilterChips'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { CURRENT_MONTH_ISO, formatCurrency, formatMonth } from '../../app/appHelpers'
import type { FamilyDashboard } from '../../types/domain'

type FamilyDashboardSectionProps = {
  hasConfig: boolean
  dashboard: FamilyDashboard
  selectedMonth: string
  isLoading: boolean
  error: string
  onMonthChange: (month: string) => void
  onReload: () => void
}

export function FamilyDashboardSection({
  hasConfig,
  dashboard,
  selectedMonth,
  isLoading,
  error,
  onMonthChange,
  onReload,
}: FamilyDashboardSectionProps) {
  const isMonthFiltered = selectedMonth !== CURRENT_MONTH_ISO
  const clearMonth = (): void => { onMonthChange(CURRENT_MONTH_ISO) }

  return (
    <section className="card">
      <header className="card__header dashboard-header">
        <div>
          <h2 className="card__title">{t('common.familyOverview')}</h2>
          <p className="card__subtitle">{t('familyDashboard.monthlyHouseholdSpendingTrackedSeparatelyFromYourPersonal')}</p>
        </div>
        <ActionButton iconOnly className="button button--secondary dashboard-header__reload" type="button" disabled={!hasConfig || isLoading} onClick={onReload}
          icon="refresh"
          label={isLoading ? t('common.loading') : t('common.reload')}
        />
      </header>

      <div className="section-toolbar">
        <div className="family-month-filter">
          <label className="form-grid__field" htmlFor="familyDashboardMonth">{t('field.month')}</label>
          <input
            id="familyDashboardMonth"
            className="form-grid__input"
            type="month"
            value={selectedMonth}
            onChange={(event) => {
              if (event.target.value) onMonthChange(event.target.value)
            }}
            disabled={!hasConfig}
            required
          />
        </div>
        <ActionButton onClick={clearMonth} icon="reset" label={t('common.clearFilters')}
          disabled={!hasConfig || (!isMonthFiltered && !isLoading)} />
      </div>
      <FilterChips disabled={!hasConfig || isLoading} chips={isMonthFiltered
        ? [{ key: 'month', label: t('filters.month', { value: formatMonth(selectedMonth) }), onRemove: clearMonth }]
        : []} />

      {!hasConfig ? <p className="message message--info">{t('dashboard.openTheDesktopAppToAccessYourLocal')}</p> : null}
      {isLoading ? <p className="message message--info">{t('common.loadingMonthlyExpenses')}</p> : null}
      {error ? <p className="message message--error">{error}</p> : null}

      <div className="dashboard-grid family-dashboard-grid">
        <article className="summary-card">
          <p className="summary-card__label">{t('common.familySpendingThisMonth')}</p>
          <p className="summary-card__value">{formatCurrency(dashboard.summary.total)}</p>
        </article>
        <article className="summary-card">
          <p className="summary-card__label">{t('common.recordedExpenses')}</p>
          <p className="summary-card__value">{dashboard.summary.expenseCount}</p>
        </article>
        <article className="summary-card">
          <p className="summary-card__label">{t('common.averagePerExpense')}</p>
          <p className="summary-card__value">{formatCurrency(dashboard.summary.averageExpense)}</p>
        </article>
      </div>

      <div className="dashboard-charts">
        <article className="mini-card">
          <header className="mini-card__header">
            <h3 className="mini-card__title">{t('common.spendingByCategory')}</h3>
            <p className="mini-card__subtitle">{t('common.breakdownForTheSelectedMonth')}</p>
          </header>
          {dashboard.expensesByCategory.length === 0 ? (
            <p className="card__subtitle">{t('common.noFamilyExpensesThisMonth')}</p>
          ) : (
            <div className="chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={dashboard.expensesByCategory}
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
                  <Bar dataKey="total" fill="var(--color-chart-expense)" fillOpacity={0.88} name={t('common.familySpending')} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>

        <article className="mini-card">
          <header className="mini-card__header">
            <h3 className="mini-card__title">{t('common.monthlyTrend')}</h3>
            <p className="mini-card__subtitle">{t('familyDashboard.theSelectedMonthAndThePreviousFiveMonths')}</p>
          </header>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dashboard.monthlyTrend}>
                <CartesianGrid strokeDasharray="2 4" stroke="var(--color-chart-grid)" strokeOpacity={0.72} />
                <XAxis dataKey="month" stroke="var(--color-chart-axis)" tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }} tickLine={false} />
                <YAxis stroke="var(--color-chart-axis)" tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }} tickLine={false} />
                <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                <Bar dataKey="total" fill="var(--color-chart-expense)" fillOpacity={0.88} name={t('common.familySpending')} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>
      </div>
    </section>
  )
}
