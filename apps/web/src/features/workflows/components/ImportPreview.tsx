import { Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import Button from '../../../shared/ui/Button'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { findNode, findService, localized, useCatalog } from '../../../shared/catalog/useCatalog'
import { useConnections } from '../../../shared/catalog/useConnections'
import { paths } from '../../../app/paths'
import { useImportWorkflow } from '../api/useTemplates'
import { templateServices } from '../model/template'
import type { WorkflowInput } from '../model/template'
import styles from './ImportPreview.module.css'

type Props = {
  workflow: WorkflowInput
  onImported: (id: string) => void
}

type ServiceState = 'connected' | 'builtIn' | 'missing' | 'unknown'

export default function ImportPreview({ workflow, onImported }: Props) {
  const { t, i18n } = useTranslation()
  const catalogQuery = useCatalog()
  const connectionsQuery = useConnections()
  const importMutation = useImportWorkflow()

  if (catalogQuery.isPending || connectionsQuery.isPending) return <p role="status">{t('common.loading')}</p>
  const queryError = catalogQuery.error ?? connectionsQuery.error
  if (queryError) return <p role="alert" className={styles.error}>{apiErrorMessage(queryError, t)}</p>

  const services = templateServices(workflow).map((id) => {
    const service = findService(catalogQuery.data, id)
    const connected = connectionsQuery.data?.some((connection) => connection.service === id && connection.status === 'active')
    const state: ServiceState = !service ? 'unknown' : service.auth === 'api_key' ? 'builtIn' : connected ? 'connected' : 'missing'
    return { id, name: service ? localized(service.name, i18n.language) : id, state }
  })
  const blocking = services.filter((service) => service.state === 'missing' || service.state === 'unknown')
  const trigger = findNode(catalogQuery.data, workflow.trigger.service, workflow.trigger.type)
  const reactions = workflow.steps.length + (workflow.condition ? workflow.condition.then.length + workflow.condition.else.length : 0)

  return (
    <section className={styles.preview} aria-labelledby="import-preview-title">
      <h2 id="import-preview-title" className={styles.name}>{workflow.name}</h2>
      <dl className={styles.facts}>
        <div>
          <dt>{t('templates.preview.trigger')}</dt>
          <dd>{trigger ? localized(trigger.name, i18n.language) : workflow.trigger.type}</dd>
        </div>
        <div>
          <dt>{t('templates.preview.reactions')}</dt>
          <dd>{reactions}</dd>
        </div>
        <div>
          <dt>{t('templates.preview.condition')}</dt>
          <dd>{workflow.condition ? t('templates.preview.yes') : t('templates.preview.no')}</dd>
        </div>
      </dl>

      <h3 className={styles.subtitle}>{t('templates.preview.services')}</h3>
      <ul className={styles.services}>
        {services.map((service) => (
          <li key={service.id} className={styles.service}>
            <span>{service.name}</span>
            <span className={`${styles.state} ${styles[service.state]}`}>{t(`templates.state.${service.state}`)}</span>
          </li>
        ))}
      </ul>

      {blocking.length > 0 && (
        <div role="alert" className={styles.error}>
          <p>{t('templates.missing', { services: blocking.map((service) => service.name).join(', ') })}</p>
          {blocking.some((service) => service.state === 'missing') && (
            <Link href={paths.services} className={styles.link}>{t('templates.goToServices')}</Link>
          )}
        </div>
      )}

      <p className={styles.note}>{t('templates.preview.note')}</p>

      {importMutation.error && <p role="alert" className={styles.error}>{apiErrorMessage(importMutation.error, t)}</p>}

      <Button
        isDisabled={blocking.length > 0}
        isPending={importMutation.isPending}
        onPress={() => importMutation.mutate(workflow, { onSuccess: (created) => onImported(created.id) })}
      >
        {t('templates.import.submit')}
      </Button>
    </section>
  )
}
