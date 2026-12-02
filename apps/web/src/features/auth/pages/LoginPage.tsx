import { useTranslation } from 'react-i18next'
import AuthLayout from '../../../shared/layouts/AuthLayout'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import { paths } from '../../../app/paths'
import BrandPanel from '../components/BrandPanel'
import LoginForm from '../components/LoginForm'
import AuthDivider from '../components/AuthDivider'
import ProviderButtons from '../components/ProviderButtons'
import AuthSwitchLink from '../components/AuthSwitchLink'
import styles from './AuthPage.module.css'

export default function LoginPage() {
  const { t } = useTranslation()

  usePageTitle(t('auth.login.pageTitle'))

  return (
    <AuthLayout aside={<BrandPanel title={t('auth.login.title')} subtitle={t('auth.login.subtitle')} />}>
      <div className={styles.card}>
        <LoginForm />
        <AuthDivider />
        <ProviderButtons />
      </div>
      <AuthSwitchLink text={t('auth.login.noAccount')} linkLabel={t('auth.login.register')} href={paths.register} />
    </AuthLayout>
  )
}
