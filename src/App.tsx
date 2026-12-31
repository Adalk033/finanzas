import { t } from './i18n/catalog'
import { Suspense, lazy, useEffect, useEffectEvent, useState } from 'react'
import './App.css'
import { AppSidebar } from './components/AppSidebar'
import { Loader } from './components/Loader'
import { TransactionDialog } from './components/TransactionDialog'
import { useAppControllers } from './hooks/useAppControllers'

const CalendarSection = lazy(() => import('./components/sections/CalendarSection').then((module) => ({ default: module.CalendarSection })))
const DashboardSection = lazy(() => import('./components/sections/DashboardSection').then((module) => ({ default: module.DashboardSection })))
const SettingsSection = lazy(() => import('./components/sections/SettingsSection').then((module) => ({ default: module.SettingsSection })))
const BanksSection = lazy(() => import('./components/sections/BanksSection').then((module) => ({ default: module.BanksSection })))
const InstrumentsSection = lazy(() => import('./components/sections/InstrumentsSection').then((module) => ({ default: module.InstrumentsSection })))
const CategoriesSection = lazy(() => import('./components/sections/CategoriesSection').then((module) => ({ default: module.CategoriesSection })))
const TransactionsSection = lazy(() => import('./components/sections/TransactionsSection').then((module) => ({ default: module.TransactionsSection })))
const CreditCardsSection = lazy(() => import('./components/sections/CreditCardsSection').then((module) => ({ default: module.CreditCardsSection })))
const DebitCardsSection = lazy(() => import('./components/sections/DebitCardsSection').then((module) => ({ default: module.DebitCardsSection })))
const TransfersSection = lazy(() => import('./components/sections/TransfersSection').then((module) => ({ default: module.TransfersSection })))
const SubscriptionsSection = lazy(() => import('./components/sections/SubscriptionsSection').then((module) => ({ default: module.SubscriptionsSection })))
const FixedExpensesSection = lazy(() => import('./components/sections/FixedExpensesSection').then((module) => ({ default: module.FixedExpensesSection })))
const LoansSection = lazy(() => import('./components/sections/LoansSection').then((module) => ({ default: module.LoansSection })))
const BudgetsSection = lazy(() => import('./components/sections/BudgetsSection').then((module) => ({ default: module.BudgetsSection })))
const SimulatorSection = lazy(() => import('./components/sections/SimulatorSection').then((module) => ({ default: module.SimulatorSection })))
const RemindersSection = lazy(() => import('./components/sections/RemindersSection').then((module) => ({ default: module.RemindersSection })) )
const FamilyDashboardSection = lazy(() => import('./components/sections/FamilyDashboardSection').then((module) => ({ default: module.FamilyDashboardSection })))
const FamilyExpensesSection = lazy(() => import('./components/sections/FamilyExpensesSection').then((module) => ({ default: module.FamilyExpensesSection })))

export function App() {
  const {
    hasConfig,
    activeSection,
    handleSectionChange,
    refreshActiveSection,
    isSectionLoading,
    databaseController,
    calendarController,
    dashboardController,
    instrumentsController,
    banksController,
    categoriesController,
    creditCardsController,
    debitCardsController,
    loansController,
    subscriptionsController,
    fixedExpensesController,
    budgetsController,
    simulatorController,
    remindersController,
    selectors,
    transactionsController,
    recurringIncomesController,
    savingsGoalsController,
    familyDashboardController,
    familyExpensesController,
  } = useAppControllers()

  const [showConfirmation, setShowConfirmation] = useState(false)
  useEffect(() => {
    if (!showConfirmation) return
    const timer = window.setTimeout(() => setShowConfirmation(false), 3000)
    return () => window.clearTimeout(timer)
  }, [showConfirmation])

  const openTransaction = () => {
    setShowConfirmation(false)
    transactionsController.openTransaction()
  }

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey ||
        event.key.toLowerCase() !== 'n' || event.isComposing || event.defaultPrevented) return
    event.preventDefault()
    if (event.repeat || !hasConfig || isSectionLoading || document.querySelector('dialog[open]')) return
    openTransaction()
  })

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => handleShortcut(event)
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  if (databaseController.isLoading) {
    return (
      <main className="settings-screen settings-screen--centered">
        <p className="settings-screen__status">{t('common.openingLocalDatabase')}</p>
      </main>
    )
  }

  return (
    <main className="app-shell">
      <AppSidebar
        activeSection={activeSection}
        pendingRemindersCount={remindersController.pendingRemindersCount}
        databaseStatus={databaseController.status}
        onNewTransaction={openTransaction}
        canCreateTransaction={hasConfig && !isSectionLoading}
        onSectionChange={handleSectionChange}
      />

      {transactionsController.isEditorOpen && (
        <TransactionDialog
          controller={transactionsController}
          instruments={instrumentsController.instruments}
          categories={categoriesController.categories}
          onSaved={(another) => {
            refreshActiveSection()
            setShowConfirmation(!another && activeSection !== 'transactions')
          }}
        />
      )}

      <section className="app-shell__content">
        {showConfirmation && <p role="status" className="app-shell__confirmation">{t('feedback.transactionCreatedSuccessfully')}</p>}
        {isSectionLoading && <Loader />}
        <Suspense
          fallback={<Loader />}
        >
          {activeSection === 'calendar' && (
            <CalendarSection {...calendarController} />
          )}
          {activeSection === 'dashboard' ? (
            <DashboardSection
              hasConfig={hasConfig}
              isDashboardLoading={dashboardController.isDashboardLoading}
              dashboardError={dashboardController.dashboardError}
              dashboardSummary={dashboardController.dashboardSummary}
              dashboardExpensesByCategory={dashboardController.dashboardExpensesByCategory}
              dashboardExpensePeriod={dashboardController.dashboardExpensePeriod}
              dashboardBalanceEvolutionPeriod={dashboardController.dashboardBalanceEvolutionPeriod}
              dashboardCashFlow={dashboardController.dashboardCashFlow}
              dashboardBalanceEvolution={dashboardController.dashboardBalanceEvolution}
              dashboardUpcomingCommitments={dashboardController.dashboardUpcomingCommitments}
              onReload={() => {
                void dashboardController.loadDashboard()
              }}
              onDashboardExpensePeriodChange={dashboardController.setDashboardExpensePeriod}
              onDashboardBalanceEvolutionPeriodChange={dashboardController.setDashboardBalanceEvolutionPeriod}
            />
          ) : null}

          {activeSection === 'familyDashboard' ? (
            <FamilyDashboardSection
              hasConfig={hasConfig}
              dashboard={familyDashboardController.familyDashboard}
              selectedMonth={familyDashboardController.selectedFamilyMonth}
              isLoading={familyDashboardController.isFamilyDashboardLoading}
              error={familyDashboardController.familyDashboardError}
              onMonthChange={(month) => {
                void familyDashboardController.loadFamilyDashboard(month)
              }}
              onReload={() => {
                void familyDashboardController.loadFamilyDashboard()
              }}
            />
          ) : null}

          {activeSection === 'familyExpenses' ? (
            <FamilyExpensesSection
              hasConfig={hasConfig}
              categories={categoriesController.categories}
              expenses={familyExpensesController.familyExpenses}
              form={familyExpensesController.familyExpenseForm}
              filters={familyExpensesController.familyExpenseFilters}
              subcategories={familyExpensesController.familyExpenseSubcategories}
              editingId={familyExpensesController.editingFamilyExpenseId}
              isLoading={familyExpensesController.isFamilyExpensesLoading}
              error={familyExpensesController.familyExpenseError}
              message={familyExpensesController.familyExpenseMessage}
              onFormChange={familyExpensesController.setFamilyExpenseForm}
              onApplyFilters={familyExpensesController.applyFamilyExpenseFilters}
              onMonthChange={(month) => {
                void familyExpensesController.changeFamilyExpenseMonth(month)
              }}
              onSubmit={familyExpensesController.handleFamilyExpenseSubmit}
              onReset={familyExpensesController.resetFamilyExpenseForm}
              onReload={() => {
                void familyExpensesController.loadFamilyExpenses()
              }}
              onEdit={familyExpensesController.startFamilyExpenseEdit}
              onDelete={(id) => {
                if (window.confirm(t('common.deleteThisFamilyExpense'))) {
                  void familyExpensesController.handleFamilyExpenseDelete(id)
                }
              }}
            />
          ) : null}

          {activeSection === 'settings' ? (
            <SettingsSection
              info={databaseController.info}
              isLoading={databaseController.isLoading}
              error={databaseController.error}
              onRefresh={() => {
                void databaseController.refreshInfo()
              }}
            />
          ) : null}

          {activeSection === 'banks' ? (
            <BanksSection
              hasConfig={hasConfig}
              editingBankId={banksController.editingBankId}
              bankForm={banksController.bankForm}
              isBanksLoading={banksController.isBanksLoading}
              banks={banksController.banks}
              bankError={banksController.bankError}
              bankMessage={banksController.bankMessage}
              onBankFormChange={banksController.setBankForm}
              onSubmit={banksController.handleBankSubmit}
              onReset={banksController.resetBankEditor}
              onReload={() => {
                void banksController.loadBanks()
              }}
              onEdit={banksController.startBankEdit}
              onDelete={(bankId) => {
                if (window.confirm(t('common.archiveThisBankAndItsInstruments'))) {
                  void banksController.handleBankDelete(bankId)
                }
              }}
            />
          ) : null}

          {activeSection === 'instruments' ? (
            <InstrumentsSection
              hasConfig={hasConfig}
              editingInstrumentId={instrumentsController.editingInstrumentId}
              instrumentForm={instrumentsController.instrumentForm}
              selectedBankId={instrumentsController.selectedBankId}
              banks={banksController.banks}
              isInstrumentsLoading={instrumentsController.isInstrumentsLoading}
              groupedInstruments={selectors.groupedInstruments}
              instrumentError={instrumentsController.instrumentError}
              instrumentMessage={instrumentsController.instrumentMessage}
              onInstrumentFormChange={instrumentsController.setInstrumentForm}
              onTypeChange={instrumentsController.handleInstrumentTypeChange}
              onSubmit={(event) => {
                void instrumentsController.handleInstrumentSubmit(event, banksController.banks)
              }}
              onReset={() => {
                instrumentsController.resetInstrumentEditor(banksController.banks)
              }}
              onReload={() => {
                void instrumentsController.loadInstruments()
              }}
              onEdit={instrumentsController.startInstrumentEdit}
              onDelete={(instrumentId) => {
                if (window.confirm(t('app.archiveThisInstrumentItsTransactionsWillBeRetained'))) {
                  void instrumentsController.handleInstrumentDelete(instrumentId, banksController.banks)
                }
              }}
              onReconcile={(instrumentId, payload) => {
                return instrumentsController.handleInstrumentReconcile(instrumentId, payload)
              }}
            />
          ) : null}

          {activeSection === 'categories' ? (
            <CategoriesSection
              hasConfig={hasConfig}
              categories={categoriesController.categories}
              isCategoriesLoading={categoriesController.isCategoriesLoading}
              categoryForm={categoriesController.categoryForm}
              subcategoryForm={categoriesController.subcategoryForm}
              categoryOptions={categoriesController.categoryOptions}
              selectedSubcategoryCategoryId={categoriesController.selectedSubcategoryCategoryId}
              editingCategoryId={categoriesController.editingCategoryId}
              editingSubcategoryId={categoriesController.editingSubcategoryId}
              categoryError={categoriesController.categoryError}
              categoryMessage={categoriesController.categoryMessage}
              subcategoryError={categoriesController.subcategoryError}
              subcategoryMessage={categoriesController.subcategoryMessage}
              onCategoryFormChange={categoriesController.setCategoryForm}
              onSubcategoryFormChange={categoriesController.setSubcategoryForm}
              onCategorySubmit={categoriesController.handleCategorySubmit}
              onSubcategorySubmit={categoriesController.handleSubcategorySubmit}
              onCategoryReset={categoriesController.resetCategoryEditor}
              onSubcategoryReset={categoriesController.resetSubcategoryEditor}
              onReload={() => {
                void categoriesController.loadCategories()
              }}
              onEditCategory={categoriesController.startCategoryEdit}
              onDeleteCategory={(categoryId) => {
                if (window.confirm(t('common.archiveThisCategory'))) {
                  void categoriesController.handleCategoryDelete(categoryId)
                }
              }}
              onEditSubcategory={categoriesController.startSubcategoryEdit}
              onDeleteSubcategory={(subcategoryId) => {
                if (window.confirm(t('common.archiveThisSubcategory'))) {
                  void categoriesController.handleSubcategoryDelete(subcategoryId)
                }
              }}
            />
          ) : null}

          {activeSection === 'transactions' ? (
            <TransactionsSection
              hasConfig={hasConfig}
              instruments={instrumentsController.instruments}
              categories={categoriesController.categories}
              cardPaymentForm={transactionsController.cardPaymentForm}
              cardPaymentMessage={transactionsController.cardPaymentMessage}
              cardPaymentError={transactionsController.cardPaymentError}
              creditCardInstruments={transactionsController.creditCardInstruments}
              compatibleCardPaymentSources={transactionsController.compatibleCardPaymentSources}
              selectedCardPaymentCardId={transactionsController.selectedCardPaymentCardId}
              selectedCardPaymentSourceId={transactionsController.selectedCardPaymentSourceId}
              transactionFilters={transactionsController.transactionFilters}
              transactionSearch={transactionsController.transactionSearch}
              transactions={transactionsController.transactions}
              activeMsiTransactions={transactionsController.activeMsiTransactions}
              transactionPagination={transactionsController.transactionPagination}
              isTransactionsLoading={transactionsController.isTransactionsLoading}
              transactionError={transactionsController.transactionError}
              transactionMessage={transactionsController.transactionMessage}
              onCardPaymentFormChange={transactionsController.setCardPaymentForm}
              onCardPaymentDestinationChange={transactionsController.handleCardPaymentDestinationChange}
              onCardPaymentSubmit={transactionsController.handleCardPaymentSubmit}
              onResetCardPayment={transactionsController.resetCardPaymentForm}
              onNewTransaction={transactionsController.openTransaction}
              onTransactionEdit={transactionsController.startTransactionEdit}
              onDuplicateTransactionToFamily={async (transaction) => {
                const msiNote = transaction.isMsi ? t('app.copyInstallmentNote') : ''
                if (window.confirm(t('app.confirmCopyToFamily', { msiNote }))) {
                  await transactionsController.handleDuplicateTransactionToFamily(transaction.id)
                }
              }}
              onTransactionDelete={(transactionId) => {
                if (window.confirm(t('app.deleteThisTransactionAndReverseItsEffectOn'))) {
                  void transactionsController.handleTransactionDelete(transactionId)
                }
              }}
              onApplyFilters={transactionsController.applyTransactionFilters}
              onSearchChange={transactionsController.handleTransactionSearchChange}
              onPageChange={transactionsController.changeTransactionPage}
              onReload={() => {
                void transactionsController.loadTransactions()
              }}
            />
          ) : null}

          {activeSection === 'creditCards' ? (
            <CreditCardsSection
              hasConfig={hasConfig}
              creditCardInstruments={creditCardsController.creditCardInstruments}
              paymentSourceInstruments={creditCardsController.paymentSourceInstruments}
              selectedCardId={creditCardsController.selectedCardId}
              selectedCard={creditCardsController.selectedCard}
              currentStatement={creditCardsController.currentStatement}
              selectedCardStatements={creditCardsController.selectedCardStatements}
              selectedCardPayments={creditCardsController.selectedCardPayments}
              cardMovements={creditCardsController.cardMovements}
              activeMsiPurchases={creditCardsController.activeMsiPurchases}
              purchaseForm={creditCardsController.purchaseForm}
              purchaseCategoryOptions={creditCardsController.purchaseCategoryOptions}
              purchaseSubcategoryOptions={creditCardsController.purchaseSubcategoryOptions}
              cardPaymentForm={creditCardsController.cardPaymentForm}
              selectedPaymentSourceId={creditCardsController.selectedPaymentSourceId}
              statementUpdateForm={creditCardsController.statementUpdateForm}
              editingStatementId={creditCardsController.editingStatementId}
              selectedStatementDetail={creditCardsController.selectedStatementDetail}
              statementMovements={creditCardsController.statementMovements}
              isStatementsLoading={creditCardsController.isStatementsLoading}
              isCardMovementsLoading={creditCardsController.isCardMovementsLoading}
              isStatementMovementsLoading={creditCardsController.isStatementMovementsLoading}
              actionError={creditCardsController.actionError}
              actionMessage={creditCardsController.actionMessage}
              statementError={creditCardsController.statementError}
              statementMessage={creditCardsController.statementMessage}
              onSelectCard={creditCardsController.selectCard}
              onPurchaseFormChange={creditCardsController.setPurchaseForm}
              onPurchaseSubmit={creditCardsController.handlePurchaseSubmit}
              onResetPurchase={creditCardsController.resetPurchaseForm}
              onPaymentFormChange={creditCardsController.setCardPaymentForm}
              onSetPaymentAmount={creditCardsController.setPaymentAmount}
              onPaymentSubmit={creditCardsController.handleCardPaymentSubmit}
              onResetPayment={creditCardsController.resetCardPaymentForm}
              onReconcile={creditCardsController.reconcileCreditCard}
              onStatementUpdateFormChange={creditCardsController.setStatementUpdateForm}
              onLoadStatementMovements={(statement) => {
                void creditCardsController.loadStatementMovements(statement)
              }}
              onStartStatementEdit={creditCardsController.startStatementEdit}
              onSaveStatementUpdate={() => {
                void creditCardsController.handleStatementUpdate()
              }}
              onCancelStatementUpdate={creditCardsController.resetStatementUpdateForm}
              onReload={() => {
                void Promise.all([
                  instrumentsController.loadInstruments(),
                  creditCardsController.loadStatements(),
                  creditCardsController.loadTransfers(),
                  creditCardsController.loadCardMovements(),
                ])
              }}
              onDeletePayment={(transferId) => {
                if (window.confirm(t('app.deleteThisPaymentAndRestoreBalancesAndStatements'))) {
                  void creditCardsController.handleTransferDelete(transferId)
                }
              }}
            />
          ) : null}

          {activeSection === 'debitCards' ? (
            <DebitCardsSection
              hasConfig={hasConfig}
              debitCardInstruments={debitCardsController.debitCardInstruments}
              selectedDebitCardId={debitCardsController.selectedDebitCardId}
              selectedDebitCard={debitCardsController.selectedDebitCard}
              debitCardMovements={debitCardsController.debitCardMovements}
              movementForm={debitCardsController.debitCardMovementForm}
              movementCategories={debitCardsController.debitCardMovementCategories}
              movementSubcategories={debitCardsController.debitCardMovementSubcategories}
              isDebitCardMovementsLoading={debitCardsController.isDebitCardMovementsLoading}
              message={debitCardsController.debitCardMessage}
              error={debitCardsController.debitCardError}
              onSelectDebitCard={debitCardsController.selectDebitCard}
              onMovementFormChange={debitCardsController.setDebitCardMovementForm}
              onMovementSubmit={debitCardsController.handleDebitCardMovementSubmit}
              onResetMovement={debitCardsController.resetDebitCardMovementForm}
              onReconcile={debitCardsController.reconcileDebitCard}
              onReload={() => {
                void Promise.all([
                  instrumentsController.loadInstruments(),
                  categoriesController.loadCategories(),
                  debitCardsController.loadDebitCardMovements(),
                ])
              }}
            />
          ) : null}

          {activeSection === 'transfers' ? (
            <TransfersSection
              hasConfig={hasConfig}
              sourceInstruments={creditCardsController.sourceTransferInstruments}
              destinationInstruments={creditCardsController.availableTransferDestinations}
              transfers={creditCardsController.transfers}
              transferForm={creditCardsController.transferForm}
              selectedSourceInstrumentId={creditCardsController.selectedTransferSourceInstrumentId}
              selectedDestinationInstrumentId={creditCardsController.selectedTransferDestinationInstrumentId}
              editingTransferId={creditCardsController.editingTransferId}
              isLoading={creditCardsController.isTransfersLoading}
              message={creditCardsController.transferMessage}
              error={creditCardsController.transferError}
              onFormChange={creditCardsController.setTransferForm}
              onTypeChange={creditCardsController.handleTransferTypeChange}
              onSubmit={creditCardsController.handleTransferSubmit}
              onReset={creditCardsController.resetTransferForm}
              onReload={() => {
                void creditCardsController.loadTransfers()
              }}
              onEdit={creditCardsController.startTransferEdit}
              onDelete={(transferId) => {
                if (window.confirm(t('app.deleteThisTransferAndReverseBothBalanceChanges'))) {
                  void creditCardsController.handleTransferDelete(transferId)
                }
              }}
            />
          ) : null}

          {activeSection === 'subscriptions' ? (
            <SubscriptionsSection
              hasConfig={hasConfig}
              instruments={instrumentsController.instruments}
              expenseCategoryOptions={selectors.expenseCategoryOptions}
              selectedSubscriptionCategory={subscriptionsController.selectedSubscriptionCategory}
              subscriptions={subscriptionsController.subscriptions}
              isSubscriptionsLoading={subscriptionsController.isSubscriptionsLoading}
              subscriptionForm={subscriptionsController.subscriptionForm}
              editingSubscriptionId={subscriptionsController.editingSubscriptionId}
              subscriptionError={subscriptionsController.subscriptionError}
              subscriptionMessage={subscriptionsController.subscriptionMessage}
              onSubscriptionFormChange={subscriptionsController.setSubscriptionForm}
              onBillingCycleChange={subscriptionsController.handleSubscriptionBillingCycleChange}
              onSubmit={subscriptionsController.handleSubscriptionSubmit}
              onReset={subscriptionsController.resetSubscriptionEditor}
              onReload={() => {
                void subscriptionsController.loadSubscriptions()
              }}
              onEdit={subscriptionsController.startSubscriptionEdit}
              onDelete={(subscriptionId) => {
                if (window.confirm(t('common.archiveThisSubscription'))) {
                  void subscriptionsController.handleSubscriptionDelete(subscriptionId)
                }
              }}
              recurringIncomes={recurringIncomesController.recurringIncomes}
              recurringIncomeForm={recurringIncomesController.recurringIncomeForm}
              editingRecurringIncomeId={recurringIncomesController.editingRecurringIncomeId}
              recurringIncomeMessage={recurringIncomesController.recurringIncomeMessage}
              recurringIncomeError={recurringIncomesController.recurringIncomeError}
              incomeInstruments={recurringIncomesController.incomeInstruments}
              incomeCategories={recurringIncomesController.incomeCategories}
              onRecurringIncomeFormChange={recurringIncomesController.setRecurringIncomeForm}
              onRecurringIncomeSubmit={recurringIncomesController.handleRecurringIncomeSubmit}
              onRecurringIncomeReset={recurringIncomesController.resetRecurringIncomeForm}
              onRecurringIncomeEdit={recurringIncomesController.startRecurringIncomeEdit}
              onRecurringIncomeDelete={(id) => {
                if (window.confirm(t('common.archiveThisRecurringIncome'))) {
                  void recurringIncomesController.handleRecurringIncomeDelete(id)
                }
              }}
            />
          ) : null}

          {activeSection === 'fixedExpenses' ? (
            <FixedExpensesSection
              hasConfig={hasConfig}
              instruments={instrumentsController.instruments}
              expenseCategoryOptions={selectors.expenseCategoryOptions}
              selectedFixedExpenseCategory={fixedExpensesController.selectedFixedExpenseCategory}
              fixedExpenses={fixedExpensesController.fixedExpenses}
              fixedExpenseForm={fixedExpensesController.fixedExpenseForm}
              editingFixedExpenseId={fixedExpensesController.editingFixedExpenseId}
              fixedExpensePayments={fixedExpensesController.fixedExpensePayments}
              selectedFixedExpenseId={fixedExpensesController.selectedFixedExpenseId}
              fixedExpensePaymentForm={fixedExpensesController.fixedExpensePaymentForm}
              isFixedExpensesLoading={fixedExpensesController.isFixedExpensesLoading}
              isFixedExpensePaymentsLoading={fixedExpensesController.isFixedExpensePaymentsLoading}
              fixedExpenseError={fixedExpensesController.fixedExpenseError}
              fixedExpenseMessage={fixedExpensesController.fixedExpenseMessage}
              onFixedExpenseFormChange={fixedExpensesController.setFixedExpenseForm}
              onFixedExpensePaymentFormChange={fixedExpensesController.setFixedExpensePaymentForm}
              onFixedExpenseSubmit={fixedExpensesController.handleFixedExpenseSubmit}
              onFixedExpensePaymentSubmit={fixedExpensesController.handleFixedExpensePaymentSubmit}
              onResetFixedExpenseEditor={fixedExpensesController.resetFixedExpenseEditor}
              onResetFixedExpensePaymentForm={fixedExpensesController.resetFixedExpensePaymentForm}
              onReloadFixedExpenses={() => {
                void fixedExpensesController.loadFixedExpenses()
              }}
              onSelectFixedExpense={fixedExpensesController.selectFixedExpense}
              onEditFixedExpense={fixedExpensesController.startFixedExpenseEdit}
              onDeleteFixedExpense={(fixedExpenseId) => {
                if (window.confirm(t('common.archiveThisFixedExpense'))) {
                  void fixedExpensesController.handleFixedExpenseDelete(fixedExpenseId)
                }
              }}
              onDeleteFixedExpensePayment={(fixedExpenseId, paymentId) => {
                if (window.confirm(t('app.deleteThisPaymentAndReverseItsAssociatedTransaction'))) {
                  void fixedExpensesController.handleFixedExpensePaymentDelete(fixedExpenseId, paymentId)
                }
              }}
            />
          ) : null}

          {activeSection === 'loans' ? (
            <LoansSection
              hasConfig={hasConfig}
              loanForm={loansController.loanForm}
              loans={loansController.loans}
              selectedLoan={loansController.selectedLoan}
              loanPayments={loansController.loanPayments}
              loanPaymentRegister={loansController.loanPaymentRegister}
              loanPaymentInstruments={loansController.loanPaymentInstruments}
              editingLoanId={loansController.editingLoanId}
              isLoansLoading={loansController.isLoansLoading}
              isLoanPaymentsLoading={loansController.isLoanPaymentsLoading}
              loanError={loansController.loanError}
              loanMessage={loansController.loanMessage}
              onLoanFormChange={loansController.setLoanForm}
              onLoanPaymentRegisterChange={loansController.setLoanPaymentRegister}
              onLoanPaymentTypeChange={loansController.handleLoanPaymentTypeChange}
              onSubmit={loansController.handleLoanSubmit}
              onReset={loansController.resetLoanEditor}
              onReload={() => {
                void loansController.loadLoans()
              }}
              onLoadLoanPayments={(loanId) => {
                void loansController.loadLoanPayments(loanId)
              }}
              onEditLoan={loansController.startLoanEdit}
              onDeleteLoan={(loanId) => {
                if (window.confirm(t('common.archiveThisLoan'))) {
                  void loansController.handleLoanDelete(loanId)
                }
              }}
              onPayInstallment={(installmentNum) => {
                void loansController.handlePayInstallment(installmentNum)
              }}
              onUndoInstallment={(installmentNum) => {
                if (window.confirm(t('app.reverseThisPaymentAndRestoreTheAccountBalance'))) {
                  void loansController.handleUndoInstallment(installmentNum)
                }
              }}
              onReconcileLoan={loansController.handleLoanReconcile}
            />
          ) : null}

          {activeSection === 'budgets' ? (
            <BudgetsSection
              hasConfig={hasConfig}
              expenseCategoryOptions={selectors.expenseCategoryOptions}
              budgetMessage={budgetsController.budgetMessage}
              budgetError={budgetsController.budgetError}
              editingBudgetId={budgetsController.editingBudgetId}
              budgetForm={budgetsController.budgetForm}
              isBudgetsLoading={budgetsController.isBudgetsLoading}
              budgetFilters={budgetsController.budgetFilters}
              budgets={budgetsController.budgets}
              onBudgetFormChange={budgetsController.setBudgetForm}
              onSubmit={budgetsController.handleBudgetSubmit}
              onReset={budgetsController.resetBudgetEditor}
              onApplyFilters={budgetsController.applyBudgetFilters}
              onEditBudget={budgetsController.startBudgetEdit}
              onDeleteBudget={(budgetId) => {
                if (window.confirm(t('common.deleteThisBudget'))) {
                  void budgetsController.handleBudgetDelete(budgetId)
                }
              }}
              savingsGoals={savingsGoalsController.savingsGoals}
              savingsGoalForm={savingsGoalsController.savingsGoalForm}
              editingSavingsGoalId={savingsGoalsController.editingSavingsGoalId}
              savingsGoalMessage={savingsGoalsController.savingsGoalMessage}
              savingsGoalError={savingsGoalsController.savingsGoalError}
              goalInstruments={savingsGoalsController.goalInstruments}
              onSavingsGoalFormChange={savingsGoalsController.setSavingsGoalForm}
              onSavingsGoalSubmit={savingsGoalsController.handleSavingsGoalSubmit}
              onSavingsGoalReset={savingsGoalsController.resetSavingsGoalForm}
              onSavingsGoalEdit={savingsGoalsController.startSavingsGoalEdit}
              onSavingsGoalDelete={(id) => {
                if (window.confirm(t('common.archiveThisSavingsGoal'))) {
                  void savingsGoalsController.handleSavingsGoalDelete(id)
                }
              }}
            />
          ) : null}

          {activeSection === 'simulator' ? (
            <SimulatorSection
              hasConfig={hasConfig}
              simulationMessage={simulatorController.simulationMessage}
              simulationError={simulatorController.simulationError}
              editingSimulationId={simulatorController.editingSimulationId}
              onEdit={simulatorController.handleSimulationEdit}
              simulationForm={simulatorController.simulationForm}
              simulationInstrumentOptions={simulatorController.simulationInstrumentOptions}
              simulations={simulatorController.simulations}
              isSimulationsLoading={simulatorController.isSimulationsLoading}
              onSimulationFormChange={simulatorController.setSimulationForm}
              onScenarioTypeChange={simulatorController.handleSimulationScenarioTypeChange}
              onSubmit={simulatorController.handleSimulationSubmit}
              onReset={simulatorController.resetSimulationForm}
              onReload={() => {
                void simulatorController.loadSimulations()
              }}
              onDelete={(simulationId) => {
                if (window.confirm(t('common.deleteThisSimulation'))) {
                  void simulatorController.handleSimulationDelete(simulationId)
                }
              }}
            />
          ) : null}

          {activeSection === 'reminders' ? (
            <RemindersSection
              hasConfig={hasConfig}
              reminderMessage={remindersController.reminderMessage}
              reminderError={remindersController.reminderError}
              editingReminderId={remindersController.editingReminderId}
              reminderForm={remindersController.reminderForm}
              reminders={remindersController.reminders}
              isRemindersLoading={remindersController.isRemindersLoading}
              pendingRemindersCount={remindersController.pendingRemindersCount}
              onReminderFormChange={remindersController.setReminderForm}
              onSubmit={remindersController.handleReminderSubmit}
              onReset={remindersController.resetReminderEditor}
              onReload={() => {
                void remindersController.loadReminders()
              }}
              onEdit={remindersController.startReminderEdit}
              onMarkAsRead={(reminder) => {
                void remindersController.handleReminderMarkAsRead(reminder)
              }}
              onDismiss={(reminder) => {
                void remindersController.handleReminderDismiss(reminder)
              }}
              onDismissAll={() => {
                if (window.confirm(t('common.dismissAllActiveReminders'))) {
                  void remindersController.handleDismissAllReminders()
                }
              }}
              onDeletePending={() => {
                if (window.confirm(t('app.clearAllPendingRemindersAutomaticRemindersWillBe'))) {
                  void remindersController.handleDeletePendingReminders()
                }
              }}
              onDeleteDismissed={() => {
                if (window.confirm(t('app.deleteAllDismissedRemindersThisActionCannotBe'))) {
                  void remindersController.handleDeleteDismissedReminders()
                }
              }}
              onDelete={(reminderId) => {
                if (window.confirm(t('common.deleteThisReminder'))) {
                  void remindersController.handleReminderDelete(reminderId)
                }
              }}
            />
          ) : null}
        </Suspense>
      </section>
    </main>
  )
}
