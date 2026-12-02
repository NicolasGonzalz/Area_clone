import { Separator } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import styles from './AuthDivider.module.css'

export default function AuthDivider() {
  const { t } = useTranslation()

  return (
    <div className={styles.divider}>
      <Separator className={styles.line} />
      <span className={styles.text}>{t('common.or')}</span>
      <Separator className={styles.line} />
    </div>
  )
}
