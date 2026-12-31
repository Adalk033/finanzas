import { t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FormModal } from '../FormModal'
import { useState, type SyntheticEvent } from 'react'
import { FREQUENCY_LABELS, formatCurrency, formatIsoDate } from '../../app/appHelpers'
import type {
  FinancialInstrument,
  Loan,
  LoanInput,
  LoanPayment,
  LoanPaymentFrequency,
  LoanPaymentRegisterInput,
  LoanReconciliationInput,
  LoanPaymentType,
} from '../../types/domain'
import { NumberInput } from '../NumberInput'

type LoansSectionProps = {
  hasConfig: boolean
  loanForm: LoanInput
  loans: Loan[]
  selectedLoan: Loan | null
  loanPayments: LoanPayment[]
  loanPaymentRegister: LoanPaymentRegisterInput
  loanPaymentInstruments: FinancialInstrument[]
  editingLoanId: number | null
  isLoansLoading: boolean
  isLoanPaymentsLoading: boolean
  loanError: string
  loanMessage: string
  onLoanFormChange: (nextForm: LoanInput) => void
  onLoanPaymentRegisterChange: (nextRegister: LoanPaymentRegisterInput) => void
  onLoanPaymentTypeChange: (nextType: LoanPaymentType) => void
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onReset: () => void
  onReload: () => void
  onLoadLoanPayments: (loanId: number) => void
  onEditLoan: (loan: Loan) => void
  onDeleteLoan: (loanId: number) => void
  onPayInstallment: (installmentNum: number) => void
  onUndoInstallment: (installmentNum: number) => void
  onReconcileLoan: (loanId: number, payload: LoanReconciliationInput) => Promise<boolean>
}

export function LoansSection({
  hasConfig,
  loanForm,
  loans,
  selectedLoan,
  loanPayments,
  loanPaymentRegister,
  loanPaymentInstruments,
  editingLoanId,
  isLoansLoading,
  isLoanPaymentsLoading,
  loanError,
  loanMessage,
  onLoanFormChange,
  onLoanPaymentRegisterChange,
  onLoanPaymentTypeChange,
  onSubmit,
  onReset,
  onReload,
  onLoadLoanPayments,
  onEditLoan,
  onDeleteLoan,
  onPayInstallment,
  onUndoInstallment,
  onReconcileLoan,
}: LoansSectionProps) {
  const [isLoanFormOpen, setIsLoanFormOpen] = useState(editingLoanId !== null)
  const [isRegisterFormOpen, setIsRegisterFormOpen] = useState(false)
  const [selectedInstallment, setSelectedInstallment] = useState<number | null>(null)
  const [reconciliationLoan, setReconciliationLoan] = useState<Loan | null>(null)
  const [isSettlement, setIsSettlement] = useState(false)
  const [isReconciling, setIsReconciling] = useState(false)
  const [reconciliationBalance, setReconciliationBalance] = useState('')
  const [reconciliationDate, setReconciliationDate] = useState('')
  const [reconciliationNotes, setReconciliationNotes] = useState(t('common.balanceConfirmedWithLender'))
  const isLoanFormVisible = isLoanFormOpen || editingLoanId !== null

  const startReconciliation = (loan: Loan, settle = false): void => {
    const now = new Date()
    const today = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-')
    setReconciliationLoan(loan)
    setIsSettlement(settle)
    setReconciliationBalance(settle ? '0' : String(loan.remainingAmount))
    setReconciliationDate(today)
    setReconciliationNotes(settle ? t('common.payoffConfirmedWithLender') : t('common.balanceConfirmedWithLender'))
  }

  const submitReconciliation = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (reconciliationLoan === null || isReconciling) return
    const actualBalance = isSettlement ? 0 : Number(reconciliationBalance)
    if (!Number.isFinite(actualBalance) || actualBalance < 0) return

    setIsReconciling(true)
    try {
      const reconciled = await onReconcileLoan(reconciliationLoan.id, {
        actualBalance,
        reconciliationDate,
        notes: reconciliationNotes,
      })
      if (reconciled) {
        setReconciliationLoan(null)
      }
    } finally {
      setIsReconciling(false)
    }
  }

  return (
    <section className="card">
      <header className="card__header">
        <h2 className="card__title">{t('common.loans')}</h2>
        <p className="card__subtitle">{t('loans.manageLoansAmortizationSchedulesAndInstallmentPayments')}</p>
      </header>

      <div className="section-stack">
        <div className="section-toolbar">
            <ActionButton className="button button--primary" type="button" onClick={() => {
              if (editingLoanId !== null) {
                onReset()
                setIsLoanFormOpen(false)
                return
              }
              setIsLoanFormOpen((value) => !value)
            }}
              icon={isLoanFormVisible ? 'close' : 'plus'}
              label={isLoanFormVisible ? t('common.hideForm') : t('common.newLoan')}
            />
            <ActionButton className="button button--primary" type="button" onClick={() => setIsRegisterFormOpen((value) => !value)}
              icon={isRegisterFormOpen ? 'close' : 'payment'}
              label={isRegisterFormOpen ? t('common.hideForm') : t('common.recordInstallment')}
            />
            <div className="section-toolbar__spacer" />
            <ActionButton iconOnly className="button button--secondary" type="button" onClick={onReload} icon="refresh" label={t('common.reload')} />
          </div>

          {isLoanFormVisible ? (
            <FormModal title={editingLoanId === null ? t('common.newLoan') : t('common.editLoan')} onClose={() => { onReset(); setIsLoanFormOpen(false) }} error={loanError} message={loanMessage}>
              <p className="mini-card__subtitle">{t('loans.chooseFixedOrVariablePaymentsAndGenerateThe')}</p>
              <form className="form-grid" onSubmit={onSubmit}>
                <label className="form-grid__field" htmlFor="loanName">{t('field.name')}</label>
                <input
                  id="loanName"
                  className="form-grid__input"
                  type="text"
                  value={loanForm.name}
                  onChange={(event) => onLoanFormChange({ ...loanForm, name: event.target.value })}
                  placeholder={t('common.carLoan')}
                  required
                />

                <label className="form-grid__field" htmlFor="loanLender">{t('field.lender')}</label>
                <input
                  id="loanLender"
                  className="form-grid__input"
                  type="text"
                  value={loanForm.lender}
                  onChange={(event) => onLoanFormChange({ ...loanForm, lender: event.target.value })}
                  placeholder={t('common.bankOrLender')}
                />

                <label className="form-grid__field" htmlFor="loanInstrument">{t('common.paymentAccountOptional')}</label>
                <select
                  id="loanInstrument"
                  className="form-grid__input"
                  value={loanForm.instrumentId ?? ''}
                  onChange={(event) => {
                    const raw = event.target.value
                    onLoanFormChange({ ...loanForm, instrumentId: raw ? Number(raw) : null })
                  }}
                >
                  <option value="">{t('common.noLinkedAccount')}</option>
                  {loanPaymentInstruments.map((instrument) => (
                    <option key={instrument.id} value={instrument.id}>{instrument.name}</option>
                  ))}
                </select>

                <label className="form-grid__field" htmlFor="loanOriginalAmount">{t('field.originalAmount')}</label>
                <NumberInput
                  id="loanOriginalAmount"
                  className="form-grid__input"
                  min={0.01}
                  step="0.01"
                  value={loanForm.originalAmount}
                  emptyValue={0}
                  onValueChange={(originalAmount) => onLoanFormChange({ ...loanForm, originalAmount })}
                  required
                />

                <label className="form-grid__field" htmlFor="loanTotalInstallments">{t('field.totalInstallments')}</label>
                <NumberInput
                  id="loanTotalInstallments"
                  className="form-grid__input"
                  min={1}
                  value={loanForm.totalInstallments}
                  emptyValue={0}
                  onValueChange={(totalInstallments) => onLoanFormChange({ ...loanForm, totalInstallments })}
                  required
                />

                <label className="form-grid__field" htmlFor="loanPaymentType">{t('field.paymentType')}</label>
                <select
                  id="loanPaymentType"
                  className="form-grid__input"
                  value={loanForm.paymentType}
                  onChange={(event) => onLoanPaymentTypeChange(event.target.value as LoanPaymentType)}
                >
                  <option value="fixed">{t('common.fixed')}</option>
                  <option value="variable">{t('common.variable')}</option>
                </select>

                <label className="form-grid__field" htmlFor="loanPaymentFrequency">{t('common.installmentFrequency')}</label>
                <select
                  id="loanPaymentFrequency"
                  className="form-grid__input"
                  value={loanForm.paymentFrequency}
                  onChange={(event) => {
                    const paymentFrequency = event.target.value as LoanPaymentFrequency
                    onLoanFormChange({
                      ...loanForm,
                      paymentFrequency,
                      paymentDay: paymentFrequency === 'weekly' ? null : (loanForm.paymentDay ?? 1),
                      secondPaymentDay: paymentFrequency === 'biweekly'
                        ? (loanForm.secondPaymentDay ?? 15)
                        : null,
                    })
                  }}
                >
                  {(['weekly', 'biweekly', 'monthly'] as const).map((value) => (
                    <option key={value} value={value}>{FREQUENCY_LABELS[value]}</option>
                  ))}
                </select>

                {loanForm.paymentType === 'fixed' ? (
                  <>
                    <label className="form-grid__field" htmlFor="loanFixedPayment">{t('common.fixedAmountPerInstallment')}</label>
                    <NumberInput
                      id="loanFixedPayment"
                      className="form-grid__input"
                      min={0.01}
                      step="0.01"
                      value={loanForm.fixedPayment ?? 0}
                      emptyValue={0}
                      onValueChange={(fixedPayment) => onLoanFormChange({ ...loanForm, fixedPayment })}
                      required
                    />
                    <label className="form-grid__field" htmlFor="loanAnnualRateFixed">{t('common.annualRate')}</label>
                    <NumberInput
                      id="loanAnnualRateFixed"
                      className="form-grid__input"
                      min={0}
                      step="0.0001"
                      value={loanForm.annualRate ?? 0}
                      emptyValue={0}
                      onValueChange={(annualRate) => onLoanFormChange({
                        ...loanForm,
                        annualRate,
                      })}
                    />
                  </>
                ) : (
                  <>
                    <label className="form-grid__field" htmlFor="loanAnnualRate">{t('common.annualRate')}</label>
                    <NumberInput
                      id="loanAnnualRate"
                      className="form-grid__input"
                      min={0.0001}
                      step="0.0001"
                      value={loanForm.annualRate}
                      emptyValue={null}
                      onValueChange={(annualRate) => onLoanFormChange({ ...loanForm, annualRate })}
                      required
                    />
                  </>
                )}

                {loanForm.paymentFrequency === 'monthly' ? (
                  <>
                    <label className="form-grid__field" htmlFor="loanPaymentDay">{t('common.paymentDay')}</label>
                    <NumberInput
                      id="loanPaymentDay"
                      className="form-grid__input"
                      min={1}
                      max={31}
                      value={loanForm.paymentDay ?? 1}
                      emptyValue={0}
                      onValueChange={(paymentDay) => onLoanFormChange({ ...loanForm, paymentDay })}
                    />
                  </>
                ) : loanForm.paymentFrequency === 'biweekly' ? (
                  <>
                    <label className="form-grid__field" htmlFor="loanFirstPaymentDay">{t('common.firstCollectionDay')}</label>
                    <NumberInput
                      id="loanFirstPaymentDay"
                      className="form-grid__input"
                      min={1}
                      max={31}
                      value={loanForm.paymentDay}
                      emptyValue={null}
                      onValueChange={(paymentDay) => onLoanFormChange({ ...loanForm, paymentDay })}
                    />
                    <label className="form-grid__field" htmlFor="loanSecondPaymentDay">{t('common.secondCollectionDay')}</label>
                    <NumberInput
                      id="loanSecondPaymentDay"
                      className="form-grid__input"
                      min={1}
                      max={31}
                      value={loanForm.secondPaymentDay}
                      emptyValue={null}
                      onValueChange={(secondPaymentDay) => onLoanFormChange({ ...loanForm, secondPaymentDay })}
                    />
                    <p className="card__subtitle form-grid__help">{t('loans.paymentsAreCollectedTwiceAMonthIfThe')}</p>
                  </>
                ) : (
                  <p className="card__subtitle form-grid__help">{t('loans.datesAreScheduledEvery7DaysFromThe')}</p>
                )}

                <label className="form-grid__checkbox" htmlFor="loanAffectsInstrumentBalance">
                  <input
                    id="loanAffectsInstrumentBalance"
                    type="checkbox"
                    checked={loanForm.affectsInstrumentBalance}
                    onChange={(event) => onLoanFormChange({ ...loanForm, affectsInstrumentBalance: event.target.checked })}
                  />
                  {t('loans.deductEachInstallmentFromTheLinkedAccountBalance')}
                </label>
                {!loanForm.affectsInstrumentBalance ? (
                  <p className="card__subtitle form-grid__help">{t('loans.ifInstallmentsAreAlreadyDeductedFromThePayroll')}</p>
                ) : null}

                <label className="form-grid__field" htmlFor="loanStartDate">{t('field.startDate')}</label>
                <input
                  id="loanStartDate"
                  className="form-grid__input"
                  type="date"
                  value={loanForm.startDate}
                  onChange={(event) => onLoanFormChange({ ...loanForm, startDate: event.target.value })}
                  required
                />

                <label className="form-grid__field" htmlFor="loanEndDate">{t('common.estimatedEndDateOptional')}</label>
                <input
                  id="loanEndDate"
                  className="form-grid__input"
                  type="date"
                  value={loanForm.endDate}
                  onChange={(event) => onLoanFormChange({ ...loanForm, endDate: event.target.value })}
                />

                <label className="form-grid__field" htmlFor="loanNotes">{t('field.notes')}</label>
                <input
                  id="loanNotes"
                  className="form-grid__input"
                  type="text"
                  value={loanForm.notes}
                  onChange={(event) => onLoanFormChange({ ...loanForm, notes: event.target.value })}
                  placeholder={t('common.optional')}
                />

                <div className="form-grid__actions">
                  <ActionButton className="button button--primary" type="submit" disabled={!hasConfig}
                    icon="save"
                    label={editingLoanId === null ? t('common.createLoan') : t('common.saveChanges')}
                  />
                  <ActionButton iconOnly className="button button--secondary" type="button" onClick={onReset} icon="reset" label={t('common.clear')} />
                </div>
              </form>
            </FormModal>
          ) : null}

          {isRegisterFormOpen ? (
            <FormModal title={t('common.recordInstallment')} onClose={() => setIsRegisterFormOpen(false)} error={loanError} message={loanMessage}>
              <p className="mini-card__subtitle">{t('loans.selectALoanAndTheOutstandingInstallmentYou')}</p>
              <form className="form-grid" onSubmit={(event) => {
                event.preventDefault()
                if (selectedInstallment !== null) onPayInstallment(selectedInstallment)
              }}>
                <label className="form-grid__field" htmlFor="loanRegisterLoan">{t('field.loan')}</label>
                <select
                  id="loanRegisterLoan"
                  className="form-grid__input"
                  value={selectedLoan?.id ?? ''}
                  disabled={isLoanPaymentsLoading}
                  onChange={(event) => {
                    setSelectedInstallment(null)
                    onLoadLoanPayments(Number(event.target.value))
                  }}
                  required
                >
                  <option value="" disabled>{t('common.selectALoan')}</option>
                  {loans.map((loan) => <option key={loan.id} value={loan.id}>{loan.name}</option>)}
                </select>
                <label className="form-grid__field" htmlFor="loanRegisterInstallment">{t('common.outstandingInstallment')}</label>
                <select
                  id="loanRegisterInstallment"
                  className="form-grid__input"
                  value={selectedInstallment ?? ''}
                  disabled={selectedLoan === null || isLoanPaymentsLoading}
                  onChange={(event) => setSelectedInstallment(Number(event.target.value))}
                  required
                >
                  <option value="" disabled>{t('common.selectAnInstallment')}</option>
                  {loanPayments.filter((payment) => !payment.isPaid).map((payment) => (
                    <option key={payment.id} value={payment.installmentNum}>
                      {t('common.installment')}{' '}{payment.installmentNum} · {formatIsoDate(payment.paymentDate)} · {formatCurrency(payment.amount)}
                    </option>
                  ))}
                </select>
                <label className="form-grid__field" htmlFor="loanRegisterPaidDate">{t('field.paymentDate')}</label>
                <input
                  id="loanRegisterPaidDate"
                  className="form-grid__input"
                  type="date"
                  value={loanPaymentRegister.paidDate}
                  onChange={(event) => onLoanPaymentRegisterChange({ ...loanPaymentRegister, paidDate: event.target.value })}
                />

                <label className="form-grid__field" htmlFor="loanRegisterAmount">{t('loans.amountOptionalMayIncludeAnExtraPayment')}</label>
                <NumberInput
                  id="loanRegisterAmount"
                  className="form-grid__input"
                  min={0.01}
                  step="0.01"
                  value={loanPaymentRegister.amount}
                  emptyValue={null}
                  onValueChange={(amount) => onLoanPaymentRegisterChange({ ...loanPaymentRegister, amount })}
                />

                <label className="form-grid__field" htmlFor="loanRegisterNotes">{t('field.notes')}</label>
                <input
                  id="loanRegisterNotes"
                  className="form-grid__input"
                  type="text"
                  value={loanPaymentRegister.notes}
                  onChange={(event) => onLoanPaymentRegisterChange({ ...loanPaymentRegister, notes: event.target.value })}
                  placeholder={t('common.receiptOrComment')}
                />

                <div className="form-grid__actions">
                  <ActionButton
                    className="button button--primary"
                    type="submit"
                    disabled={!hasConfig || isLoanPaymentsLoading || !loanPayments.some((payment) => payment.installmentNum === selectedInstallment && !payment.isPaid)}
                    icon="payment"
                    label={selectedLoan?.affectsInstrumentBalance === false ? t('common.recordPayrollDeduction') : t('common.recordPayment')}
                  />
                </div>
              </form>
            </FormModal>
          ) : null}
      </div>

      {reconciliationLoan !== null ? (
        <FormModal title={isSettlement ? t('common.settleLoan') : t('common.reconcileOutstandingBalance')} onClose={() => { if (!isReconciling) setReconciliationLoan(null) }} error={loanError} message={loanMessage}>
          <header className="loan-reconciliation__header form-modal__intro">
            <h3 className="loan-reconciliation__title">{isSettlement ? t('common.settleLoan') : t('common.reconcileOutstandingBalance')} · {reconciliationLoan.name}</h3>
            <p className="loan-reconciliation__description">{isSettlement
              ? t('loans.confirmThatTheLoanHasBeenSettledWith', { p0: formatCurrency(reconciliationLoan.remainingAmount) })
              : t('loans.enterTheActualBalanceShownByTheLender')}</p>
          </header>
          <form className="form-grid loan-reconciliation__form" onSubmit={(event) => { void submitReconciliation(event) }}>
            <label className="form-grid__field" htmlFor="loanReconciliationBalance">{t('common.actualOutstandingBalance')}</label>
            <input
              id="loanReconciliationBalance"
              className="form-grid__input"
              type="number"
              min="0"
              step="0.01"
              value={reconciliationBalance}
              readOnly={isSettlement}
              onChange={(event) => setReconciliationBalance(event.target.value)}
              required
            />

            <label className="form-grid__field" htmlFor="loanReconciliationDate">{isSettlement ? t('common.payoffDate') : t('common.reconciliationDate')}</label>
            <input
              id="loanReconciliationDate"
              className="form-grid__input"
              type="date"
              value={reconciliationDate}
              onChange={(event) => setReconciliationDate(event.target.value)}
              required
            />

            <label className="form-grid__field" htmlFor="loanReconciliationNotes">{t('field.notes')}</label>
            <input
              id="loanReconciliationNotes"
              className="form-grid__input"
              type="text"
              maxLength={2000}
              value={reconciliationNotes}
              onChange={(event) => setReconciliationNotes(event.target.value)}
            />

            <div className="form-grid__actions">
              <ActionButton className="button button--primary" type="submit" icon={isSettlement ? 'check' : 'balance'} label={isSettlement ? t('common.confirmPayoff') : t('common.applyReconciliation')} disabled={isReconciling} />
              <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => setReconciliationLoan(null)}
                disabled={isReconciling}
                icon="close"
                label={t('common.cancel')}
              />
            </div>
          </form>
        </FormModal>
      ) : null}

      {loanError ? <p className="message message--error">{loanError}</p> : null}
      {loanMessage ? <p className="message message--success">{loanMessage}</p> : null}

      <div className="category-list">
        <article className="category-card">
          <header className="category-card__header">
            <div>
              <h3 className="category-card__title">{t('common.loanList')}</h3>
              <p className="category-card__meta">{t('loans.paymentProgressAndActionsForEachLoan')}</p>
            </div>
          </header>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('field.name')}</th>
                  <th>{t('field.type')}</th>
                  <th>{t('field.originalAmount')}</th>
                  <th>{t('common.outstandingBalance')}</th>
                  <th>{t('common.progress')}</th>
                  <th>{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {isLoansLoading ? (
                  <tr>
                    <td colSpan={6}>{t('common.loadingLoans')}</td>
                  </tr>
                ) : null}

                {!isLoansLoading && loans.length === 0 ? (
                  <tr>
                    <td colSpan={6}>{t('common.noLoansRecorded')}</td>
                  </tr>
                ) : null}

                {!isLoansLoading
                  ? loans.map((loan) => (
                    <tr key={loan.id}>
                      <td>{loan.name}</td>
                      <td>
                        {loan.paymentType === 'fixed' ? t('common.fixed') : t('common.variable')} · {FREQUENCY_LABELS[loan.paymentFrequency]}
                        {loan.affectsInstrumentBalance ? '' : t('common.deductedFromIncome')}
                      </td>
                      <td>{formatCurrency(loan.originalAmount)}</td>
                      <td>{formatCurrency(loan.remainingAmount)}</td>
                      <td>{loan.remainingAmount === 0 ? t('common.settledNoOutstandingInstallments') : `${loan.paidInstallments}/${loan.totalInstallments}${loan.isActive ? '' : t('common.archived')}`}</td>
                      <td>
                        <div className="table__actions">
                          <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onLoadLoanPayments(loan.id)}
                            icon="eye"
                            label={t('common.viewDetails')}
                          />
                          <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onEditLoan(loan)}
                            icon="edit"
                            label={t('common.edit')}
                          />
                          {loan.isActive ? (
                            <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => startReconciliation(loan)}
                              icon="balance"
                              label={t('common.reconcileBalance')}
                            />
                          ) : null}
                          {loan.remainingAmount > 0 ? (
                            <ActionButton iconOnly className="button button--primary" type="button" onClick={() => startReconciliation(loan, true)}
                              icon="check"
                              label={t('common.settle')}
                            />
                          ) : null}
                          {loan.isActive ? (
                            <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onDeleteLoan(loan.id)}
                              icon="archive"
                              label={t('common.archiveWithoutSettling')}
                            />
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))
                  : null}
              </tbody>
            </table>
          </div>
        </article>

        {selectedLoan !== null ? (
          <article className="category-card">
            <header className="category-card__header">
              <div>
                <h3 className="category-card__title">{t('common.amortizationSchedule')}{' '}{selectedLoan.name}</h3>
                <p className="category-card__meta">
                  {selectedLoan.paymentType === 'fixed' ? t('field.fixedPayment') : t('common.variablePayment')} · {FREQUENCY_LABELS[selectedLoan.paymentFrequency]} {t('common.outstandingBalance2')}{' '}{formatCurrency(selectedLoan.remainingAmount)}
                </p>
              </div>
            </header>

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('common.installment')}</th>
                    <th>{t('common.scheduledDate')}</th>
                    <th>{t('field.amount')}</th>
                    <th>{t('common.principal')}</th>
                    <th>{t('common.interest')}</th>
                    <th>{t('common.status')}</th>
                    <th>{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoanPaymentsLoading ? (
                    <tr>
                      <td colSpan={7}>{t('common.loadingAmortizationSchedule')}</td>
                    </tr>
                  ) : null}

                  {!isLoanPaymentsLoading && loanPayments.length === 0 ? (
                    <tr>
                      <td colSpan={7}>{selectedLoan.remainingAmount === 0 ? t('loans.loanSettledNoOutstandingInstallments') : t('common.noInstallmentsForThisLoan')}</td>
                    </tr>
                  ) : null}

                  {!isLoanPaymentsLoading
                    ? loanPayments.map((payment) => (
                      <tr key={payment.id}>
                        <td>{payment.installmentNum}</td>
                        <td>{formatIsoDate(payment.paymentDate)}</td>
                        <td>{formatCurrency(payment.amount)}</td>
                        <td>{formatCurrency(payment.principal)}</td>
                        <td>{formatCurrency(payment.interest)}</td>
                        <td>{payment.isPaid ? `Pagada${payment.paidDate ? ` ${formatIsoDate(payment.paidDate)}` : ''}${payment.affectsInstrumentBalance ? '' : t('common.deductedFromIncome')}` : t('common.pending')}</td>
                        <td>
                          <div className="table__actions">
                            <ActionButton iconOnly
                              className="button button--primary"
                              type="button"
                              disabled={payment.isPaid}
                              onClick={() => { setSelectedInstallment(payment.installmentNum); setIsRegisterFormOpen(true) }}
                              icon="payment"
                              label={selectedLoan.affectsInstrumentBalance ? t('common.pay') : t('common.recordPayrollDeduction')}
                            />
                            {payment.isPaid ? (
                              <ActionButton iconOnly
                                className="button button--danger"
                                type="button"
                                onClick={() => onUndoInstallment(payment.installmentNum)}
                                icon="undo"
                                label={t('common.reverse')}
                              />
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))
                    : null}
                </tbody>
              </table>
            </div>
          </article>
        ) : null}
      </div>
    </section>
  )
}
