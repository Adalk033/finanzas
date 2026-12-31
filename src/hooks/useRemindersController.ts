import { t } from '../i18n/catalog'
import { useState, type SyntheticEvent } from 'react'
import { apiClient } from '../api/client'
import { EMPTY_REMINDER_FORM } from '../app/appHelpers'
import type { Reminder, ReminderInput } from '../types/domain'

export function useRemindersController() {
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [isRemindersLoading, setIsRemindersLoading] = useState(false)
  const [reminderMessage, setReminderMessage] = useState('')
  const [reminderError, setReminderError] = useState('')
  const [reminderForm, setReminderForm] = useState<ReminderInput>(EMPTY_REMINDER_FORM)
  const [editingReminderId, setEditingReminderId] = useState<number | null>(null)
  const [pendingRemindersCount, setPendingRemindersCount] = useState(0)

  const loadReminders = async (): Promise<void> => {
    setIsRemindersLoading(true)
    setReminderError('')

    const [allResult, pendingResult] = await Promise.all([
      apiClient.getReminders(),
      apiClient.getPendingReminders(),
    ])

    if (!allResult.success) {
      setReminderError(allResult.error ?? t('feedback.remindersCouldNotBeLoaded'))
      setIsRemindersLoading(false)
      return
    }

    if (!pendingResult.success) {
      setReminderError(pendingResult.error ?? t('feedback.pendingRemindersCouldNotBeLoaded'))
      setIsRemindersLoading(false)
      return
    }

    setReminders(allResult.data ?? [])
    setPendingRemindersCount((pendingResult.data ?? []).length)
    setIsRemindersLoading(false)
  }

  const resetReminderEditor = (): void => {
    setReminderForm(EMPTY_REMINDER_FORM)
    setEditingReminderId(null)
  }

  const startReminderEdit = (reminder: Reminder): void => {
    setEditingReminderId(reminder.id)
    setReminderForm({
      title: reminder.title,
      description: reminder.description ?? '',
      reminderDate: reminder.reminderDate,
      type: reminder.type,
      referenceId: reminder.referenceId,
      referenceType: reminder.referenceType ?? '',
      isRead: reminder.isRead,
      isDismissed: reminder.isDismissed,
    })
  }

  const handleReminderSubmit = async (event: SyntheticEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    setReminderError('')
    setReminderMessage('')

    if (reminderForm.title.trim().length < 2) {
      setReminderError(t('feedback.theTitleMustContainAtLeast2Characters'))
      return
    }

    const payload: ReminderInput = {
      ...reminderForm,
      title: reminderForm.title.trim(),
      description: reminderForm.description.trim(),
      referenceType: reminderForm.referenceType.trim(),
    }

    if (editingReminderId === null) {
      const created = await apiClient.createReminder(payload)
      if (!created.success) {
        setReminderError(created.error ?? t('feedback.theReminderCouldNotBeCreated'))
        return
      }
      setReminderMessage(t('feedback.reminderCreatedSuccessfully'))
    } else {
      const updated = await apiClient.updateReminder(editingReminderId, payload)
      if (!updated.success) {
        setReminderError(updated.error ?? t('feedback.theReminderCouldNotBeUpdated'))
        return
      }
      setReminderMessage(t('feedback.reminderUpdatedSuccessfully'))
    }

    resetReminderEditor()
    await loadReminders()
  }

  const handleReminderDelete = async (reminderId: number): Promise<void> => {
    setReminderError('')
    setReminderMessage('')

    const deleted = await apiClient.deleteReminder(reminderId)
    if (!deleted.success) {
      setReminderError(deleted.error ?? t('feedback.theReminderCouldNotBeDeleted'))
      return
    }

    setReminderMessage(t('feedback.reminderDeletedSuccessfully'))
    if (editingReminderId === reminderId) {
      resetReminderEditor()
    }
    await loadReminders()
  }

  const handleReminderMarkAsRead = async (reminder: Reminder): Promise<void> => {
    setReminderError('')
    setReminderMessage('')

    const updated = await apiClient.updateReminder(reminder.id, {
      title: reminder.title,
      description: reminder.description ?? '',
      reminderDate: reminder.reminderDate,
      type: reminder.type,
      referenceId: reminder.referenceId,
      referenceType: reminder.referenceType ?? '',
      isRead: true,
      isDismissed: reminder.isDismissed,
    })

    if (!updated.success) {
      setReminderError(updated.error ?? t('feedback.theReminderCouldNotBeMarkedAsRead'))
      return
    }

    setReminderMessage(t('feedback.reminderMarkedAsRead'))
    await loadReminders()
  }

  const handleReminderDismiss = async (reminder: Reminder): Promise<void> => {
    setReminderError('')
    setReminderMessage('')

    const updated = await apiClient.updateReminder(reminder.id, {
      title: reminder.title,
      description: reminder.description ?? '',
      reminderDate: reminder.reminderDate,
      type: reminder.type,
      referenceId: reminder.referenceId,
      referenceType: reminder.referenceType ?? '',
      isRead: reminder.isRead,
      isDismissed: true,
    })

    if (!updated.success) {
      setReminderError(updated.error ?? t('feedback.theReminderCouldNotBeDismissed'))
      return
    }

    setReminderMessage(t('feedback.reminderDismissedSuccessfully'))
    await loadReminders()
  }

  const handleDismissAllReminders = async (): Promise<void> => {
    setReminderError('')
    setReminderMessage('')

    const result = await apiClient.dismissAllReminders()
    if (!result.success) {
      setReminderError(result.error ?? t('feedback.remindersCouldNotBeDismissed'))
      return
    }

    setReminderMessage(result.data?.dismissedCount === 1
      ? t('feedback.1ReminderDismissedSuccessfully')
      : t('feedback.remindersDismissedSuccessfully', { p0: result.data?.dismissedCount ?? 0 }))
    await loadReminders()
  }

  const handleDeletePendingReminders = async (): Promise<void> => {
    setReminderError('')
    setReminderMessage('')
    const wasEditingPending = reminders.some((reminder) => (
      reminder.id === editingReminderId && !reminder.isRead && !reminder.isDismissed
    ))

    const result = await apiClient.deletePendingReminders()
    if (!result.success) {
      setReminderError(result.error ?? t('feedback.pendingRemindersCouldNotBeDeleted'))
      return
    }

    if (wasEditingPending) resetReminderEditor()
    const deletedCount = result.data?.deletedCount ?? 0
    const dismissedCount = result.data?.dismissedCount ?? 0
    const deletedMessage = deletedCount === 1
      ? t('feedback.1ReminderDeleted')
      : t('feedback.remindersDeleted', { deletedCount })
    const dismissedMessage = dismissedCount === 1
      ? t('feedback.1AutomaticReminderDismissed')
      : t('feedback.automaticRemindersDismissed', { dismissedCount })
    setReminderMessage(dismissedCount > 0
      ? t('feedback.and', { deletedMessage, dismissedMessage })
      : t('feedback.message', { deletedMessage }))
    await loadReminders()
  }

  const handleDeleteDismissedReminders = async (): Promise<void> => {
    setReminderError('')
    setReminderMessage('')
    const wasEditingDismissedReminder = reminders.some((reminder) => (
      reminder.id === editingReminderId && reminder.isDismissed
    ))

    const result = await apiClient.deleteDismissedReminders()
    if (!result.success) {
      setReminderError(result.error ?? t('feedback.dismissedRemindersCouldNotBeDeleted'))
      return
    }

    if (wasEditingDismissedReminder) resetReminderEditor()
    setReminderMessage(result.data?.deletedCount === 1
      ? t('feedback.1DismissedReminderDeletedSuccessfully')
      : t('feedback.dismissedRemindersDeletedSuccessfully', { p0: result.data?.deletedCount ?? 0 }))
    await loadReminders()
  }

  return {
    reminders,
    isRemindersLoading,
    reminderMessage,
    reminderError,
    reminderForm,
    editingReminderId,
    pendingRemindersCount,
    setReminderForm,
    loadReminders,
    resetReminderEditor,
    startReminderEdit,
    handleReminderSubmit,
    handleReminderDelete,
    handleReminderMarkAsRead,
    handleReminderDismiss,
    handleDismissAllReminders,
    handleDeletePendingReminders,
    handleDeleteDismissedReminders,
  }
}
