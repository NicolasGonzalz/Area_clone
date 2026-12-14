import { useState } from 'react'
import { FileTrigger, Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import Button from '../../../shared/ui/Button'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import { paths } from '../../../app/paths'
import ImportPreview from '../components/ImportPreview'
import { maxTemplateBytes, readTemplate } from '../model/template'
import type { TemplateResult } from '../model/template'
import styles from './ImportPage.module.css'

export default function ImportPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [fileName, setFileName] = useState<string | null>(null)
  const [result, setResult] = useState<TemplateResult | null>(null)

  usePageTitle(t('templates.import.pageTitle'))

  const pick = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    setFileName(file.name)
    setResult(file.size > maxTemplateBytes ? { ok: false, error: 'tooLarge' } : await readTemplate(await file.text()))
  }

  return (
    <section className={styles.page}>
      <header>
        <Link href={paths.workflows} className={styles.back}>{t('runs.back')}</Link>
        <h1 className={styles.title}>{t('templates.import.title')}</h1>
        <p className={styles.subtitle}>{t('templates.import.subtitle')}</p>
      </header>

      <div className={styles.picker}>
        <FileTrigger acceptedFileTypes={['application/json', '.json']} onSelect={(files) => void pick(files)}>
          <Button variant="outline">{t('templates.import.choose')}</Button>
        </FileTrigger>
        {fileName && <span className={styles.fileName}>{fileName}</span>}
      </div>

      {result && !result.ok && (
        <p role="alert" className={styles.error}>{t(`templates.errors.${result.error}`)}</p>
      )}

      {result?.ok && (
        <ImportPreview
          key={fileName}
          workflow={result.workflow}
          onImported={(id) => navigate(paths.workflowEdit(id))}
        />
      )}
    </section>
  )
}
