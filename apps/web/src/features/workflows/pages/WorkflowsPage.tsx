import { Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import Button from '../../../shared/ui/Button'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import { paths } from '../../../app/paths'
import { useRecentRuns } from '../api/useRuns'
import { useWorkflows } from '../api/useWorkflows'
import StatCards from '../components/StatCards'
import WorkflowTable from '../components/WorkflowTable'
import styles from './WorkflowsPage.module.css'

export default function WorkflowsPage() {
  const { t } = useTranslation()
  const workflowsQuery = useWorkflows()
  const workflows = workflowsQuery.data ?? []
  const recentRuns = useRecentRuns(workflows)
  const activeCount = workflows.filter((workflow) => workflow.enabled).length

  usePageTitle(t('dashboard.pageTitle'))

  return (
    <section className={styles.page} aria-busy={workflowsQuery.isPending}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{t('dashboard.title')}</h1>
          {workflowsQuery.data && (
            <p className={styles.subtitle}>
              {t('dashboard.summary', { total: workflows.length, active: activeCount })}
            </p>
          )}
        </div>
        <div className={styles.actions}>
          <Link href={paths.workflowImport} className={styles.secondaryLink}>
            {t('dashboard.importWorkflow')}
          </Link>
          <Link href={paths.workflowNew} className={styles.primaryLink}>
            {t('dashboard.newWorkflow')}
          </Link>
        </div>
      </header>

      <StatCards lastWeekRuns={workflowsQuery.data && recentRuns.isReady ? recentRuns.lastWeek : null} workflows={workflows} />

      {workflowsQuery.isPending && <p role="status">{t('common.loading')}</p>}

      {workflowsQuery.error && (
        <div role="alert" className={styles.error}>
          <p>{apiErrorMessage(workflowsQuery.error, t)}</p>
          <Button variant="outline" size="sm" onPress={() => workflowsQuery.refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {workflowsQuery.data?.length === 0 && <p className={styles.empty}>{t('workflows.empty')}</p>}

      {workflows.length > 0 && <WorkflowTable workflows={workflows} recentRuns={recentRuns.byWorkflow} />}
    </section>
  )
}
