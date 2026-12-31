import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { mock } from 'node:test'
import Database from 'better-sqlite3'
import { createAutomaticBackups } from '../electron/automatic-backups.js'
import { filterNavigationGroups, getNavigationGroups } from '../src/app/navigation.js'
import { getLanguage, isLanguage, setLanguage, t } from '../src/i18n/catalog.js'
import { loadLanguage, saveLanguage } from '../electron/language-preference.js'
import { SIDEBAR_GROUP_IDS, type SidebarPreferences } from '../src/types/navigation.js'
import type { DashboardCashFlowPoint, DashboardFutureExpensePoint, DashboardUpcomingCommitments, FinancialInstrument } from '../src/types/domain.js'
import {
  backupLocalDb,
  closeLocalDb,
  getDatabase,
  initializeLocalDb,
  restoreLocalDb,
} from '../electron/local-db.js'
import {
  createDailyMaintenanceCheck,
  exportTransactionsCsv,
  handleLocalRequest,
  importTransactionsCsv,
  runLocalMaintenance,
} from '../electron/local-service.js'

const tempDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'finanzas-lit-'))
const databasePath = path.join(tempDirectory, 'smoke.sqlite')

function verifyDeprecatedBankColumnsMigration(): void {
  const legacyPath = path.join(tempDirectory, 'legacy.sqlite')
  const legacyDb = new Database(legacyPath)
  legacyDb.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE banks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      short_name TEXT,
      color TEXT,
      icon_name TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO banks (name, short_name, color, icon_name)
    VALUES ('Banco legado', 'Legado', '#123456', 'Landmark');
    CREATE TABLE financial_instruments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bank_id INTEGER NOT NULL REFERENCES banks(id),
      name TEXT NOT NULL
    );
    INSERT INTO financial_instruments (bank_id, name)
    VALUES (1, 'Cuenta legada');
  `)
  legacyDb.close()

  initializeLocalDb(legacyPath)
  const columns = new Set(
    (getDatabase().prepare('PRAGMA table_info(banks)')
      .all() as Array<{ name: string }>).map((column) => column.name),
  )
  const migratedBank = request<Array<{ name: string; shortName: string }>>('/banks')[0]
  const migratedInstrument = getDatabase()
    .prepare('SELECT bank_id FROM financial_instruments WHERE name = ?')
    .get('Cuenta legada') as { bank_id: number }
  const foreignKeyErrors = getDatabase().prepare('PRAGMA foreign_key_check').all()
  assert.equal(columns.has('color'), false)
  assert.equal(columns.has('icon_name'), false)
  assert.equal(migratedBank?.name, 'Banco legado')
  assert.equal(migratedBank?.shortName, 'Legado')
  assert.equal(migratedInstrument.bank_id, 1)
  assert.deepEqual(foreignKeyErrors, [])
  closeLocalDb()
}

function verifyFixedExpensePaymentsMigration(): void {
  const legacyPath = path.join(tempDirectory, 'legacy-fixed-expense-payments.sqlite')
  const legacyDb = new Database(legacyPath)
  legacyDb.exec(`
    PRAGMA foreign_keys = OFF;
    CREATE TABLE currencies (
      id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE CHECK (length(code) = 3),
      name TEXT NOT NULL,
      symbol TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO currencies (id, code, name, symbol, is_default)
    VALUES (1, 'MXN', 'Peso Mexicano', '$', 1);
    CREATE TABLE fixed_expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 150),
      instrument_id INTEGER REFERENCES financial_instruments(id),
      category_id INTEGER REFERENCES categories(id),
      subcategory_id INTEGER REFERENCES subcategories(id),
      currency_id INTEGER NOT NULL REFERENCES currencies(id),
      estimated_amount_cents INTEGER NOT NULL CHECK (estimated_amount_cents > 0),
      is_variable INTEGER NOT NULL DEFAULT 0 CHECK (is_variable IN (0, 1)),
      payment_day INTEGER CHECK (payment_day IS NULL OR payment_day BETWEEN 1 AND 31),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE fixed_expense_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fixed_expense_id INTEGER NOT NULL REFERENCES fixed_expenses(id) ON DELETE CASCADE,
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      period_month INTEGER NOT NULL CHECK (period_month BETWEEN 1 AND 12),
      period_year INTEGER NOT NULL CHECK (period_year BETWEEN 2000 AND 2200),
      payment_date TEXT,
      is_paid INTEGER NOT NULL DEFAULT 0 CHECK (is_paid IN (0, 1)),
      notes TEXT,
      transaction_id INTEGER REFERENCES transactions(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(fixed_expense_id, period_month, period_year)
    );
    INSERT INTO fixed_expenses (
      id, name, currency_id, estimated_amount_cents
    ) VALUES (1, 'Renta legada', 1, 500000);
    INSERT INTO fixed_expense_payments (
      fixed_expense_id, amount_cents, period_month, period_year, is_paid
    ) VALUES (1, 250000, 8, 2026, 1);
  `)
  legacyDb.close()

  initializeLocalDb(legacyPath)
  getDatabase().prepare(`
    INSERT INTO fixed_expense_payments (
      fixed_expense_id, amount_cents, period_month, period_year, is_paid
    ) VALUES (?, ?, ?, ?, ?)
  `).run(1, 250000, 8, 2026, 1)
  const paymentCount = getDatabase().prepare(`
    SELECT COUNT(*) AS total FROM fixed_expense_payments
    WHERE fixed_expense_id = 1 AND period_month = 8 AND period_year = 2026
  `).get() as { total: number }
  assert.equal(paymentCount.total, 2)
  assert.deepEqual(getDatabase().prepare('PRAGMA foreign_key_check').all(), [])
  closeLocalDb()
}

function request<T>(pathValue: string, method = 'GET', body?: Record<string, unknown>): T {
  const response = handleLocalRequest({
    path: pathValue,
    method,
    body: body ? JSON.stringify(body) : undefined,
  })
  assert.equal(response.success, true, `${method} ${pathValue}: ${response.error ?? ''}`)
  return response.data as T
}

function requestFailure(
  pathValue: string,
  method: string,
  body: Record<string, unknown>,
): string {
  const response = handleLocalRequest({
    path: pathValue,
    method,
    body: JSON.stringify(body),
  })
  assert.equal(response.success, false)
  return response.error ?? ''
}

// Keep relative dashboard periods aligned with the dated financial fixtures.
mock.timers.enable({ apis: ['Date'], now: new Date('2026-07-18T12:00:00Z') })

try {
  assert.equal(getLanguage(), 'en')
  assert.equal(loadLanguage(tempDirectory), 'en')
  assert.equal(isLanguage('en'), true)
  assert.equal(isLanguage('es'), true)
  assert.equal(isLanguage('fr'), false)
  assert.equal(isLanguage('__proto__'), false)
  assert.equal(isLanguage({ language: 'en' }), false)
  saveLanguage(tempDirectory, 'es')
  assert.equal(loadLanguage(tempDirectory), 'es')
  saveLanguage(tempDirectory, 'en')
  assert.equal(loadLanguage(tempDirectory), 'en')
  assert.equal(t('settings.language'), 'Language')
  assert.equal(t('generated.cardPayment', { name: 'Cuenta personal' }), 'Card payment: Cuenta personal')
  const matchingSections = (query: string) => filterNavigationGroups(query).flatMap((group) => group.items.map((item) => item.key))
  assert.deepEqual(matchingSections('Where can I restore a backup?'), ['settings'])
  assert.deepEqual(matchingSections('language'), ['settings'])

  setLanguage('es')
  assert.equal(t('settings.language'), 'Idioma')
  assert.equal(t('generated.cardPayment', { name: 'Cuenta personal' }), 'Pago de tarjeta: Cuenta personal')
  const navGroups = getNavigationGroups()
  assert.deepEqual(navGroups.map((group) => group.id), [...SIDEBAR_GROUP_IDS])
  assert.equal(navGroups.flatMap((group) => group.items).length, 18)
  assert.deepEqual(matchingSections('calendario financiero'), ['calendar'])
  assert.deepEqual(filterNavigationGroups('   '), navGroups)
  assert.deepEqual(matchingSections('RÉSPALDO'), ['settings'])
  assert.deepEqual(matchingSections('respal'), ['settings'])
  assert.deepEqual(matchingSections('¿Dónde puedo ver mi copia de seguridad?'), ['settings'])
  assert.deepEqual(matchingSections('renta'), ['fixedExpenses'])
  assert.deepEqual(matchingSections('NETFLIX'), ['subscriptions'])
  assert.deepEqual(matchingSections('sueldo'), ['subscriptions'])
  assert.deepEqual(matchingSections('ingresos recurrentes'), ['subscriptions'])
  assert.deepEqual(matchingSections('metas de ahorro'), ['budgets'])
  assert.deepEqual(matchingSections('tabla de amortización'), ['loans'])
  assert.deepEqual(matchingSections('familia gastos'), ['familyDashboard', 'familyExpenses'])
  assert.deepEqual(matchingSections('Familia'), ['familyDashboard', 'familyExpenses'])
  assert.deepEqual(matchingSections('Cuentas y deudas'), ['creditCards', 'debitCards', 'transfers', 'loans', 'instruments'])
  assert.ok(matchingSections('meses sin intereses').includes('transactions'))
  assert.ok(matchingSections('MSI').includes('simulator'))
  assert.deepEqual(filterNavigationGroups('renta').map((group) => group.id), ['planning'])
  assert.deepEqual(matchingSections('renta netflix'), [])
  assert.deepEqual(filterNavigationGroups('zzzinexistente'), [])
  assert.deepEqual(filterNavigationGroups('<script>alert(1)</script>'), [])

  verifyDeprecatedBankColumnsMigration()
  verifyFixedExpensePaymentsMigration()
  initializeLocalDb(databasePath)
  setLanguage('en')
  assert.match(requestFailure('/banks', 'POST', { name: '' }), /Name must be between 1 and \d+ characters/)
  setLanguage('es')
  assert.match(requestFailure('/banks', 'POST', { name: '' }), /El campo «Nombre» debe tener entre 1 y \d+ caracteres/)

  const defaultSidebarPreferences = request<SidebarPreferences>('/sidebar/preferences')
  assert.deepEqual(Object.keys(defaultSidebarPreferences.collapsedGroups), [...SIDEBAR_GROUP_IDS])
  assert.ok(Object.values(defaultSidebarPreferences.collapsedGroups).every((collapsed) => collapsed === false))
  for (const groupId of SIDEBAR_GROUP_IDS) {
    const saved = request<SidebarPreferences>('/sidebar/preferences', 'PUT', { groupId, collapsed: true })
    assert.equal(saved.collapsedGroups[groupId], true)
  }
  closeLocalDb()
  initializeLocalDb(databasePath)
  assert.ok(Object.values(request<SidebarPreferences>('/sidebar/preferences').collapsedGroups).every(Boolean))
  const expandedSidebarPreferences = request<SidebarPreferences>('/sidebar/preferences', 'PUT', {
    groupId: 'planning', collapsed: false,
  })
  assert.equal(expandedSidebarPreferences.collapsedGroups.planning, false)
  assert.equal(expandedSidebarPreferences.collapsedGroups.accounts, true)
  for (const invalidPreference of [
    {}, { collapsed: true }, { groupId: 'main' },
    { groupId: 'unknown', collapsed: true },
    { groupId: "main'; DROP TABLE app_metadata; --", collapsed: true },
    { groupId: '__proto__', collapsed: true },
    { groupId: 'constructor', collapsed: true },
    { groupId: 1, collapsed: true },
    { groupId: null, collapsed: true },
    { groupId: ['main'], collapsed: true },
    { groupId: 'main', collapsed: 'true' },
    { groupId: 'main', collapsed: 1 },
    { groupId: 'main', collapsed: null },
    { groupId: 'main', collapsed: {} },
    { groupId: 'main', collapsed: true, extra: 'unexpected' },
  ]) {
    const error = requestFailure('/sidebar/preferences', 'PUT', invalidPreference)
    assert.ok(error.length > 0)
    assert.doesNotMatch(error, /SQLITE|SELECT |INSERT |stack|\.sqlite/)
    assert.deepEqual(request<SidebarPreferences>('/sidebar/preferences'), expandedSidebarPreferences)
  }

  const defaultDashboardPreferences = request<{
    expensePeriod: string
    balanceEvolutionPeriod: string
  }>('/dashboard/preferences')
  assert.equal(defaultDashboardPreferences.expensePeriod, 'current_month')
  assert.equal(defaultDashboardPreferences.balanceEvolutionPeriod, 'one_month')
  const defaultBalanceEvolution = request<{ points: Array<{ date: string; label: string }> }>('/dashboard/charts/balance-evolution')
  assert.ok(defaultBalanceEvolution.points.length >= 7)
  for (let index = 1; index < defaultBalanceEvolution.points.length; index += 1) {
    const previousDate = defaultBalanceEvolution.points[index - 1]?.date
    const currentDate = defaultBalanceEvolution.points[index]?.date
    assert.ok(previousDate && currentDate)
    const elapsedDays = (new Date(`${currentDate}T00:00:00Z`).getTime() - new Date(`${previousDate}T00:00:00Z`).getTime()) / 86_400_000
    assert.ok(elapsedDays > 0 && elapsedDays <= 5)
  }
  const savedDashboardPreferences = request<{
    expensePeriod: string
    balanceEvolutionPeriod: string
  }>('/dashboard/preferences', 'PUT', {
    expensePeriod: 'last_3_months',
  })
  assert.equal(savedDashboardPreferences.expensePeriod, 'last_3_months')
  assert.equal(savedDashboardPreferences.balanceEvolutionPeriod, 'one_month')
  const savedBalanceEvolutionPreferences = request<{
    expensePeriod: string
    balanceEvolutionPeriod: string
  }>('/dashboard/preferences', 'PUT', {
    balanceEvolutionPeriod: 'six_months',
  })
  assert.equal(savedBalanceEvolutionPreferences.expensePeriod, 'last_3_months')
  assert.equal(savedBalanceEvolutionPreferences.balanceEvolutionPeriod, 'six_months')
  const restoredDashboardPreferences = request<{
    expensePeriod: string
    balanceEvolutionPeriod: string
  }>('/dashboard/preferences')
  assert.equal(restoredDashboardPreferences.expensePeriod, 'last_3_months')
  assert.equal(restoredDashboardPreferences.balanceEvolutionPeriod, 'six_months')
  const invalidDashboardPeriodError = requestFailure('/dashboard/preferences', 'PUT', {
    expensePeriod: 'all_time',
  })
  assert.match(invalidDashboardPeriodError, /«Periodo de gastos» no contiene un valor permitido/)
  const invalidDashboardBalanceEvolutionPeriodError = requestFailure('/dashboard/preferences', 'PUT', {
    balanceEvolutionPeriod: 'all_time',
  })
  assert.match(invalidDashboardBalanceEvolutionPeriodError, /«Periodo de evolución de saldo» no contiene un valor permitido/)

  const bank = request<{ id: number }>('/banks', 'POST', {
    name: 'Banco local',
    shortName: 'Local',
    isActive: true,
  })
  const debit = request<{ id: number; currentAmount: number; creditUtilization: number | null }>('/instruments', 'POST', {
    bankId: bank.id,
    name: 'Cuenta principal',
    type: 'account',
    lastFour: '1234',
    currencyId: 1,
    currentAmount: 10000,
    isActive: true,
  })
  assert.equal(debit.creditUtilization, null)
  const credit = request<{ id: number; creditUtilization: number }>('/instruments', 'POST', {
    bankId: bank.id,
    name: 'Tarjeta',
    type: 'credit_card',
    lastFour: '5678',
    currencyId: 1,
    creditLimit: 20000,
    currentBalance: 0,
    cutOffDay: 15,
    paymentDueDay: 5,
    annualRate: 40,
    isActive: true,
  })
  assert.equal(credit.creditUtilization, 0)
  const openingCredit = request<{ id: number; creditUtilization: number }>('/instruments', 'POST', {
    bankId: bank.id,
    name: 'Tarjeta con saldo inicial',
    type: 'credit_card',
    currencyId: 1,
    creditLimit: 5000,
    currentBalance: 500,
    cutOffDay: 15,
    paymentDueDay: 5,
    isActive: true,
  })
  assert.equal(openingCredit.creditUtilization, 10)
  const category = request<{ id: number }>('/categories', 'POST', {
    name: 'Alimentos',
    type: 'expense',
    color: '#22AA66',
    iconName: 'Utensils',
    isActive: true,
  })
  const openingTransactions = request<Array<{
    id: number
    instrumentId: number
    sourceType: string | null
  }>>('/transactions')
  const debitOpening = openingTransactions.find(
    (item) => item.instrumentId === debit.id && item.sourceType === 'opening_balance',
  )
  assert.ok(debitOpening)
  const openingDeleteError = requestFailure(
    `/transactions/${debitOpening.id}`,
    'DELETE',
    {},
  )
  assert.match(openingDeleteError, /asiento protegido/)
  const zeroOpeningStatement = request<{ totalAmount: number }>('/statements', 'POST', {
    instrumentId: openingCredit.id,
    cutOffDate: '2026-07-31',
  })
  assert.equal(zeroOpeningStatement.totalAmount, 0)
  request(`/instruments/${openingCredit.id}`, 'DELETE')

  getDatabase().exec('SAVEPOINT cash_flow_precision')
  try {
    const now = new Date()
    const transactionDate = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-')
    for (const entry of [
      { instrumentId: debit.id, type: 'income', amount: 0.3 },
      { instrumentId: debit.id, type: 'expense', amount: 0.1 },
      { instrumentId: credit.id, type: 'expense', amount: 0.1 },
    ]) {
      request('/transactions', 'POST', {
        ...entry,
        categoryId: entry.type === 'income' ? null : category.id,
        currencyId: 1,
        description: 'Prueba de precision monetaria',
        transactionDate,
        isMsi: false,
      })
    }
    request('/transfers', 'POST', {
      sourceInstrumentId: debit.id,
      destinationInstrumentId: credit.id,
      amount: 0.1,
      currencyId: 1,
      transferDate: transactionDate,
      type: 'card_payment',
    })
    const cashFlow = request<Array<{
      income: number
      expense: number
      debtPayments: number
      netCashFlow: number
      netSavings: number
      savingsRate: number | null
    }>>('/dashboard/charts/cash-flow').at(-1)
    assert.ok(cashFlow)
    assert.equal(cashFlow.income, 0.3)
    assert.equal(cashFlow.expense, 0.2)
    assert.equal(cashFlow.debtPayments, 0.1)
    assert.equal(cashFlow.netCashFlow, 0.1)
    assert.equal(cashFlow.netSavings, 0.1)
    assert.equal(cashFlow.savingsRate, 33.33)
    request('/transactions', 'POST', {
      instrumentId: debit.id,
      type: 'expense',
      amount: 0.2,
      categoryId: category.id,
      currencyId: 1,
      description: 'Ahorro negativo',
      transactionDate,
      isMsi: false,
    })
    const negativeSavings = request<Array<{ netSavings: number; savingsRate: number | null }>>(
      '/dashboard/charts/cash-flow',
    ).at(-1)
    assert.equal(negativeSavings?.netSavings, -0.1)
    assert.equal(negativeSavings?.savingsRate, -33.33)
    getDatabase().prepare("DELETE FROM transactions WHERE type = ? AND transaction_date = ?").run('income', transactionDate)
    const savingsWithoutIncome = request<Array<{ netSavings: number; savingsRate: number | null }>>(
      '/dashboard/charts/cash-flow',
    ).at(-1)
    assert.equal(savingsWithoutIncome?.netSavings, -0.4)
    assert.equal(savingsWithoutIncome?.savingsRate, null)
  } finally {
    getDatabase().exec('ROLLBACK TO cash_flow_precision')
    getDatabase().exec('RELEASE cash_flow_precision')
  }

  getDatabase().exec('SAVEPOINT dashboard_reconciliations')
  try {
    const transactionDate = '2026-07-18'
    const debitCard = request<FinancialInstrument>('/instruments', 'POST', {
      bankId: bank.id,
      name: 'Debito para conciliaciones',
      type: 'debit_card',
      currencyId: 1,
      currentAmount: 100,
      isActive: true,
    })
    const availableBefore = request<{ totalAvailable: number }>('/dashboard/summary').totalAvailable
    for (const entry of [
      { instrumentId: debit.id, actualBalance: 10010, type: 'income', amount: 10 },
      { instrumentId: debit.id, actualBalance: 10006, type: 'expense', amount: 4 },
      { instrumentId: debitCard.id, actualBalance: 102, type: 'income', amount: 2 },
      { instrumentId: debitCard.id, actualBalance: 101, type: 'expense', amount: 1 },
      { instrumentId: credit.id, actualBalance: 9, type: 'expense', amount: 9 },
      { instrumentId: credit.id, actualBalance: 6, type: 'income', amount: 3 },
    ]) {
      const result = request<{ transaction: { type: string; amount: number; sourceType: string } }>(
        `/instruments/${entry.instrumentId}/reconcile`, 'POST', {
          actualBalance: entry.actualBalance,
          reconciliationDate: transactionDate,
        },
      )
      assert.equal(result.transaction.type, entry.type)
      assert.equal(result.transaction.amount, entry.amount)
      assert.equal(result.transaction.sourceType, 'reconciliation')
    }
    request('/transfers', 'POST', {
      sourceInstrumentId: debit.id,
      destinationInstrumentId: debitCard.id,
      amount: 2,
      currencyId: 1,
      transferDate: transactionDate,
      type: 'inter_account',
    })
    request('/transfers', 'POST', {
      sourceInstrumentId: debit.id,
      destinationInstrumentId: credit.id,
      amount: 1,
      currencyId: 1,
      transferDate: transactionDate,
      type: 'card_payment',
    })
    const instrumentsBeforeReads = request<FinancialInstrument[]>('/instruments')
    const cashFlow = request<DashboardCashFlowPoint[]>('/dashboard/charts/cash-flow').at(-1)
    assert.ok(cashFlow)
    // Credit adjustments affect recognized results without creating cash deposits or withdrawals.
    assert.equal(cashFlow.income, 15)
    assert.equal(cashFlow.expense, 14)
    assert.equal(cashFlow.debtPayments, 1)
    assert.equal(cashFlow.netCashFlow, 6)
    assert.equal(cashFlow.netSavings, 1)
    assert.equal(cashFlow.savingsRate, 6.67)
    const expenses = request<Array<{ category: string; total: number }>>(
      '/dashboard/charts/expenses-by-category?period=current_month',
    )
    assert.deepEqual(expenses, [{ category: 'Sin categoría', total: 14 }])
    assert.equal(instrumentsBeforeReads.find((item) => item.id === debit.id)?.currentAmount, 10003)
    assert.equal(instrumentsBeforeReads.find((item) => item.id === debitCard.id)?.currentAmount, 103)
    assert.equal(instrumentsBeforeReads.find((item) => item.id === credit.id)?.currentBalance, 5)
    assert.equal(request<{ totalAvailable: number }>('/dashboard/summary').totalAvailable - availableBefore, 6)
    assert.deepEqual(request<DashboardCashFlowPoint[]>('/dashboard/charts/cash-flow').at(-1), cashFlow)
    assert.deepEqual(request<FinancialInstrument[]>('/instruments'), instrumentsBeforeReads)
  } finally {
    getDatabase().exec('ROLLBACK TO dashboard_reconciliations')
    getDatabase().exec('RELEASE dashboard_reconciliations')
  }

  request('/transactions', 'POST', {
    instrumentId: debit.id,
    categoryId: category.id,
    currencyId: 1,
    type: 'expense',
    amount: 125.45,
    description: 'Despensa',
    transactionDate: '2026-07-18',
    isMsi: false,
  })
  request('/transactions', 'POST', {
    instrumentId: credit.id,
    categoryId: category.id,
    currencyId: 1,
    type: 'expense',
    amount: 1200,
    description: 'Compra MSI',
    transactionDate: '2026-07-18',
    isMsi: true,
    msiMonths: 6,
  })

  getDatabase().exec('SAVEPOINT flexible_msi_terms')
  try {
    const purchaseInput = {
      instrumentId: credit.id, currencyId: 1, type: 'expense', amount: 100.01,
      description: 'MSI con plazo libre', transactionDate: '2026-07-18', isMsi: true,
    }
    const creditBalance = () => request<Array<{ id: number; currentBalance: number }>>('/instruments')
      .find((item) => item.id === credit.id)!.currentBalance
    const balanceBefore = creditBalance()
    for (const months of [2, 5, 7, 25, 37, 60, 360, 10000, Number.MAX_SAFE_INTEGER]) {
      const purchase = request<{ id: number; msiMonths: number; msiMonthlyAmount: number }>(
        '/transactions', 'POST', { ...purchaseInput, msiMonths: months },
      )
      assert.equal(purchase.msiMonths, months)
      assert.equal(creditBalance(), (Math.round(balanceBefore * 100) + 10001) / 100)
      const stored = getDatabase().prepare(`
        SELECT msi_months, msi_monthly_amount_cents FROM transactions WHERE id = ?
      `).get(purchase.id) as { msi_months: number; msi_monthly_amount_cents: number }
      assert.equal(stored.msi_months, months)
      assert.ok(Number.isSafeInteger(stored.msi_monthly_amount_cents))
      assert.ok(stored.msi_monthly_amount_cents >= 0)
      assert.ok(stored.msi_monthly_amount_cents * (months - 1) <= 10001)
      const editedMonths = months === Number.MAX_SAFE_INTEGER ? 2 : months + 1
      const edited = request<{ msiMonths: number }>(`/transactions/${purchase.id}`, 'PUT', {
        ...purchaseInput, msiMonths: editedMonths,
      })
      assert.equal(edited.msiMonths, editedMonths)
      assert.equal(creditBalance(), (Math.round(balanceBefore * 100) + 10001) / 100)
      request(`/transactions/${purchase.id}`, 'DELETE')
      assert.equal(creditBalance(), balanceBefore)
    }

    const validPurchase = request<{ id: number }>('/transactions', 'POST', { ...purchaseInput, msiMonths: 2 })
    const balancesBeforeRejection = request('/instruments')
    const purchasesBeforeRejection = request('/transactions')
    for (const msiMonths of [null, 0, 1, -2, 2.5, '5', true, [], {}, Number.MAX_SAFE_INTEGER + 1]) {
      for (const [route, method] of [['/transactions', 'POST'], [`/transactions/${validPurchase.id}`, 'PUT']]) {
        requestFailure(route, method, { ...purchaseInput, msiMonths })
      }
    }
    requestFailure('/transactions', 'POST', purchaseInput)
    requestFailure('/transactions', 'POST', { ...purchaseInput, instrumentId: debit.id, msiMonths: 5 })
    requestFailure('/transactions', 'POST', { ...purchaseInput, type: 'income', msiMonths: 5 })
    assert.deepEqual(request('/instruments'), balancesBeforeRejection)
    assert.deepEqual(request('/transactions'), purchasesBeforeRejection)

    for (const months of [2, 5, 7, 37, 52]) {
      const card = request<{ id: number }>('/instruments', 'POST', {
        bankId: bank.id, name: `Tarjeta de prueba ${months}`, type: 'credit_card',
        currencyId: 1, creditLimit: 1000, currentBalance: 0, cutOffDay: 15, paymentDueDay: 5,
      })
      const amount = months === 52 ? 0.26 : 100.01
      request('/transactions', 'POST', { ...purchaseInput, instrumentId: card.id, amount, msiMonths: months })
      let totalCents = 0
      for (let installment = 0; installment < months; installment++) {
        const cutOffDate = new Date(Date.UTC(2026, 7 + installment, 15)).toISOString().slice(0, 10)
        const statement = request<{ totalAmount: number }>('/statements', 'POST', { instrumentId: card.id, cutOffDate })
        assert.ok(statement.totalAmount >= 0)
        totalCents += Math.round(statement.totalAmount * 100)
      }
      assert.equal(totalCents, Math.round(amount * 100))
      const afterTermDate = new Date(Date.UTC(2026, 7 + months, 15)).toISOString().slice(0, 10)
      const afterTerm = request<{ totalAmount: number }>('/statements', 'POST', { instrumentId: card.id, cutOffDate: afterTermDate })
      assert.equal(afterTerm.totalAmount, 0)
    }
  } finally {
    getDatabase().exec('ROLLBACK TO flexible_msi_terms')
    getDatabase().exec('RELEASE flexible_msi_terms')
  }

  getDatabase().exec('SAVEPOINT duplicate_to_family')
  try {
    const readBalances = () => request<Array<{
      id: number; currentAmount: number | null; currentBalance: number | null; availableCredit: number | null
    }>>('/instruments').map(({ id, currentAmount, currentBalance, availableCredit }) => ({
      id, currentAmount, currentBalance, availableCredit,
    }))
    for (const scenario of [
      { instrumentId: debit.id, affectsBalance: true, isMsi: false },
      { instrumentId: credit.id, affectsBalance: true, isMsi: true },
      { instrumentId: credit.id, affectsBalance: false, isMsi: false },
    ]) {
      const movement = request<{ id: number }>('/transactions', 'POST', {
        ...scenario,
        currencyId: 1,
        categoryId: category.id,
        type: 'expense',
        amount: 123.45,
        description: 'Gasto para Familia',
        transactionDate: '2026-07-18',
        notes: 'Conservar esta nota',
        msiMonths: scenario.isMsi ? 6 : null,
      })
      const balancesBeforeCopy = readBalances()
      const transactionsBeforeCopy = request('/transactions')
      const copied = request<{
        id: number; amount: number; description: string; notes: string; expenseDate: string; categoryId: number
      }>(`/transactions/${movement.id}/duplicate-to-family`, 'POST')
      assert.equal(copied.amount, 123.45)
      assert.equal(copied.description, 'Gasto para Familia')
      assert.equal(copied.notes, 'Conservar esta nota')
      assert.equal(copied.expenseDate, '2026-07-18')
      assert.equal(copied.categoryId, category.id)
      assert.deepEqual(request('/transactions'), transactionsBeforeCopy)
      assert.deepEqual(readBalances(), balancesBeforeCopy)
      assert.equal(request<Array<{ id: number }>>('/family-expenses?month=2026-07').length, 1)
      request(`/family-expenses/${copied.id}`, 'DELETE')
      assert.deepEqual(request('/transactions'), transactionsBeforeCopy)
      assert.deepEqual(readBalances(), balancesBeforeCopy)
      request(`/transactions/${movement.id}`, 'DELETE')
    }
    const income = request<{ id: number }>('/transactions', 'POST', {
      instrumentId: debit.id, currencyId: 1, type: 'income', amount: 10,
      transactionDate: '2026-07-18', isMsi: false,
    })
    const balancesBeforeRejection = request('/instruments')
    assert.match(requestFailure(`/transactions/${income.id}/duplicate-to-family`, 'POST', {}), /gastos manuales/)
    assert.match(requestFailure(`/transactions/${debitOpening.id}/duplicate-to-family`, 'POST', {}), /gastos manuales/)
    assert.deepEqual(request('/instruments'), balancesBeforeRejection)
    assert.equal(request<Array<{ id: number }>>('/family-expenses?month=2026-07').length, 0)

    const rollbackMovement = request<{ id: number }>('/transactions', 'POST', {
      instrumentId: debit.id, currencyId: 1, type: 'expense', amount: 20,
      transactionDate: '2026-07-18', isMsi: false,
    })
    const balancesBeforeRollback = request('/instruments')
    getDatabase().exec(`
      CREATE TEMP TRIGGER reject_family_copy BEFORE INSERT ON family_expenses
      BEGIN SELECT RAISE(ABORT, 'forced rollback'); END;
    `)
    try {
      requestFailure(`/transactions/${rollbackMovement.id}/duplicate-to-family`, 'POST', {})
      assert.deepEqual(request('/instruments'), balancesBeforeRollback)
      assert.equal(request<Array<{ id: number }>>('/family-expenses?month=2026-07').length, 0)
      assert.ok(request<Array<{ id: number }>>('/transactions').some((item) => item.id === rollbackMovement.id))
    } finally {
      getDatabase().exec('DROP TRIGGER reject_family_copy')
    }
  } finally {
    getDatabase().exec('ROLLBACK TO duplicate_to_family')
    getDatabase().exec('RELEASE duplicate_to_family')
  }

  const balancesBeforeFamilyExpenses = request<Array<{
    id: number
    currentAmount: number | null
    currentBalance: number | null
  }>>('/instruments')
  const familyExpense = request<{
    id: number
    amount: number
    categoryName: string
    expenseDate: string
  }>('/family-expenses', 'POST', {
    categoryId: category.id,
    amount: 850.25,
    description: 'Despensa familiar',
    expenseDate: '2026-07-20',
    notes: 'Compra semanal',
  })
  assert.equal(familyExpense.amount, 850.25)
  assert.equal(familyExpense.categoryName, 'Alimentos')
  const familyExpensesForJuly = request<Array<{ id: number }>>('/family-expenses?month=2026-07')
  assert.deepEqual(familyExpensesForJuly.map((expense) => expense.id), [familyExpense.id])
  assert.equal(request<Array<{ id: number }>>('/family-expenses?month=2026-06').length, 0)
  const familyDashboard = request<{
    month: string
    summary: { total: number; expenseCount: number; averageExpense: number }
    expensesByCategory: Array<{ category: string; total: number }>
  }>('/family/dashboard?month=2026-07')
  assert.equal(familyDashboard.month, '2026-07')
  assert.deepEqual(familyDashboard.summary, {
    total: 850.25,
    expenseCount: 1,
    averageExpense: 850.25,
  })
  assert.deepEqual(familyDashboard.expensesByCategory, [{ category: 'Alimentos', total: 850.25 }])
  const balancesAfterFamilyExpense = request<typeof balancesBeforeFamilyExpenses>('/instruments')
  assert.deepEqual(balancesAfterFamilyExpense, balancesBeforeFamilyExpenses)
  const personalCategoryExpenses = request<Array<{ category: string; total: number }>>(
    '/dashboard/charts/expenses-by-category?period=last_3_months',
  )
  assert.equal(personalCategoryExpenses.find((item) => item.category === 'Alimentos')?.total, 1325.45)
  request(`/family-expenses/${familyExpense.id}`, 'PUT', {
    categoryId: category.id,
    amount: 900,
    description: 'Despensa familiar actualizada',
    expenseDate: '2026-07-20',
  })
  assert.equal(request<{ summary: { total: number } }>('/family/dashboard?month=2026-07').summary.total, 900)
  const incomeOnlyCategory = request<{ id: number }>('/categories', 'POST', {
    name: 'Ingreso familiar no permitido',
    type: 'income',
    isActive: true,
  })
  const invalidFamilyCategoryError = requestFailure('/family-expenses', 'POST', {
    categoryId: incomeOnlyCategory.id,
    amount: 100,
    description: 'Categoria incorrecta',
    expenseDate: '2026-07-20',
  })
  assert.match(invalidFamilyCategoryError, /no corresponde a un gasto/)
  const invalidFamilyMonthError = requestFailure('/family/dashboard?month=2026-13', 'GET', {})
  assert.match(invalidFamilyMonthError, /El mes no es válido/)
  request(`/family-expenses/${familyExpense.id}`, 'DELETE')
  assert.equal(request<Array<{ id: number }>>('/family-expenses?month=2026-07').length, 0)

  request('/transactions', 'POST', {
    instrumentId: credit.id,
    categoryId: category.id,
    currencyId: 1,
    type: 'expense',
    amount: 100,
    description: 'Compra antes del corte',
    transactionDate: '2026-07-10',
    isMsi: false,
  })
  const automaticStatements = request<Array<{
    id: number
    cutOffDate: string
    totalAmount: number
    outstandingAmount: number
  }>>(`/statements?instrument_id=${credit.id}`)
  const automaticStatement = automaticStatements.find((item) => item.cutOffDate === '2026-07-15')
  assert.ok(automaticStatement)
  assert.equal(automaticStatement.totalAmount, 100)
  assert.equal(automaticStatement.outstandingAmount, 100)

  const statement = request<{ id: number; totalAmount: number }>('/statements', 'POST', {
    instrumentId: credit.id,
    cutOffDate: '2026-08-31',
  })
  assert.equal(statement.totalAmount, 200)
  const statementMovements = request<Array<{ description: string }>>(
    `/statements/${statement.id}/movements`,
  )
  assert.equal(statementMovements.length, 1)

  let instruments = request<Array<{ id: number; currentAmount: number | null; currentBalance: number | null; creditUtilization: number | null }>>('/instruments')
  assert.equal(instruments.find((item) => item.id === debit.id)?.currentAmount, 9874.55)
  assert.equal(instruments.find((item) => item.id === credit.id)?.currentBalance, 1300)
  assert.equal(instruments.find((item) => item.id === credit.id)?.creditUtilization, 6.5)

  const overpaymentError = requestFailure('/transfers', 'POST', {
    sourceInstrumentId: debit.id,
    destinationInstrumentId: credit.id,
    amount: 1300.01,
    currencyId: 1,
    transferDate: '2026-07-18',
    type: 'card_payment',
  })
  assert.match(overpaymentError, /no puede superar el saldo actual/)

  const cardPayment = request<{ statementId: number | null }>('/transfers', 'POST', {
    sourceInstrumentId: debit.id,
    destinationInstrumentId: credit.id,
    amount: 100,
    currencyId: 1,
    transferDate: '2026-07-18',
    type: 'card_payment',
  })
  assert.equal(cardPayment.statementId, automaticStatement.id)
  instruments = request('/instruments')
  assert.equal(instruments.find((item) => item.id === debit.id)?.currentAmount, 9774.55)
  assert.equal(instruments.find((item) => item.id === credit.id)?.currentBalance, 1200)
  assert.equal(instruments.find((item) => item.id === credit.id)?.creditUtilization, 6)
  const paidStatements = request<Array<{
    id: number
    isPaid: boolean
    outstandingAmount: number
  }>>(`/statements?instrument_id=${credit.id}`)
  const paidAutomaticStatement = paidStatements.find((item) => item.id === automaticStatement.id)
  assert.equal(paidAutomaticStatement?.isPaid, true)
  assert.equal(paidAutomaticStatement?.outstandingAmount, 0)

  const adjustedPurchase = request<{ id: number }>('/transactions', 'POST', {
    instrumentId: credit.id,
    categoryId: category.id,
    currencyId: 1,
    type: 'expense',
    amount: 50,
    description: 'Ajuste del corte',
    transactionDate: '2026-07-12',
    isMsi: false,
  })
  const adjustedStatements = request<Array<{
    id: number
    isPaid: boolean
    outstandingAmount: number
  }>>(`/statements?instrument_id=${credit.id}`)
  const adjustedAutomaticStatement = adjustedStatements.find(
    (item) => item.id === automaticStatement.id,
  )
  assert.equal(adjustedAutomaticStatement?.isPaid, false)
  assert.equal(adjustedAutomaticStatement?.outstandingAmount, 50)
  request(`/transactions/${adjustedPurchase.id}`, 'DELETE')

  const budget = request<{ spentAmount: number }>('/budgets', 'POST', {
    categoryId: category.id,
    currencyId: 1,
    amount: 1000,
    month: 7,
    year: 2026,
  })
  assert.equal(budget.spentAmount, 1425.45)

  request('/subscriptions', 'POST', {
    name: 'Servicio',
    instrumentId: credit.id,
    categoryId: category.id,
    currencyId: 1,
    amount: 199,
    billingCycle: 'monthly',
    billingDay: 10,
    nextBilling: '2027-01-10',
    isActive: true,
  })
  const fixedExpense = request<{ id: number }>('/fixed-expenses', 'POST', {
    name: 'Renta',
    instrumentId: debit.id,
    categoryId: category.id,
    currencyId: 1,
    estimatedAmount: 5000,
    isVariable: false,
    paymentDay: 1,
    isActive: true,
  })
  const fixedPayment = request<{ id: number }>(`/fixed-expenses/${fixedExpense.id}/payments`, 'POST', {
    amount: 5000,
    periodMonth: 7,
    periodYear: 2026,
    paymentDate: '2026-07-01',
    isPaid: true,
  })
  instruments = request('/instruments')
  assert.equal(instruments.find((item) => item.id === debit.id)?.currentAmount, 4774.55)
  request(`/fixed-expenses/${fixedExpense.id}/payments/${fixedPayment.id}`, 'DELETE')
  instruments = request('/instruments')
  assert.equal(instruments.find((item) => item.id === debit.id)?.currentAmount, 9774.55)
  request(`/fixed-expenses/${fixedExpense.id}/payments`, 'POST', {
    amount: 5000,
    periodMonth: 7,
    periodYear: 2026,
    paymentDate: '2026-07-01',
    isPaid: true,
  })
  const currentDate = new Date()
  const nextFixedExpenseDate = new Date(
    currentDate.getFullYear(),
    currentDate.getMonth() + (currentDate.getDate() > 1 ? 1 : 0),
    1,
  )
  const paidFixedExpensePeriodMonth = nextFixedExpenseDate.getMonth() + 1
  const paidFixedExpensePeriodYear = nextFixedExpenseDate.getFullYear()
  request(`/fixed-expenses/${fixedExpense.id}/payments`, 'POST', {
    amount: 2500,
    periodMonth: paidFixedExpensePeriodMonth,
    periodYear: paidFixedExpensePeriodYear,
    paymentDate: `${paidFixedExpensePeriodYear}-${String(paidFixedExpensePeriodMonth).padStart(2, '0')}-01`,
    isPaid: true,
  })
  const secondFixedExpensePayment = request<{ id: number }>(`/fixed-expenses/${fixedExpense.id}/payments`, 'POST', {
    amount: 2500,
    periodMonth: paidFixedExpensePeriodMonth,
    periodYear: paidFixedExpensePeriodYear,
    paymentDate: `${paidFixedExpensePeriodYear}-${String(paidFixedExpensePeriodMonth).padStart(2, '0')}-02`,
    isPaid: true,
  })
  assert.ok(secondFixedExpensePayment.id > 0)
  const fixedExpensePaymentHistory = request<Array<{
    fixedExpenseId: number
    fixedExpenseName: string | null
  }>>('/fixed-expense-payments')
  assert.equal(
    fixedExpensePaymentHistory.some((payment) => (
      payment.fixedExpenseId === fixedExpense.id && payment.fixedExpenseName === 'Renta'
    )),
    true,
  )
  const upcomingCommitments = request<{
    total: number
    availableAfterCommitments: number
    items: Array<{ name: string; amount: number }>
  }>('/dashboard/upcoming-commitments')
  assert.equal(upcomingCommitments.items.some((item) => item.name === 'Renta'), false)
  const availableBeforeCommitments = request<{ totalAvailable: number }>('/dashboard/summary').totalAvailable
  assert.equal(
    upcomingCommitments.availableAfterCommitments,
    availableBeforeCommitments - upcomingCommitments.total,
  )
  const reminder = request<{ id: number }>('/reminders', 'POST', {
    title: 'Pagar tarjeta',
    reminderDate: '2026-09-05',
    type: 'payment',
    referenceId: statement.id,
    referenceType: 'statement',
    isRead: false,
    isDismissed: false,
  })
  const pendingReminders = request<Array<{ id: number }>>('/reminders/pending')
  assert.equal(pendingReminders.some((item) => item.id === reminder.id), true)

  const loan = request<{ id: number }>('/loans', 'POST', {
    name: 'Prestamo local',
    currencyId: 1,
    originalAmount: 12000,
    annualRate: 12,
    totalInstallments: 12,
    paymentType: 'variable',
    paymentDay: 20,
    startDate: '2026-07-20',
    instrumentId: debit.id,
    isActive: true,
  })
  const payments = request<Array<{ installmentNum: number }>>(`/loans/${loan.id}/payments`)
  assert.equal(payments.length, 12)
  const automaticLoanReminder = request<Array<{
    referenceId: number | null
    referenceType: string | null
    type: string
    isDismissed: boolean
  }>>('/reminders').find((item) => (
    item.type === 'loan' && item.referenceType === 'loan_payment' && !item.isDismissed
  ))
  assert.ok(automaticLoanReminder)
  const dismissedReminders = request<{ dismissedCount: number }>('/reminders/dismiss-all', 'PUT')
  assert.ok(dismissedReminders.dismissedCount > 0)
  const remindersAfterDismissAll = request<Array<{
    referenceId: number | null
    referenceType: string | null
    isDismissed: boolean
  }>>('/reminders')
  assert.equal(remindersAfterDismissAll.some((item) => (
    item.referenceType === automaticLoanReminder.referenceType
    && item.referenceId === automaticLoanReminder.referenceId
    && !item.isDismissed
  )), false)
  const queuedReminder = request<{ id: number }>('/reminders', 'POST', {
    title: 'Recordatorio pendiente para eliminar',
    reminderDate: '2026-09-10',
    type: 'custom',
    isRead: false,
    isDismissed: false,
  })
  const deletedPendingReminders = request<{ deletedCount: number; dismissedCount: number }>('/reminders/pending', 'DELETE')
  assert.equal(deletedPendingReminders.deletedCount, 1)
  assert.equal(deletedPendingReminders.dismissedCount, 0)
  const remindersAfterPendingDeletion = request<Array<{ id: number }>>('/reminders')
  assert.equal(remindersAfterPendingDeletion.some((item) => item.id === queuedReminder.id), false)
  const dismissedManualReminder = request<{ id: number }>('/reminders', 'POST', {
    title: 'Recordatorio descartado para eliminar',
    reminderDate: '2026-09-11',
    type: 'custom',
    isRead: false,
    isDismissed: true,
  })
  const deletedDismissedReminders = request<{ deletedCount: number }>('/reminders/dismissed', 'DELETE')
  assert.ok(deletedDismissedReminders.deletedCount >= 1)
  const remindersAfterDismissedDeletion = request<Array<{
    id: number
    referenceId: number | null
    isAutomatic: boolean
    isDismissed: boolean
  }>>('/reminders')
  assert.equal(remindersAfterDismissedDeletion.some((item) => item.id === dismissedManualReminder.id), false)
  assert.equal(remindersAfterDismissedDeletion.some((item) => (
    item.referenceId === automaticLoanReminder.referenceId && item.isAutomatic && !item.isDismissed
  )), true)
  request(`/loans/${loan.id}/payments/1/pay`, 'POST', { paidDate: '2026-07-20' })

  const summary = request<{ totalAvailable: number; totalCreditDebt: number }>('/dashboard/summary')
  assert.equal(summary.totalCreditDebt, 1200)
  assert.ok(summary.totalAvailable < 9774.55)
  request('/dashboard/charts/expenses-by-category')
  request('/dashboard/charts/cash-flow')
  request('/dashboard/charts/balance-evolution')
  request('/dashboard/charts/future-expenses')

  const simulation = request<{ isFavorable: boolean | null }>('/simulations', 'POST', {
    name: 'Compra de prueba',
    simulationDate: '2026-07-18',
    scenarioType: 'direct_purchase',
    amount: 500,
    instrumentId: debit.id,
  })
  assert.equal(typeof simulation.isFavorable, 'boolean')

  const balancesBeforeSimulation = request('/dashboard/summary')
  const simulationInput = {
    name: 'Escenario MSI', description: 'Prueba de edición', simulationDate: '2026-07-18',
    scenarioType: 'msi', amount: 12000, instrumentId: credit.id, msiMonths: 12,
  }
  type SavedSimulation = {
    id: number
    input: typeof simulationInput & { loanMonths: number | null; annualRate: number | null }
    resultJson: { monthlyImpact: number }
  }
  for (const [months, monthlyImpact] of [[2, 6000], [5, 2400], [25, 480], [37, 324.32], [60, 200], [Number.MAX_SAFE_INTEGER, 0]]) {
    const customSimulation = request<SavedSimulation>('/simulations', 'POST', { ...simulationInput, msiMonths: months })
    assert.equal(customSimulation.input.msiMonths, months)
    assert.equal(customSimulation.resultJson.monthlyImpact, monthlyImpact)
    assert.equal(request<SavedSimulation[]>('/simulations').find((item) => item.id === customSimulation.id)?.input.msiMonths, months)
    request(`/simulations/${customSimulation.id}`, 'DELETE')
  }
  const msiSimulation = request<SavedSimulation>('/simulations', 'POST', simulationInput)
  assert.equal(msiSimulation.input.msiMonths, 12)
  assert.equal(msiSimulation.resultJson.monthlyImpact, 1000)
  const simulationCount = request<unknown[]>('/simulations').length
  const updatedSimulation = request<SavedSimulation>(`/simulations/${msiSimulation.id}`, 'PUT', {
    ...simulationInput, name: 'MSI editado', msiMonths: 5,
  })
  assert.equal(updatedSimulation.id, msiSimulation.id)
  assert.equal(updatedSimulation.input.name, 'MSI editado')
  assert.equal(updatedSimulation.input.msiMonths, 5)
  assert.equal(updatedSimulation.resultJson.monthlyImpact, 2400)
  assert.equal(request<unknown[]>('/simulations').length, simulationCount)
  assert.equal(request<SavedSimulation[]>('/simulations').find((item) => item.id === msiSimulation.id)?.input.msiMonths, 5)
  for (const invalidInput of [
    ...[null, 0, 1, -2, 2.5, '5', true, [], {}, Number.MAX_SAFE_INTEGER + 1]
      .map((msiMonths) => ({ ...simulationInput, msiMonths })),
    { ...simulationInput, instrumentId: debit.id },
    { ...simulationInput, amount: -1 },
    { ...simulationInput, instrumentId: 999999 },
    { ...simulationInput, scenarioType: 'loan', loanMonths: 12 },
  ]) {
    requestFailure(`/simulations/${msiSimulation.id}`, 'PUT', invalidInput)
  }
  assert.equal(request<SavedSimulation[]>('/simulations').find((item) => item.id === msiSimulation.id)?.input.msiMonths, 5)
  requestFailure('/simulations/999999', 'PUT', simulationInput)
  const loanSimulation = request<SavedSimulation>(`/simulations/${msiSimulation.id}`, 'PUT', {
    ...simulationInput, scenarioType: 'loan', loanMonths: 24, annualRate: 18,
  })
  assert.equal(loanSimulation.input.loanMonths, 24)
  assert.equal(loanSimulation.input.annualRate, 18)
  assert.equal(loanSimulation.input.msiMonths, null)
  assert.equal(loanSimulation.input.instrumentId, null)
  // Legacy MSI snapshots recover a unique term in the main process.
  const legacySnapshot = { instrument: { id: credit.id } }
  getDatabase().prepare('UPDATE simulations SET snapshot_json = ?, result_json = ? WHERE id = ?')
    .run(JSON.stringify(legacySnapshot), JSON.stringify({ scenarioType: 'msi', amount: 12000, monthlyImpact: 1000 }), msiSimulation.id)
  assert.equal(request<SavedSimulation[]>('/simulations').find((item) => item.id === msiSimulation.id)?.input.msiMonths, 12)
  request(`/simulations/${msiSimulation.id}`, 'DELETE')
  assert.deepEqual(request('/dashboard/summary'), balancesBeforeSimulation)

  // Isolate the decision rules from the dated fixtures used by other operations.
  const simulationDb = getDatabase()
  simulationDb.exec('SAVEPOINT simulation_rules')
  try {
    simulationDb.prepare('UPDATE transactions SET transaction_date = ?, msi_remaining = 0').run('2026-07-01')
    simulationDb.prepare('UPDATE subscriptions SET is_active = 0').run()
    simulationDb.prepare('UPDATE fixed_expenses SET is_active = 0').run()
    simulationDb.prepare('UPDATE loans SET is_active = 0').run()
    simulationDb.prepare('UPDATE financial_instruments SET current_amount_cents = ? WHERE id = ?').run(10000000, debit.id)
    simulationDb.prepare('UPDATE financial_instruments SET credit_limit_cents = ?, current_balance_cents = ? WHERE id = ?')
      .run(7510000, 2606986, credit.id)
    const insertSimulationTransaction = simulationDb.prepare(`
      INSERT INTO transactions (instrument_id, currency_id, type, amount_cents, transaction_date,
        is_msi, msi_months, msi_monthly_amount_cents, msi_remaining, source_type)
      SELECT id, currency_id, ?, ?, ?, ?, ?, ?, ?, ? FROM financial_instruments WHERE id = ?
    `)
    for (const date of ['2026-04-01', '2026-05-01', '2026-06-30']) {
      insertSimulationTransaction.run('income', 3000000, date, 0, null, null, null, null, debit.id)
      insertSimulationTransaction.run('expense', 100000, date, 0, null, null, null, null, debit.id)
    }
    for (const date of ['2026-03-31', '2026-07-01', '2026-08-01']) {
      insertSimulationTransaction.run('income', 90000000, date, 0, null, null, null, null, debit.id)
    }
    insertSimulationTransaction.run('income', 90000000, '2026-06-01', 0, null, null, null, 'opening_balance', debit.id)
    insertSimulationTransaction.run('expense', 1200000, '2026-06-01', 1, 12, 100000, 6, null, credit.id)
    insertSimulationTransaction.run('expense', 1200000, '2026-06-01', 1, 12, 100000, 0, null, credit.id)
    type DecisionSimulation = {
      isFavorable: boolean
      input: { creditUtilizationWarningThreshold: number }
      snapshotJson: {
        averageMonthlyIncome: number; averageMonthlyExpense: number; monthlyMsiPayments: number
        averagePeriodStart: string; averagePeriodEndExclusive: string
      }
      resultJson: {
        reasons: string[]; warnings: string[]; projectedCreditUtilization: number
        monthlyDisposable: number; debtServiceRatio: number
      }
    }
    const decisionInput = { ...simulationInput, amount: 18499, msiMonths: 24 }
    const decision = request<DecisionSimulation>('/simulations', 'POST', decisionInput)
    assert.equal(decision.snapshotJson.averagePeriodStart, '2026-04-01')
    assert.equal(decision.snapshotJson.averagePeriodEndExclusive, '2026-07-01')
    assert.equal(decision.snapshotJson.averageMonthlyIncome, 30000)
    assert.equal(decision.snapshotJson.averageMonthlyExpense, 1000)
    assert.equal(decision.snapshotJson.monthlyMsiPayments, 1000)
    assert.equal(decision.resultJson.monthlyDisposable, 28000)
    assert.equal(decision.resultJson.projectedCreditUtilization, 59.35)
    assert.equal(decision.isFavorable, true)
    assert.deepEqual(decision.resultJson.reasons, [])
    assert.ok(decision.resultJson.warnings.some((warning) => warning.includes('50%')))
    const relaxed = request<DecisionSimulation>('/simulations', 'POST', { ...decisionInput, creditUtilizationWarningThreshold: 60 })
    assert.equal(relaxed.input.creditUtilizationWarningThreshold, 60)
    assert.equal(relaxed.isFavorable, true)
    assert.equal(relaxed.resultJson.warnings.some((warning) => warning.includes('umbral')), false)
    const exceedsCredit = request<DecisionSimulation>('/simulations', 'POST', { ...decisionInput, amount: 60000 })
    assert.equal(exceedsCredit.isFavorable, false)
    assert.ok(exceedsCredit.resultJson.reasons.some((reason) => reason.includes('excede el crédito')))
    const debtOverLimit = request<DecisionSimulation>('/simulations', 'POST', {
      ...decisionInput, scenarioType: 'loan', instrumentId: null, amount: 144000, loanMonths: 12, annualRate: 0,
    })
    assert.equal(debtOverLimit.isFavorable, false)
    assert.ok(debtOverLimit.resultJson.reasons.some((reason) => reason.includes('40%')))
    const debtAtLimit = request<DecisionSimulation>('/simulations', 'POST', {
      ...decisionInput, scenarioType: 'loan', instrumentId: null, amount: 132000, loanMonths: 12, annualRate: 0,
    })
    assert.equal(debtAtLimit.isFavorable, true)
    assert.equal(debtAtLimit.resultJson.debtServiceRatio, 40)
    const insufficientMargin = request<DecisionSimulation>('/simulations', 'POST', {
      ...decisionInput, scenarioType: 'loan', instrumentId: null, amount: 360000, loanMonths: 12, annualRate: 0,
    })
    assert.equal(insufficientMargin.isFavorable, false)
    assert.ok(insufficientMargin.resultJson.reasons.some((reason) => reason.includes('margen mensual')))
    const insufficientReserve = request<DecisionSimulation>('/simulations', 'POST', {
      ...decisionInput, scenarioType: 'direct_purchase', instrumentId: debit.id, amount: 99999,
    })
    assert.equal(insufficientReserve.isFavorable, false)
    assert.ok(insufficientReserve.resultJson.reasons.some((reason) => reason.includes('reserva')))
    insertSimulationTransaction.run('expense', 100000, '2026-06-01', 1, 3, 33333, 1, null, credit.id)
    const finalMsiPayment = request<DecisionSimulation>('/simulations', 'POST', decisionInput)
    assert.equal(finalMsiPayment.snapshotJson.monthlyMsiPayments, 1333.34)
    for (const threshold of [0, 101, 50.5, '50']) {
      requestFailure('/simulations', 'POST', { ...decisionInput, creditUtilizationWarningThreshold: threshold })
    }
    simulationDb.prepare("UPDATE transactions SET transaction_date = ? WHERE type = 'income'").run('2026-07-01')
    const noIncome = request<DecisionSimulation>('/simulations', 'POST', decisionInput)
    assert.equal(noIncome.isFavorable, false)
    assert.ok(noIncome.resultJson.reasons.some((reason) => reason.includes('No hay ingresos')))
  } finally {
    simulationDb.exec('ROLLBACK TO simulation_rules')
    simulationDb.exec('RELEASE simulation_rules')
  }
  assert.deepEqual(request('/dashboard/summary'), balancesBeforeSimulation)

  const info = request<{ schemaVersion: string }>('/database/info')
  assert.equal(info.schemaVersion, '8')

  const cardBeforeHistorical = request<Array<{
    id: number
    currentBalance: number
  }>>('/instruments').find((item) => item.id === credit.id)
  const historical = request<{ id: number; sourceType: string | null }>('/transactions', 'POST', {
    instrumentId: credit.id,
    categoryId: category.id,
    currencyId: 1,
    type: 'expense',
    amount: 75,
    description: 'Historico ya incluido',
    transactionDate: '2026-06-10',
    isMsi: false,
    affectsBalance: false,
    sourceType: 'opening_balance',
  })
  assert.equal(historical.sourceType, null)
  const cardAfterHistorical = request<Array<{
    id: number
    currentBalance: number
  }>>('/instruments').find((item) => item.id === credit.id)
  assert.equal(cardAfterHistorical?.currentBalance, cardBeforeHistorical?.currentBalance)
  request(`/transactions/${historical.id}`, 'DELETE')

  const reconciliationAccount = request<{ id: number }>('/instruments', 'POST', {
    bankId: bank.id,
    name: 'Cuenta para conciliacion',
    type: 'account',
    currencyId: 1,
    currentAmount: 100,
    isActive: true,
  })
  const reconciliationExpense = request<{ id: number }>('/transactions', 'POST', {
    instrumentId: reconciliationAccount.id,
    categoryId: category.id,
    currencyId: 1,
    type: 'expense',
    amount: 10,
    transactionDate: '2026-07-18',
    isMsi: false,
    affectsBalance: true,
  })
  request(`/instruments/${reconciliationAccount.id}/reconcile`, 'POST', {
    actualBalance: 95,
    reconciliationDate: '2026-07-18',
    notes: 'Prueba',
  })
  let reconciled = request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === reconciliationAccount.id)
  assert.equal(reconciled?.currentAmount, 95)
  request(`/instruments/${reconciliationAccount.id}`, 'PUT', {
    bankId: bank.id,
    name: 'Cuenta para conciliacion',
    type: 'account',
    currencyId: 1,
    currentAmount: 95,
    notes: 'Saldo corregido mediante conciliacion',
    isActive: true,
  })
  request(`/instruments/${reconciliationAccount.id}`, 'DELETE')
  request(`/transactions/${reconciliationExpense.id}`, 'DELETE')
  reconciled = request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === reconciliationAccount.id)
  assert.equal(reconciled?.currentAmount, 105)

  const availableBeforeLinkedCard = request<{ totalAvailable: number }>('/dashboard/summary').totalAvailable
  request('/instruments', 'POST', {
    bankId: bank.id,
    name: 'Tarjeta vinculada',
    type: 'debit_card',
    currencyId: 1,
    currentAmount: 0,
    linkedAccountId: debit.id,
    isActive: true,
  })
  const availableAfterLinkedCard = request<{ totalAvailable: number }>('/dashboard/summary').totalAvailable
  assert.equal(availableAfterLinkedCard, availableBeforeLinkedCard)

  request('/recurring-incomes', 'POST', {
    name: 'Nomina automatica',
    instrumentId: debit.id,
    currencyId: 1,
    amount: 250,
    frequency: 'monthly',
    paymentDay: 18,
    nextPayment: '2026-07-18',
    isActive: true,
  })
  const recurringTransactions = request<Array<{ description: string | null }>>('/transactions')
  assert.equal(
    recurringTransactions.some((item) => item.description === 'Ingreso automático: Nomina automatica'),
    true,
  )
  setLanguage('en')
  assert.ok(request<Array<{ description: string }>>('/transactions')
    .some((item) => item.description === 'Automatic income: Nomina automatica'))
  setLanguage('es')
  const biweeklyIncome = request<{ paymentDay: number | null; secondPaymentDay: number | null }>('/recurring-incomes', 'POST', {
    name: 'Ingreso quincenal',
    instrumentId: debit.id,
    currencyId: 1,
    amount: 250,
    frequency: 'biweekly',
    paymentDay: 15,
    secondPaymentDay: 30,
    nextPayment: '2099-08-15',
    isActive: true,
  })
  assert.equal(biweeklyIncome.paymentDay, 15)
  assert.equal(biweeklyIncome.secondPaymentDay, 30)

  const goal = request<{ id: number; progressPercent: number }>('/savings-goals', 'POST', {
    name: 'Fondo de emergencia',
    targetAmount: 30000,
    currentAmount: 7500,
    instrumentId: debit.id,
    isActive: true,
  })
  assert.equal(goal.progressPercent, 25)

  const splitSource = request<{ id: number }>('/instruments', 'POST', {
    bankId: bank.id,
    name: 'Cuenta para pagos divididos',
    type: 'account',
    currencyId: 1,
    currentAmount: 1000,
    isActive: true,
  })
  const splitCard = request<{ id: number }>('/instruments', 'POST', {
    bankId: bank.id,
    name: 'Tarjeta pagos divididos',
    type: 'credit_card',
    currencyId: 1,
    creditLimit: 5000,
    currentBalance: 0,
    cutOffDay: 10,
    paymentDueDay: 20,
    isActive: true,
  })
  request('/transactions', 'POST', {
    instrumentId: splitCard.id,
    categoryId: category.id,
    currencyId: 1,
    type: 'expense',
    amount: 100,
    transactionDate: '2026-01-05',
    isMsi: false,
    affectsBalance: true,
  })
  request('/transactions', 'POST', {
    instrumentId: splitCard.id,
    categoryId: category.id,
    currencyId: 1,
    type: 'expense',
    amount: 150,
    transactionDate: '2026-02-05',
    isMsi: false,
    affectsBalance: true,
  })
  let splitStatements = request<Array<{
    id: number
    cutOffDate: string
    isPaid: boolean
    outstandingAmount: number
  }>>(`/statements?instrument_id=${splitCard.id}`)
  const splitPayment = request<{ id: number }>('/transfers', 'POST', {
    sourceInstrumentId: splitSource.id,
    destinationInstrumentId: splitCard.id,
    amount: 200,
    currencyId: 1,
    transferDate: '2026-03-01',
    type: 'card_payment',
  })
  splitStatements = request(`/statements?instrument_id=${splitCard.id}`)
  assert.equal(splitStatements.find((item) => item.cutOffDate === '2026-01-10')?.isPaid, true)
  assert.equal(splitStatements.find((item) => item.cutOffDate === '2026-02-10')?.outstandingAmount, 50)

  const paymentMovementsPath = `/transactions?instrument_id=${splitCard.id}&page=1`
  const balancesAfterSplitPayment = request('/instruments')
  const paymentMovements = request<{
    transactions: Array<{ id: number; type: string; amount: number; sourceInstrumentId?: number }>
    total: number
    activeMsiTransactions: Array<{ type: string }>
  }>(paymentMovementsPath)
  assert.equal(paymentMovements.total, 3)
  assert.equal(paymentMovements.transactions[0]?.type, 'card_payment')
  assert.equal(paymentMovements.transactions[0]?.id, splitPayment.id)
  assert.equal(paymentMovements.transactions[0]?.amount, 200)
  assert.equal(paymentMovements.transactions[0]?.sourceInstrumentId, splitSource.id)
  assert.ok(paymentMovements.activeMsiTransactions.every((item) => item.type !== 'card_payment'))
  const sourcePaymentMovements = request<{ transactions: Array<{ id: number; type: string }> }>(
    `/transactions?instrument_id=${splitSource.id}&page=1`,
  )
  assert.ok(sourcePaymentMovements.transactions.some((item) => item.type === 'card_payment' && item.id === splitPayment.id))
  const mixedPaymentPath = `${paymentMovementsPath}&instrument_id=${splitSource.id}&type=expense&type=card_payment`
  const mixedPaymentMovements = request<typeof paymentMovements>(mixedPaymentPath)
  assert.equal(mixedPaymentMovements.total, 3)
  assert.deepEqual(mixedPaymentMovements.transactions.map((item) => item.type), ['card_payment', 'expense', 'expense'])
  const onlyPayments = request<typeof paymentMovements>(`${paymentMovementsPath}&instrument_id=${splitSource.id}&type=card_payment`)
  assert.deepEqual(onlyPayments.transactions.map((item) => item.id), [splitPayment.id])
  assert.deepEqual(onlyPayments.activeMsiTransactions, [])
  for (const filter of [
    'type=expense', 'type=income', `category_id=${category.id}`,
    'auto_adjustments_only=true', 'from_date=2026-03-02', 'to_date=2026-02-28',
    'search=Inexistente',
  ]) {
    const filtered = request<{ transactions: Array<{ type: string }> }>(`${paymentMovementsPath}&${filter}`)
    assert.ok(filtered.transactions.every((item) => item.type !== 'card_payment'), filter)
  }
  for (const name of ['Cuenta para pagos divididos', 'Tarjeta pagos divididos']) {
    const searched = request<{ transactions: Array<{ type: string }> }>(
      `${paymentMovementsPath}&search=${encodeURIComponent(name)}`,
    )
    assert.ok(searched.transactions.some((item) => item.type === 'card_payment'))
  }
  assert.deepEqual(request('/instruments'), balancesAfterSplitPayment)
  const rawCardTransactions = request<Array<{ type: string }>>(`/transactions?instrument_id=${splitCard.id}`)
  assert.equal(rawCardTransactions.length, 2)
  assert.ok(rawCardTransactions.every((item) => item.type === 'expense'))

  const paymentPaginationIds: number[] = []
  for (let index = 1; index <= 10; index += 1) {
    const entry = request<{ id: number }>('/transactions', 'POST', {
      instrumentId: splitSource.id,
      currencyId: 1,
      type: 'expense',
      amount: 1,
      transactionDate: `2026-02-${String(index).padStart(2, '0')}`,
      affectsBalance: false,
      isMsi: false,
    })
    paymentPaginationIds.push(entry.id)
  }
  const paymentPaginationFilter = `/transactions?instrument_id=${splitSource.id}&from_date=2026-02-01&to_date=2026-03-01`
  const paymentFirstPage = request<{ total: number; totalPages: number; transactions: Array<{ type: string }> }>(
    `${paymentPaginationFilter}&page=1`,
  )
  assert.equal(paymentFirstPage.total, 11)
  assert.equal(paymentFirstPage.totalPages, 2)
  assert.equal(paymentFirstPage.transactions.length, 10)
  assert.equal(paymentFirstPage.transactions[0]?.type, 'card_payment')
  const paymentLastPage = request<{ page: number; transactions: Array<{ id: number; type: string }> }>(
    `${paymentPaginationFilter}&page=2`,
  )
  assert.equal(paymentLastPage.page, 2)
  assert.equal(paymentLastPage.transactions.length, 1)
  assert.equal(paymentLastPage.transactions[0]?.id, paymentPaginationIds[0])
  assert.equal(paymentLastPage.transactions[0]?.type, 'expense')
  for (const id of paymentPaginationIds) request(`/transactions/${id}`, 'DELETE')
  assert.deepEqual(request('/instruments'), balancesAfterSplitPayment)

  const lowBalanceSource = request<{ id: number }>('/instruments', 'POST', {
    bankId: bank.id,
    name: 'Cuenta sin saldo suficiente',
    type: 'account',
    currencyId: 1,
    currentAmount: 10,
    isActive: true,
  })
  const insufficientPaymentError = requestFailure('/transfers', 'POST', {
    sourceInstrumentId: lowBalanceSource.id,
    destinationInstrumentId: splitCard.id,
    amount: 20,
    currencyId: 1,
    transferDate: '2026-03-01',
    type: 'card_payment',
  })
  assert.match(insufficientPaymentError, /saldo suficiente/)
  request(`/instruments/${lowBalanceSource.id}`, 'DELETE')

  const debitCardSource = request<{ id: number }>('/instruments', 'POST', {
    bankId: bank.id,
    name: 'Tarjeta de débito para abonos',
    type: 'debit_card',
    currencyId: 1,
    currentAmount: 0,
    linkedAccountId: splitSource.id,
    isActive: true,
  })
  const debitBeforeDebitCardPayment = request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === splitSource.id)?.currentAmount
  const debitCardPayment = request<{ id: number }>('/transfers', 'POST', {
    sourceInstrumentId: debitCardSource.id,
    destinationInstrumentId: splitCard.id,
    amount: 25,
    currencyId: 1,
    transferDate: '2026-03-02',
    type: 'card_payment',
  })
  const debitAfterDebitCardPayment = request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === splitSource.id)?.currentAmount
  assert.equal(debitAfterDebitCardPayment, (debitBeforeDebitCardPayment ?? 0) - 25)
  request(`/transfers/${debitCardPayment.id}`, 'DELETE')
  const debitAfterDebitCardPaymentDelete = request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === splitSource.id)?.currentAmount
  assert.equal(debitAfterDebitCardPaymentDelete, debitBeforeDebitCardPayment)
  request(`/instruments/${debitCardSource.id}`, 'DELETE')

  request(`/transfers/${splitPayment.id}`, 'DELETE')
  const movementsAfterPaymentDelete = request<{ total: number; transactions: Array<{ type: string }> }>(paymentMovementsPath)
  assert.equal(movementsAfterPaymentDelete.total, 2)
  assert.ok(movementsAfterPaymentDelete.transactions.every((item) => item.type !== 'card_payment'))
  splitStatements = request(`/statements?instrument_id=${splitCard.id}`)
  assert.equal(splitStatements.find((item) => item.cutOffDate === '2026-01-10')?.outstandingAmount, 100)
  assert.equal(splitStatements.find((item) => item.cutOffDate === '2026-02-10')?.outstandingAmount, 150)

  getDatabase().exec('SAVEPOINT card_statement_reconciliation')
  try {
    const card = request<{ id: number }>('/instruments', 'POST', {
      bankId: bank.id, name: 'Tarjeta conciliada', type: 'credit_card', currencyId: 1,
      creditLimit: 1000, currentBalance: 0, cutOffDay: 10, paymentDueDay: 20,
    })
    const purchase = (amount: number, transactionDate: string) => request('/transactions', 'POST', {
      instrumentId: card.id, currencyId: 1, type: 'expense', amount, transactionDate,
    })
    const payment = (amount: number, transferDate: string, statementId?: number) =>
      request<{ id: number; amount: number; statementId: number | null }>('/transfers', 'POST', {
        sourceInstrumentId: splitSource.id, destinationInstrumentId: card.id, currencyId: 1,
        type: 'card_payment', amount, transferDate, statementId,
      })
    const reconcile = (actualBalance: number, reconciliationDate: string) =>
      request(`/instruments/${card.id}/reconcile`, 'POST', { actualBalance, reconciliationDate })
    const statementFor = (cutOffDate: string) => {
      const result = request<Array<{
        id: number; cutOffDate: string; totalAmount: number; paidAmount: number;
        reconciliationApplied: number; outstandingAmount: number; isPaid: boolean;
      }>>(`/statements?instrument_id=${card.id}`).find((item) => item.cutOffDate === cutOffDate)
      assert.ok(result)
      return result
    }

    purchase(100, '2026-05-05')
    payment(80, '2026-05-11')
    assert.equal(statementFor('2026-05-10').outstandingAmount, 20)
    reconcile(0, '2026-05-12')
    assert.equal(statementFor('2026-05-10').outstandingAmount, 0)
    assert.equal(statementFor('2026-05-10').reconciliationApplied, 20)

    purchase(150, '2026-06-05')
    reconcile(125, '2026-05-09')
    assert.equal(statementFor('2026-05-10').paidAmount, 75)
    assert.equal(statementFor('2026-05-10').reconciliationApplied, 25)
    assert.equal(statementFor('2026-06-10').paidAmount, 5)
    const junePayment = payment(125, '2026-06-11')
    const june = statementFor('2026-06-10')
    assert.equal(junePayment.amount, 125)
    assert.equal(june.paidAmount, 130)
    assert.equal(june.reconciliationApplied, 20)
    assert.equal(june.outstandingAmount, 0)
    assert.equal(june.isPaid, true)

    purchase(40, '2026-07-11')
    const currentBalance = () => request<Array<{ id: number; currentBalance: number }>>('/instruments')
      .find((item) => item.id === card.id)?.currentBalance
    assert.equal(currentBalance(), 40)
    assert.equal(statementFor('2026-06-10').outstandingAmount, 0)
    assert.equal(statementFor('2026-07-10').outstandingAmount, 0)

    purchase(10, '2026-07-09')
    request(`/transfers/${junePayment.id}`, 'DELETE')
    const july = statementFor('2026-07-10')
    const targetedPayment = payment(10, '2026-07-12', july.id)
    assert.equal(targetedPayment.statementId, july.id)
    assert.equal(statementFor('2026-06-10').outstandingAmount, 125)
    assert.equal(statementFor('2026-07-10').outstandingAmount, 0)
    assert.equal(currentBalance(), 165)
  } finally {
    getDatabase().exec('ROLLBACK TO card_statement_reconciliation')
    getDatabase().exec('RELEASE card_statement_reconciliation')
  }

  const adjustableLoan = request<{ id: number }>('/loans', 'POST', {
    name: 'Prestamo con abono extra',
    currencyId: 1,
    originalAmount: 1000,
    annualRate: 12,
    totalInstallments: 10,
    paymentType: 'variable',
    paymentDay: 18,
    startDate: '2026-07-18',
    instrumentId: debit.id,
    isActive: true,
  })
  const adjustablePaid = request<{ loan: { remainingAmount: number } }>(
    `/loans/${adjustableLoan.id}/payments/1/pay`,
    'POST',
    { paidDate: '2026-07-18', amount: 160 },
  )
  assert.equal(adjustablePaid.loan.remainingAmount, 850)
  const adjustableUndone = request<{ loan: { remainingAmount: number } }>(
    `/loans/${adjustableLoan.id}/payments/1/unpay`,
    'POST',
    {},
  )
  assert.equal(adjustableUndone.loan.remainingAmount, 1000)

  const balanceBeforeLoanReconciliation = request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === debit.id)?.currentAmount
  const reconciledLoan = request<{ remainingAmount: number; isActive: boolean }>(
    `/loans/${adjustableLoan.id}/reconcile`,
    'POST',
    {
      actualBalance: 720,
      reconciliationDate: '2026-07-19',
      notes: 'Saldo confirmado con el acreedor',
    },
  )
  assert.equal(reconciledLoan.remainingAmount, 720)
  assert.equal(reconciledLoan.isActive, true)
  const balanceAfterLoanReconciliation = request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === debit.id)?.currentAmount
  assert.equal(balanceAfterLoanReconciliation, balanceBeforeLoanReconciliation)
  const reconciledPayments = request<Array<{ principal: number | null; isPaid: boolean }>>(
    `/loans/${adjustableLoan.id}/payments`,
  )
  assert.equal(reconciledPayments.filter((payment) => !payment.isPaid).reduce(
    (total, payment) => total + (payment.principal ?? 0),
    0,
  ), 720)
  const loanReconciliationRecord = getDatabase().prepare(`
    SELECT previous_remaining_cents, actual_remaining_cents, reconciliation_date, notes
    FROM loan_reconciliations WHERE loan_id = ?
  `).get(adjustableLoan.id) as {
    previous_remaining_cents: number
    actual_remaining_cents: number
    reconciliation_date: string
    notes: string | null
  }
  assert.deepEqual(loanReconciliationRecord, {
    previous_remaining_cents: 100000,
    actual_remaining_cents: 72000,
    reconciliation_date: '2026-07-19',
    notes: 'Saldo confirmado con el acreedor',
  })
  const duplicateLoanReconciliationError = requestFailure(
    `/loans/${adjustableLoan.id}/reconcile`,
    'POST',
    { actualBalance: 720, reconciliationDate: '2026-07-19' },
  )
  assert.match(duplicateLoanReconciliationError, /ya coincide/)
  const settledLoan = request<{ remainingAmount: number; isActive: boolean }>(
    `/loans/${adjustableLoan.id}/reconcile`,
    'POST',
    { actualBalance: 0, reconciliationDate: '2026-07-19' },
  )
  assert.equal(settledLoan.remainingAmount, 0)
  assert.equal(settledLoan.isActive, false)
  assert.equal(request<Array<{ isPaid: boolean }>>(`/loans/${adjustableLoan.id}/payments`).length, 0)

  const archivedLoan = request<{ id: number }>('/loans', 'POST', {
    name: 'Préstamo archivado para liquidar',
    currencyId: 1,
    originalAmount: 1000,
    annualRate: 12,
    totalInstallments: 10,
    paymentType: 'variable',
    paymentDay: 18,
    startDate: '2026-07-18',
    instrumentId: debit.id,
    isActive: true,
  })
  request(`/loans/${archivedLoan.id}/payments/1/pay`, 'POST', { paidDate: '2026-07-18' })
  const historyBeforeSettlement = request<Array<{ isPaid: boolean }>>(`/loans/${archivedLoan.id}/payments`)
    .filter((payment) => payment.isPaid)
  const accountBeforeSettlement = request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === debit.id)?.currentAmount
  request(`/loans/${archivedLoan.id}`, 'DELETE')
  const archived = request<Array<{ id: number; remainingAmount: number; isActive: boolean }>>('/loans')
    .find((item) => item.id === archivedLoan.id)
  assert.equal(archived?.remainingAmount, 900)
  assert.equal(archived?.isActive, false)
  const settledArchivedLoan = request<{ remainingAmount: number; isActive: boolean }>(
    `/loans/${archivedLoan.id}/reconcile`, 'POST', {
      actualBalance: 0,
      reconciliationDate: '2026-07-19',
      notes: 'Liquidación confirmada con el acreedor',
    },
  )
  assert.equal(settledArchivedLoan.remainingAmount, 0)
  assert.equal(settledArchivedLoan.isActive, false)
  assert.deepEqual(request(`/loans/${archivedLoan.id}/payments`), historyBeforeSettlement)
  assert.equal(request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === debit.id)?.currentAmount, accountBeforeSettlement)

  const payrollLoan = request<{ id: number }>('/loans', 'POST', {
    name: 'Prestamo descontado de nomina',
    currencyId: 1,
    originalAmount: 400,
    annualRate: 12,
    totalInstallments: 4,
    paymentType: 'fixed',
    fixedPayment: 110,
    paymentFrequency: 'weekly',
    startDate: '2099-01-01',
    instrumentId: debit.id,
    affectsInstrumentBalance: false,
    isActive: true,
  })
  const payrollSchedule = request<Array<{ paymentDate: string }>>(`/loans/${payrollLoan.id}/payments`)
  assert.equal(payrollSchedule[0]?.paymentDate, '2099-01-01')
  assert.equal(payrollSchedule[1]?.paymentDate, '2099-01-08')

  const scheduledBiweeklyLoan = request<{ id: number; paymentDay: number | null; secondPaymentDay: number | null }>('/loans', 'POST', {
    name: 'Prestamo quincenal con dias fijos',
    currencyId: 1,
    originalAmount: 600,
    annualRate: 12,
    totalInstallments: 4,
    paymentType: 'fixed',
    fixedPayment: 160,
    paymentFrequency: 'biweekly',
    paymentDay: 14,
    secondPaymentDay: 30,
    startDate: '2028-02-01',
    isActive: true,
  })
  assert.equal(scheduledBiweeklyLoan.paymentDay, 14)
  assert.equal(scheduledBiweeklyLoan.secondPaymentDay, 30)
  const scheduledBiweeklyPayments = request<Array<{ paymentDate: string }>>(`/loans/${scheduledBiweeklyLoan.id}/payments`)
  assert.deepEqual(
    scheduledBiweeklyPayments.map((payment) => payment.paymentDate),
    ['2028-02-14', '2028-02-29', '2028-03-14', '2028-03-30'],
  )
  const invalidBiweeklyLoanError = requestFailure('/loans', 'POST', {
    name: 'Prestamo quincenal invalido',
    currencyId: 1,
    originalAmount: 600,
    totalInstallments: 4,
    paymentType: 'fixed',
    fixedPayment: 160,
    paymentFrequency: 'biweekly',
    paymentDay: 30,
    secondPaymentDay: 14,
    startDate: '2028-02-01',
    isActive: true,
  })
  assert.match(invalidBiweeklyLoanError, /segundo día de pago quincenal debe ser posterior/)
  const balanceBeforePayrollPayment = request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === debit.id)?.currentAmount
  const payrollPayment = request<{
    loan: { remainingAmount: number }
    payment: { affectsInstrumentBalance: boolean }
  }>(`/loans/${payrollLoan.id}/payments/1/pay`, 'POST', { paidDate: '2099-01-01' })
  const balanceAfterPayrollPayment = request<Array<{ id: number; currentAmount: number }>>('/instruments')
    .find((item) => item.id === debit.id)?.currentAmount
  assert.equal(balanceAfterPayrollPayment, balanceBeforePayrollPayment)
  assert.ok(payrollPayment.loan.remainingAmount < 400)
  assert.equal(payrollPayment.payment.affectsInstrumentBalance, false)

  const paginatedTransactionIds: number[] = []
  for (let index = 1; index <= 11; index += 1) {
    const transaction = request<{ id: number }>('/transactions', 'POST', {
      instrumentId: debit.id,
      categoryId: category.id,
      currencyId: 1,
      type: 'expense',
      amount: 1,
      description: `Movimiento paginado ${index}`,
      transactionDate: `2026-10-${String(index).padStart(2, '0')}`,
      isMsi: false,
      affectsBalance: true,
    })
    paginatedTransactionIds.push(transaction.id)
  }
  const paginatedFirstPage = request<{
    transactions: Array<{ id: number; description: string | null }>
    page: number
    pageSize: number
    total: number
    totalPages: number
  }>('/transactions?search=Movimiento%20paginado&page=1')
  assert.equal(paginatedFirstPage.transactions.length, 10)
  assert.equal(paginatedFirstPage.page, 1)
  assert.equal(paginatedFirstPage.pageSize, 10)
  assert.equal(paginatedFirstPage.total, 11)
  assert.equal(paginatedFirstPage.totalPages, 2)
  const paginatedSecondPage = request<{
    transactions: Array<{ id: number; description: string | null }>
    page: number
  }>('/transactions?search=Movimiento%20paginado&page=2')
  assert.equal(paginatedSecondPage.transactions.length, 1)
  assert.equal(paginatedSecondPage.page, 2)
  assert.equal(paginatedSecondPage.transactions[0]?.description, 'Movimiento paginado 1')
  const categorySearchPage = request<{ total: number }>('/transactions?search=Alimentos&page=1')
  assert.ok(categorySearchPage.total >= 11)
  const instrumentSearchPage = request<{ total: number }>('/transactions?search=Cuenta%20principal&page=1')
  assert.ok(instrumentSearchPage.total >= 11)
  const invalidPageError = requestFailure('/transactions?page=0', 'GET', {})
  assert.match(invalidPageError, /«Página» debe ser un entero positivo/)
  for (const transactionId of paginatedTransactionIds) {
    request(`/transactions/${transactionId}`, 'DELETE')
  }

  getDatabase().exec('SAVEPOINT multiple_filters')
  try {
    const secondCategory = request<{ id: number }>('/categories', 'POST', {
      name: 'Categoría de prueba para filtros',
      type: 'expense',
      isActive: true,
    })
    const addMovement = (instrumentId: number, categoryId: number, type: 'expense' | 'income') => (
      request<{ id: number }>('/transactions', 'POST', {
        instrumentId, categoryId, type, currencyId: 1, amount: 1, description: 'Prueba de selección múltiple',
        transactionDate: '2026-10-12', affectsBalance: false,
      }).id
    )
    const expense = addMovement(debit.id, category.id, 'expense')
    const income = addMovement(splitSource.id, incomeOnlyCategory.id, 'income')
    addMovement(credit.id, category.id, 'expense')
    addMovement(debit.id, secondCategory.id, 'expense')

    const movementQuery = new URLSearchParams({
      from_date: '2026-10-12', to_date: '2026-10-12', search: 'Prueba de selección múltiple', page: '1',
    })
    movementQuery.append('category_id', String(category.id))
    movementQuery.append('category_id', String(incomeOnlyCategory.id))
    movementQuery.append('instrument_id', String(debit.id))
    movementQuery.append('instrument_id', String(splitSource.id))
    movementQuery.append('type', 'expense')
    movementQuery.append('type', 'income')
    const balancesBeforeFilters = request('/instruments')
    const listMovements = () => request<{ total: number; transactions: Array<{ id: number }> }>(`/transactions?${movementQuery}`)
    assert.equal(listMovements().total, 2)
    assert.deepEqual(listMovements().transactions.map(({ id }) => id), [income, expense])
    movementQuery.delete('category_id', String(category.id))
    assert.deepEqual(listMovements().transactions.map(({ id }) => id), [income])

    const addFamilyExpense = (categoryId: number, expenseDate: string) => (
      request<{ id: number }>('/family-expenses', 'POST', {
        categoryId, expenseDate, amount: 1, description: 'Prueba familiar para filtros',
      }).id
    )
    const aprilExpense = addFamilyExpense(category.id, '2026-04-30')
    const juneExpense = addFamilyExpense(secondCategory.id, '2026-06-01')
    addFamilyExpense(secondCategory.id, '2026-05-01')
    const familyFilter = `/family-expenses?month=2026-04&month=2026-06&month=2026-04&category_id=${category.id}&category_id=${secondCategory.id}`
    assert.deepEqual(request<Array<{ id: number }>>(familyFilter).map(({ id }) => id), [juneExpense, aprilExpense])

    const addBudget = (month: number, year: number) => (
      request<{ id: number }>('/budgets', 'POST', { month, year, categoryId: secondCategory.id, currencyId: 1, amount: 30 }).id
    )
    const aprilBudget = addBudget(4, 2098)
    const juneBudget = addBudget(6, 2099)
    addBudget(5, 2099)
    addBudget(6, 2100)
    assert.deepEqual(request<Array<{ id: number }>>('/budgets?month=4&month=6&year=2098&year=2099').map(({ id }) => id), [
      juneBudget, aprilBudget,
    ])

    const longFilter = new URLSearchParams({
      search: 'Prueba de selección múltiple',
    })
    for (let id = 1; id <= 250; id += 1) longFilter.append('instrument_id', String(id))
    assert.ok(longFilter.toString().length > 500)
    assert.equal(request<Array<{ id: number }>>(`/transactions?${longFilter}`).length, 4)
    longFilter.append('instrument_id', String(debit.id))
    assert.match(requestFailure(`/transactions?${longFilter}`, 'GET', {}), /admite hasta 250 opciones/)
    assert.match(requestFailure('/transactions?type=expense&type=otro', 'GET', {}), /valor permitido/)
    assert.match(requestFailure(`/transactions?category_id=${category.id}&category_id=0`, 'GET', {}), /entero positivo/)
    assert.match(requestFailure('/family-expenses?month=2026-04&month=2026-13', 'GET', {}), /mes no es válido/)
    assert.match(requestFailure('/budgets?month=4&month=13&year=2098', 'GET', {}), /rango permitido/)
    assert.deepEqual(request('/instruments'), balancesBeforeFilters)
  } finally {
    getDatabase().exec('ROLLBACK TO multiple_filters')
    getDatabase().exec('RELEASE multiple_filters')
  }

  const exportedCsv = exportTransactionsCsv()
  const importedCsv = importTransactionsCsv(exportedCsv)
  assert.equal(importedCsv.imported, 0)
  assert.ok(importedCsv.skipped > 0)

  const backupPath = path.join(tempDirectory, 'backup.sqlite')
  const balancesBeforeSidebarChange = request('/instruments')
  request('/sidebar/preferences', 'PUT', { groupId: 'main', collapsed: false })
  assert.deepEqual(request('/instruments'), balancesBeforeSidebarChange)
  const sidebarBeforeBackup = request<SidebarPreferences>('/sidebar/preferences')
  await backupLocalDb(backupPath)
  request('/sidebar/preferences', 'PUT', { groupId: 'tools', collapsed: false })
  request('/banks', 'POST', {
    name: 'Banco posterior al respaldo',
    isActive: true,
  })
  const originalDb = getDatabase()
  const invalidPath = path.join(tempDirectory, 'invalid.sqlite')
  for (const change of [
    "UPDATE app_metadata SET value = '9' WHERE key = 'schema_version'",
    "UPDATE app_metadata SET value = 'invalid' WHERE key = 'schema_version'",
    'UPDATE transactions SET instrument_id = 9999999',
    'ALTER TABLE transactions DROP COLUMN msi_remaining',
  ]) {
    fs.copyFileSync(backupPath, invalidPath)
    const invalid = new Database(invalidPath)
    invalid.pragma('foreign_keys = OFF')
    invalid.exec(change)
    invalid.close()
    assert.throws(() => restoreLocalDb(invalidPath))
    assert.equal(getDatabase(), originalDb)
    assert.deepEqual(request('/instruments'), balancesBeforeSidebarChange)
  }
  assert.throws(() => restoreLocalDb(databasePath))
  assert.throws(() => restoreLocalDb(backupPath, () => { throw new Error('maintenance failed') }))
  assert.equal(getDatabase(), originalDb)
  assert.equal(fs.readdirSync(tempDirectory).some((file) => file.includes('.before-restore-')), false)
  restoreLocalDb(backupPath, runLocalMaintenance)
  assert.deepEqual(getDatabase().pragma('foreign_key_check'), [])
  assert.deepEqual(request('/instruments'), balancesBeforeSidebarChange)
  assert.deepEqual(request<SidebarPreferences>('/sidebar/preferences'), sidebarBeforeBackup)
  const restoredBanks = request<Array<{ name: string }>>('/banks')
  assert.equal(restoredBanks.some((item) => item.name === 'Banco posterior al respaldo'), false)
  const safetyName = fs.readdirSync(tempDirectory).find((file) => file.includes('.before-restore-'))
  assert.ok(safetyName)
  const safety = new Database(path.join(tempDirectory, safetyName), { readonly: true })
  try {
    assert.ok(safety.prepare('SELECT id FROM banks WHERE name = ?').get('Banco posterior al respaldo'))
    assert.deepEqual(safety.pragma('foreign_key_check'), [])
  } finally {
    safety.close()
  }

  mock.timers.tick(1000)
  const legacy = new Database(backupPath)
  try {
    legacy.pragma('journal_mode = WAL')
    legacy.pragma('wal_autocheckpoint = 0')
    legacy.exec(`
      UPDATE app_metadata SET value = '7' WHERE key = 'schema_version';
      ALTER TABLE transfers DROP COLUMN requested_statement_id;
      INSERT INTO banks (name) VALUES ('Cambio en WAL');
    `)
    assert.ok(fs.statSync(`${backupPath}-wal`).size > 0)
    restoreLocalDb(backupPath, runLocalMaintenance)
    assert.ok(getDatabase().prepare('SELECT id FROM banks WHERE name = ?').get('Cambio en WAL'))
    const version = "SELECT value FROM app_metadata WHERE key = 'schema_version'"
    assert.equal(getDatabase().prepare(version).pluck().get(), '8')
    assert.equal(legacy.prepare(version).pluck().get(), '7')
    assert.deepEqual(request('/instruments'), balancesBeforeSidebarChange)
  } finally {
    legacy.close()
  }
  closeLocalDb()
  initializeLocalDb(path.join(tempDirectory, 'available-funds.sqlite'))
  verifyAvailableFunds()
  closeLocalDb()
  initializeLocalDb(path.join(tempDirectory, 'integrity.sqlite'))
  verifyMovementIntegrity()
  await verifyAutomaticBackups()
} finally {
  mock.timers.reset()
  closeLocalDb()
  fs.rmSync(tempDirectory, { recursive: true, force: true })
}

function verifyAvailableFunds(): void {
  const funds = () => request<DashboardUpcomingCommitments>('/dashboard/upcoming-commitments')
  assert.equal(funds().spendableToday, 0)
  assert.equal(funds().shortfall, 0)
  const bank = request<{ id: number }>('/banks', 'POST', { name: 'Banco' })
  const instrument = (name: string, type: string, options: Record<string, unknown>) =>
    request<{ id: number }>('/instruments', 'POST', { name, type, bankId: bank.id, currencyId: 1, ...options }).id
  const account = instrument('Principal', 'account', { currentAmount: 1000.10 })
  const linked = instrument('Vinculada', 'debit_card', { linkedAccountId: account })
  instrument('Débito', 'debit_card', { currentAmount: 50.01 })
  instrument('Archivada', 'account', { currentAmount: 5000, isActive: false })
  const card = instrument('Crédito', 'credit_card', { creditLimit: 5000, cutOffDay: 25, paymentDueDay: 5 })
  const common = { currencyId: 1, instrumentId: account }
  request('/recurring-incomes', 'POST', {
    ...common, name: 'Ingreso futuro', amount: 9000, frequency: 'monthly', paymentDay: 25, nextPayment: '2026-07-25',
  })
  assert.equal(funds().liquidBalance, 1050.11)
  assert.equal(funds().spendableToday, 1050.11)
  const goal = { targetAmount: 500, currentAmount: 100.05 }
  request('/savings-goals', 'POST', { ...goal, name: 'Reserva', instrumentId: linked })
  request('/savings-goals', 'POST', { ...goal, name: 'Externa' })
  request('/savings-goals', 'POST', { ...goal, name: 'Inactiva', instrumentId: account, isActive: false })
  request('/subscriptions', 'POST', {
    ...common, name: 'Semanal', billingCycle: 'weekly', amount: 10.01, nextBilling: '2026-07-20',
  })
  request('/subscriptions', 'POST', {
    ...common, name: 'Fuera del periodo', billingCycle: 'monthly', amount: 999, nextBilling: '2026-08-18',
  })
  const weekly = funds()
  assert.equal(weekly.throughDate, '2026-08-17')
  assert.equal(weekly.reservedSavings, 100.05)
  assert.equal(weekly.total, 50.05)
  assert.equal(weekly.spendableToday, 900.01)
  assert.equal(new Set(weekly.items.map((item) => item.id)).size, 5)

  const rent = request<{ id: number }>('/fixed-expenses', 'POST', {
    ...common, name: 'Renta', paymentDay: 10, estimatedAmount: 100.02, isVariable: false,
  })
  assert.equal(funds().spendableToday, 699.97)
  request(`/fixed-expenses/${rent.id}/payments`, 'POST', {
    amount: 40.02, periodMonth: 7, periodYear: 2026, paymentDate: '2026-07-10', isPaid: true,
  })
  assert.equal(funds().items.find((item) => item.overdue)?.amount, 60)
  assert.equal(funds().spendableToday, 699.97)
  const loan = {
    ...common, originalAmount: 120.02, annualRate: 0, totalInstallments: 2, paymentType: 'variable',
    startDate: '2026-07-17', paymentDay: 17,
  }
  request('/loans', 'POST', { ...loan, name: 'Nómina', affectsInstrumentBalance: false })
  assert.equal(funds().spendableToday, 699.97)
  const debt = request<{ id: number }>('/loans', 'POST', { ...loan, name: 'Préstamo' })
  assert.equal(funds().spendableToday, 579.95)
  request(`/loans/${debt.id}/payments/1/pay`, 'POST', { paidDate: '2026-07-18' })
  assert.equal(funds().spendableToday, 579.95)

  const purchase = { currencyId: 1, instrumentId: card, type: 'expense', transactionDate: '2026-07-18' }
  request('/transactions', 'POST', { ...purchase, amount: 600, isMsi: true, msiMonths: 6 })
  request('/transactions', 'POST', { ...purchase, amount: 25 })
  const changes = () => getDatabase().prepare('SELECT total_changes()').pluck().get()
  const before = changes()
  assert.equal(funds().items.find((item) => item.estimated)?.amount, 125)
  assert.equal(funds().spendableToday, 454.95)
  assert.equal(changes(), before)
  request('/transfers', 'POST', {
    sourceInstrumentId: account, destinationInstrumentId: card, currencyId: 1,
    type: 'card_payment', amount: 30.50, transferDate: '2026-07-18',
  })
  assert.equal(funds().items.find((item) => item.estimated)?.amount, 94.50)
  assert.equal(funds().spendableToday, 454.95)
  const beforeProjection = changes()
  const forecast = request<DashboardFutureExpensePoint[]>('/dashboard/charts/future-expenses')
  assert.equal(changes(), beforeProjection)
  assert.equal(forecast.length, 12)
  assert.equal(forecast[0].start, '2026-07-01')
  assert.equal(forecast[11].start, '2027-06-01')
  assert.equal(forecast[7].days.length, 28)
  assert.equal(forecast[0].days[16].closingBalance, null)
  assert.equal(forecast[0].days[17].payments, 60)
  assert.equal(forecast[0].days[17].entries.some((entry) => entry.overdue && entry.date === '2026-07-10'), true)
  assert.equal(forecast[0].days[24].income, 9000)
  assert.equal(forecast[0].subscriptions, 20.02)
  assert.equal(forecast[0].loanPayments, 0)
  assert.equal(forecast[0].projectedAvailable, 9839.56)
  assert.equal(forecast[1].loanPayments, 60.01)
  assert.equal(forecast[1].creditCardPayments, 94.50)
  assert.equal(forecast[2].creditCardPayments, 100)
  assert.equal(forecast[6].creditCardPayments, 100)
  assert.equal(forecast[7].creditCardPayments, 0)
  let balance = Math.round(funds().liquidBalance * 100)
  for (const month of forecast) {
    balance += Math.round(month.recurringIncome * 100) - Math.round(month.total * 100)
    assert.equal(month.projectedAvailable, balance / 100)
    assert.equal(month.days.at(-1)?.closingBalance, balance / 100)
  }
  request('/statements', 'POST', { instrumentId: card, cutOffDate: '2026-07-24' })
  const afterCut = funds()
  assert.equal(afterCut.items.filter((item) => item.type === 'card_payment').length, 1)
  assert.equal(afterCut.items.some((item) => item.estimated), false)
  assert.equal(afterCut.spendableToday, 454.95)
  const statement = request<Array<{ id: number; cutOffDate: string }>>(`/statements?instrument_id=${card}`)
    .find((item) => item.cutOffDate === '2026-07-24')
  assert.ok(statement)
  request(`/statements/${statement.id}`, 'PUT', { paymentDueDate: '2026-08-18' })
  assert.equal(funds().spendableToday, 549.45)
  request(`/statements/${statement.id}`, 'PUT', { paymentDueDate: '2026-08-05' })
  request('/transactions', 'POST', { ...purchase, instrumentId: account, amount: 500 })
  assert.equal(funds().spendableToday, 0)
  assert.equal(funds().shortfall, 45.05)
}

async function verifyAutomaticBackups(): Promise<void> {
  const profile = path.join(tempDirectory, 'profile')
  const backups = createAutomaticBackups(profile)
  const directory = path.join(profile, 'backups')
  assert.equal(backups.directory, directory)
  const dailyFiles = () => fs.readdirSync(directory).filter((name) => name.endsWith('.sqlite') &&
    name.startsWith('finanzas-lit-auto-')).sort()
  const balances = request('/instruments')
  const first = backups.run()
  assert.equal(backups.run(), first)
  await first
  assert.equal(backups.pending, undefined)
  const firstName = 'finanzas-lit-auto-2026-07-19.sqlite'
  assert.deepEqual(dailyFiles(), [firstName])
  const firstPath = path.join(directory, firstName)
  assert.equal(backups.isReservedPath(firstPath), true)
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(directory).mode & 0o777, 0o700)
    assert.equal(fs.statSync(firstPath).mode & 0o777, 0o600)
  }
  request('/banks', 'POST', { name: 'Después del respaldo diario' })
  await backups.run()
  await createAutomaticBackups(profile).run()
  assert.deepEqual(dailyFiles(), [firstName])
  restoreLocalDb(firstPath, runLocalMaintenance)
  assert.deepEqual(request('/instruments'), balances)
  assert.equal(request<Array<{ name: string }>>('/banks').some((bank) => bank.name === 'Después del respaldo diario'), false)

  const manual = path.join(directory, 'finanzas-lit-2026-07-19.sqlite')
  assert.equal(backups.isReservedPath(manual), false)
  const safety = path.join(directory, 'finanzas.sqlite.before-restore-2026-07-19')
  fs.copyFileSync(firstPath, manual)
  fs.copyFileSync(firstPath, safety)
  for (let day = 0; day < 29; day++) {
    mock.timers.tick(86_400_000)
    await backups.run()
  }
  assert.equal(dailyFiles().length, 30)
  mock.timers.tick(86_400_000)
  const finalName = 'finanzas-lit-auto-2026-08-18.sqlite'
  const blocked = path.join(directory, finalName)
  fs.mkdirSync(blocked)
  await assert.rejects(backups.run())
  assert.equal(fs.existsSync(firstPath), true)
  assert.equal(backups.pending, undefined)
  fs.rmdirSync(blocked)
  const db = getDatabase()
  db.pragma('foreign_keys = OFF')
  try {
    db.prepare('UPDATE financial_instruments SET bank_id = ?').run(999999)
  } finally {
    db.pragma('foreign_keys = ON')
  }
  await assert.rejects(backups.run())
  assert.equal(fs.existsSync(blocked), false)
  assert.equal(fs.existsSync(firstPath), true)
  db.exec('UPDATE financial_instruments SET bank_id = (SELECT MIN(id) FROM banks)')
  await backups.run()
  assert.equal(dailyFiles().length, 30)
  assert.equal(dailyFiles().at(-1), finalName)
  assert.equal(fs.existsSync(firstPath), false)
  assert.equal(fs.existsSync(manual), true)
  assert.equal(fs.existsSync(safety), true)
  assert.equal(fs.readdirSync(directory).some((name) => name.startsWith('.pending-')), false)
}

function verifyMovementIntegrity(): void {
  const db = getDatabase()
  const bank = request<{ id: number }>('/banks', 'POST', { name: 'Banco de prueba' })
  const base = { bankId: bank.id, currencyId: 1, isActive: true }
  const account = request<{ id: number }>('/instruments', 'POST', {
    ...base, name: 'Cuenta', type: 'account', currentAmount: 1000,
  })
  const card = request<{ id: number }>('/instruments', 'POST', {
    ...base, name: 'Crédito', type: 'credit_card', currentBalance: 0, creditLimit: 5000,
    cutOffDay: 15, paymentDueDay: 5,
  })
  const balance = () => db.prepare('SELECT current_amount_cents FROM financial_instruments WHERE id = ?')
    .pluck().get(account.id)
  const debt = () => db.prepare('SELECT current_balance_cents FROM financial_instruments WHERE id = ?')
    .pluck().get(card.id)
  const csv = [
    'date,type,amount,instrument_id,description,notes,affects_balance',
    `2026-07-18,expense,30,${account.id},Café,Personal,1`,
    `2026-07-18,expense,30,${account.id},Café,Personal,1`,
    `2026-07-18,expense,30,${account.id},Café,Trabajo,1`,
    `2026-07-18,expense,30,${account.id},Café,Trabajo,0`,
  ].join('\n')
  assert.deepEqual(importTransactionsCsv(csv), { imported: 4, skipped: 0 })
  assert.equal(balance(), 91000)
  assert.deepEqual(importTransactionsCsv(csv), { imported: 0, skipped: 4 })
  assert.deepEqual(importTransactionsCsv(csv + '\n' + csv.split('\n')[1]), { imported: 1, skipped: 4 })
  assert.equal(balance(), 88000)

  const purchase = request<{ id: number }>('/transactions', 'POST', {
    instrumentId: card.id, currencyId: 1, type: 'expense', amount: 123.45,
    transactionDate: '2026-06-20', description: 'Compra, "especial"', isMsi: true, msiMonths: 5,
  })
  const exported = exportTransactionsCsv()
  request(`/transactions/${purchase.id}`, 'DELETE')
  assert.equal(debt(), 0)
  assert.equal(importTransactionsCsv(exported).imported, 1)
  assert.equal(debt(), 12345)
  assert.deepEqual(db.prepare(`
    SELECT msi_months, msi_monthly_amount_cents, msi_start_date, msi_remaining
    FROM transactions WHERE instrument_id = ? AND is_msi = 1
  `).get(card.id), {
    msi_months: 5, msi_monthly_amount_cents: 2469, msi_start_date: '2026-07-15', msi_remaining: 4,
  })
  assert.equal(importTransactionsCsv(exported).imported, 0)
  assert.equal(debt(), 12345)
  for (const invalid of [`${account.id},1,5`, `${card.id},1,1`, `${card.id},0,3`, `${card.id},2,4`]) {
    assert.throws(() => importTransactionsCsv([
      'date,type,amount,instrument_id,is_msi,msi_months',
      `2026-07-18,income,10,${account.id},0,`,
      `2026-07-18,expense,100,${invalid}`,
    ].join('\n')))
    assert.equal(balance(), 88000)
    assert.equal(debt(), 12345)
  }

  const common = { instrumentId: account.id, currencyId: 1, isActive: true }
  request('/subscriptions', 'POST', {
    ...common, name: 'Servicio', amount: 20, billingCycle: 'monthly', billingDay: 19, nextBilling: '2026-07-19',
  })
  request('/recurring-incomes', 'POST', {
    ...common, name: 'Ingreso', amount: 50, frequency: 'monthly', paymentDay: 19, nextPayment: '2026-07-19',
  })
  const checkDay = createDailyMaintenanceCheck()
  assert.equal(checkDay(), true)
  assert.equal(checkDay(), false)
  assert.equal(balance(), 88000)
  mock.timers.tick(86_400_000)
  db.exec(`
    CREATE TEMP TRIGGER fail_income BEFORE INSERT ON transactions
    WHEN NEW.source_type = 'recurring_income'
    BEGIN SELECT RAISE(ABORT, 'internal error'); END;
  `)
  const expense = { ...common, transactionDate: '2026-07-19', type: 'expense', amount: 10, description: 'Único' }
  assert.doesNotMatch(requestFailure('/transactions', 'POST', expense), /internal error/)
  assert.equal(balance(), 88000)
  assert.throws(checkDay)
  assert.equal(balance(), 88000)
  assert.equal(db.prepare('SELECT next_billing FROM subscriptions').pluck().get(), '2026-07-19')
  db.exec('DROP TRIGGER fail_income')
  assert.equal(checkDay(), true)
  assert.equal(balance(), 91000)
  assert.equal(checkDay(), false)
  request('/transactions', 'POST', expense)
  assert.equal(balance(), 90000)
  assert.equal(db.prepare("SELECT COUNT(*) FROM transactions WHERE description = 'Único'").pluck().get(), 1)
  assert.equal(db.prepare('SELECT next_billing FROM subscriptions').pluck().get(), '2026-08-19')
  assert.equal(db.prepare('SELECT next_payment FROM recurring_incomes').pluck().get(), '2026-08-19')
  assert.equal(db.prepare("SELECT is_dismissed FROM reminders WHERE reference_type = 'subscription'").pluck().get(), 1)
}
