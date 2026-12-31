import { t } from '../i18n/catalog'
import { useState, type SyntheticEvent } from 'react'
import { apiClient } from '../api/client'
import { EMPTY_BANK_FORM, toEditableBank } from '../app/appHelpers'
import type { Bank, BankInput } from '../types/domain'

type UseBanksControllerParams = {
  loadInstruments: () => Promise<void>
}

export function useBanksController({ loadInstruments }: UseBanksControllerParams) {
  const [banks, setBanks] = useState<Bank[]>([])
  const [isBanksLoading, setIsBanksLoading] = useState(false)
  const [bankMessage, setBankMessage] = useState('')
  const [bankError, setBankError] = useState('')
  const [bankForm, setBankForm] = useState<BankInput>(EMPTY_BANK_FORM)
  const [editingBankId, setEditingBankId] = useState<number | null>(null)

  const loadBanks = async (): Promise<void> => {
    setIsBanksLoading(true)
    setBankError('')

    const result = await apiClient.getBanks()

    if (!result.success) {
      setBankError(result.error ?? t('feedback.banksCouldNotBeLoaded'))
      setIsBanksLoading(false)
      return
    }

    setBanks(result.data ?? [])
    setIsBanksLoading(false)
  }

  const resetBankEditor = (): void => {
    setBankForm(EMPTY_BANK_FORM)
    setEditingBankId(null)
  }

  const startBankEdit = (bank: Bank): void => {
    setEditingBankId(bank.id)
    setBankForm(toEditableBank(bank))
  }

  const handleBankSubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setBankError('')
    setBankMessage('')

    const payload = {
      ...bankForm,
      name: bankForm.name.trim(),
    }

    if (editingBankId === null) {
      const created = await apiClient.createBank(payload)
      if (!created.success) {
        setBankError(created.error ?? t('feedback.theBankCouldNotBeCreated'))
        return
      }

      setBankMessage(t('feedback.bankCreatedSuccessfully'))
    } else {
      const updated = await apiClient.updateBank(editingBankId, payload)
      if (!updated.success) {
        setBankError(updated.error ?? t('feedback.theBankCouldNotBeUpdated'))
        return
      }

      setBankMessage(t('feedback.bankUpdatedSuccessfully'))
    }

    resetBankEditor()
    await loadBanks()
  }

  const handleBankDelete = async (id: number): Promise<void> => {
    setBankError('')
    setBankMessage('')

    const deleted = await apiClient.deleteBank(id)

    if (!deleted.success) {
      setBankError(deleted.error ?? t('feedback.theBankCouldNotBeDeleted'))
      return
    }

    setBankMessage(t('feedback.bankDeletedSuccessfully'))
    if (editingBankId === id) {
      resetBankEditor()
    }
    await loadBanks()
    await loadInstruments()
  }

  return {
    banks,
    isBanksLoading,
    bankMessage,
    bankError,
    bankForm,
    editingBankId,
    setBankForm,
    loadBanks,
    resetBankEditor,
    startBankEdit,
    handleBankSubmit,
    handleBankDelete,
  }
}
