import Database from 'better-sqlite3'
import fs from 'node:fs'
import path from 'node:path'

let database: Database.Database | null = null
let databasePath = ''

const SCHEMA_VERSION = 8
const SCHEMA = `
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS app_metadata (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS currencies (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE CHECK (length(code) = 3),
    name TEXT NOT NULL,
    symbol TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS banks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    short_name TEXT CHECK (short_name IS NULL OR length(short_name) <= 20),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS financial_instruments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bank_id INTEGER NOT NULL REFERENCES banks(id),
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    type TEXT NOT NULL CHECK (type IN ('credit_card', 'debit_card', 'account')),
    last_four TEXT CHECK (last_four IS NULL OR last_four GLOB '[0-9][0-9][0-9][0-9]'),
    currency_id INTEGER NOT NULL REFERENCES currencies(id),
    credit_limit_cents INTEGER,
    current_balance_cents INTEGER DEFAULT 0,
    available_credit_cents INTEGER,
    cut_off_day INTEGER CHECK (cut_off_day IS NULL OR cut_off_day BETWEEN 1 AND 31),
    payment_due_day INTEGER CHECK (payment_due_day IS NULL OR payment_due_day BETWEEN 1 AND 31),
    annual_rate REAL,
    current_amount_cents INTEGER DEFAULT 0,
    linked_account_id INTEGER REFERENCES financial_instruments(id),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    type TEXT NOT NULL DEFAULT 'expense' CHECK (type IN ('expense', 'income', 'both')),
    is_system INTEGER NOT NULL DEFAULT 0 CHECK (is_system IN (0, 1)),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS subcategories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL REFERENCES categories(id),
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
    icon_name TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(category_id, name)
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instrument_id INTEGER NOT NULL REFERENCES financial_instruments(id),
    category_id INTEGER REFERENCES categories(id),
    subcategory_id INTEGER REFERENCES subcategories(id),
    currency_id INTEGER NOT NULL REFERENCES currencies(id),
    type TEXT NOT NULL CHECK (type IN ('expense', 'income')),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    description TEXT CHECK (description IS NULL OR length(description) <= 255),
    transaction_date TEXT NOT NULL,
    notes TEXT,
    is_msi INTEGER NOT NULL DEFAULT 0 CHECK (is_msi IN (0, 1)),
    msi_months INTEGER,
    msi_monthly_amount_cents INTEGER,
    msi_start_date TEXT,
    msi_remaining INTEGER,
    affects_balance INTEGER NOT NULL DEFAULT 1 CHECK (affects_balance IN (0, 1)),
    source_type TEXT,
    source_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS family_expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER REFERENCES categories(id),
    subcategory_id INTEGER REFERENCES subcategories(id),
    currency_id INTEGER NOT NULL DEFAULT 1 REFERENCES currencies(id),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 255),
    expense_date TEXT NOT NULL,
    notes TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS credit_card_statements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    instrument_id INTEGER NOT NULL REFERENCES financial_instruments(id),
    cut_off_date TEXT NOT NULL,
    payment_due_date TEXT NOT NULL,
    total_amount_cents INTEGER NOT NULL DEFAULT 0,
    minimum_payment_cents INTEGER,
    no_interest_payment_cents INTEGER,
    is_paid INTEGER NOT NULL DEFAULT 0 CHECK (is_paid IN (0, 1)),
    paid_amount_cents INTEGER,
    reconciliation_applied_cents INTEGER NOT NULL DEFAULT 0 CHECK (reconciliation_applied_cents >= 0),
    paid_date TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(instrument_id, cut_off_date)
  );

  CREATE TABLE IF NOT EXISTS loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 150),
    lender TEXT,
    currency_id INTEGER NOT NULL REFERENCES currencies(id),
    original_amount_cents INTEGER NOT NULL CHECK (original_amount_cents > 0),
    remaining_amount_cents INTEGER NOT NULL CHECK (remaining_amount_cents >= 0),
    annual_rate REAL,
    total_installments INTEGER NOT NULL CHECK (total_installments > 0),
    paid_installments INTEGER NOT NULL DEFAULT 0,
    payment_type TEXT NOT NULL CHECK (payment_type IN ('fixed', 'variable')),
    fixed_payment_cents INTEGER,
    payment_day INTEGER CHECK (payment_day IS NULL OR payment_day BETWEEN 1 AND 31),
    second_payment_day INTEGER CHECK (second_payment_day IS NULL OR second_payment_day BETWEEN 1 AND 31),
    payment_frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (payment_frequency IN ('weekly', 'biweekly', 'monthly')),
    start_date TEXT NOT NULL,
    end_date TEXT,
    instrument_id INTEGER REFERENCES financial_instruments(id),
    affects_instrument_balance INTEGER NOT NULL DEFAULT 1 CHECK (affects_instrument_balance IN (0, 1)),
    notes TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS loan_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loan_id INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
    installment_num INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    principal_cents INTEGER,
    interest_cents INTEGER,
    payment_date TEXT NOT NULL,
    is_paid INTEGER NOT NULL DEFAULT 0 CHECK (is_paid IN (0, 1)),
    paid_date TEXT,
    notes TEXT,
    transaction_id INTEGER REFERENCES transactions(id),
    affects_instrument_balance INTEGER NOT NULL DEFAULT 1 CHECK (affects_instrument_balance IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(loan_id, installment_num)
  );

  CREATE TABLE IF NOT EXISTS loan_reconciliations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loan_id INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
    previous_remaining_cents INTEGER NOT NULL CHECK (previous_remaining_cents >= 0),
    actual_remaining_cents INTEGER NOT NULL CHECK (actual_remaining_cents >= 0),
    reconciliation_date TEXT NOT NULL,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    source_instrument_id INTEGER NOT NULL REFERENCES financial_instruments(id),
    destination_instrument_id INTEGER NOT NULL REFERENCES financial_instruments(id),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    currency_id INTEGER NOT NULL REFERENCES currencies(id),
    transfer_date TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('card_payment', 'inter_account', 'loan_payment', 'other')),
    statement_id INTEGER REFERENCES credit_card_statements(id),
    requested_statement_id INTEGER REFERENCES credit_card_statements(id) ON DELETE SET NULL,
    loan_id INTEGER REFERENCES loans(id),
    description TEXT CHECK (description IS NULL OR length(description) <= 255),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    CHECK (source_instrument_id <> destination_instrument_id)
  );

  CREATE TABLE IF NOT EXISTS subscriptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 150),
    instrument_id INTEGER NOT NULL REFERENCES financial_instruments(id),
    category_id INTEGER REFERENCES categories(id),
    subcategory_id INTEGER REFERENCES subcategories(id),
    currency_id INTEGER NOT NULL REFERENCES currencies(id),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    billing_cycle TEXT NOT NULL CHECK (billing_cycle IN ('monthly', 'yearly', 'weekly')),
    billing_day INTEGER CHECK (billing_day IS NULL OR billing_day BETWEEN 1 AND 31),
    next_billing TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS fixed_expenses (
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

  CREATE TABLE IF NOT EXISTS fixed_expense_payments (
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
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS budgets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER REFERENCES categories(id),
    currency_id INTEGER NOT NULL REFERENCES currencies(id),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
    year INTEGER NOT NULL CHECK (year BETWEEN 2000 AND 2200),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_unique_category
    ON budgets(category_id, month, year) WHERE category_id IS NOT NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_unique_global
    ON budgets(month, year) WHERE category_id IS NULL;

  CREATE TABLE IF NOT EXISTS simulations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 150),
    description TEXT,
    simulation_date TEXT NOT NULL,
    snapshot_json TEXT NOT NULL,
    result_json TEXT NOT NULL,
    is_favorable INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    description TEXT,
    reminder_date TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('payment', 'cutoff', 'subscription', 'loan', 'custom')),
    reference_id INTEGER,
    reference_type TEXT,
    is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
    is_dismissed INTEGER NOT NULL DEFAULT 0 CHECK (is_dismissed IN (0, 1)),
    is_automatic INTEGER NOT NULL DEFAULT 0 CHECK (is_automatic IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS statement_payment_allocations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transfer_id INTEGER NOT NULL REFERENCES transfers(id) ON DELETE CASCADE,
    statement_id INTEGER NOT NULL REFERENCES credit_card_statements(id),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(transfer_id, statement_id)
  );

  CREATE TABLE IF NOT EXISTS recurring_incomes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 150),
    instrument_id INTEGER NOT NULL REFERENCES financial_instruments(id),
    category_id INTEGER REFERENCES categories(id),
    subcategory_id INTEGER REFERENCES subcategories(id),
    currency_id INTEGER NOT NULL REFERENCES currencies(id),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    frequency TEXT NOT NULL CHECK (frequency IN ('weekly', 'biweekly', 'monthly', 'yearly')),
    payment_day INTEGER CHECK (payment_day IS NULL OR payment_day BETWEEN 1 AND 31),
    second_payment_day INTEGER CHECK (second_payment_day IS NULL OR second_payment_day BETWEEN 1 AND 31),
    next_payment TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS savings_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 150),
    target_amount_cents INTEGER NOT NULL CHECK (target_amount_cents > 0),
    current_amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (current_amount_cents >= 0),
    target_date TEXT,
    instrument_id INTEGER REFERENCES financial_instruments(id),
    notes TEXT,
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_instruments_bank ON financial_instruments(bank_id);
  CREATE INDEX IF NOT EXISTS idx_transactions_instrument_date ON transactions(instrument_id, transaction_date);
  CREATE INDEX IF NOT EXISTS idx_transactions_category_date ON transactions(category_id, transaction_date);
  CREATE INDEX IF NOT EXISTS idx_transactions_date_id ON transactions(transaction_date DESC, id DESC);
  CREATE INDEX IF NOT EXISTS idx_family_expenses_date ON family_expenses(expense_date);
  CREATE INDEX IF NOT EXISTS idx_family_expenses_category_date ON family_expenses(category_id, expense_date);
  CREATE INDEX IF NOT EXISTS idx_transfers_instruments_date ON transfers(source_instrument_id, destination_instrument_id, transfer_date);
  CREATE INDEX IF NOT EXISTS idx_transfers_destination_type_date ON transfers(destination_instrument_id, type, transfer_date);
  CREATE INDEX IF NOT EXISTS idx_loan_payments_loan ON loan_payments(loan_id, installment_num);
  CREATE INDEX IF NOT EXISTS idx_loan_reconciliations_loan_date
    ON loan_reconciliations(loan_id, reconciliation_date DESC, id DESC);
  CREATE INDEX IF NOT EXISTS idx_reminders_pending ON reminders(is_dismissed, is_read, reminder_date);
  CREATE INDEX IF NOT EXISTS idx_recurring_incomes_due ON recurring_incomes(is_active, next_payment);
`

function hasColumn(db: Database.Database, table: string, column: string): boolean {
  const allowedTables = new Set([
    'banks',
    'categories',
    'financial_instruments',
    'transactions',
    'loan_payments',
    'fixed_expense_payments',
    'recurring_incomes',
    'loans',
    'reminders',
    'credit_card_statements',
    'transfers',
  ])
  if (!allowedTables.has(table)) {
    throw new Error('Tabla de migracion no permitida.')
  }
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>
  return columns.some((item) => item.name === column)
}

function removeDeprecatedBankColumns(db: Database.Database): void {
  db.transaction(() => {
    if (hasColumn(db, 'banks', 'color')) {
      db.exec('ALTER TABLE banks DROP COLUMN color')
    }
    if (hasColumn(db, 'banks', 'icon_name')) {
      db.exec('ALTER TABLE banks DROP COLUMN icon_name')
    }
  })()
}

function removeDeprecatedCategoryColumns(db: Database.Database): void {
  db.transaction(() => {
    if (hasColumn(db, 'categories', 'color')) {
      db.exec('ALTER TABLE categories DROP COLUMN color')
    }
    if (hasColumn(db, 'categories', 'icon_name')) {
      db.exec('ALTER TABLE categories DROP COLUMN icon_name')
    }
  })()
}

function addColumn(db: Database.Database, table: string, definition: string, column: string): void {
  if (hasColumn(db, table, column)) {
    return
  }
  const allowedDefinitions = new Map<string, Set<string>>([
    ['financial_instruments', new Set([
      'linked_account_id INTEGER REFERENCES financial_instruments(id)',
    ])],
    ['transactions', new Set([
      'affects_balance INTEGER NOT NULL DEFAULT 1 CHECK (affects_balance IN (0, 1))',
      'source_type TEXT',
      'source_id INTEGER',
    ])],
    ['fixed_expense_payments', new Set([
      'transaction_id INTEGER REFERENCES transactions(id)',
    ])],
    ['loans', new Set([
      "payment_frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (payment_frequency IN ('weekly', 'biweekly', 'monthly'))",
      'second_payment_day INTEGER CHECK (second_payment_day IS NULL OR second_payment_day BETWEEN 1 AND 31)',
      'affects_instrument_balance INTEGER NOT NULL DEFAULT 1 CHECK (affects_instrument_balance IN (0, 1))',
    ])],
    ['loan_payments', new Set([
      'transaction_id INTEGER REFERENCES transactions(id)',
      'affects_instrument_balance INTEGER NOT NULL DEFAULT 1 CHECK (affects_instrument_balance IN (0, 1))',
    ])],
    ['recurring_incomes', new Set([
      'second_payment_day INTEGER CHECK (second_payment_day IS NULL OR second_payment_day BETWEEN 1 AND 31)',
    ])],
    ['reminders', new Set([
      'is_automatic INTEGER NOT NULL DEFAULT 0 CHECK (is_automatic IN (0, 1))',
    ])],
    ['credit_card_statements', new Set([
      'reconciliation_applied_cents INTEGER NOT NULL DEFAULT 0 CHECK (reconciliation_applied_cents >= 0)',
    ])],
    ['transfers', new Set([
      'requested_statement_id INTEGER REFERENCES credit_card_statements(id) ON DELETE SET NULL',
    ])],
  ])
  if (!allowedDefinitions.get(table)?.has(definition)) {
    throw new Error('Definicion de migracion no permitida.')
  }
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`)
}

function allowMultipleFixedExpensePaymentsPerPeriod(db: Database.Database): void {
  const table = db.prepare(`
    SELECT sql FROM sqlite_master
    WHERE type = 'table' AND name = 'fixed_expense_payments'
  `).get() as { sql: string } | undefined

  if (table?.sql?.match(/UNIQUE\s*\(\s*fixed_expense_id\s*,\s*period_month\s*,\s*period_year\s*\)/i)) {
    db.transaction(() => {
      db.exec(`ALTER TABLE fixed_expense_payments RENAME TO fixed_expense_payments_legacy`)
      db.exec(`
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
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        INSERT INTO fixed_expense_payments (
          id, fixed_expense_id, amount_cents, period_month, period_year, payment_date,
          is_paid, notes, transaction_id, created_at, updated_at
        )
        SELECT
          id, fixed_expense_id, amount_cents, period_month, period_year, payment_date,
          is_paid, notes, transaction_id, created_at, updated_at
        FROM fixed_expense_payments_legacy;
        DROP TABLE fixed_expense_payments_legacy;
      `)
    })()
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_fixed_expense_payments_period
      ON fixed_expense_payments(fixed_expense_id, period_year, period_month, is_paid);
  `)
}

function migrateSchema(db: Database.Database): void {
  removeDeprecatedBankColumns(db)
  removeDeprecatedCategoryColumns(db)
  addColumn(
    db,
    'financial_instruments',
    'linked_account_id INTEGER REFERENCES financial_instruments(id)',
    'linked_account_id',
  )
  addColumn(
    db,
    'transactions',
    'affects_balance INTEGER NOT NULL DEFAULT 1 CHECK (affects_balance IN (0, 1))',
    'affects_balance',
  )
  addColumn(db, 'transactions', 'source_type TEXT', 'source_type')
  addColumn(db, 'transactions', 'source_id INTEGER', 'source_id')
  addColumn(
    db,
    'loan_payments',
    'transaction_id INTEGER REFERENCES transactions(id)',
    'transaction_id',
  )
  addColumn(
    db,
    'fixed_expense_payments',
    'transaction_id INTEGER REFERENCES transactions(id)',
    'transaction_id',
  )
  allowMultipleFixedExpensePaymentsPerPeriod(db)
  addColumn(
    db,
    'recurring_incomes',
    'second_payment_day INTEGER CHECK (second_payment_day IS NULL OR second_payment_day BETWEEN 1 AND 31)',
    'second_payment_day',
  )
  addColumn(
    db,
    'loans',
    "payment_frequency TEXT NOT NULL DEFAULT 'monthly' CHECK (payment_frequency IN ('weekly', 'biweekly', 'monthly'))",
    'payment_frequency',
  )
  addColumn(
    db,
    'loans',
    'second_payment_day INTEGER CHECK (second_payment_day IS NULL OR second_payment_day BETWEEN 1 AND 31)',
    'second_payment_day',
  )
  addColumn(
    db,
    'loans',
    'affects_instrument_balance INTEGER NOT NULL DEFAULT 1 CHECK (affects_instrument_balance IN (0, 1))',
    'affects_instrument_balance',
  )
  addColumn(
    db,
    'loan_payments',
    'affects_instrument_balance INTEGER NOT NULL DEFAULT 1 CHECK (affects_instrument_balance IN (0, 1))',
    'affects_instrument_balance',
  )
  addColumn(
    db,
    'reminders',
    'is_automatic INTEGER NOT NULL DEFAULT 0 CHECK (is_automatic IN (0, 1))',
    'is_automatic',
  )
  addColumn(
    db,
    'credit_card_statements',
    'reconciliation_applied_cents INTEGER NOT NULL DEFAULT 0 CHECK (reconciliation_applied_cents >= 0)',
    'reconciliation_applied_cents',
  )
  addColumn(
    db,
    'transfers',
    'requested_statement_id INTEGER REFERENCES credit_card_statements(id) ON DELETE SET NULL',
    'requested_statement_id',
  )
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_instruments_linked_account
      ON financial_instruments(linked_account_id);
    CREATE INDEX IF NOT EXISTS idx_statement_allocations_statement
      ON statement_payment_allocations(statement_id);
    UPDATE reminders
    SET is_automatic = 1
    WHERE is_automatic = 0
      AND (
        (type = 'payment' AND reference_type = 'statement' AND description = 'Tienes un estado de cuenta pendiente.')
        OR (type = 'loan' AND reference_type = 'loan_payment' AND description = 'Tienes una cuota de prestamo proxima.')
        OR (type = 'subscription' AND reference_type = 'subscription' AND description = 'Se aproxima un cargo recurrente.')
      );
  `)
}

function prepareDatabase(db: Database.Database): void {
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  db.pragma('synchronous = NORMAL')
  db.exec(SCHEMA)
  migrateSchema(db)

  db.prepare(`
    INSERT INTO currencies (id, code, name, symbol, is_default)
    VALUES (1, 'MXN', 'Peso Mexicano', '$', 1)
    ON CONFLICT(id) DO NOTHING
  `).run()

  db.prepare(`
    INSERT INTO app_metadata (key, value)
    VALUES ('schema_version', ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(String(SCHEMA_VERSION))
}

export function initializeLocalDb(dbPath: string): void {
  const db = new Database(dbPath)
  try {
    prepareDatabase(db)
    databasePath = dbPath
    database = db
  } catch (error) {
    db.close()
    throw error
  }
}

export function getDatabase(): Database.Database {
  if (!database) {
    throw new Error('La base de datos local no esta inicializada.')
  }

  return database
}

export function getDatabasePath(): string {
  return databasePath
}

export function closeLocalDb(): void {
  database?.close()
  database = null
}

export async function backupLocalDb(destinationPath: string): Promise<void> {
  if (!database) {
    throw new Error('La base de datos local no esta inicializada.')
  }
  if (path.resolve(destinationPath) === path.resolve(databasePath)) {
    throw new Error('El respaldo debe guardarse en un archivo distinto.')
  }
  await database.backup(destinationPath)
  fs.chmodSync(destinationPath, 0o600)
}

function checkIntegrity(db: Database.Database): void {
  if (db.pragma('integrity_check', { simple: true }) !== 'ok' ||
      db.prepare('PRAGMA foreign_key_check').get()) {
    throw new Error('Respaldo inconsistente.')
  }
}

export function verifyLocalBackup(filePath: string): void {
  const copy = new Database(filePath, { readonly: true, fileMustExist: true })
  try {
    copy.pragma('foreign_keys = ON')
    copy.pragma('trusted_schema = OFF')
    checkIntegrity(copy)
    const version = copy.prepare("SELECT value FROM app_metadata WHERE key = 'schema_version'").pluck().get()
    if (version !== String(SCHEMA_VERSION)) throw new Error('Versión de respaldo incompatible.')
  } finally {
    copy.close()
  }
}

function schemaFields(db: Database.Database): Set<string> {
  const fields = db.prepare(`
    SELECT t.name AS entity, c.name AS field, c.type AS definition, c.pk AS key
    FROM sqlite_schema t, pragma_table_info(t.name) c
    WHERE t.type = 'table' AND t.name NOT LIKE 'sqlite_%'
    UNION ALL
    SELECT t.name, f."from", f."table", f."to"
    FROM sqlite_schema t, pragma_foreign_key_list(t.name) f
    WHERE t.type = 'table'
  `).all()
  return new Set(fields.map((field) => JSON.stringify(field)))
}

function checkSchema(db: Database.Database, required: Set<string>): void {
  const fields = schemaFields(db)
  for (const field of required) {
    if (!fields.has(field)) throw new Error('Estructura de respaldo incompatible.')
  }
}

function stageBackup(sourcePath: string, stagedPath: string, maintain?: (db: Database.Database) => void): void {
  const reference = new Database(':memory:')
  let required: Set<string>
  try {
    reference.exec(SCHEMA)
    required = schemaFields(reference)
  } finally {
    reference.close()
  }

  const candidate = new Database(sourcePath, { readonly: true, fileMustExist: true })
  try {
    candidate.pragma('foreign_keys = ON')
    candidate.pragma('trusted_schema = OFF')
    const version = candidate.prepare("SELECT value FROM app_metadata WHERE key = 'schema_version'").pluck().get()
    if (typeof version !== 'string' || !/^[1-9]\d*$/.test(version) || Number(version) > SCHEMA_VERSION ||
        candidate.prepare("SELECT 1 FROM sqlite_schema WHERE type IN ('trigger', 'view')").get()) {
      throw new Error('Respaldo incompatible.')
    }
    checkIntegrity(candidate)
    if (Number(version) === SCHEMA_VERSION) {
      checkSchema(candidate, required)
    } else {
      const tables = new Set(candidate.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").pluck().all())
      if (['currencies', 'banks', 'financial_instruments', 'transactions', 'categories', 'subcategories']
        .some((table) => !tables.has(table))) throw new Error('Respaldo incompleto.')
    }
    // Include committed WAL frames without modifying the selected backup.
    candidate.prepare('VACUUM INTO ?').run(stagedPath)
  } finally {
    candidate.close()
  }

  const staged = new Database(stagedPath, { fileMustExist: true })
  try {
    prepareDatabase(staged)
    checkSchema(staged, required)
    maintain?.(staged)
    checkIntegrity(staged)
  } finally {
    staged.close()
  }
}

export function restoreLocalDb(sourcePath: string, maintain?: (db: Database.Database) => void): void {
  const active = getDatabase()
  const targetPath = databasePath
  const source = fs.statSync(sourcePath)
  const target = fs.statSync(targetPath)
  if (!source.isFile() || (source.dev === target.dev && source.ino === target.ino)) {
    throw new Error('Selecciona un respaldo distinto de la base activa.')
  }

  const directory = fs.mkdtempSync(`${targetPath}.restore-`)
  const stagedPath = path.join(directory, 'staged.sqlite')
  try {
    stageBackup(sourcePath, stagedPath, maintain)
    fs.chmodSync(stagedPath, 0o600)
    const checkpoint = active.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy: number }>
    if (checkpoint[0]?.busy !== 0) throw new Error('Base de datos en uso.')
    const safetyPath = `${targetPath}.before-restore-${new Date().toISOString().replaceAll(':', '-')}`
    fs.copyFileSync(targetPath, safetyPath, fs.constants.COPYFILE_EXCL)
    fs.chmodSync(safetyPath, 0o600)
    closeLocalDb()
    let replaced = false
    try {
      fs.renameSync(stagedPath, targetPath)
      replaced = true
      initializeLocalDb(targetPath)
    } catch (error) {
      if (replaced) {
        fs.copyFileSync(safetyPath, stagedPath)
        fs.renameSync(stagedPath, targetPath)
      }
      initializeLocalDb(targetPath)
      throw error
    }
  } finally {
    try {
      fs.rmSync(directory, { recursive: true, force: true })
    } catch {
      // Cleanup cannot change the result of an already completed restore.
      console.error('No se pudo limpiar el directorio temporal de restauración.')
    }
  }
}
