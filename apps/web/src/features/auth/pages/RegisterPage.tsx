import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import AuthLayout from '../../../shared/layouts/AuthLayout'
import { usePageTitle } from '../../../shared/lib/usePageTitle'
import { paths } from '../../../app/paths'
import BrandPanel from '../components/BrandPanel'
import RegisterForm from '../components/RegisterForm'
import AuthDivider from '../components/AuthDivider'
import ProviderButtons from '../components/ProviderButtons'
import AuthSwitchLink from '../components/AuthSwitchLink'
import styles from './AuthPage.module.css'

export default function RegisterPage() {
  const { t } = useTranslation()
  const [acceptedTerms, setAcceptedTerms] = useState(false)

  usePageTitle(t('auth.register.pageTitle'))

  return (
    <AuthLayout aside={<BrandPanel title={t('auth.register.title')} subtitle={t('auth.register.subtitle')} />}>
      <div className={styles.card}>
        <RegisterForm acceptedTerms={acceptedTerms} onAcceptedTermsChange={setAcceptedTerms} />
        <AuthDivider />
        <ProviderButtons requireTerms acceptedTerms={acceptedTerms} />
      </div>
      <AuthSwitchLink text={t('auth.register.hasAccount')} linkLabel={t('auth.register.login')} href={paths.login} />
    </AuthLayout>
  )
}
