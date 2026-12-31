import { getLanguage, isLanguage, LANGUAGES, t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { useState } from 'react'
import { getLocalDatabaseBridge } from '../../app/localDatabaseBridge'
import type { DatabaseInfo } from '../../types/config'

type SettingsSectionProps = {
  info: DatabaseInfo | null
  isLoading: boolean
  error: string
  onRefresh: () => void
}

export function SettingsSection({
  info,
  isLoading,
  error,
  onRefresh,
}: SettingsSectionProps) {
  const [actionMessage, setActionMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [isActionRunning, setIsActionRunning] = useState(false)

  const [languageError, setLanguageError] = useState('')
  const [isChangingLanguage, setIsChangingLanguage] = useState(false)

  const changeLanguage = async (value: string): Promise<void> => {
    if (!isLanguage(value) || value === getLanguage()) return
    setIsChangingLanguage(true)
    setLanguageError('')
    try {
      window.sessionStorage.setItem('openLanguageSettings', 'true')
      const result = await window.languagePreferences?.set(value)
      if (result?.success) return
      window.sessionStorage.removeItem('openLanguageSettings')
      setLanguageError(result?.error ?? t('settings.languageSaveFailed'))
    } catch {
      setLanguageError(t('settings.languageSaveFailed'))
    }
    setIsChangingLanguage(false)
  }

  const runFileAction = async (
    action: 'backup' | 'restore' | 'exportCsv' | 'importCsv',
  ): Promise<void> => {
    const bridge = getLocalDatabaseBridge()
    if (!bridge || isChangingLanguage) return
    setIsActionRunning(true)
    setActionMessage('')
    setActionError('')
    const result = await bridge[action]()
    setIsActionRunning(false)
    if (!result.success) {
      setActionError(result.error ?? t('common.theOperationCouldNotBeCompleted'))
      return
    }
    if (result.canceled) return
    if (action === 'backup') setActionMessage(t('common.backupCreatedSuccessfully'))
    if (action === 'exportCsv') setActionMessage(t('common.transactionsExportedSuccessfully'))
    if (action === 'importCsv') {
      setActionMessage(t('settings.importComplete', { p0: result.imported ?? 0, p1: result.skipped ?? 0 }))
      onRefresh()
    }
    if (action === 'restore') {
      window.location.reload()
    }
  }

  return (
    <div className="section-stack">
      <section className="card">
        <header className="card__header">
          <h2 className="card__title">{t('navigation.settings')}</h2>
        </header>
        <div className="form-grid form-grid--inline">
          <label className="form-grid__field" htmlFor="appLanguage">{t('settings.language')}</label>
          <select
            id="appLanguage"
            className="form-grid__input"
            value={getLanguage()}
            disabled={isChangingLanguage || isActionRunning || !window.languagePreferences}
            onChange={(event) => void changeLanguage(event.target.value)}
          >
            {Object.entries(LANGUAGES).map(([code, entry]) => (
              <option key={code} value={code} lang={code}>{entry.name}</option>
            ))}
          </select>
        </div>
        {languageError ? <p className="message message--error" role="alert">{languageError}</p> : null}
      </section>

      <section className="card">
        <header className="card__header">
          <h2 className="card__title">{t('common.localDatabase')}</h2>
          <p className="card__subtitle">
            {t('settings.allFinancialInformationIsStoredOnThisDevice')}
          </p>
        </header>

        <div className="section-toolbar">
          <ActionButton iconOnly
            className="button button--secondary"
            type="button"
            disabled={isLoading}
            onClick={onRefresh}
            icon="refresh"
            label={isLoading ? t('common.checking') : t('common.refreshStatus')}
          />
          <ActionButton className="button button--secondary" type="button" disabled={isActionRunning || isChangingLanguage} onClick={() => void runFileAction('backup')}
            icon="backup"
            label={t('common.createBackup')}
          />
          <ActionButton className="button button--secondary" type="button" disabled={isActionRunning || isChangingLanguage} onClick={() => {
            if (window.confirm(t('settings.restoringWillReplaceYourCurrentDataASafety'))) {
              void runFileAction('restore')
            }
          }}
            icon="undo"
            label={t('common.restoreBackup')}
          />
          <ActionButton className="button button--secondary" type="button" disabled={isActionRunning || isChangingLanguage} onClick={() => void runFileAction('exportCsv')}
            icon="download"
            label={t('common.exportCsv')}
          />
          <ActionButton className="button button--secondary" type="button" disabled={isActionRunning || isChangingLanguage} onClick={() => void runFileAction('importCsv')}
            icon="upload"
            label={t('common.importCsv')}
          />
        </div>

        {info ? (
          <dl className="settings-database">
            <div className="settings-database__row">
              <dt>{t('common.status')}</dt>
              <dd>{t('common.readyToUse')}</dd>
            </div>
            <div className="settings-database__row">
              <dt>{t('common.file')}</dt>
              <dd>{info.path}</dd>
            </div>
            {info.automaticBackups ? (
              <div className="settings-database__row">
                <dt>{t('settings.automaticBackups')}</dt>
                <dd>
                  {info.automaticBackups.directory}
                  <p className="card__subtitle">
                    {t('settings.automaticBackupSchedule', { limit: info.automaticBackups.limit })}
                  </p>
                </dd>
              </div>
            ) : null}
            <div className="settings-database__row">
              <dt>{t('common.schemaVersion')}</dt>
              <dd>{info.schemaVersion}</dd>
            </div>
            <div className="settings-database__row">
              <dt>{t('common.journalMode')}</dt>
              <dd>{info.journalMode.toUpperCase()}</dd>
            </div>
            <div className="settings-database__row">
              <dt>{t('common.mainRecords')}</dt>
              <dd>
                {t('settings.recordCounts', { banks: info.banks, instruments: info.instruments, transactions: info.transactions })}
              </dd>
            </div>
          </dl>
        ) : null}

        {error ? <p className="message message--error">{error}</p> : null}
        {actionMessage ? <p className="message message--success">{actionMessage}</p> : null}
        {actionError ? <p className="message message--error">{actionError}</p> : null}
        <p className="card__subtitle">
          {t('settings.csvImportsUseInstrumentIdsToMatchTransactions')}
        </p>
      </section>
    </div>
  )
}
