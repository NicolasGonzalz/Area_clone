import { Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import Switch from '../../../shared/ui/Switch'
import { findNode, findService, localized, useCatalog } from '../../../shared/catalog/useCatalog'
import { paths } from '../../../app/paths'
import { placeholderLastRunFor, placeholderStepsFor } from '../api/placeholders'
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
  const time = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' })

  const triggerLabel = (workflow: WorkflowSummary) => {
    const service = findService(catalogQuery.data, workflow.trigger.service)
    const node = findNode(catalogQuery.data, workflow.trigger.service, workflow.trigger.type)
    const serviceName = service ? localized(service.name, i18n.language) : workflow.trigger.service
    const nodeName = node ? localized(node.name, i18n.language) : workflow.trigger.type
    return `${serviceName} · ${nodeName}`
  }

  const stepsLabel = (workflow: WorkflowSummary) => {
    const steps = placeholderStepsFor(workflow.id)
    if (!steps) return '-'
    const reactions = t('dashboard.reactions', { count: steps.reactions })
    return steps.hasCondition ? t('dashboard.conditionAnd', { reactions }) : reactions
  }

  const lastRunBadge = (workflow: WorkflowSummary) => {
    if (!workflow.enabled) return <span className={`${styles.badge} ${styles.paused}`}>{t('dashboard.paused')}</span>
    const run = placeholderLastRunFor(workflow.id)
    if (!run) return '-'
    const label = t(`dashboard.runStatus.${run.status}`, { time: time.format(new Date(run.startedAt)) })
    return <span className={`${styles.badge} ${styles[run.status]}`}>{label}</span>
  }

  return (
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
              <td data-label={t('dashboard.columns.steps')}>{stepsLabel(workflow)}</td>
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
  )
}
