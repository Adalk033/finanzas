import { t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FormModal } from '../FormModal'
import { useState, type SyntheticEvent } from 'react'
import { formatCurrency, formatIsoDate } from '../../app/appHelpers'
import type {
  Category,
  FinancialInstrument,
  ReconciliationInput,
  Transaction,
  TransactionInput,
} from '../../types/domain'
import { NumberInput } from '../NumberInput'

type ActionPanel = 'movement' | 'reconciliation' | null

type DebitCardsSectionProps = {
  hasConfig: boolean
  debitCardInstruments: FinancialInstrument[]
  selectedDebitCardId: number
  selectedDebitCard: FinancialInstrument | null
  debitCardMovements: Transaction[]
  movementForm: TransactionInput
  movementCategories: Category[]
  movementSubcategories: Category['subcategories']
  isDebitCardMovementsLoading: boolean
  message: string
  error: string
  onSelectDebitCard: (cardId: number) => void
  onMovementFormChange: (form: TransactionInput) => void
  onMovementSubmit: (event: SyntheticEvent<HTMLFormElement>) => Promise<boolean>
  onResetMovement: () => void
  onReconcile: (payload: ReconciliationInput) => Promise<boolean>
  onReload: () => void
}

function todayIso(): string {
  const now = new Date()
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}

function movementTypeLabel(movement: Transaction): string {
  if (movement.sourceType === 'reconciliation') return t('common.reconciliation')
  return movement.type === 'income' ? t('common.income') : t('common.expense')
}

export function DebitCardsSection({
  hasConfig,
  debitCardInstruments,
  selectedDebitCardId,
  selectedDebitCard,
  debitCardMovements,
  movementForm,
  movementCategories,
  movementSubcategories,
  isDebitCardMovementsLoading,
  message,
  error,
  onSelectDebitCard,
  onMovementFormChange,
  onMovementSubmit,
  onResetMovement,
  onReconcile,
  onReload,
}: DebitCardsSectionProps) {
  const [actionPanel, setActionPanel] = useState<ActionPanel>(null)
  const [reconciliationBalance, setReconciliationBalance] = useState('')
  const [reconciliationDate, setReconciliationDate] = useState(todayIso)
  const [reconciliationNotes, setReconciliationNotes] = useState(t('common.manualReconciliation'))

  const startReconciliation = (): void => {
    if (selectedDebitCard === null) return
    setReconciliationBalance(String(selectedDebitCard.currentAmount ?? 0))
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

  const submitMovement = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    const didCreate = await onMovementSubmit(event)
    if (didCreate) {
      setActionPanel(null)
    }
  }

  return (
    <section className="card debit-cards">
      <header className="card__header debit-cards__header">
        <div>
          <h2 className="card__title">{t('navigation.debitCards')}</h2>
          <p className="card__subtitle">{t('debitCards.checkAvailableBalancesAndReconcileEachCardDirectly')}</p>
        </div>
        <ActionButton iconOnly className="button button--secondary" type="button" disabled={!hasConfig} onClick={onReload} icon="refresh" label={t('common.refresh')} />
      </header>

      {debitCardInstruments.length === 0 ? (
        <div className="debit-cards__empty">
          <h3>{t('common.youHaveNoDebitCardsYet')}</h3>
          <p>{t('debitCards.createADebitCardInInstrumentsToManage')}</p>
        </div>
      ) : (
        <>
          <div className="debit-card-picker" aria-label={t('common.selectADebitCard')}>
            {debitCardInstruments.map((card) => (
              <button
                key={card.id}
                className={`debit-card-picker__item ${card.id === selectedDebitCardId ? 'debit-card-picker__item--active' : ''}`}
                type="button"
                onClick={() => {
                  onSelectDebitCard(card.id)
                  setActionPanel(null)
                }}
              >
                <span className="debit-card-picker__bank">{card.bankName ?? t('common.debitCard')}</span>
                <strong>{card.name}</strong>
                <span>•••• {card.lastFour ?? '----'}</span>
              </button>
            ))}
          </div>

          {selectedDebitCard ? (
            <>
              <article className="debit-card-overview">
                <div className="debit-card-overview__identity">
                  <span>{selectedDebitCard.bankName ?? t('common.debitCard')}</span>
                  <h3>{selectedDebitCard.name}</h3>
                  <p>{t('common.endingIn')}{' '}{selectedDebitCard.lastFour ?? t('common.notRecorded2')}</p>
                </div>

                <div className="debit-card-overview__balance">
                  <span>{t('common.availableBalance')}</span>
                  <strong>{formatCurrency(selectedDebitCard.currentAmount)}</strong>
                  <small>{selectedDebitCard.linkedAccountName
                    ? t('debitCards.sharedWith', { linkedAccountName: selectedDebitCard.linkedAccountName })
                    : t('common.cardSOwnBalance')}</small>
                </div>

                <dl className="debit-card-overview__details">
                  <div>
                    <dt>{t('field.linkedAccount')}</dt>
                    <dd>{selectedDebitCard.linkedAccountName ?? t('common.independentBalance')}</dd>
                  </div>
                  <div>
                    <dt>{t('common.status')}</dt>
                    <dd>{selectedDebitCard.isActive ? t('common.active') : t('common.archived2')}</dd>
                  </div>
                  {selectedDebitCard.notes ? (
                    <div>
                      <dt>{t('field.notes')}</dt>
                      <dd>{selectedDebitCard.notes}</dd>
                    </div>
                  ) : null}
                </dl>
              </article>

              <div className="debit-card-actions">
                <ActionButton
                  className="button button--primary"
                  type="button"
                  disabled={!hasConfig}
                  onClick={() => setActionPanel((current) => current === 'movement' ? null : 'movement')}
                  icon={actionPanel === 'movement' ? 'close' : 'plus'}
                  label={actionPanel === 'movement' ? t('common.closeTransactionForm') : t('common.recordTransaction')}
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

              {actionPanel === 'movement' ? (
                <FormModal title={t('common.recordTransaction')} onClose={() => setActionPanel(null)} error={error} message={message}>
                  <header className="form-modal__intro">
                    <h3>{t('common.recordTransaction')}</h3>
                    <p>
                      {selectedDebitCard.linkedAccountName
                        ? t('debitCards.theTransactionWillUpdateTheBalanceSharedWith', { linkedAccountName: selectedDebitCard.linkedAccountName })
                        : t('debitCards.theTransactionWillUpdateTheBalanceOf', { name: selectedDebitCard.name })}
                    </p>
                  </header>
                  <form className="form-grid" onSubmit={(event) => { void submitMovement(event) }}>
                    <label className="form-grid__field" htmlFor="debitMovementType">{t('field.type')}</label>
                    <select
                      id="debitMovementType"
                      className="form-grid__input"
                      value={movementForm.type}
                      onChange={(event) => onMovementFormChange({
                        ...movementForm,
                        type: event.target.value as TransactionInput['type'],
                        categoryId: null,
                        subcategoryId: null,
                      })}
                    >
                      <option value="expense">{t('common.expense')}</option>
                      <option value="income">{t('common.income')}</option>
                    </select>

                    <label className="form-grid__field" htmlFor="debitMovementDescription">{t('field.description')}</label>
                    <input
                      id="debitMovementDescription"
                      className="form-grid__input"
                      type="text"
                      maxLength={255}
                      value={movementForm.description}
                      onChange={(event) => onMovementFormChange({ ...movementForm, description: event.target.value })}
                      placeholder={t('common.groceriesPayrollWithdrawal')}
                      required
                    />

                    <label className="form-grid__field" htmlFor="debitMovementAmount">{t('field.amount')}</label>
                    <NumberInput
                      id="debitMovementAmount"
                      className="form-grid__input"
                      min={0.01}
                      step="0.01"
                      value={movementForm.amount}
                      emptyValue={0}
                      onValueChange={(amount) => onMovementFormChange({ ...movementForm, amount })}
                      required
                    />

                    <label className="form-grid__field" htmlFor="debitMovementDate">{t('common.date')}</label>
                    <input
                      id="debitMovementDate"
                      className="form-grid__input"
                      type="date"
                      value={movementForm.transactionDate}
                      onChange={(event) => onMovementFormChange({ ...movementForm, transactionDate: event.target.value })}
                      required
                    />

                    <label className="form-grid__field" htmlFor="debitMovementCategory">{t('field.category')}</label>
                    <select
                      id="debitMovementCategory"
                      className="form-grid__input"
                      value={movementForm.categoryId ?? ''}
                      onChange={(event) => onMovementFormChange({
                        ...movementForm,
                        categoryId: event.target.value ? Number(event.target.value) : null,
                        subcategoryId: null,
                      })}
                    >
                      <option value="">{t('common.noCategory')}</option>
                      {movementCategories.map((category) => (
                        <option key={category.id} value={category.id}>{category.name}</option>
                      ))}
                    </select>

                    <label className="form-grid__field" htmlFor="debitMovementSubcategory">{t('field.subcategory')}</label>
                    <select
                      id="debitMovementSubcategory"
                      className="form-grid__input"
                      value={movementForm.subcategoryId ?? ''}
                      disabled={movementForm.categoryId === null}
                      onChange={(event) => onMovementFormChange({
                        ...movementForm,
                        subcategoryId: event.target.value ? Number(event.target.value) : null,
                      })}
                    >
                      <option value="">{t('common.noSubcategory')}</option>
                      {movementSubcategories.map((subcategory) => (
                        <option key={subcategory.id} value={subcategory.id}>{subcategory.name}</option>
                      ))}
                    </select>

                    <label className="form-grid__field" htmlFor="debitMovementNotes">{t('field.notes')}</label>
                    <input
                      id="debitMovementNotes"
                      className="form-grid__input"
                      type="text"
                      maxLength={2000}
                      value={movementForm.notes}
                      onChange={(event) => onMovementFormChange({ ...movementForm, notes: event.target.value })}
                    />

                    <div className="form-grid__actions">
                      <ActionButton className="button button--primary" type="submit" icon="save" label={t('common.saveTransaction')} />
                      <ActionButton iconOnly
                        className="button button--secondary"
                        type="button"
                        onClick={() => {
                          onResetMovement()
                          setActionPanel(null)
                        }}
                        icon="close"
                        label={t('common.cancel')}
                      />
                    </div>
                  </form>
                </FormModal>
              ) : null}

              {actionPanel === 'reconciliation' ? (
                <FormModal title={t('common.reconcileBalance')} onClose={() => setActionPanel(null)} error={error} message={message}>
                  <header className="form-modal__intro">
                    <h3>{t('common.reconcileBalance')}</h3>
                    <p>
                      {selectedDebitCard.linkedAccountName
                        ? t('debitCards.theAdjustmentWillApplyToTheLinkedAccount', { linkedAccountName: selectedDebitCard.linkedAccountName })
                        : t('debitCards.enterTheActualBalanceToRecordAnAdjustment')}
                    </p>
                  </header>
                  <form className="form-grid" onSubmit={(event) => { void submitReconciliation(event) }}>
                    <label className="form-grid__field" htmlFor="debitReconciliationBalance">{t('field.actualBalance')}</label>
                    <input
                      id="debitReconciliationBalance"
                      className="form-grid__input"
                      type="number"
                      min="0"
                      step="0.01"
                      value={reconciliationBalance}
                      onChange={(event) => setReconciliationBalance(event.target.value)}
                      required
                    />

                    <label className="form-grid__field" htmlFor="debitReconciliationDate">{t('field.reconciliationDate')}</label>
                    <input
                      id="debitReconciliationDate"
                      className="form-grid__input"
                      type="date"
                      value={reconciliationDate}
                      onChange={(event) => setReconciliationDate(event.target.value)}
                      required
                    />

                    <label className="form-grid__field" htmlFor="debitReconciliationNotes">{t('field.notes')}</label>
                    <input
                      id="debitReconciliationNotes"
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

              {error ? <p className="message message--error">{error}</p> : null}
              {message ? <p className="message message--success">{message}</p> : null}

              <section className="debit-card-movements">
                <header className="debit-card-movements__header">
                  <div>
                    <h3>{t('common.cardTransactions')}</h3>
                    <p>{t('debitCards.latestTransactionsRecordedDirectlyWithThisCard')}</p>
                  </div>
                </header>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>{t('common.date')}</th>
                        <th>{t('field.description')}</th>
                        <th>{t('field.category')}</th>
                        <th>{t('field.type')}</th>
                        <th>{t('field.amount')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {isDebitCardMovementsLoading ? <tr><td colSpan={5}>{t('common.loadingTransactions')}</td></tr> : null}
                      {!isDebitCardMovementsLoading && debitCardMovements.length === 0 ? (
                        <tr><td colSpan={5}>{t('debitCards.noTransactionsRecordedWithThisCardYet')}</td></tr>
                      ) : null}
                      {!isDebitCardMovementsLoading ? debitCardMovements.slice(0, 10).map((movement) => (
                        <tr key={movement.id}>
                          <td>{formatIsoDate(movement.transactionDate)}</td>
                          <td>{movement.description ?? t('common.noDescription')}</td>
                          <td>
                            {movement.categoryName ?? t('common.noCategory')}
                            {movement.subcategoryName ? ` / ${movement.subcategoryName}` : ''}
                          </td>
                          <td>{movementTypeLabel(movement)}</td>
                          <td className={`table__amount ${movement.type === 'income' ? 'table__amount--positive' : ''}`}>
                            {formatCurrency(movement.amount)}
                          </td>
                        </tr>
                      )) : null}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          ) : null}
        </>
      )}
    </section>
  )
}
