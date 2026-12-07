import { useTranslation } from 'react-i18next'
import Button from '../../../shared/ui/Button'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import { useCatalog } from '../../../shared/catalog/useCatalog'
import { useConnections } from '../../../shared/catalog/useConnections'
import { useConnectService, useDisconnectService } from '../api/useServiceConnection'
import ServiceCard from '../components/ServiceCard'
import styles from './ServicesPage.module.css'

export default function ServicesPage() {
  const { t } = useTranslation()
  const catalogQuery = useCatalog()
  const connectionsQuery = useConnections()
  const connectMutation = useConnectService()
  const disconnectMutation = useDisconnectService()
  const error = catalogQuery.error ?? connectionsQuery.error ?? connectMutation.error ?? disconnectMutation.error

  usePageTitle(t('services.pageTitle'))

  const isBusy = (serviceId: string) =>
    (connectMutation.isPending && connectMutation.variables === serviceId) ||
    (disconnectMutation.isPending && disconnectMutation.variables === serviceId)

  return (
    <section className={styles.page} aria-busy={catalogQuery.isPending}>
      <header>
        <h1 className={styles.title}>{t('services.title')}</h1>
        <p className={styles.subtitle}>{t('services.subtitle')}</p>
      </header>

      {catalogQuery.isPending && <p role="status">{t('common.loading')}</p>}

      {error && (
        <div role="alert" className={styles.error}>
          <p>{apiErrorMessage(error, t)}</p>
          <Button variant="outline" size="sm" onPress={() => void Promise.all([catalogQuery.refetch(), connectionsQuery.refetch()])}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {catalogQuery.data?.services.length === 0 && <p className={styles.empty}>{t('services.empty')}</p>}

      {catalogQuery.data && catalogQuery.data.services.length > 0 && (
        <ul className={styles.list}>
          {catalogQuery.data.services.map((service) => (
            <ServiceCard
              key={service.id}
              service={service}
              connection={connectionsQuery.data?.find((connection) => connection.service === service.id)}
              isBusy={isBusy(service.id)}
              onConnect={() => connectMutation.mutate(service.id)}
              onDisconnect={() => disconnectMutation.mutate(service.id)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}
