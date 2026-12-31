import { t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FormModal } from '../FormModal'
import { useState, type SyntheticEvent } from 'react'
import { formatCurrency, formatIsoDate } from '../../app/appHelpers'
import type {
  Category,
  FinancialInstrument,
  FixedExpense,
  FixedExpenseInput,
  FixedExpensePayment,
  FixedExpensePaymentInput,
} from '../../types/domain'
import { NumberInput } from '../NumberInput'

type FixedExpensesSectionProps = {
  hasConfig: boolean
  instruments: FinancialInstrument[]
  expenseCategoryOptions: Category[]
  selectedFixedExpenseCategory: Category | null
  fixedExpenses: FixedExpense[]
  fixedExpenseForm: FixedExpenseInput
  editingFixedExpenseId: number | null
  fixedExpensePayments: FixedExpensePayment[]
  selectedFixedExpenseId: number | null
  fixedExpensePaymentForm: FixedExpensePaymentInput
  isFixedExpensesLoading: boolean
  isFixedExpensePaymentsLoading: boolean
  fixedExpenseError: string
  fixedExpenseMessage: string
  onFixedExpenseFormChange: (nextForm: FixedExpenseInput) => void
  onFixedExpensePaymentFormChange: (nextForm: FixedExpensePaymentInput) => void
  onFixedExpenseSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onFixedExpensePaymentSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onResetFixedExpenseEditor: () => void
  onResetFixedExpensePaymentForm: () => void
  onReloadFixedExpenses: () => void
  onSelectFixedExpense: (fixedExpenseId: number | null) => void
  onEditFixedExpense: (expense: FixedExpense) => void
  onDeleteFixedExpense: (fixedExpenseId: number) => void
  onDeleteFixedExpensePayment: (fixedExpenseId: number, paymentId: number) => void
}

export function FixedExpensesSection({
  hasConfig,
  instruments,
  expenseCategoryOptions,
  selectedFixedExpenseCategory,
  fixedExpenses,
  fixedExpenseForm,
  editingFixedExpenseId,
  fixedExpensePayments,
  selectedFixedExpenseId,
  fixedExpensePaymentForm,
  isFixedExpensesLoading,
  isFixedExpensePaymentsLoading,
  fixedExpenseError,
  fixedExpenseMessage,
  onFixedExpenseFormChange,
  onFixedExpensePaymentFormChange,
  onFixedExpenseSubmit,
  onFixedExpensePaymentSubmit,
  onResetFixedExpenseEditor,
  onResetFixedExpensePaymentForm,
  onReloadFixedExpenses,
  onSelectFixedExpense,
  onEditFixedExpense,
  onDeleteFixedExpense,
  onDeleteFixedExpensePayment,
}: FixedExpensesSectionProps) {
  const [isExpenseFormOpen, setIsExpenseFormOpen] = useState(editingFixedExpenseId !== null)
  const [isPaymentFormOpen, setIsPaymentFormOpen] = useState(selectedFixedExpenseId !== null)
  const isExpenseFormVisible = isExpenseFormOpen || editingFixedExpenseId !== null
  const isPaymentFormVisible = isPaymentFormOpen || selectedFixedExpenseId !== null

  return (
    <section className="card">
      <header className="card__header">
        <h2 className="card__title">{t('common.fixedExpenses')}</h2>
        <p className="card__subtitle">{t('fixedExpenses.manageRecurringExpensesAndPaymentsLinkedToEach')}</p>
      </header>

      <div className="section-stack">
        <div className="section-toolbar">
            <ActionButton className="button button--primary" type="button" onClick={() => {
              if (editingFixedExpenseId !== null) {
                onResetFixedExpenseEditor()
                setIsExpenseFormOpen(false)
                return
              }
              setIsExpenseFormOpen((value) => !value)
            }}
              icon={isExpenseFormVisible ? 'close' : 'plus'}
              label={isExpenseFormVisible ? t('common.hideForm') : t('common.newFixedExpense')}
            />
            <ActionButton className="button button--primary" type="button" onClick={() => {
              if (selectedFixedExpenseId !== null) {
                onResetFixedExpensePaymentForm()
                onSelectFixedExpense(null)
                setIsPaymentFormOpen(false)
                return
              }
              setIsPaymentFormOpen((value) => !value)
            }}
              icon={isPaymentFormVisible ? 'close' : 'plus'}
              label={isPaymentFormVisible ? t('common.hideForm') : t('common.newPayment')}
            />
            <div className="section-toolbar__spacer" />
            <ActionButton iconOnly className="button button--secondary" type="button" onClick={onReloadFixedExpenses} icon="refresh" label={t('common.reload')} />
          </div>

          {isExpenseFormVisible ? (
            <FormModal title={editingFixedExpenseId === null ? t('common.newFixedExpense') : t('common.editFixedExpense')} onClose={() => { onResetFixedExpenseEditor(); setIsExpenseFormOpen(false) }} error={fixedExpenseError} message={fixedExpenseMessage}>
              <p className="mini-card__subtitle">{t('fixedExpenses.rentElectricityWaterInternetAndOtherCommitments')}</p>
              <form className="form-grid" onSubmit={onFixedExpenseSubmit}>
                <label className="form-grid__field" htmlFor="fixedExpenseName">{t('field.name')}</label>
                <input
                  id="fixedExpenseName"
                  className="form-grid__input"
                  type="text"
                  value={fixedExpenseForm.name}
                  onChange={(event) => onFixedExpenseFormChange({ ...fixedExpenseForm, name: event.target.value })}
                  placeholder={t('common.apartmentRent')}
                  required
                />

                <label className="form-grid__field" htmlFor="fixedExpenseAmount">{t('field.estimatedAmount')}</label>
                <NumberInput
                  id="fixedExpenseAmount"
                  className="form-grid__input"
                  min={0.01}
                  step="0.01"
                  value={fixedExpenseForm.estimatedAmount}
                  emptyValue={0}
                  onValueChange={(estimatedAmount) => onFixedExpenseFormChange({ ...fixedExpenseForm, estimatedAmount })}
                  required
                />

                <label className="form-grid__field" htmlFor="fixedExpenseInstrument">{t('common.instrumentOptional')}</label>
                <select
                  id="fixedExpenseInstrument"
                  className="form-grid__input"
                  value={fixedExpenseForm.instrumentId ?? ''}
                  onChange={(event) => {
                    const raw = event.target.value
                    onFixedExpenseFormChange({ ...fixedExpenseForm, instrumentId: raw ? Number(raw) : null })
                  }}
                >
                  <option value="">{t('common.noInstrument')}</option>
                  {instruments.filter((instrument) => instrument.isActive).map((instrument) => (
                    <option key={instrument.id} value={instrument.id}>{instrument.name}</option>
                  ))}
                </select>

                <label className="form-grid__field" htmlFor="fixedExpenseCategory">{t('field.category')}</label>
                <select
                  id="fixedExpenseCategory"
                  className="form-grid__input"
                  value={fixedExpenseForm.categoryId ?? ''}
                  onChange={(event) => {
                    const nextCategoryId = event.target.value ? Number(event.target.value) : null
                    onFixedExpenseFormChange({ ...fixedExpenseForm, categoryId: nextCategoryId, subcategoryId: null })
                  }}
                >
                  <option value="">{t('common.noCategory')}</option>
                  {expenseCategoryOptions.map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </select>

                <label className="form-grid__field" htmlFor="fixedExpenseSubcategory">{t('field.subcategory')}</label>
                <select
                  id="fixedExpenseSubcategory"
                  className="form-grid__input"
                  value={fixedExpenseForm.subcategoryId ?? ''}
                  onChange={(event) => {
                    const nextSubcategoryId = event.target.value ? Number(event.target.value) : null
                    onFixedExpenseFormChange({ ...fixedExpenseForm, subcategoryId: nextSubcategoryId })
                  }}
                  disabled={!selectedFixedExpenseCategory}
                >
                  <option value="">{t('common.noSubcategory')}</option>
                  {(selectedFixedExpenseCategory?.subcategories ?? []).map((subcategory) => (
                    <option key={subcategory.id} value={subcategory.id}>{subcategory.name}</option>
                  ))}
                </select>

                <label className="form-grid__field" htmlFor="fixedExpenseIsVariable">{t('common.amountType')}</label>
                <select
                  id="fixedExpenseIsVariable"
                  className="form-grid__input"
                  value={fixedExpenseForm.isVariable ? 'yes' : 'no'}
                  onChange={(event) => onFixedExpenseFormChange({ ...fixedExpenseForm, isVariable: event.target.value === 'yes' })}
                >
                  <option value="no">{t('common.fixed')}</option>
                  <option value="yes">{t('common.variable')}</option>
                </select>

                <label className="form-grid__field" htmlFor="fixedExpensePaymentDay">{t('field.paymentDay')}</label>
                <NumberInput
                  id="fixedExpensePaymentDay"
                  className="form-grid__input"
                  min={1}
                  max={31}
                  value={fixedExpenseForm.paymentDay ?? 1}
                  emptyValue={0}
                  onValueChange={(paymentDay) => onFixedExpenseFormChange({ ...fixedExpenseForm, paymentDay })}
                />

                <label className="form-grid__field" htmlFor="fixedExpenseNotes">{t('field.notes')}</label>
                <input
                  id="fixedExpenseNotes"
                  className="form-grid__input"
                  type="text"
                  value={fixedExpenseForm.notes}
                  onChange={(event) => onFixedExpenseFormChange({ ...fixedExpenseForm, notes: event.target.value })}
                  placeholder={t('common.optional')}
                />

                <div className="form-grid__actions">
                  <ActionButton className="button button--primary" type="submit" disabled={!hasConfig}
                    icon="save"
                    label={editingFixedExpenseId === null ? t('common.createFixedExpense') : t('common.saveChanges')}
                  />
                  <ActionButton iconOnly className="button button--secondary" type="button" onClick={onResetFixedExpenseEditor} icon="reset" label={t('common.clear')} />
                </div>
              </form>
            </FormModal>
          ) : null}

          {isPaymentFormVisible ? (
            <FormModal title={t('common.recordAFixedExpensePayment')} onClose={() => { onResetFixedExpensePaymentForm(); onSelectFixedExpense(null); setIsPaymentFormOpen(false) }} error={fixedExpenseError} message={fixedExpenseMessage}>
              <p className="mini-card__subtitle">{t('fixedExpenses.youCanRecordMultiplePaymentsForTheSame')}</p>
              <form className="form-grid" onSubmit={onFixedExpensePaymentSubmit}>
                <label className="form-grid__field" htmlFor="fixedExpenseSelected">{t('common.fixedExpense')}</label>
                <select
                  id="fixedExpenseSelected"
                  className="form-grid__input"
                  value={selectedFixedExpenseId ?? ''}
                  onChange={(event) => {
                    const nextId = event.target.value ? Number(event.target.value) : null
                    onSelectFixedExpense(nextId)
                  }}
                >
                  <option value="">{t('common.selectAFixedExpense')}</option>
                  {fixedExpenses.map((expense) => (
                    <option key={expense.id} value={expense.id}>{expense.name}</option>
                  ))}
                </select>

                <label className="form-grid__field" htmlFor="fixedExpensePaymentAmount">{t('common.amountPaid')}</label>
                <NumberInput
                  id="fixedExpensePaymentAmount"
                  className="form-grid__input"
                  min={0.01}
                  step="0.01"
                  value={fixedExpensePaymentForm.amount}
                  emptyValue={0}
                  onValueChange={(amount) => onFixedExpensePaymentFormChange({ ...fixedExpensePaymentForm, amount })}
                  required
                />

                <label className="form-grid__field" htmlFor="fixedExpensePaymentMonth">{t('field.month')}</label>
                <NumberInput
                  id="fixedExpensePaymentMonth"
                  className="form-grid__input"
                  min={1}
                  max={12}
                  value={fixedExpensePaymentForm.periodMonth}
                  emptyValue={0}
                  onValueChange={(periodMonth) => onFixedExpensePaymentFormChange({ ...fixedExpensePaymentForm, periodMonth })}
                  required
                />

                <label className="form-grid__field" htmlFor="fixedExpensePaymentYear">{t('field.year')}</label>
                <NumberInput
                  id="fixedExpensePaymentYear"
                  className="form-grid__input"
                  min={2000}
                  max={2200}
                  value={fixedExpensePaymentForm.periodYear}
                  emptyValue={0}
                  onValueChange={(periodYear) => onFixedExpensePaymentFormChange({ ...fixedExpensePaymentForm, periodYear })}
                  required
                />

                <label className="form-grid__field" htmlFor="fixedExpensePaymentDate">{t('field.paymentDate')}</label>
                <input
                  id="fixedExpensePaymentDate"
                  className="form-grid__input"
                  type="date"
                  value={fixedExpensePaymentForm.paymentDate}
                  onChange={(event) => onFixedExpensePaymentFormChange({ ...fixedExpensePaymentForm, paymentDate: event.target.value })}
                />

                <label className="form-grid__field" htmlFor="fixedExpensePaymentNotes">{t('field.notes')}</label>
                <input
                  id="fixedExpensePaymentNotes"
                  className="form-grid__input"
                  type="text"
                  value={fixedExpensePaymentForm.notes}
                  onChange={(event) => onFixedExpensePaymentFormChange({ ...fixedExpensePaymentForm, notes: event.target.value })}
                  placeholder={t('common.optional')}
                />

                <div className="form-grid__actions">
                  <ActionButton className="button button--primary" type="submit" disabled={!selectedFixedExpenseId}
                    icon="payment"
                    label={t('common.recordPayment')}
                  />
                  <ActionButton iconOnly className="button button--secondary" type="button" onClick={onResetFixedExpensePaymentForm}
                    icon="reset"
                    label={t('common.clear')}
                  />
                </div>
              </form>
            </FormModal>
          ) : null}
      </div>

      {fixedExpenseError ? <p className="message message--error">{fixedExpenseError}</p> : null}
      {fixedExpenseMessage ? <p className="message message--success">{fixedExpenseMessage}</p> : null}

      <div className="category-list">
        <article className="category-card">
          <header className="category-card__header">
            <div>
              <h3 className="category-card__title">{t('common.fixedExpenseList')}</h3>
              <p className="category-card__meta">{t('fixedExpenses.rentUtilitiesAndMonthlyCommitments')}</p>
            </div>
          </header>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('field.name')}</th>
                  <th>{t('field.instrument')}</th>
                  <th>{t('field.estimatedAmount')}</th>
                  <th>{t('common.variable')}</th>
                  <th>{t('field.paymentDay')}</th>
                  <th>{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody>
                {isFixedExpensesLoading ? (
                  <tr>
                  <td colSpan={6}>{t('common.loadingFixedExpenses')}</td>
                  </tr>
                ) : null}

                {!isFixedExpensesLoading && fixedExpenses.length === 0 ? (
                  <tr>
                  <td colSpan={6}>{t('common.noFixedExpensesRecorded')}</td>
                  </tr>
                ) : null}

                {!isFixedExpensesLoading
                  ? fixedExpenses.map((expense) => (
                    <tr key={expense.id}>
                      <td>{expense.name}</td>
                      <td>{expense.instrumentName ?? t('common.noInstrument')}</td>
                      <td>{formatCurrency(expense.estimatedAmount)}</td>
                      <td>{expense.isVariable ? t('common.yes') : t('common.no')}</td>
                      <td>{expense.paymentDay ?? '-'}</td>
                      <td>
                        <div className="table__actions">
                          <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onEditFixedExpense(expense)}
                            icon="edit"
                            label={t('common.edit')}
                          />
                          <ActionButton iconOnly className="button button--danger" type="button" onClick={() => onDeleteFixedExpense(expense.id)}
                            icon="trash"
                            label={t('common.delete')}
                          />
                        </div>
                      </td>
                    </tr>
                  ))
                  : null}
              </tbody>
            </table>
          </div>
        </article>

        <article className="category-card">
            <header className="category-card__header">
              <div>
                <h3 className="category-card__title">{t('common.paymentHistory')}</h3>
                <p className="category-card__meta">{t('fixedExpenses.recordedPaymentsForAllFixedExpenses')}</p>
              </div>
            </header>

            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('common.fixedExpense')}</th>
                    <th>{t('common.period')}</th>
                    <th>{t('field.amount')}</th>
                    <th>{t('common.paymentDate')}</th>
                    <th>{t('common.status')}</th>
                    <th>{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {isFixedExpensePaymentsLoading ? (
                    <tr>
                      <td colSpan={6}>{t('common.loadingPaymentHistory')}</td>
                    </tr>
                  ) : null}

                  {!isFixedExpensePaymentsLoading && fixedExpensePayments.length === 0 ? (
                    <tr>
                      <td colSpan={6}>{t('common.noPaymentsRecorded')}</td>
                    </tr>
                  ) : null}

                  {!isFixedExpensePaymentsLoading
                    ? fixedExpensePayments.map((payment) => (
                      <tr key={payment.id}>
                        <td>{payment.fixedExpenseName ?? t('common.deletedFixedExpense')}</td>
                        <td>{`${payment.periodMonth}/${payment.periodYear}`}</td>
                        <td>{formatCurrency(payment.amount)}</td>
                        <td>{formatIsoDate(payment.paymentDate)}</td>
                        <td>{payment.isPaid ? t('field.paid') : t('common.pending')}</td>
                        <td>
                          <div className="table__actions">
                            <ActionButton iconOnly className="button button--danger" type="button" onClick={() => onDeleteFixedExpensePayment(payment.fixedExpenseId, payment.id)}
                              icon="trash"
                              label={t('common.delete')}
                            />
                          </div>
                        </td>
                      </tr>
                    ))
                    : null}
                </tbody>
              </table>
            </div>
        </article>
      </div>
    </section>
  )
}
