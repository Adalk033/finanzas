export function addMonths(dateValue: string, count: number, preferredDay?: number | null): string {
  const date = new Date(`${dateValue}T00:00:00Z`)
  const targetMonth = date.getUTCMonth() + count
  const targetYear = date.getUTCFullYear() + Math.floor(targetMonth / 12)
  const normalizedMonth = ((targetMonth % 12) + 12) % 12
  const day = preferredDay ?? date.getUTCDate()
  const lastDay = new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate()
  return new Date(Date.UTC(targetYear, normalizedMonth, Math.min(day, lastDay))).toISOString().slice(0, 10)
}

export function addDays(dateValue: string, count: number): string {
  const date = new Date(`${dateValue}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}

export function nextMonthlyDateOnOrAfter(dateValue: string, day: number): string {
  const monthStart = `${dateValue.slice(0, 7)}-01`
  const currentMonthDate = addMonths(monthStart, 0, day)
  return currentMonthDate >= dateValue ? currentMonthDate : addMonths(monthStart, 1, day)
}

export function todayIso(): string {
  const now = new Date()
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}

export function boundedDate(year: number, month: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10)
}

export function latestCutOffDate(referenceDate: string, cutOffDay: number): string {
  const reference = new Date(`${referenceDate}T00:00:00Z`)
  let candidate = boundedDate(reference.getUTCFullYear(), reference.getUTCMonth(), cutOffDay)
  if (candidate > referenceDate) {
    candidate = addMonths(candidate, -1, cutOffDay)
  }
  return candidate
}
