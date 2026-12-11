import { useEffect, useMemo, useReducer, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import { apiErrorMessage } from '../../../shared/api/errorMessage'
import type { Catalog } from '../../../shared/catalog/useCatalog'
import { paths } from '../../../app/paths'
import { useDeleteWorkflow, useSaveWorkflow } from '../api/useWorkflow'
import { useUnsavedChanges } from '../hooks/useUnsavedChanges'
import { BuilderContext } from '../model/builderContext'
import type { PickerTarget } from '../model/builderContext'
import { toInput } from '../model/draft'
import type { Draft } from '../model/draft'
import { builderReducer } from '../model/reducer'
import { serverIssues } from '../model/serverIssues'
import { validateDraft } from '../model/validate'
import BuilderHeader from './BuilderHeader'
import FlowCanvas from './FlowCanvas'
import IssueList from './IssueList'
import Panel from './Panel'
import styles from './BuilderEditor.module.css'

type Props = {
  initialDraft: Draft
  workflowId?: string
  catalog: Catalog | undefined
}

export default function BuilderEditor({ initialDraft, workflowId, catalog }: Props) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const justCreated = (location.state as { created?: boolean } | null)?.created === true
  const saveMutation = useSaveWorkflow()
  const deleteMutation = useDeleteWorkflow()
  const [draft, dispatch] = useReducer(builderReducer, initialDraft)
  const [savedDraft, setSavedDraft] = useState(initialDraft)
  const [selectedKey, setSelectedKey] = useState<string | null>(initialDraft.trigger ? 'trigger' : null)
  const [picker, setPicker] = useState<PickerTarget | null>(initialDraft.trigger ? null : 'trigger')
  const [showIssues, setShowIssues] = useState(false)
  const [announcement, announce] = useState('')
  const isDirty = JSON.stringify(draft) !== JSON.stringify(savedDraft)
  const { markSaved } = useUnsavedChanges(isDirty, t('builder.unsaved'))

  const localIssues = useMemo(() => validateDraft(draft, catalog), [draft, catalog])
  const issues = [...localIssues, ...serverIssues(saveMutation.error, draft)]

  useEffect(() => {
    if (!justCreated) return
    document.getElementById('builder-save')?.focus()
    const timer = window.setTimeout(() => {
      announce(t('builder.announce.saved'))
      navigate(location.pathname, { replace: true, state: null })
    }, 100)
    return () => window.clearTimeout(timer)
  }, [justCreated, location.pathname, navigate, t])

  const onSave = () => {
    setShowIssues(true)
    if (localIssues.length > 0) {
      announce(t('builder.announce.invalid', { count: localIssues.length }))
      return
    }
    saveMutation.mutate(
      { id: workflowId, input: toInput(draft) },
      {
        onSuccess: (workflow) => {
          markSaved()
          setSavedDraft(draft)
          announce(t('builder.announce.saved'))
          if (!workflowId) navigate(paths.workflowEdit(workflow.id), { replace: true, state: { created: true } })
        },
      },
    )
  }

  const select = (key: string | null) => {
    setSelectedKey(key)
    setPicker(null)
  }

  const openPicker = (target: PickerTarget) => {
    setSelectedKey(null)
    setPicker(target)
  }

  const context = {
    draft, dispatch, catalog, selectedKey, select, picker, openPicker, closePicker: () => setPicker(null),
    issues, showIssues, isEditing: Boolean(workflowId), announce,
  }

  return (
    <BuilderContext.Provider value={context}>
      <div className={styles.page}>
        <BuilderHeader
          isSaving={saveMutation.isPending}
          onSave={onSave}
          deletion={workflowId ? {
            isPending: deleteMutation.isPending,
            error: deleteMutation.error ? apiErrorMessage(deleteMutation.error, t) : undefined,
            onConfirm: () => deleteMutation.mutate(workflowId, {
              onSuccess: () => {
                markSaved()
                navigate(paths.workflows, { replace: true })
              },
            }),
          } : undefined}
        />
        <p role="status" className={styles.srOnly}>{announcement}</p>
        <div className={styles.columns}>
          <main className={styles.canvas}>
            <h1 className={styles.srOnly}>{draft.name || t('builder.header.namePlaceholder')}</h1>
            {saveMutation.error && serverIssues(saveMutation.error, draft).length === 0 && (
              <p role="alert" className={styles.error}>{apiErrorMessage(saveMutation.error, t)}</p>
            )}
            <IssueList />
            <FlowCanvas />
          </main>
          <div className={styles.panel}><Panel /></div>
        </div>
      </div>
    </BuilderContext.Provider>
  )
}
