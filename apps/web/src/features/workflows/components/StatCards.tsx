import { useTranslation } from 'react-i18next'
import { findService, localized, useCatalog } from '../../../shared/catalog/useCatalog'
import { useConnections } from '../../../shared/catalog/useConnections'
import { placeholderStats } from '../api/placeholders'
import styles from './StatCards.module.css'

export default function StatCards() {
  const { t, i18n } = useTranslation()
  const catalogQuery = useCatalog()
  const connectionsQuery = useConnections()

  const oauthServices = catalogQuery.data?.services.filter((service) => service.auth === 'oauth2') ?? []
  const active = connectionsQuery.data?.filter((connection) => connection.status === 'active') ?? []
  const revoked = connectionsQuery.data?.filter((connection) => connection.status === 'revoked') ?? []
  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent' })
  const empty = '-'

  return (
    <ul className={styles.cards}>
      <li className={styles.card}>
        <span className={styles.label}>{t('dashboard.runs7Days')}</span>
        <span className={styles.value}>{placeholderStats?.runsLast7Days ?? empty}</span>
      </li>
      <li className={styles.card}>
        <span className={styles.label}>{t('dashboard.successRate')}</span>
        <span className={`${styles.value} ${styles.success}`}>
          {placeholderStats ? percent.format(placeholderStats.successRate) : empty}
        </span>
      </li>
      <li className={styles.card}>
        <span className={styles.label}>{t('dashboard.connectedServices')}</span>
        <span className={styles.value}>
          {connectionsQuery.data && catalogQuery.data ? `${active.length} / ${oauthServices.length}` : empty}
        </span>
      </li>
      {revoked.length > 0 && (
        <li className={`${styles.card} ${styles.alert}`}>
          <span className={styles.label}>{t('dashboard.toFix')}</span>
          {revoked.map((connection) => (
            <span key={connection.service} className={styles.alertText}>
              {t('dashboard.connectionRevoked', {
                service: localized(findService(catalogQuery.data, connection.service)?.name ?? { fr: connection.service, en: connection.service }, i18n.language),
              })}
            </span>
          ))}
        </li>
      )}
    </ul>
  )
}
