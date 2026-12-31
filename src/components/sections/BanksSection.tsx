import { t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FormModal } from '../FormModal'
import { useState, type SyntheticEvent } from 'react'
import type { Bank, BankInput } from '../../types/domain'

type BanksSectionProps = {
  hasConfig: boolean
  editingBankId: number | null
  bankForm: BankInput
  isBanksLoading: boolean
  banks: Bank[]
  bankError: string
  bankMessage: string
  onBankFormChange: (nextForm: BankInput) => void
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onReset: () => void
  onReload: () => void
  onEdit: (bank: Bank) => void
  onDelete: (bankId: number) => void
}

export function BanksSection({
  hasConfig,
  editingBankId,
  bankForm,
  isBanksLoading,
  banks,
  bankError,
  bankMessage,
  onBankFormChange,
  onSubmit,
  onReset,
  onReload,
  onEdit,
  onDelete,
}: BanksSectionProps) {
  const [isFormOpen, setIsFormOpen] = useState(editingBankId !== null)
  const isFormVisible = isFormOpen || editingBankId !== null

  return (
    <section className="card">
      <header className="card__header">
        <h2 className="card__title">{t('navigation.banks')}</h2>
        <p className="card__subtitle">{t('common.addEditAndArchiveBanks')}</p>
      </header>

      <div className="section-toolbar">
        <ActionButton className="button button--primary" type="button" onClick={() => {
          if (editingBankId !== null) {
            onReset()
            setIsFormOpen(false)
            return
          }
          setIsFormOpen((value) => !value)
        }}
          icon={isFormVisible ? 'close' : 'plus'}
          label={isFormVisible ? t('common.hideForm') : t('common.newBank')}
        />
        <div className="section-toolbar__spacer" />
        <ActionButton iconOnly className="button button--secondary" type="button" disabled={!hasConfig} onClick={onReload} icon="refresh" label={t('common.reload')} />
      </div>

      {isFormVisible ? (
        <FormModal title={editingBankId === null ? t('common.newBank') : t('common.editBank')} onClose={() => { onReset(); setIsFormOpen(false) }} error={bankError} message={bankMessage}>
          <form className="form-grid" onSubmit={onSubmit}>
            <label className="form-grid__field" htmlFor="bankName">{t('common.bankName')}</label>
            <input
              id="bankName"
              className="form-grid__input"
              type="text"
              value={bankForm.name}
              onChange={(event) => onBankFormChange({ ...bankForm, name: event.target.value })}
              placeholder="BBVA"
              required
            />

            <label className="form-grid__field" htmlFor="bankShortName">{t('field.shortName')}</label>
            <input
              id="bankShortName"
              className="form-grid__input"
              type="text"
              value={bankForm.shortName}
              onChange={(event) => onBankFormChange({ ...bankForm, shortName: event.target.value })}
              placeholder="BBVA"
            />

            <div className="form-grid__actions">
              <ActionButton className="button button--primary" type="submit" disabled={!hasConfig}
                icon="save"
                label={editingBankId === null ? t('common.createBank') : t('common.saveChanges')}
              />
              <ActionButton iconOnly className="button button--secondary" type="button" onClick={onReset} icon="reset" label={t('common.clear')} />
            </div>
          </form>
        </FormModal>
      ) : null}

      {bankError ? <p className="message message--error">{bankError}</p> : null}
      {bankMessage ? <p className="message message--success">{bankMessage}</p> : null}

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('field.name')}</th>
              <th>{t('field.shortName')}</th>
              <th>{t('common.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {isBanksLoading ? (
              <tr>
                <td colSpan={3}>{t('common.loadingBanks')}</td>
              </tr>
            ) : null}
            {!isBanksLoading && banks.length === 0 ? (
              <tr>
                <td colSpan={3}>{t('common.noBanksRecorded')}</td>
              </tr>
            ) : null}
            {!isBanksLoading
              ? banks.map((bank) => (
                <tr key={bank.id}>
                  <td>{bank.name}</td>
                  <td>{bank.shortName ?? '-'}</td>
                  <td>
                    <div className="table__actions">
                      <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onEdit(bank)} icon="edit" label={t('common.edit')} />
                      <ActionButton iconOnly className="button button--danger" type="button" onClick={() => onDelete(bank.id)} icon="trash" label={t('common.delete')} />
                    </div>
                  </td>
                </tr>
              ))
              : null}
          </tbody>
        </table>
      </div>
    </section>
  )
}
