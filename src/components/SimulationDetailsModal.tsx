import { t } from '../i18n/catalog'
import { formatCurrency, formatMonthCount, formatIsoDate, getSimulationScenarioLabel } from '../app/appHelpers'
import type { Simulation } from '../types/domain'
import { FormModal } from './FormModal'
import './SimulationDetailsModal.css'

type SimulationDetailsModalProps = {
  simulation: Simulation
  onClose: () => void
}

export function SimulationDetailsModal({ simulation, onClose }: SimulationDetailsModalProps) {
  const result = simulation.resultJson as {
    calculationVersion?: number
    reasons?: string[]
    warnings?: string[]
    monthlyImpact?: number
    monthlyDisposable?: number
    projectedAvailable?: number
    projectedCreditAvailable?: number | null
    debtServiceRatio?: number
    projectedCreditUtilization?: number | null
  }
  const snapshot = simulation.snapshotJson as {
    averagePeriodStart?: string
    averagePeriodEndExclusive?: string
    averageMonthlyIncome?: number
    averageMonthlyExpense?: number
    monthlyMsiPayments?: number
    monthlyLoanPayments?: number
    instrument?: { name?: string } | null
  }
  const reasons = result.reasons ?? []
  const warnings = result.warnings ?? []
  const fields = [
    [t('common.date'), formatIsoDate(simulation.simulationDate)],
    [t('field.scenario'), getSimulationScenarioLabel(simulation.input.scenarioType)],
    [t('field.amount'), formatCurrency(simulation.input.amount)],
    [t('common.monthlyCommitment'), formatCurrency(result.monthlyImpact ?? 0)],
    [t('field.instrument'), snapshot.instrument?.name ?? t('common.noInstrument')],
    ...(simulation.input.scenarioType === 'msi' ? [
      [t('common.interestFreeMonths'), simulation.input.msiMonths === null ? t('common.notRecorded') : formatMonthCount(simulation.input.msiMonths)],
    ] : []),
    ...(simulation.input.scenarioType === 'loan' ? [
      [t('field.loanTerm'), simulation.input.loanMonths === null ? t('common.notRecorded') : formatMonthCount(simulation.input.loanMonths)],
      [t('field.annualRate'), simulation.input.annualRate === null ? t('common.notRecorded') : `${simulation.input.annualRate}%`],
    ] : []),
    [t('common.projectedAvailableBalance'), formatCurrency(result.projectedAvailable ?? 0)],
    [t('common.debtToIncomeRatio'), `${(result.debtServiceRatio ?? 0).toFixed(1)}%`],
    ...(result.projectedCreditAvailable != null ? [[t('common.projectedAvailableCredit'), formatCurrency(result.projectedCreditAvailable)]] : []),
    ...(result.projectedCreditUtilization != null ? [[t('common.projectedUtilization'), `${result.projectedCreditUtilization.toFixed(2)}%`]] : []),
    ...(result.calculationVersion === 2 ? [
      [t('common.periodStart'), formatIsoDate(snapshot.averagePeriodStart ?? '')],
      [t('common.endExclusive'), formatIsoDate(snapshot.averagePeriodEndExclusive ?? '')],
      [t('common.averageMonthlyIncome'), formatCurrency(snapshot.averageMonthlyIncome ?? 0)],
      [t('common.averageRegularExpenses'), formatCurrency(snapshot.averageMonthlyExpense ?? 0)],
      [t('common.existingInterestFreeInstallments'), formatCurrency(snapshot.monthlyMsiPayments ?? 0)],
      [t('common.loanPayments'), formatCurrency(snapshot.monthlyLoanPayments ?? 0)],
      [t('common.monthlySurplusBeforePurchase'), formatCurrency(result.monthlyDisposable ?? 0)],
    ] : []),
    ...(simulation.description ? [[t('field.description'), simulation.description]] : []),
  ]

  return (
    <FormModal title={t('simulationDetails.title', { name: simulation.name })} onClose={onClose}>
      <span className={`badge ${simulation.isFavorable && warnings.length === 0 ? 'badge--success' : 'badge--warning'}`}>
        {simulation.isFavorable ? (warnings.length > 0 ? t('common.favorableWithWarnings') : t('common.favorable')) : t('common.unfavorable')}
      </span>
      <dl className="simulation-details">
        {fields.map(([label, value]) => (
          <div className="simulation-details__field" key={label}>
            <dt className="simulation-details__label">{label}</dt>
            <dd className="simulation-details__value">{value}</dd>
          </div>
        ))}
      </dl>
      {result.calculationVersion !== 2 ? (
        <p>{t('simulationDetails.earlierAssessmentEditAndSaveToApplyThe')}</p>
      ) : (
        <>
          <section className="simulation-details__evaluation" aria-label={t('common.reasonsForTheResult')}>
            <h3>{t('common.reasonsForTheResult')}</h3>
            {reasons.length === 0 ? <p>{t('simulationDetails.theCommitmentFitsTheMonthlySurplusAndMeets')}</p> : (
              <ul>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
            )}
          </section>
          {warnings.length > 0 ? (
            <section className="simulation-details__evaluation" aria-label={t('common.warnings')}>
              <h3>{t('common.warnings')}</h3>
              <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
            </section>
          ) : null}
        </>
      )}
    </FormModal>
  )
}
