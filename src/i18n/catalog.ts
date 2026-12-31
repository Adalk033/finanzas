import en from './en.json' with { type: 'json' }
import es from './es.json' with { type: 'json' }

export const LANGUAGES = {
  en: { name: 'English', locale: 'en-US' },
  es: { name: 'Español', locale: 'es-MX' },
} as const

export type Language = keyof typeof LANGUAGES
export type MessageKey = keyof typeof en

export const DEFAULT_LANGUAGE: Language = 'en'

const catalogs: Record<Language, Partial<Record<MessageKey, string>>> = { en, es }
let language: Language = DEFAULT_LANGUAGE

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(LANGUAGES, value)
}

export function getLanguage(): Language {
  return language
}

export function setLanguage(value: Language): void {
  language = value
}

export function getLocale(): string {
  return LANGUAGES[language].locale
}

export function t(key: MessageKey, params: Record<string, string | number> = {}): string {
  const message = catalogs[language][key] ?? en[key]
  return message.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : placeholder)
}
