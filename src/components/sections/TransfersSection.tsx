import { t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FormModal } from '../FormModal'
import { useState, type SyntheticEvent } from 'react'
import { formatCurrency, formatIsoDate } from '../../app/appHelpers'
import type {
  FinancialInstrument,
  Transfer,
  TransferInput,
  TransferType,
} from '../../types/domain'
import { NumberInput } from '../NumberInput'

type TransfersSectionProps = {
  hasConfig: boolean
  sourceInstruments: FinancialInstrument[]
  destinationInstruments: FinancialInstrument[]
  transfers: Transfer[]
  transferForm: TransferInput
  selectedSourceInstrumentId: number
  selectedDestinationInstrumentId: number
  editingTransferId: number | null
  isLoading: boolean
  message: string
  error: string
  onFormChange: (form: TransferInput) => void
  onTypeChange: (type: TransferType) => void
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onReset: () => void
  onReload: () => void
  onEdit: (transfer: Transfer) => void
  onDelete: (transferId: number) => void
}

const TRANSFER_TYPE_LABELS: Record<'inter_account' | 'other', string> = {
  inter_account: t('common.betweenMyAccounts'),
  other: t('common.otherTransaction'),
}

export function TransfersSection({
  hasConfig,
  sourceInstruments,
  destinationInstruments,
  transfers,
  transferForm,
  selectedSourceInstrumentId,
  selectedDestinationInstrumentId,
  editingTransferId,
  isLoading,
  message,
  error,
  onFormChange,
  onTypeChange,
  onSubmit,
  onReset,
  onReload,
  onEdit,
  onDelete,
}: TransfersSectionProps) {
  const [isFormOpen, setIsFormOpen] = useState(false)
  const visibleTransfers = transfers.filter(
    (transfer) => transfer.type === 'inter_account' || transfer.type === 'other',
  )

  return (
    <section className="card transfers">
      <header className="card__header transfers__header">
        <div>
          <h2 className="card__title">{t('navigation.transfers')}</h2>
          <p className="card__subtitle">
            {t('transfers.moveMoneyBetweenYourAccountsRecordCreditCard')}
          </p>
        </div>
        <ActionButton iconOnly className="button button--secondary" type="button" onClick={onReload} icon="refresh" label={t('common.refresh')} />
      </header>

      <div className="section-stack">
        <div className="section-toolbar">
          <ActionButton className="button button--primary" type="button" onClick={() => { onReset(); setIsFormOpen(true) }}
            icon="plus"
            label={t('common.newTransfer')}
          />
        </div>
        {isFormOpen || editingTransferId !== null ? (
          <FormModal title={editingTransferId === null ? t('common.newTransfer') : t('common.editTransfer')} onClose={() => { onReset(); setIsFormOpen(false) }} error={error} message={message}>
              <p className="mini-card__subtitle">
              {t('transfers.theAmountIsDeductedFromTheSourceAnd')}
            </p>
          <form className="form-grid" onSubmit={onSubmit}>
            <label className="form-grid__field" htmlFor="transferType">{t('field.type')}</label>
            <select
              id="transferType"
              className="form-grid__input"
              value={transferForm.type === 'other' ? 'other' : 'inter_account'}
              onChange={(event) => onTypeChange(event.target.value as 'inter_account' | 'other')}
            >
              <option value="inter_account">{t('common.betweenMyAccounts')}</option>
              <option value="other">{t('common.otherTransaction')}</option>
            </select>

            <label className="form-grid__field" htmlFor="transferSource">{t('common.sourceAccount')}</label>
            <select
              id="transferSource"
              className="form-grid__input"
              value={selectedSourceInstrumentId}
              onChange={(event) => onFormChange({
                ...transferForm,
                sourceInstrumentId: Number(event.target.value),
                destinationInstrumentId: 0,
              })}
              required
            >
              <option value={0}>{t('common.selectAnAccount')}</option>
              {sourceInstruments.map((instrument) => (
                <option key={instrument.id} value={instrument.id}>
                  {instrument.name} · {formatCurrency(instrument.currentAmount)}
                </option>
              ))}
            </select>

            <label className="form-grid__field" htmlFor="transferDestination">{t('common.destinationAccount')}</label>
            <select
              id="transferDestination"
              className="form-grid__input"
              value={selectedDestinationInstrumentId}
              onChange={(event) => onFormChange({
                ...transferForm,
                destinationInstrumentId: Number(event.target.value),
              })}
              required
            >
              <option value={0}>{t('common.selectAnAccount')}</option>
              {destinationInstruments.map((instrument) => (
                <option key={instrument.id} value={instrument.id}>
                  {instrument.name}
                </option>
              ))}
            </select>

            <label className="form-grid__field" htmlFor="transferAmount">{t('field.amount')}</label>
            <NumberInput
              id="transferAmount"
              className="form-grid__input"
              min={0.01}
              step="0.01"
              value={transferForm.amount}
              emptyValue={0}
              onValueChange={(amount) => onFormChange({
                ...transferForm,
                amount,
              })}
              required
            />

            <label className="form-grid__field" htmlFor="transferDate">{t('common.date')}</label>
            <input
              id="transferDate"
              className="form-grid__input"
              type="date"
              value={transferForm.transferDate}
              onChange={(event) => onFormChange({
                ...transferForm,
                transferDate: event.target.value,
              })}
              required
            />

            <label className="form-grid__field" htmlFor="transferDescription">{t('field.description')}</label>
            <input
              id="transferDescription"
              className="form-grid__input"
              value={transferForm.description}
              maxLength={255}
              onChange={(event) => onFormChange({
                ...transferForm,
                description: event.target.value,
              })}
              placeholder={t('common.savingsEmergencyFund')}
            />

            <label className="form-grid__field" htmlFor="transferNotes">{t('field.notes')}</label>
            <textarea
              id="transferNotes"
              className="form-grid__input"
              value={transferForm.notes}
              maxLength={2000}
              rows={3}
              onChange={(event) => onFormChange({
                ...transferForm,
                notes: event.target.value,
              })}
            />

            <div className="form-grid__actions">
              <ActionButton className="button button--primary" type="submit" disabled={!hasConfig}
                icon={editingTransferId === null ? 'plus' : 'save'}
                label={editingTransferId === null ? t('common.recordTransfer') : t('common.saveChanges')}
              />
              <ActionButton iconOnly className="button button--secondary" type="button" onClick={onReset}
                icon={editingTransferId === null ? 'reset' : 'close'}
                label={editingTransferId === null ? t('common.clear') : t('common.cancel')}
              />
            </div>
          </form>
          </FormModal>
        ) : null}

          {error ? <p className="message message--error">{error}</p> : null}
          {message ? <p className="message message--success">{message}</p> : null}

        <article className="mini-card">
          <header className="mini-card__header">
            <h3 className="mini-card__title">{t('common.history')}</h3>
            <p className="mini-card__subtitle">
              {t('transfers.editingOrDeletingReversesThePreviousTransactionFirst')}
            </p>
          </header>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('common.date')}</th>
                  <th>{t('common.transaction')}</th>
                  <th>{t('field.description')}</th>
                  <th>{t('field.amount')}</th>
                  <th>{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? <tr><td colSpan={5}>{t('common.loadingTransfers')}</td></tr> : null}
                {!isLoading && visibleTransfers.length === 0
                  ? <tr><td colSpan={5}>{t('common.noTransfersBetweenAccountsYet')}</td></tr>
                  : null}
                {!isLoading ? visibleTransfers.map((transfer) => (
                  <tr key={transfer.id}>
                    <td>{formatIsoDate(transfer.transferDate)}</td>
                    <td>
                      <strong>{transfer.sourceInstrumentName ?? '-'}</strong>
                      <span className="transfers__route">{t('common.to2')}{' '}{transfer.destinationInstrumentName ?? '-'}</span>
                    </td>
                    <td>
                      {transfer.description ?? t('common.noDescription')}
                      <span className="transfers__type">
                        {TRANSFER_TYPE_LABELS[transfer.type as 'inter_account' | 'other']}
                      </span>
                    </td>
                    <td className="table__amount">{formatCurrency(transfer.amount)}</td>
                    <td>
                      <div className="table__actions">
                        <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onEdit(transfer)}
                          icon="edit"
                          label={t('common.edit')}
                        />
                        <ActionButton iconOnly className="button button--danger" type="button" onClick={() => onDelete(transfer.id)}
                          icon="trash"
                          label={t('common.delete')}
                        />
                      </div>
                    </td>
                  </tr>
                )) : null}
              </tbody>
            </table>
          </div>
        </article>
      </div>
    </section>
  )
}
