import { useTranslation } from 'react-i18next'
import Button from '../../../shared/ui/Button'
import { localized } from '../../../shared/catalog/useCatalog'
import ServiceIcon from '../../../shared/catalog/ServiceIcon'
import type { CatalogService } from '../../../shared/catalog/useCatalog'
import type { Connection } from '../../../shared/catalog/useConnections'
import styles from './ServiceCard.module.css'

type Props = {
  service: CatalogService
  connection?: Connection
  isBusy: boolean
  onConnect: () => void
  onDisconnect: () => void
}

export default function ServiceCard({ service, connection, isBusy, onConnect, onDisconnect }: Props) {
  const { t, i18n } = useTranslation()
  const name = localized(service.name, i18n.language)
  const status = service.auth === 'api_key' ? 'builtIn' : (connection?.status ?? 'notConnected')

  return (
    <li className={styles.card}>
      <ServiceIcon serviceId={service.id} name={name} size="lg" />
      <div className={styles.text}>
        <h2 className={styles.name}>{name}</h2>
        <p className={`${styles.status} ${styles[status]}`}>{t(`services.status.${status}`)}</p>
        <p className={styles.counts}>
          {t('services.counts', { actions: service.actions.length, reactions: service.reactions.length })}
        </p>
      </div>
      {status === 'active' && (
        <Button variant="outline" size="sm" isPending={isBusy} onPress={onDisconnect} aria-label={t('services.disconnectNamed', { name })}>
          {t('services.disconnect')}
        </Button>
      )}
      {(status === 'notConnected' || status === 'revoked') && (
        <Button size="sm" isPending={isBusy} onPress={onConnect} aria-label={t('services.connectNamed', { name })}>
          {status === 'revoked' ? t('services.reconnect') : t('services.connect')}
        </Button>
      )}
    </li>
  )
}
