import { t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FilterChips, type FilterChip } from '../FilterChips'
import { FilterOptions } from '../FilterOptions'
import { FormModal } from '../FormModal'
import { MovementDetailsModal } from '../MovementDetailsModal'
import { useState, type SyntheticEvent } from 'react'
import { EMPTY_TRANSACTION_FILTERS, formatCurrency, formatIsoDate } from '../../app/appHelpers'
import type {
  Category,
  FinancialInstrument,
  Transaction,
  Movement,
  MovementFilterType,
  TransactionFilters,
  TransactionInput,
  TransactionType,
  TransferInput,
} from '../../types/domain'
import { NumberInput } from '../NumberInput'

const MOVEMENT_FILTER_LABELS: Record<MovementFilterType, string> = {
  expense: t('common.expense'),
  income: t('common.income'),
  card_payment: t('common.creditCardPayment'),
}

const MOVEMENT_FILTER_OPTIONS = (Object.keys(MOVEMENT_FILTER_LABELS) as MovementFilterType[]).map((value) => ({
  value,
  label: MOVEMENT_FILTER_LABELS[value],
}))

type TransactionsSectionProps = {
  hasConfig: boolean
  instruments: FinancialInstrument[]
  categories: Category[]
  transactionForm: TransactionInput
  editingTransactionId: number | null
  cardPaymentForm: TransferInput
  cardPaymentMessage: string
  cardPaymentError: string
  creditCardInstruments: FinancialInstrument[]
  compatibleCardPaymentSources: FinancialInstrument[]
  selectedCardPaymentCardId: number
  selectedCardPaymentSourceId: number
  selectedTransactionInstrumentId: number
  selectedTransactionCategoryId: number | null
  selectedTransactionInstrument: FinancialInstrument | null
  transactionSubcategoryOptions: Category['subcategories']
  transactionFilters: TransactionFilters
  transactionSearch: string
  excludeFromBalance: boolean
  transactions: Movement[]
  activeMsiTransactions: Transaction[]
  transactionPagination: {
    page: number
    pageSize: number
    total: number
    totalPages: number
  }
  isTransactionsLoading: boolean
  transactionError: string
  transactionMessage: string
  onTransactionFormChange: (nextForm: TransactionInput) => void
  onCardPaymentFormChange: (nextForm: TransferInput) => void
  onCardPaymentDestinationChange: (cardId: number) => void
  onCardPaymentSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onResetCardPayment: () => void
  onTransactionTypeChange: (nextType: TransactionType) => void
  onTransactionSubmit: (event: SyntheticEvent<HTMLFormElement>) => Promise<boolean>
  onTransactionEdit: (transaction: Transaction) => void
  onTransactionDelete: (transactionId: number) => void
  onDuplicateTransactionToFamily: (transaction: Transaction) => Promise<void>
  onResetTransactionForm: () => void
  onApplyFilters: (filters: TransactionFilters) => Promise<boolean>
  onSearchChange: (search: string) => void
  onExcludeFromBalanceChange: (nextValue: boolean) => void
  onPageChange: (page: number) => void
  onReload: () => void
}

export function TransactionsSection({
  hasConfig,
  instruments,
  categories,
  transactionForm,
  editingTransactionId,
  cardPaymentForm,
  cardPaymentMessage,
  cardPaymentError,
  creditCardInstruments,
  compatibleCardPaymentSources,
  selectedCardPaymentCardId,
  selectedCardPaymentSourceId,
  selectedTransactionInstrumentId,
  selectedTransactionCategoryId,
  selectedTransactionInstrument,
  transactionSubcategoryOptions,
  transactionFilters,
  transactionSearch,
  excludeFromBalance,
  transactions,
  activeMsiTransactions,
  transactionPagination,
  isTransactionsLoading,
  transactionError,
  transactionMessage,
  onTransactionFormChange,
  onCardPaymentFormChange,
  onCardPaymentDestinationChange,
  onCardPaymentSubmit,
  onResetCardPayment,
  onTransactionTypeChange,
  onTransactionSubmit,
  onTransactionEdit,
  onTransactionDelete,
  onDuplicateTransactionToFamily,
  onResetTransactionForm,
  onApplyFilters,
  onSearchChange,
  onExcludeFromBalanceChange,
  onPageChange,
  onReload,
}: TransactionsSectionProps) {
  const [selectedMovement, setSelectedMovement] = useState<Movement | null>(null)
  const [duplicatingTransactionId, setDuplicatingTransactionId] = useState<number | null>(null)
  const [isTransactionFormOpen, setIsTransactionFormOpen] = useState(editingTransactionId !== null)
  const [isCardPaymentFormOpen, setIsCardPaymentFormOpen] = useState(false)
  const [filterDraft, setFilterDraft] = useState<TransactionFilters | null>(null)
  const isTransactionFormVisible = isTransactionFormOpen || editingTransactionId !== null
  const { fromDate, toDate, types = [], categoryIds = [], instrumentIds = [], search, autoAdjustmentsOnly } = transactionFilters
  const removeFilter = (changes: Partial<TransactionFilters>): void => {
    void onApplyFilters({ ...transactionFilters, search: transactionSearch, ...changes })
  }
  const activeChips: FilterChip[] = []
  if (fromDate) activeChips.push({ key: 'fromDate', label: t('filters.from', { value: formatIsoDate(fromDate) }), onRemove: () => removeFilter({ fromDate: '' }) })
  if (toDate) activeChips.push({ key: 'toDate', label: t('filters.to', { value: formatIsoDate(toDate) }), onRemove: () => removeFilter({ toDate: '' }) })
  activeChips.push(
    ...types.map((type) => ({
      key: `type-${type}`,
      label: t('filters.type', { value: MOVEMENT_FILTER_LABELS[type] }),
      onRemove: () => removeFilter({ types: types.filter((value) => value !== type) }),
    })),
    ...categoryIds.map((id) => ({
      key: `category-${id}`,
      label: t('familyExpenses.category', { p0: categories.find((category) => category.id === id)?.name ?? id }),
      onRemove: () => removeFilter({ categoryIds: categoryIds.filter((value) => value !== id) }),
    })),
    ...instrumentIds.map((id) => ({
      key: `instrument-${id}`,
      label: t('filters.instrument', { value: instruments.find((instrument) => instrument.id === id)?.name ?? id }),
      onRemove: () => removeFilter({ instrumentIds: instrumentIds.filter((value) => value !== id) }),
    })),
  )
  if (search) activeChips.push({ key: 'search', label: t('familyExpenses.search', { search }), onRemove: () => removeFilter({ search: '' }) })
  if (autoAdjustmentsOnly) {
    activeChips.push({ key: 'autoAdjustmentsOnly', label: t('common.automaticAdjustmentsOnly'), onRemove: () => removeFilter({ autoAdjustmentsOnly: undefined }) })
  }

  const clearFilters = (): void => {
    if (filterDraft) setFilterDraft(EMPTY_TRANSACTION_FILTERS)
    void onApplyFilters(EMPTY_TRANSACTION_FILTERS)
  }

  const firstVisibleTransaction = transactionPagination.total === 0
    ? 0
    : ((transactionPagination.page - 1) * transactionPagination.pageSize) + 1
  const lastVisibleTransaction = Math.min(
    transactionPagination.page * transactionPagination.pageSize,
    transactionPagination.total,
  )

  const handleCancelTransactionForm = (): void => {
    onResetTransactionForm()
    setIsTransactionFormOpen(false)
  }

  const handleTransactionFormSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    void onTransactionSubmit(event).then((wasSaved) => {
      if (wasSaved) {
        setIsTransactionFormOpen(false)
      }
    })
  }

  return (
    <section className="card">
      <header className="card__header">
        <h2 className="card__title">{t('common.transactions')}</h2>
        <p className="card__subtitle">{t('transactions.recordIncomeExpensesAndCardPaymentsFilterTransactions')}</p>
      </header>

      <div className="section-toolbar">
        <ActionButton className="button button--primary" type="button" onClick={() => {
          if (editingTransactionId !== null) {
            handleCancelTransactionForm()
            return
          }
          setIsTransactionFormOpen((value) => !value)
        }}
          icon={isTransactionFormVisible ? 'close' : 'plus'}
          label={isTransactionFormVisible ? t('common.hideForm') : t('common.newTransaction')}
        />
        <ActionButton className="button button--secondary" type="button" onClick={() => setIsCardPaymentFormOpen((value) => !value)}
          icon={isCardPaymentFormOpen ? 'close' : 'payment'}
          label={isCardPaymentFormOpen ? t('common.hidePaymentForm') : t('common.payCard')}
        />
        <div className="filter-actions">
          <ActionButton aria-haspopup="dialog" onClick={() => setFilterDraft({ ...transactionFilters, search: transactionSearch })}
            icon="filter" label={t('common.filters')} />
          <ActionButton onClick={clearFilters} icon="reset" label={t('common.clearFilters')}
            disabled={!hasConfig || (activeChips.length === 0 && !transactionSearch && !isTransactionsLoading)} />
        </div>
        <div className="section-toolbar__spacer" />
        <ActionButton iconOnly className="button button--secondary" type="button" onClick={onReload} icon="refresh" label={t('common.reload')} />
      </div>
      <FilterChips chips={activeChips} disabled={!hasConfig || isTransactionsLoading} />

      {isCardPaymentFormOpen ? (
        <FormModal title={t('common.payCard')} onClose={() => setIsCardPaymentFormOpen(false)} error={cardPaymentError} message={cardPaymentMessage}>
          <header className="mini-card__header form-modal__intro">
            <h3 className="mini-card__title">{t('common.payCard')}</h3>
            <p className="mini-card__subtitle">
              {t('transactions.chooseTheCreditCardTheSourceDebitAccount')}
            </p>
          </header>

          {creditCardInstruments.length === 0 ? (
            <p className="message message--error">{t('transactions.addACreditCardInInstrumentsFirst')}</p>
          ) : null}
          {creditCardInstruments.length > 0 && compatibleCardPaymentSources.length === 0 ? (
            <p className="message message--error">{t('transactions.youHaveNoAccountOrDebitCardIn')}</p>
          ) : null}

          <form className="form-grid" onSubmit={onCardPaymentSubmit}>
            <label className="form-grid__field" htmlFor="movementCardPaymentDestination">{t('common.destinationCard')}</label>
            <select
              id="movementCardPaymentDestination"
              className="form-grid__input"
              value={selectedCardPaymentCardId}
              onChange={(event) => onCardPaymentDestinationChange(Number(event.target.value))}
              required
            >
              <option value={0}>{t('common.selectACard')}</option>
              {creditCardInstruments.map((card) => (
                <option key={card.id} value={card.id}>
                  {card.name} {t('common.balance')}{' '}{formatCurrency(card.currentBalance)}
                </option>
              ))}
            </select>

            <label className="form-grid__field" htmlFor="movementCardPaymentSource">{t('common.sourceDebitAccount')}</label>
            <select
              id="movementCardPaymentSource"
              className="form-grid__input"
              value={selectedCardPaymentSourceId}
              onChange={(event) => onCardPaymentFormChange({
                ...cardPaymentForm,
                sourceInstrumentId: Number(event.target.value),
              })}
              required
            >
              <option value={0}>{t('common.selectAnAccount')}</option>
              {compatibleCardPaymentSources.map((instrument) => (
                <option key={instrument.id} value={instrument.id}>
                  {instrument.name} {t('common.available2')}{' '}{formatCurrency(instrument.currentAmount)}
                </option>
              ))}
            </select>

            <label className="form-grid__field" htmlFor="movementCardPaymentAmount">{t('common.paymentAmount')}</label>
            <NumberInput
              id="movementCardPaymentAmount"
              className="form-grid__input"
              min={0.01}
              step="0.01"
              value={cardPaymentForm.amount}
              emptyValue={0}
              onValueChange={(amount) => onCardPaymentFormChange({ ...cardPaymentForm, amount })}
              required
            />

            <label className="form-grid__field" htmlFor="movementCardPaymentDate">{t('common.date')}</label>
            <input
              id="movementCardPaymentDate"
              className="form-grid__input"
              type="date"
              value={cardPaymentForm.transferDate}
              onChange={(event) => onCardPaymentFormChange({ ...cardPaymentForm, transferDate: event.target.value })}
              required
            />

            <label className="form-grid__field" htmlFor="movementCardPaymentDescription">{t('field.description')}</label>
            <input
              id="movementCardPaymentDescription"
              className="form-grid__input"
              value={cardPaymentForm.description}
              maxLength={255}
              onChange={(event) => onCardPaymentFormChange({ ...cardPaymentForm, description: event.target.value })}
              placeholder={t('common.cardPayment')}
            />

            <div className="form-grid__actions">
              <ActionButton
                className="button button--primary"
                type="submit"
                disabled={!hasConfig || creditCardInstruments.length === 0 || compatibleCardPaymentSources.length === 0}
                icon="payment"
                label={t('common.applyPayment')}
              />
              <ActionButton iconOnly className="button button--secondary" type="button" onClick={onResetCardPayment} icon="reset" label={t('common.clear')} />
            </div>
          </form>

          {cardPaymentError ? <p className="message message--error">{cardPaymentError}</p> : null}
          {cardPaymentMessage ? <p className="message message--success">{cardPaymentMessage}</p> : null}
        </FormModal>
      ) : null}

      {isTransactionFormVisible ? (
        <FormModal title={editingTransactionId === null ? t('common.newTransaction') : t('common.editTransaction')} onClose={handleCancelTransactionForm} error={transactionError} message={transactionMessage}>
          <header className="mini-card__header form-modal__intro">
            <p className="mini-card__subtitle">{t('transactions.enterTheBasicDetailsFirstCardOptionsAppear')}</p>
          </header>

          <div className="section-panel">
            <form className="transaction-form" onSubmit={handleTransactionFormSubmit}>
              <fieldset className="transaction-form__group">
                <legend className="transaction-form__legend">{t('common.transactionDetails')}</legend>
                <div className="transaction-form__fields">
                  <div className="transaction-form__field">
                    <label className="transaction-form__label" htmlFor="transactionInstrument">
                      {t('field.instrument')}{' '}<span className="transaction-form__required" aria-hidden="true">*</span>
                    </label>
                    <select
                      id="transactionInstrument"
                      className="form-grid__input"
                      value={selectedTransactionInstrumentId}
                      onChange={(event) => {
                        onTransactionFormChange({ ...transactionForm, instrumentId: Number(event.target.value) })
                      }}
                      required
                    >
                      <option value={0}>{t('common.selectAnInstrument')}</option>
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

                  <div className="transaction-form__field transaction-form__field--amount">
                    <label className="transaction-form__label" htmlFor="transactionAmount">
                      {t('field.amount')}{' '}<span className="transaction-form__required" aria-hidden="true">*</span>
                    </label>
                    <NumberInput
                      id="transactionAmount"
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

              <fieldset className="transaction-form__group">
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
                <fieldset className="transaction-form__group">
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
                <ActionButton className="button button--primary" type="submit" disabled={!hasConfig || instruments.length === 0}
                  icon="save"
                  label={editingTransactionId === null ? t('common.createTransaction') : t('common.saveChanges')}
                />
                {editingTransactionId === null ? (
                  <ActionButton iconOnly className="button button--secondary" type="button" onClick={onResetTransactionForm} icon="reset" label={t('common.clear')} />
                ) : null}
                <ActionButton iconOnly className="button button--secondary" type="button" onClick={handleCancelTransactionForm}
                  icon="close"
                  label={editingTransactionId === null ? t('common.cancel') : t('common.cancelEditing')}
                />
              </div>
            </form>
          </div>
        </FormModal>
      ) : null}

      {filterDraft ? (
        <FormModal title={t('common.transactionFilters')} onClose={() => setFilterDraft(null)} error={transactionError}>
          <header className="mini-card__header form-modal__intro">
            <p className="mini-card__subtitle">{t('transactions.filterByDateTypeCategoryInstrumentOrSearch')}</p>
          </header>

          <div className="section-panel">
            <form className="form-grid" onSubmit={(event) => {
              event.preventDefault()
              void onApplyFilters(filterDraft).then((applied) => {
                if (applied) setFilterDraft((current) => current === filterDraft ? null : current)
              })
            }}>
              <label className="form-grid__field" htmlFor="filterFromDate">{t('common.from')}</label>
              <input
                id="filterFromDate"
                className="form-grid__input"
                type="date"
                value={filterDraft.fromDate ?? ''}
                onChange={(event) => setFilterDraft({ ...filterDraft, fromDate: event.target.value })}
              />

              <label className="form-grid__field" htmlFor="filterToDate">{t('common.to')}</label>
              <input
                id="filterToDate"
                className="form-grid__input"
                type="date"
                value={filterDraft.toDate ?? ''}
                onChange={(event) => setFilterDraft({ ...filterDraft, toDate: event.target.value })}
              />

              <FilterOptions
                label={t('common.transactionTypes')}
                options={MOVEMENT_FILTER_OPTIONS}
                selected={filterDraft.types ?? []}
                onChange={(types) => setFilterDraft({ ...filterDraft, types })}
              />
              <FilterOptions
                label={t('navigation.categories')}
                options={categories.map(({ id, name }) => ({ value: id, label: name }))}
                selected={filterDraft.categoryIds ?? []}
                onChange={(categoryIds) => setFilterDraft({ ...filterDraft, categoryIds })}
              />
              <FilterOptions
                label={t('navigation.instruments')}
                options={instruments.map(({ id, name }) => ({ value: id, label: name }))}
                selected={filterDraft.instrumentIds ?? []}
                onChange={(instrumentIds) => setFilterDraft({ ...filterDraft, instrumentIds })}
              />

              <label className="form-grid__field" htmlFor="filterSearch">{t('common.search')}</label>
              <input
                id="filterSearch"
                className="form-grid__input"
                type="text"
                value={filterDraft.search ?? ''}
                maxLength={255}
                onChange={(event) => setFilterDraft({ ...filterDraft, search: event.target.value })}
                placeholder={t('common.descriptionCategoryOrInstrument')}
              />

              <label className="form-grid__field" htmlFor="filterAutoAdjustmentsOnly">{t('common.automaticAdjustments')}</label>
              <label className="form-grid__input" htmlFor="filterAutoAdjustmentsOnly">
                <input
                  id="filterAutoAdjustmentsOnly"
                  type="checkbox"
                  checked={filterDraft.autoAdjustmentsOnly ?? false}
                  disabled={!hasConfig}
                  onChange={(event) => {
                    const autoAdjustmentsOnly = event.target.checked || undefined
                    setFilterDraft({ ...filterDraft, autoAdjustmentsOnly })
                    void onApplyFilters({ ...transactionFilters, search: transactionSearch, autoAdjustmentsOnly })
                  }}
                />
                {' '}{t('common.showOnlyOtherAdjustments')}
              </label>

                <div className="form-grid__actions">
                  <ActionButton className="button button--primary" type="submit" disabled={!hasConfig || isTransactionsLoading} icon="filter" label={t('common.applyFilters')} />
                  <ActionButton iconOnly type="button" onClick={clearFilters} disabled={!hasConfig} icon="reset" label={t('common.clearFilters')} />
                </div>
            </form>
          </div>
        </FormModal>
      ) : null}

      {transactionError ? <p className="message message--error">{transactionError}</p> : null}
      {transactionMessage ? <p className="message message--success">{transactionMessage}</p> : null}
      <div className="transaction-table-toolbar">
        <h3 className="transaction-table-toolbar__title">{t('navigation.transactions')}</h3>
        <div className="transaction-search">
          <input
            id="movementSearch"
            className="form-grid__input transaction-search__input"
            type="search"
            value={transactionSearch}
            maxLength={255}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t('common.search')}
            aria-label={t('common.searchTransactions')}
            disabled={!hasConfig}
          />
        </div>
      </div>

      <div className="table-wrap transaction-table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{t('common.date')}</th>
              <th>{t('field.type')}</th>
              <th>{t('field.amount')}</th>
              <th>{t('field.instrument')}</th>
              <th>{t('field.description')}</th>
              <th>{t('common.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {isTransactionsLoading ? (
              <tr>
                <td colSpan={6}>{t('common.loadingTransactions')}</td>
              </tr>
            ) : null}

            {!isTransactionsLoading && transactions.length === 0 ? (
              <tr>
                <td colSpan={6}>{t('common.noTransactionsRecorded')}</td>
              </tr>
            ) : null}

            {!isTransactionsLoading
              ? transactions.map((transaction) => 'transferDate' in transaction ? (
                <tr key={`card-payment-${transaction.id}`}>
                  <td>{formatIsoDate(transaction.transferDate)}</td>
                  <td>
                    <span
                      className="transaction-type transaction-type--card-payment"
                      role="img"
                      aria-label={t('common.creditCardPayment')}
                      title={t('common.creditCardPayment')}
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                        <path d="M8 3 4 7l4 4M4 7h16M16 21l4-4-4-4M20 17H4" />
                      </svg>
                    </span>
                  </td>
                  <td>{formatCurrency(transaction.amount)}</td>
                  <td>{transaction.sourceInstrumentName ?? '-'} → {transaction.destinationInstrumentName ?? '-'}</td>
                  <td>{transaction.description?.trim() || t('common.noDescription')}</td>
                  <td>
                    <ActionButton iconOnly type="button" icon="eye" label={t('common.viewDetails')} onClick={() => setSelectedMovement(transaction)} />
                  </td>
                </tr>
              ) : (
                <tr key={`transaction-${transaction.id}`}>
                  <td>{formatIsoDate(transaction.transactionDate)}</td>
                  <td>
                    <span
                      className={`transaction-type transaction-type--${transaction.type}`}
                      role="img"
                      aria-label={transaction.type === 'income' ? t('common.income') : t('common.expense')}
                      title={transaction.type === 'income' ? t('common.income') : t('common.expense')}
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                        <circle cx="12" cy="12" r="10" />
                        <path d="M8 12h8" />
                        {transaction.type === 'income' ? <path d="M12 8v8" /> : null}
                      </svg>
                    </span>
                  </td>
                  <td>{formatCurrency(transaction.amount)}</td>
                  <td>{transaction.instrumentName ?? '-'}</td>
                  <td>{transaction.description?.trim() || t('common.noDescription')}</td>
                  <td>
                    <div className="table__actions">
                      <ActionButton iconOnly type="button" icon="eye" label={t('common.viewDetails')} onClick={() => setSelectedMovement(transaction)} />
                      {transaction.sourceType === 'opening_balance' ? (
                        <span>{t('common.managedFromTheInstrument')}</span>
                      ) : (
                        <>
                          {transaction.type === 'expense' && transaction.sourceType === null ? (
                            <ActionButton iconOnly
                              className="button button--secondary"
                              type="button"
                              disabled={duplicatingTransactionId !== null}
                              onClick={async () => {
                                setDuplicatingTransactionId(transaction.id)
                                try {
                                  await onDuplicateTransactionToFamily(transaction)
                                } finally {
                                  setDuplicatingTransactionId(null)
                                }
                              }}
                              icon="copy"
                              label={duplicatingTransactionId === transaction.id ? t('common.copying') : t('common.copyToFamily')}
                            />
                          ) : null}
                          <ActionButton iconOnly className="button button--secondary" type="button" onClick={() => onTransactionEdit(transaction)}
                            icon="edit"
                            label={t('common.edit')}
                          />
                          <ActionButton iconOnly className="button button--danger" type="button" onClick={() => onTransactionDelete(transaction.id)}
                            icon="trash"
                            label={t('common.delete')}
                          />
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
              : null}
          </tbody>
        </table>
      </div>

      {selectedMovement !== null ? (
        <MovementDetailsModal movement={selectedMovement} onClose={() => setSelectedMovement(null)} />
      ) : null}

      <div className="transaction-pagination">
        <p className="card__subtitle">
          {transactionPagination.total === 0
            ? t('common.noTransactionsToDisplay')
            : t('transactions.showingOfTransactions', { firstVisibleTransaction, lastVisibleTransaction, total: transactionPagination.total })}
        </p>
        <nav className="transaction-pagination__controls" aria-label={t('common.transactionPagination')}>
          <ActionButton
            className="button button--secondary"
            type="button"
            disabled={isTransactionsLoading || transactionPagination.page <= 1}
            onClick={() => onPageChange(transactionPagination.page - 1)}
            icon="previous"
            label={t('common.previous')}
          />
          <span className="transaction-pagination__status">
            {t('field.page')}{' '}{transactionPagination.page} {t('common.of')}{' '}{transactionPagination.totalPages}
          </span>
          <ActionButton
            className="button button--secondary"
            type="button"
            disabled={isTransactionsLoading || transactionPagination.page >= transactionPagination.totalPages}
            onClick={() => onPageChange(transactionPagination.page + 1)}
            icon="next"
            label={t('common.next')}
          />
        </nav>
      </div>

      <div className="category-list">
        <article className="category-card">
          <header className="category-card__header">
            <div>
              <h3 className="category-card__title">{t('transactions.activeInterestFreeInstallmentPurchases')}</h3>
              <p className="category-card__meta">{t('transactions.monthlyBreakdownOfInterestFreeInstallmentPurchases')}</p>
            </div>
          </header>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('common.description')}</th>
                  <th>{t('field.instrument')}</th>
                  <th>{t('common.totalAmount')}</th>
                  <th>{t('common.monthly')}</th>
                  <th>{t('common.months')}</th>
                  <th>{t('navigation.home')}</th>
                </tr>
              </thead>
              <tbody>
                {activeMsiTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={6}>{t('transactions.noActiveInterestFreeInstallmentPurchases')}</td>
                  </tr>
                ) : null}

                {activeMsiTransactions.map((transaction) => (
                  <tr key={`msi-${transaction.id}`}>
                    <td>{transaction.description ?? t('common.interestFreePurchase')}</td>
                    <td>{transaction.instrumentName ?? '-'}</td>
                    <td>{formatCurrency(transaction.amount)}</td>
                    <td>{formatCurrency(transaction.msiMonthlyAmount)}</td>
                    <td>{transaction.msiRemaining ?? transaction.msiMonths ?? '-'}</td>
                    <td>{formatIsoDate(transaction.msiStartDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      </div>
    </section>
  )
}
