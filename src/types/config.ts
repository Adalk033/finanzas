export interface ApiResponse<T> {
  success: boolean
  data?: T
  error?: string
}

export interface DatabaseInfo {
  path: string
  automaticBackups?: { directory: string; limit: number }
  schemaVersion: string
  journalMode: string
  banks: number
  instruments: number
  transactions: number
}
