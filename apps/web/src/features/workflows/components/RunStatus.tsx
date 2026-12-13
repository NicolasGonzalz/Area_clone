import { useTranslation } from 'react-i18next'
import type { Run } from '../api/useRuns'
import styles from './RunStatus.module.css'

type Props = {
  status: Run['status']
}

export default function RunStatus({ status }: Props) {
  const { t } = useTranslation()
  return <span className={`${styles.badge} ${styles[status]}`}>{t(`runs.status.${status}`)}</span>
}
