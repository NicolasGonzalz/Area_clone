import { useState } from 'react'
import { Button, Link } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'
import Logo from '../shared/ui/Logo'
import SiteFooter from '../shared/layouts/SiteFooter'
import { useMe } from '../features/auth/api/useMe'
import LogoutButton from '../features/auth/components/LogoutButton'
import SidebarNav from './SidebarNav'
import { paths } from './paths'
import styles from './AppShell.module.css'

export default function AppShell() {
  const { t } = useTranslation()
  const meQuery = useMe()
  const [isMenuOpen, setMenuOpen] = useState(false)

  return (
    <div className={styles.shell}>
      <a href="#main-content" className={styles.skip}>{t('nav.skipToContent')}</a>
      <aside className={styles.sidebar}>
        <div className={styles.topBar}>
          <Link href={paths.workflows} className={styles.home} aria-label={t('nav.home')} onPress={() => setMenuOpen(false)}>
            <Logo />
          </Link>
          <Button
            className={styles.menuButton}
            aria-expanded={isMenuOpen}
            aria-controls="app-menu"
            onPress={() => setMenuOpen((open) => !open)}
          >
            {isMenuOpen ? t('nav.closeMenu') : t('nav.openMenu')}
          </Button>
        </div>
        <div id="app-menu" className={styles.menu} data-open={isMenuOpen || undefined}>
          <SidebarNav onNavigate={() => setMenuOpen(false)} />
          <div className={styles.account}>
            <span className={styles.email}>{meQuery.data?.email}</span>
            <LogoutButton />
          </div>
        </div>
      </aside>
      <div className={styles.content}>
        <main id="main-content" tabIndex={-1} className={styles.main}>
          <Outlet />
        </main>
        <SiteFooter />
      </div>
    </div>
  )
}
