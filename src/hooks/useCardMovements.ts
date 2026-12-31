import { useCallback, useEffect, useRef, useState } from 'react'
import { apiClient } from '../api/client'
import { t } from '../i18n/catalog'
import type { Transaction } from '../types/domain'

export function useCardMovements(cardId: number) {
  const [page, setPage] = useState<{ id: number; items: Transaction[]; error: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const requestId = useRef(0)

  const load = useCallback(async (): Promise<void> => {
    const id = ++requestId.current
    if (!cardId) return
    setLoading(true)
    const result = await apiClient.getTransactions({ instrumentIds: [cardId] })
    if (id !== requestId.current) return
    setPage({
      id: cardId,
      items: result.data ?? [],
      error: result.success ? '' : result.error ?? t('feedback.cardTransactionsCouldNotBeLoaded'),
    })
    setLoading(false)
  }, [cardId])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => { if (active) return load() })
    return () => { active = false }
  }, [load])

  // A selection can change before the previous request returns.
  const current = page?.id === cardId ? page : null
  return {
    movements: current?.items ?? [],
    loading: Boolean(cardId) && (loading || !current),
    error: current?.error ?? '',
    load,
  }
}
