import { t } from '../i18n/catalog'
import './Loader.css'

export function Loader() {
  return (
    <div className="loader">
      <div className="loader__spinner" />
      <p className="loader__text">{t('common.loadingData')}</p>
    </div>
  )
}
