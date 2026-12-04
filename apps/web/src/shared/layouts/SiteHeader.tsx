import type { ReactNode } from 'react'
import Logo from '../ui/Logo'
import LanguageSwitch from '../ui/LanguageSwitch'
import styles from './SiteHeader.module.css'

type Props = {
  actions?: ReactNode
}

export default function SiteHeader({ actions }: Props) {
  return (
    <header className={styles.header}>
      <Logo />
      <div className={styles.actions}>
        <LanguageSwitch />
        {actions}
      </div>
    </header>
  )
}
