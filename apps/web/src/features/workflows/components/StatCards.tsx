import { useTranslation } from 'react-i18next'
import { findService, localized, useCatalog } from '../../../shared/catalog/useCatalog'
import { useConnections } from '../../../shared/catalog/useConnections'
import type { Run } from '../api/useRuns'
import type { WorkflowSummary } from '../api/useWorkflows'
import styles from './StatCards.module.css'

type Props = {
  lastWeekRuns: Run[] | null
  workflows: WorkflowSummary[]
}

export default function StatCards({ lastWeekRuns, workflows }: Props) {
  const { t, i18n } = useTranslation()
  const catalogQuery = useCatalog()
  const connectionsQuery = useConnections()

  const oauthServices = catalogQuery.data?.services.filter((service) => service.auth === 'oauth2') ?? []
  const active = connectionsQuery.data?.filter((connection) => connection.status === 'active') ?? []
  const revoked = connectionsQuery.data?.filter((connection) => connection.status === 'revoked') ?? []
  const failing = workflows.filter((workflow) => workflow.trigger_error)
  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent' })
  const empty = '-'
  const finished = lastWeekRuns?.filter((run) => run.status !== 'running') ?? []
  const successRate = finished.length > 0 ? finished.filter((run) => run.status === 'success').length / finished.length : null

  return (
    <ul className={styles.cards}>
      <li className={styles.card}>
        <span className={styles.label}>{t('dashboard.runs7Days')}</span>
        <span className={styles.value}>{lastWeekRuns?.length ?? empty}</span>
      </li>
      <li className={styles.card}>
        <span className={styles.label}>{t('dashboard.successRate')}</span>
        <span className={`${styles.value} ${styles.success}`}>
          {successRate === null ? empty : percent.format(successRate)}
        </span>
      </li>
      <li className={styles.card}>
        <span className={styles.label}>{t('dashboard.connectedServices')}</span>
        <span className={styles.value}>
          {connectionsQuery.data && catalogQuery.data ? `${active.length} / ${oauthServices.length}` : empty}
        </span>
      </li>
      {(revoked.length > 0 || failing.length > 0) && (
        <li className={`${styles.card} ${styles.alert}`}>
          <span className={styles.label}>{t('dashboard.toFix')}</span>
          {revoked.map((connection) => (
            <span key={connection.service} className={styles.alertText}>
              {t('dashboard.connectionRevoked', {
                service: localized(findService(catalogQuery.data, connection.service)?.name ?? { fr: connection.service, en: connection.service }, i18n.language),
              })}
            </span>
          ))}
          {failing.map((workflow) => (
            <span key={workflow.id} className={styles.alertText}>
              {t('dashboard.triggerFailing', { name: workflow.name })}
            </span>
          ))}
        </li>
      )}
    </ul>
  )
}
