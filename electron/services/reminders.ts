import type Database from 'better-sqlite3'
import { reminderText } from '../generated-messages.js'
import { getDatabase } from '../local-db.js'
import { type DbRow, asRow, requireEntity, toBoolean, toNullableNumber, toNumber } from './database-rows.js'
import { addDays, todayIso } from './dates.js'
import {
  type Input,
  optionalInteger,
  optionalString,
  requiredBoolean,
  requiredDate,
  requiredEnum,
  requiredString,
} from './validation.js'

const REMINDER_TYPES = new Set(['payment', 'cutoff', 'subscription', 'loan', 'custom'])

function mapReminder(row: DbRow): Record<string, unknown> {
  const isAutomatic = toBoolean(row.is_automatic)
  return {
    id: toNumber(row.id),
    ...reminderText(isAutomatic, row.reference_type, String(row.title), row.description == null ? null : String(row.description)),
    reminderDate: row.reminder_date,
    type: row.type,
    referenceId: toNullableNumber(row.reference_id),
    referenceType: row.reference_type ?? null,
    isRead: toBoolean(row.is_read),
    isDismissed: toBoolean(row.is_dismissed),
    isAutomatic,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function listReminders(db: Database.Database, pendingOnly: boolean): Record<string, unknown>[] {
  const where = pendingOnly ? 'WHERE is_read = 0 AND is_dismissed = 0' : ''
  return (db.prepare(`
    SELECT * FROM reminders ${where}
    ORDER BY is_dismissed, is_read, reminder_date, id
  `).all() as DbRow[]).map(mapReminder)
}

export function saveReminder(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const title = requiredString(body, 'title', 200)
  const description = optionalString(body, 'description', 2000)
  const reminderDate = requiredDate(body, 'reminderDate')
  const type = requiredEnum(body, 'type', REMINDER_TYPES)
  const referenceId = optionalInteger(body, 'referenceId')
  const referenceType = optionalString(body, 'referenceType', 30)
  const isRead = requiredBoolean(body, 'isRead', false)
  const isDismissed = requiredBoolean(body, 'isDismissed', false)
  if (id) {
    const previous = requireEntity(db, 'reminders', id)
    const previousTitle = String(previous.title)
    const previousDescription = previous.description == null ? null : String(previous.description)
    const shown = reminderText(toBoolean(previous.is_automatic), previous.reference_type, previousTitle, previousDescription)
    db.prepare(`
      UPDATE reminders
      SET title = ?, description = ?, reminder_date = ?, type = ?, reference_id = ?,
          reference_type = ?, is_read = ?, is_dismissed = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      title === shown.title ? previousTitle : title,
      description === shown.description ? previousDescription : description,
      reminderDate, type, referenceId, referenceType, Number(isRead), Number(isDismissed), id,
    )
  } else {
    const result = db.prepare(`
      INSERT INTO reminders (
        title, description, reminder_date, type, reference_id, reference_type,
        is_read, is_dismissed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      title, description, reminderDate, type, referenceId, referenceType,
      Number(isRead), Number(isDismissed),
    )
    id = Number(result.lastInsertRowid)
  }
  return mapReminder(asRow(db.prepare('SELECT * FROM reminders WHERE id = ?').get(id)))
}

export function deleteReminder(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'reminders', id)
  db.prepare('DELETE FROM reminders WHERE id = ?').run(id)
  return { id }
}

export function deletePendingReminders(db: Database.Database): { deletedCount: number; dismissedCount: number } {
  const operation = db.transaction(() => {
    const dismissed = db.prepare(`
      UPDATE reminders
      SET is_dismissed = 1, updated_at = datetime('now')
      WHERE is_read = 0 AND is_dismissed = 0 AND is_automatic = 1
    `).run()
    const deleted = db.prepare(`
      DELETE FROM reminders
      WHERE is_read = 0 AND is_dismissed = 0
    `).run()
    return { deletedCount: deleted.changes, dismissedCount: dismissed.changes }
  })
  return operation()
}

export function deleteDismissedReminders(db: Database.Database): { deletedCount: number } {
  const result = db.prepare(`
    DELETE FROM reminders
    WHERE is_dismissed = 1
  `).run()
  return { deletedCount: result.changes }
}

export function dismissAllReminders(db: Database.Database): { dismissedCount: number } {
  const result = db.prepare(`
    UPDATE reminders
    SET is_dismissed = 1, updated_at = datetime('now')
    WHERE is_dismissed = 0
  `).run()
  return { dismissedCount: result.changes }
}

export function ensureAutomaticReminders(db: Database.Database): void {
  const until = addDays(todayIso(), 7)
  const exists = db.prepare(`
    SELECT id FROM reminders
    WHERE type = ? AND reference_type = ? AND reference_id = ? AND reminder_date = ?
    LIMIT 1
  `)
  const insert = db.prepare(`
    INSERT INTO reminders (
      title, description, reminder_date, type, reference_id, reference_type, is_automatic
    ) VALUES (?, ?, ?, ?, ?, ?, 1)
  `)
  const statements = db.prepare(`
    SELECT st.id, st.payment_due_date, i.name
    FROM credit_card_statements st
    JOIN financial_instruments i ON i.id = st.instrument_id
    WHERE st.is_paid = 0
      AND st.total_amount_cents > COALESCE(st.paid_amount_cents, 0) + st.reconciliation_applied_cents
      AND st.payment_due_date <= ?
  `).all(until) as Array<{ id: number; payment_due_date: string; name: string }>
  for (const statement of statements) {
    if (!exists.get('payment', 'statement', statement.id, statement.payment_due_date)) {
      insert.run(
        `Pago de tarjeta: ${statement.name}`,
        'Tienes un estado de cuenta pendiente.',
        statement.payment_due_date,
        'payment',
        statement.id,
        'statement',
      )
    }
  }
  const loanPayments = db.prepare(`
    SELECT p.id, p.payment_date, l.name
    FROM loan_payments p
    JOIN loans l ON l.id = p.loan_id
    WHERE p.is_paid = 0 AND l.is_active = 1 AND p.payment_date <= ?
  `).all(until) as Array<{ id: number; payment_date: string; name: string }>
  for (const payment of loanPayments) {
    if (!exists.get('loan', 'loan_payment', payment.id, payment.payment_date)) {
      insert.run(
        `Cuota de prestamo: ${payment.name}`,
        'Tienes una cuota de prestamo proxima.',
        payment.payment_date,
        'loan',
        payment.id,
        'loan_payment',
      )
    }
  }
  const subscriptions = db.prepare(`
    SELECT id, name, next_billing
    FROM subscriptions
    WHERE is_active = 1 AND next_billing IS NOT NULL AND next_billing <= ?
  `).all(until) as Array<{ id: number; name: string; next_billing: string }>
  for (const subscription of subscriptions) {
    if (!exists.get('subscription', 'subscription', subscription.id, subscription.next_billing)) {
      insert.run(
        `Suscripcion: ${subscription.name}`,
        'Se aproxima un cargo recurrente.',
        subscription.next_billing,
        'subscription',
        subscription.id,
        'subscription',
      )
    }
  }
}

export function getDueReminderNotifications(): Array<{ id: number; title: string; body: string }> {
  const db = getDatabase()
  return (db.prepare(`
    SELECT id, title, description, is_automatic, reference_type
    FROM reminders
    WHERE is_read = 0 AND is_dismissed = 0 AND reminder_date <= ?
    ORDER BY reminder_date, id
    LIMIT 10
  `).all(todayIso()) as Array<{
    id: number; title: string; description: string | null; is_automatic: number; reference_type: string | null
  }>).map((row) => {
    const text = reminderText(Boolean(row.is_automatic), row.reference_type, row.title, row.description)
    return { id: row.id, title: text.title, body: text.description ?? '' }
  })
}
