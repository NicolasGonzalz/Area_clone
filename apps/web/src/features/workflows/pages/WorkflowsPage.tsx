import { useTranslation } from 'react-i18next'
import Button from '../../../shared/ui/Button'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import { useWorkflows } from '../api/useWorkflows'
import styles from './WorkflowsPage.module.css'

export default function WorkflowsPage() {
  const { t } = useTranslation()
  const workflowsQuery = useWorkflows()

  usePageTitle(t('workflows.pageTitle'))

  return (
    <section className={styles.page} aria-busy={workflowsQuery.isPending}>
      <h1 className={styles.title}>{t('workflows.title')}</h1>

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

      {workflowsQuery.data && workflowsQuery.data.length > 0 && (
        <ul className={styles.list}>
          {workflowsQuery.data.map((workflow) => (
            <li key={workflow.id} className={styles.item}>
              <span className={styles.name}>{workflow.name}</span>
              <span className={styles.status}>
                {workflow.enabled ? t('workflows.enabled') : t('workflows.disabled')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
