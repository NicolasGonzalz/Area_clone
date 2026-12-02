import type { ReactNode } from 'react'
import SiteHeader from './SiteHeader'
import SiteFooter from './SiteFooter'
import styles from './AuthLayout.module.css'

type Props = {
  aside: ReactNode
  children: ReactNode
}

export default function AuthLayout({ aside, children }: Props) {
  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.main}>
        <div>{aside}</div>
        <div className={styles.content}>{children}</div>
      </main>
      <SiteFooter />
    </div>
  )
}
