import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { getLanguage, isLanguage, setLanguage } from './i18n/catalog'
import './index.css'

async function startRenderer(): Promise<void> {
  try {
    const result = await window.languagePreferences?.get()
    if (result?.success && isLanguage(result.data)) setLanguage(result.data)
  } catch {
    console.error('[language] could not load the saved preference')
  }
  document.documentElement.lang = getLanguage()

  // Load modules that build translated labels only after the language is known.
  const [{ App }, { AppErrorBoundary }] = await Promise.all([
    import('./App.tsx'),
    import('./components/AppErrorBoundary.tsx'),
  ])
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </StrictMode>,
  )
}

void startRenderer()
