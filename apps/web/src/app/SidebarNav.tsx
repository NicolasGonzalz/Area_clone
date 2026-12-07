import { Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { paths } from './paths'
import styles from './SidebarNav.module.css'

const items = [
  { href: paths.workflows, labelKey: 'nav.workflows' },
  { href: paths.services, labelKey: 'nav.services' },
  { href: paths.settings, labelKey: 'nav.settings' },
]

type Props = {
  onNavigate?: () => void
}

export default function SidebarNav({ onNavigate }: Props) {
  const { t } = useTranslation()
  const { pathname } = useLocation()

  return (
    <nav aria-label={t('nav.label')}>
      <ul className={styles.list}>
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              className={styles.link}
              aria-current={pathname.startsWith(item.href) ? 'page' : undefined}
              onPress={onNavigate}
            >
              {t(item.labelKey)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
