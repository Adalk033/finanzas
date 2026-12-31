export const IPC_CHANNELS = {
  GET_LANGUAGE: 'settings:get-language',
  SET_LANGUAGE: 'settings:set-language',
  DATABASE_REQUEST: 'database:request',
  DATABASE_INFO: 'database:info',
  DATABASE_BACKUP: 'database:backup',
  DATABASE_RESTORE: 'database:restore',
  DAILY_MAINTENANCE_COMPLETED: 'database:daily-maintenance-completed',
  TRANSACTIONS_EXPORT_CSV: 'transactions:export-csv',
  TRANSACTIONS_IMPORT_CSV: 'transactions:import-csv',
} as const
