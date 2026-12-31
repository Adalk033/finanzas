import { t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FormModal } from '../FormModal'
import { useState, type SyntheticEvent } from 'react'
import { formatCurrency } from '../../app/appHelpers'
import type { Bank, FinancialInstrument, FinancialInstrumentInput, InstrumentType } from '../../types/domain'
import type { ReconciliationInput } from '../../types/domain'
import { NumberInput } from '../NumberInput'

type InstrumentGroup = {
  bank: Bank | undefined
  instruments: FinancialInstrument[]
}

const instrumentTypeLabels: Record<InstrumentType, string> = {
  credit_card: t('common.creditCard'),
  debit_card: t('common.debitCard'),
  account: t('common.bankAccount'),
}

type InstrumentsSectionProps = {
  hasConfig: boolean
  editingInstrumentId: number | null
  instrumentForm: FinancialInstrumentInput
  selectedBankId: number
  banks: Bank[]
  isInstrumentsLoading: boolean
  groupedInstruments: InstrumentGroup[]
  instrumentError: string
  instrumentMessage: string
  onInstrumentFormChange: (nextForm: FinancialInstrumentInput) => void
  onTypeChange: (nextType: InstrumentType) => void
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onReset: () => void
  onReload: () => void
  onEdit: (instrument: FinancialInstrument) => void
  onDelete: (instrumentId: number) => void
  onReconcile: (instrumentId: number, payload: ReconciliationInput) => Promise<boolean>
}

export function InstrumentsSection({
  hasConfig,
  editingInstrumentId,
  instrumentForm,
  selectedBankId,
  banks,
  isInstrumentsLoading,
  groupedInstruments,
  instrumentError,
  instrumentMessage,
  onInstrumentFormChange,
  onTypeChange,
  onSubmit,
  onReset,
  onReload,
  onEdit,
  onDelete,
  onReconcile,
}: InstrumentsSectionProps) {
  const [isFormOpen, setIsFormOpen] = useState(editingInstrumentId !== null)
  const [reconciliationInstrument, setReconciliationInstrument] = useState<FinancialInstrument | null>(null)
  const [reconciliationBalance, setReconciliationBalance] = useState('')
  const [reconciliationDate, setReconciliationDate] = useState('')
  const [reconciliationNotes, setReconciliationNotes] = useState(t('common.manualReconciliation'))
  const isFormVisible = isFormOpen || editingInstrumentId !== null
  const accountOptions = groupedInstruments
    .flatMap((group) => group.instruments)
    .filter((instrument) => instrument.type === 'account' && instrument.isActive)

  const startReconciliation = (instrument: FinancialInstrument): void => {
    const now = new Date()
    const today = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-')
    setReconciliationInstrument(instrument)
    setReconciliationBalance(String(
      instrument.type === 'credit_card'
        ? (instrument.currentBalance ?? 0)
        : (instrument.currentAmount ?? 0),
    ))
    setReconciliationDate(today)
    setReconciliationNotes(t('common.manualReconciliation'))
  }

  const submitReconciliation = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    if (reconciliationInstrument === null) return
    const actualBalance = Number(reconciliationBalance)
    if (!Number.isFinite(actualBalance) || actualBalance < 0) return
    const reconciled = await onReconcile(reconciliationInstrument.id, {
      actualBalance,
      reconciliationDate,
      notes: reconciliationNotes,
    })
    if (reconciled) {
      setReconciliationInstrument(null)
    }
  }

  return (
    <section className="card">
      <header className="card__header">
        <h2 className="card__title">{t('common.financialInstruments')}</h2>
        <p className="card__subtitle">{t('instruments.manageCreditCardsDebitCardsAndAccountsBy')}</p>
      </header>

      <div className="section-toolbar">
        <ActionButton className="button button--primary" type="button" onClick={() => {
          if (editingInstrumentId !== null) {
            onReset()
            setIsFormOpen(false)
            return
          }
          setIsFormOpen((value) => !value)
        }}
          icon={isFormVisible ? 'close' : 'plus'}
          label={isFormVisible ? t('common.hideForm') : t('common.newInstrument')}
        />
        <div className="section-toolbar__spacer" />
        <ActionButton iconOnly className="button button--secondary" type="button" disabled={!hasConfig} onClick={onReload} icon="refresh" label={t('common.reload')} />
      </div>

      {isFormVisible ? (
        <FormModal title={editingInstrumentId === null ? t('common.newInstrument') : t('common.editInstrument')} onClose={() => { onReset(); setIsFormOpen(false) }} error={instrumentError} message={instrumentMessage}>
          <form className="form-grid" onSubmit={onSubmit}>
            <label className="form-grid__field" htmlFor="instrumentBank">{t('field.bank')}</label>
            <select
              id="instrumentBank"
              className="form-grid__input"
              value={selectedBankId}
              onChange={(event) => onInstrumentFormChange({ ...instrumentForm, bankId: Number(event.target.value) })}
              required
            >
              <option value={0}>{t('common.selectABank')}</option>
              {banks.filter((bank) => bank.isActive).map((bank) => (
                <option key={bank.id} value={bank.id}>{bank.name}</option>
              ))}
            </select>

            <label className="form-grid__field" htmlFor="instrumentName">{t('common.instrumentName')}</label>
            <input
              id="instrumentName"
              className="form-grid__input"
              type="text"
              value={instrumentForm.name}
              onChange={(event) => onInstrumentFormChange({ ...instrumentForm, name: event.target.value })}
              placeholder="Nu Platinum"
              required
            />

            <label className="form-grid__field" htmlFor="instrumentType">{t('field.type')}</label>
            <select
              id="instrumentType"
              className="form-grid__input"
              value={instrumentForm.type}
              onChange={(event) => onTypeChange(event.target.value as InstrumentType)}
            >
              <option value="credit_card">{t('common.creditCard')}</option>
              <option value="debit_card">{t('common.debitCard')}</option>
              <option value="account">{t('common.bankAccount')}</option>
            </select>

            <label className="form-grid__field" htmlFor="instrumentLastFour">{t('common.last4Digits')}</label>
            <input
              id="instrumentLastFour"
              className="form-grid__input"
              type="text"
              value={instrumentForm.lastFour}
              maxLength={4}
              onChange={(event) => onInstrumentFormChange({ ...instrumentForm, lastFour: event.target.value })}
              placeholder="1234"
            />

            {instrumentForm.type === 'credit_card' ? (
              <>
                <label className="form-grid__field" htmlFor="creditLimit">{t('common.creditLimit')}</label>
                <NumberInput
                  id="creditLimit"
                  className="form-grid__input"
                  step="0.01"
                  value={instrumentForm.creditLimit ?? 0}
                  emptyValue={0}
                  onValueChange={(creditLimit) => onInstrumentFormChange({ ...instrumentForm, creditLimit })}
                  required
                />

                <label className="form-grid__field" htmlFor="currentBalance">{t('field.currentBalance')}</label>
                <NumberInput
                  id="currentBalance"
                  className="form-grid__input"
                  step="0.01"
                  value={instrumentForm.currentBalance ?? 0}
                  emptyValue={0}
                  onValueChange={(currentBalance) => onInstrumentFormChange({ ...instrumentForm, currentBalance })}
                />

                <label className="form-grid__field" htmlFor="cutOffDay">{t('common.statementClosingDay')}</label>
                <NumberInput
                  id="cutOffDay"
                  className="form-grid__input"
                  min={1}
                  max={31}
                  value={instrumentForm.cutOffDay ?? 1}
                  emptyValue={0}
                  onValueChange={(cutOffDay) => onInstrumentFormChange({ ...instrumentForm, cutOffDay })}
                  required
                />

                <label className="form-grid__field" htmlFor="paymentDueDay">{t('common.paymentDay')}</label>
                <NumberInput
                  id="paymentDueDay"
                  className="form-grid__input"
                  min={1}
                  max={31}
                  value={instrumentForm.paymentDueDay ?? 1}
                  emptyValue={0}
                  onValueChange={(paymentDueDay) => onInstrumentFormChange({ ...instrumentForm, paymentDueDay })}
                  required
                />
              </>
            ) : (
              <>
                <label className="form-grid__field" htmlFor="currentAmount">{t('field.currentBalance')}</label>
                <NumberInput
                  id="currentAmount"
                  className="form-grid__input"
                  step="0.01"
                  value={instrumentForm.currentAmount ?? 0}
                  emptyValue={0}
                  disabled={instrumentForm.type === 'debit_card' && instrumentForm.linkedAccountId !== null}
                  onValueChange={(currentAmount) => onInstrumentFormChange({ ...instrumentForm, currentAmount })}
                  required
                />
                {instrumentForm.type === 'debit_card' ? (
                  <>
                    <label className="form-grid__field" htmlFor="linkedAccount">{t('field.linkedAccount')}</label>
                    <select
                      id="linkedAccount"
                      className="form-grid__input"
                      value={instrumentForm.linkedAccountId ?? ''}
                      onChange={(event) => onInstrumentFormChange({
                        ...instrumentForm,
                        linkedAccountId: event.target.value ? Number(event.target.value) : null,
                      })}
                    >
                      <option value="">{t('common.independentBalance')}</option>
                      {accountOptions.map((account) => (
                        <option key={account.id} value={account.id}>{account.name}</option>
                      ))}
                    </select>
                  </>
                ) : null}
              </>
            )}

            <label className="form-grid__field" htmlFor="instrumentNotes">{t('field.notes')}</label>
            <input
              id="instrumentNotes"
              className="form-grid__input"
              type="text"
              value={instrumentForm.notes}
              onChange={(event) => onInstrumentFormChange({ ...instrumentForm, notes: event.target.value })}
              placeholder={t('common.mainAccount')}
            />

            <div className="form-grid__actions">
              <ActionButton className="button button--primary" type="submit" disabled={!hasConfig || banks.length === 0}
                icon="save"
                label={editingInstrumentId === null ? t('common.createInstrument') : t('common.saveChanges')}
              />
              <ActionButton iconOnly className="button button--secondary" type="button" onClick={onReset} icon="reset" label={t('common.clear')} />
            </div>
          </form>
        </FormModal>
      ) : null}

      {reconciliationInstrument !== null ? (
        <FormModal title={t('common.reconcileBalance')} onClose={() => setReconciliationInstrument(null)} error={instrumentError} message={instrumentMessage}>
          <header className="form-modal__intro">
            <h3 className="card__title">{t('common.reconcile')}{' '}{reconciliationInstrument.name}</h3>
            <p className="card__subtitle">{t('debitCards.enterTheActualBalanceToRecordAnAdjustment')}</p>
          </header>
          <form className="form-grid" onSubmit={(event) => { void submitReconciliation(event) }}>
            <label className="form-grid__field" htmlFor="reconciliationBalance">{t('field.actualBalance')}</label>
            <input
              id="reconciliationBalance"
              className="form-grid__input"
              type="number"
              min="0"
              step="0.01"
              value={reconciliationBalance}
              onChange={(event) => setReconciliationBalance(event.target.value)}
              required
            />

            <label className="form-grid__field" htmlFor="reconciliationDate">{t('common.reconciliationDate')}</label>
            <input
              id="reconciliationDate"
              className="form-grid__input"
              type="date"
              value={reconciliationDate}
              onChange={(event) => setReconciliationDate(event.target.value)}
              required
            />

            <label className="form-grid__field" htmlFor="reconciliationNotes">{t('field.notes')}</label>
            <input
              id="reconciliationNotes"
              className="form-grid__input"
              type="text"
              maxLength={2000}
              value={reconciliationNotes}
              onChange={(event) => setReconciliationNotes(event.target.value)}
            />

            <div className="form-grid__actions">
              <ActionButton className="button button--primary" type="submit" icon="balance" label={t('common.applyReconciliation')} />
              <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => setReconciliationInstrument(null)}
                icon="close"
                label={t('common.cancel')}
              />
            </div>
          </form>
        </FormModal>
      ) : null}

      {instrumentError ? <p className="message message--error">{instrumentError}</p> : null}
      {instrumentMessage ? <p className="message message--success">{instrumentMessage}</p> : null}

      <div className="group-list">
        {isInstrumentsLoading ? <p className="card__subtitle">{t('common.loadingInstruments')}</p> : null}
        {!isInstrumentsLoading && groupedInstruments.length === 0 ? (
          <p className="card__subtitle">{t('common.noInstrumentsRecorded')}</p>
        ) : null}

        {!isInstrumentsLoading
          ? groupedInstruments.map((group) => (
            <article key={group.bank?.id ?? `bank-${group.instruments[0].bankId}`} className="group-card">
              <h3 className="group-card__title">{group.bank?.name ?? t('common.unnamedBank')}</h3>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('field.instrument')}</th>
                      <th>{t('field.type')}</th>
                      <th>{t('common.details')}</th>
                      <th>{t('common.actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.instruments.map((instrument) => (
                      <tr key={instrument.id}>
                        <td>{instrument.name}{instrument.isActive ? '' : t('common.archived')}</td>
                        <td>{instrumentTypeLabels[instrument.type]}</td>
                        <td>
                          {instrument.type === 'credit_card'
                            ? t('instruments.closesDueLimitBalance', { p0: instrument.cutOffDay ?? '-', p1: instrument.paymentDueDay ?? '-', p2: formatCurrency(instrument.creditLimit), p3: formatCurrency(instrument.currentBalance) })
                            : t('instruments.balanceAmount', { amount: formatCurrency(instrument.currentAmount) }) + (instrument.linkedAccountName ? t('instruments.linkedTo', { linkedAccountName: instrument.linkedAccountName }) : '')}
                        </td>
                        <td>
                          <div className="table__actions">
                            <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onEdit(instrument)}
                              icon="edit"
                              label={t('common.edit')}
                            />
                            {instrument.isActive ? (
                              <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => startReconciliation(instrument)}
                                icon="balance"
                                label={t('common.reconcile')}
                              />
                            ) : null}
                            <ActionButton iconOnly className="button button--danger" type="button" onClick={() => onDelete(instrument.id)}
                              icon="archive"
                              label={t('common.archive')}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </article>
          ))
          : null}
      </div>
    </section>
  )
}
