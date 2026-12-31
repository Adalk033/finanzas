import { t } from '../i18n/catalog'
import { useMemo, useState, type SyntheticEvent } from 'react'
import { useCardMovements } from './useCardMovements'
import { apiClient } from '../api/client'
import { EMPTY_TRANSACTION_FORM } from '../app/appHelpers'
import type {
  Category,
  FinancialInstrument,
  ReconciliationInput,
  TransactionInput,
} from '../types/domain'

type UseDebitCardsControllerParams = {
  instruments: FinancialInstrument[]
  categories: Category[]
  loadInstruments: () => Promise<void>
}

export function useDebitCardsController({
  instruments,
  categories,
  loadInstruments,
}: UseDebitCardsControllerParams) {
  const [selectedDebitCardId, setSelectedDebitCardId] = useState(0)
  const [debitCardMessage, setDebitCardMessage] = useState('')
  const [debitCardError, setDebitCardError] = useState('')
  const [debitCardMovementForm, setDebitCardMovementForm] = useState<TransactionInput>(
    EMPTY_TRANSACTION_FORM,
  )

  const debitCardInstruments = useMemo(
    () => instruments.filter((instrument) => instrument.type === 'debit_card' && instrument.isActive),
    [instruments],
  )
  const selectedDebitCard = debitCardInstruments.find((card) => card.id === selectedDebitCardId)
    ?? debitCardInstruments[0] ?? null
  const resolvedSelectedDebitCardId = selectedDebitCard?.id ?? 0
  const {
    movements: debitCardMovements, loading: isDebitCardMovementsLoading, error: movementError, load: loadDebitCardMovements,
  } = useCardMovements(resolvedSelectedDebitCardId)
  const debitCardMovementCategories = useMemo(() => {
    return categories.filter((category) => (
      category.isActive
      && (category.type === 'both' || category.type === debitCardMovementForm.type)
    ))
  }, [categories, debitCardMovementForm.type])
  const debitCardMovementSubcategories = useMemo(() => {
    return debitCardMovementCategories.find(
      (category) => category.id === debitCardMovementForm.categoryId,
    )?.subcategories.filter((subcategory) => subcategory.isActive) ?? []
  }, [debitCardMovementCategories, debitCardMovementForm.categoryId])

  const selectDebitCard = (cardId: number): void => {
    const card = debitCardInstruments.find((item) => item.id === cardId) ?? null
    setSelectedDebitCardId(cardId)
    setDebitCardError('')
    setDebitCardMessage('')
    setDebitCardMovementForm({
      ...EMPTY_TRANSACTION_FORM,
      instrumentId: cardId,
      currencyId: card?.currencyId ?? EMPTY_TRANSACTION_FORM.currencyId,
    })
  }

  const resetDebitCardMovementForm = (): void => {
    setDebitCardMovementForm({
      ...EMPTY_TRANSACTION_FORM,
      instrumentId: resolvedSelectedDebitCardId,
      currencyId: selectedDebitCard?.currencyId ?? EMPTY_TRANSACTION_FORM.currencyId,
    })
  }

  const handleDebitCardMovementSubmit = async (
    event: SyntheticEvent<HTMLFormElement>,
  ): Promise<boolean> => {
    event.preventDefault()
    if (selectedDebitCard === null) {
      setDebitCardError(t('feedback.selectADebitCard'))
      return false
    }

    setDebitCardError('')
    setDebitCardMessage('')
    const payload: TransactionInput = {
      ...debitCardMovementForm,
      instrumentId: selectedDebitCard.id,
      currencyId: selectedDebitCard.currencyId,
      categoryId: debitCardMovementForm.categoryId,
      subcategoryId: debitCardMovementForm.subcategoryId,
      type: debitCardMovementForm.type,
      description: debitCardMovementForm.description.trim(),
      notes: debitCardMovementForm.notes.trim(),
      isMsi: false,
      msiMonths: null,
      affectsBalance: true,
    }
    if (payload.amount <= 0) {
      setDebitCardError(t('feedback.enterAnAmountGreaterThanZero'))
      return false
    }
    if (!payload.transactionDate) {
      setDebitCardError(t('feedback.selectAValidDate'))
      return false
    }

    const result = await apiClient.createTransaction(payload)
    if (!result.success) {
      setDebitCardError(result.error ?? t('feedback.theTransactionCouldNotBeRecorded'))
      return false
    }

    setDebitCardMessage(payload.type === 'income'
      ? t('feedback.incomeRecordedSuccessfully')
      : t('feedback.expenseRecordedSuccessfully'))
    resetDebitCardMovementForm()
    await Promise.all([loadInstruments(), loadDebitCardMovements()])
    return true
  }

  const reconcileDebitCard = async (payload: ReconciliationInput): Promise<boolean> => {
    if (resolvedSelectedDebitCardId < 1) {
      setDebitCardError(t('feedback.selectADebitCard'))
      return false
    }

    setDebitCardError('')
    setDebitCardMessage('')
    const result = await apiClient.reconcileInstrument(resolvedSelectedDebitCardId, payload)
    if (!result.success) {
      setDebitCardError(result.error ?? t('feedback.theCardBalanceCouldNotBeReconciled'))
      return false
    }

    setDebitCardMessage(t('feedback.balanceReconciledWithAnAdjustmentRecordedInThe'))
    await Promise.all([loadInstruments(), loadDebitCardMovements()])
    return true
  }

  return {
    selectedDebitCardId: resolvedSelectedDebitCardId,
    selectedDebitCard,
    debitCardInstruments,
    debitCardMovements,
    isDebitCardMovementsLoading,
    debitCardMessage,
    debitCardError: debitCardError || movementError,
    debitCardMovementForm,
    debitCardMovementCategories,
    debitCardMovementSubcategories,
    selectDebitCard,
    setDebitCardMovementForm,
    resetDebitCardMovementForm,
    handleDebitCardMovementSubmit,
    loadDebitCardMovements,
    reconcileDebitCard,
  }
}
