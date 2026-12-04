import { Link } from 'react-aria-components'
import SiteHeader from './SiteHeader'
import SiteFooter from './SiteFooter'
import { usePageTitle } from '../lib/usePageTitle'
import styles from './MessageLayout.module.css'

type Props = {
  pageTitle: string
  title: string
  text: string
  linkLabel: string
  linkHref: string
  isLive?: boolean
}

export default function MessageLayout({ pageTitle, title, text, linkLabel, linkHref, isLive = false }: Props) {
  usePageTitle(pageTitle)

  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.main}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.text} role={isLive ? 'status' : undefined}>{text}</p>
        <Link href={linkHref} className={styles.link}>{linkLabel}</Link>
      </main>
      <SiteFooter />
    </div>
  )
}
