import { t } from '../../i18n/catalog'
import { ActionButton } from '../ActionButton'
import { FormModal } from '../FormModal'
import { useState, type SyntheticEvent } from 'react'
import { formatIsoDate, getReminderTypeLabel } from '../../app/appHelpers'
import type { Reminder, ReminderInput, ReminderType } from '../../types/domain'
import { NumberInput } from '../NumberInput'

type RemindersSectionProps = {
  hasConfig: boolean
  reminderMessage: string
  reminderError: string
  editingReminderId: number | null
  reminderForm: ReminderInput
  reminders: Reminder[]
  isRemindersLoading: boolean
  pendingRemindersCount: number
  onReminderFormChange: (nextForm: ReminderInput) => void
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void
  onReset: () => void
  onReload: () => void
  onEdit: (reminder: Reminder) => void
  onMarkAsRead: (reminder: Reminder) => void
  onDismiss: (reminder: Reminder) => void
  onDismissAll: () => void
  onDeletePending: () => void
  onDeleteDismissed: () => void
  onDelete: (reminderId: number) => void
}

export function RemindersSection({
  hasConfig,
  reminderMessage,
  reminderError,
  editingReminderId,
  reminderForm,
  reminders,
  isRemindersLoading,
  pendingRemindersCount,
  onReminderFormChange,
  onSubmit,
  onReset,
  onReload,
  onEdit,
  onMarkAsRead,
  onDismiss,
  onDismissAll,
  onDeletePending,
  onDeleteDismissed,
  onDelete,
}: RemindersSectionProps) {
  const [isFormOpen, setIsFormOpen] = useState(false)
  const hasDismissedReminders = reminders.some((reminder) => reminder.isDismissed)

  return (
    <section className="card">
      <header className="card__header">
        <h2 className="card__title">{t('navigation.reminders')}</h2>
        <p className="card__subtitle">{t('reminders.manageAlertsForPaymentsStatementClosingDatesSubscriptions')}</p>
      </header>

      {reminderMessage ? <p className="message message--success">{reminderMessage}</p> : null}
      {reminderError ? <p className="message message--error">{reminderError}</p> : null}

      <div className="section-toolbar">
        <ActionButton className="button button--primary" type="button" onClick={() => { onReset(); setIsFormOpen(true) }}
          icon="plus"
          label={t('common.newReminder')}
        />
      </div>

      <div className="section-stack">
        {isFormOpen || editingReminderId !== null ? (
          <FormModal title={editingReminderId === null ? t('common.newReminder') : t('common.editReminder')} onClose={() => { onReset(); setIsFormOpen(false) }} error={reminderError} message={reminderMessage}>
              <p className="mini-card__subtitle">{t('reminders.scheduleAnAlertForAnImportantDate')}</p>
          <form className="reminder-form" onSubmit={onSubmit}>
            <label className="reminder-form__field" htmlFor="reminderTitle">
              <span>{t('field.title')}</span>
              <input id="reminderTitle" className="form-grid__input" type="text" value={reminderForm.title} onChange={(event) => onReminderFormChange({ ...reminderForm, title: event.target.value })} />
            </label>
            <div className="reminder-form__row">
              <label className="reminder-form__field" htmlFor="reminderDate">
                <span>{t('common.date')}</span>
                <input id="reminderDate" className="form-grid__input" type="date" value={reminderForm.reminderDate} onChange={(event) => onReminderFormChange({ ...reminderForm, reminderDate: event.target.value })} />
              </label>
              <label className="reminder-form__field" htmlFor="reminderType">
                <span>{t('field.type')}</span>
                <select id="reminderType" className="form-grid__input" value={reminderForm.type} onChange={(event) => onReminderFormChange({ ...reminderForm, type: event.target.value as ReminderType })}>
                  <option value="payment">{t('common.creditCardPayment')}</option>
                  <option value="cutoff">{t('common.statementClosing')}</option>
                  <option value="subscription">{t('common.subscription')}</option>
                  <option value="loan">{t('field.loan')}</option>
                  <option value="custom">{t('common.custom')}</option>
                </select>
              </label>
            </div>
            <label className="reminder-form__field" htmlFor="reminderDescription">
              <span>{t('field.description')}{' '}<small>{t('common.optional2')}</small></span>
              <textarea id="reminderDescription" className="form-grid__input" rows={3} value={reminderForm.description} onChange={(event) => onReminderFormChange({ ...reminderForm, description: event.target.value })} />
            </label>
            <details className="reminder-form__advanced">
              <summary>{t('common.linkToARecord')}{' '}<span>{t('common.optional2')}</span></summary>
              <div className="reminder-form__row">
                <label className="reminder-form__field" htmlFor="reminderReferenceId">
                  <span>{t('field.referenceId')}</span>
                  <NumberInput id="reminderReferenceId" className="form-grid__input" min={1} value={reminderForm.referenceId} emptyValue={null} onValueChange={(referenceId) => {
                    onReminderFormChange({ ...reminderForm, referenceId })
                  }} />
                </label>
                <label className="reminder-form__field" htmlFor="reminderReferenceType">
                  <span>{t('field.referenceType')}</span>
                  <input id="reminderReferenceType" className="form-grid__input" type="text" value={reminderForm.referenceType} onChange={(event) => onReminderFormChange({ ...reminderForm, referenceType: event.target.value })} />
                </label>
              </div>
            </details>
            <div className="form-grid__actions">
              <ActionButton className="button button--primary" type="submit" disabled={!hasConfig || isRemindersLoading}
                icon={editingReminderId === null ? 'save' : 'refresh'}
                label={editingReminderId === null ? t('common.saveReminder') : t('common.updateReminder')}
              />
              <ActionButton iconOnly className="button button--secondary" type="button" onClick={onReset} icon="reset" label={t('common.clear')} />
            </div>
          </form>
          </FormModal>
        ) : null}

        <article className="mini-card">
          <header className="mini-card__header">
            <h3 className="mini-card__title">{t('common.pendingRemindersAndActions')}</h3>
            <p className="mini-card__subtitle">{t('common.unreadPendingReminders')}{' '}{pendingRemindersCount}</p>
          </header>

          <div className="form-grid__actions">
            <ActionButton iconOnly
              className="button button--secondary"
              type="button"
              disabled={!hasConfig || isRemindersLoading}
              onClick={onReload}
              icon="refresh"
              label={isRemindersLoading ? t('common.loading') : t('common.reload')}
            />
            <ActionButton
              className="button button--secondary"
              type="button"
              disabled={!hasConfig || isRemindersLoading || !reminders.some((reminder) => !reminder.isDismissed)}
              onClick={onDismissAll}
              icon="dismiss"
              label={t('common.dismissAll')}
            />
            <ActionButton
              className="button button--danger"
              type="button"
              disabled={!hasConfig || isRemindersLoading || pendingRemindersCount === 0}
              onClick={onDeletePending}
              icon="trash"
              label={t('common.deletePending')}
            />
            <ActionButton
              className="button button--danger"
              type="button"
              disabled={!hasConfig || isRemindersLoading || !hasDismissedReminders}
              onClick={onDeleteDismissed}
              icon="trash"
              label={t('common.clearDismissed')}
            />
          </div>

          <div className="reminders-list" aria-live="polite">
            {isRemindersLoading ? <p className="reminders-list__empty">{t('common.loadingReminders')}</p> : null}
            {!isRemindersLoading && reminders.length === 0 ? <p className="reminders-list__empty">{t('common.noRemindersRecorded')}</p> : null}
            {!isRemindersLoading ? reminders.map((reminder) => (
              <article className="reminder-item" key={reminder.id}>
                <div className="reminder-item__content">
                  <div className="reminder-item__meta"><time dateTime={reminder.reminderDate}>{formatIsoDate(reminder.reminderDate)}</time><span>{getReminderTypeLabel(reminder.type)}</span></div>
                  <h4>{reminder.title}</h4>
                  {reminder.description ? <p>{reminder.description}</p> : null}
                </div>
                <div className="reminder-item__status">
                  {reminder.isDismissed ? <span className="badge badge--warning">{t('field.dismissed')}</span> : reminder.isRead ? <span className="badge badge--success">{t('field.read')}</span> : <span className="badge badge--info">{t('common.pending')}</span>}
                </div>
                <div className="reminder-item__actions">
                          <ActionButton iconOnly
                            className="button button--secondary"
                            type="button"
                            onClick={() => {
                              onEdit(reminder)
                            }}
                            icon="edit"
                            label={t('common.edit')}
                          />
                          <ActionButton iconOnly
                            className="button button--secondary"
                            type="button"
                            disabled={reminder.isRead}
                            onClick={() => {
                              onMarkAsRead(reminder)
                            }}
                            icon="check"
                            label={t('common.markAsRead')}
                          />
                          <ActionButton iconOnly
                            className="button button--secondary"
                            type="button"
                            disabled={reminder.isDismissed}
                            onClick={() => {
                              onDismiss(reminder)
                            }}
                            icon="dismiss"
                            label={t('common.dismiss')}
                          />
                          <ActionButton iconOnly
                            className="button button--danger"
                            type="button"
                            onClick={() => {
                              onDelete(reminder.id)
                            }}
                            icon="trash"
                            label={t('common.delete')}
                          />
                </div>
              </article>
            )) : null}
          </div>
        </article>
      </div>
    </section>
  )
}
