import { t } from '../i18n/catalog'
import { useCallback, useEffect, useState } from 'react'
import { getLocalDatabaseBridge } from '../app/localDatabaseBridge'
import type { DatabaseInfo } from '../types/config'

export type DatabaseStatus = 'ready' | 'error' | 'checking' | 'unavailable'

export function useLocalDatabase() {
  const initialBridge = getLocalDatabaseBridge()
  const [info, setInfo] = useState<DatabaseInfo | null>(null)
  const [status, setStatus] = useState<DatabaseStatus>(
    initialBridge ? 'checking' : 'unavailable',
  )
  const [error, setError] = useState(
    initialBridge ? '' : t('feedback.theLocalDatabaseIsAvailableInTheDesktop'),
  )

  const refreshInfo = useCallback(async (): Promise<void> => {
    const bridge = getLocalDatabaseBridge()
    if (!bridge) {
      setInfo(null)
      setStatus('unavailable')
      setError(t('feedback.theLocalDatabaseIsAvailableInTheDesktop'))
      return
    }
    setStatus('checking')
    setError('')
    try {
      const nextInfo = await bridge.getInfo()
      setInfo(nextInfo)
      setStatus('ready')
    } catch {
      setInfo(null)
      setStatus('error')
      setError(t('feedback.theLocalDatabaseCouldNotBeOpened'))
    }
  }, [])

  useEffect(() => {
    const bridge = getLocalDatabaseBridge()
    if (!bridge) {
      return
    }
    let active = true
    void bridge.getInfo().then(
      (nextInfo) => {
        if (active) {
          setInfo(nextInfo)
          setStatus('ready')
        }
      },
      () => {
        if (active) {
          setStatus('error')
          setError(t('feedback.theLocalDatabaseCouldNotBeOpened'))
        }
      },
    )
    return () => {
      active = false
    }
  }, [])

  return {
    info,
    status,
    error,
    isLoading: status === 'checking',
    isReady: status === 'ready',
    refreshInfo,
  }
}
