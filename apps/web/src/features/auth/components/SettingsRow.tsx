import type { ReactNode } from 'react'
import styles from './SettingsRow.module.css'

type Props = {
  title: string
  description?: string
  children?: ReactNode
}

export default function SettingsRow({ title, description, children }: Props) {
  return (
    <div className={styles.row}>
      <div className={styles.text}>
        <p className={styles.title}>{title}</p>
        {description && <p className={styles.description}>{description}</p>}
      </div>
      {children && <div className={styles.control}>{children}</div>}
    </div>
  )
}
