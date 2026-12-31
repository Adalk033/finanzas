import { t } from '../i18n/catalog'
import { useEffect, useMemo, useRef, useState, type SyntheticEvent } from 'react'
import { apiClient } from '../api/client'
import {
  EMPTY_TRANSACTION_FILTERS,
  EMPTY_TRANSACTION_FORM,
  EMPTY_TRANSFER_FORM,
  localDateInputValue,
} from '../app/appHelpers'
import type {
  Category,
  FinancialInstrument,
  Transaction,
  Movement,
  TransactionFilters,
  TransactionInput,
  TransactionType,
  TransferInput,
} from '../types/domain'
import { useAppliedFilters } from './useAppliedFilters'

type UseTransactionsControllerParams = {
  instruments: FinancialInstrument[]
  categories: Category[]
  loadInstruments: () => Promise<void>
}

const NO_BALANCE_IMPACT_NOTE_PREFIX = 'NO_BALANCE_IMPACT:'
const TRANSACTION_SEARCH_DEBOUNCE_MS = 250

export function useTransactionsController({
  instruments,
  categories,
  loadInstruments,
}: UseTransactionsControllerParams) {
  const [transactions, setTransactions] = useState<Movement[]>([])
  const [isTransactionsLoading, setIsTransactionsLoading] = useState(false)
  const [transactionMessage, setTransactionMessage] = useState('')
  const [transactionError, setTransactionError] = useState('')
  const [transactionForm, setTransactionForm] = useState<TransactionInput>(EMPTY_TRANSACTION_FORM)
  const [editingTransactionId, setEditingTransactionId] = useState<number | null>(null)
  const [isEditorOpen, setIsEditorOpen] = useState(false)
  const lastInstrument = useRef<number | null>(null)
  const { appliedFilters: transactionFilters, getRequestedFilters, runFilterQuery } = useAppliedFilters(EMPTY_TRANSACTION_FILTERS)
  const [transactionSearch, setTransactionSearch] = useState('')
  const [activeMsiTransactions, setActiveMsiTransactions] = useState<Transaction[]>([])
  const [transactionPagination, setTransactionPagination] = useState({
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 1,
  })
  const [excludeFromBalance, setExcludeFromBalance] = useState(false)
  const [cardPaymentForm, setCardPaymentForm] = useState<TransferInput>({
    ...EMPTY_TRANSFER_FORM,
    type: 'card_payment',
  })
  const [cardPaymentMessage, setCardPaymentMessage] = useState('')
  const [cardPaymentError, setCardPaymentError] = useState('')
  const transactionSearchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const requestedPage = useRef(1)

  const clearTransactionSearchTimeout = (): void => {
    if (transactionSearchTimeoutRef.current !== null) {
      clearTimeout(transactionSearchTimeoutRef.current)
      transactionSearchTimeoutRef.current = null
    }
  }

  useEffect(() => {
    return () => {
      if (transactionSearchTimeoutRef.current !== null) {
        clearTimeout(transactionSearchTimeoutRef.current)
      }
    }
  }, [])

  const stripNoBalancePrefix = (notes: string): string => {
    if (!notes.startsWith(NO_BALANCE_IMPACT_NOTE_PREFIX)) {
      return notes
    }

    return notes.slice(NO_BALANCE_IMPACT_NOTE_PREFIX.length).trimStart()
  }

  const buildNotesWithBalanceFlag = (notes: string, excluded: boolean): string => {
    const cleanNotes = stripNoBalancePrefix(notes.trim())

    if (!excluded) {
      return cleanNotes
    }

    return cleanNotes.length > 0
      ? `${NO_BALANCE_IMPACT_NOTE_PREFIX} ${cleanNotes}`
      : NO_BALANCE_IMPACT_NOTE_PREFIX
  }

  const isExcludedByNotes = (notes: string | null): boolean => {
    return (notes ?? '').startsWith(NO_BALANCE_IMPACT_NOTE_PREFIX)
  }

  const selectedTransactionInstrumentId = transactionForm.instrumentId || (instruments.find((item) => item.isActive)?.id ?? 0)
  const selectedTransactionCategoryId = transactionForm.categoryId

  const selectedTransactionInstrument = useMemo(() => {
    return instruments.find((instrument) => instrument.id === selectedTransactionInstrumentId) ?? null
  }, [instruments, selectedTransactionInstrumentId])

  const creditCardInstruments = useMemo(
    () => instruments.filter((instrument) => instrument.type === 'credit_card' && instrument.isActive),
    [instruments],
  )
  const cardPaymentSourceInstruments = useMemo(
    () => instruments.filter(
      (instrument) => (instrument.type === 'account' || instrument.type === 'debit_card') && instrument.isActive,
    ),
    [instruments],
  )
  const selectedCardPaymentCardId = cardPaymentForm.destinationInstrumentId
    && creditCardInstruments.some((instrument) => instrument.id === cardPaymentForm.destinationInstrumentId)
    ? cardPaymentForm.destinationInstrumentId
    : creditCardInstruments[0]?.id ?? 0
  const selectedCardPaymentCard = creditCardInstruments.find(
    (instrument) => instrument.id === selectedCardPaymentCardId,
  ) ?? null
  const compatibleCardPaymentSources = useMemo(
    () => cardPaymentSourceInstruments.filter(
      (instrument) => selectedCardPaymentCard === null
        || instrument.currencyId === selectedCardPaymentCard.currencyId,
    ),
    [cardPaymentSourceInstruments, selectedCardPaymentCard],
  )
  const selectedCardPaymentSourceId = cardPaymentForm.sourceInstrumentId
    && compatibleCardPaymentSources.some((instrument) => instrument.id === cardPaymentForm.sourceInstrumentId)
    ? cardPaymentForm.sourceInstrumentId
    : compatibleCardPaymentSources[0]?.id ?? 0

  const transactionSubcategoryOptions = useMemo(() => {
    if (!selectedTransactionCategoryId) {
      return []
    }

    return categories.find((category) => category.id === selectedTransactionCategoryId)?.subcategories ?? []
  }, [categories, selectedTransactionCategoryId])

  const queryTransactions = async (filters: TransactionFilters, page: number): Promise<boolean> => {
    requestedPage.current = page
    setIsTransactionsLoading(true)
    setTransactionError('')

    const result = await runFilterQuery(filters, (query) => apiClient.getTransactionsPage(query, page))
    if (!result) return false
    setIsTransactionsLoading(false)

    if (!result.success) {
      requestedPage.current = transactionPagination.page
      setTransactionError(result.error ?? t('feedback.transactionsCouldNotBeLoaded'))
      return false
    }

    const transactionPage = result.data
    const resolvedPage = transactionPage?.page ?? page
    requestedPage.current = resolvedPage
    setTransactions(transactionPage?.transactions ?? [])
    setActiveMsiTransactions(transactionPage?.activeMsiTransactions ?? [])
    setTransactionPagination({
      page: resolvedPage,
      pageSize: transactionPage?.pageSize ?? 10,
      total: transactionPage?.total ?? 0,
      totalPages: transactionPage?.totalPages ?? 1,
    })
    return true
  }

  const loadTransactions = async (page = requestedPage.current): Promise<void> => {
    await queryTransactions(getRequestedFilters(), page)
  }

  const handleCardPaymentDestinationChange = (cardId: number): void => {
    const card = creditCardInstruments.find((instrument) => instrument.id === cardId) ?? null
    const nextSources = cardPaymentSourceInstruments.filter(
      (instrument) => card === null || instrument.currencyId === card.currencyId,
    )
    setCardPaymentForm((previous) => ({
      ...previous,
      destinationInstrumentId: cardId,
      sourceInstrumentId: nextSources[0]?.id ?? 0,
      currencyId: card?.currencyId ?? EMPTY_TRANSFER_FORM.currencyId,
    }))
  }

  const resetCardPaymentForm = (): void => {
    const card = creditCardInstruments[0] ?? null
    const source = cardPaymentSourceInstruments.find(
      (instrument) => card === null || instrument.currencyId === card.currencyId,
    )
    setCardPaymentForm({
      ...EMPTY_TRANSFER_FORM,
      sourceInstrumentId: source?.id ?? 0,
      destinationInstrumentId: card?.id ?? 0,
      currencyId: card?.currencyId ?? EMPTY_TRANSFER_FORM.currencyId,
      type: 'card_payment',
    })
  }

  const handleCardPaymentSubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setCardPaymentError('')
    setCardPaymentMessage('')

    const payload: TransferInput = {
      ...cardPaymentForm,
      sourceInstrumentId: selectedCardPaymentSourceId,
      destinationInstrumentId: selectedCardPaymentCardId,
      currencyId: selectedCardPaymentCard?.currencyId ?? cardPaymentForm.currencyId,
      type: 'card_payment',
      statementId: null,
      loanId: null,
      description: cardPaymentForm.description.trim()
        || t('feedback.paymentTo', { p0: selectedCardPaymentCard?.name ?? 'tarjeta' }),
      notes: cardPaymentForm.notes.trim(),
    }

    if (payload.sourceInstrumentId < 1 || payload.destinationInstrumentId < 1) {
      setCardPaymentError(t('feedback.selectADebitAccountAndACreditCard'))
      return
    }
    if (payload.amount <= 0 || !payload.transferDate) {
      setCardPaymentError(t('feedback.enterAValidPaymentAmountAndDate'))
      return
    }

    const result = await apiClient.createTransfer(payload)
    if (!result.success) {
      setCardPaymentError(result.error ?? t('feedback.thePaymentCouldNotBeRecorded'))
      return
    }

    setCardPaymentMessage(t('feedback.paymentRecordedAndAppliedToTheCard'))
    resetCardPaymentForm()
    await Promise.all([loadInstruments(), loadTransactions(1)])
  }

  const resetTransactionForm = (keepContext = false): void => {
    const active = instruments.filter((item) => item.isActive)
    const instrument = active.find((item) => item.id === lastInstrument.current) ?? active[0]
    setEditingTransactionId(null)
    setExcludeFromBalance(false)
    setTransactionForm({
      ...EMPTY_TRANSACTION_FORM,
      transactionDate: keepContext ? transactionForm.transactionDate : localDateInputValue(),
      type: keepContext ? transactionForm.type : 'expense',
      instrumentId: instrument?.id ?? 0,
      currencyId: instrument?.currencyId ?? 1,
    })
  }

  const openTransaction = (): void => {
    resetTransactionForm()
    setTransactionError('')
    setTransactionMessage('')
    setIsEditorOpen(true)
  }

  const closeTransaction = (): void => {
    setIsEditorOpen(false)
    setTransactionError('')
    resetTransactionForm()
  }

  const startTransactionEdit = (transaction: Transaction): void => {
    setTransactionError('')
    setTransactionMessage('')
    setIsEditorOpen(true)
    setEditingTransactionId(transaction.id)
    setExcludeFromBalance(!transaction.affectsBalance || isExcludedByNotes(transaction.notes))
    setTransactionForm({
      instrumentId: transaction.instrumentId,
      categoryId: transaction.categoryId,
      subcategoryId: transaction.subcategoryId,
      currencyId: transaction.currencyId,
      type: transaction.type,
      amount: transaction.amount,
      description: transaction.description ?? '',
      transactionDate: transaction.transactionDate,
      notes: stripNoBalancePrefix(transaction.notes ?? ''),
      isMsi: transaction.isMsi,
      msiMonths: transaction.msiMonths,
      affectsBalance: transaction.affectsBalance,
    })
  }

  const handleTransactionTypeChange = (nextType: TransactionType): void => {
    setTransactionForm((previous) => ({
      ...previous,
      type: nextType,
      categoryId: null,
      subcategoryId: null,
      isMsi: nextType === 'expense' ? previous.isMsi : false,
      msiMonths: nextType === 'expense' ? previous.msiMonths : null,
    }))

    if (nextType !== 'expense') {
      setExcludeFromBalance(false)
    }
  }

  const handleTransactionSubmit = async (saveAnother: boolean): Promise<boolean> => {
    setTransactionError('')
    setTransactionMessage('')

    const canExcludeFromBalance = transactionForm.type === 'expense' && selectedTransactionInstrument?.type === 'credit_card'

    const payload: TransactionInput = {
      ...transactionForm,
      instrumentId: selectedTransactionInstrumentId,
      currencyId: selectedTransactionInstrument?.currencyId ?? transactionForm.currencyId,
      categoryId: selectedTransactionCategoryId,
      subcategoryId: transactionForm.subcategoryId,
      description: transactionForm.description.trim(),
      notes: buildNotesWithBalanceFlag(transactionForm.notes, false),
      affectsBalance: !(canExcludeFromBalance && excludeFromBalance),
      isMsi: canExcludeFromBalance && transactionForm.isMsi,
      msiMonths: canExcludeFromBalance && transactionForm.isMsi ? transactionForm.msiMonths : null,
    }

    if (!selectedTransactionInstrument?.isActive) {
      setTransactionError(t('feedback.selectAValidInstrument'))
      return false
    }

    if (!payload.transactionDate) {
      setTransactionError(t('feedback.selectAValidDate'))
      return false
    }

    if (payload.amount <= 0) {
      setTransactionError(t('feedback.enterAnAmountGreaterThanZero'))
      return false
    }

    if (editingTransactionId !== null) {
      const updated = await apiClient.updateTransaction(editingTransactionId, payload)

      if (!updated.success) {
        setTransactionError(updated.error ?? t('feedback.theTransactionCouldNotBeUpdated'))
        return false
      }

      setTransactionMessage(t('feedback.transactionUpdatedSuccessfully'))
      closeTransaction()
      return true
    }

    const created = await apiClient.createTransaction(payload)

    if (!created.success) {
      setTransactionError(created.error ?? t('feedback.theTransactionCouldNotBeCreated'))
      return false
    }

    setTransactionMessage(t('feedback.transactionCreatedSuccessfully'))
    lastInstrument.current = payload.instrumentId
    if (saveAnother) resetTransactionForm(true)
    else closeTransaction()
    requestedPage.current = 1
    return true
  }

  const handleTransactionDelete = async (id: number): Promise<void> => {
    setTransactionError('')
    setTransactionMessage('')

    const deleted = await apiClient.deleteTransaction(id)

    if (!deleted.success) {
      setTransactionError(deleted.error ?? t('feedback.theTransactionCouldNotBeDeleted'))
      return
    }

    setTransactionMessage(t('feedback.transactionDeletedSuccessfully'))
    await loadInstruments()
    await loadTransactions()
  }

  const applyTransactionFilters = async (filters: TransactionFilters): Promise<boolean> => {
    clearTransactionSearchTimeout()
    const search = filters.search?.trim() ?? ''
    setTransactionSearch(search)
    return queryTransactions({ ...filters, search }, 1)
  }

  const handleTransactionSearchChange = (search: string): void => {
    setTransactionSearch(search)
    clearTransactionSearchTimeout()
    transactionSearchTimeoutRef.current = setTimeout(() => {
      transactionSearchTimeoutRef.current = null
      void queryTransactions({ ...getRequestedFilters(), search: search.trim() }, 1)
    }, TRANSACTION_SEARCH_DEBOUNCE_MS)
  }

  const handleDuplicateTransactionToFamily = async (id: number): Promise<void> => {
    setTransactionError('')
    setTransactionMessage('')
    const result = await apiClient.duplicateTransactionToFamily(id)
    if (!result.success) {
      setTransactionError(result.error ?? t('feedback.theExpenseCouldNotBeCopiedToFamily'))
      return
    }
    setTransactionMessage(t('feedback.expenseCopiedToFamilyTheOriginalTransactionAnd'))
  }

  const changeTransactionPage = (page: number): void => {
    void loadTransactions(page)
  }

  return {
    isEditorOpen,
    openTransaction,
    closeTransaction,
    transactions,
    isTransactionsLoading,
    transactionMessage,
    transactionError,
    transactionForm,
    editingTransactionId,
    cardPaymentForm,
    cardPaymentMessage,
    cardPaymentError,
    creditCardInstruments,
    compatibleCardPaymentSources,
    selectedCardPaymentCardId,
    selectedCardPaymentSourceId,
    transactionFilters,
    transactionSearch,
    selectedTransactionInstrumentId,
    selectedTransactionCategoryId,
    selectedTransactionInstrument,
    transactionSubcategoryOptions,
    activeMsiTransactions,
    transactionPagination,
    excludeFromBalance,
    setTransactionForm,
    setExcludeFromBalance,
    handleTransactionSearchChange,
    loadTransactions,
    setCardPaymentForm,
    handleCardPaymentDestinationChange,
    handleCardPaymentSubmit,
    resetCardPaymentForm,
    startTransactionEdit,
    resetTransactionForm,
    handleTransactionTypeChange,
    handleTransactionSubmit,
    handleTransactionDelete,
    handleDuplicateTransactionToFamily,
    applyTransactionFilters,
    changeTransactionPage,
  }
}
