# Finanzas Lit

Desktop application for managing personal finances from one single place. It is
built with Electron, React, TypeScript, Vite and SQLite.

All data is stored locally on the machine. Finanzas Lit does not require
accounts, credentials or external services to read or write financial
information.

## Features

- Dashboard with balances, cash flow, net worth evolution, spending by
  category, upcoming commitments and spending projections.
- Recording of income, expenses and movements with categories, subcategories
  and filters.
- Budgets, fixed expenses, subscriptions, recurring income and reminders with
  desktop notifications.
- Management of banks, accounts, debit cards and credit cards, with
  reconciliations and relationships between instruments.
- Transfers between instruments, account statements and card payments.
- Interest-free installment purchases (MSI) on credit cards for any whole term of at least two months within the safe integer range.
- Loans with amortization, capital and interest payments and the ability to
  reverse payments.
- Family view to consult and record expenses by month.
- Savings goals, MSI simulators and loan simulators.
- SQLite backups and restores, plus export and import of movements in CSV.

## Requirements

- Node.js 24.22.3
- pnpm 11+

The project uses pnpm as the only package manager and keeps the lockfile
`pnpm-lock.yaml`.

## Development

1. Install or sync dependencies manually:

```bash
pnpm install --frozen-lockfile
```

Installation blocks `preinstall`, `install` and `postinstall` scripts of the
project and all its dependencies via `ignoreScripts: true`. The commands
`pnpm run` and `pnpm exec` do not implicitly install dependencies either: they
fail if `node_modules` is not in sync.

2. Run the Electron application in development mode:

```bash
pnpm run dev
```

This command:

- compiles the Electron main process and preload;
- starts Vite for the renderer;
- opens the Electron window, not just a web browser.

> `pnpm-workspace.yaml` keeps `ignoreScripts: true` and
> `verifyDepsBeforeRun: error`. Because of this, commands never run dependency
> installation scripts nor install packages implicitly.

## Main scripts

- `pnpm run dev`: full development with Electron + renderer.
- `pnpm run build`: renderer build + electron TypeScript build.
- `pnpm run electron:build`: generates installable packages with electron-builder.
- `pnpm run lint`: runs ESLint.
- `pnpm run test:local`: validates operations and balances against a temporary SQLite database.
- `pnpm run check`: runs lint, build and the local test.
- `pnpm run rebuild:native`: manually rebuilds native dependencies for the installed Electron version. It must be run only intentionally and with explicit authorization after reviewing the dependencies.

## Local data

The installed app uses `finanzas.sqlite` in the Electron data directory.
`pnpm run dev` uses a separate `finanzas.dev.sqlite` in the project root. It
starts without financial data. `pnpm run test:local` uses a temporary database.
The Settings screen shows the active database path.

Amounts are stored as integer cents, and operations that affect balances are atomic.

SQLite uses foreign keys and WAL mode. The file and its auxiliary files are
created with restrictive permissions for the current user.

The application keeps an auditable history:

- Balances affected by movements are corrected through reconciliations;
- Card payments are distributed across pending statements;
- Loan payments separate capital and interest and can be reversed;
- Paid fixed expenses generate their related financial movement;
- Debit cards can be linked to an account so money is not duplicated;
- Subscriptions and recurring income generate movements with an identifiable origin.

While the app is open, it checks for a change of local date every minute and
when the computer wakes up. Scheduled charges, income, card statements and
reminders update together. If a write triggers scheduled operations and any
of them fails, SQLite rolls back the entire write.

The Home charts include reconciliations as income or expense depending on the
recorded movement, also in monthly savings and spending by category. Credit card
adjustments affect the recognized result; the cash flow only considers account
and debit inflows and outflows, plus debt payments. Initial balances remain
excluded from income and expenses.

## Available to spend today

Home starts with active account and standalone debit balances. It subtracts
scheduled commitments through the date 30 days from today and amounts already
saved in active goals linked to those funds. A linked debit card contributes
no extra balance. Credit limits, expected income, unlinked savings goals and
loans deducted from income do not enter the calculation.

The estimate reserves every scheduled subscription charge and the unpaid part
of each dated fixed expense, including the current month's overdue amount.
It includes overdue and upcoming loan installments and card statements.
For an upcoming card payment without a recorded statement, it estimates the
amount from recorded purchases, applicable MSI installments, prepayments and
reconciliations. These estimates never create statements. Charges without
dates cannot be forecast. A negative result appears as zero available and
a separate shortfall. The calculation does not transfer or lock funds.

## Financial calendar

Planning → Financial calendar shows scheduled income and pending commitments
from today through the end of the next eleven months. Pick a day to see its
agenda and projected closing balance. Overdue items appear today with their
original dates. The chart starts from current account and debit balances
and carries each closing balance into the following month. It includes funds
earmarked for goals because they are still in the accounts. Payroll deductions
appear in the agenda without reducing the balance again. The forecast does
not create movements or anticipate unscheduled spending.

## Quick entry

Use the sidebar button or press Ctrl+N (⌘N on macOS) to enter a movement
from any section. The form opens on the amount field and remembers the last
active instrument used during the session. Enter saves the movement and Esc
closes the form. **Save and add another** keeps the instrument, type and date
for the next entry. The shortcut leaves other open dialogs alone.

## Language

Finanzas Lit opens in English by default. Use **Settings → Language** to switch to Español. The app saves the preference locally and reopens Settings in the selected language.

Edit [the English catalog](src/i18n/en.json) and [the Spanish catalog](src/i18n/es.json) to update UI copy. Keep message keys and named placeholders such as `{count}` consistent across both files, then rebuild the app.

## Backup and sharing

From Settings you can:

- create a SQLite backup;
- restore a validated backup, keeping an automatic copy beforehand;
- export movements to CSV;
- import the same CSV format with duplicate detection.

The first time the app opens each local day, it saves a SQLite snapshot under
`backups` in Electron's active `userData` directory. The app also checks at
midnight and after waking up. Settings displays the exact path and the restore
dialog opens there. Development uses the separate `Finanzas Lit Dev` profile.

The app keeps 30 daily snapshots. It checks the new copy before removing old
files matching the reserved name `finanzas-lit-auto-YYYY-MM-DD.sqlite`. Manual
backups and pre-restore copies use different names. Daily snapshots are local
and share the same disk as the installed app's database.

Restoration checks schema compatibility, database integrity and foreign keys
before replacing the active database. Older compatible backups are migrated
in a temporary copy. The current schema version is `8`.

CSV exports include `is_msi`, `msi_months` and `msi_start_date`. Imports
recalculate installment amounts and remaining terms locally. Older CSV files
without installment fields remain readable, but cannot recover missing MSI
details. Each matching movement already in the database accounts for one row
in the file. For example, if a file contains two identical purchases and one
is already recorded, the import adds one purchase.

## Architecture and privacy

- React captures information and presents data, without access to Node.js,
  SQLite or the file system.
- The preload exposes a minimal, typed bridge via IPC.
- The main process validates inputs, applies financial rules and executes
  prepared SQLite queries.
- No network is used to read or write financial information.

`electron/local-service.ts` is the entry point for local requests and daily
maintenance. It validates the request envelope, coordinates SQLite transactions
and returns safe errors. The route definitions in `electron/services/routes.ts`
dispatch requests to the matching domain module in `electron/services/`.

Each domain keeps its queries, input checks and financial rules together.
Shared balance updates live in `balances.ts`, installment calculations in
`msi.ts` and calendar rules in `dates.ts`. Domain modules use the database
connection passed by the caller so related operations share a transaction.

Operations that modify balances run atomically, and errors are returned with
messages suitable for the interface, without exposing SQL, internal paths or
stack traces.

## Desktop packaging

Generates installers in `release/`:

```bash
pnpm run electron:build -- --win --x64 --publish never
pnpm run electron:build -- --mac --x64 --publish never
```

## CI/CD Release

The [Build and Release Desktop](.github/workflows/windows-release.yml) workflow packages Windows + macOS in the same pipeline and publishes a single release with both artifacts.

It includes:

- `.exe` for Windows
- `.dmg` and `.zip` for macOS

## License

This project is distributed under the [MIT license](LICENSE).
