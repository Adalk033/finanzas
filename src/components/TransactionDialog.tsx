import { useRef, useState, type SyntheticEvent } from 'react'
import type { useTransactionsController } from '../hooks/useTransactionsController'
import { t } from '../i18n/catalog'
import type { Category, FinancialInstrument, TransactionType } from '../types/domain'
import { ActionButton } from './ActionButton'
import { FormModal } from './FormModal'
import { NumberInput } from './NumberInput'

type TransactionDialogProps = {
  controller: ReturnType<typeof useTransactionsController>
  instruments: FinancialInstrument[]
  categories: Category[]
  onSaved: (another: boolean) => void
}

export function TransactionDialog({ controller, instruments, categories, onSaved }: TransactionDialogProps) {
  const {
    editingTransactionId, transactionForm, transactionError, transactionMessage, excludeFromBalance,
    selectedTransactionInstrumentId, selectedTransactionCategoryId, selectedTransactionInstrument,
    transactionSubcategoryOptions, setTransactionForm: onTransactionFormChange,
    handleTransactionTypeChange: onTransactionTypeChange, setExcludeFromBalance: onExcludeFromBalanceChange,
  } = controller
  const hasInstruments = instruments.some((item) => item.isActive)
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)

  const cancel = () => {
    if (!inFlight.current) controller.closeTransaction()
  }

  const submit = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (inFlight.current) return
    const form = event.currentTarget
    const another = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'saveAnother'
    inFlight.current = true
    setSaving(true)
    try {
      if (await controller.handleTransactionSubmit(another)) {
        onSaved(another)
        if (another) requestAnimationFrame(() => form.querySelector<HTMLInputElement>('#transactionAmount')?.focus())
      }
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return (
    <FormModal title={editingTransactionId === null ? t('common.newTransaction') : t('common.editTransaction')} onClose={cancel} error={transactionError} message={transactionMessage}>
      {!hasInstruments && <p className="message message--info">{t('transactions.needInstrument')}</p>}

      <div className="section-panel">
        <form className="transaction-form" onSubmit={submit} aria-busy={saving}>
          <fieldset className="transaction-form__group" disabled={saving}>
            <legend className="transaction-form__legend">{t('common.transactionDetails')}</legend>
            <div className="transaction-form__fields">
              <div className="transaction-form__field transaction-form__field--amount">
                <label className="transaction-form__label" htmlFor="transactionAmount">
                  {t('field.amount')}{' '}<span className="transaction-form__required" aria-hidden="true">*</span>
                </label>
                <NumberInput
                  id="transactionAmount"
                  onFocus={(event) => event.target.select()}
                  className="form-grid__input"
                  inputMode="decimal"
                  min={0.01}
                  step="0.01"
                  value={transactionForm.amount}
                  emptyValue={0}
                  onValueChange={(amount) => onTransactionFormChange({ ...transactionForm, amount })}
                  required
                />
              </div>

              <div className="transaction-form__field">
                <label className="transaction-form__label" htmlFor="transactionInstrument">
                  {t('field.instrument')}{' '}<span className="transaction-form__required" aria-hidden="true">*</span>
                </label>
                <select
                  id="transactionInstrument"
                  className="form-grid__input"
                  value={selectedTransactionInstrumentId}
                  onChange={(event) => {
                    const instrumentId = Number(event.target.value)
                    const instrument = instruments.find((item) => item.id === instrumentId)
                    const supportsMsi = instrument?.type === 'credit_card'
                    onExcludeFromBalanceChange(false)
                    onTransactionFormChange({
                      ...transactionForm,
                      instrumentId,
                      currencyId: instrument?.currencyId ?? transactionForm.currencyId,
                      isMsi: supportsMsi && transactionForm.isMsi,
                      msiMonths: supportsMsi ? transactionForm.msiMonths : null,
                    })
                  }}
                  required
                >
                  <option disabled value={0}>{t('common.selectAnInstrument')}</option>
                  {instruments.filter((instrument) => instrument.isActive).map((instrument) => (
                    <option key={instrument.id} value={instrument.id}>{instrument.name}</option>
                  ))}
                </select>
              </div>

              <div className="transaction-form__field">
                <label className="transaction-form__label" htmlFor="transactionType">{t('field.type')}</label>
                <select
                  id="transactionType"
                  className="form-grid__input"
                  value={transactionForm.type}
                  onChange={(event) => onTransactionTypeChange(event.target.value as TransactionType)}
                >
                  <option value="expense">{t('common.expense')}</option>
                  <option value="income">{t('common.income')}</option>
                </select>
              </div>

              <div className="transaction-form__field">
                <label className="transaction-form__label" htmlFor="transactionDate">
                  {t('common.date')}{' '}<span className="transaction-form__required" aria-hidden="true">*</span>
                </label>
                <input
                  id="transactionDate"
                  className="form-grid__input"
                  type="date"
                  value={transactionForm.transactionDate}
                  onChange={(event) => onTransactionFormChange({ ...transactionForm, transactionDate: event.target.value })}
                  required
                />
              </div>
            </div>
          </fieldset>

          <fieldset className="transaction-form__group" disabled={saving}>
            <legend className="transaction-form__legend">{t('common.classificationAndDetails')}</legend>
            <div className="transaction-form__fields">
              <div className="transaction-form__field">
                <label className="transaction-form__label" htmlFor="transactionCategory">{t('common.category')}</label>
                <select
                  id="transactionCategory"
                  className="form-grid__input"
                  value={selectedTransactionCategoryId ?? ''}
                  onChange={(event) => {
                    const nextCategoryId = event.target.value ? Number(event.target.value) : null
                    onTransactionFormChange({ ...transactionForm, categoryId: nextCategoryId, subcategoryId: null })
                  }}
                >
                  <option value="">{t('common.noCategory')}</option>
                  {categories.filter((category) => (
                    category.isActive
                    && (category.type === transactionForm.type || category.type === 'both')
                  )).map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </select>
              </div>

              <div className="transaction-form__field">
                <label className="transaction-form__label" htmlFor="transactionSubcategory">{t('common.subcategory')}</label>
                <select
                  id="transactionSubcategory"
                  className="form-grid__input"
                  value={transactionForm.subcategoryId ?? ''}
                  onChange={(event) => {
                    const nextSubcategoryId = event.target.value ? Number(event.target.value) : null
                    onTransactionFormChange({ ...transactionForm, subcategoryId: nextSubcategoryId })
                  }}
                  disabled={transactionSubcategoryOptions.length === 0}
                >
                  <option value="">{t('common.noSubcategory')}</option>
                  {transactionSubcategoryOptions.filter((subcategory) => subcategory.isActive).map((subcategory) => (
                    <option key={subcategory.id} value={subcategory.id}>{subcategory.name}</option>
                  ))}
                </select>
              </div>

              <div className="transaction-form__field transaction-form__field--wide">
                <label className="transaction-form__label" htmlFor="transactionDescription">{t('common.description')}</label>
                <input
                  id="transactionDescription"
                  className="form-grid__input"
                  type="text"
                  value={transactionForm.description}
                  onChange={(event) => onTransactionFormChange({ ...transactionForm, description: event.target.value })}
                  placeholder={t('common.groceriesPayrollEtc')}
                />
              </div>

              <div className="transaction-form__field transaction-form__field--wide">
                <label className="transaction-form__label" htmlFor="transactionNotes">{t('field.notes')}</label>
                <textarea
                  id="transactionNotes"
                  className="form-grid__input"
                  value={transactionForm.notes}
                  onChange={(event) => onTransactionFormChange({ ...transactionForm, notes: event.target.value })}
                  placeholder={t('common.optional')}
                  rows={3}
                />
              </div>
            </div>
          </fieldset>

          {transactionForm.type === 'expense' && selectedTransactionInstrument?.type === 'credit_card' ? (
            <fieldset className="transaction-form__group" disabled={saving}>
              <legend className="transaction-form__legend">{t('common.cardOptions')}</legend>
              <div className="transaction-form__fields">
                <label className="transaction-form__checkbox" htmlFor="excludeFromBalance">
                  <input
                    id="excludeFromBalance"
                    type="checkbox"
                    checked={excludeFromBalance}
                    onChange={(event) => onExcludeFromBalanceChange(event.target.checked)}
                  />
                  <span>
                    <strong>{t('common.doNotAffectCurrentBalance')}</strong>
                    <small>{t('transactions.useThisOnlyForAHistoricalExpenseAlready')}</small>
                  </span>
                </label>

                <div className="transaction-form__field">
                  <label className="transaction-form__label" htmlFor="transactionIsMsi">{t('transactions.isThisAnInterestFreeInstallmentPurchase')}</label>
                  <select
                    id="transactionIsMsi"
                    className="form-grid__input"
                    value={transactionForm.isMsi ? 'yes' : 'no'}
                    onChange={(event) => {
                      const enabled = event.target.value === 'yes'
                      onTransactionFormChange({
                        ...transactionForm,
                        isMsi: enabled,
                        msiMonths: enabled ? (transactionForm.msiMonths ?? 2) : null,
                      })
                    }}
                  >
                    <option value="no">{t('common.no')}</option>
                    <option value="yes">{t('common.yes')}</option>
                  </select>
                </div>

                {transactionForm.isMsi ? (
                  <div className="transaction-form__field">
                    <label className="transaction-form__label" htmlFor="transactionMsiMonths">{t('creditCards.interestFreeTermMonthsAtLeast2')}</label>
                    <NumberInput
                      id="transactionMsiMonths"
                      className="form-grid__input"
                      min={2}
                      step={1}
                      value={transactionForm.msiMonths}
                      emptyValue={null}
                      onValueChange={(msiMonths) => onTransactionFormChange({ ...transactionForm, msiMonths })}
                      required
                    />
                  </div>
                ) : null}
              </div>
            </fieldset>
          ) : null}

          <div className="transaction-form__actions">
            <ActionButton className="button button--primary" type="submit" disabled={saving || !hasInstruments}
              icon="save"
              label={editingTransactionId === null ? t('common.createTransaction') : t('common.saveChanges')}
            />
            {editingTransactionId === null ? (
              <>
                <ActionButton type="submit" name="saveAnother" icon="plus" disabled={saving || !hasInstruments}
                  label={t('transactions.saveAnother')} />
                <ActionButton iconOnly disabled={saving} onClick={() => controller.resetTransactionForm()} icon="reset" label={t('common.clear')} />
              </>
            ) : null}
            <ActionButton iconOnly className="button button--secondary" type="button" onClick={cancel} disabled={saving}
              icon="close"
              label={editingTransactionId === null ? t('common.cancel') : t('common.cancelEditing')}
            />
          </div>
        </form>
      </div>
    </FormModal>
  )
}
