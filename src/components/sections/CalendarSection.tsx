import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatCurrency, formatIsoDate } from '../../app/appHelpers'
import { getLocale, t } from '../../i18n/catalog'
import type { CalendarEntry, DashboardFutureExpensePoint } from '../../types/domain'
import { ActionButton } from '../ActionButton'
import './CalendarSection.css'

type CalendarSectionProps = {
  months: DashboardFutureExpensePoint[]
  error: string
  loadCalendar: () => Promise<void>
}

const eventLabels: Record<CalendarEntry['type'], string> = {
  income: t('common.income'),
  subscription: t('common.subscription'),
  fixed_expense: t('common.fixedExpense'),
  card_payment: t('common.cardPayment'),
  loan_payment: t('common.loan'),
}
const monthLabel = new Intl.DateTimeFormat(getLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' })
const weekday = new Intl.DateTimeFormat(getLocale(), { weekday: 'short', timeZone: 'UTC' })
const weekdays = Array.from({ length: 7 }, (_, index) => weekday.format(Date.UTC(2024, 0, index + 1)))

export function CalendarSection({ months, error, loadCalendar }: CalendarSectionProps) {
  const [selectedMonth, setSelectedMonth] = useState('')
  const [selectedDate, setSelectedDate] = useState('')
  const index = Math.max(0, months.findIndex((month) => month.start === selectedMonth))
  const month = months[index]
  const changeMonth = (start: string) => {
    setSelectedMonth(start)
    setSelectedDate('')
  }
  const selected = month?.days.find((day) => day.date === selectedDate && day.closingBalance !== null)
  const entries = selected ? selected.entries : month?.days.flatMap((day) => day.entries) ?? []
  const offset = month ? (new Date(month.start).getUTCDay() + 6) % 7 : 0
  return (
    <section className="card calendar">
      <header className="calendar__header">
        <div>
          <h2 className="card__title">{t('calendar.title')}</h2>
          <p className="card__subtitle">{t('calendar.description')}</p>
        </div>
        <ActionButton iconOnly icon="refresh" label={t('common.reload')} onClick={() => void loadCalendar()} />
      </header>
      {error && <p role="alert" className="message message--error">{error}</p>}
      {month && <>
        <div className="calendar__toolbar">
          <ActionButton iconOnly icon="previous" label={t('common.previous')} disabled={!index}
            onClick={() => changeMonth(months[index - 1].start)} />
          <select className="form-grid__input" aria-label={t('calendar.chooseMonth')} value={month.start}
            onChange={(event) => changeMonth(event.target.value)}>
            {months.map((item) => <option key={item.start} value={item.start}>{monthLabel.format(new Date(item.start))}</option>)}
          </select>
          <ActionButton iconOnly icon="next" label={t('common.next')} disabled={index === months.length - 1}
            onClick={() => changeMonth(months[index + 1].start)} />
          <button className="button button--secondary" type="button" onClick={() => {
            changeMonth(months[0].start)
            setSelectedDate(month.asOf)
          }}>{t('calendar.today')}</button>
        </div>
        <dl className="calendar__totals">
          <div><dt>{t('calendar.income')}</dt><dd className="calendar__income">{formatCurrency(month.recurringIncome)}</dd></div>
          <div><dt>{t('calendar.payments')}</dt><dd className="calendar__payment">{formatCurrency(month.total)}</dd></div>
          <div><dt>{t('calendar.closing')}</dt><dd className={month.projectedAvailable < 0 ? 'calendar__payment' : ''}>{formatCurrency(month.projectedAvailable)}</dd></div>
        </dl>
        <div className="calendar__layout">
          <div className="calendar__grid">
            {weekdays.map((day) => <span className="calendar__weekday" key={day}>{day}</span>)}
            {Array.from({ length: offset }, (_, i) => <span key={i} aria-hidden="true" />)}
            {month.days.map((day) => (
              <button key={day.date} className="calendar__day" type="button"
                aria-pressed={selected?.date === day.date} aria-current={day.date === month.asOf ? 'date' : undefined}
                aria-label={t('calendar.dayLabel', { date: formatIsoDate(day.date), count: day.entries.length })}
                disabled={day.closingBalance === null}
                onClick={() => setSelectedDate(selected?.date === day.date ? '' : day.date)}>
                <span>{Number(day.date.slice(-2))}</span>
                <span className="calendar__markers">
                  {day.income > 0 && <i className="calendar__income" />}
                  {day.payments > 0 && <i className="calendar__payment" />}
                  {day.entries.some((entry) => !entry.affectsAvailableBalance) && <i />}
                </span>
              </button>
            ))}
          </div>
          <aside className="calendar__agenda" aria-live="polite">
            <header className="calendar__header">
              <h3 className="mini-card__title">{selected ? formatIsoDate(selected.date) : t('calendar.agenda')}</h3>
              {selected && <button type="button" className="calendar__reset" onClick={() => setSelectedDate('')}>{t('calendar.all')}</button>}
            </header>
            {selected && <p className="calendar__closing">{t('calendar.dayClosing', { amount: formatCurrency(selected.closingBalance) })}</p>}
            {!entries.length && <p className="card__subtitle">{t('calendar.empty')}</p>}
            <ul className="calendar__list">
              {entries.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>{item.name}</strong>
                    <p>{formatIsoDate(item.date)} · {eventLabels[item.type]}{item.instrumentName && item.type !== 'card_payment' ? ' · ' + item.instrumentName : ''}</p>
                    {item.overdue && <span className="calendar__payment">{t('dashboard.overdue')}</span>}
                    {item.estimated && <span> {t('dashboard.estimatedStatement')}</span>}
                    {!item.affectsAvailableBalance && <span>{t('calendar.payroll')}</span>}
                  </div>
                  <strong className={!item.affectsAvailableBalance ? '' : item.type === 'income' ? 'calendar__income' : 'calendar__payment'}>
                    {formatCurrency(item.amount)}
                  </strong>
                </li>
              ))}
            </ul>
          </aside>
        </div>
        <article className="calendar__forecast">
          <h3 className="mini-card__title">{t('calendar.projection')}</h3>
          <p className="card__subtitle">{t('calendar.assumptions', { date: formatIsoDate(month.asOf) })}</p>
          <div className="calendar__chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={months}>
                <CartesianGrid strokeDasharray="3 4" stroke="var(--color-chart-grid)" vertical={false} />
                <XAxis dataKey="month" tick={{ fill: 'var(--color-chart-label)', fontSize: 12 }} />
                <YAxis tickFormatter={formatCurrency} width={105} tick={{ fill: 'var(--color-chart-label)', fontSize: 11 }} />
                <Tooltip formatter={(value) => formatCurrency(Number(value))} />
                <ReferenceLine y={0} stroke="var(--color-negative)" strokeDasharray="4 4" />
                <ReferenceLine x={month.month} stroke="var(--color-chart-axis)" />
                <Line type="linear" dataKey="projectedAvailable" name={t('calendar.closing')} stroke="var(--color-chart-net)" strokeWidth={2.5} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </article>
      </>}
    </section>
  )
}
