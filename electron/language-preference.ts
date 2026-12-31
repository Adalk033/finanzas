import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_LANGUAGE, isLanguage, type Language } from '../src/i18n/catalog.js'

export function loadLanguage(profilePath: string): Language {
  try {
    const value: unknown = JSON.parse(readFileSync(join(profilePath, 'language.json'), 'utf8'))
    return isLanguage(value) ? value : DEFAULT_LANGUAGE
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('[language] could not read the saved preference')
    }
    return DEFAULT_LANGUAGE
  }
}

export function saveLanguage(profilePath: string, language: Language): void {
  const target = join(profilePath, 'language.json')
  const pending = target + '.tmp'
  try {
    writeFileSync(pending, JSON.stringify(language), { encoding: 'utf8', mode: 0o600 })
    renameSync(pending, target)
  } catch (error) {
    rmSync(pending, { force: true })
    throw error
  }
}
