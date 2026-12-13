import { useState } from 'react'
import { Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'
import Button from '../../../shared/ui/Button'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import { paths } from '../../../app/paths'
import { useWorkflowRuns } from '../api/useRuns'
import { useWorkflows } from '../api/useWorkflows'
import RunStatus from '../components/RunStatus'
import RunSteps from '../components/RunSteps'
import { formatDate, formatDuration } from '../lib/format'
import styles from './RunsPage.module.css'

export default function RunsPage() {
  const { t, i18n } = useTranslation()
  const { workflowId = '' } = useParams()
  const workflowsQuery = useWorkflows()
  const runsQuery = useWorkflowRuns(workflowId)
  const [openRunId, setOpenRunId] = useState<string | null>(null)
  const name = workflowsQuery.data?.find((workflow) => workflow.id === workflowId)?.name
  const runs = runsQuery.data?.pages.flat() ?? []

  usePageTitle(name ? t('runs.pageTitle', { name }) : t('runs.pageTitleFallback'))

  return (
    <section className={styles.page} aria-busy={runsQuery.isPending}>
      <header>
        <Link href={paths.workflows} className={styles.back}>{t('runs.back')}</Link>
        <h1 className={styles.title}>{name ? t('runs.title', { name }) : t('runs.titleFallback')}</h1>
        <p className={styles.subtitle}>{t('runs.subtitle')}</p>
      </header>

      {runsQuery.isPending && <p role="status">{t('common.loading')}</p>}

      {runsQuery.error && (
        <div role="alert" className={styles.error}>
          <p>{apiErrorMessage(runsQuery.error, t)}</p>
          <Button variant="outline" size="sm" onPress={() => runsQuery.refetch()}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      {runsQuery.isSuccess && runs.length === 0 && <p className={styles.empty}>{t('runs.empty')}</p>}

      {runs.length > 0 && (
        <ol className={styles.list} aria-label={t('runs.tableCaption')}>
          {runs.map((run) => {
            const date = formatDate(run.started_at, i18n.language)
            const isOpen = openRunId === run.id
            const panelId = `run-${run.id}`
            return (
              <li key={run.id} className={styles.run}>
                <div className={styles.summary}>
                  <RunStatus status={run.status} />
                  <span>{date}</span>
                  <span className={styles.muted}>
                    {t('runs.duration', { value: formatDuration(run.started_at, run.finished_at, i18n.language) })}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-expanded={isOpen}
                    aria-controls={isOpen ? panelId : undefined}
                    aria-label={t(isOpen ? 'runs.hideNamed' : 'runs.showNamed', { date })}
                    onPress={() => setOpenRunId(isOpen ? null : run.id)}
                  >
                    {t(isOpen ? 'runs.hide' : 'runs.show')}
                  </Button>
                </div>
                {isOpen && <RunSteps id={panelId} runId={run.id} label={t('runs.stepsCaption', { date })} />}
              </li>
            )
          })}
        </ol>
      )}

      {runsQuery.hasNextPage && (
        <Button variant="outline" isPending={runsQuery.isFetchingNextPage} onPress={() => runsQuery.fetchNextPage()}>
          {t('runs.loadMore')}
        </Button>
      )}
    </section>
  )
}
