import { Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import Switch from '../../../shared/ui/Switch'
import { findNode, findService, localized, useCatalog } from '../../../shared/catalog/useCatalog'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { paths } from '../../../app/paths'
import { useToggleWorkflow } from '../api/useToggleWorkflow'
import type { WorkflowSummary } from '../api/useWorkflows'
import styles from './WorkflowTable.module.css'

type Props = {
  workflows: WorkflowSummary[]
}

export default function WorkflowTable({ workflows }: Props) {
  const { t, i18n } = useTranslation()
  const catalogQuery = useCatalog()
  const toggleMutation = useToggleWorkflow()

  const triggerLabel = (workflow: WorkflowSummary) => {
    const service = findService(catalogQuery.data, workflow.trigger.service)
    const node = findNode(catalogQuery.data, workflow.trigger.service, workflow.trigger.type)
    const serviceName = service ? localized(service.name, i18n.language) : workflow.trigger.service
    const nodeName = node ? localized(node.name, i18n.language) : workflow.trigger.type
    return `${serviceName} · ${nodeName}`
  }

  const failedWorkflow = workflows.find((workflow) => workflow.id === toggleMutation.variables?.id)

  const lastRunBadge = (workflow: WorkflowSummary) =>
    workflow.enabled ? '-' : <span className={`${styles.badge} ${styles.paused}`}>{t('dashboard.paused')}</span>

  return (
    <>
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
              <th scope="col">{t('dashboard.columns.steps')}</th>
              <th scope="col">{t('dashboard.columns.lastRun')}</th>
              <th scope="col">{t('dashboard.columns.active')}</th>
              <th scope="col"><span className={styles.caption}>{t('dashboard.columns.actions')}</span></th>
            </tr>
          </thead>
          <tbody>
            {workflows.map((workflow) => (
              <tr key={workflow.id}>
                <th scope="row" className={styles.name}>{workflow.name}</th>
                <td data-label={t('dashboard.columns.trigger')}>{triggerLabel(workflow)}</td>
                <td data-label={t('dashboard.columns.steps')}>-</td>
                <td data-label={t('dashboard.columns.lastRun')}>{lastRunBadge(workflow)}</td>
                <td data-label={t('dashboard.columns.active')}>
                  <Switch
                    label={t('dashboard.toggle', { name: workflow.name })}
                    isSelected={workflow.enabled}
                    isDisabled={toggleMutation.isPending && toggleMutation.variables?.id === workflow.id}
                    onChange={(enabled) => toggleMutation.mutate({ id: workflow.id, enabled })}
                  />
                </td>
                <td>
                  <Link href={paths.workflowEdit(workflow.id)} className={styles.link} aria-label={t('dashboard.editNamed', { name: workflow.name })}>
                    {t('dashboard.edit')}
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
