import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { formatCreditUtilization, formatCurrency, formatIsoDate, normalizeSearch } from '../app/appHelpers'
import { t } from '../i18n/catalog'
import type { CreditCardStatement, FinancialInstrument } from '../types/domain'
import './CardPicker.css'

type CardPickerProps = {
  cards: FinancialInstrument[]
  selected: FinancialInstrument
  onSelect: (id: number) => void
  pendingStatements?: ReadonlyMap<number, CreditCardStatement>
  loading?: boolean
  unavailable?: boolean
}

export function CardPicker({ cards, selected, onSelect, pendingStatements, loading, unavailable }: CardPickerProps) {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const searching = query !== ''
  const terms = normalizeSearch(query).split(' ').filter(Boolean)
  const matches = terms.length === 0 ? cards : cards.filter((card) => {
    const text = normalizeSearch([card.bankName, card.name, card.lastFour].join(' '))
    return terms.every((term) => text.includes(term))
  })
  const tabStop = matches.find((card) => card.id === selected.id) ?? matches[0]

  useEffect(() => {
    if (expanded) search.current?.focus()
  }, [expanded])

  useEffect(() => {
    const results = list.current
    if (!results || searching) return
    const active = results.querySelector<HTMLButtonElement>('[aria-current="true"]')
    if (!active) return
    const top = active.offsetTop
    const bottom = top + active.offsetHeight
    if (top < results.scrollTop) results.scrollTop = top
    else if (bottom > results.scrollTop + results.clientHeight) results.scrollTop = bottom - results.clientHeight
  }, [expanded, searching, selected.id])

  const close = () => {
    setExpanded(false)
    trigger.current?.focus()
  }

  const choose = (id: number) => {
    if (id !== selected.id) onSelect(id)
    if (expanded) {
      setQuery('')
      close()
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (query) {
        setQuery('')
        search.current?.focus()
      } else if (expanded) close()
    } else if (event.key === 'Enter' && event.target === search.current && searching && matches[0]) {
      event.preventDefault()
      choose(matches[0].id)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const items = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('.card-picker__item') ?? [])
      if (!items.length) return
      event.preventDefault()
      const index = items.indexOf(event.target as HTMLButtonElement)
      if (index < 0 && !searching) items.find((item) => item.tabIndex === 0)?.focus()
      else if (event.key === 'ArrowDown') items[index + 1]?.focus()
      else if (index <= 0) search.current?.focus()
      else items[index - 1].focus()
    }
  }

  return (
    <aside className="card-picker" aria-label={t('common.selectACard')} onKeyDown={handleKeyDown}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false)
      }}>
      <button className="card-picker__toggle" type="button" ref={trigger} aria-expanded={expanded}
        aria-controls={panelId} onClick={() => setExpanded(!expanded)}>
        <strong className="card-picker__text">{selected.name} · •••• {selected.lastFour ?? '----'}</strong>
        <span>{t('cardPicker.change')}</span>
      </button>
      <div id={panelId} className="card-picker__panel">
        <div className="card-picker__header">
          <label htmlFor={panelId + '-search'}>{t('cardPicker.title')}</label>
          <span role="status">{matches.length} / {cards.length}</span>
        </div>
        <input type="search" className="card-picker__search form-grid__input" ref={search} id={panelId + '-search'}
          value={query} maxLength={200} aria-label={t('cardPicker.search')} placeholder={t('cardPicker.search')}
          onChange={(event) => {
            setQuery(event.target.value)
            list.current?.scrollTo(0, 0)
          }} />
        <div className="card-picker__list" ref={list}>
          {matches.length === 0 && (
            <div className="card-picker__empty">
              <p role="status">{t('cardPicker.empty')}</p>
              <button type="button" className="button button--secondary" onClick={() => {
                search.current?.focus()
                setQuery('')
              }}>{t('common.clearSearch')}</button>
            </div>
          )}
          {matches.map((card) => {
            const credit = card.type === 'credit_card'
            const due = pendingStatements?.get(card.id)?.paymentDueDate
            return (
              <button className="card-picker__item" type="button" key={card.id} tabIndex={tabStop.id === card.id ? 0 : -1}
                aria-current={selected.id === card.id} onClick={() => choose(card.id)}>
                <span className="card-picker__line">
                  <span className="card-picker__text" title={card.bankName ?? undefined}>{card.bankName ?? t('common.card')}</span>
                  <span>•••• {card.lastFour ?? '----'}</span>
                </span>
                <strong className="card-picker__name card-picker__text" title={card.name}>{card.name}</strong>
                <span className="card-picker__line card-picker__line--balance">
                  {credit ? t('cardPicker.debt') : t('cardPicker.balance')}
                  <strong className="card-picker__amount">{formatCurrency(credit ? card.currentBalance : card.currentAmount)}</strong>
                </span>
                {credit ? (
                  <>
                    <span className="card-picker__line">
                      {card.creditUtilization !== null &&
                        <progress className="card-picker__usage" aria-hidden="true" max={100} value={card.creditUtilization} />}
                      {formatCreditUtilization(card.creditUtilization)}
                    </span>
                    <span>{loading ? t('common.loading') : unavailable ? t('cardPicker.unavailable')
                      : due ? t('cardPicker.due', { date: formatIsoDate(due) }) : t('common.noPendingStatement')}</span>
                  </>
                ) : (
                  <span className="card-picker__line">
                    <span className="card-picker__text" title={card.linkedAccountName ?? undefined}>
                      {card.linkedAccountName ?? t('common.independentBalance')}
                    </span>
                    <span className="card-picker__status">{card.isActive ? t('common.active') : t('common.archived2')}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </aside>
  )
}
