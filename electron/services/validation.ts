import { t } from '../../src/i18n/catalog.js'
import { getValidationFieldLabel } from '../validation-labels.js'
import { toNumber } from './database-rows.js'
import { ValidationError } from './errors.js'

export type Input = Record<string, unknown>

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const ISO_MONTH = /^\d{4}-\d{2}$/
const MAX_FILTER_CHOICES = 250

export function requiredString(input: Input, key: string, maxLength: number): string {
  const value = typeof input[key] === 'string' ? input[key].trim() : ''
  if (!value || value.length > maxLength) {
    throw new ValidationError(t('validation.fieldLength', { p0: getValidationFieldLabel(key), maxLength }))
  }
  return value
}

export function optionalString(input: Input, key: string, maxLength: number): string | null {
  const raw = input[key]
  if (raw === null || raw === undefined || raw === '') {
    return null
  }
  if (typeof raw !== 'string' || raw.trim().length > maxLength) {
    throw new ValidationError(t('validation.invalidField', { p0: getValidationFieldLabel(key) }))
  }
  return raw.trim() || null
}

export function requiredInteger(input: Input, key: string, min = 1, max = Number.MAX_SAFE_INTEGER): number {
  const value = input[key]
  if (!Number.isInteger(value) || toNumber(value) < min || toNumber(value) > max) {
    throw new ValidationError(t('validation.integerRange', { p0: getValidationFieldLabel(key), min, max }))
  }
  return toNumber(value)
}

export function optionalInteger(input: Input, key: string, min = 1, max = Number.MAX_SAFE_INTEGER): number | null {
  const value = input[key]
  if (value === null || value === undefined || value === '') {
    return null
  }
  return requiredInteger(input, key, min, max)
}

export function requiredBoolean(input: Input, key: string, defaultValue?: boolean): boolean {
  const value = input[key]
  if (value === undefined && defaultValue !== undefined) {
    return defaultValue
  }
  if (typeof value !== 'boolean') {
    throw new ValidationError(t('validation.yesOrNo', { p0: getValidationFieldLabel(key) }))
  }
  return value
}

export function requiredEnum(input: Input, key: string, allowed: Set<string>): string {
  const value = input[key]
  if (typeof value !== 'string' || !allowed.has(value)) {
    throw new ValidationError(t('validation.allowedValue', { p0: getValidationFieldLabel(key) }))
  }
  return value
}

export function requiredDate(input: Input, key: string): string {
  const value = requiredString(input, key, 10)
  if (!ISO_DATE.test(value)) {
    throw new ValidationError(t('validation.dateFormat', { p0: getValidationFieldLabel(key) }))
  }
  const parsed = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new ValidationError(t('validation.invalidDate', { p0: getValidationFieldLabel(key) }))
  }
  return value
}

export function optionalDate(input: Input, key: string): string | null {
  if (input[key] === null || input[key] === undefined || input[key] === '') {
    return null
  }
  return requiredDate(input, key)
}

export function searchInteger(raw: string, key: string, min: number, max: number): number {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw new ValidationError(t('validation.positiveInteger', { p0: getValidationFieldLabel(key) }))
  }
  const value = Number(raw)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new ValidationError(t('validation.outOfRange', { p0: getValidationFieldLabel(key) }))
  }
  return value
}

export function filterChoices<Value>(url: URL, key: string, parse: (raw: string) => Value): Value[] {
  const values = url.searchParams.getAll(key)
  if (values.length > MAX_FILTER_CHOICES) {
    throw new ValidationError(t('validation.maxChoices', { p0: getValidationFieldLabel(key), p1: MAX_FILTER_CHOICES }))
  }
  return [...new Set(values.map(parse))]
}

export function integerFilterChoices(url: URL, key: string, min = 1, max = Number.MAX_SAFE_INTEGER): number[] {
  return filterChoices(url, key, (value) => searchInteger(value, key, min, max))
}

export function requiredMonth(value: string): string {
  if (!ISO_MONTH.test(value)) {
    throw new ValidationError(t('validation.theMonthMustUseTheYyyyMmFormat'))
  }
  const parsed = new Date(`${value}-01T00:00:00Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 7) !== value) {
    throw new ValidationError(t('validation.theMonthIsInvalid'))
  }
  return value
}

export function moneyToCents(value: unknown, key: string, allowZero = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ValidationError(t('validation.invalidAmount', { p0: getValidationFieldLabel(key) }))
  }
  const cents = Math.round((value + Number.EPSILON) * 100)
  if (cents < 0 || (!allowZero && cents === 0) || cents > 99_999_999_999) {
    throw new ValidationError(t('validation.outOfRange', { p0: getValidationFieldLabel(key) }))
  }
  return cents
}

export function optionalMoneyToCents(input: Input, key: string, allowZero = true): number | null {
  const value = input[key]
  if (value === null || value === undefined || value === '') {
    return null
  }
  return moneyToCents(value, key, allowZero)
}

export function optionalRate(input: Input, key: string): number | null {
  const value = input[key]
  if (value === null || value === undefined || value === '') {
    return null
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1000) {
    throw new ValidationError(t('validation.rateRange', { p0: getValidationFieldLabel(key) }))
  }
  return Math.round(value * 10_000) / 10_000
}

export function parseBody(body?: string): Input {
  if (!body) {
    throw new ValidationError(t('validation.aRequestBodyIsRequired'))
  }
  try {
    const parsed: unknown = JSON.parse(body)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('invalid')
    }
    return parsed as Input
  } catch {
    throw new ValidationError(t('validation.theRequestBodyDoesNotContainValidJson'))
  }
}
