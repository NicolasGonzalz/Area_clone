import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router'
import Button from '../../../shared/ui/Button'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import { useCatalog } from '../../../shared/catalog/useCatalog'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import { useWorkflow } from '../api/useWorkflow'
import { emptyDraft, fromWorkflow } from '../model/draft'
import BuilderEditor from '../components/BuilderEditor'
import styles from './BuilderPage.module.css'

export default function BuilderPage() {
  const { t } = useTranslation()
  const { workflowId } = useParams()
  const workflowQuery = useWorkflow(workflowId)
  const catalogQuery = useCatalog()
  const error = catalogQuery.error ?? workflowQuery.error
  const isLoading = catalogQuery.isPending || (Boolean(workflowId) && workflowQuery.isPending)

  usePageTitle(workflowId ? t('builder.pageTitleEdit') : t('builder.pageTitleNew'))

  if (error) {
    return (
      <div role="alert" className={styles.message}>
        <p>{apiErrorMessage(error, t)}</p>
        <Button variant="outline" size="sm" onPress={() => void Promise.all([catalogQuery.refetch(), workflowQuery.refetch()])}>
          {t('common.retry')}
        </Button>
      </div>
    )
  }

  if (isLoading) return <p role="status" className={styles.message}>{t('common.loading')}</p>

  return (
    <BuilderEditor
      key={workflowId ?? 'new'}
      workflowId={workflowId}
      catalog={catalogQuery.data}
      initialDraft={workflowQuery.data ? fromWorkflow(workflowQuery.data) : emptyDraft}
    />
  )
}
