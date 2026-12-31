import { t } from '../i18n/catalog'
import type { ReactNode } from 'react'
import { formatCurrency, formatMonthCount, formatIsoDate } from '../app/appHelpers'
import type { Movement, Transaction } from '../types/domain'
import { FormModal } from './FormModal'
import './MovementDetailsModal.css'

type MovementDetailsModalProps = {
  movement: Movement
  onClose: () => void
}

function getTransactionOrigin(transaction: Transaction): string {
  if (transaction.sourceType === 'opening_balance') return t('common.openingBalance')
  if (transaction.sourceType === 'reconciliation') return t('common.reconciliation')
  if ((transaction.notes ?? '').startsWith('AUTO_ADJUSTMENT_TRANSFER:')
    || transaction.description === t('generated.otherAdjustments')) return t('common.automaticAdjustment')
  if (!transaction.affectsBalance || (transaction.notes ?? '').startsWith('NO_BALANCE_IMPACT:')) {
    return t('common.historicalDoesNotAffectBalance')
  }
  if (transaction.sourceType === 'fixed_expense') return t('common.fixedExpense')
  if (transaction.sourceType === 'loan_interest') return t('common.loanInterest')
  if (transaction.sourceType === 'csv_import') return t('common.csvImport')
  return t('common.manual')
}

export function MovementDetailsModal({ movement, onClose }: MovementDetailsModalProps) {
  const isCardPayment = 'transferDate' in movement
  const fields: Array<[string, ReactNode]> = [
    [t('common.date'), formatIsoDate(isCardPayment ? movement.transferDate : movement.transactionDate)],
    [t('field.type'), isCardPayment ? t('common.creditCardPayment') : movement.type === 'expense' ? t('common.expense') : t('common.income')],
    [t('field.amount'), formatCurrency(movement.amount)],
    [t('field.description'), movement.description?.trim() || t('common.noDescription')],
  ]

  if (isCardPayment) {
    fields.push(
      [t('common.sourceAccount'), movement.sourceInstrumentName ?? '-'],
      [t('common.destinationCard'), movement.destinationInstrumentName ?? '-'],
      [t('common.source'), t('common.transfer')],
      [t('common.balanceImpact'), t('movementDetails.reducesTheSourceAccountBalanceAndTheCredit')],
    )
  } else {
    fields.push(
      [t('field.instrument'), movement.instrumentName ?? '-'],
      [t('field.category'), movement.categoryName ?? t('common.noCategory')],
      [t('field.subcategory'), movement.subcategoryName ?? t('common.noSubcategory')],
      [t('common.source'), getTransactionOrigin(movement)],
      [t('common.affectsBalance'), movement.affectsBalance ? t('common.yes') : t('common.no')],
      [t('common.interestFreeInstallments'), movement.isMsi ? t('common.yes') : t('common.no')],
    )
    if (movement.isMsi) {
      fields.push(
        [t('common.term'), formatMonthCount(movement.msiMonths)],
        [t('common.monthlyAmount'), formatCurrency(movement.msiMonthlyAmount)],
        [t('common.installmentStartDate'), formatIsoDate(movement.msiStartDate)],
        [t('common.monthsRemaining'), movement.msiRemaining ?? '-'],
      )
    }
  }
  const notes = (movement.notes ?? '').replace(/^NO_BALANCE_IMPACT:\s*/, '').trim()
  fields.push([t('field.notes'), notes || t('common.noNotes')])

  return (
    <FormModal title={t('common.transactionDetails')} onClose={onClose}>
      <dl className="movement-details">
        {fields.map(([label, value]) => (
          <div className="movement-details__field" key={label}>
            <dt className="movement-details__label">{label}</dt>
            <dd className="movement-details__value">{value}</dd>
          </div>
        ))}
      </dl>
    </FormModal>
  )
}
