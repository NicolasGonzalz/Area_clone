import { Navigate, Outlet } from 'react-router'
import SiteHeader from '../shared/layouts/SiteHeader'
import SiteFooter from '../shared/layouts/SiteFooter'
import { useSession } from '../shared/auth/session'
import LogoutButton from '../features/auth/components/LogoutButton'
import { paths } from './paths'
import styles from './AppShell.module.css'

export default function AppShell() {
  const session = useSession()

  if (!session) return <Navigate to={paths.login} replace />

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
