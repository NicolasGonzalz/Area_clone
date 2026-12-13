import { useTranslation } from 'react-i18next'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { findNode, findService, localized, useCatalog } from '../../../shared/catalog/useCatalog'
import { useRun } from '../api/useRuns'
import type { RunDetail } from '../api/useRuns'
import RunStatus from './RunStatus'
import styles from './RunSteps.module.css'

type Props = {
  id: string
  runId: string
  label: string
}

type Step = RunDetail['steps'][number]

export default function RunSteps({ id, runId, label }: Props) {
  const { t, i18n } = useTranslation()
  const runQuery = useRun(runId, true)
  const catalogQuery = useCatalog()

  const stepName = (step: Step) => {
    if (!step.service || !step.type) return t('runs.condition')
    const service = findService(catalogQuery.data, step.service)
    const node = findNode(catalogQuery.data, step.service, step.type)
    return `${service ? localized(service.name, i18n.language) : step.service} · ${node ? localized(node.name, i18n.language) : step.type}`
  }

  const values = (data: Record<string, unknown> | null) =>
    data && Object.keys(data).length > 0 ? <pre className={styles.values}>{JSON.stringify(data, null, 2)}</pre> : null

  return (
    <div id={id} className={styles.panel}>
      {runQuery.isPending && <p role="status">{t('common.loading')}</p>}
      {runQuery.error && <p role="alert" className={styles.error}>{apiErrorMessage(runQuery.error, t)}</p>}
      {runQuery.data && (
        <ol className={styles.steps} aria-label={label}>
          {runQuery.data.steps.map((step) => (
            <li key={step.node_key} className={styles.step}>
              <div className={styles.heading}>
                <span className={styles.key}>{step.node_key}</span>
                <span className={styles.name}>{stepName(step)}</span>
                <RunStatus status={step.status} />
              </div>
              {step.error && <p className={styles.error}>{t('runs.error', { error: step.error })}</p>}
              {values(step.input) && (
                <div>
                  <p className={styles.label}>{t('runs.input')}</p>
                  {values(step.input)}
                </div>
              )}
              {values(step.output) && (
                <div>
                  <p className={styles.label}>{t('runs.output')}</p>
                  {values(step.output)}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
