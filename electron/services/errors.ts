import { t } from '../../src/i18n/catalog.js'

export class ValidationError extends Error {}

export class NotFoundError extends Error {}

export function safeError(error: unknown): string {
  if (error instanceof ValidationError || error instanceof NotFoundError) {
    return error.message
  }
  if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
    return t('validation.aRecordWithTheseDetailsAlreadyExists')
  }
  if (error instanceof Error && error.message.includes('FOREIGN KEY constraint failed')) {
    return t('validation.thisOperationCannotBeCompletedBecauseTheRecord')
  }
  return t('validation.theLocalDatabaseOperationCouldNotBeCompleted')
}
