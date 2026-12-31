import type Database from 'better-sqlite3'
import { t } from '../../src/i18n/catalog.js'
import { getBalanceInstrument, getInstrument } from './balances.js'
import {
  type DbRow,
  asRow,
  fromCents,
  requireEntity,
  toBoolean,
  toNullableNumber,
  toNumber,
} from './database-rows.js'
import { addDays, addMonths, todayIso } from './dates.js'
import { NotFoundError, ValidationError } from './errors.js'
import {
  type Input,
  moneyToCents,
  optionalDate,
  optionalInteger,
  optionalMoneyToCents,
  optionalRate,
  optionalString,
  requiredBoolean,
  requiredDate,
  requiredEnum,
  requiredInteger,
  requiredString,
} from './validation.js'

const PAYMENT_TYPES = new Set(['fixed', 'variable'])
const LOAN_PAYMENT_FREQUENCIES = new Set(['weekly', 'biweekly', 'monthly'])

function mapLoan(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    name: row.name,
    lender: row.lender ?? null,
    currencyId: toNumber(row.currency_id),
    originalAmount: fromCents(row.original_amount_cents),
    remainingAmount: fromCents(row.remaining_amount_cents),
    annualRate: toNullableNumber(row.annual_rate),
    totalInstallments: toNumber(row.total_installments),
    paidInstallments: toNumber(row.paid_installments),
    paymentType: row.payment_type,
    fixedPayment: fromCents(row.fixed_payment_cents),
    paymentDay: toNullableNumber(row.payment_day),
    secondPaymentDay: toNullableNumber(row.second_payment_day),
    paymentFrequency: row.payment_frequency ?? 'monthly',
    startDate: row.start_date,
    endDate: row.end_date ?? null,
    instrumentId: toNullableNumber(row.instrument_id),
    instrumentName: row.instrument_name ?? null,
    affectsInstrumentBalance: toBoolean(row.affects_instrument_balance),
    notes: row.notes ?? null,
    isActive: toBoolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapLoanPayment(row: DbRow): Record<string, unknown> {
  return {
    id: toNumber(row.id),
    loanId: toNumber(row.loan_id),
    installmentNum: toNumber(row.installment_num),
    amount: fromCents(row.amount_cents),
    principal: fromCents(row.principal_cents),
    interest: fromCents(row.interest_cents),
    paymentDate: row.payment_date,
    isPaid: toBoolean(row.is_paid),
    paidDate: row.paid_date ?? null,
    notes: row.notes ?? null,
    transactionId: toNullableNumber(row.transaction_id),
    affectsInstrumentBalance: toBoolean(row.affects_instrument_balance),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function loanSelect(where = ''): string {
  return `
    SELECT l.*, i.name AS instrument_name
    FROM loans l
    LEFT JOIN financial_instruments i ON i.id = l.instrument_id
    ${where}
  `
}

function validateLoan(db: Database.Database, body: Input): {
  name: string
  lender: string | null
  currencyId: number
  originalAmountCents: number
  annualRate: number | null
  totalInstallments: number
  paymentType: string
  fixedPaymentCents: number | null
  paymentDay: number | null
  secondPaymentDay: number | null
  paymentFrequency: string
  startDate: string
  endDate: string | null
  instrumentId: number | null
  affectsInstrumentBalance: boolean
  notes: string | null
  isActive: boolean
} {
  const paymentType = requiredEnum(body, 'paymentType', PAYMENT_TYPES)
  const paymentFrequency = body.paymentFrequency === undefined
    ? 'monthly'
    : requiredEnum(body, 'paymentFrequency', LOAN_PAYMENT_FREQUENCIES)
  const fixedPaymentCents = optionalMoneyToCents(body, 'fixedPayment')
  const annualRate = optionalRate(body, 'annualRate')
  if (paymentType === 'fixed' && fixedPaymentCents === null) {
    throw new ValidationError(t('validation.aFixedPaymentAmountIsRequiredForFixed'))
  }
  if (paymentType === 'variable' && annualRate === null) {
    throw new ValidationError(t('validation.anAnnualRateIsRequiredForVariableRate'))
  }
  const paymentDay = paymentFrequency === 'weekly' ? null : optionalInteger(body, 'paymentDay', 1, 31)
  const secondPaymentDay = paymentFrequency === 'biweekly'
    ? optionalInteger(body, 'secondPaymentDay', 1, 31)
    : null
  if (paymentFrequency === 'biweekly' && (paymentDay === null) !== (secondPaymentDay === null)) {
    throw new ValidationError(t('validation.aTwiceMonthlyLoanWithFixedDatesRequires'))
  }
  if (paymentDay !== null && secondPaymentDay !== null && paymentDay >= secondPaymentDay) {
    throw new ValidationError(t('validation.theSecondTwiceMonthlyPaymentDayMustBe'))
  }
  const instrumentId = optionalInteger(body, 'instrumentId')
  const currencyId = requiredInteger(body, 'currencyId')
  if (instrumentId !== null) {
    const instrument = getInstrument(db, instrumentId)
    if (instrument.type === 'credit_card') {
      throw new ValidationError(t('validation.theLoanMustBePaidFromAnAccount'))
    }
    if (currencyId !== toNumber(instrument.currency_id)) {
      throw new ValidationError(t('validation.theLoanCurrencyMustMatchThePaymentAccount'))
    }
  }
  return {
    name: requiredString(body, 'name', 150),
    lender: optionalString(body, 'lender', 100),
    currencyId,
    originalAmountCents: moneyToCents(body.originalAmount, 'originalAmount'),
    annualRate,
    totalInstallments: requiredInteger(body, 'totalInstallments', 1, 600),
    paymentType,
    fixedPaymentCents,
    paymentDay,
    secondPaymentDay,
    paymentFrequency,
    startDate: requiredDate(body, 'startDate'),
    endDate: optionalDate(body, 'endDate'),
    instrumentId,
    affectsInstrumentBalance: requiredBoolean(body, 'affectsInstrumentBalance', true),
    notes: optionalString(body, 'notes', 2000),
    isActive: requiredBoolean(body, 'isActive', true),
  }
}

function loanPaymentsPerYear(paymentFrequency: string, secondPaymentDay: number | null = null): number {
  if (paymentFrequency === 'weekly') return 52
  if (paymentFrequency === 'biweekly') return secondPaymentDay === null ? 26 : 24
  return 12
}

function loanPaymentDate(
  startDate: string,
  installment: number,
  paymentFrequency: string,
  paymentDay: number | null,
  secondPaymentDay: number | null,
): string {
  if (paymentFrequency === 'weekly') return addDays(startDate, (installment - 1) * 7)
  if (paymentFrequency === 'biweekly') {
    if (paymentDay === null || secondPaymentDay === null) return addDays(startDate, (installment - 1) * 14)
    let paymentDate = nextBiweeklyDateOnOrAfter(startDate, paymentDay, secondPaymentDay)
    for (let index = 1; index < installment; index += 1) {
      paymentDate = nextBiweeklyDateOnOrAfter(addDays(paymentDate, 1), paymentDay, secondPaymentDay)
    }
    return paymentDate
  }
  return addMonths(startDate, installment - 1, paymentDay)
}

function nextBiweeklyDateOnOrAfter(dateValue: string, paymentDay: number, secondPaymentDay: number): string {
  const monthStart = `${dateValue.slice(0, 7)}-01`
  const firstPayment = addMonths(monthStart, 0, paymentDay)
  const secondPayment = addMonths(monthStart, 0, secondPaymentDay)
  if (firstPayment >= dateValue) return firstPayment
  if (secondPayment >= dateValue) return secondPayment
  return addMonths(monthStart, 1, paymentDay)
}

function rebuildLoanSchedule(
  db: Database.Database,
  loanId: number,
  originalAmountCents: number,
  annualRate: number | null,
  totalInstallments: number,
  paymentType: string,
  fixedPaymentCents: number | null,
  startDate: string,
  paymentDay: number | null,
  secondPaymentDay: number | null,
  paymentFrequency: string,
): void {
  db.prepare('DELETE FROM loan_payments WHERE loan_id = ?').run(loanId)
  const periodRate = (annualRate ?? 0) / 100 / loanPaymentsPerYear(paymentFrequency, secondPaymentDay)
  const variablePayment = Math.round(originalAmountCents / totalInstallments)
  let remaining = originalAmountCents
  const insert = db.prepare(`
    INSERT INTO loan_payments (
      loan_id, installment_num, amount_cents, principal_cents, interest_cents, payment_date
    ) VALUES (?, ?, ?, ?, ?, ?)
  `)
  for (let installment = 1; installment <= totalInstallments; installment += 1) {
    const interest = Math.round(remaining * periodRate)
    const requestedPayment = paymentType === 'fixed'
      ? (fixedPaymentCents ?? 0)
      : variablePayment
    if (paymentType === 'fixed' && requestedPayment <= interest) {
      throw new ValidationError(t('validation.theFixedPaymentMustExceedTheInitialInterest'))
    }
    const equalPrincipal = Math.round(originalAmountCents / totalInstallments)
    const principal = installment === totalInstallments
      ? remaining
      : paymentType === 'variable'
        ? Math.min(remaining, equalPrincipal)
        : Math.min(remaining, Math.max(1, requestedPayment - interest))
    const amount = principal + interest
    insert.run(
      loanId,
      installment,
      amount,
      principal,
      interest,
      loanPaymentDate(startDate, installment, paymentFrequency, paymentDay, secondPaymentDay),
    )
    remaining -= principal
  }
}

function rebuildRemainingLoanSchedule(db: Database.Database, loanId: number): void {
  const loan = requireEntity(db, 'loans', loanId)
  const pending = db.prepare(`
    SELECT id FROM loan_payments
    WHERE loan_id = ? AND is_paid = 0
    ORDER BY installment_num
  `).all(loanId) as Array<{ id: number }>
  if (pending.length === 0) return
  const paymentFrequency = String(loan.payment_frequency ?? 'monthly')
  const periodRate = (toNumber(loan.annual_rate) || 0) / 100 / loanPaymentsPerYear(
    paymentFrequency,
    toNullableNumber(loan.second_payment_day),
  )
  const paymentType = String(loan.payment_type)
  const fixedPayment = toNullableNumber(loan.fixed_payment_cents) ?? 0
  let remaining = toNumber(loan.remaining_amount_cents)
  const equalPrincipal = Math.round(remaining / pending.length)
  const update = db.prepare(`
    UPDATE loan_payments
    SET amount_cents = ?, principal_cents = ?, interest_cents = ?, updated_at = datetime('now')
    WHERE id = ?
  `)
  pending.forEach((payment, index) => {
    const interest = Math.round(remaining * periodRate)
    if (paymentType === 'fixed' && fixedPayment <= interest) {
      throw new ValidationError(t('validation.theFixedPaymentNoLongerCoversTheInterest'))
    }
    const principal = index === pending.length - 1
      ? remaining
      : paymentType === 'variable'
        ? Math.min(remaining, equalPrincipal)
        : Math.min(remaining, Math.max(1, fixedPayment - interest))
    update.run(principal + interest, principal, interest, payment.id)
    remaining -= principal
  })
}

export function listLoans(db: Database.Database): Record<string, unknown>[] {
  return (db.prepare(`${loanSelect()} ORDER BY l.is_active DESC, l.start_date DESC, l.id DESC`).all() as DbRow[])
    .map(mapLoan)
}

export function saveLoan(db: Database.Database, body: Input, id?: number): Record<string, unknown> {
  const input = validateLoan(db, body)
  const operation = db.transaction(() => {
    if (id) {
      const previous = requireEntity(db, 'loans', id)
      if (toNumber(previous.paid_installments) > 0) {
        if (
          toNumber(previous.original_amount_cents) !== input.originalAmountCents
          || toNumber(previous.total_installments) !== input.totalInstallments
          || previous.payment_type !== input.paymentType
          || previous.payment_frequency !== input.paymentFrequency
          || toNullableNumber(previous.payment_day) !== input.paymentDay
          || toNullableNumber(previous.second_payment_day) !== input.secondPaymentDay
        ) {
          throw new ValidationError(t('validation.loanTermsCannotBeChangedOncePaymentsAre'))
        }
        db.prepare(`
          UPDATE loans
          SET name = ?, lender = ?, annual_rate = ?, fixed_payment_cents = ?, payment_day = ?, second_payment_day = ?,
              end_date = ?, instrument_id = ?, affects_instrument_balance = ?, notes = ?, is_active = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(
          input.name, input.lender, input.annualRate, input.fixedPaymentCents, input.paymentDay, input.secondPaymentDay,
          input.endDate, input.instrumentId, Number(input.affectsInstrumentBalance), input.notes, Number(input.isActive), id,
        )
        rebuildRemainingLoanSchedule(db, id)
        return
      }
      db.prepare(`
        UPDATE loans
        SET name = ?, lender = ?, currency_id = ?, original_amount_cents = ?,
            remaining_amount_cents = ?, annual_rate = ?, total_installments = ?,
            payment_type = ?, fixed_payment_cents = ?, payment_day = ?, second_payment_day = ?, payment_frequency = ?, start_date = ?,
            end_date = ?, instrument_id = ?, affects_instrument_balance = ?, notes = ?, is_active = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        input.name, input.lender, input.currencyId, input.originalAmountCents,
        input.originalAmountCents, input.annualRate, input.totalInstallments,
        input.paymentType, input.fixedPaymentCents, input.paymentDay, input.secondPaymentDay, input.paymentFrequency, input.startDate,
        input.endDate, input.instrumentId, Number(input.affectsInstrumentBalance), input.notes, Number(input.isActive), id,
      )
    } else {
      const result = db.prepare(`
        INSERT INTO loans (
          name, lender, currency_id, original_amount_cents, remaining_amount_cents,
          annual_rate, total_installments, payment_type, fixed_payment_cents,
          payment_day, second_payment_day, payment_frequency, start_date, end_date, instrument_id, affects_instrument_balance, notes, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        input.name, input.lender, input.currencyId, input.originalAmountCents,
        input.originalAmountCents, input.annualRate, input.totalInstallments,
        input.paymentType, input.fixedPaymentCents, input.paymentDay, input.secondPaymentDay, input.paymentFrequency, input.startDate,
        input.endDate, input.instrumentId, Number(input.affectsInstrumentBalance), input.notes, Number(input.isActive),
      )
      id = Number(result.lastInsertRowid)
    }
    rebuildLoanSchedule(
      db, id!, input.originalAmountCents, input.annualRate, input.totalInstallments,
      input.paymentType, input.fixedPaymentCents, input.startDate, input.paymentDay, input.secondPaymentDay, input.paymentFrequency,
    )
  })
  operation()
  return mapLoan(asRow(db.prepare(loanSelect('WHERE l.id = ?')).get(id)))
}

export function deleteLoan(db: Database.Database, id: number): { id: number } {
  requireEntity(db, 'loans', id)
  db.prepare('UPDATE loans SET is_active = 0, updated_at = datetime(\'now\') WHERE id = ?').run(id)
  return { id }
}

export function listLoanPayments(db: Database.Database, loanId: number): Record<string, unknown>[] {
  requireEntity(db, 'loans', loanId)
  return (db.prepare('SELECT * FROM loan_payments WHERE loan_id = ? ORDER BY installment_num').all(loanId) as DbRow[])
    .map(mapLoanPayment)
}

export function reconcileLoan(
  db: Database.Database,
  loanId: number,
  body: Input,
): Record<string, unknown> {
  const actualRemainingCents = moneyToCents(body.actualBalance, 'actualBalance', true)
  const reconciliationDate = requiredDate(body, 'reconciliationDate')
  const notes = optionalString(body, 'notes', 2000)

  const operation = db.transaction(() => {
    const loan = requireEntity(db, 'loans', loanId)
    const currentRemainingCents = toNumber(loan.remaining_amount_cents)
    if (actualRemainingCents === currentRemainingCents) {
      throw new ValidationError(t('validation.theEnteredBalanceAlreadyMatchesTheRecordedOutstanding'))
    }

    const pendingCount = db.prepare(`
      SELECT COUNT(*) AS total
      FROM loan_payments
      WHERE loan_id = ? AND is_paid = 0
    `).get(loanId) as { total: number }
    if (actualRemainingCents > 0 && pendingCount.total === 0) {
      throw new ValidationError(t('validation.theLoanHasNoOutstandingInstallmentsToRecalculate'))
    }

    db.prepare(`
      INSERT INTO loan_reconciliations (
        loan_id, previous_remaining_cents, actual_remaining_cents, reconciliation_date, notes
      ) VALUES (?, ?, ?, ?, ?)
    `).run(loanId, currentRemainingCents, actualRemainingCents, reconciliationDate, notes)

    db.prepare(`
      UPDATE loans
      SET remaining_amount_cents = ?,
          is_active = CASE WHEN ? = 0 THEN 0 ELSE is_active END,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(actualRemainingCents, actualRemainingCents, loanId)

    if (actualRemainingCents === 0) {
      db.prepare(`
        UPDATE reminders
        SET is_dismissed = 1, updated_at = datetime('now')
        WHERE reference_type = 'loan_payment'
          AND reference_id IN (
            SELECT id FROM loan_payments WHERE loan_id = ? AND is_paid = 0
          )
      `).run(loanId)
      db.prepare('DELETE FROM loan_payments WHERE loan_id = ? AND is_paid = 0').run(loanId)
      return
    }

    rebuildRemainingLoanSchedule(db, loanId)
  })

  operation()
  return mapLoan(asRow(db.prepare(loanSelect('WHERE l.id = ?')).get(loanId)))
}

export function payLoanInstallment(
  db: Database.Database,
  loanId: number,
  installmentNum: number,
  body: Input,
): Record<string, unknown> {
  const paidDate = optionalDate(body, 'paidDate') ?? todayIso()
  const notes = optionalString(body, 'notes', 2000)
  const operation = db.transaction(() => {
    const loan = requireEntity(db, 'loans', loanId)
    const payment = db.prepare(`
      SELECT * FROM loan_payments WHERE loan_id = ? AND installment_num = ?
    `).get(loanId, installmentNum) as DbRow | undefined
    if (!payment) {
      throw new NotFoundError(t('validation.theRequestedInstallmentDoesNotExist'))
    }
    if (toBoolean(payment.is_paid)) {
      throw new ValidationError(t('validation.theInstallmentHasAlreadyBeenPaid'))
    }
    const amountCents = body.amount === undefined
      ? toNumber(payment.amount_cents)
      : moneyToCents(body.amount, 'amount')
    const interestCents = toNumber(payment.interest_cents)
    if (amountCents <= interestCents) {
      throw new ValidationError(t('validation.thePaymentMustCoverTheInterestAndPart'))
    }
    const principalCents = Math.min(
      toNumber(loan.remaining_amount_cents),
      amountCents - interestCents,
    )
    const instrumentId = toNullableNumber(loan.instrument_id)
    const affectsInstrumentBalance = toBoolean(loan.affects_instrument_balance)
    if (affectsInstrumentBalance && instrumentId !== null) {
      const instrument = getInstrument(db, instrumentId)
      if (instrument.type === 'credit_card') {
        throw new ValidationError(t('validation.aLoanPaymentRequiresAnAccountOrDebit'))
      }
      const balanceInstrument = getBalanceInstrument(db, instrument)
      db.prepare(`
        UPDATE financial_instruments
        SET current_amount_cents = current_amount_cents - ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(amountCents, balanceInstrument.id)
    }
    let transactionId: number | null = null
    if (affectsInstrumentBalance && interestCents > 0 && instrumentId !== null) {
      const transaction = db.prepare(`
        INSERT INTO transactions (
          instrument_id, currency_id, type, amount_cents, description,
          transaction_date, notes, affects_balance, source_type, source_id
        ) VALUES (?, ?, 'expense', ?, ?, ?, ?, 0, 'loan_interest', ?)
      `).run(
        instrumentId,
        loan.currency_id,
        interestCents,
        `Interes de ${String(loan.name)}`,
        paidDate,
        notes,
        payment.id,
      )
      transactionId = Number(transaction.lastInsertRowid)
    }
    db.prepare(`
      UPDATE loan_payments
      SET amount_cents = ?, principal_cents = ?, interest_cents = ?, is_paid = 1,
          paid_date = ?, notes = ?, transaction_id = ?, affects_instrument_balance = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      amountCents, principalCents, interestCents, paidDate, notes, transactionId,
      Number(affectsInstrumentBalance), payment.id,
    )
    db.prepare(`
      UPDATE loans
      SET remaining_amount_cents = MAX(remaining_amount_cents - ?, 0),
          paid_installments = paid_installments + 1,
          is_active = CASE WHEN paid_installments + 1 >= total_installments THEN 0 ELSE is_active END,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(principalCents, loanId)
    db.prepare(`
      UPDATE reminders
      SET is_dismissed = 1, updated_at = datetime('now')
      WHERE reference_type = 'loan_payment' AND reference_id = ?
    `).run(payment.id)
    rebuildRemainingLoanSchedule(db, loanId)
  })
  operation()
  const loan = mapLoan(asRow(db.prepare(loanSelect('WHERE l.id = ?')).get(loanId)))
  const payment = mapLoanPayment(asRow(db.prepare(`
    SELECT * FROM loan_payments WHERE loan_id = ? AND installment_num = ?
  `).get(loanId, installmentNum)))
  return { loan, payment }
}

export function undoLoanInstallment(
  db: Database.Database,
  loanId: number,
  installmentNum: number,
): Record<string, unknown> {
  const operation = db.transaction(() => {
    const loan = requireEntity(db, 'loans', loanId)
    const payment = db.prepare(`
      SELECT * FROM loan_payments WHERE loan_id = ? AND installment_num = ?
    `).get(loanId, installmentNum) as DbRow | undefined
    if (!payment || !toBoolean(payment.is_paid)) {
      throw new ValidationError(t('validation.theInstallmentHasNotBeenPaid'))
    }
    const instrumentId = toNullableNumber(loan.instrument_id)
    if (toBoolean(payment.affects_instrument_balance) && instrumentId !== null) {
      const instrument = getBalanceInstrument(db, getInstrument(db, instrumentId, false))
      db.prepare(`
        UPDATE financial_instruments
        SET current_amount_cents = current_amount_cents + ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(toNumber(payment.amount_cents), instrument.id)
    }
    const transactionId = toNullableNumber(payment.transaction_id)
    db.prepare(`
      UPDATE loan_payments
      SET is_paid = 0, paid_date = NULL, notes = NULL, transaction_id = NULL,
          affects_instrument_balance = 1,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(payment.id)
    if (transactionId !== null) {
      db.prepare('DELETE FROM transactions WHERE id = ?').run(transactionId)
    }
    const paid = db.prepare(`
      SELECT COUNT(*) AS count, COALESCE(SUM(principal_cents), 0) AS principal
      FROM loan_payments WHERE loan_id = ? AND is_paid = 1
    `).get(loanId) as { count: number; principal: number }
    db.prepare(`
      UPDATE loans
      SET remaining_amount_cents = MAX(original_amount_cents - ?, 0),
          paid_installments = ?, is_active = 1, updated_at = datetime('now')
      WHERE id = ?
    `).run(paid.principal, paid.count, loanId)
    rebuildRemainingLoanSchedule(db, loanId)
  })
  operation()
  return {
    loan: mapLoan(asRow(db.prepare(loanSelect('WHERE l.id = ?')).get(loanId))),
    payment: mapLoanPayment(asRow(db.prepare(`
      SELECT * FROM loan_payments WHERE loan_id = ? AND installment_num = ?
    `).get(loanId, installmentNum))),
  }
}
