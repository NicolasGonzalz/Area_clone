import { Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import Button from '../../../shared/ui/Button'
import Switch from '../../../shared/ui/Switch'
import { findNode, findService, localized, useCatalog } from '../../../shared/catalog/useCatalog'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { paths } from '../../../app/paths'
import { useExportWorkflow } from '../api/useTemplates'
import { useToggleWorkflow } from '../api/useToggleWorkflow'
import type { RecentRuns } from '../api/useRuns'
import type { WorkflowSummary } from '../api/useWorkflows'
import { formatDate } from '../lib/format'
import { triggerErrorReason } from '../lib/triggerError'
import RunStatus from './RunStatus'
import styles from './WorkflowTable.module.css'

type Props = {
  workflows: WorkflowSummary[]
  recentRuns: Map<string, { data?: RecentRuns; isError: boolean }>
}

export default function WorkflowTable({ workflows, recentRuns }: Props) {
  const { t, i18n } = useTranslation()
  const catalogQuery = useCatalog()
  const toggleMutation = useToggleWorkflow()
  const exportMutation = useExportWorkflow()

  const triggerLabel = (workflow: WorkflowSummary) => {
    const service = findService(catalogQuery.data, workflow.trigger.service)
    const node = findNode(catalogQuery.data, workflow.trigger.service, workflow.trigger.type)
    const serviceName = service ? localized(service.name, i18n.language) : workflow.trigger.service
    const nodeName = node ? localized(node.name, i18n.language) : workflow.trigger.type
    return `${serviceName} · ${nodeName}`
  }

  const failedWorkflow = workflows.find((workflow) => workflow.id === toggleMutation.variables?.id)

  const lastRun = (workflow: WorkflowSummary) => {
    const runs = recentRuns.get(workflow.id)
    if (runs?.isError) return <span className={styles.muted}>{t('dashboard.runsUnavailable')}</span>
    if (!runs?.data) return '-'
    const { latest } = runs.data
    if (!latest) return <span className={styles.muted}>{t('dashboard.never')}</span>
    return (
      <span className={styles.lastRun}>
        <RunStatus status={latest.status} />
        <span className={styles.muted}>{formatDate(latest.started_at, i18n.language)}</span>
      </span>
    )
  }

  return (
    <>
      {exportMutation.error && (
        <p role="alert" className={styles.error}>
          {t('dashboard.exportError', { message: apiErrorMessage(exportMutation.error, t) })}
        </p>
      )}
      {toggleMutation.error && failedWorkflow && (
        <p role="alert" className={styles.error}>
          {t('dashboard.toggleError', { name: failedWorkflow.name, message: apiErrorMessage(toggleMutation.error, t) })}
        </p>
      )}
      <div className={styles.wrapper}>
        <table className={styles.table}>
          <caption id="workflows-table-caption" className={styles.caption}>{t('dashboard.tableCaption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('dashboard.columns.name')}</th>
              <th scope="col">{t('dashboard.columns.trigger')}</th>
              <th scope="col">{t('dashboard.columns.lastRun')}</th>
              <th scope="col">{t('dashboard.columns.active')}</th>
              <th scope="col"><span className={styles.caption}>{t('dashboard.columns.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {workflows.map((workflow) => (
              <tr key={workflow.id}>
                <th scope="row" className={styles.name}>{workflow.name}</th>
                <td data-label={t('dashboard.columns.trigger')}>
                  {triggerLabel(workflow)}
                  {workflow.trigger_error && (
                    <span className={styles.triggerError}>
                      {t('dashboard.triggerError', {
                        reason: triggerErrorReason(workflow.trigger_error.code, t),
                        date: formatDate(workflow.trigger_error.at, i18n.language),
                      })}
                    </span>
                  )}
                </td>
                <td data-label={t('dashboard.columns.lastRun')}>{lastRun(workflow)}</td>
                <td data-label={t('dashboard.columns.active')}>
                  <Switch
                    label={t('dashboard.toggle', { name: workflow.name })}
                    isSelected={workflow.enabled}
                    isDisabled={toggleMutation.isPending && toggleMutation.variables?.id === workflow.id}
                    onChange={(enabled) => toggleMutation.mutate({ id: workflow.id, enabled })}
                  />
                </td>
                <td>
                  <div className={styles.links}>
                    <Link href={paths.workflowEdit(workflow.id)} className={styles.link} aria-label={t('dashboard.editNamed', { name: workflow.name })}>
                      {t('dashboard.edit')}
                    </Link>
                    <Link href={paths.workflowRuns(workflow.id)} className={styles.link} aria-label={t('dashboard.historyNamed', { name: workflow.name })}>
                      {t('dashboard.history')}
                    </Link>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={t('dashboard.exportNamed', { name: workflow.name })}
                      isPending={exportMutation.isPending && exportMutation.variables === workflow.id}
                      onPress={() => exportMutation.mutate(workflow.id)}
                    >
                      {t('dashboard.export')}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
