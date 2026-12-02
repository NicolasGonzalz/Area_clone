import { Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { paths } from '../../app/paths'
import styles from './SiteFooter.module.css'

export default function SiteFooter() {
  const { t } = useTranslation()

  const links = [
    { href: paths.legalNotice, label: t('footer.legalNotice') },
    { href: paths.privacy, label: t('footer.privacy') },
    { href: paths.terms, label: t('footer.terms') },
  ]

  return (
    <footer className={styles.footer}>
      <nav aria-label={t('footer.label')}>
        <ul className={styles.list}>
          {links.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className={styles.link}>{link.label}</Link>
            </li>
          ))}
        </ul>
      </nav>
    </footer>
  )
}
