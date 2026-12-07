import { Outlet } from 'react-router'
import SiteHeader from '../shared/layouts/SiteHeader'
import SiteFooter from '../shared/layouts/SiteFooter'
import LogoutButton from '../features/auth/components/LogoutButton'
import styles from './AppShell.module.css'

export default function AppShell() {
  return (
    <div className={styles.page}>
      <SiteHeader actions={<LogoutButton />} />
      <main className={styles.main}>
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  )
}
