import { useTranslation } from 'react-i18next'
import styles from './WorkflowPreview.module.css'

export default function WorkflowPreview() {
  const { t } = useTranslation()

  return (
    <div className={styles.preview} aria-hidden="true">
      <div className={styles.step}>
        <span className={styles.tag}>{t('auth.preview.action')}</span>
        {t('auth.preview.actionExample')}
      </div>
      <div className={styles.line} />
      <div className={styles.step}>
        <span className={`${styles.tag} ${styles.reaction}`}>{t('auth.preview.reaction')}</span>
        {t('auth.preview.reactionExample')}
      </div>
    </div>
  )
}
