import { getLocale, t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FormModal } from '../FormModal'
import { useState, type SyntheticEvent } from 'react'
import { formatCurrency, formatIsoDate } from '../../app/appHelpers'
import type {
  Category,
  CreditCardStatement,
  CreditCardStatementUpdateInput,
  FinancialInstrument,
  ReconciliationInput,
  Transaction,
  TransactionInput,
  Transfer,
  TransferInput,
} from '../../types/domain'
import { NumberInput } from '../NumberInput'

type CardTab = 'summary' | 'movements' | 'msi' | 'statements'
type ActionPanel = 'purchase' | 'payment' | 'reconciliation' | null

const utilizationFormatter = new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 2 })

function formatCreditUtilization(value: number | null): string {
  return value === null ? t('common.noLimitSet') : t('creditCards.used', { p0: utilizationFormatter.format(value) })
}

type CreditCardsSectionProps = {
  hasConfig: boolean
  creditCardInstruments: FinancialInstrument[]
  paymentSourceInstruments: FinancialInstrument[]
  selectedCardId: number
  selectedCard: FinancialInstrument | null
  currentStatement: CreditCardStatement | null
  selectedCardStatements: CreditCardStatement[]
  selectedCardPayments: Transfer[]
  cardMovements: Transaction[]
  activeMsiPurchases: Transaction[]
  purchaseForm: TransactionInput
  purchaseCategoryOptions: Category[]
  purchaseSubcategoryOptions: Category['subcategories']
  cardPaymentForm: TransferInput
  selectedPaymentSourceId: number
  editingStatementId: number | null
  statementUpdateForm: CreditCardStatementUpdateInput
  selectedStatementDetail: CreditCardStatement | null
  statementMovements: Transaction[]
  isStatementsLoading: boolean
  isCardMovementsLoading: boolean
  isStatementMovementsLoading: boolean
  actionMessage: string
  actionError: string
  statementMessage: string
  statementError: string
  onSelectCard: (cardId: number) => void
  onPurchaseFormChange: (form: TransactionInput) => void
  onPurchaseSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onResetPurchase: () => void
  onPaymentFormChange: (form: TransferInput) => void
  onSetPaymentAmount: (amount: number | null) => void
  onPaymentSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onResetPayment: () => void
  onReconcile: (payload: ReconciliationInput) => Promise<boolean>
  onStatementUpdateFormChange: (form: CreditCardStatementUpdateInput) => void
  onLoadStatementMovements: (statement: CreditCardStatement) => void
  onStartStatementEdit: (statement: CreditCardStatement) => void
  onSaveStatementUpdate: () => void
  onCancelStatementUpdate: () => void
  onReload: () => void
  onDeletePayment: (transferId: number) => void
}

function getStatementStatus(statement: CreditCardStatement | null): {
  label: string
  modifier: string
} {
  if (!statement) return { label: t('common.noPendingStatement'), modifier: 'neutral' }
  if (statement.isPaid || statement.outstandingAmount === 0) {
    return { label: t('field.paid'), modifier: 'success' }
  }
  const now = new Date()
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
  if (statement.paymentDueDate < today) return { label: t('common.overdue'), modifier: 'error' }
  return { label: t('common.pending'), modifier: 'warning' }
}

function MovementTable({
  movements,
  isLoading,
  emptyMessage,
}: {
  movements: Transaction[]
  isLoading: boolean
  emptyMessage: string
}) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>{t('common.date')}</th>
            <th>{t('field.description')}</th>
            <th>{t('field.category')}</th>
            <th>{t('common.plan')}</th>
            <th>{t('field.amount')}</th>
          </tr>
        </thead>
        <tbody>
          {isLoading ? <tr><td colSpan={5}>{t('common.loadingTransactions')}</td></tr> : null}
          {!isLoading && movements.length === 0 ? <tr><td colSpan={5}>{emptyMessage}</td></tr> : null}
          {!isLoading ? movements.map((movement) => (
            <tr key={movement.id}>
              <td>{formatIsoDate(movement.transactionDate)}</td>
              <td>{movement.description ?? t('common.noDescription')}</td>
              <td>
                {movement.categoryName ?? t('common.noCategory')}
                {movement.subcategoryName ? ` / ${movement.subcategoryName}` : ''}
              </td>
              <td>{movement.isMsi ? t('creditCards.monthsInterestFree', { msiMonths: movement.msiMonths ?? '-' }) : t('common.oneTimePayment')}</td>
              <td className="table__amount">{formatCurrency(movement.amount)}</td>
            </tr>
          )) : null}
        </tbody>
      </table>
    </div>
  )
}

export function CreditCardsSection({
  hasConfig,
  creditCardInstruments,
  paymentSourceInstruments,
  selectedCardId,
  selectedCard,
  currentStatement,
  selectedCardStatements,
  selectedCardPayments,
  cardMovements,
  activeMsiPurchases,
  purchaseForm,
  purchaseCategoryOptions,
  purchaseSubcategoryOptions,
  cardPaymentForm,
  selectedPaymentSourceId,
  editingStatementId,
  statementUpdateForm,
  selectedStatementDetail,
  statementMovements,
  isStatementsLoading,
  isCardMovementsLoading,
  isStatementMovementsLoading,
  actionMessage,
  actionError,
  statementMessage,
  statementError,
  onSelectCard,
  onPurchaseFormChange,
  onPurchaseSubmit,
  onResetPurchase,
  onPaymentFormChange,
  onSetPaymentAmount,
  onPaymentSubmit,
  onResetPayment,
  onReconcile,
  onStatementUpdateFormChange,
  onLoadStatementMovements,
  onStartStatementEdit,
  onSaveStatementUpdate,
  onCancelStatementUpdate,
  onReload,
  onDeletePayment,
}: CreditCardsSectionProps) {
  const [activeTab, setActiveTab] = useState<CardTab>('summary')
  const [actionPanel, setActionPanel] = useState<ActionPanel>(null)
  const [reconciliationBalance, setReconciliationBalance] = useState('')
  const [reconciliationDate, setReconciliationDate] = useState(todayIso)
  const [reconciliationNotes, setReconciliationNotes] = useState(t('common.manualReconciliation'))
  const statementStatus = getStatementStatus(currentStatement)

  const handleActionToggle = (nextPanel: Exclude<ActionPanel, null>): void => {
    setActionPanel((current) => current === nextPanel ? null : nextPanel)
  }

  const startReconciliation = (): void => {
    if (selectedCard === null) return
    setReconciliationBalance(String(selectedCard.currentBalance ?? 0))
    setReconciliationDate(todayIso())
    setReconciliationNotes(t('common.manualReconciliation'))
    setActionPanel('reconciliation')
  }

  const submitReconciliation = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const actualBalance = Number(reconciliationBalance)
    if (!Number.isFinite(actualBalance) || actualBalance < 0) return
    const didReconcile = await onReconcile({
      actualBalance,
      reconciliationDate,
      notes: reconciliationNotes,
    })
    if (didReconcile) {
      setActionPanel(null)
    }
  }

  return (
    <section className="card credit-cards">
      <header className="card__header credit-cards__header">
        <div>
          <h2 className="card__title">{t('navigation.creditCards')}</h2>
          <p className="card__subtitle">{t('creditCards.reviewWhatYouOweRecordPurchasesAndPay')}</p>
        </div>
        <ActionButton iconOnly className="button button--secondary" type="button" onClick={onReload} icon="refresh" label={t('common.refresh')} />
      </header>

      {creditCardInstruments.length === 0 ? (
        <div className="credit-cards__empty">
          <h3>{t('common.youHaveNoCreditCardsYet')}</h3>
          <p>{t('creditCards.createACreditCardInInstrumentsToGet')}</p>
        </div>
      ) : (
        <>
          <div className="credit-card-picker" aria-label={t('common.selectACard')}>
            {creditCardInstruments.map((card) => (
              <button
                key={card.id}
                className={`credit-card-picker__item ${card.id === selectedCardId ? 'credit-card-picker__item--active' : ''}`}
                type="button"
                onClick={() => {
                  onSelectCard(card.id)
                  setActiveTab('summary')
                  setActionPanel(null)
                }}
              >
                <span className="credit-card-picker__bank">{card.bankName ?? t('common.card')}</span>
                <strong>{card.name}</strong>
                <span>•••• {card.lastFour ?? '----'}</span>
                <span className="credit-card-picker__utilization">
                  {formatCreditUtilization(card.creditUtilization)}
                </span>
              </button>
            ))}
          </div>

          {selectedCard ? (
            <>
              <article className="credit-card-overview">
                <div className="credit-card-overview__identity">
                  <span>{selectedCard.bankName ?? t('common.creditCard')}</span>
                  <h3>{selectedCard.name}</h3>
                  <p>{t('common.endingIn')}{' '}{selectedCard.lastFour ?? t('common.notRecorded2')}</p>
                </div>

                <div className="credit-card-overview__metrics">
                  <div>
                    <span>{t('field.currentBalance')}</span>
                    <strong>{formatCurrency(selectedCard.currentBalance)}</strong>
                  </div>
                  <div>
                    <span>{t('common.available')}</span>
                    <strong className="credit-cards__positive">{formatCurrency(selectedCard.availableCredit)}</strong>
                  </div>
                  <div>
                    <span>{t('common.limit')}</span>
                    <strong>{formatCurrency(selectedCard.creditLimit)}</strong>
                    <small>{formatCreditUtilization(selectedCard.creditUtilization)}</small>
                  </div>
                  <div>
                    <span>{t('common.cycle')}</span>
                    <strong>{t('common.closingDay')}{' '}{selectedCard.cutOffDay ?? '-'}</strong>
                    <small>{t('common.paymentDay')}{' '}{selectedCard.paymentDueDay ?? '-'}</small>
                  </div>
                </div>

                <div className="credit-card-overview__statement">
                  <span className={`status-pill status-pill--${statementStatus.modifier}`}>
                    {statementStatus.label}
                  </span>
                  <div>
                    <span>{t('common.outstandingStatement')}</span>
                    <strong>{formatCurrency(currentStatement?.outstandingAmount ?? 0)}</strong>
                  </div>
                  <div>
                    <span>{t('common.dueDate')}</span>
                    <strong>{formatIsoDate(currentStatement?.paymentDueDate)}</strong>
                  </div>
                </div>
              </article>

              <div className="credit-card-actions">
                <ActionButton
                  className="button button--primary"
                  type="button"
                  onClick={() => handleActionToggle('purchase')}
                  icon={actionPanel === 'purchase' ? 'close' : 'plus'}
                  label={actionPanel === 'purchase' ? t('common.closePurchaseForm') : t('common.recordPurchase')}
                />
                <ActionButton
                  className="button button--secondary"
                  type="button"
                  onClick={() => handleActionToggle('payment')}
                  icon={actionPanel === 'payment' ? 'close' : 'payment'}
                  label={actionPanel === 'payment' ? t('common.closePaymentForm') : t('common.payCard')}
                />
                <ActionButton
                  className="button button--secondary"
                  type="button"
                  disabled={!hasConfig}
                  onClick={() => {
                    if (actionPanel === 'reconciliation') {
                      setActionPanel(null)
                    } else {
                      startReconciliation()
                    }
                  }}
                  icon="balance"
                  label={actionPanel === 'reconciliation' ? t('common.closeReconciliation') : t('common.reconcileBalance')}
                />
              </div>

              {actionError ? <p className="message message--error">{actionError}</p> : null}
              {actionMessage ? <p className="message message--success">{actionMessage}</p> : null}

              {actionPanel === 'purchase' ? (
                <FormModal title={t('common.recordPurchase')} onClose={() => setActionPanel(null)} error={actionError} message={actionMessage}>
                  <header className="form-modal__intro">
                    <h3>{t('common.recordPurchase')}</h3>
                    <p>{t('creditCards.thePurchaseWillBeAppliedDirectlyToThe')}{' '}{selectedCard.name}.</p>
                  </header>
                  <form className="form-grid credit-card-form-panel__form" onSubmit={onPurchaseSubmit}>
                    <label className="form-grid__field" htmlFor="cardPurchaseDescription">{t('field.description')}</label>
                    <input
                      id="cardPurchaseDescription"
                      className="form-grid__input"
                      value={purchaseForm.description}
                      maxLength={255}
                      onChange={(event) => onPurchaseFormChange({ ...purchaseForm, description: event.target.value })}
                      placeholder={t('creditCards.groceriesRestaurantOnlinePurchase')}
                      required
                    />

                    <label className="form-grid__field" htmlFor="cardPurchaseAmount">{t('field.amount')}</label>
                    <NumberInput
                      id="cardPurchaseAmount"
                      className="form-grid__input"
                      min={0.01}
                      step="0.01"
                      value={purchaseForm.amount}
                      emptyValue={0}
                      onValueChange={(amount) => onPurchaseFormChange({ ...purchaseForm, amount })}
                      required
                    />

                    <label className="form-grid__field" htmlFor="cardPurchaseDate">{t('common.date')}</label>
                    <input
                      id="cardPurchaseDate"
                      className="form-grid__input"
                      type="date"
                      value={purchaseForm.transactionDate}
                      onChange={(event) => onPurchaseFormChange({ ...purchaseForm, transactionDate: event.target.value })}
                      required
                    />

                    <label className="form-grid__field" htmlFor="cardPurchaseCategory">{t('field.category')}</label>
                    <select
                      id="cardPurchaseCategory"
                      className="form-grid__input"
                      value={purchaseForm.categoryId ?? ''}
                      onChange={(event) => onPurchaseFormChange({
                        ...purchaseForm,
                        categoryId: event.target.value ? Number(event.target.value) : null,
                        subcategoryId: null,
                      })}
                    >
                      <option value="">{t('common.noCategory')}</option>
                      {purchaseCategoryOptions.map((category) => (
                        <option key={category.id} value={category.id}>{category.name}</option>
                      ))}
                    </select>

                    {purchaseSubcategoryOptions.length > 0 ? (
                      <>
                        <label className="form-grid__field" htmlFor="cardPurchaseSubcategory">{t('field.subcategory')}</label>
                        <select
                          id="cardPurchaseSubcategory"
                          className="form-grid__input"
                          value={purchaseForm.subcategoryId ?? ''}
                          onChange={(event) => onPurchaseFormChange({
                            ...purchaseForm,
                            subcategoryId: event.target.value ? Number(event.target.value) : null,
                          })}
                        >
                          <option value="">{t('common.noSubcategory')}</option>
                          {purchaseSubcategoryOptions.map((subcategory) => (
                            <option key={subcategory.id} value={subcategory.id}>{subcategory.name}</option>
                          ))}
                        </select>
                      </>
                    ) : null}

                    <label className="form-grid__checkbox" htmlFor="cardPurchaseMsi">
                      <input
                        id="cardPurchaseMsi"
                        type="checkbox"
                        checked={purchaseForm.isMsi}
                        onChange={(event) => onPurchaseFormChange({
                          ...purchaseForm,
                          isMsi: event.target.checked,
                          msiMonths: event.target.checked ? (purchaseForm.msiMonths ?? 2) : null,
                        })}
                      />
                      {t('field.interestFreeInstallmentPurchase')}
                    </label>

                    {purchaseForm.isMsi ? (
                      <>
                        <label className="form-grid__field" htmlFor="cardPurchaseMsiMonths">{t('creditCards.interestFreeTermMonthsAtLeast2')}</label>
                        <NumberInput
                          id="cardPurchaseMsiMonths"
                          className="form-grid__input"
                          min={2}
                          step={1}
                          value={purchaseForm.msiMonths}
                          emptyValue={null}
                          onValueChange={(msiMonths) => onPurchaseFormChange({
                            ...purchaseForm,
                            msiMonths,
                          })}
                          required
                        />
                      </>
                    ) : null}

                    <div className="form-grid__actions">
                      <ActionButton className="button button--primary" type="submit" disabled={!hasConfig} icon="save" label={t('common.savePurchase')} />
                      <ActionButton iconOnly className="button button--secondary" type="button" onClick={onResetPurchase} icon="reset" label={t('common.clear')} />
                    </div>
                  </form>
                </FormModal>
              ) : null}

              {actionPanel === 'payment' ? (
                <FormModal title={t('common.payCard')} onClose={() => setActionPanel(null)} error={actionError} message={actionMessage}>
                  <header className="form-modal__intro">
                    <h3>{t('common.recordCardPayment')}</h3>
                    <p>{t('creditCards.youCanPayAnyAmountFromAnAccount')}</p>
                  </header>
                  {paymentSourceInstruments.length === 0 ? (
                    <p className="message message--error">{t('creditCards.youHaveNoDebitAccountInTheSame')}</p>
                  ) : null}
                  <div className="payment-presets">
                    <ActionButton type="button" onClick={() => onSetPaymentAmount(currentStatement?.minimumPayment ?? null)}
                      icon="minimum"
                      label={t('creditCards.minimum', { p0: formatCurrency(currentStatement?.minimumPayment ?? null) })}
                    />
                    <ActionButton type="button" onClick={() => onSetPaymentAmount(currentStatement?.noInterestPayment ?? null)}
                      icon="shield"
                      label={t('creditCards.toAvoidInterest', { p0: formatCurrency(currentStatement?.noInterestPayment ?? null) })}
                    />
                    <ActionButton type="button" onClick={() => onSetPaymentAmount(currentStatement?.outstandingAmount ?? null)}
                      icon="statement"
                      label={t('creditCards.outstandingStatement', { p0: formatCurrency(currentStatement?.outstandingAmount ?? null) })}
                    />
                    <ActionButton type="button" onClick={() => onSetPaymentAmount(selectedCard.currentBalance)}
                      icon="wallet"
                      label={t('creditCards.totalBalance', { p0: formatCurrency(selectedCard.currentBalance) })}
                    />
                  </div>
                  <form className="form-grid credit-card-form-panel__form" onSubmit={onPaymentSubmit}>
                    <label className="form-grid__field" htmlFor="cardPaymentSource">{t('common.sourceDebitAccount')}</label>
                    <select
                      id="cardPaymentSource"
                      className="form-grid__input"
                      value={selectedPaymentSourceId}
                      onChange={(event) => onPaymentFormChange({
                        ...cardPaymentForm,
                        sourceInstrumentId: Number(event.target.value),
                      })}
                      required
                    >
                      <option value={0}>{t('common.selectAnAccount')}</option>
                      {paymentSourceInstruments.map((instrument) => (
                        <option key={instrument.id} value={instrument.id}>
                          {instrument.name} {t('common.available2')}{' '}{formatCurrency(instrument.currentAmount)}
                        </option>
                      ))}
                    </select>

                    <label className="form-grid__field" htmlFor="cardPaymentAmount">{t('common.paymentAmount')}</label>
                    <NumberInput
                      id="cardPaymentAmount"
                      className="form-grid__input"
                      min={0.01}
                      step="0.01"
                      value={cardPaymentForm.amount}
                      emptyValue={0}
                      onValueChange={(amount) => onPaymentFormChange({
                        ...cardPaymentForm,
                        amount,
                      })}
                      required
                    />

                    <label className="form-grid__field" htmlFor="cardPaymentDate">{t('common.date')}</label>
                    <input
                      id="cardPaymentDate"
                      className="form-grid__input"
                      type="date"
                      value={cardPaymentForm.transferDate}
                      onChange={(event) => onPaymentFormChange({
                        ...cardPaymentForm,
                        transferDate: event.target.value,
                      })}
                      required
                    />

                    <div className="form-grid__actions">
                      <ActionButton className="button button--primary" type="submit" disabled={!hasConfig || paymentSourceInstruments.length === 0}
                        icon="payment"
                        label={t('common.applyPayment')}
                      />
                      <ActionButton iconOnly className="button button--secondary" type="button" onClick={onResetPayment} icon="reset" label={t('common.clear')} />
                    </div>
                  </form>
                </FormModal>
              ) : null}

              {actionPanel === 'reconciliation' ? (
                <FormModal title={t('common.reconcileBalance')} onClose={() => setActionPanel(null)} error={actionError} message={actionMessage}>
                  <header className="form-modal__intro">
                    <h3>{t('common.reconcileBalance')}</h3>
                    <p>{t('creditCards.enterTheActualDebtShownByTheBank')}</p>
                  </header>
                  <form className="form-grid credit-card-form-panel__form" onSubmit={(event) => { void submitReconciliation(event) }}>
                    <label className="form-grid__field" htmlFor="creditReconciliationBalance">{t('common.actualDebtBalance')}</label>
                    <input
                      id="creditReconciliationBalance"
                      className="form-grid__input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={reconciliationBalance}
                      onChange={(event) => setReconciliationBalance(event.target.value)}
                      required
                    />

                    <label className="form-grid__field" htmlFor="creditReconciliationDate">{t('field.reconciliationDate')}</label>
                    <input
                      id="creditReconciliationDate"
                      className="form-grid__input"
                      type="date"
                      value={reconciliationDate}
                      onChange={(event) => setReconciliationDate(event.target.value)}
                      required
                    />

                    <label className="form-grid__field" htmlFor="creditReconciliationNotes">{t('field.notes')}</label>
                    <input
                      id="creditReconciliationNotes"
                      className="form-grid__input"
                      type="text"
                      maxLength={2000}
                      value={reconciliationNotes}
                      onChange={(event) => setReconciliationNotes(event.target.value)}
                    />

                    <div className="form-grid__actions">
                      <ActionButton className="button button--primary" type="submit" icon="balance" label={t('common.applyReconciliation')} />
                      <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => setActionPanel(null)}
                        icon="close"
                        label={t('common.cancel')}
                      />
                    </div>
                  </form>
                </FormModal>
              ) : null}

              <nav className="credit-card-tabs" aria-label={t('common.cardDetails')}>
                {([
                  ['summary', t('navigation.overview')],
                  ['movements', t('navigation.transactions')],
                  ['msi', `MSI (${activeMsiPurchases.length})`],
                  ['statements', t('common.statements')],
                ] as Array<[CardTab, string]>).map(([key, label]) => (
                  <button
                    key={key}
                    className={activeTab === key ? 'credit-card-tabs__item--active' : ''}
                    type="button"
                    onClick={() => setActiveTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </nav>

              {activeTab === 'summary' ? (
                <div className="credit-card-tab-content">
                  <div className="credit-card-summary-grid">
                    <article className="mini-card">
                      <h3 className="mini-card__title">{t('common.nextPayment')}</h3>
                      <dl className="credit-card-detail-list">
                        <div><dt>{t('common.statementClosing')}</dt><dd>{formatIsoDate(currentStatement?.cutOffDate)}</dd></div>
                        <div><dt>{t('common.dueDate')}</dt><dd>{formatIsoDate(currentStatement?.paymentDueDate)}</dd></div>
                        <div><dt>{t('field.minimumPayment')}</dt><dd>{formatCurrency(currentStatement?.minimumPayment ?? null)}</dd></div>
                        <div><dt>{t('common.toAvoidInterest')}</dt><dd>{formatCurrency(currentStatement?.noInterestPayment ?? null)}</dd></div>
                        <div><dt>{t('common.pending')}</dt><dd>{formatCurrency(currentStatement?.outstandingAmount ?? 0)}</dd></div>
                      </dl>
                    </article>
                    <article className="mini-card">
                      <h3 className="mini-card__title">{t('common.recentActivity')}</h3>
                      <MovementTable
                        movements={cardMovements.slice(0, 5)}
                        isLoading={isCardMovementsLoading}
                        emptyMessage={t('common.noPurchasesOnThisCardYet')}
                      />
                    </article>
                  </div>
                </div>
              ) : null}

              {activeTab === 'movements' ? (
                <div className="credit-card-tab-content">
                  <article className="mini-card">
                    <h3 className="mini-card__title">{t('common.purchasesAndRefunds')}</h3>
                    <MovementTable
                      movements={cardMovements}
                      isLoading={isCardMovementsLoading}
                      emptyMessage={t('common.noTransactionsForThisCard')}
                    />
                  </article>
                  <article className="mini-card">
                    <h3 className="mini-card__title">{t('common.paymentsMade')}</h3>
                    <div className="table-wrap">
                      <table className="table">
                        <thead><tr><th>{t('common.date')}</th><th>{t('common.sourceAccount')}</th><th>{t('field.description')}</th><th>{t('field.amount')}</th><th>{t('common.actions')}</th></tr></thead>
                        <tbody>
                          {selectedCardPayments.length === 0
                            ? <tr><td colSpan={5}>{t('common.noPaymentsRecorded')}</td></tr>
                            : selectedCardPayments.map((payment) => (
                              <tr key={payment.id}>
                                <td>{formatIsoDate(payment.transferDate)}</td>
                                <td>{payment.sourceInstrumentName ?? '-'}</td>
                                <td>{payment.description ?? t('common.cardPayment')}</td>
                                <td className="table__amount table__amount--positive">{formatCurrency(payment.amount)}</td>
                                <td>
                                  <ActionButton iconOnly className="button button--danger" type="button" onClick={() => onDeletePayment(payment.id)}
                                    icon="trash"
                                    label={t('common.delete')}
                                  />
                                </td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </article>
                </div>
              ) : null}

              {activeTab === 'msi' ? (
                <div className="credit-card-tab-content">
                  <article className="mini-card">
                    <h3 className="mini-card__title">{t('common.activeInstallmentPurchases')}</h3>
                    <p className="mini-card__subtitle">{t('creditCards.seeTheMonthlyPaymentAndRemainingTermFor')}</p>
                    <div className="table-wrap">
                      <table className="table">
                        <thead>
                          <tr><th>{t('common.purchase')}</th><th>{t('common.date')}</th><th>{t('common.original')}</th><th>{t('common.monthlyPayment')}</th><th>{t('common.remaining')}</th></tr>
                        </thead>
                        <tbody>
                          {activeMsiPurchases.length === 0
                            ? <tr><td colSpan={5}>{t('creditCards.youHaveNoActiveInterestFreeInstallmentPurchases')}</td></tr>
                            : activeMsiPurchases.map((purchase) => (
                              <tr key={purchase.id}>
                                <td>{purchase.description ?? t('common.interestFreePurchase')}</td>
                                <td>{formatIsoDate(purchase.transactionDate)}</td>
                                <td className="table__amount">{formatCurrency(purchase.amount)}</td>
                                <td className="table__amount">{formatCurrency(purchase.msiMonthlyAmount)}</td>
                                <td>{purchase.msiRemaining ?? purchase.msiMonths} {t('common.of')}{' '}{purchase.msiMonths}</td>
                              </tr>
                            ))}
                        </tbody>
                      </table>
                    </div>
                  </article>
                </div>
              ) : null}

              {activeTab === 'statements' ? (
                <div className="credit-card-tab-content">
                  {statementError ? <p className="message message--error">{statementError}</p> : null}
                  {statementMessage ? <p className="message message--success">{statementMessage}</p> : null}
                  <article className="mini-card">
                    <header className="mini-card__header">
                      <h3 className="mini-card__title">{t('common.statementHistory')}</h3>
                      <p className="mini-card__subtitle">{t('creditCards.statementsAreGeneratedAutomaticallyOnTheCardClosing')}</p>
                    </header>
                    <div className="table-wrap">
                      <table className="table">
                        <thead>
                          <tr><th>{t('common.statementClosing')}</th><th>{t('common.dueDate')}</th><th>{t('common.total')}</th><th>{t('field.paid')}</th><th>{t('common.status')}</th><th>{t('common.actions')}</th></tr>
                        </thead>
                        <tbody>
                          {isStatementsLoading ? <tr><td colSpan={6}>{t('common.generatingStatements')}</td></tr> : null}
                          {!isStatementsLoading && selectedCardStatements.length === 0
                            ? <tr><td colSpan={6}>{t('creditCards.theFirstStatementWillAppearAfterClosing')}</td></tr>
                            : selectedCardStatements.map((statement) => {
                              const status = getStatementStatus(statement)
                              return (
                                <tr key={statement.id}>
                                  <td>{formatIsoDate(statement.cutOffDate)}</td>
                                  <td>{formatIsoDate(statement.paymentDueDate)}</td>
                                  <td className="table__amount">{formatCurrency(statement.totalAmount)}</td>
                                  <td className="table__amount">{formatCurrency(statement.paidAmount ?? 0)}</td>
                                  <td><span className={`status-pill status-pill--${status.modifier}`}>{status.label}</span></td>
                                  <td>
                                    <div className="table__actions">
                                      <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onLoadStatementMovements(statement)}
                                        icon="eye"
                                        label={t('common.details')}
                                      />
                                      <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onStartStatementEdit(statement)}
                                        icon="edit"
                                        label={t('common.adjust')}
                                      />
                                    </div>
                                  </td>
                                </tr>
                              )
                            })}
                        </tbody>
                      </table>
                    </div>

                    {editingStatementId !== null ? (
                      <FormModal title={t('common.adjustBankStatement')} onClose={onCancelStatementUpdate} error={statementError} message={statementMessage}>
                        <header className="form-modal__intro">
                          <h4>{t('common.adjustBankStatementDetails')}</h4>
                        </header>
                        <div className="form-grid">
                          <label className="form-grid__field" htmlFor="statementDueDate">{t('common.dueDate')}</label>
                          <input
                            id="statementDueDate"
                            className="form-grid__input"
                            type="date"
                            value={statementUpdateForm.paymentDueDate}
                            onChange={(event) => onStatementUpdateFormChange({
                              ...statementUpdateForm,
                              paymentDueDate: event.target.value,
                            })}
                          />
                          <label className="form-grid__field" htmlFor="statementMinimum">{t('common.minimumPayment')}</label>
                          <NumberInput
                            id="statementMinimum"
                            className="form-grid__input"
                            min={0}
                            step="0.01"
                            value={statementUpdateForm.minimumPayment}
                            emptyValue={null}
                            onValueChange={(minimumPayment) => onStatementUpdateFormChange({
                              ...statementUpdateForm,
                              minimumPayment,
                            })}
                          />
                          <label className="form-grid__field" htmlFor="statementNoInterest">{t('common.toAvoidInterest')}</label>
                          <NumberInput
                            id="statementNoInterest"
                            className="form-grid__input"
                            min={0}
                            step="0.01"
                            value={statementUpdateForm.noInterestPayment}
                            emptyValue={null}
                            onValueChange={(noInterestPayment) => onStatementUpdateFormChange({
                              ...statementUpdateForm,
                              noInterestPayment,
                            })}
                          />
                          <div className="form-grid__actions">
                            <ActionButton className="button button--primary" type="button" onClick={onSaveStatementUpdate}
                              icon="save"
                              label={t('common.saveAdjustments')}
                            />
                            <ActionButton iconOnly className="button button--secondary" type="button" onClick={onCancelStatementUpdate}
                              icon="close"
                              label={t('common.cancel')}
                            />
                          </div>
                        </div>
                      </FormModal>
                    ) : null}

                    {selectedStatementDetail ? (
                      <div className="statement-movements">
                        <h4>{t('common.statementTransactions')}{' '}{formatIsoDate(selectedStatementDetail.cutOffDate)}</h4>
                        {selectedStatementDetail.reconciliationApplied > 0 ? (
                          <p>{t('common.creditsAppliedToTheStatement')}{' '}{formatCurrency(selectedStatementDetail.reconciliationApplied)}</p>
                        ) : null}
                        <MovementTable
                          movements={statementMovements}
                          isLoading={isStatementMovementsLoading}
                          emptyMessage={t('common.noTransactionsInThisStatement')}
                        />
                      </div>
                    ) : null}
                  </article>
                </div>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </section>
  )
}

function todayIso(): string {
  const now = new Date()
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}
