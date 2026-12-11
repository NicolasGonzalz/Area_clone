import { Input, Label, Link, TextField } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import Button from '../../../shared/ui/Button'
import ConfirmDialog from '../../../shared/ui/ConfirmDialog'
import { paths } from '../../../app/paths'
import { useBuilder } from '../model/builderContext'
import styles from './BuilderHeader.module.css'

type Props = {
  isSaving: boolean
  onSave: () => void
  deletion?: {
    isPending: boolean
    error?: string
    onConfirm: () => void
  }
}

export default function BuilderHeader({ isSaving, onSave, deletion }: Props) {
  const { t } = useTranslation()
  const { draft, dispatch, issues } = useBuilder()

  return (
    <header className={styles.header}>
      <Link href={paths.workflows} className={styles.back}>{t('builder.header.back')}</Link>
      <TextField className={styles.name} value={draft.name} onChange={(name) => dispatch({ type: 'rename', name })}>
        <Label className={styles.srOnly}>{t('builder.header.name')}</Label>
        <Input className={styles.nameInput} placeholder={t('builder.header.namePlaceholder')} maxLength={100} />
      </TextField>
      <div className={styles.actions}>
        <p className={issues.length === 0 ? styles.valid : styles.invalid}>
          {issues.length === 0 ? t('builder.header.valid') : t('builder.header.issues', { count: issues.length })}
        </p>
        {deletion && (
          <ConfirmDialog
            triggerLabel={t('builder.delete.open')}
            title={t('builder.delete.title', { name: draft.name || t('builder.header.namePlaceholder') })}
            message={t('builder.delete.warning')}
            confirmLabel={t('builder.delete.confirm')}
            cancelLabel={t('builder.delete.cancel')}
            isPending={deletion.isPending}
            error={deletion.error}
            onConfirm={deletion.onConfirm}
          />
        )}
        <Button id="builder-save" size="sm" isPending={isSaving} onPress={onSave}>{t('builder.header.save')}</Button>
      </div>
    </header>
  )
}
