import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import Button from '../../../shared/ui/Button'
import { ApiError } from '../../../shared/api/client'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import { findService, localized, useCatalog } from '../../../shared/catalog/useCatalog'
import { useConnections } from '../../../shared/catalog/useConnections'
import { useConnectService, useDisconnectService } from '../api/useServiceConnection'
import ServiceCard from '../components/ServiceCard'
import styles from './ServicesPage.module.css'

const connectionErrors = ['access_denied', 'invalid_state', 'exchange_failed', 'provider_unreachable']

function readResult(params: URLSearchParams) {
  const connected = params.get('connected')
  if (connected) return { service: connected, error: null }
  const error = params.get('connection_error')
  if (error) return { service: params.get('service'), error: connectionErrors.includes(error) ? error : 'unknown' }
  return null
}

export default function ServicesPage() {
  const { t, i18n } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const [result] = useState(() => readResult(searchParams))
  const catalogQuery = useCatalog()
  const connectionsQuery = useConnections()
  const connectMutation = useConnectService()
  const disconnectMutation = useDisconnectService()
  const error = catalogQuery.error ?? connectionsQuery.error ?? connectMutation.error ?? disconnectMutation.error

  usePageTitle(t('services.pageTitle'))

  useEffect(() => {
    if (result) setSearchParams({}, { replace: true })
  }, [result, setSearchParams])

  const serviceName = (serviceId: string | null) => {
    const service = serviceId ? findService(catalogQuery.data, serviceId) : undefined
    return service ? localized(service.name, i18n.language) : (serviceId ?? t('services.title'))
  }

  const errorMessage = (value: Error) =>
    value === connectMutation.error && value instanceof ApiError && value.status === 404
      ? t('services.notConfigured')
      : apiErrorMessage(value, t)

  const isBusy = (serviceId: string) =>
    (connectMutation.isPending && connectMutation.variables === serviceId) ||
    (disconnectMutation.isPending && disconnectMutation.variables === serviceId)

  return (
    <section className={styles.page} aria-busy={catalogQuery.isPending}>
      <header>
        <h1 className={styles.title}>{t('services.title')}</h1>
        <p className={styles.subtitle}>{t('services.subtitle')}</p>
      </header>

      {result && !result.error && (
        <p role="status" className={styles.success}>{t('services.connected', { service: serviceName(result.service) })}</p>
      )}
      {result?.error && (
        <p role="alert" className={styles.error}>
          {t(`services.connectionErrors.${result.error}`, { service: serviceName(result.service) })}
        </p>
      )}

      {catalogQuery.isPending && <p role="status">{t('common.loading')}</p>}

      {error && (
        <div role="alert" className={styles.error}>
          <p>{errorMessage(error)}</p>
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
