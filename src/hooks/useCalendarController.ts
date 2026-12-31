import { useRef, useState } from 'react'
import { apiClient } from '../api/client'
import { t } from '../i18n/catalog'
import type { DashboardFutureExpensePoint } from '../types/domain'

export function useCalendarController() {
  const [months, setMonths] = useState<DashboardFutureExpensePoint[]>([])
  const [error, setError] = useState('')
  const requestId = useRef(0)

  const loadCalendar = async (): Promise<void> => {
    const id = ++requestId.current
    const result = await apiClient.getDashboardFutureExpenses()
    if (id !== requestId.current) return
    if (!result.success || !result.data?.length) {
      setMonths([])
      setError(result.error ?? t('calendar.loadError'))
      return
    }
    setError('')
    setMonths(result.data)
  }

  return { months, error, loadCalendar }
}
